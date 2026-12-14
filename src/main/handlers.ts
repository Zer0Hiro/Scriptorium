// The IPC handlers behind window.mail. Main trusts nothing from the renderer: every call is checked
// for where it comes from and what it carries, and no handler throws across the bridge.
import { app, ipcMain, net, safeStorage, shell } from 'electron';
import { promises as dns } from 'node:dns';
import path from 'node:path';
import {
  CHANNEL,
  type AccountId,
  type AccountSummary,
  type KeyringState,
  type LetterRef,
  type MailError,
  type Picture,
  type RequestId,
  type Result,
  type ServerSettings,
} from '../shared/ipc.ts';
import { createAccountStore, type Account, type Cipher } from './accounts.ts';
import { discover } from './discover.ts';
import { CANCELLED, imapRefusedToken, mapError } from './errors.ts';
import { createSession, markSeen, readBody, readInbox, readPicture, specialUse, type Credential, type Session, type SpecialUse } from './imap.ts';
import { createLimiter, fetchRemote } from './pictures.ts';
import { authorize, createTokenSource, OAuthFailure, revoke, type OAuthDeps, type TokenSource } from './oauth.ts';
import { googleOAuth, providerForHost, providerTable, type OAuthProvider } from './providers.ts';

type Defined<A extends unknown[]> = { [K in keyof A]: Exclude<A[K], undefined> };

const BAD_CALL: MailError = { kind: 'unknown', sentence: 'Something went wrong inside Scriptorium.' };
const LINK_SCHEMES = new Set(['https:', 'http:', 'mailto:']);
const BROWSER_WAIT_MS = 10 * 60_000;
const PART_NUMBER = /^\d{1,3}(\.\d{1,3}){0,9}$/;
const refusedByServer = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { authenticationFailed?: unknown }).authenticationFailed === true;

// ---- argument checks: each returns the value, typed, or undefined
const text = (v: unknown, max: number, min = 1): string | undefined =>
  typeof v === 'string' && v.length >= min && v.length <= max ? v : undefined;
const address = (v: unknown) => {
  const s = text(v, 254, 3)?.trim();
  return s && /^[^\s@]+@[^\s@]+$/.test(s) ? s : undefined;
};
const requestId = (v: unknown) => (text(v, 64) && /^[\w-]+$/.test(v as string) ? (v as RequestId) : undefined);
const accountId = (v: unknown) => (text(v, 64) && /^[\w-]+$/.test(v as string) ? (v as AccountId) : undefined);
const server = (v: unknown): ServerSettings | undefined => {
  if (typeof v !== 'object' || v === null) return undefined;
  const s = v as Record<string, unknown>;
  const host = text(s['host'], 253)?.trim().toLowerCase();
  const port = s['port'];
  const username = text(s['username'], 254)?.trim();
  if (!host || !/^[a-z0-9.:[\]-]+$/.test(host)) return undefined;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  if (s['security'] !== 'tls' && s['security'] !== 'starttls') return undefined;
  if (!username) return undefined;
  return { host, port, security: s['security'], username };
};
const letterRef = (v: unknown): LetterRef | undefined => {
  if (typeof v !== 'object' || v === null) return undefined;
  const r = v as Record<string, unknown>;
  const uid = r['uid'];
  const uidValidity = text(r['uidValidity'], 20);
  if (!uidValidity || !/^\d+$/.test(uidValidity)) return undefined;
  if (typeof uid !== 'number' || !Number.isInteger(uid) || uid < 1 || uid > 0xffffffff) return undefined;
  return { uidValidity, uid };
};

function keyringState(): KeyringState {
  const available = safeStorage.isEncryptionAvailable();
  const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : 'system';
  const usable = available && backend !== 'basic_text' && backend !== 'unknown';
  return { usable, backend };
}

export interface HandlerOptions {
  /** Our own page sent the call. */
  readonly fromOurPage: (url: string | undefined) => boolean;
  /** The app runs from the dev server: the mock OAuth provider and the picture test origin may be switched on. */
  readonly dev: boolean;
}

export interface MailHandlers {
  /** How many remote picture requests main has sent, for the dev hook. */
  readonly remoteFetches: () => number;
}

export function registerMailHandlers({ fromOurPage, dev }: HandlerOptions): MailHandlers {
  const keyring = keyringState();
  const cipher: Cipher = {
    usable: () => keyring.usable,
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b),
  };
  const store = createAccountStore(path.join(app.getPath('userData'), 'accounts.json'), cipher);
  const table = providerTable(googleOAuth(process.env), dev ? process.env['SCRIPTORIUM_OAUTH_MOCK'] : undefined);
  const oauthDeps: OAuthDeps = { fetch, open: (url) => shell.openExternal(url), now: Date.now, waitMs: BROWSER_WAIT_MS };

  /** Passwords and refresh tokens for this session: from the keyring at launch, or from a sign-in. */
  const secrets = new Map<AccountId, string>();
  const tokens = new Map<AccountId, TokenSource>();
  const sessions = new Map<AccountId, Session>();
  const folders = new Map<AccountId, SpecialUse>(); // found now, used from step 6
  const requests = new Map<RequestId, AbortController>();
  /** The address each browser sign-in opened, for "Open the browser again". Never logged. */
  const browserUrls = new Map<RequestId, string>();
  let browserSignIn: RequestId | null = null;

  const clientFor = (a: Account): OAuthProvider | undefined => table.oauthFor(a.server.host)?.client;

  const summary = (a: Account): AccountSummary => ({
    id: a.id,
    address: a.address,
    server: a.server,
    how: a.how,
    remembered: a.remembered,
    needsSignIn: !secrets.has(a.id) || (a.how === 'google' && !clientFor(a)),
  });

  const track = (request: RequestId) => {
    const controller = new AbortController();
    requests.set(request, controller);
    return { signal: controller.signal, done: () => requests.delete(request) };
  };

  const fail = (err: unknown, at: Pick<ServerSettings, 'host' | 'port'>, signal?: AbortSignal, oauth?: { address: string; testing: boolean }) => ({
    ok: false as const,
    error: signal?.aborted ? CANCELLED : mapError(err, { server: at, online: net.isOnline(), ...(oauth ? { oauth } : {}) }),
  });

  /** Closes and forgets an account's connection and token. */
  const disconnect = async (id: AccountId) => {
    const session = sessions.get(id);
    sessions.delete(id);
    tokens.delete(id);
    await session?.close().catch(() => undefined);
  };

  const credentialFor = (account: Account, secret: string): Credential | undefined => {
    if (account.how === 'password') return { kind: 'password', password: secret };
    const client = clientFor(account);
    if (!client) return undefined;
    let source = tokens.get(account.id);
    if (!source) {
      source = createTokenSource(client, secret, oauthDeps, undefined, (next) => {
        secrets.set(account.id, next);
        store.save(account.address, account.server, next, 'google');
      });
      tokens.set(account.id, source);
    }
    return { kind: 'oauth', tokens: source };
  };

  /** The account's session, connecting lazily; undefined when the account is gone or must sign in again. */
  const sessionFor = (id: AccountId): { session: Session; account: Account } | undefined => {
    const account = store.list().find((a) => a.id === id);
    const secret = secrets.get(id);
    if (!account || secret === undefined) return undefined;
    let session = sessions.get(id);
    if (!session) {
      const credential = credentialFor(account, secret);
      if (!credential) return undefined;
      sessions.set(id, (session = createSession(account.server, credential)));
    }
    return { session, account };
  };

  /** Registers one channel: checks the sender and the arguments, and turns any throw into a value. */
  const handle = <A extends unknown[], R>(
    channel: string,
    parse: (args: unknown[]) => A | undefined,
    run: (...args: A) => Promise<R>,
    refused: R,
  ) => {
    ipcMain.handle(channel, async (event, ...raw) => {
      if (!fromOurPage(event.senderFrame?.url)) {
        console.warn(`${channel}: refused a call from outside the app`);
        return refused;
      }
      const args = parse(raw);
      if (!args) {
        console.warn(`${channel}: refused a call with bad arguments`);
        return refused;
      }
      try {
        return await run(...args);
      } catch (err) {
        console.warn(`${channel}: ${err instanceof Error ? err.name : 'failure'}`); // never the arguments: they may hold a password
        return refused;
      }
    });
  };
  const refused = { ok: false, error: BAD_CALL } as const;
  const all = <A extends unknown[]>(...values: A): Defined<A> | undefined =>
    values.every((v) => v !== undefined) ? (values as Defined<A>) : undefined;

  handle(
    CHANNEL.accounts,
    () => [] as [],
    async () => {
      const accounts = store.list();
      for (const a of accounts) if (a.secret !== null && !secrets.has(a.id)) secrets.set(a.id, a.secret);
      return { accounts: accounts.map(summary), keyring };
    },
    { accounts: [], keyring },
  );

  handle(
    CHANNEL.discover,
    ([a, r]) => all(address(a), requestId(r)),
    async (addr, request): Promise<Result<Awaited<ReturnType<typeof discover>>>> => {
      const { signal, done } = track(request);
      try {
        const network = {
          fetch: (url: string, init: { signal: AbortSignal }) =>
            url.startsWith('https://') ? fetch(url, { ...init, redirect: 'error' }) : Promise.reject(new Error('HTTPS only')),
          resolveMx: (d: string) => dns.resolveMx(d),
          resolveSrv: (n: string) => dns.resolveSrv(n),
        };
        return { ok: true, value: await discover(addr, network, signal, table) };
      } catch (err) {
        return { ok: false, error: signal.aborted ? CANCELLED : mapError(err, { server: { host: addr, port: 0 }, online: net.isOnline() }) };
      } finally {
        done();
      }
    },
    refused,
  );

  /** Keeps a new sign-in: the account, its secret for this session, its open session and folders. */
  const keep = async (account: Account, secret: string, session: Session, found: SpecialUse) => {
    await disconnect(account.id);
    sessions.set(account.id, session);
    secrets.set(account.id, secret);
    folders.set(account.id, found);
    return summary(account);
  };

  handle(
    CHANNEL.signIn,
    ([input, r]) => {
      const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
      const parsed = all(address(i['address']), text(i['password'], 1024), server(i['server']), requestId(r));
      if (!parsed) return undefined;
      const [addr, password, settings, request] = parsed;
      return [{ address: addr, password, server: settings }, request] as const;
    },
    async (input, request): Promise<Result<AccountSummary>> => {
      const { signal, done } = track(request);
      // Google shows its app passwords in groups of four letters
      const password = providerForHost(input.server.host)?.id === 'gmail' ? input.password.replace(/\s+/g, '') : input.password;
      const session = createSession(input.server, { kind: 'password', password });
      try {
        const found = await session.run(specialUse, signal);
        const account = store.save(input.address, input.server, password, 'password');
        return { ok: true, value: await keep(account, password, session, found) };
      } catch (err) {
        void session.close().catch(() => undefined);
        return fail(err, input.server, signal);
      } finally {
        done();
      }
    },
    refused,
  );

  handle(
    CHANNEL.signInWithBrowser,
    ([input, r]) => {
      const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
      // main takes the provider's own server, never the renderer's: only the host picks the provider
      const oauth = table.oauthFor(server(i['server'])?.host ?? '');
      return all(address(i['address']), oauth, requestId(r));
    },
    async (hint, { provider, client }, request): Promise<Result<AccountSummary>> => {
      if (browserSignIn) requests.get(browserSignIn)?.abort(); // one sign-in at a time
      browserSignIn = request;
      const { signal, done } = track(request);
      const context = { address: hint, testing: client.testing };
      try {
        const grant = await authorize(client, hint, oauthDeps, signal, (url) => browserUrls.set(request, url));
        browserUrls.delete(request);
        const address = grant.email ?? hint; // the account Google signed in, whatever the sheet said
        const settings: ServerSettings = { ...provider.imap, username: address };
        let saved: Account | null = null;
        const source = createTokenSource(client, grant.refreshToken, oauthDeps, grant, (next) => {
          if (!saved) return;
          secrets.set(saved.id, next);
          store.save(saved.address, saved.server, next, 'google');
        });
        const session = createSession(settings, { kind: 'oauth', tokens: source });
        try {
          // read the folders before anything is saved: a sign-in IMAP refuses leaves nothing behind
          const found = await session.run(specialUse, signal);
          const account = (saved = store.save(address, settings, grant.refreshToken, 'google'));
          const kept = await keep(account, grant.refreshToken, session, found);
          tokens.set(account.id, source);
          return { ok: true, value: kept };
        } catch (err) {
          void session.close().catch(() => undefined);
          void revoke(client, grant.refreshToken, oauthDeps);
          if (!signal.aborted && refusedByServer(err)) return { ok: false, error: imapRefusedToken(err) };
          return fail(err, settings, signal, context);
        }
      } catch (err) {
        if (!(err instanceof OAuthFailure)) console.warn(`sign-in with ${client.name}: ${err instanceof Error ? err.name : 'failure'}`);
        return fail(err, provider.imap, signal, context);
      } finally {
        browserUrls.delete(request);
        if (browserSignIn === request) browserSignIn = null;
        done();
      }
    },
    refused,
  );

  handle(
    CHANNEL.reopenBrowser,
    ([r]) => all(requestId(r)),
    async (request) => {
      const url = browserUrls.get(request);
      if (url) await shell.openExternal(url).catch(() => console.warn('reopenBrowser: the browser did not open'));
    },
    undefined,
  );

  handle(
    CHANNEL.removeAccount,
    ([id]) => all(accountId(id)),
    async (id): Promise<Result<{ revoked: boolean | null }>> => {
      const account = store.list().find((a) => a.id === id);
      const secret = secrets.get(id) ?? account?.secret ?? null;
      const client = account && clientFor(account);
      await disconnect(id);
      secrets.delete(id);
      folders.delete(id);
      let revoked: boolean | null = null;
      if (account?.how === 'google') {
        revoked = client && secret ? await revoke(client, secret, oauthDeps) : false;
        if (!revoked) console.warn('removeAccount: Google did not confirm the revocation');
      }
      store.remove(id);
      return { ok: true, value: { revoked } };
    },
    refused,
  );

  /** One mail operation on an account's session, cancellable by its request id. */
  const operate = async <T>(id: AccountId, request: RequestId | null, op: Parameters<Session['run']>[0]): Promise<Result<T>> => {
    const found = sessionFor(id);
    if (!found) return { ok: false, error: { kind: 'sign-in-refused', sentence: 'Scriptorium needs the password for this account again.' } };
    const tracked = request ? track(request) : null;
    const { account } = found;
    try {
      return { ok: true, value: (await found.session.run(op, tracked?.signal)) as T };
    } catch (err) {
      if (err instanceof OAuthFailure && err.kind === 'expired') {
        // the sign-in is over: keep the account, drop what no longer works
        store.forgetSecret(id);
        secrets.delete(id);
        void disconnect(id);
      }
      const client = clientFor(account);
      return fail(err, account.server, tracked?.signal, client ? { address: account.address, testing: client.testing } : undefined);
    } finally {
      tracked?.done();
    }
  };

  handle(CHANNEL.inbox, ([id, r]) => all(accountId(id), requestId(r)), (id, request) => operate(id, request, readInbox), refused);
  handle(
    CHANNEL.body,
    ([id, ref, r]) => all(accountId(id), letterRef(ref), requestId(r)),
    (id, ref, request) => operate(id, request, (client) => readBody(client, ref)),
    refused,
  );
  handle(
    CHANNEL.markSeen,
    ([id, ref]) => all(accountId(id), letterRef(ref)),
    async (id, ref) => {
      const result = await operate(id, null, (client) => markSeen(client, ref));
      return result.ok ? { ok: true as const, value: null } : result;
    },
    refused,
  );

  handle(
    CHANNEL.picture,
    ([id, ref, part, r]) => all(accountId(id), letterRef(ref), typeof part === 'string' && PART_NUMBER.test(part) ? part : undefined, requestId(r)),
    (id, ref, part, request) => operate(id, request, (client) => readPicture(client, ref, part)),
    refused,
  );

  // remote pictures: two at a time and sixty a minute, from main, never from the page
  let remoteFetches = 0;
  const limited = createLimiter(2, 60);
  const testOrigin = dev ? process.env['SCRIPTORIUM_PICTURE_TEST_ORIGIN'] : undefined;
  handle(
    CHANNEL.remotePicture,
    ([u, r]) => all(text(u, 2048), requestId(r)),
    async (url, request): Promise<Result<Picture>> => {
      const { signal, done } = track(request);
      try {
        const picture = await limited(() =>
          fetchRemote(url, { signal, onRequest: () => remoteFetches++, ...(testOrigin ? { testOrigin } : {}) }),
        );
        return { ok: true, value: picture };
      } catch (err) {
        return fail(err, { host: 'picture', port: 443 }, signal);
      } finally {
        done();
      }
    },
    refused,
  );

  handle(
    CHANNEL.cancel,
    ([r]) => all(requestId(r)),
    async (request) => {
      requests.get(request)?.abort();
    },
    undefined,
  );

  handle(
    CHANNEL.openLink,
    ([u]) => all(text(u, 4096)),
    async (raw) => {
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        return console.warn('openLink: refused an address that does not parse');
      }
      if (!LINK_SCHEMES.has(url.protocol)) return console.warn(`openLink: refused a ${url.protocol} link`);
      await shell.openExternal(url.href);
    },
    undefined,
  );

  app.on('before-quit', () => {
    for (const session of sessions.values()) void session.close().catch(() => undefined);
  });
  return { remoteFetches: () => remoteFetches };
}
