// OAuth2 in the system browser: authorization code with PKCE and a state, redirected to a one-shot
// listener on the loopback. No electron import: everything from outside is passed in, so node --test
// runs it against the mock in tools/mail-test/oauth.mjs. Never log a code, a verifier or a token.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { OAuthProvider } from './providers.ts';

export interface OAuthDeps {
  fetch: typeof fetch;
  /** Opens the address in the user's browser. In the app: shell.openExternal. */
  open(url: string): Promise<void>;
  now(): number;
  /** How long to wait for the browser. The app passes 10 minutes. */
  waitMs: number;
}

export interface Grant {
  accessToken: string;
  expiresAt: number;
  refreshToken: string;
  email: string | null;
}

/** `no-browser`: the browser could not be opened. */
export type OAuthFailureKind = 'denied' | 'refused' | 'no-mail-permission' | 'timeout' | 'registration' | 'expired' | 'cancelled' | 'no-browser';

export class OAuthFailure extends Error {
  readonly kind: OAuthFailureKind;
  readonly detail?: string;
  constructor(kind: OAuthFailureKind, detail?: string) {
    super(kind);
    this.kind = kind;
    if (detail) this.detail = detail;
  }
}

/** The provider's server did not answer. `code` is the network error's, for the step 3a error table. */
export class Unreachable extends Error {
  readonly host: string;
  readonly code: string | undefined;
  constructor(host: string, code: string | undefined) {
    super('unreachable');
    this.host = host;
    this.code = code;
  }
}

const TOKEN_MS = 15_000;
const REVOKE_MS = 5_000;
const REFRESH_AHEAD_MS = 5 * 60_000;

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'",
};
const page = (words: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Scriptorium</title><p>${words}</p></html>`;
const SIGNED_IN = page('Scriptorium has your sign-in. You can close this tab and go back to the desk.');
const NOT_COMPLETED = page('The sign-in was not completed. Go back to Scriptorium to see why.');
const NOT_OURS = page('This sign-in did not start in Scriptorium.');

const base64url = (bytes: Buffer) => bytes.toString('base64url');

function sameState(got: string, ours: string): boolean {
  const a = Buffer.from(got);
  const b = Buffer.from(ours);
  return a.length === b.length && timingSafeEqual(a, b);
}

function answer(res: ServerResponse, status: number, body: string): Promise<void> {
  return new Promise((resolve) => res.writeHead(status, PAGE_HEADERS).end(body, () => resolve()));
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const at = server.address();
      resolve(typeof at === 'object' && at ? at.port : 0);
    });
  });
}

/** Waits for the browser to come back with a code; error redirects end the wait, strangers do not. */
function redirected(server: Server, state: string, waitMs: number, signal: AbortSignal): Promise<{ code: string; res: ServerResponse }> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (outcome: { code: string; res: ServerResponse } | OAuthFailure) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (outcome instanceof OAuthFailure) reject(outcome);
      else resolve(outcome);
    };
    const timer = setTimeout(() => finish(new OAuthFailure('timeout')), waitMs);
    const onAbort = () => finish(new OAuthFailure('cancelled'));
    signal.addEventListener('abort', onAbort, { once: true });

    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (done || req.method !== 'GET' || url.pathname !== '/') {
        res.writeHead(404).end(); // browsers ask for /favicon.ico
        return;
      }
      if (!sameState(url.searchParams.get('state') ?? '', state)) {
        void answer(res, 400, NOT_OURS);
        return;
      }
      const error = url.searchParams.get('error');
      const code = url.searchParams.get('code');
      if (error) {
        void answer(res, 200, NOT_COMPLETED);
        finish(error === 'access_denied' ? new OAuthFailure('denied') : new OAuthFailure('refused', error.slice(0, 200)));
      } else if (code) finish({ code, res });
      else void answer(res, 400, NOT_COMPLETED);
    });
  });
}

type Fields = Record<string, unknown>;

/** One form POST to the provider, with its own time limit. A network failure is `Unreachable`. */
async function post(deps: OAuthDeps, url: string, params: Record<string, string>, limitMs: number, signal?: AbortSignal) {
  const signals = [AbortSignal.timeout(limitMs), ...(signal ? [signal] : [])];
  let response: Response;
  try {
    response = await deps.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
      redirect: 'error',
      signal: AbortSignal.any(signals),
    });
  } catch (err) {
    if (signal?.aborted) throw new OAuthFailure('cancelled');
    const cause = (err as { cause?: { code?: unknown } }).cause;
    const timedOut = (err as { name?: unknown }).name === 'TimeoutError';
    const code = timedOut ? 'ETIMEDOUT' : typeof cause?.code === 'string' ? cause.code : undefined;
    throw new Unreachable(new URL(url).hostname, code);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { ok: response.ok, body: (typeof body === 'object' && body !== null ? body : {}) as Fields };
}

const providerWords = (body: Fields): string | undefined => {
  const words = [body['error'], body['error_description']].filter((w): w is string => typeof w === 'string').join(': ');
  return words ? words.slice(0, 200) : undefined;
};

/** A refused token request: a bad client is `registration`, anything else `refused` (or `expired` on refresh). */
function tokenRefusal(body: Fields, onInvalidGrant: OAuthFailureKind): OAuthFailure {
  const error = body['error'];
  if (error === 'invalid_client' || error === 'unauthorized_client') return new OAuthFailure('registration', providerWords(body));
  if (error === 'invalid_grant') return new OAuthFailure(onInvalidGrant, providerWords(body));
  return new OAuthFailure('refused', providerWords(body));
}

const withSecret = (provider: OAuthProvider, params: Record<string, string>) =>
  provider.clientSecret ? { ...params, client_secret: provider.clientSecret } : params;

/** The address in an ID token, when Google says it is verified. The token came from Google over TLS. */
function emailOf(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null;
  try {
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Fields;
    return claims['email_verified'] === true && typeof claims['email'] === 'string' ? claims['email'] : null;
  } catch {
    return null;
  }
}

/** The whole round trip. `onUrl` gets the authorization address, so `reopenBrowser` can open it again. */
export async function authorize(
  provider: OAuthProvider,
  hint: string,
  deps: OAuthDeps,
  signal: AbortSignal,
  onUrl?: (url: string) => void,
): Promise<Grant> {
  if (signal.aborted) throw new OAuthFailure('cancelled');
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  const state = base64url(randomBytes(16));
  const server = createServer();
  const over = new AbortController(); // ends the wait whichever way the round trip ends
  try {
    const redirectUri = `http://127.0.0.1:${await listen(server)}`;
    const url = new URL(provider.authUrl);
    for (const [name, value] of Object.entries({
      client_id: provider.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: provider.scopes.join(' '),
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      access_type: 'offline',
      prompt: 'consent', // a refresh token every time, also on a second sign-in
      login_hint: hint,
    })) {
      url.searchParams.set(name, value);
    }
    const waiting = redirected(server, state, deps.waitMs, AbortSignal.any([signal, over.signal]));
    waiting.catch(() => undefined); // handled below; this keeps an early exit from leaving it unhandled
    onUrl?.(url.href);
    // `open` may itself wait for the listener's answer (a browser that follows the redirect), so race it
    const notOpened = deps.open(url.href).then(
      () => new Promise<never>(() => undefined),
      () => Promise.reject(new OAuthFailure('no-browser')),
    );
    const { code, res } = await Promise.race([waiting, notOpened]);
    try {
      const grant = await exchange(provider, deps, signal, { code, verifier, redirectUri });
      await answer(res, 200, SIGNED_IN);
      return grant;
    } catch (err) {
      await answer(res, 200, NOT_COMPLETED);
      throw err;
    }
  } finally {
    over.abort();
    server.closeAllConnections();
    server.close();
  }
}

async function exchange(
  provider: OAuthProvider,
  deps: OAuthDeps,
  signal: AbortSignal,
  { code, verifier, redirectUri }: { code: string; verifier: string; redirectUri: string },
): Promise<Grant> {
  const params = withSecret(provider, {
    grant_type: 'authorization_code',
    code,
    client_id: provider.clientId,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  });
  const { ok, body } = await post(deps, provider.tokenUrl, params, TOKEN_MS, signal);
  if (!ok) throw tokenRefusal(body, 'refused');
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken, scope } = body;
  if (typeof accessToken !== 'string' || typeof expiresIn !== 'number' || typeof scope !== 'string') {
    throw new OAuthFailure('refused', 'The token answer was incomplete.');
  }
  if (typeof refreshToken !== 'string') throw new OAuthFailure('registration', 'Google gave no refresh token.');
  if (!scope.split(' ').includes(provider.mailScope)) throw new OAuthFailure('no-mail-permission');
  return { accessToken, expiresAt: deps.now() + expiresIn * 1000, refreshToken, email: emailOf(body['id_token']) };
}

export async function refresh(
  provider: OAuthProvider,
  refreshToken: string,
  deps: OAuthDeps,
  signal?: AbortSignal,
): Promise<{ accessToken: string; expiresAt: number; refreshToken: string | null }> {
  const params = withSecret(provider, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: provider.clientId });
  const { ok, body } = await post(deps, provider.tokenUrl, params, TOKEN_MS, signal);
  if (!ok) throw tokenRefusal(body, 'expired');
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: next } = body;
  if (typeof accessToken !== 'string' || typeof expiresIn !== 'number') throw new OAuthFailure('refused', 'The token answer was incomplete.');
  return { accessToken, expiresAt: deps.now() + expiresIn * 1000, refreshToken: typeof next === 'string' ? next : null };
}

/** True when the provider confirmed it withdrew the token. Never throws. */
export async function revoke(provider: OAuthProvider, token: string, deps: OAuthDeps): Promise<boolean> {
  try {
    return (await post(deps, provider.revokeUrl, { token }, REVOKE_MS)).ok;
  } catch {
    return false;
  }
}

/** One account's access token. */
export interface TokenSource {
  /** A token that is good for at least 5 more minutes. Refreshes first when it is not. */
  get(signal?: AbortSignal): Promise<string>;
  /** The server refused the token it was given: forget it, so the next `get` refreshes. */
  invalidate(): void;
  /** When the current token stops working, for step 5. Null when there is none. */
  expiresAt(): number | null;
}

export function createTokenSource(
  provider: OAuthProvider,
  refreshToken: string,
  deps: OAuthDeps,
  first?: { accessToken: string; expiresAt: number },
  onNewRefreshToken?: (token: string) => void,
): TokenSource {
  let current = first ?? null;
  let stored = refreshToken;
  // one refresh however many callers wait; it is not tied to any one caller's signal
  let refreshing: Promise<string> | null = null;

  const renew = () =>
    refresh(provider, stored, deps)
      .then((next) => {
        current = { accessToken: next.accessToken, expiresAt: next.expiresAt };
        if (next.refreshToken && next.refreshToken !== stored) {
          stored = next.refreshToken;
          onNewRefreshToken?.(stored);
        }
        return next.accessToken;
      })
      .finally(() => {
        refreshing = null;
      });

  return {
    get: (signal) => {
      if (current && current.expiresAt - deps.now() > REFRESH_AHEAD_MS) return Promise.resolve(current.accessToken);
      const pending = (refreshing ??= renew());
      if (!signal) return pending;
      return new Promise((resolve, reject) => {
        if (signal.aborted) return reject(new OAuthFailure('cancelled'));
        const onAbort = () => reject(new OAuthFailure('cancelled'));
        signal.addEventListener('abort', onAbort, { once: true });
        pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
      });
    },
    invalidate: () => {
      current = null;
    },
    expiresAt: () => current?.expiresAt ?? null,
  };
}
