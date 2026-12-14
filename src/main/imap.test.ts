import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Inbox, LetterSummary, ServerSettings } from '../shared/ipc.ts';
import { startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { createSession, markSeen, readBody, readInbox, specialUse, type Session } from './imap.ts';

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
  it('signs in and finds the five special-use folders', async () => {
    const folders = await using(createSession(t.settings(), { kind: 'password', password: USER.password }), (s) => s.run(specialUse));
    assert.deepEqual(folders, { sent: 'Sent', drafts: 'Drafts', trash: 'Trash', junk: 'Junk', archive: 'Archive' });
  });
});

describe('the inbox', () => {
  const t = withServer();
  let inbox: Awaited<ReturnType<typeof readInbox>>;
  before(async () => {
    inbox = await using(createSession(t.settings(), { kind: 'password', password: USER.password }), (s) => s.run(readInbox));
  });

  it('holds the newest 30 of 57, newest first, with the totals', () => {
    assert.equal(inbox.letters.length, 30);
    assert.equal(inbox.total, 57);
    assert.equal(inbox.unseen, 56);
    assert.equal(inbox.letters[0]!.subject, 'You have read this one');
    const uids = inbox.letters.map((l) => l.uid);
    assert.deepEqual(uids, [...uids].sort((a, b) => b - a));
    assert.equal(inbox.letters.at(-1)!.subject, 'Short note 28');
  });

  it('gives the watch a mark one above its highest UID', () => {
    const highest = Math.max(...inbox.letters.map((l) => l.uid));
    assert.deepEqual(inbox.mark, { uidValidity: inbox.letters[0]!.uidValidity, next: highest + 1 });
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
    assert.equal(ru.content.kind, 'text');
    assert.match(ru.content.kind === 'text' ? ru.content.text : '', /Пишу тебе из Новгорода/);
    const he = await body('מכתב מירושלים');
    assert.match(he.content.kind === 'text' ? he.content.text : '', /אני כותב לך מירושלים/);
    assert.ok(he.content.kind === 'text' && !he.content.text.includes('\r'), 'line ends are \n only');
  });

  it('prefers the plain part of an alternative', async () => {
    const alt = await body('Two ways of saying it');
    assert.equal(alt.content.kind, 'text');
    assert.match(alt.content.kind === 'text' ? alt.content.text : '', /PLAIN PART WINS/);
  });

  it('gives the HTML exactly as sent when there is no plain part', async () => {
    const hostile = await body('Confirm your account');
    assert.equal(hostile.content.kind, 'html');
    assert.match(hostile.content.kind === 'html' ? hostile.content.html : '', /<img src="http:\/\/127\.0\.0\.1:\d+\/pixel\.gif"/);
  });

  it('cuts a long letter at 512 kB and says so', async () => {
    const long = await body('A very long letter');
    assert.equal(long.truncated, true);
    const text = long.content.kind === 'text' ? long.content.text : '';
    assert.ok(Buffer.byteLength(text) <= 512 * 1024 && Buffer.byteLength(text) > 500 * 1024);
    assert.ok(!text.endsWith('\uFFFD'));
  });

  it('names an attachment without downloading it', async () => {
    const report = await body('The quarterly report');
    assert.deepEqual(report.attachments, [{ name: 'report.pdf', type: 'application/pdf', bytes: 3078 }]);
    assert.match(report.content.kind === 'text' ? report.content.text : '', /The report is enclosed/);
  });

  it('reports a letter that is gone', async () => {
    const ref = { box: 'inbox' as const, uidValidity: inbox.letters[0]!.uidValidity, uid: 9999 };
    await assert.rejects(session.run((c) => readBody(c, 'INBOX', ref)), { kind: 'letter-gone' });
    await assert.rejects(session.run((c) => readBody(c, 'INBOX', { ...ref, uid: inbox.letters[0]!.uid, uidValidity: '777' })), { kind: 'letter-gone' });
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
