// A mock of Google's three OAuth endpoints, for the tests and for running the app by hand.
// It checks what a real authorization server checks (client, redirect, PKCE) and does what
// `mock.next` says, so every outcome of the browser round trip can be played.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

export const MOCK_CLIENT_ID = 'mock-client';
const MAIL_SCOPE = 'https://mail.google.com/';

const token = (prefix) => `${prefix}-${randomBytes(12).toString('base64url')}`;
const unsignedJwt = (claims) =>
  [{ alg: 'none', typ: 'JWT' }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.';

/**
 * Starts the mock. Port 0 picks a free port. `onToken(email, accessToken)` runs for every access
 * token issued, so a test IMAP server can accept exactly those.
 * @param {{ port?: number, onToken?: (email: string, accessToken: string) => void }} [options]
 */
export async function startOAuthMock({ port = 0, onToken = () => {} } = {}) {
  /** code -> what it was issued for */
  const codes = new Map();
  /** refresh token -> email */
  const refreshTokens = new Map();

  const mock = {
    /** grant, deny, policy, wrong-state or silent: what the next /auth does. */
    next: 'grant',
    email: 'alice@oauth.scriptorium.test',
    lifetime: 3600,
    grantScope: true,
    withRefreshToken: true,
    /** Every request: its path and parsed parameters. @type {{ path: string, params: Record<string, string> }[]} */
    requests: [],
    revocations: 0,
    /** Every refresh token issued so far stops working, as when Google ends a sign-in. */
    revokeAll: () => refreshTokens.clear(),
    port: 0,
    url: '',
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };

  const issue = () => {
    const access = token('access');
    onToken(mock.email, access);
    return access;
  };
  const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const redirect = (res, to, params) => {
    const url = new URL(to);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    res.writeHead(302, { location: url.href }).end();
  };

  const auth = (res, q) => {
    const redirectUri = q.redirect_uri ?? '';
    const valid =
      q.client_id === MOCK_CLIENT_ID &&
      q.response_type === 'code' &&
      q.code_challenge_method === 'S256' &&
      /^[\w-]{43}$/.test(q.code_challenge ?? '') &&
      q.state &&
      /^http:\/\/127\.0\.0\.1:\d+$/.test(redirectUri);
    if (!valid) return void res.writeHead(400, { 'content-type': 'text/plain' }).end('Bad authorization request.');
    const next = mock.next;
    if (next === 'silent') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Waiting forever.</p>');
    if (next === 'deny') return redirect(res, redirectUri, { error: 'access_denied', state: q.state });
    if (next === 'policy') return redirect(res, redirectUri, { error: 'admin_policy_enforced', state: q.state });
    const code = token('code');
    codes.set(code, { challenge: q.code_challenge, redirectUri });
    redirect(res, redirectUri, { code, state: next === 'wrong-state' ? token('state') : q.state });
  };

  const tokenEndpoint = (res, form) => {
    if (form.client_id !== MOCK_CLIENT_ID) return json(res, 401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' });
    if (form.grant_type === 'authorization_code') {
      const issued = codes.get(form.code);
      codes.delete(form.code);
      const verified =
        issued &&
        issued.redirectUri === form.redirect_uri &&
        createHash('sha256').update(form.code_verifier ?? '').digest('base64url') === issued.challenge;
      if (!verified) return json(res, 400, { error: 'invalid_grant', error_description: 'Bad code or verifier.' });
      const refresh = token('refresh');
      refreshTokens.set(refresh, mock.email);
      const scope = mock.grantScope ? `openid email ${MAIL_SCOPE}` : 'openid email';
      return json(res, 200, {
        access_token: issue(),
        expires_in: mock.lifetime,
        ...(mock.withRefreshToken ? { refresh_token: refresh } : {}),
        scope,
        token_type: 'Bearer',
        id_token: unsignedJwt({ iss: 'mock', email: mock.email, email_verified: true }),
      });
    }
    if (form.grant_type === 'refresh_token') {
      if (!refreshTokens.has(form.refresh_token)) return json(res, 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
      return json(res, 200, { access_token: issue(), expires_in: mock.lifetime, scope: `openid email ${MAIL_SCOPE}`, token_type: 'Bearer' });
    }
    json(res, 400, { error: 'unsupported_grant_type' });
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const params = Object.fromEntries(req.method === 'POST' ? new URLSearchParams(body) : url.searchParams);
      mock.requests.push({ path: url.pathname, params });
      if (req.method === 'GET' && url.pathname === '/auth') return auth(res, params);
      if (req.method === 'POST' && url.pathname === '/token') return tokenEndpoint(res, params);
      if (req.method === 'POST' && url.pathname === '/revoke') {
        mock.revocations++;
        refreshTokens.delete(params.token);
        return json(res, 200, {});
      }
      res.writeHead(404).end();
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  mock.port = server.address().port;
  mock.url = `http://127.0.0.1:${mock.port}`;
  return mock;
}
