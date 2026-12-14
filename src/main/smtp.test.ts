import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { after, before, describe, it } from 'node:test';
import type { ServerSettings } from '../shared/ipc.ts';
import { startOAuthMock } from '../../tools/mail-test/oauth.mjs';
import { startSmtpServer } from '../../tools/mail-test/smtp.mjs';
import { OAUTH_USER, startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { build, toLetter } from './compose.ts';
import { mapSmtpError } from './errors.ts';
import { createSession, readBody, readInbox, type Credential } from './imap.ts';
import { authorize, createTokenSource, type OAuthDeps } from './oauth.ts';
import type { OAuthProvider } from './providers.ts';
import { sendRaw } from './smtp.ts';

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type Mock = Awaited<ReturnType<typeof startOAuthMock>>;

const PASSWORD: Credential = { kind: 'password', password: USER.password };
const at = (port: number, security: 'tls' | 'starttls', username = USER.username): ServerSettings => ({ host: '127.0.0.1', port, security, username });

const letterTo = async (to: string, text = 'Words.', from = USER.address) => {
  const r = toLetter({ to, cc: '', subject: 'A test', text, thread: null }, { address: from, name: 'Alice' });
  assert.ok(r.ok);
  return build(r.letter, `<${crypto.randomUUID()}@scriptorium.test>`, new Date());
};

const failureOf = async (server: ServerSettings, credential: Credential, options = {}) => {
  const err = await sendRaw(server, credential, await letterTo('bob@example.com'), options).then(
    () => assert.fail('the letter went'),
    (e: unknown) => e,
  );
  return mapSmtpError(err, { server, online: true, recipients: 'bob@example.com' });
};

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

describe('sending with a password', () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(() => server.close());

  for (const security of ['tls', 'starttls'] as const) {
    it(`goes by ${security}, encrypted, saying EHLO [127.0.0.1]`, async () => {
      const port = security === 'tls' ? server.smtpPort : server.smtpStarttlsPort;
      const before = server.smtpMessages().length;
      const delivery = await sendRaw(at(port, security), PASSWORD, await letterTo('bob@example.com'));
      assert.deepEqual(delivery, { accepted: ['bob@example.com'], rejected: [] });
      const seen = server.smtpMessages()[before]!;
      assert.equal(seen.secure, true);
      assert.equal(seen.ehlo, '[127.0.0.1]');
      assert.equal(seen.auth, USER.username);
    });
  }

  it('a letter to oneself reads back through readBody as it was written', async () => {
    const text = 'English words.\n\nשלום, מה שלומך?\n\nПривет, как дела?';
    await sendRaw(at(server.smtpPort, 'tls'), PASSWORD, await letterTo(USER.address, text));
    const session = createSession(at(server.port, 'tls'), PASSWORD);
    try {
      const inbox = await session.run(readInbox);
      const mine = inbox.letters[0]!;
      assert.equal(mine.subject, 'A test');
      const body = await session.run((c) => readBody(c, 'INBOX', mine));
      assert.deepEqual(body.content, { kind: 'text', text });
    } finally {
      await session.close();
    }
  });

  it('each failure gives its kind', async () => {
    assert.equal((await failureOf(at(server.smtpPort, 'tls'), { kind: 'password', password: 'wrong' })).error.kind, 'sign-in-refused');
    assert.equal((await failureOf(at(await freePort(), 'tls'), PASSWORD)).error.kind, 'refused');
    assert.equal((await failureOf(at(server.smtpStarttlsPort, 'tls'), PASSWORD)).error.kind, 'wrong-security');
    const certificate = await failureOf(at(server.smtpPort, 'tls'), PASSWORD, { trustLoopback: false });
    assert.equal(certificate.error.kind, 'certificate');
    assert.equal(certificate.wait, false);
  });

  it('a server with no STARTTLS gets no AUTH', async () => {
    const bare = await startSmtpServer({ secure: false, starttls: false });
    try {
      const failure = await failureOf(at(bare.port, 'starttls'), PASSWORD);
      assert.equal(failure.error.kind, 'no-encryption');
      assert.equal(bare.sessions.length, 0);
      assert.equal(bare.messages.length, 0);
    } finally {
      await bare.close();
    }
  });
});

describe('sending with a token', () => {
  let server: TestServer;
  let mock: Mock;
  before(async () => {
    server = await startTestServer();
    mock = await startOAuthMock({ onToken: (email: string, token: string) => server.setToken(email, token) });
  });
  after(() => Promise.all([server.close(), mock.close()]));

  const provider = (): OAuthProvider => ({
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
  const deps: OAuthDeps = { fetch, open: async (url) => void (await fetch(url)).text(), now: Date.now, waitMs: 5_000 };
  const signedIn = async (): Promise<Credential> => {
    const grant = await authorize(provider(), OAUTH_USER, deps, new AbortController().signal);
    return { kind: 'oauth', tokens: createTokenSource(provider(), grant.refreshToken, deps, grant) };
  };
  const refreshes = () => mock.requests.filter((r) => r.path === '/token' && r.params['grant_type'] === 'refresh_token').length;

  it('goes by TLS with XOAUTH2', async () => {
    const before = server.smtpMessages().length;
    await sendRaw(at(server.smtpPort, 'tls', OAUTH_USER), await signedIn(), await letterTo('bob@example.com', 'Words.', OAUTH_USER));
    assert.equal(server.smtpMessages()[before]!.auth, OAUTH_USER);
  });

  it('a stale token is refreshed once and the letter goes', async () => {
    const credential = await signedIn();
    server.setToken(OAUTH_USER, 'changed-on-the-server');
    mock.requests = [];
    const before = server.smtpMessages().length;
    await sendRaw(at(server.smtpPort, 'tls', OAUTH_USER), credential, await letterTo('bob@example.com', 'Words.', OAUTH_USER));
    assert.equal(server.smtpMessages().length, before + 1);
    assert.equal(refreshes(), 1);
  });

  it('a revoked sign-in gives sign-in-expired', async () => {
    const credential = await signedIn();
    server.setToken(OAUTH_USER, 'changed-on-the-server');
    mock.revokeAll();
    const server_ = at(server.smtpPort, 'tls', OAUTH_USER);
    const err = await sendRaw(server_, credential, await letterTo('bob@example.com', 'Words.', OAUTH_USER)).then(
      () => assert.fail('the letter went'),
      (e: unknown) => e,
    );
    const failure = mapSmtpError(err, { server: server_, online: true, recipients: 'bob', oauth: { address: OAUTH_USER, testing: true } });
    assert.equal(failure.error.kind, 'sign-in-expired');
    assert.equal(failure.wait, false);
  });
});
