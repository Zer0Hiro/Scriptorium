import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { connect, createServer, type Socket } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { ServerSettings } from '../shared/ipc.ts';
import { startOAuthMock } from '../../tools/mail-test/oauth.mjs';
import { OAUTH_USER, startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { createSession, moveLetter, readInbox, readPage, type ConnectOptions, type Credential } from './imap.ts';
import { authorize, createTokenSource, OAuthFailure, type OAuthDeps } from './oauth.ts';
import type { Clock } from './outbox.ts';
import type { OAuthProvider } from './providers.ts';
import { claim, createWatch, type WatchEvent, type WatchTimings } from './watch.ts';

test('claim: UIDs below the mark are dropped, each UID counts once, oldest first', () => {
  const { mark, fresh } = claim({ uidValidity: '7', next: 10 }, '7', [12, 9, 10, 12, 11]);
  assert.deepEqual(fresh, [10, 11, 12]);
  assert.deepEqual(mark, { uidValidity: '7', next: 13 });
});

test('claim: the mark does not move when nothing is fresh', () => {
  const before = { uidValidity: '7', next: 10 };
  assert.deepEqual(claim(before, '7', [9, 3]), { mark: before, fresh: [] });
  assert.deepEqual(claim(before, '7', []), { mark: before, fresh: [] });
});

test('claim: a UID handed out once is never handed out again', () => {
  const first = claim({ uidValidity: '7', next: 1 }, '7', [5]);
  assert.deepEqual(claim(first.mark, '7', [5]).fresh, []);
});

test('claim: nothing is handed out for another mailbox', () => {
  assert.deepEqual(claim({ uidValidity: '7', next: 1 }, '8', [5]).fresh, []);
});

// ---- the watch against its own server, with the waits cut to 300 ms

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type Mock = Awaited<ReturnType<typeof startOAuthMock>>;

const clock: Clock = {
  now: Date.now,
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};
const SHORT: WatchTimings = {
  backoff: [300], settledMs: 60_000, freshMs: 300_000, probeMs: 1_000, plannedGapMs: 300,
  readGatherMs: 300, changedQuietMs: 1_000, changedGapMs: 5_000, hushMs: 10_000,
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, test: () => boolean, ms = 5_000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) assert.fail(`waited ${ms} ms for ${what}`);
    await sleep(20);
  }
}

let n = 0;
const raw = (name = 'Miriam Cohen') =>
  [`From: ${name} <m@example.org>`, `To: ${USER.address}`, `Subject: Letter ${++n}`, `Message-ID: <w${n}-${Date.now()}@example.org>`, '', 'Hello.', ''].join('\r\n');
const HOUR_AGO = () => new Date(Date.now() - 3600_000);

/** One watch on one server, and what it told its listener. */
async function watching(t: TestContext, { credential, server: given, timings, options, online }: {
  credential?: Credential; server?: TestServer; timings?: Partial<WatchTimings>; options?: ConnectOptions; online?: () => boolean;
} = {}) {
  const server = given ?? (await startTestServer());
  const settings: ServerSettings = { host: server.host, port: server.port, security: 'tls', username: USER.username };
  const cred: Credential = credential ?? { kind: 'password', password: USER.password };
  // the mark comes from the inbox fetch, as in the app
  const session = createSession(credential ? { ...settings, username: OAUTH_USER } : settings, cred);
  const { mark } = await session.run(readInbox);
  await session.close();
  const events: WatchEvent[] = [];
  const lines: string[] = [];
  const watch = createWatch({
    server: credential ? { ...settings, username: OAUTH_USER } : settings,
    credential: cred,
    clock,
    online: online ?? (() => true),
    random: () => 0.5,
    emit: (e) => events.push(e),
    timings: { ...SHORT, ...timings },
    ...(options ? { options } : {}),
    log: (line) => lines.push(line),
  });
  t.after(async () => {
    await watch.stop();
    if (!given) await server.close();
  });
  const arrived = () => events.filter((e): e is Extract<WatchEvent, { kind: 'arrived' }> => e.kind === 'arrived');
  const uids = () => arrived().flatMap((e) => e.letters.map((l) => l.uid));
  const states = () => events.flatMap((e) => (e.kind === 'state' ? [e.state] : []));
  const ready = async () => until('watching', () => watch.state() === 'watching');
  return { server, watch, mark, events, lines, arrived, uids, states, ready };
}

test('a letter delivered while the watch idles is announced once, as news', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const { message } = w.server.deliver(raw());
  await until('the arrival', () => w.uids().length > 0);
  await sleep(300);
  assert.deepEqual(w.uids(), [message.uid]);
  assert.equal(w.arrived()[0]!.fresh, true);
  assert.equal(w.arrived()[0]!.letters[0]!.from.name, 'Miriam Cohen');
  assert.equal(w.arrived()[0]!.total, w.server.imap.getMailbox('INBOX').messages.length);
});

test('the watch gives each letter its sort', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const fixture = (name: string) => readFileSync(new URL(`../../tools/mail-test/fixtures/${name}.eml`, import.meta.url), 'latin1');
  const sent = ['leaflet', 'bulk', 'receipt'].map((name) => w.server.deliver(fixture(name)).message.uid);
  await until('the arrivals', () => w.uids().length === 3);
  const sorts = new Map(w.arrived().flatMap((e) => e.letters.map((l) => [l.uid, l.sort] as const)));
  assert.deepEqual(sent.map((uid) => sorts.get(uid)), ['leaflet', 'leaflet', 'letter']);
});

test('three letters in the same tick come in one or two events and never twice', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const delivered = [raw(), raw(), raw()].map((r) => w.server.deliver(r).message.uid);
  await until('three arrivals', () => w.uids().length >= 3);
  await sleep(300);
  assert.deepEqual(w.uids(), delivered);
  assert.ok(w.arrived().length <= 2);
});

test('after a drop, what came in between is announced once; an old letter alone is not news', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  w.server.drop();
  const recent = w.server.deliver(raw()).message.uid;
  const old = w.server.deliver(raw(), { date: HOUR_AGO() }).message.uid;
  await until('both letters', () => w.uids().length >= 2);
  await sleep(300);
  assert.deepEqual(w.uids(), [recent, old]);
  assert.ok(w.states().includes('reconnecting'));

  w.server.drop();
  const alone = w.server.deliver(raw(), { date: HOUR_AGO() }).message.uid;
  await until('the old letter', () => w.uids().includes(alone));
  assert.equal(w.arrived().at(-1)!.fresh, false);
});

test('five drops in a row with nothing new announce nothing', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  for (let i = 0; i < 5; i++) {
    w.server.drop();
    await until('the drop', () => w.watch.state() !== 'watching');
    await w.ready();
  }
  await sleep(300);
  assert.deepEqual(w.arrived(), []);
});

test('a mark moved by start before the push is handled: nothing is announced for that UID', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const { message } = w.server.deliver(raw());
  w.watch.start({ uidValidity: w.mark.uidValidity, next: message.uid + 1 }); // an inbox fetch found it first
  await sleep(600);
  assert.deepEqual(w.arrived(), []);
  const next = w.server.deliver(raw()).message.uid;
  await until('the next letter', () => w.uids().length > 0);
  assert.deepEqual(w.uids(), [next]);
});

test('offline at a drop: no connection until kicked, then the catch-up', async (t) => {
  let online = true;
  const w = await watching(t, { online: () => online });
  w.watch.start(w.mark);
  await w.ready();
  online = false;
  w.server.drop();
  await until('offline', () => w.watch.state() === 'offline');
  const seen = w.server.connectionsSeen();
  const uid = w.server.deliver(raw()).message.uid;
  await sleep(1_000);
  assert.equal(w.server.connectionsSeen(), seen);
  online = true;
  w.watch.kick('online');
  await until('the letter', () => w.uids().length > 0);
  assert.deepEqual(w.uids(), [uid]);
});

test('sleep closes the connection; a resume connects and announces what came, once', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  w.watch.sleep();
  await until('no connection on the server', () => w.server.imap.connections.size === 0);
  assert.equal(w.watch.state(), 'reconnecting');
  const uid = w.server.deliver(raw()).message.uid;
  await sleep(500);
  assert.equal(w.server.imap.connections.size, 0);
  w.watch.kick('resume');
  await until('the letter', () => w.uids().length > 0);
  w.watch.kick('resume'); // a second resume while watching: closes, connects, announces nothing new
  await sleep(500);
  await w.ready();
  assert.deepEqual(w.uids(), [uid]);
});

test('a server without IDLE gives polling, and a letter is announced within one interval', async (t) => {
  const server = await startTestServer({ idle: false });
  t.after(() => server.close());
  const w = await watching(t, { server, options: { timeouts: { maxIdleTime: 1_500 } } });
  w.watch.start(w.mark);
  await until('polling', () => w.watch.state() === 'polling');
  const start = Date.now();
  const uid = server.deliver(raw()).message.uid;
  await until('the letter', () => w.uids().length > 0, 3_000);
  assert.deepEqual(w.uids(), [uid]);
  assert.ok(Date.now() - start < 3_000);
});

/** A TCP proxy that can stop forwarding, as a network that loses packets. */
function startProxy(target: number) {
  let forwarding = true;
  const sockets = new Set<Socket>();
  const proxy = createServer((down) => {
    if (!forwarding) return void down.destroy();
    const up = connect(target, '127.0.0.1');
    for (const s of [down, up]) sockets.add(s);
    down.on('data', (d) => forwarding && up.write(d));
    up.on('data', (d) => forwarding && down.write(d));
    const end = () => [down, up].forEach((s) => (s.destroy(), sockets.delete(s)));
    for (const s of [down, up]) s.on('close', end).on('error', end);
  });
  return new Promise<{ port: number; set: (on: boolean) => void; close: () => Promise<void> }>((resolve) =>
    proxy.listen(0, '127.0.0.1', () =>
      resolve({
        port: (proxy.address() as { port: number }).port,
        set: (on) => void (forwarding = on),
        close: () => new Promise((r) => (sockets.forEach((s) => s.destroy()), proxy.close(() => r()))),
      }),
    ),
  );
}

test('a connection that stops answering is left within 5 s, and the watch recovers', async (t) => {
  const server = await startTestServer();
  const proxy = await startProxy(server.port);
  t.after(async () => {
    await proxy.close();
    await server.close();
  });
  const w = await watching(t, { server: { ...server, port: proxy.port }, options: { timeouts: { socketTimeout: 2_000 } } });
  w.watch.start(w.mark);
  await w.ready();
  proxy.set(false);
  const lost = Date.now();
  await until('leaving watching', () => w.watch.state() !== 'watching', 6_000);
  assert.ok(Date.now() - lost < 5_000, `left after ${Date.now() - lost} ms`);
  proxy.set(true);
  await w.ready();
  const uid = server.deliver(raw()).message.uid;
  await until('the letter', () => w.uids().length > 0);
  assert.deepEqual(w.uids(), [uid]);
});

test('a wrong password stops the watch with the error after one connection', async (t) => {
  const w = await watching(t);
  const seen = w.server.connectionsSeen();
  const wrong = createWatch({
    server: { host: w.server.host, port: w.server.port, security: 'tls', username: USER.username },
    credential: { kind: 'password', password: 'wrong' },
    clock,
    online: () => true,
    random: () => 0.5,
    emit: (e) => w.events.push(e),
    timings: SHORT,
  });
  t.after(() => wrong.stop());
  wrong.start(w.mark);
  await until('stopped', () => wrong.state() === 'stopped');
  await sleep(1_000);
  const stopped = w.events.find((e) => e.kind === 'state' && e.state === 'stopped');
  assert.ok(stopped && stopped.kind === 'state' && (stopped.error as { authenticationFailed?: boolean }).authenticationFailed);
  assert.equal(w.server.connectionsSeen() - seen, 1);
});

test('a changed UIDVALIDITY gives rebuilt and announces nothing', async (t) => {
  const w = await watching(t);
  w.watch.start({ uidValidity: '999', next: 1 });
  await until('rebuilt', () => w.events.some((e) => e.kind === 'rebuilt'));
  await sleep(300);
  assert.deepEqual(w.arrived(), []);
  const uid = w.server.deliver(raw()).message.uid;
  await until('the next letter', () => w.uids().length > 0);
  assert.deepEqual(w.uids(), [uid]);
});

// ---- an OAuth account, with the mock

const providerAt = (mock: Mock): OAuthProvider => ({
  id: 'google',
  name: 'Google',
  authUrl: `${mock.url}/auth`,
  tokenUrl: `${mock.url}/token`,
  revokeUrl: `${mock.url}/revoke`,
  scopes: ['openid', 'email', 'https://mail.google.com/'],
  mailScope: 'https://mail.google.com/',
  clientId: 'mock-client',
  clientSecret: '',
  testing: true,
});
const oauthDeps: OAuthDeps = { fetch, open: async (url) => void (await fetch(url)).text(), now: Date.now, waitMs: 5_000 };
const refreshes = (mock: Mock) => mock.requests.filter((r) => r.path === '/token' && r.params['grant_type'] === 'refresh_token').length;

async function signedIn(t: TestContext, lifetime = 3600) {
  const server = await startTestServer();
  const mock = await startOAuthMock({ onToken: (email, token) => server.setToken(email, token) });
  t.after(async () => {
    await mock.close();
    await server.close();
  });
  mock.lifetime = lifetime;
  const provider = providerAt(mock);
  const grant = await authorize(provider, OAUTH_USER, oauthDeps, new AbortController().signal);
  const tokens = createTokenSource(provider, grant.refreshToken, oauthDeps, grant);
  const w = await watching(t, { server, credential: { kind: 'oauth', tokens } });
  mock.requests = [];
  return { ...w, mock };
}

test('the session closes before the token ends, and the watch is back with one refresh', async (t) => {
  const w = await signedIn(t, 303);
  let between = 0;
  const log = w.lines.push.bind(w.lines);
  w.lines.push = (...lines: string[]) => {
    // a letter lands while the connection is down
    if (lines.includes('watch: closed, planned') && !between) between = w.server.deliver(raw()).message.uid;
    return log(...lines);
  };
  w.watch.start(w.mark);
  await w.ready();
  const opened = Date.now();
  await until('the planned close', () => between > 0, 6_000);
  assert.ok(Date.now() - opened < 5_000);
  await w.ready();
  assert.equal(refreshes(w.mock), 1);
  await until('the letter', () => w.uids().length > 0);
  await sleep(300);
  assert.deepEqual(w.uids(), [between]);
});

test('a token changed on the server and a drop: back with one refresh', async (t) => {
  const w = await signedIn(t);
  w.watch.start(w.mark);
  await w.ready();
  w.server.setToken(OAUTH_USER, 'changed-on-the-server');
  w.server.drop();
  await until('the drop', () => w.watch.state() !== 'watching');
  await w.ready();
  assert.equal(refreshes(w.mock), 1);
});

test('a revoked sign-in and a drop: stopped with expired, and no new connection', async (t) => {
  const w = await signedIn(t);
  w.watch.start(w.mark);
  await w.ready();
  w.server.setToken(OAUTH_USER, 'changed-on-the-server');
  w.mock.revokeAll();
  w.server.drop();
  await until('stopped', () => w.watch.state() === 'stopped');
  const stopped = w.events.find((e) => e.kind === 'state' && e.state === 'stopped');
  assert.ok(stopped && stopped.kind === 'state' && stopped.error instanceof OAuthFailure && stopped.error.kind === 'expired');
  const seen = w.server.connectionsSeen();
  await sleep(1_000);
  assert.equal(w.server.connectionsSeen(), seen);
});

// ---- step 6a: what other devices do, and the hush while the app moves a letter in

test('letters read on another device come as one read event with their UIDs', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const [a, b] = [w.server.deliver(raw()).message.uid, w.server.deliver(raw()).message.uid];
  await until('the arrivals', () => w.uids().length === 2);
  await w.server.readElsewhere(a);
  await w.server.readElsewhere(b);
  await until('the read event', () => w.events.some((e) => e.kind === 'read'));
  await sleep(500);
  const reads = w.events.flatMap((e) => (e.kind === 'read' ? [e] : []));
  const heard = reads.flatMap((e) => e.letters);
  assert.ok(reads.length <= 2);
  assert.deepEqual(heard.filter((l) => l.seen).map((l) => l.uid).sort(), [a, b].sort());
  assert.equal(reads[0]!.uidValidity, w.mark.uidValidity);
});

test('letters removed elsewhere give one quiet changed event, and no arrival', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const uids = w.server.imap.getMailbox('INBOX').messages.slice(-3).map((m: { uid: number }) => m.uid);
  for (const uid of uids) await w.server.removeElsewhere(uid);
  await until('the changed event', () => w.events.some((e) => e.kind === 'changed'));
  await sleep(1_500);
  assert.equal(w.events.filter((e) => e.kind === 'changed').length, 1);
  assert.equal(w.arrived().length, 0);
});

test('a hushed watch announces nothing for the letter the app moved in, and goes on after', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const hush = w.watch.hush();
  const moved = w.server.deliver(raw()).message.uid;
  await sleep(500);
  assert.equal(w.arrived().length, 0, 'nothing while hushed');
  hush.release({ uidValidity: w.mark.uidValidity, next: moved + 1 });
  await sleep(300);
  const later = w.server.deliver(raw()).message.uid;
  await until('the next arrival', () => w.uids().length > 0);
  await sleep(300);
  assert.deepEqual(w.uids(), [later]);
});

test('a hush released with no UID takes the inbox as it is now', async (t) => {
  const w = await watching(t);
  w.watch.start(w.mark);
  await w.ready();
  const hush = w.watch.hush();
  w.server.deliver(raw());
  await sleep(300);
  hush.release(null);
  await sleep(500);
  assert.equal(w.arrived().length, 0);
  const later = w.server.deliver(raw()).message.uid;
  await until('the next arrival', () => w.uids().length > 0);
  assert.deepEqual(w.uids(), [later]);
});

test('a hush nobody releases ends by itself and takes the inbox as it is then', async (t) => {
  const w = await watching(t, { timings: { hushMs: 600 } });
  w.watch.start(w.mark);
  await w.ready();
  w.watch.hush();
  const held = w.server.deliver(raw()).message.uid;
  await sleep(300);
  assert.equal(w.arrived().length, 0);
  await sleep(600);
  // the unreleased hush read the inbox as it was: the held letter is not news, a later one is
  const later = w.server.deliver(raw()).message.uid;
  await until('the next arrival', () => w.uids().length > 0);
  assert.deepEqual(w.uids(), [later]);
  assert.ok(!w.uids().includes(held));
});

for (const uidplus of [true, false]) {
  test(`a letter put back from Archive inside a hush is not announced (${uidplus ? 'with' : 'without'} a new UID)`, async (t) => {
    const server = await startTestServer({ uidplus });
    const w = await watching(t, { server });
    t.after(() => server.close());
    const settings: ServerSettings = { host: server.host, port: server.port, security: 'tls', username: USER.username };
    const session = createSession(settings, { kind: 'password', password: USER.password });
    t.after(() => session.close());
    const inbox = await session.run(readInbox);
    const letter = inbox.letters[0]!;
    const kept = await session.run((c) => moveLetter(c, 'INBOX', letter, 'Archive', 'kept'));
    const page = await session.run((c) => readPage(c, 'Archive', 'kept', null));
    const inArchive = kept ?? page.letters[0]!;
    const { mark } = await session.run(readInbox);
    w.watch.start(mark);
    await w.ready();
    const hush = w.watch.hush();
    const back = await session.run((c) => moveLetter(c, 'Archive', inArchive, 'INBOX', 'inbox'));
    assert.equal(back === null, !uidplus);
    hush.release(back ? { uidValidity: back.uidValidity, next: back.uid + 1 } : null);
    await sleep(500);
    assert.equal(w.arrived().length, 0);
    const later = server.deliver(raw()).message.uid;
    await until('the next arrival', () => w.uids().length > 0);
    assert.deepEqual(w.uids(), [later]);
  });
}
