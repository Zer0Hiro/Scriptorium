// A local IMAP server with a seeded inbox, for the tests and for running the app by hand.
// Hoodiecrow runs in this process with its own self-signed certificate; the canary is a plain HTTP
// server that counts every request. Nothing in the app may ever reach it.
//
//   npm run mail:server   listens on 127.0.0.1:1993 (IMAP over TLS), canary on 1980, mock Google on 1982,
//                         picture server on 1981, SMTP on 1465 (TLS) and 1587 (STARTTLS)
//   npm run mail:server -- --files-sent   the SMTP side also files a copy of every letter in Sent
//   npm run mail:server -- --no-idle      the IMAP server does not offer IDLE
//   npm run mail:server -- --token-life=330   the mock's access tokens live 330 s
//   npm run mail:server -- --no-move --no-uidplus   the IMAP server leaves out MOVE, or UIDPLUS
//   npm run mail:server -- --folders=named   Archive and Trash with no special-use flag; --folders=none: neither
//   Typed while it runs: `drop` drops every IMAP connection, `token` changes the OAuth user's access
//   token on the server, `revoke` ends every sign-in at the mock, and the access token with it.
//   node tools/mail-test/server.mjs --seed 19993   seeds another server there (the Dovecot check)
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import hoodiecrow from 'hoodiecrow-imap';
import { ImapFlow } from 'imapflow';
import { startOAuthMock } from './oauth.mjs';
import { startSmtpServer } from './smtp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '../picture-samples/source');
const HTML_SAMPLES = path.resolve(HERE, '../html-samples');
const HOST = '127.0.0.1';
import { OAUTH_USER, USER } from './users.mjs';
export { OAUTH_USER, USER };

/** Oldest first. `seen` letters go in with \Seen. */
const FIXTURES = [
  'thread', // first: the newest letters stay as steps 3a to 3c knew them
  'leaflet',
  'bulk',
  'receipt',
  'plain-english',
  'russian-koi8r',
  'hebrew-1255',
  'mixed-direction',
  'alternative',
  'html-only-hostile',
  'attachment',
  'long',
  'no-subject',
  'already-read',
];
const SEEN = new Set(['already-read']);
export const FILLERS = 40;

const listen = (server, port) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve(server.address().port));
  });

function filler(i) {
  const day = String(1 + (i % 28)).padStart(2, '0');
  return [
    `From: Filler ${i + 1} <filler${i + 1}@scriptorium.test>`,
    `To: ${USER.address}`,
    `Subject: Short note ${i + 1}`,
    `Date: ${day} Nov 2026 12:00:00 +0000`,
    `Message-ID: <filler-${i + 1}@scriptorium.test>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    `A short note, number ${i + 1}.`,
    '',
  ].join('\r\n');
}

// ---- the picture letters, built at seed time from tools/picture-samples/source

const sample = (name) => readFile(path.join(SAMPLES, name));
const handMade = (name) => readFile(path.join(HERE, 'fixtures', 'pictures', name));
const base64 = (bytes) => bytes.toString('base64').replace(/.{76}/g, '$&\r\n');
let boundaries = 0;

/** One MIME leaf. Text goes as it is; anything else in base64. */
function leaf({ type, body, name = null, disposition = null, cid = null }) {
  const text = typeof body === 'string';
  return [
    `Content-Type: ${type}${text ? '; charset=utf-8' : ''}${name ? `; name="${name}"` : ''}`,
    ...(disposition ? [`Content-Disposition: ${disposition}${name ? `; filename="${name}"` : ''}`] : []),
    ...(cid ? [`Content-ID: <${cid}>`] : []),
    `Content-Transfer-Encoding: ${text ? '8bit' : 'base64'}`,
    '',
    text ? body : base64(body),
  ].join('\r\n');
}

function multipart(subtype, parts) {
  const boundary = `picture-boundary-${++boundaries}`;
  return [`Content-Type: multipart/${subtype}; boundary="${boundary}"`, '', ...parts.flatMap((p) => [`--${boundary}`, p]), `--${boundary}--`, ''].join('\r\n');
}

const letter = (key, from, subject, root) =>
  [`From: ${from}`, `To: ${USER.address}`, `Subject: ${subject}`, 'Date: Sun, 06 Dec 2026 10:00:00 +0000', `Message-ID: <${key}@scriptorium.test>`, 'MIME-Version: 1.0', root].join('\r\n');

const attached = (type, name, body) => leaf({ type, name, body, disposition: 'attachment' });

/** The six picture letters of "Fixtures and tests", oldest first. */
async function pictureLetters({ canary, pictures }) {
  const [landscape, portrait, chart, night, webp, gif, icon] = await Promise.all(
    ['landscape.jpg', 'portrait.jpg', 'chart.png', 'night.jpg', 'landscape-small.webp', 'animated.gif', 'icon-32.png'].map(sample),
  );
  const pdf = Buffer.from(
    (await readFile(path.join(HERE, 'fixtures', 'attachment.eml'), 'latin1')).split('Content-Transfer-Encoding: base64')[1].split('--mixed-boundary')[0].replace(/\s+/g, ''),
    'base64',
  );
  const html = (text) => text.replaceAll('{{CANARY}}', `${HOST}:${canary}`).replaceAll('{{PICTURES}}', `${HOST}:${pictures}`);
  const big = Buffer.concat([landscape, Buffer.alloc(12 * 1024 * 1024 - landscape.length)]);
  const types = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
  const week = [
    [landscape, 'jpg'], [portrait, 'jpg'], [chart, 'png'], [night, 'jpg'], [webp, 'webp'], [gif, 'gif'], [landscape, 'jpg'],
    [portrait, 'jpg'], [chart, 'png'], [night, 'jpg'], [webp, 'webp'], [gif, 'gif'], [landscape, 'jpg'], [portrait, 'jpg'],
  ];

  return {
    'pictures-attached': letter('pictures-attached', 'Miriam Cohen <miriam@scriptorium.test>', 'The valley and the chart', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'Here is the valley from the ridge, and the chart of the harvest.\r\n' }),
      attached('image/jpeg', 'landscape.jpg', landscape),
      attached('image/png', 'chart.png', chart),
      attached('application/pdf', 'report.pdf', pdf),
    ])),
    'pictures-plain-related': letter('pictures-plain-related', 'Miriam Cohen <miriam@scriptorium.test>', 'A portrait, said plainly', multipart('alternative', [
      leaf({ type: 'text/plain', body: 'PLAIN WORDS: this is my portrait from the lake.\r\n' }),
      multipart('related', [
        leaf({ type: 'text/html', body: '<p>HTML WORDS: this is my portrait.</p><img src="cid:plain-portrait@scriptorium.test" alt="Me">' }),
        leaf({ type: 'image/jpeg', name: 'portrait.jpg', body: portrait, disposition: 'inline', cid: 'plain-portrait@scriptorium.test' }),
      ]),
    ])),
    'pictures-inline-html': letter('pictures-inline-html', 'Miriam Cohen <miriam@scriptorium.test>', 'Pictures between the words', multipart('related', [
      leaf({
        type: 'text/html',
        body: [
          '<p>FIRST PARAGRAPH: we walked down to the lake in the evening.</p>',
          '<img src="cid:portrait@scriptorium.test" alt="Miriam at the lake">',
          '<p>SECOND PARAGRAPH: the light went quickly after that.</p>',
          '<p>The street on the way back, <a href="https://example.com/"><img src="cid:night@scriptorium.test" alt="The street at night"></a> as it looked.</p>',
          '<p>Our sign: <img src="cid:icon@scriptorium.test" alt="icon"></p>',
        ].join('\r\n'),
      }),
      leaf({ type: 'image/jpeg', name: 'portrait.jpg', body: portrait, disposition: 'inline', cid: 'portrait@scriptorium.test' }),
      leaf({ type: 'image/jpeg', name: 'night.jpg', body: night, disposition: 'inline', cid: 'night@scriptorium.test' }),
      leaf({ type: 'image/png', name: 'icon-32.png', body: icon, disposition: 'inline', cid: 'icon@scriptorium.test' }),
      leaf({ type: 'image/webp', name: 'landscape-small.webp', body: webp, disposition: 'inline' }),
    ])),
    'pictures-remote': letter('pictures-remote', 'The Catalogue <news@shop.scriptorium.test>', 'Our autumn catalogue', leaf({
      type: 'text/html',
      body: html([
        '<p>Our autumn catalogue is here.</p>',
        '<img src="http://{{PICTURES}}/landscape.jpg" alt="The valley">',
        '<p>How the harvest went:</p>',
        '<img src="http://{{PICTURES}}/chart.png" alt="The harvest by month" width="600" height="400">',
        '<p>And the valley once more:</p>',
        '<img src="http://{{PICTURES}}/landscape.jpg" alt="The valley again">',
        '<img src="http://{{CANARY}}/pixel.gif" width="1" height="1">',
        '<img src="http://{{CANARY}}/banner.jpg" alt="Banner">',
        '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" alt="dot">',
        '<p>Thank you for reading.</p>',
      ].join('\r\n')),
    })),
    'pictures-hostile': letter('pictures-hostile', 'Somebody <somebody@scriptorium.test>', 'Pictures that are not what they say', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'Five files that pretend.\r\n' }),
      attached('image/jpeg', 'fake.jpg', await handMade('fake.jpg')),
      attached('image/png', 'bomb.png', await handMade('bomb.png')),
      attached('image/svg+xml', 'vector.svg', Buffer.from(html((await handMade('vector.svg')).toString('utf8')))),
      attached('image/gif', 'animated.gif', gif),
      attached('image/jpeg', 'big.jpg', big),
    ])),
    'pictures-many': letter('pictures-many', 'Miriam Cohen <miriam@scriptorium.test>', 'Fourteen pictures', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'Fourteen pictures from the week.\r\n' }),
      ...week.map(([bytes, ext], i) => attached(types[ext], `week-${String(i + 1).padStart(2, '0')}.${ext}`, bytes)),
    ])),
  };
}
export const PICTURE_LETTERS = 6;

// ---- the file letters of step 7a, built at seed time from fixtures/files

const fileFixture = (name) => readFile(path.join(HERE, 'fixtures', 'files', name));
/** RFC 2231: any name, percent-encoded in UTF-8, as mail clients write names that are not plain ASCII. */
const encodedName = (name) => `utf-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
/** One part with a file in base64. Any of the headers may be left out, as senders do. */
function filePart({ type, body, name = null, star = false, disposition = 'attachment' }) {
  const param = (key) => (name === null ? '' : star ? `; ${key}*=${encodedName(name)}` : `; ${key}="${name}"`);
  return [
    `Content-Type: ${type}${disposition === null ? param('name') : ''}`,
    ...(disposition ? [`Content-Disposition: ${disposition}${param('filename')}`] : []),
    'Content-Transfer-Encoding: base64',
    '',
    base64(body),
  ].join('\r\n');
}
/** The same random bytes on every run. */
export function seededBytes(length, seed = 7) {
  const bytes = Buffer.alloc(length);
  let a = seed >>> 0;
  for (let i = 0; i < length; i += 4) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    bytes.writeUInt32LE((t ^ (t >>> 14)) >>> 0, i);
  }
  return bytes;
}
export const BIG_FILE_BYTES = 24_000_000;
let big = null;

/** The five file letters of "Testing" in step 7a, oldest first. */
async function fileLetters() {
  const [pdf, notes, table, docx, program, desktop, page, script, landscape] = await Promise.all([
    ...['report.pdf', 'notes.txt', 'table.csv', 'sheet.docx', 'program.bin', 'run.desktop', 'page.html', 'script.sh'].map(fileFixture),
    sample('landscape.jpg'),
  ]);
  big ??= seededBytes(BIG_FILE_BYTES);
  const from = 'Ruth Abrams <ruth@scriptorium.test>';
  const inner = [
    'From: David Levy <david@scriptorium.test>',
    `To: ${from}`,
    'Subject: The inner letter',
    'Message-ID: <files-inner@scriptorium.test>',
    'MIME-Version: 1.0',
    multipart('mixed', [leaf({ type: 'text/plain', body: 'INNER WORDS: the inner letter carries a PDF of its own.\r\n' }), filePart({ type: 'application/pdf', name: 'inner.pdf', body: pdf })]),
  ].join('\r\n');
  // a Hebrew name in an encoded word, in Windows-1255
  const hebrew1255 = `=?windows-1255?B?${Buffer.from([0xe7, 0xf9, 0xe1, 0xe5, 0xef, 0x2e, 0x70, 0x64, 0x66]).toString('base64')}?=`;
  return {
    'files-plain': letter('files-plain', from, 'The papers for Friday', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'Here are the papers for Friday, and the valley from the ridge.\r\n' }),
      filePart({ type: 'application/pdf', name: 'report.pdf', body: pdf }),
      filePart({ type: 'text/plain', name: 'notes.txt', body: notes }),
      filePart({ type: 'text/csv', name: 'table.csv', body: table }),
      filePart({ type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'sheet.docx', body: docx }),
      filePart({ type: 'application/zip', name: 'archive.zip', body: docx }),
      filePart({ type: 'image/jpeg', name: 'landscape.jpg', body: landscape }),
    ])),
    'files-names': letter('files-names', from, 'Names from a stranger', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'Eight files whose names try things.\r\n' }),
      filePart({ type: 'application/pdf', name: 'חשבונית דצמבר.pdf', star: true, body: pdf }),
      filePart({ type: 'application/octet-stream', name: 'отчёт.docx', star: true, body: docx }),
      filePart({ type: 'text/plain', name: '../../.bashrc', star: true, body: notes }),
      filePart({ type: 'application/octet-stream', name: 'C:\\Users\\x\\evil.exe', star: true, body: program }),
      filePart({ type: 'text/plain', name: 'a\r\nBcc: evil@x.test\r\n.txt', star: true, body: notes }),
      filePart({ type: 'application/pdf', name: `${'long-name-'.repeat(24)}end.pdf`, star: true, body: pdf }),
      filePart({ type: 'application/octet-stream', name: 'invoice\u202efdp.exe', star: true, body: program }),
      filePart({ type: 'application/octet-stream', body: notes }),
    ])),
    'files-odd': letter('files-odd', from, 'Files sent in odd ways', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'OUTER WORDS: files the way other mail programs send them.\r\n' }),
      filePart({ type: 'application/pdf', name: 'inline.pdf', disposition: 'inline', body: pdf }),
      filePart({ type: 'application/pdf', name: 'typeonly.pdf', disposition: null, body: pdf }),
      filePart({ type: 'application/octet-stream', disposition: null, body: notes }),
      filePart({ type: 'text/calendar; method=REQUEST', disposition: null, body: Buffer.from('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n') }),
      ['Content-Type: application/pdf', `Content-Disposition: attachment; filename="${hebrew1255}"`, 'Content-Transfer-Encoding: base64', '', base64(pdf)].join('\r\n'),
      ['Content-Type: message/rfc822', 'Content-Disposition: inline', '', inner].join('\r\n'),
    ])),
    'files-hostile': letter('files-hostile', from, 'Files that are not what they say', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'Six files that pretend.\r\n' }),
      filePart({ type: 'application/pdf', name: 'invoice.pdf', body: program }),
      filePart({ type: 'application/x-desktop', name: 'run.desktop', body: desktop }),
      filePart({ type: 'text/html', name: 'page.html', body: page }),
      filePart({ type: 'application/x-sh', name: 'script.sh', body: script }),
      filePart({ type: 'application/vnd.ms-word.document.macroEnabled.12', name: 'macro.docm', body: docx }),
      // declared a web page, so it is a file and not a picture part; the name says JPEG
      filePart({ type: 'text/html', name: 'photo.jpg', body: page }),
    ])),
    'files-big': letter('files-big', from, 'A very large file', multipart('mixed', [
      leaf({ type: 'text/plain', body: 'One file of 24 MB.\r\n' }),
      filePart({ type: 'application/octet-stream', name: 'big.dat', body: big }),
    ])),
  };
}
export const FILE_LETTERS = 5;

/** Appends the seeded inbox, oldest first, to any IMAP server over TLS on the loopback. */
// ---- the HTML letters of step 8, built at seed time from tools/html-samples/emails

/** The eight HTML letters of "Fixtures and tests" in step 8, oldest first. */
async function htmlLetters({ canary, pictures }) {
  const read = (name) => readFile(path.join(HTML_SAMPLES, 'emails', `${name}.html`), 'utf8');
  const remote = (text) =>
    text
      .replaceAll('{{CANARY}}', `http://${HOST}:${canary}`)
      .replaceAll('https://track.northwind.example/', `http://${HOST}:${canary}/`)
      .replace(/https:\/\/(img\.northwind|cdn\.volna)\.example\//g, `http://${HOST}:${pictures}/`);
  const [newsletter, receipt, notification, dark, rtl, personal, hostile, shield] = await Promise.all([
    ...['newsletter', 'receipt', 'notification', 'dark', 'rtl', 'personal', 'hostile'].map(read),
    readFile(path.join(HTML_SAMPLES, 'source', 'shield.png')),
  ]);
  const html = (body) => leaf({ type: 'text/html', body: remote(body) });
  const plain = (body) => leaf({ type: 'text/plain', body });
  const long = newsletter.replace(/<!--row-->[^]*<!--\/row-->/, (row) => row.repeat(40));
  return {
    'html-newsletter': letter('html-newsletter', 'Northwind Coffee <news@northwind.example>', 'The winter roast is here', multipart('alternative', [
      plain('The winter roast is here.\r\n\r\nDark, slow and a little smoky. The first bag ships free until Sunday.\r\n\r\nOrder it: https://northwind.example/winter\r\n'),
      html(newsletter),
    ])),
    'html-receipt': letter('html-receipt', 'Papermill & Sons <orders@papermill.example>', 'Your receipt 2026-118-4471', html(receipt)),
    'html-notification': letter('html-notification', 'Harbor <no-reply@harbor.example>', 'A new sign-in to your account', multipart('alternative', [
      plain('Someone signed in to your Harbor account from a new device. If it was not you, change your password.\r\n'),
      multipart('related', [html(notification), leaf({ type: 'image/png', name: 'shield.png', body: shield, disposition: 'inline', cid: 'shield@harbor' })]),
    ])),
    'html-dark': letter('html-dark', '=?utf-8?B?' + Buffer.from('Волна').toString('base64') + '?= <hello@volna.example>', '=?utf-8?B?' + Buffer.from('Ваш вечерний плейлист готов').toString('base64') + '?=', html(dark)),
    'html-rtl': letter('html-rtl', '=?utf-8?B?' + Buffer.from('עיריית חיפה').toString('base64') + '?= <water@haifa.example>', '=?utf-8?B?' + Buffer.from('חשבון המים שלך מוכן').toString('base64') + '?=', multipart('alternative', [
      plain('חשבון המים שלך מוכן. אפשר לשלם באתר העירייה.\r\n'),
      html(rtl),
    ])),
    'html-personal': letter('html-personal', 'Miriam Halevi <miriam@example.org>', 'Re: Thursday', multipart('alternative', [
      plain('Hi David,\r\n\r\nThursday works for me. Shall we say *seven* at the usual place? I will bring the book I told you about.\r\n\r\nMiriam\r\n\r\nOn Mon, 14 Dec 2026 at 10:02, David Levy <david@example.com> wrote:\r\n> Are you free on Thursday?\r\n'),
      html(personal),
    ])),
    'html-hostile-look': letter('html-hostile-look', 'Scriptorium Security <security@evil.example>', 'Act now', html(hostile)),
    'html-long': letter('html-long', 'Northwind Coffee <news@northwind.example>', 'Everything in the shop this winter', html(long)),
  };
}

export async function seed({ port, canary, pictures = 1981, host = HOST, username = USER.username, password = USER.password }) {
  const client = new ImapFlow({
    host,
    port,
    secure: true,
    auth: { user: username, pass: password },
    tls: { rejectUnauthorized: false },
    logger: false,
    disableAutoIdle: true,
  });
  await client.connect();
  try {
    for (let i = 0; i < FILLERS; i++) await client.append('INBOX', filler(i), [], new Date(Date.UTC(2026, 10, 1, 12, i)));
    let minute = 0;
    // older than the picture letters, so the newest 30 stay what the tests of steps 3 to 7 expect
    for (const raw of Object.values(await htmlLetters({ canary, pictures }))) {
      await client.append('INBOX', Buffer.from(raw), [], new Date(Date.UTC(2026, 11, 5, 10, minute++)));
    }
    minute = 0;
    for (const raw of Object.values(await pictureLetters({ canary, pictures }))) {
      await client.append('INBOX', Buffer.from(raw), [], new Date(Date.UTC(2026, 11, 6, 10, minute++)));
    }
    for (const raw of Object.values(await fileLetters())) {
      await client.append('INBOX', Buffer.from(raw), [], new Date(Date.UTC(2026, 11, 6, 10, minute++)));
    }

    minute = 0;
    for (const name of FIXTURES) {
      const raw = (await readFile(path.join(HERE, 'fixtures', `${name}.eml`))).toString('latin1');
      const body = Buffer.from(raw.replaceAll('{{CANARY}}', `${HOST}:${canary}`), 'latin1');
      await client.append('INBOX', body, SEEN.has(name) ? ['\\Seen'] : [], new Date(Date.UTC(2026, 11, 7, 9, minute++)));
    }
  } finally {
    await client.logout();
  }
}

/** Runs `work` on the inbox over a client of its own, as another device would. */
export async function elsewhere(port, work, { host = HOST, username = USER.username, password = USER.password } = {}) {
  const client = new ImapFlow({ host, port, secure: true, auth: { user: username, pass: password }, tls: { rejectUnauthorized: false }, logger: false, disableAutoIdle: true });
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      return await work(client);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
}

/**
 * Starts hoodiecrow and the canary and seeds the inbox. Port 0 picks a free port.
 * `plaintext: true` starts a second, cleartext IMAP server without STARTTLS, for the error tests.
 * `oauth` names the SASL mechanisms for access tokens that the TLS server offers. `idle: false` leaves
 * IDLE out. `seeded: false` leaves the inbox empty. `move: false` and `uidplus: false` leave out MOVE
 * and UIDPLUS. `folders: 'named'` makes Archive and Trash with no special-use flag, `'none'` neither.
 */
export async function startTestServer({
  port = 0,
  canaryPort = 0,
  picturePort = 0,
  smtpPort = 0,
  smtpStarttlsPort = 0,
  filesSent = false,
  plaintext = false,
  oauth = ['XOAUTH2', 'OAUTHBEARER'],
  idle = true,
  uidValidity = 1,
  seeded = true,
  move = true,
  uidplus = true,
  folders = 'flagged',
} = {}) {
  let hits = 0;
  const canary = createServer((_req, res) => {
    hits++;
    res.writeHead(204).end();
  });
  const canaryAt = await listen(canary, canaryPort);

  // the picture server: tools/picture-samples/source, plus the cases a remote fetch must refuse
  const pictureRequests = [];
  const pictureServer = createServer(async (req, res) => {
    const name = new URL(req.url, 'http://x').pathname;
    pictureRequests.push({ path: name, headers: { ...req.headers } });
    if (name === '/to-canary') return void res.writeHead(302, { location: `http://${HOST}:${canaryAt}/banner.jpg` }).end();
    if (name === '/to-landscape') return void res.writeHead(302, { location: '/landscape.jpg' }).end();
    if (name === '/page.html') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Not a picture.</p>');
    if (name === '/huge.jpg') {
      const huge = Buffer.alloc(6 * 1024 * 1024);
      huge.set([0xff, 0xd8, 0xff]);
      return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(huge);
    }
    if (name === '/huge-unsized.jpg') {
      // no content-length: the reader must stop at 5 MB by itself
      res.writeHead(200, { 'content-type': 'image/jpeg', 'transfer-encoding': 'chunked' });
      for (let i = 0; i < 6; i++) res.write(Buffer.alloc(1024 * 1024, i === 0 ? 0xff : 0));
      return void res.end();
    }
    try {
      const file = path.basename(name);
      const bytes = await readFile(path.join(SAMPLES, file)).catch(() => readFile(path.join(HTML_SAMPLES, 'source', file)));
      res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  const picturesAt = await listen(pictureServer, picturePort);

  const options = (secure) => ({
    secureConnection: secure,
    plugins: ['SPECIAL-USE', 'LIST-STATUS', ...(uidplus ? ['UIDPLUS'] : []), ...(move ? ['MOVE'] : []), ...(idle ? ['IDLE'] : []), 'ENABLE', 'CONDSTORE', ...(secure && oauth.length ? ['SASL-IR', ...oauth] : [])],
    users: {
      [USER.username]: { password: USER.password },
      // no password anyone knows: this user signs in with the tokens the mock issues
      [OAUTH_USER]: { password: randomUUID(), xoauth2: { accessToken: randomUUID(), sessionTimeout: 3600_000 } },
    },
    storage: {
      INBOX: { uidvalidity: uidValidity },
      '': {
        separator: '/',
        folders: {
          Sent: { 'special-use': '\\Sent' },
          ...(folders === 'flagged' ? { Archive: { 'special-use': '\\Archive' }, Trash: { 'special-use': '\\Trash' } } : {}),
          ...(folders === 'named' ? { Archive: {}, Trash: {} } : {}),
          Drafts: { 'special-use': '\\Drafts' },
          Junk: { 'special-use': '\\Junk' },
        },
      },
    },
  });
  const imap = hoodiecrow(options(true));
  const imapAt = await listen(imap, port);
  let connectionsSeen = 0;
  imap.server.on('connection', () => connectionsSeen++);
  let plain = null;
  let plainAt = null;
  if (plaintext) {
    plain = hoodiecrow(options(false));
    plainAt = await listen(plain, 0);
  }
  if (seeded) await seed({ port: imapAt, canary: canaryAt, pictures: picturesAt });
  // SMTP: TLS from the first byte, and STARTTLS; a letter to alice lands in her inbox
  const smtp = await startSmtpServer({ port: smtpPort, secure: true, imap, filesSent });
  const smtpStarttls = await startSmtpServer({ port: smtpStarttlsPort, secure: false, imap, filesSent });

  return {
    host: HOST,
    port: imapAt,
    plaintextPort: plainAt,
    canaryPort: canaryAt,
    canaryHits: () => hits,
    picturePort: picturesAt,
    pictureHits: () => pictureRequests.length,
    /** The headers of each request the picture server saw, in order, with its path. */
    pictureHeaders: () => pictureRequests.map((r) => ({ ...r })),
    smtpPort: smtp.port,
    smtpStarttlsPort: smtpStarttls.port,
    /** What the two SMTP servers took, in order. */
    smtpMessages: () => [...smtp.messages, ...smtpStarttls.messages],
    /** The hoodiecrow server, for a test that looks at its folders. */
    imap,
    /** A letter arrives in the inbox, as from another client: an idle client hears EXISTS. */
    deliver: (raw, { date, flags } = {}) => imap.appendMessage('INBOX', flags ?? [], date ?? new Date(), Buffer.isBuffer(raw) ? raw.toString('binary') : raw),
    /** Destroys the socket of every IMAP connection, as a network that drops them. */
    drop: () => {
      for (const connection of imap.connections) connection.socket.destroy();
    },
    /** Another device reads the letter with this inbox UID: \\Seen is set over a connection of its own. */
    readElsewhere: (uid) => elsewhere(imapAt, (c) => c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true })),
    /** Another device removes the letter with this inbox UID for good: flagged \\Deleted and expunged by UID. */
    removeElsewhere: (uid) => elsewhere(imapAt, (c) => c.messageDelete(String(uid), { uid: true })),
    /** How many TCP connections the IMAP server has accepted since it started. */
    connectionsSeen: () => connectionsSeen,
    /** The one access token the IMAP and SMTP servers accept for this user from now on. */
    setToken: (user, accessToken) => {
      if (imap.users[user]?.xoauth2) imap.users[user].xoauth2.accessToken = accessToken;
      if (user === OAUTH_USER) for (const s of [smtp, smtpStarttls]) s.setToken(accessToken);
    },
    close: () =>
      Promise.all([
        new Promise((r) => imap.close(r)),
        smtp.close(),
        smtpStarttls.close(),
        plain ? new Promise((r) => plain.close(r)) : null,
        new Promise((r) => {
          canary.closeAllConnections();
          canary.close(r);
        }),
        new Promise((r) => {
          pictureServer.closeAllConnections();
          pictureServer.close(r);
        }),
      ]).then(() => {
        // node --test keeps every finished test's hooks, and they hold this object: let the seeded
        // mailboxes go, or each test of a file keeps 100 MB or more until the file ends
        imap.storage = null;
        imap.options.storage = null;
        imap.folderCache = Object.create(null);
      }),
  };
}

const runDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runDirectly && process.argv[2] === '--seed') {
  const port = Number(process.argv[3]);
  await seed({ port, canary: 1980, pictures: 1981 });
  console.log(`Seeded ${FIXTURES.length + FILLERS + PICTURE_LETTERS + FILE_LETTERS} letters into ${HOST} port ${port} as ${USER.username}.`);
} else if (runDirectly) {
  const filesSent = process.argv.includes('--files-sent');
  const idle = !process.argv.includes('--no-idle');
  const move = !process.argv.includes('--no-move');
  const uidplus = !process.argv.includes('--no-uidplus');
  const folders = process.argv.find((a) => a.startsWith('--folders='))?.slice('--folders='.length) ?? 'flagged';
  const tokenLife = Number(process.argv.find((a) => a.startsWith('--token-life='))?.slice('--token-life='.length) ?? 3600);
  // a new UIDVALIDITY at each start, as a real server gives a mailbox it built again
  const uidValidity = Math.floor(Date.now() / 1000);
  const server = await startTestServer({ port: 1993, canaryPort: 1980, picturePort: 1981, smtpPort: 1465, smtpStarttlsPort: 1587, filesSent, idle, uidValidity, move, uidplus, folders });
  const mock = await startOAuthMock({
    port: 1982,
    onToken: (email, token) => {
      server.setToken(email, token);
      console.log(`Mock Google issued an access token for ${email}.`);
    },
  });
  mock.lifetime = tokenLife;
  console.log(`Scriptorium test mail server on ${server.host} port ${server.port}, TLS (self-signed).`);
  console.log(`Sign in as ${USER.address}: user name ${USER.username}, password ${USER.password}.`);
  console.log(`Mock Google on ${mock.url}. Sign in with Google as ${OAUTH_USER} after starting the app with:`);
  console.log(`  SCRIPTORIUM_OAUTH_MOCK=${mock.url} npm run dev`);
  console.log(`Pictures on port ${server.picturePort}: start the app with SCRIPTORIUM_PICTURE_TEST_ORIGIN=http://${server.host}:${server.picturePort} to fetch from it.`);
  console.log(`SMTP on port ${server.smtpPort} (TLS) and ${server.smtpStarttlsPort} (STARTTLS)${filesSent ? ', filing a copy of each letter in Sent' : ''}.`);
  if (!idle) console.log('The IMAP server does not offer IDLE.');
  if (!move || !uidplus) console.log(`The IMAP server does not offer ${[!move && 'MOVE', !uidplus && 'UIDPLUS'].filter(Boolean).join(' or ')}.`);
  if (folders !== 'flagged') console.log(folders === 'named' ? 'Archive and Trash have no special-use flag.' : 'There is no Archive and no Trash.');
  if (tokenLife !== 3600) console.log(`Access tokens live ${tokenLife} s.`);
  console.log(`Canary on port ${server.canaryPort}. Ctrl+C stops them all.`);
  console.log('Type drop, token or revoke and Enter: drop the IMAP connections, change the OAuth token, revoke every sign-in.');
  createInterface({ input: process.stdin }).on('line', (line) => {
    const command = line.trim();
    if (command === 'drop') {
      const n = server.imap.connections.size;
      server.drop();
      console.log(`Dropped ${n} IMAP connection${n === 1 ? '' : 's'}.`);
    } else if (command === 'token') {
      server.setToken(OAUTH_USER, `changed-${randomUUID()}`);
      console.log(`The access token of ${OAUTH_USER} changed on the server.`);
    } else if (command === 'revoke') {
      // as Google does: the refresh tokens and the access tokens they gave stop working together
      mock.revokeAll();
      server.setToken(OAUTH_USER, `revoked-${randomUUID()}`);
      console.log('Every sign-in at the mock is revoked, and the access token no longer opens the mailbox.');
    } else if (command) {
      console.log(`Unknown command: ${command}. Type drop, token or revoke.`);
    }
  });
  const stop = async () => {
    console.log(`Canary hits: ${server.canaryHits()}. Picture server hits: ${server.pictureHits()}. Letters taken by SMTP: ${server.smtpMessages().length}.`);
    await Promise.all([server.close(), mock.close()]);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
