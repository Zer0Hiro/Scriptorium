import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { ServerSettings } from '../shared/ipc.ts';
import { startOAuthMock } from '../../tools/mail-test/oauth.mjs';
import { OAUTH_USER, startTestServer } from '../../tools/mail-test/server.mjs';
import { mapError } from './errors.ts';
import { createSession, readInbox } from './imap.ts';
import { authorize, createTokenSource, OAuthFailure, type OAuthDeps } from './oauth.ts';
import type { OAuthProvider } from './providers.ts';

type Mock = Awaited<ReturnType<typeof startOAuthMock>>;
type TestServer = Awaited<ReturnType<typeof startTestServer>>;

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

/** A browser that follows the mock's redirect to the listener, as a real one would. */
const deps = (overrides: Partial<OAuthDeps> = {}): OAuthDeps => ({
  fetch,
  open: async (url) => void (await fetch(url)).text(),
  now: Date.now,
  waitMs: 5_000,
  ...overrides,
});

const portOf = (authUrl: string) => Number(new URL(new URL(authUrl).searchParams.get('redirect_uri')!).port);
const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
const refreshes = (mock: Mock) => mock.requests.filter((r) => r.path === '/token' && r.params['grant_type'] === 'refresh_token').length;

describe('the browser round trip', () => {
  let mock: Mock;
  before(async () => {
    mock = await startOAuthMock();
  });
  after(() => mock.close());
  beforeEach(() => {
    Object.assign(mock, { next: 'grant', grantScope: true, withRefreshToken: true, requests: [] });
  });

  it('returns a grant, sends PKCE and consent, and stops listening afterwards', async () => {
    let authUrl = '';
    const grant = await authorize(providerAt(mock), 'alice@oauth.scriptorium.test', deps(), new AbortController().signal, (u) => (authUrl = u));
    assert.match(grant.accessToken, /^access-/);
    assert.match(grant.refreshToken, /^refresh-/);
    assert.equal(grant.email, 'alice@oauth.scriptorium.test');
    assert.ok(grant.expiresAt > Date.now() + 3500_000);

    const auth = mock.requests.find((r) => r.path === '/auth')!.params;
    const exchange = mock.requests.find((r) => r.path === '/token')!.params;
    assert.equal(auth['code_challenge_method'], 'S256');
    assert.equal(auth['code_challenge']!.length, 43);
    assert.equal(createHash('sha256').update(exchange['code_verifier']!).digest('base64url'), auth['code_challenge']);
    assert.equal(auth['access_type'], 'offline');
    assert.equal(auth['prompt'], 'consent');
    assert.equal(auth['login_hint'], 'alice@oauth.scriptorium.test');
    assert.equal(await listening(portOf(authUrl)), false);
  });

  for (const [setup, kind] of [
    [{ next: 'deny' }, 'denied'],
    [{ next: 'policy' }, 'refused'],
    [{ grantScope: false }, 'no-mail-permission'],
    [{ withRefreshToken: false }, 'registration'],
  ] as const) {
    it(`gives ${kind} for ${JSON.stringify(setup)}`, async () => {
      Object.assign(mock, setup);
      await assert.rejects(authorize(providerAt(mock), 'a@b.test', deps(), new AbortController().signal), (err) => {
        assert.ok(err instanceof OAuthFailure);
        assert.equal(err.kind, kind);
        if (kind === 'refused') assert.equal(err.detail, 'admin_policy_enforced');
        return true;
      });
    });
  }

  it('does not take a redirect with another state, and times out', async () => {
    mock.next = 'wrong-state';
    await assert.rejects(authorize(providerAt(mock), 'a@b.test', deps({ waitMs: 300 }), new AbortController().signal), { kind: 'timeout' });
  });

  it('stops when aborted, and closes the port', async () => {
    mock.next = 'silent';
    const controller = new AbortController();
    let authUrl = '';
    const opened = deps({ open: async (url) => void (await fetch(url)).text().then(() => controller.abort()) });
    await assert.rejects(authorize(providerAt(mock), 'a@b.test', opened, controller.signal, (u) => (authUrl = u)), { kind: 'cancelled' });
    assert.equal(await listening(portOf(authUrl)), false);
  });

  it('says so when the browser does not open', async () => {
    await assert.rejects(
      authorize(providerAt(mock), 'a@b.test', deps({ open: () => Promise.reject(new Error('no xdg-open')) }), new AbortController().signal),
      { kind: 'no-browser' },
    );
  });
});

describe('the token source', () => {
  let mock: Mock;
  before(async () => {
    mock = await startOAuthMock();
  });
  after(() => mock.close());

  it('keeps a token until 5 minutes before it ends, then refreshes once for every caller', async () => {
    let now = 1_000_000;
    const d = deps({ now: () => now });
    const grant = await authorize(providerAt(mock), 'a@b.test', d, new AbortController().signal);
    const source = createTokenSource(providerAt(mock), grant.refreshToken, d, grant);
    mock.requests = [];
    now = grant.expiresAt - 5 * 60_000 - 1;
    assert.equal(await source.get(), grant.accessToken);
    assert.equal(refreshes(mock), 0);
    now = grant.expiresAt - 5 * 60_000 + 1;
    const three = await Promise.all([source.get(), source.get(), source.get()]);
    assert.equal(refreshes(mock), 1);
    assert.equal(new Set(three).size, 1);
    assert.notEqual(three[0], grant.accessToken);
    assert.equal(source.expiresAt(), now + 3600_000);
  });

  it('fails with expired once the provider has revoked the sign-in', async () => {
    const grant = await authorize(providerAt(mock), 'a@b.test', deps(), new AbortController().signal);
    const source = createTokenSource(providerAt(mock), grant.refreshToken, deps());
    mock.revokeAll();
    await assert.rejects(source.get(), { kind: 'expired' });
  });
});

for (const mechanisms of [['XOAUTH2'], ['XOAUTH2', 'OAUTHBEARER']]) {
  describe(`IMAP with an access token (${mechanisms.join(' and ')})`, () => {
    let server: TestServer;
    let mock: Mock;
    before(async () => {
      server = await startTestServer({ oauth: mechanisms });
      mock = await startOAuthMock({ onToken: (email: string, token: string) => server.setToken(email, token) });
    });
    after(() => Promise.all([server.close(), mock.close()]));

    const signedIn = async () => {
      const provider = providerAt(mock);
      const grant = await authorize(provider, OAUTH_USER, deps(), new AbortController().signal);
      const tokens = createTokenSource(provider, grant.refreshToken, deps(), grant);
      const settings: ServerSettings = { host: server.host, port: server.port, security: 'tls', username: OAUTH_USER };
      return { session: createSession(settings, { kind: 'oauth', tokens }), settings };
    };

    it('reads the seeded inbox', async () => {
      const { session } = await signedIn();
      try {
        const inbox = await session.run(readInbox);
        assert.equal(inbox.letters.length, 30);
      } finally {
        await session.close();
      }
    });

    it('refreshes once when the server stops taking the token', async () => {
      const { session } = await signedIn();
      try {
        await session.run(readInbox);
        await session.close(); // the next operation connects again, with the token the server no longer takes
        server.setToken(OAUTH_USER, 'changed-on-the-server');
        mock.requests = [];
        const inbox = await session.run(readInbox);
        assert.equal(inbox.letters.length, 30);
        assert.equal(refreshes(mock), 1);
      } finally {
        await session.close();
      }
    });

    it('fails with sign-in-expired when the token is refused and the sign-in revoked', async () => {
      const { session, settings } = await signedIn();
      server.setToken(OAUTH_USER, 'changed-on-the-server');
      mock.revokeAll();
      try {
        const err = await session.run(readInbox).then(
          () => assert.fail('read the inbox with a revoked sign-in'),
          (e: unknown) => e,
        );
        const mapped = mapError(err, { server: settings, online: true, oauth: { address: OAUTH_USER, testing: true } });
        assert.equal(mapped.kind, 'sign-in-expired');
        assert.match(mapped.sentence, /testing mode/);
      } finally {
        await session.close();
      }
    });
  });
}
