import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ImapFlow } from 'imapflow';
import type { AccountId, MailError, PaperContent, PaperEvent, PaperId, ServerSettings } from '../shared/ipc.ts';
import { startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { createSession, fileSentCopy, readBody, readInbox, savePart, type Credential } from './imap.ts';
import { createOutbox, type Clock, type Connection, type OutboxDeps } from './outbox.ts';
import { createEnclosureStore } from './enclosures.ts';
import { createPaperStore, type FileJob } from './papers.ts';
import { sendRaw } from './smtp.ts';

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const ACCOUNT = 'acc-1' as AccountId;
const PASSWORD: Credential = { kind: 'password', password: USER.password };

/** A clock whose timers run only when the test moves it. */
function manualClock(start = Date.UTC(2026, 11, 14, 10)): Clock & { advance(ms: number): void } {
  let now = start;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let next = 0;
  return {
    now: () => now,
    after: (ms, run) => {
      const id = next++;
      timers.push({ at: now + ms, run, id });
      return () => void (timers = timers.filter((t) => t.id !== id));
    },
    advance: (ms) => {
      now += ms;
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.run();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 30));
/** Moves the clock a second at a time, with real time between, until `done` or 20 s of clock. */
async function drive(clock: { advance(ms: number): void }, done: () => boolean) {
  for (let i = 0; i < 20 && !done(); i++) {
    await new Promise((r) => setTimeout(r, 100));
    clock.advance(1000);
  }
  await new Promise((r) => setTimeout(r, 100));
}

function harness(server: TestServer, over: Partial<OutboxDeps> & { copy?: 'provider' | 'check' } = {}) {
  const clock = manualClock();
  const events: PaperEvent[] = [];
  let online = true;
  let smtp: ServerSettings = { host: '127.0.0.1', port: server.smtpPort, security: 'tls', username: USER.username };
  const imapAt: ServerSettings = { host: '127.0.0.1', port: server.port, security: 'tls', username: USER.username };
  const dir = mkdtempSync(path.join(tmpdir(), 'outbox-'));
  const store = createPaperStore(path.join(dir, 'papers.json'));
  const enclosures = createEnclosureStore(path.join(dir, 'enclosures'));
  let fileCalls = 0;
  const deps: OutboxDeps = {
    store,
    enclosures,
    clock,
    online: () => online,
    notify: (e) => events.push(e),
    account: (id) => (id === ACCOUNT ? { address: USER.address, name: 'Alice' } : undefined),
    connect: async () => ({ ok: true, value: { server: smtp, credential: PASSWORD } satisfies Connection }),
    deliver: (c, m) => sendRaw(c.server, c.credential, m),
    sentCopy: () => over.copy ?? 'provider',
    file: async (job: FileJob, raw: Buffer) => {
      fileCalls++;
      const session = createSession(imapAt, PASSWORD);
      try {
        return await session.run((c) => fileSentCopy(c, 'Sent', job.messageId, raw, new Date(job.date)));
      } finally {
        await session.close();
      }
    },
    uuid: randomUUID,
    log: () => undefined,
    ...over,
  };
  const outbox = createOutbox(deps);
  const content = (to: string, c: Partial<PaperContent> = {}): PaperContent => ({ to, cc: '', subject: 'A test', text: 'Words.', thread: null, ...c });
  /** Writes, seals and sends a letter; resolves when the attempt is over. */
  const post = async (to: string, c: Partial<PaperContent> = {}) => {
    const saved = outbox.save({ id: null, account: ACCOUNT, content: content(to, c) });
    assert.ok(saved.ok);
    const sealed = outbox.seal(saved.value.id, new Date(clock.now() + 10_000).toISOString());
    assert.ok(sealed.ok, sealed.ok ? '' : sealed.error.sentence);
    assert.ok((await outbox.send(saved.value.id)).ok);
    await outbox.idle();
    return saved.value.id;
  };
  const statusOf = (id: PaperId) => outbox.papers().find((p) => p.id === id)?.status;
  const errorOf = (id: PaperId): MailError | undefined => {
    const s = statusOf(id);
    return s && (s.kind === 'returned' || s.kind === 'waiting') ? (s.error ?? undefined) : undefined;
  };
  return {
    outbox,
    clock,
    events,
    store,
    dir,
    deps,
    post,
    statusOf,
    errorOf,
    fileCalls: () => fileCalls,
    setOnline: (v: boolean) => void (online = v),
    setSmtp: (s: ServerSettings) => void (smtp = s),
  };
}

const sentEvents = (events: PaperEvent[]) => events.filter((e): e is Extract<PaperEvent, { kind: 'sent' }> => e.kind === 'sent');

async function sentFolder(server: TestServer, messageId: string) {
  const client = new ImapFlow({ host: '127.0.0.1', port: server.port, secure: true, auth: { user: USER.username, pass: USER.password }, tls: { rejectUnauthorized: false }, logger: false });
  await client.connect();
  try {
    const lock = await client.getMailboxLock('Sent');
    try {
      const uids = (await client.search({ header: { 'message-id': messageId } }, { uid: true })) || [];
      const flags = [];
      for (const uid of uids) flags.push([...(((await client.fetchOne(String(uid), { flags: true }, { uid: true })) || undefined)?.flags ?? [])]);
      return flags;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
}

describe('the outbox', () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(() => server.close());

  it('a letter that goes leaves no paper and says who got it', async () => {
    const h = harness(server);
    const id = await h.post('Bob <bob@example.com>');
    assert.equal(h.statusOf(id), undefined);
    assert.deepEqual(sentEvents(h.events).map((e) => [e.to, e.refused, e.copy]), [[[{ name: 'Bob', address: 'bob@example.com' }], [], 'provider']]);
  });

  it('nobody gives recipient-refused, and the letter comes back', async () => {
    const h = harness(server);
    const id = await h.post('nobody@example.com');
    assert.equal(h.statusOf(id)?.kind, 'returned');
    assert.equal(h.errorOf(id)?.kind, 'recipient-refused');
    assert.match(h.errorOf(id)!.sentence, /does not accept the address nobody@example\.com/);
  });

  it('one good and one refused recipient: sent, and a returned copy for the refused one alone', async () => {
    const h = harness(server);
    const id = await h.post('bob@example.com, nobody@example.com', { cc: 'carol@example.com' });
    const [sent] = sentEvents(h.events);
    assert.deepEqual(sent!.refused.map((r) => r.address), ['nobody@example.com']);
    const back = h.outbox.papers().find((p) => p.id === id)!;
    assert.equal(back.status.kind, 'returned');
    assert.equal(back.content.to, 'nobody@example.com');
    assert.equal(back.content.cc, '');
    assert.match(h.errorOf(id)!.sentence, /^The letter went to the others\./);
  });

  it('full and limit give their kinds, and the letter is kept', async () => {
    const h = harness(server);
    const full = await h.post('full@example.com');
    const limit = await h.post('limit@example.com');
    assert.equal(h.errorOf(full)?.kind, 'too-large');
    assert.equal(h.errorOf(limit)?.kind, 'sending-limit');
    assert.match(h.errorOf(limit)!.detail ?? '', /5\.4\.5/);
  });

  it('later waits, and goes on the next try with the same Message-ID', async () => {
    const h = harness(server);
    const before = server.smtpMessages().length;
    const id = await h.post('later@example.com');
    assert.equal(h.statusOf(id)?.kind, 'waiting');
    assert.equal(h.errorOf(id)?.kind, 'send-refused');
    h.clock.advance(30_000);
    await settle();
    await h.outbox.idle();
    assert.equal(h.statusOf(id), undefined);
    assert.equal(server.smtpMessages().length, before + 1);
  });

  it('a dropped connection waits, then goes', async () => {
    const h = harness(server);
    const id = await h.post('drop@example.com');
    assert.equal(h.statusOf(id)?.kind, 'waiting');
    h.clock.advance(30_000);
    await settle();
    await h.outbox.idle();
    assert.equal(h.statusOf(id), undefined);
  });

  it('offline waits, and goes when the online test turns true', async () => {
    const h = harness(server);
    h.setOnline(false);
    h.setSmtp({ host: 'no-such-host.invalid', port: 465, security: 'tls', username: USER.username });
    const id = await h.post('bob@example.com');
    assert.equal(h.statusOf(id)?.kind, 'waiting');
    assert.equal(h.errorOf(id)?.kind, 'offline');
    assert.match(h.errorOf(id)!.sentence, /^No connection\. The letter to bob@example\.com waits/);
    h.setSmtp({ host: '127.0.0.1', port: server.smtpPort, security: 'tls', username: USER.username });
    h.setOnline(true);
    h.clock.advance(15_000); // the online test, before the 30 s retry
    await settle();
    await h.outbox.idle();
    assert.equal(h.statusOf(id), undefined);
  });

  it('the 21st letter in 10 minutes gives too-many', async () => {
    const h = harness(server, { deliver: async () => ({ accepted: ['bob@example.com'], rejected: [] }) });
    for (let i = 0; i < 20; i++) await h.post('bob@example.com');
    const id = await h.post('bob@example.com');
    assert.equal(h.errorOf(id)?.kind, 'too-many');
    assert.match(h.errorOf(id)!.sentence, /Try again in 10 minutes\./);
  });

  it('send on a draft is refused', async () => {
    const h = harness(server);
    const saved = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: '', text: 'x', thread: null } });
    assert.ok(saved.ok);
    assert.equal((await h.outbox.send(saved.value.id)).ok, false);
    assert.equal(h.statusOf(saved.value.id)?.kind, 'draft');
  });

  it('seal refuses a bad letter with its sentence', () => {
    const h = harness(server);
    const saved = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com, nobody', cc: '', subject: '', text: 'x', thread: null } });
    assert.ok(saved.ok);
    const sealed = h.outbox.seal(saved.value.id, new Date().toISOString());
    assert.ok(!sealed.ok);
    assert.equal(sealed.error.sentence, '"nobody" is not an email address. Check the To line.');
  });

  it('after a restart: a sealed paper is returned not-sent; a sending one waits and goes with the same Message-ID', async () => {
    const h = harness(server);
    const a = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'David Levy <bob@example.com>', cc: '', subject: '', text: 'x', thread: null } });
    const b = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: '', text: 'y', thread: null } });
    assert.ok(a.ok && b.ok);
    h.outbox.seal(a.value.id, new Date().toISOString());
    // b went as far as sending when the process died: its bytes are kept
    const dying = createOutbox({ ...h.deps, deliver: () => new Promise(() => undefined) });
    h.outbox.seal(b.value.id, new Date().toISOString());
    await dying.send(b.value.id);
    const messageId = h.store.get(b.value.id)!.built!.messageId;
    // the next launch
    const before = server.smtpMessages().length;
    const restarted = createOutbox(h.deps);
    restarted.start();
    await settle();
    assert.equal(restarted.papers().find((p) => p.id === b.value.id)?.status.kind, 'waiting');
    restarted.kick(ACCOUNT);
    await settle();
    await restarted.idle();
    const back = restarted.papers().find((p) => p.id === a.value.id)!;
    assert.equal(back.status.kind, 'returned');
    assert.deepEqual(back.status.kind === 'returned' && back.status.error, {
      kind: 'not-sent',
      sentence: 'Scriptorium closed before the letter to David Levy left. It was not sent.',
    });
    assert.equal(restarted.papers().find((p) => p.id === b.value.id), undefined);
    const sent = server.smtpMessages().slice(before);
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.raw.toString('latin1'), new RegExp(`^Message-ID: ${messageId.replace(/[.]/g, '\\.')}`, 'm'));
  });
  it('a version 1 papers.json with a waiting letter reads back, goes with the same Message-ID, and is version 2 afterwards', async () => {
    const h = harness(server);
    const b = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: 'Old file', text: 'Waited.', thread: null } });
    assert.ok(b.ok);
    h.outbox.seal(b.value.id, new Date().toISOString());
    await createOutbox({ ...h.deps, deliver: () => new Promise(() => undefined) }).send(b.value.id);
    const stored = h.store.get(b.value.id)!;
    const raw = h.store.message(b.value.id)!;
    // the file as the step 6 build wrote it: the bytes inline, no enclosures
    const { enclosures: _e, ...old } = stored;
    const v1 = { ...old, status: { kind: 'waiting', since: new Date().toISOString(), nextTry: null, error: null }, built: { ...stored.built!, raw: raw.toString('base64') } };
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'outbox-v1-')), 'papers.json');
    writeFileSync(file, JSON.stringify({ version: 1, papers: [v1], toFile: [] }));
    const store = createPaperStore(file);
    const before = server.smtpMessages().length;
    const restarted = createOutbox({ ...h.deps, store });
    restarted.start();
    restarted.kick(ACCOUNT);
    await settle();
    await restarted.idle();
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 2);
    assert.equal(restarted.papers().length, 0);
    const sent = server.smtpMessages().slice(before);
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.raw.toString('latin1'), new RegExp(`^Message-ID: ${stored.built!.messageId.replace(/[.]/g, '\\.')}`, 'm'));
  });
});

describe('the copy in Sent', () => {
  it('with check: one copy, read, and running the step again leaves one', async () => {
    const server = await startTestServer();
    try {
      const h = harness(server, { copy: 'check' });
      const saved = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: '', text: 'x', thread: null } });
      assert.ok(saved.ok);
      h.outbox.seal(saved.value.id, new Date().toISOString());
      await h.outbox.send(saved.value.id);
      const messageId = h.store.get(saved.value.id)!.built!.messageId;
      await drive(h.clock, () => sentEvents(h.events).length > 0);
      assert.deepEqual(sentEvents(h.events).map((e) => e.copy), ['filed']);
      assert.deepEqual(await sentFolder(server, messageId), [['\\Seen']]);
      await h.deps.file({ account: ACCOUNT, file: 'again', messageId, date: new Date().toISOString(), since: '', tries: 0 }, Buffer.from(''));
      assert.equal((await sentFolder(server, messageId)).length, 1);
      assert.equal(h.store.jobs().length, 0);
    } finally {
      await server.close();
    }
  });

  it('with a server that files its own copy, nothing is appended and Sent holds one', async () => {
    const server = await startTestServer({ filesSent: true });
    try {
      const h = harness(server, { copy: 'check' });
      const saved = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: '', text: 'x', thread: null } });
      assert.ok(saved.ok);
      h.outbox.seal(saved.value.id, new Date().toISOString());
      await h.outbox.send(saved.value.id);
      const messageId = h.store.get(saved.value.id)!.built!.messageId;
      await drive(h.clock, () => sentEvents(h.events).length > 0);
      assert.deepEqual(sentEvents(h.events).map((e) => e.copy), ['filed']);
      assert.equal((await sentFolder(server, messageId)).length, 1);
    } finally {
      await server.close();
    }
  });

  it('with provider, IMAP is not asked', async () => {
    const server = await startTestServer();
    try {
      const h = harness(server, { copy: 'provider' });
      await h.post('bob@example.com');
      assert.equal(h.fileCalls(), 0);
      assert.deepEqual(sentEvents(h.events).map((e) => e.copy), ['provider']);
    } finally {
      await server.close();
    }
  });

  it('with IMAP down after the send: later, the job waits in toFile, and is filed when IMAP is back', async () => {
    const server = await startTestServer();
    try {
      let imapUp = false;
      const realFile = harness(server).deps.file;
      const h2 = harness(server, {
        copy: 'check',
        file: (job, raw) => (imapUp ? realFile(job, raw) : Promise.reject(Object.assign(new Error('down'), { code: 'ECONNREFUSED' }))),
      });
      const saved = h2.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: '', text: 'x', thread: null } });
      assert.ok(saved.ok);
      h2.outbox.seal(saved.value.id, new Date().toISOString());
      await h2.outbox.send(saved.value.id);
      const messageId = h2.store.get(saved.value.id)!.built!.messageId;
      await drive(h2.clock, () => sentEvents(h2.events).length > 0);
      assert.deepEqual(sentEvents(h2.events).map((e) => e.copy), ['later']);
      assert.equal(h2.store.jobs().length, 1);
      imapUp = true;
      h2.outbox.fileLater(ACCOUNT);
      await settle();
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(h2.store.jobs().length, 0);
      assert.equal((await sentFolder(server, messageId)).length, 1);
    } finally {
      await server.close();
    }
  });
});

describe('letters with files', () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(() => server.close());

  const FIXTURES = path.join(import.meta.dirname, '../../tools/mail-test/fixtures/files');
  /** Writes a letter, encloses the files and seals it. */
  const sealedWith = async (h: ReturnType<typeof harness>, to: string, subject: string, files: { name: string; data: Uint8Array }[]) => {
    const saved = h.outbox.save({ id: null, account: ACCOUNT, content: { to, cc: '', subject, text: 'With files.', thread: null } });
    assert.ok(saved.ok);
    const enclosed = await h.outbox.enclose(saved.value.id, files.map((f) => ({ kind: 'bytes' as const, ...f })));
    assert.ok(enclosed.ok);
    assert.deepEqual(enclosed.value.left, []);
    const sealed = h.outbox.seal(saved.value.id, new Date().toISOString());
    assert.ok(sealed.ok, sealed.ok ? '' : sealed.error.sentence);
    return saved.value.id;
  };

  it('a PDF and a Hebrew-named file arrive byte for byte, read back by name, and leave no folder under enclosures', async () => {
    const h = harness(server);
    const pdf = readFileSync(path.join(FIXTURES, 'report.pdf'));
    const hebrew = new TextEncoder().encode('שורות בעברית');
    const id = await sealedWith(h, USER.address, 'Two files', [
      { name: 'report.pdf', data: pdf },
      { name: 'חשבונית.txt', data: hebrew },
    ]);
    assert.ok((await h.outbox.send(id)).ok);
    await h.outbox.idle();
    assert.equal(h.statusOf(id), undefined);
    assert.deepEqual(readdirSync(path.join(h.dir, 'enclosures')), []);
    const session = createSession({ host: '127.0.0.1', port: server.port, security: 'tls', username: USER.username }, PASSWORD);
    try {
      const inbox = await session.run(readInbox);
      const mine = inbox.letters.find((l) => l.subject === 'Two files')!;
      const body = await session.run((c) => readBody(c, 'INBOX', mine));
      assert.deepEqual(body.attachments.map((a) => a.name), ['report.pdf', 'חשבונית.txt']);
      const saved = mkdtempSync(path.join(tmpdir(), 'outbox-files-'));
      for (const a of body.attachments) {
        const file = await session.run((c) => savePart(c, 'INBOX', mine, a.part, saved, new AbortController().signal));
        assert.deepEqual(readFileSync(file.path), Buffer.from(a.name === 'report.pdf' ? pdf : hebrew));
      }
    } finally {
      await session.close();
    }
  });

  it('while a 20 MB letter waits, papers.json is small and outbox holds its message', async () => {
    const h = harness(server);
    h.setOnline(false);
    h.setSmtp({ host: '127.0.0.1', port: 1, security: 'tls', username: USER.username });
    const id = await sealedWith(h, 'bob@example.com', 'Heavy', [{ name: 'big.dat', data: new Uint8Array(19_999_000) }]);
    await h.outbox.send(id);
    await h.outbox.idle();
    assert.equal(h.statusOf(id)?.kind, 'waiting');
    assert.ok(statSync(path.join(h.dir, 'papers.json')).size < 100_000);
    assert.ok(statSync(path.join(h.dir, 'outbox', `${id}.eml`)).size > 19_999_000);
  });

  it('to blocked@, the letter comes back as send-refused with the server\'s words', async () => {
    const h = harness(server);
    const id = await sealedWith(h, 'blocked@example.com', 'Blocked', [{ name: 'report.pdf', data: new Uint8Array([1, 2, 3]) }]);
    await h.outbox.send(id);
    await h.outbox.idle();
    assert.equal(h.statusOf(id)?.kind, 'returned');
    const error = h.errorOf(id)!;
    assert.equal(error.kind, 'send-refused');
    assert.match(error.detail ?? '', /potential security issue/);
    // the letter keeps its file, to be sealed again
    assert.equal(h.outbox.papers().find((p) => p.id === id)?.enclosures.length, 1);
  });

  it('seal refuses a letter whose file is gone; enclosing breaks a seal; a paper with only a file is not empty', async () => {
    const h = harness(server);
    const saved = h.outbox.save({ id: null, account: ACCOUNT, content: { to: 'bob@example.com', cc: '', subject: '', text: '', thread: null } });
    assert.ok(saved.ok);
    const enclosed = await h.outbox.enclose(saved.value.id, [{ kind: 'bytes', name: 'a.txt', data: new Uint8Array([1]) }]);
    assert.ok(enclosed.ok);
    const sealed = h.outbox.seal(saved.value.id, new Date().toISOString());
    assert.ok(sealed.ok);
    const again = await h.outbox.enclose(saved.value.id, [{ kind: 'bytes', name: 'b.txt', data: new Uint8Array([2]) }]);
    assert.ok(again.ok);
    assert.equal(again.value.paper.status.kind, 'draft');
    const [first] = again.value.paper.enclosures;
    const folder = path.join(h.dir, 'enclosures', saved.value.id);
    for (const name of readdirSync(folder)) if (name === first!.id) writeFileSync(path.join(folder, name), 'changed');
    const refused = h.outbox.seal(saved.value.id, new Date().toISOString());
    assert.ok(!refused.ok);
    assert.equal(refused.error.sentence, 'A file of this letter is missing. Take it off and enclose it again.');
    const off = await h.outbox.unenclose(saved.value.id, first!.id);
    assert.ok(off.ok);
    assert.deepEqual(off.value.enclosures.map((e) => e.name), ['b.txt']);
    assert.ok(!existsSync(path.join(folder, first!.id)));
    assert.ok(h.outbox.seal(saved.value.id, new Date().toISOString()).ok);
  });

  it('a discarded paper and a removed account take their folders with them', async () => {
    const h = harness(server);
    const a = await sealedWith(h, 'bob@example.com', 'A', [{ name: 'a.txt', data: new Uint8Array([1]) }]);
    const b = await sealedWith(h, 'bob@example.com', 'B', [{ name: 'b.txt', data: new Uint8Array([1]) }]);
    h.outbox.discard(a);
    h.outbox.removeAccount(ACCOUNT);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(readdirSync(path.join(h.dir, 'enclosures')), []);
    assert.equal(h.statusOf(b), undefined);
  });
});
