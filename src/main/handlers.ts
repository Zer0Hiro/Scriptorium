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
  type RequestId,
  type Result,
  type ServerSettings,
} from '../shared/ipc.ts';
import { createAccountStore, type Account, type Cipher } from './accounts.ts';
import { discover } from './discover.ts';
import { CANCELLED, mapError } from './errors.ts';
import { createSession, markSeen, readBody, readInbox, specialUse, type Session, type SpecialUse } from './imap.ts';
import { providerForHost } from './providers.ts';

type Defined<A extends unknown[]> = { [K in keyof A]: Exclude<A[K], undefined> };

const BAD_CALL: MailError = { kind: 'unknown', sentence: 'Something went wrong inside Scriptorium.' };
const LINK_SCHEMES = new Set(['https:', 'http:', 'mailto:']);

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

export function registerMailHandlers(fromOurPage: (url: string | undefined) => boolean): void {
  const keyring = keyringState();
  const cipher: Cipher = {
    usable: () => keyring.usable,
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b),
  };
  const store = createAccountStore(path.join(app.getPath('userData'), 'accounts.json'), cipher);
  /** Passwords for this session: from the keyring at launch, or typed at sign-in. */
  const passwords = new Map<AccountId, string>();
  const sessions = new Map<AccountId, Session>();
  const folders = new Map<AccountId, SpecialUse>(); // found now, used from step 6
  const requests = new Map<RequestId, AbortController>();

  const summary = (a: Account): AccountSummary => ({
    id: a.id,
    address: a.address,
    server: a.server,
    remembered: a.remembered,
    needsPassword: !passwords.has(a.id),
  });

  const track = (request: RequestId) => {
    const controller = new AbortController();
    requests.set(request, controller);
    return { signal: controller.signal, done: () => requests.delete(request) };
  };

  const fail = (err: unknown, at: Pick<ServerSettings, 'host' | 'port'>, signal?: AbortSignal): { ok: false; error: MailError } => ({
    ok: false,
    error: signal?.aborted ? CANCELLED : mapError(err, { server: at, online: net.isOnline() }),
  });

  /** The account's session, connecting lazily; undefined when the account is gone or has no password. */
  const sessionFor = (id: AccountId): { session: Session; account: Account } | undefined => {
    const account = store.list().find((a) => a.id === id);
    const password = passwords.get(id);
    if (!account || password === undefined) return undefined;
    let session = sessions.get(id);
    if (!session) sessions.set(id, (session = createSession(account.server, password)));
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
      for (const a of accounts) if (a.password !== null && !passwords.has(a.id)) passwords.set(a.id, a.password);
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
        return { ok: true, value: await discover(addr, network, signal) };
      } catch (err) {
        return { ok: false, error: signal.aborted ? CANCELLED : mapError(err, { server: { host: addr, port: 0 }, online: net.isOnline() }) };
      } finally {
        done();
      }
    },
    refused,
  );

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
      const session = createSession(input.server, password);
      try {
        const found = await session.run(specialUse, signal);
        const account = store.save(input.address, input.server, password);
        const old = sessions.get(account.id);
        sessions.set(account.id, session);
        void old?.close().catch(() => undefined);
        passwords.set(account.id, password);
        folders.set(account.id, found);
        return { ok: true, value: summary(account) };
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
    CHANNEL.removeAccount,
    ([id]) => all(accountId(id)),
    async (id): Promise<Result<null>> => {
      const session = sessions.get(id);
      sessions.delete(id);
      passwords.delete(id);
      folders.delete(id);
      await session?.close().catch(() => undefined);
      store.remove(id);
      return { ok: true, value: null };
    },
    refused,
  );

  /** One mail operation on an account's session, cancellable by its request id. */
  const operate = async <T>(id: AccountId, request: RequestId | null, op: Parameters<Session['run']>[0]): Promise<Result<T>> => {
    const found = sessionFor(id);
    if (!found) return { ok: false, error: { kind: 'sign-in-refused', sentence: 'Scriptorium needs the password for this account again.' } };
    const tracked = request ? track(request) : null;
    try {
      return { ok: true, value: (await found.session.run(op, tracked?.signal)) as T };
    } catch (err) {
      return fail(err, found.account.server, tracked?.signal);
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
}
