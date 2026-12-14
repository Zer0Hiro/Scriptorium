// A local IMAP server with a seeded inbox, for the tests and for running the app by hand.
// Hoodiecrow runs in this process with its own self-signed certificate; the canary is a plain HTTP
// server that counts every request. Nothing in the app may ever reach it.
//
//   npm run mail:server   listens on 127.0.0.1:1993 (IMAP over TLS), canary on 1980
//   node tools/mail-test/server.mjs --seed 19993   seeds another server there (the Dovecot check)
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import hoodiecrow from 'hoodiecrow-imap';
import { ImapFlow } from 'imapflow';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
export const USER = { address: 'alice@scriptorium.test', username: 'alice', password: 's3cret' };

/** Oldest first. `seen` letters go in with \Seen. */
const FIXTURES = [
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

/** Appends the seeded inbox, oldest first, to any IMAP server over TLS on the loopback. */
export async function seed({ port, canary, host = HOST, username = USER.username, password = USER.password }) {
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
    for (const name of FIXTURES) {
      const raw = (await readFile(path.join(HERE, 'fixtures', `${name}.eml`))).toString('latin1');
      const body = Buffer.from(raw.replaceAll('{{CANARY}}', `${HOST}:${canary}`), 'latin1');
      await client.append('INBOX', body, SEEN.has(name) ? ['\\Seen'] : [], new Date(Date.UTC(2026, 11, 7, 9, minute++)));
    }
  } finally {
    await client.logout();
  }
}

/**
 * Starts hoodiecrow and the canary and seeds the inbox. Port 0 picks a free port.
 * `plaintext: true` starts a second, cleartext IMAP server without STARTTLS, for the error tests.
 */
export async function startTestServer({ port = 0, canaryPort = 0, plaintext = false } = {}) {
  let hits = 0;
  const canary = createServer((_req, res) => {
    hits++;
    res.writeHead(204).end();
  });
  const canaryAt = await listen(canary, canaryPort);

  const options = (secure) => ({
    secureConnection: secure,
    plugins: ['SPECIAL-USE', 'LIST-STATUS', 'UIDPLUS', 'IDLE', 'ENABLE', 'CONDSTORE'],
    users: { [USER.username]: { password: USER.password } },
    storage: {
      INBOX: {},
      '': {
        separator: '/',
        folders: {
          Sent: { 'special-use': '\\Sent' },
          Archive: { 'special-use': '\\Archive' },
          Trash: { 'special-use': '\\Trash' },
          Drafts: { 'special-use': '\\Drafts' },
          Junk: { 'special-use': '\\Junk' },
        },
      },
    },
  });
  const imap = hoodiecrow(options(true));
  const imapAt = await listen(imap, port);
  let plain = null;
  let plainAt = null;
  if (plaintext) {
    plain = hoodiecrow(options(false));
    plainAt = await listen(plain, 0);
  }
  await seed({ port: imapAt, canary: canaryAt });

  return {
    host: HOST,
    port: imapAt,
    plaintextPort: plainAt,
    canaryPort: canaryAt,
    canaryHits: () => hits,
    close: () =>
      Promise.all([
        new Promise((r) => imap.close(r)),
        plain ? new Promise((r) => plain.close(r)) : null,
        new Promise((r) => {
          canary.closeAllConnections();
          canary.close(r);
        }),
      ]).then(() => undefined),
  };
}

const runDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runDirectly && process.argv[2] === '--seed') {
  const port = Number(process.argv[3]);
  await seed({ port, canary: 1980 });
  console.log(`Seeded ${FIXTURES.length + FILLERS} letters into ${HOST} port ${port} as ${USER.username}.`);
} else if (runDirectly) {
  const server = await startTestServer({ port: 1993, canaryPort: 1980 });
  console.log(`Scriptorium test mail server on ${server.host} port ${server.port}, TLS (self-signed).`);
  console.log(`Sign in as ${USER.address}: user name ${USER.username}, password ${USER.password}.`);
  console.log(`Canary on port ${server.canaryPort}. Ctrl+C stops both.`);
  const stop = async () => {
    console.log(`Canary hits: ${server.canaryHits()}.`);
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
