import assert from 'node:assert/strict';
import type { ImapFlow } from 'imapflow';
import { after, before, describe, it } from 'node:test';
import type { Inbox, LetterRef, LetterSummary, PaperId, ServerSettings } from '../shared/ipc.ts';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BIG_FILE_BYTES, elsewhere, seededBytes, startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { folderPath, folderState } from './folders.ts';
import { createEnclosureStore } from './enclosures.ts';
import { createSession, makeFolder, partSources, markSeen, moveLetter, readBody, readFolders, readInbox, readPage, readPicture, savePart, type Session } from './imap.ts';

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/** One server per suite, with a fresh seeded inbox. */
function withServer(): { server: () => TestServer; settings: () => ServerSettings } {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(() => server.close());
  return {
    server: () => server,
    settings: () => ({ host: server.host, port: server.port, security: 'tls', username: USER.username }),
  };
}

async function using<T>(session: Session, work: (s: Session) => Promise<T>): Promise<T> {
  try {
    return await work(session);
  } finally {
    await session.close();
  }
}

const bySubject = (inbox: Inbox, subject: string): LetterSummary => {
  const letter = inbox.letters.find((l) => l.subject === subject);
  assert.ok(letter, `no letter "${subject}"`);
  return letter;
};

describe('sign-in and folders', () => {
  const t = withServer();
  it('signs in and finds Sent, Archive and Trash by their flags', async () => {
    const folders = await using(createSession(t.settings(), { kind: 'password', password: USER.password }), (s) => s.run(readFolders));
    assert.equal(folders.sent, 'Sent');
    assert.deepEqual(folders.kept, { path: 'Archive', byServer: true });
    assert.deepEqual(folders.burned, { path: 'Trash', byServer: true });
    assert.equal(folders.canMove, true);
  });
});

describe('the inbox', () => {
  const t = withServer();
  let inbox: Awaited<ReturnType<typeof readInbox>>;
  before(async () => {
    inbox = await using(createSession(t.settings(), { kind: 'password', password: USER.password }), (s) => s.run(readInbox));
  });

  it('holds the newest 30 of 73, newest first, with the totals', () => {
    assert.equal(inbox.letters.length, 30);
    assert.equal(inbox.total, 73);
    assert.equal(inbox.unseen, 72);
    assert.equal(inbox.letters[0]!.subject, 'You have read this one');
    const uids = inbox.letters.map((l) => l.uid);
    assert.deepEqual(uids, [...uids].sort((a, b) => b - a));
    assert.equal(inbox.letters.at(-1)!.subject, 'Ваш вечерний плейлист готов');
  });

  it('gives the watch a mark one above its highest UID', () => {
    const highest = Math.max(...inbox.letters.map((l) => l.uid));
    assert.deepEqual(inbox.mark, { uidValidity: inbox.letters[0]!.uidValidity, next: highest + 1 });
  });

  it('sorts newsletters from letters by their list headers', () => {
    assert.equal(bySubject(inbox, 'The Paper Mill: winter issue').sort, 'leaflet');
    assert.equal(bySubject(inbox, 'Guild bulletin for December').sort, 'leaflet');
    assert.equal(bySubject(inbox, 'Your order 2291 has shipped').sort, 'letter');
    assert.equal(bySubject(inbox, 'Friday supper').sort, 'letter');
  });

  it('decodes Russian and Hebrew subjects and names', () => {
    const ru = bySubject(inbox, 'Письмо из Новгорода');
    assert.equal(ru.from.name, 'Иван Петров');
    const he = bySubject(inbox, 'מכתב מירושלים');
    assert.equal(he.from.name, 'דוד לוי');
  });

  it('marks read letters, counts attachments, and fills in a missing subject and name', () => {
    assert.equal(bySubject(inbox, 'You have read this one').seen, true);
    assert.equal(bySubject(inbox, 'The lamp oil has arrived').seen, false);
    assert.equal(bySubject(inbox, 'The quarterly report').attachments, 1);
    const none = bySubject(inbox, '(no subject)');
    assert.deepEqual(none.from, { name: 'nobody@scriptorium.test', address: 'nobody@scriptorium.test' });
  });
});

describe('letter bodies', () => {
  const t = withServer();
  let session: Session;
  let inbox: Inbox;
  before(async () => {
    session = createSession(t.settings(), { kind: 'password', password: USER.password });
    inbox = await session.run(readInbox);
  });
  after(() => session.close());
  const body = (subject: string) => session.run((c) => readBody(c, 'INBOX', bySubject(inbox, subject)));

  it('gives the heading a reply needs', async () => {
    const { heading } = await body('Friday supper');
    assert.equal(heading.messageId, '<thread-3@scriptorium.test>');
    assert.deepEqual(heading.references, ['<thread-1@scriptorium.test>', '<thread-2@scriptorium.test>']);
    assert.deepEqual(heading.replyTo, [{ name: 'Levy Household', address: 'household@scriptorium.test' }]);
    assert.deepEqual(heading.to.map((p) => p.address), ['alice@scriptorium.test', 'miriam@scriptorium.test']);
    assert.deepEqual(heading.cc.map((p) => p.address), ['ruth@scriptorium.test', 'alice@scriptorium.test']);
    const plain = await body('(no subject)');
    assert.equal(plain.heading.messageId, '<no-subject@scriptorium.test>'); // the fixture has one
    assert.deepEqual(plain.heading.references, []);
  });

  it('gives plain text, converted to UTF-8 whatever the charset', async () => {
    const ru = await body('Письмо из Новгорода');
    assert.notEqual(ru.content.text, null);
    assert.match((ru.content.text ?? ''), /Пишу тебе из Новгорода/);
    const he = await body('מכתב מירושלים');
    assert.match((he.content.text ?? ''), /אני כותב לך מירושלים/);
    assert.ok(!(he.content.text ?? '\r').includes('\r'), 'line ends are \n only');
  });

  it('gives both parts of an alternative', async () => {
    const alt = await body('Two ways of saying it');
    assert.notEqual(alt.content.text, null);
    assert.match((alt.content.text ?? ''), /PLAIN PART WINS/);
    assert.notEqual(alt.content.html, null, 'the HTML part comes too: the page decides which form shows');
  });

  it('gives the HTML exactly as sent when there is no plain part', async () => {
    const hostile = await body('Confirm your account');
    assert.equal(hostile.content.text, null);
    assert.notEqual(hostile.content.html, null);
    assert.match((hostile.content.html ?? ''), /<img src="http:\/\/127\.0\.0\.1:\d+\/pixel\.gif"/);
  });

  it('cuts a long letter at 512 kB and says so', async () => {
    const long = await body('A very long letter');
    assert.equal(long.truncated.text, true);
    const text = (long.content.text ?? '');
    assert.ok(Buffer.byteLength(text) <= 512 * 1024 && Buffer.byteLength(text) > 500 * 1024);
    assert.ok(!text.endsWith('\uFFFD'));
  });

  it('names an attachment without downloading it', async () => {
    const report = await body('The quarterly report');
    assert.deepEqual(report.attachments, [{ part: '2', name: 'report.pdf', type: 'application/pdf', bytes: 2999 }]);
    assert.match((report.content.text ?? ''), /The report is enclosed/);
  });

  it('reports a letter that is gone', async () => {
    const ref = { box: 'inbox' as const, uidValidity: inbox.letters[0]!.uidValidity, uid: 9999 };
    await assert.rejects(session.run((c) => readBody(c, 'INBOX', ref)), { kind: 'letter-gone' });
    await assert.rejects(session.run((c) => readBody(c, 'INBOX', { ...ref, uid: inbox.letters[0]!.uid, uidValidity: '777' })), { kind: 'letter-gone' });
  });
});

describe('the forms of an HTML letter', () => {
  const t = withServer();
  let session: Session;
  let letters: LetterSummary[];
  before(async () => {
    session = createSession(t.settings(), { kind: 'password', password: USER.password });
    const first = await session.run((c) => readPage(c, 'INBOX', 'inbox', null));
    const second = await session.run((c) => readPage(c, 'INBOX', 'inbox', first.letters.at(-1)!));
    letters = [...first.letters, ...second.letters];
  });
  after(() => session.close());
  const body = (subject: string) => {
    const letter = letters.find((l) => l.subject === subject);
    assert.ok(letter, `no letter "${subject}"`);
    return session.run((c) => readBody(c, 'INBOX', letter));
  };

  it('gives both parts of html-newsletter', async () => {
    const { content } = await body('The winter roast is here');
    assert.match(content.text ?? '', /winter roast is here/);
    assert.match(content.html ?? '', /<table/);
  });

  it('gives the HTML alone for html-receipt', async () => {
    const { content } = await body('Your receipt 2026-118-4471');
    assert.equal(content.text, null);
    assert.match(content.html ?? '', /<table/);
  });

  it('gives the text alone for plain-english', async () => {
    const { content } = await body('The lamp oil has arrived');
    assert.notEqual(content.text, null);
    assert.equal(content.html, null);
  });

  it('gives no text for a plain part of white space', async () => {
    const raw = [
      'From: Somebody <somebody@scriptorium.test>', 'To: alice@scriptorium.test', 'Subject: Blank words', 'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="b"', '', '--b', 'Content-Type: text/plain; charset=utf-8', '', ' \r\n\t\r\n',
      '--b', 'Content-Type: text/html; charset=utf-8', '', '<p>Only here.</p>', '--b--', '',
    ].join('\r\n');
    await elsewhere(t.server().port, (c: ImapFlow) => c.append('INBOX', raw));
    const inbox = await session.run(readInbox);
    const { content } = await session.run((c) => readBody(c, 'INBOX', bySubject(inbox, 'Blank words')));
    assert.equal(content.text, null);
    assert.match(content.html ?? '', /Only here/);
  });
});

describe('files with letters', () => {
  const t = withServer();
  let session: Session;
  let inbox: Inbox;
  before(async () => {
    session = createSession(t.settings(), { kind: 'password', password: USER.password });
    inbox = await session.run(readInbox);
  });
  after(() => session.close());
  const files = async (subject: string) => {
    const b = await session.run((c) => readBody(c, 'INBOX', bySubject(inbox, subject)));
    return { names: b.attachments.map((a) => a.name), pictures: b.pictures.map((p) => p.name), body: (b.content.text ?? ''), b };
  };
  const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, '../../tools/mail-test/fixtures/files', name));
  const save = (subject: string, part: string, dir: string) =>
    session.run((c) => savePart(c, 'INBOX', bySubject(inbox, subject), part, dir, new AbortController().signal));

  it('files-plain: five files and one picture, and the row counts six', async () => {
    const f = await files('The papers for Friday');
    assert.deepEqual(f.names, ['report.pdf', 'notes.txt', 'table.csv', 'sheet.docx', 'archive.zip']);
    assert.deepEqual(f.pictures, ['landscape.jpg']);
    assert.equal(bySubject(inbox, 'The papers for Friday').attachments, 6);
  });

  it('files-names: every name comes cleaned', async () => {
    const f = await files('Names from a stranger');
    assert.deepEqual(f.names.slice(0, 5), ['חשבונית דצמבר.pdf', 'отчёт.docx', 'bashrc', 'evil.exe', 'a Bcc_ evil@x.test .txt']);
    assert.equal(f.names[5]!.length, 120);
    assert.ok(f.names[5]!.endsWith('.pdf'));
    assert.deepEqual(f.names.slice(6), ['invoicefdp.exe', 'attachment']);
    assert.equal(bySubject(inbox, 'Names from a stranger').attachments, 8);
  });

  it('files-odd: inline and nameless parts are files, and an attached letter is one file', async () => {
    const f = await files('Files sent in odd ways');
    assert.deepEqual(f.names, ['inline.pdf', 'typeonly.pdf', 'attachment', 'invite.ics', 'חשבון.pdf', 'letter.eml']);
    assert.match(f.body, /OUTER WORDS/);
    assert.doesNotMatch(f.body, /INNER WORDS/);
    assert.equal(bySubject(inbox, 'Files sent in odd ways').attachments, 6);
  });

  it('files-hostile: six files, none of them a picture', async () => {
    const f = await files('Files that are not what they say');
    assert.deepEqual(f.names, ['invoice.pdf', 'run.desktop', 'page.html', 'script.sh', 'macro.docm', 'photo.jpg']);
    assert.deepEqual(f.pictures, []);
  });

  it('counts the pictures a letter shows in its words as no file', () => {
    assert.equal(bySubject(inbox, 'Pictures between the words').attachments, 1);
    assert.equal(bySubject(inbox, 'The valley and the chart').attachments, 3);
  });

  it('saves a part with the bytes the sender sent, 0600, under the walker name', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'saved-'));
    const report = await save('The papers for Friday', '2', dir);
    assert.equal(report.name, 'report.pdf');
    assert.deepEqual(readFileSync(report.path), fixture('report.pdf'));
    assert.equal(statSync(report.path).mode & 0o777, 0o600);
    const again = await save('The papers for Friday', '2', dir);
    assert.equal(again.name, 'report (2).pdf');
    const sneaky = await save('Names from a stranger', '4', dir);
    assert.equal(sneaky.path, path.join(dir, 'bashrc'));
    const letter = await save('Files sent in odd ways', '7', dir);
    assert.equal(letter.name, 'letter.eml');
    assert.match(readFileSync(letter.path, 'utf8'), /^From: David Levy/);
    assert.deepEqual(readdirSync(dir).sort(), ['bashrc', 'letter.eml', 'report (2).pdf', 'report.pdf']);
  });

  it('saves the 24 MB file byte for byte', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'saved-'));
    const big = await save('A very large file', '2', dir);
    assert.equal(big.bytes, BIG_FILE_BYTES);
    const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    assert.equal(hash(readFileSync(big.path)), hash(seededBytes(BIG_FILE_BYTES)));
  });

  it('refuses a part the letter does not have, and the body part', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'saved-'));
    await assert.rejects(save('The papers for Friday', '9', dir), { kind: 'letter-gone' });
    await assert.rejects(save('The papers for Friday', '1', dir), { kind: 'letter-gone' });
    await assert.rejects(save('Files sent in odd ways', '7.2', dir), { kind: 'letter-gone' });
    assert.deepEqual(readdirSync(dir), []);
  });

  it('forwards a letter\'s files into a paper, byte for byte, and leaves out the 24 MB one unread', async () => {
    const store = createEnclosureStore(mkdtempSync(path.join(tmpdir(), 'enclosures-')));
    const paper = 'forward' as PaperId;
    const { b } = await files('The papers for Friday');
    const parts = [...b.attachments.map((a) => a.part), ...b.pictures.map((p) => p.part)];
    const done = await session.run(async (c) => store.add(paper, [], await partSources(c, 'INBOX', bySubject(inbox, 'The papers for Friday'), parts)));
    assert.deepEqual(done.added.map((e) => e.name), ['report.pdf', 'notes.txt', 'table.csv', 'sheet.docx', 'archive.zip', 'landscape.jpg']);
    assert.deepEqual(done.left, []);
    assert.deepEqual(Buffer.from(await store.read(paper, done.added[0]!.id)), fixture('report.pdf'));
    const big = await session.run(async (c) => store.add(paper, done.added, await partSources(c, 'INBOX', bySubject(inbox, 'A very large file'), ['2'])));
    // the size is the server's structure read as decoded: within a line break or two of the file's
    assert.deepEqual(big.added, []);
    assert.equal(big.left.length, 1);
    assert.equal(big.left[0]!.why, 'too-large');
    assert.ok(Math.abs(big.left[0]!.bytes! - BIG_FILE_BYTES) < 100);
    await assert.rejects(session.run(async (c) => partSources(c, 'INBOX', bySubject(inbox, 'The papers for Friday'), ['9'])), { kind: 'letter-gone' });
  });
});

describe('read state', () => {
  const t = withServer();
  it('keeps \\Seen after a new connection', async () => {
    const first = createSession(t.settings(), { kind: 'password', password: USER.password });
    const inbox = await first.run(readInbox);
    const letter = bySubject(inbox, 'The lamp oil has arrived');
    await first.run((c) => markSeen(c, 'INBOX', letter));
    await first.close();
    const again = await using(createSession(t.settings(), { kind: 'password', password: USER.password }), (s) => s.run(readInbox));
    assert.equal(bySubject(again, 'The lamp oil has arrived').seen, true);
    assert.equal(again.unseen, inbox.unseen - 1);
  });
});

describe('sessions', () => {
  const t = withServer();
  it('runs operations in order and reconnects after being cancelled', async () => {
    const session = createSession(t.settings(), { kind: 'password', password: USER.password });
    const controller = new AbortController();
    const cancelled = session.run(readInbox, controller.signal);
    controller.abort();
    await assert.rejects(cancelled, { kind: 'cancelled' });
    const inbox = await using(session, (s) => s.run(readInbox));
    assert.equal(inbox.letters.length, 30);
  });
});

describe('an empty inbox', () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer({ seeded: false });
  });
  after(() => server.close());

  it('gives the watch the mark 1', async () => {
    const settings: ServerSettings = { host: server.host, port: server.port, security: 'tls', username: USER.username };
    const inbox = await using(createSession(settings, { kind: 'password', password: USER.password }), (s) => s.run(readInbox));
    assert.equal(inbox.letters.length, 0);
    assert.equal(inbox.mark.next, 1);
  });
});

// ---- step 6a: moving letters between the three boxes, and reading a box a page at a time

const passwordSession = (server: TestServer) =>
  createSession({ host: server.host, port: server.port, security: 'tls', username: USER.username }, { kind: 'password', password: USER.password });
/** The subjects a folder holds, as another client sees it. */
const subjectsIn = (server: TestServer, path: string): string[] =>
  (server.imap.getMailbox(path)?.messages ?? []).map((m: { raw: string }) => /\r?\nSubject: ([^\r\n]*)/i.exec('\r\n' + m.raw)?.[1] ?? '');
const uidsIn = (server: TestServer, path: string): number[] => (server.imap.getMailbox(path)?.messages ?? []).map((m: { uid: number }) => m.uid);
const letterIn = (inbox: Inbox, subject: string): LetterRef => {
  const { box, uidValidity, uid } = bySubject(inbox, subject);
  return { box, uidValidity, uid };
};

describe('moving a letter', () => {
  const t = withServer();
  let session: Session;
  before(() => {
    session = passwordSession(t.server());
  });
  after(() => session.close());

  it('moves a letter from the inbox to Archive, where its reference opens it', async () => {
    const inbox = await session.run(readInbox);
    const ref = letterIn(inbox, 'The lamp oil has arrived');
    const moved = await session.run((c) => moveLetter(c, 'INBOX', ref, 'Archive', 'kept'));
    assert.ok(moved, 'the server gave the new UID');
    assert.equal(moved.box, 'kept');
    assert.ok(!subjectsIn(t.server(), 'INBOX').includes('The lamp oil has arrived'));
    assert.ok(subjectsIn(t.server(), 'Archive').includes('The lamp oil has arrived'));
    const body = await session.run((c) => readBody(c, 'Archive', moved));
    assert.match((body.content.text ?? ''), /lamp oil/i);
  });

  it('reads, marks read and fetches a picture of a kept letter', async () => {
    const inbox = await session.run(readInbox);
    const ref = letterIn(inbox, 'The valley and the chart');
    const moved = await session.run((c) => moveLetter(c, 'INBOX', ref, 'Archive', 'kept'));
    assert.ok(moved);
    const body = await session.run((c) => readBody(c, 'Archive', moved));
    assert.equal(body.pictures.length, 2);
    const picture = await session.run((c) => readPicture(c, 'Archive', moved, body.pictures[0]!.part));
    assert.equal(picture.type, 'image/jpeg');
    await session.run((c) => markSeen(c, 'Archive', moved));
    const page = await session.run((c) => readPage(c, 'Archive', 'kept', null));
    assert.equal(page.letters.find((l) => l.uid === moved.uid)?.seen, true);
  });

  it('refuses a UID that is not there and a changed UIDVALIDITY, and moves nothing', async () => {
    const inbox = await session.run(readInbox);
    const before = { inbox: subjectsIn(t.server(), 'INBOX').length, archive: subjectsIn(t.server(), 'Archive').length };
    const ref = inbox.letters[0]!;
    await assert.rejects(session.run((c) => moveLetter(c, 'INBOX', { ...ref, uid: 99999 }, 'Archive', 'kept')), { kind: 'letter-gone' });
    await assert.rejects(session.run((c) => moveLetter(c, 'INBOX', { ...ref, uidValidity: '777' }, 'Archive', 'kept')), { kind: 'letter-gone' });
    assert.deepEqual({ inbox: subjectsIn(t.server(), 'INBOX').length, archive: subjectsIn(t.server(), 'Archive').length }, before);
  });

  it('answers no-folder when the destination went, and the letter stays', async () => {
    await elsewhere(t.server().port, (c: ImapFlow) => c.mailboxDelete('Trash'));
    const inbox = await session.run(readInbox);
    const ref = inbox.letters[0]!;
    await assert.rejects(session.run((c) => moveLetter(c, 'INBOX', ref, 'Trash', 'burned')), { kind: 'no-folder' });
    assert.ok(uidsIn(t.server(), 'INBOX').includes(ref.uid));
  });

  it('makes a folder once, however often it is asked', async () => {
    await session.run((c) => makeFolder(c, 'Trash'));
    await session.run((c) => makeFolder(c, 'Trash'));
    const folders = await session.run(readFolders);
    assert.equal([...folders.paths].filter((p) => p === 'Trash').length, 1);
  });
});

describe('moving without MOVE', () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer({ move: false });
  });
  after(() => server.close());

  it('moves the one letter and leaves a letter another client flagged \\Deleted', async () => {
    const session = passwordSession(server);
    try {
      const inbox = await session.run(readInbox);
      const [kept, flagged] = [inbox.letters[0]!, inbox.letters[1]!];
      await elsewhere(server.port, (c: ImapFlow) => c.messageFlagsAdd(String(flagged.uid), ['\\Deleted'], { uid: true }));
      assert.equal((await session.run(readFolders)).canMove, true);
      await session.run((c) => moveLetter(c, 'INBOX', kept, 'Archive', 'kept'));
      const left = uidsIn(server, 'INBOX');
      assert.ok(!left.includes(kept.uid));
      assert.ok(left.includes(flagged.uid), 'the flagged letter is still in the inbox');
      assert.ok(subjectsIn(server, 'Archive').includes(kept.subject));
    } finally {
      await session.close();
    }
  });
});

describe('a server with neither MOVE nor UIDPLUS', () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer({ move: false, uidplus: false });
  });
  after(() => server.close());

  it('cannot move, and nothing is sent', async () => {
    const session = passwordSession(server);
    try {
      assert.equal((await session.run(readFolders)).canMove, false);
      const inbox = await session.run(readInbox);
      const before = subjectsIn(server, 'INBOX').length;
      await assert.rejects(session.run((c) => moveLetter(c, 'INBOX', inbox.letters[0]!, 'Archive', 'kept')), { kind: 'cannot-move' });
      assert.equal(subjectsIn(server, 'INBOX').length, before);
      assert.equal(subjectsIn(server, 'Archive').length, 0);
    } finally {
      await session.close();
    }
  });
});

describe('a box a page at a time', () => {
  const t = withServer();
  let session: Session;
  before(() => {
    session = passwordSession(t.server());
  });
  after(() => session.close());

  it('pages through the inbox: 30, 30, then the 5 before them with no older', async () => {
    const inbox = await session.run(readInbox);
    const first = await session.run((c) => readPage(c, 'INBOX', 'inbox', null));
    assert.deepEqual(first.letters.map((l) => l.uid), inbox.letters.map((l) => l.uid));
    assert.equal(first.older, true);
    assert.equal(first.total, inbox.total);
    const second = await session.run((c) => readPage(c, 'INBOX', 'inbox', first.letters.at(-1)!));
    assert.equal(second.letters.length, 30);
    assert.equal(second.older, true);
    const third = await session.run((c) => readPage(c, 'INBOX', 'inbox', second.letters.at(-1)!));
    assert.equal(third.letters.length, inbox.total - 60);
    assert.equal(third.older, false);
    const seen = new Set([...first.letters, ...second.letters, ...third.letters].map((l) => l.uid));
    assert.equal(seen.size, inbox.total, 'no letter twice');
    assert.ok(Math.max(...second.letters.map((l) => l.uid)) < Math.min(...first.letters.map((l) => l.uid)));
    const past = await session.run((c) => readPage(c, 'INBOX', 'inbox', third.letters.at(-1)!));
    assert.deepEqual({ letters: past.letters, older: past.older }, { letters: [], older: false });
  });

  it('pages on from a letter that was removed', async () => {
    const first = await session.run((c) => readPage(c, 'INBOX', 'inbox', null));
    const oldest = first.letters.at(-1)!;
    await t.server().removeElsewhere(oldest.uid);
    const next = await session.run((c) => readPage(c, 'INBOX', 'inbox', oldest));
    assert.equal(next.letters.length, 30);
    assert.ok(next.letters.every((l) => l.uid < oldest.uid));
  });

  it('gives an empty page for an empty folder', async () => {
    const page = await session.run((c) => readPage(c, 'Trash', 'burned', null));
    assert.deepEqual({ letters: page.letters, older: page.older }, { letters: [], older: false });
  });
});

describe('folders without flags', () => {
  it('suggests the named folders, and asks to make them when there are none', async () => {
    for (const [kind, exists] of [['named', true], ['none', false]] as const) {
      const server = await startTestServer({ folders: kind, seeded: false });
      const session = passwordSession(server);
      try {
        const found = await session.run(readFolders);
        assert.deepEqual(folderState('kept', found, {}), { state: 'ask', path: 'Archive', exists });
        assert.deepEqual(folderState('burned', found, {}), { state: 'ask', path: 'Trash', exists });
        assert.equal(folderPath('kept', found, {}), null);
        // agreeing to the folder makes it ready, and a stored path the server lost asks again
        if (!exists) await session.run((c) => makeFolder(c, 'Archive'));
        const after = await session.run(readFolders);
        assert.deepEqual(folderState('kept', after, { kept: 'Archive' }), { state: 'ready' });
        assert.equal(folderPath('kept', after, { kept: 'Archive' }), 'Archive');
        assert.equal(folderState('burned', after, { burned: 'Gone' }).state, 'ask');
      } finally {
        await session.close();
        await server.close();
      }
    }
  });
});

describe('a letter removed elsewhere', () => {
  const t = withServer();
  it('is gone from the next inbox read on a connection kept open', async () => {
    const session = passwordSession(t.server());
    try {
      const first = await session.run(readInbox);
      const newest = first.letters[0]!;
      await t.server().removeElsewhere(newest.uid);
      const again = await session.run(readInbox);
      assert.ok(!again.letters.some((l) => l.uid === newest.uid));
      assert.equal(again.total, first.total - 1);
    } finally {
      await session.close();
    }
  });
});
