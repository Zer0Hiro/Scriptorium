// The IPC handlers behind window.mail. Main trusts nothing from the renderer: every call is checked
// for where it comes from and what it carries, and no handler throws across the bridge.
import { app, BrowserWindow, dialog, ipcMain, net, Notification, safeStorage, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { promises as dns } from 'node:dns';
import path from 'node:path';
import type { ImapFlow } from 'imapflow';
import {
  CHANNEL,
  type AccountId,
  type AccountSummary,
  type Box,
  type KeyringState,
  type LetterRef,
  type MailError,
  type MailEvent,
  type OutgoingServer,
  type PaperContent,
  type Enclosed,
  type EnclosureId,
  type PaperId,
  type Page,
  type Picture,
  type Inbox,
  type Thread,
  type RequestId,
  type Result,
  type Saved,
  type SavedId,
  type ServerSettings,
} from '../shared/ipc.ts';
import { createAccountStore, type Account, type Cipher } from './accounts.ts';
import { cleanName, ENCLOSURES_MAX, PAPER_MAX } from '../shared/address.ts';
import { domainOf, discover, discoverOutgoing, type Network } from './discover.ts';
import { CANCELLED, imapRefusedToken, isLoopback, MailFailure, mapError, mapFileError, mapSmtpError } from './errors.ts';
import { FileFailure, judge, sweepParts } from './files.ts';
import { createSession, fileSentCopy, makeFolder, markSeen, moveLetter, readBody, readFolders, partSources, readInbox, readPage, readPicture, savePart, type Credential, type Folders, type Session } from './imap.ts';
import { folderPath, folderState } from './folders.ts';
import { createOutbox, type Connection } from './outbox.ts';
import { createEnclosureStore } from './enclosures.ts';
import { createPaperStore } from './papers.ts';
import { sendRaw, verifyServer } from './smtp.ts';
import { createLimiter, fetchRemote } from './pictures.ts';
import { authorize, createTokenSource, OAuthFailure, revoke, type OAuthDeps, type TokenSource } from './oauth.ts';
import { googleOAuth, providerForHost, providerTable, type OAuthProvider } from './providers.ts';
import { createAnnounced, notificationBody } from './notify.ts';
import { createWatch, type Mark, type Watch } from './watch.ts';

type Defined<A extends unknown[]> = { [K in keyof A]: Exclude<A[K], undefined> };

const BAD_CALL: MailError = { kind: 'unknown', sentence: 'Something went wrong inside Scriptorium.' };
const LINK_SCHEMES = new Set(['https:', 'http:', 'mailto:']);
const BROWSER_WAIT_MS = 10 * 60_000;
const PART_NUMBER = /^\d{1,3}(\.\d{1,3}){0,9}$/;
const partNumber = (v: unknown) => (typeof v === 'string' && PART_NUMBER.test(v) ? v : undefined);
const SAVES_MAX = 60;
const SAVES_WINDOW_MS = 10 * 60_000;
const QUIT_HOLD_MS = 10_000;
const MESSAGE_ID_ARG = /^<[^\s<>@]{1,200}@[^\s<>@]{1,200}>$/;
/** Main keeps the summaries of this many announced letters, to word a notification from its own copies. */
const ANNOUNCED_MAX = 200;
const ANNOUNCE_REFS_MAX = 50;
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
const paperId = (v: unknown) => (text(v, 64) && /^[\w-]+$/.test(v as string) ? (v as PaperId) : undefined);
const enclosureId = (v: unknown) => (text(v, 64) && /^[\w-]+$/.test(v as string) ? (v as EnclosureId) : undefined);
const fileBytes = (v: unknown) => (v instanceof Uint8Array && v.byteLength <= ENCLOSURES_MAX.bytes ? v : undefined);
const isoTime = (v: unknown) => (text(v, 40) && !Number.isNaN(Date.parse(v as string)) ? (v as string) : undefined);
const thread = (v: unknown): Thread | null | undefined => {
  if (v === null) return null;
  if (typeof v !== 'object') return undefined;
  const t = v as Record<string, unknown>;
  const inReplyTo = t['inReplyTo'] === null ? null : text(t['inReplyTo'], 500);
  const refs = t['references'];
  if ((t['kind'] !== 'reply' && t['kind'] !== 'forward') || inReplyTo === undefined) return undefined;
  if (!Array.isArray(refs) || refs.length > PAPER_MAX.references || !refs.every((r) => typeof r === 'string' && MESSAGE_ID_ARG.test(r))) return undefined;
  return { kind: t['kind'], inReplyTo, references: refs as string[] };
};
const paperContent = (v: unknown): PaperContent | undefined => {
  if (typeof v !== 'object' || v === null) return undefined;
  const c = v as Record<string, unknown>;
  const to = text(c['to'], PAPER_MAX.line, 0);
  const cc = text(c['cc'], PAPER_MAX.line, 0);
  const subject = text(c['subject'], PAPER_MAX.subject, 0);
  const body = text(c['text'], PAPER_MAX.text, 0);
  const t = thread(c['thread']);
  return to === undefined || cc === undefined || subject === undefined || body === undefined || t === undefined
    ? undefined
    : { to, cc, subject, text: body, thread: t };
};
const outgoingServer = (v: unknown): OutgoingServer | undefined => {
  const parsed = server({ ...(typeof v === 'object' && v !== null ? v : {}), username: '-' });
  return parsed && { host: parsed.host, port: parsed.port, security: parsed.security };
};
type FolderContext = { box: 'kept' | 'burned'; moving: boolean };
/** The error context for reading a letter in a box: none for the inbox. */
const reading = (where: Box): FolderContext | undefined => (where === 'inbox' ? undefined : { box: where, moving: false });
/** A person never moves this many letters in a minute; a hostile page that got this far could. */
const MOVES_PER_MINUTE = 60;
const keptOrBurned = (v: unknown): 'kept' | 'burned' | undefined => (v === 'kept' || v === 'burned' ? v : undefined);
const box = (v: unknown): Box | undefined => (v === 'inbox' || v === 'kept' || v === 'burned' ? v : undefined);
const letterRef = (v: unknown): LetterRef | undefined => {
  if (typeof v !== 'object' || v === null) return undefined;
  const r = v as Record<string, unknown>;
  const where = box(r['box']);
  const uid = r['uid'];
  const uidValidity = text(r['uidValidity'], 20);
  if (!uidValidity || !/^\d+$/.test(uidValidity)) return undefined;
  if (typeof uid !== 'number' || !Number.isInteger(uid) || uid < 1 || uid > 0xffffffff || !where) return undefined;
  return { box: where, uidValidity, uid };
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
  /** Dev only: the next chooser takes these paths and shows no window. */
  readonly pick: (paths: string[]) => void;
  /** Something outside changed: every watch looks now. */
  readonly kick: (why: 'online' | 'resume' | 'network') => void;
  /** The computer is about to sleep. */
  readonly sleep: () => void;
  /**
   * The network came back: an account with a sign-in and no running watch (the app started offline)
   * gets `rebuilt`, so the page fetches its inbox as at launch.
   */
  readonly wakeUnwatched: () => void;
  /** The network is up: a watch still waiting for it connects. A tick can miss an outage shorter than itself. */
  readonly wakeOffline: () => void;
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
  /** A second connection for saving files, so a long download never holds up reading. One save at a time per account. */
  const saveSessions = new Map<AccountId, Session>();
  /** What each account's server offers, read once per launch and again when the user agrees to a folder. */
  const folders = new Map<AccountId, Folders>();
  const foldersOf = async (client: ImapFlow, id: AccountId): Promise<Folders> => {
    let found = folders.get(id);
    if (!found) folders.set(id, (found = await readFolders(client)));
    return found;
  };
  /** The folder path of a box. A box with no folder the user agreed to throws, as a folder that went does. */
  const pathOf = async (client: ImapFlow, id: AccountId, where: Box): Promise<string> => {
    const path = folderPath(where, await foldersOf(client, id), accountOf(id)?.folders ?? {});
    if (path === null) throw new MailFailure('no-folder');
    return path;
  };
  const requests = new Map<RequestId, AbortController>();
  /** The address each browser sign-in opened, for "Open the browser again". Never logged. */
  const browserUrls = new Map<RequestId, string>();
  let browserSignIn: RequestId | null = null;

  const clientFor = (a: Account): OAuthProvider | undefined => table.oauthFor(a.server.host)?.client;
  const network: Network = {
    fetch: (url, init) => (url.startsWith('https://') ? fetch(url, { ...init, redirect: 'error' }) : Promise.reject(new Error('HTTPS only'))),
    resolveMx: (d) => dns.resolveMx(d),
    resolveSrv: (n) => dns.resolveSrv(n),
  };

  const summary = (a: Account): AccountSummary => ({
    id: a.id,
    address: a.address,
    server: a.server,
    how: a.how,
    remembered: a.remembered,
    needsSignIn: !secrets.has(a.id) || (a.how === 'google' && !clientFor(a)),
    name: a.name,
    folders: foldersSummary(a),
  });
  /** Before the server's folders are read, every box reads as ready: main still refuses a move to a box that is not. */
  const foldersSummary = (a: Account): AccountSummary['folders'] => {
    const found = folders.get(a.id);
    if (!found) return { kept: { state: 'ready' }, burned: { state: 'ready' }, canMove: true };
    return { kept: folderState('kept', found, a.folders), burned: folderState('burned', found, a.folders), canMove: found.canMove };
  };

  const track = (request: RequestId) => {
    const controller = new AbortController();
    requests.set(request, controller);
    return { signal: controller.signal, done: () => requests.delete(request) };
  };

  const fail = (
    err: unknown,
    at: Pick<ServerSettings, 'host' | 'port'>,
    signal?: AbortSignal,
    oauth?: { address: string; testing: boolean },
    folder?: FolderContext,
  ) => ({
    ok: false as const,
    error: signal?.aborted ? CANCELLED : mapError(err, { server: at, online: net.isOnline(), ...(oauth ? { oauth } : {}), ...(folder ? { folder } : {}) }),
  });

  /** Closes and forgets an account's connection, watch and token. */
  const disconnect = async (id: AccountId) => {
    stopWatch(id);
    const closing = [sessions.get(id), saveSessions.get(id)];
    sessions.delete(id);
    saveSessions.delete(id);
    tokens.delete(id);
    await Promise.all(closing.map((s) => s?.close().catch(() => undefined)));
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
  const sessionFor = (id: AccountId, pool = sessions): { session: Session; account: Account } | undefined => {
    const account = store.list().find((a) => a.id === id);
    const secret = secrets.get(id);
    if (!account || secret === undefined) return undefined;
    let session = pool.get(id);
    if (!session) {
      const credential = credentialFor(account, secret);
      if (!credential) return undefined;
      pool.set(id, (session = createSession(account.server, credential)));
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
  const keep = async (account: Account, secret: string, session: Session, found: Folders) => {
    await disconnect(account.id);
    sessions.set(account.id, session);
    secrets.set(account.id, secret);
    folders.set(account.id, found);
    outbox.kick(account.id);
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
        const found = await session.run(readFolders, signal);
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
          const found = await session.run(readFolders, signal);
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
      outgoingSearch.delete(id);
      outbox.removeAccount(id);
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

  // ---- the watch: one per account, started by the first inbox fetch that works
  const watches = new Map<AccountId, Watch>();
  const announced = createAnnounced(ANNOUNCED_MAX);
  const send = (event: MailEvent) => {
    for (const w of BrowserWindow.getAllWindows()) if (fromOurPage(w.webContents.getURL())) w.webContents.send(CHANNEL.onMail, event);
  };
  function stopWatch(id: AccountId) {
    const watch = watches.get(id);
    watches.delete(id);
    void watch?.stop(); // nothing waits for it, quitting included
  }

  const watchInbox = (id: AccountId, mark: Mark) => {
    const running = watches.get(id);
    if (running) {
      running.start(mark); // only moves the mark
      running.kick('user'); // wakes a watch that waits
      return;
    }
    const account = accountOf(id);
    const secret = secrets.get(id);
    const credential = account && secret !== undefined ? credentialFor(account, secret) : undefined;
    if (!account || !credential) return;
    const client = clientFor(account);
    const oauth = client ? { address: account.address, testing: client.testing } : undefined;
    const watch: Watch = createWatch({
      server: account.server,
      credential,
      clock: { now: Date.now, after: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); } },
      online: () => net.isOnline(),
      random: Math.random,
      log: (line) => console.log(line),
      emit: (event) => {
        if (watches.get(id) !== watch) return;
        if (event.kind === 'arrived') {
          announced.remember(id, event.letters);
          return send({ ...event, account: id });
        }
        if (event.kind === 'rebuilt') return send({ kind: 'rebuilt', account: id });
        if (event.kind === 'changed') return send({ kind: 'changed', account: id });
        if (event.kind === 'read') {
          const letters = event.letters.map(({ uid, seen }) => ({ ref: { box: 'inbox' as const, uidValidity: event.uidValidity, uid }, seen }));
          return send({ kind: 'read', account: id, letters });
        }
        if (event.state === 'stopped' && event.error !== undefined) {
          const error = mapError(event.error, { server: account.server, online: net.isOnline(), ...(oauth ? { oauth } : {}) });
          if (error.kind === 'sign-in-expired') {
            // as step 3b does for any operation: keep the account, drop what no longer works
            store.forgetSecret(id);
            secrets.delete(id);
            void disconnect(id);
          }
          return send({ kind: 'watch', account: id, state: event.state, error });
        }
        send({ kind: 'watch', account: id, state: event.state });
      },
    });
    watches.set(id, watch);
    watch.start(mark);
  };

  /**
   * One mail operation on an account's session, cancellable by its request id. `folder`: the box it
   * concerns, for its error. `own`: a sentence of the caller's for a failure that is not the server's.
   */
  const operate = async <T>(
    id: AccountId,
    request: RequestId | null,
    op: (client: ImapFlow, signal: AbortSignal | undefined) => Promise<unknown>,
    folder?: FolderContext,
    { pool = sessions, own }: { pool?: Map<AccountId, Session>; own?: (err: unknown) => MailError | null } = {},
  ): Promise<Result<T>> => {
    const found = sessionFor(id, pool);
    if (!found) return { ok: false, error: { kind: 'sign-in-refused', sentence: 'Scriptorium needs the password for this account again.' } };
    const tracked = request ? track(request) : null;
    const { account } = found;
    try {
      const value = (await found.session.run((client) => op(client, tracked?.signal), tracked?.signal)) as T;
      outbox.fileLater(id);
      return { ok: true, value };
    } catch (err) {
      if (err instanceof OAuthFailure && err.kind === 'expired') {
        // the sign-in is over: keep the account, drop what no longer works, the watch included
        store.forgetSecret(id);
        secrets.delete(id);
        void disconnect(id);
      }
      const mine = tracked?.signal.aborted ? null : own?.(err);
      if (mine) return { ok: false, error: mine };
      const client = clientFor(account);
      return fail(err, account.server, tracked?.signal, client ? { address: account.address, testing: client.testing } : undefined, folder);
    } finally {
      tracked?.done();
    }
  };

  handle(
    CHANNEL.inbox,
    ([id, r]) => all(accountId(id), requestId(r)),
    async (id, request): Promise<Result<Inbox>> => {
      // the folders are read with the first inbox, so the page knows whether the coffer and the brazier must ask
      const result = await operate<Awaited<ReturnType<typeof readInbox>>>(id, request, async (client) => {
        await foldersOf(client, id);
        return readInbox(client);
      });
      if (!result.ok) return result;
      searchOutgoing(id); // in the background, so the first letter does not wait for it
      // waiting letters go once the inbox shows the credential works, after the page has said they wait
      outbox.kick(id);
      const { mark, ...inbox } = result.value;
      watchInbox(id, mark);
      return { ok: true, value: inbox };
    },
    refused,
  );
  handle(
    CHANNEL.body,
    ([id, ref, r]) => all(accountId(id), letterRef(ref), requestId(r)),
    (id, ref, request) => operate(id, request, async (client) => readBody(client, await pathOf(client, id, ref.box), ref), reading(ref.box)),
    refused,
  );
  handle(
    CHANNEL.markSeen,
    ([id, ref]) => all(accountId(id), letterRef(ref)),
    async (id, ref) => {
      const result = await operate(id, null, async (client) => markSeen(client, await pathOf(client, id, ref.box), ref), reading(ref.box));
      return result.ok ? { ok: true as const, value: null } : result;
    },
    refused,
  );

  handle(
    CHANNEL.picture,
    ([id, ref, part, r]) => all(accountId(id), letterRef(ref), partNumber(part), requestId(r)),
    (id, ref, part, request) => operate(id, request, async (client) => readPicture(client, await pathOf(client, id, ref.box), ref, part), reading(ref.box)),
    refused,
  );

  // ---- saving files: to the Downloads folder, under the name main read, never opened unless judged a document
  /** The files saved in this session, by the ids the page was given. Nothing else names a file main may open. */
  const saved = new Map<SavedId, { path: string; name: string; opens: boolean; program: boolean }>();
  const saveTimes = new Map<AccountId, number[]>();
  const downloads = () => app.getPath('downloads');
  void sweepParts(downloads());
  const savedId = (v: unknown) => (typeof v === 'string' && saved.has(v as SavedId) ? (v as SavedId) : undefined);
  handle(
    CHANNEL.saveAttachment,
    ([id, ref, part, r]) => all(accountId(id), letterRef(ref), partNumber(part), requestId(r)),
    async (id, ref, part, request): Promise<Result<Saved>> => {
      const folder = path.basename(downloads());
      const now = Date.now();
      const recent = (saveTimes.get(id) ?? []).filter((at) => now - at < SAVES_WINDOW_MS);
      saveTimes.set(id, recent);
      if (recent.length >= SAVES_MAX) {
        const minutes = Math.max(1, Math.ceil((recent[0]! + SAVES_WINDOW_MS - now) / 60_000));
        return { ok: false, error: mapFileError(new FileFailure('too-many-saves'), { name: '', folder, minutes })! };
      }
      recent.push(now);
      let name = 'this file';
      const result = await operate<Awaited<ReturnType<typeof savePart>>>(
        id,
        request,
        async (client, signal) => savePart(client, await pathOf(client, id, ref.box), ref, part, downloads(), signal!, (n) => (name = n)),
        reading(ref.box),
        {
          pool: saveSessions,
          own: (err) => {
            // never the name in the log: it is as private as a subject
            console.warn(`saveAttachment: ${err instanceof FileFailure ? err.kind : String((err as { code?: unknown })?.code ?? 'failure')}`);
            return mapFileError(err, { name, folder });
          },
        },
      );
      if (!result.ok) return result;
      const file = result.value;
      const verdict = judge(file.name, file.head);
      const savedAs = randomUUID() as SavedId;
      saved.set(savedAs, { path: file.path, name: file.name, ...verdict });
      return { ok: true, value: { id: savedAs, name: file.name, folder, ...verdict } };
    },
    refused,
  );
  /** The saved file, when a regular file is still at its path: a link put there since is not followed. */
  const stillThere = async (file: { path: string }) => (await lstat(file.path).catch(() => null))?.isFile() === true;
  const cannotOpen = (file: { path: string; name: string }, reason?: string) => ({
    ok: false as const,
    error: mapFileError(new FileFailure('cannot-open', reason), { name: file.name, folder: path.basename(path.dirname(file.path)) })!,
  });
  handle(
    CHANNEL.openSaved,
    ([s]) => all(savedId(s)),
    async (sid): Promise<Result<null>> => {
      const file = saved.get(sid)!;
      if (!(await stillThere(file))) return cannotOpen(file, 'gone');
      if (!file.opens) return cannotOpen(file);
      // measured: openPath answers '' for a file of any type, so its answer says little; a string is a failure
      const answer = await shell.openPath(file.path);
      if (!answer) return { ok: true, value: null };
      const failed = cannotOpen(file);
      return { ok: false, error: { ...failed.error, detail: answer.slice(0, 200) } };
    },
    refused,
  );
  handle(
    CHANNEL.showSaved,
    ([s]) => all(savedId(s)),
    async (sid): Promise<Result<null>> => {
      const file = saved.get(sid)!;
      if (!(await stillThere(file))) return cannotOpen(file, 'gone');
      shell.showItemInFolder(file.path);
      return { ok: true, value: null };
    },
    refused,
  );

  handle(
    CHANNEL.letters,
    ([id, b, before, r]) => all(accountId(id), box(b), before === null ? null : letterRef(before), requestId(r)),
    (id, where, before, request) =>
      operate<Page>(id, request, async (client) => readPage(client, await pathOf(client, id, where), where, before?.box === where ? before : null), reading(where)),
    refused,
  );

  /** When each account's last moves were made, for the limit. */
  const moves = new Map<AccountId, number[]>();
  handle(
    CHANNEL.move,
    ([id, ref, to, r]) => all(accountId(id), letterRef(ref), box(to), requestId(r)),
    async (id, ref, to, request): Promise<Result<{ moved: LetterRef | null }>> => {
      const account = accountOf(id);
      const folder: FolderContext | undefined = to !== 'inbox' ? { box: to, moving: true } : ref.box !== 'inbox' ? { box: ref.box, moving: true } : undefined;
      if (!account || ref.box === to) return { ok: false, error: BAD_CALL };
      const now = Date.now();
      const recent = (moves.get(id) ?? []).filter((at) => now - at < 60_000);
      moves.set(id, recent);
      if (recent.length >= MOVES_PER_MINUTE) return fail(new MailFailure('too-many-moves'), account.server, undefined, undefined, folder);
      recent.push(now);
      // the watch would hear a letter put back on the pile as new
      const hush = to === 'inbox' ? watches.get(id)?.hush() : undefined;
      const result = await operate<LetterRef | null>(
        id,
        request,
        async (client) => {
          if (!(await foldersOf(client, id)).canMove) throw new MailFailure('cannot-move');
          return moveLetter(client, await pathOf(client, id, ref.box), ref, await pathOf(client, id, to), to);
        },
        folder,
      );
      // with no new UID, or a move that failed half way, the watch takes the inbox as it is now
      const moved = result.ok ? result.value : null;
      hush?.release(moved ? { uidValidity: moved.uidValidity, next: moved.uid + 1 } : null);
      return result.ok ? { ok: true, value: { moved } } : result;
    },
    refused,
  );

  handle(
    CHANNEL.confirmFolder,
    ([id, b, r]) => all(accountId(id), keptOrBurned(b), requestId(r)),
    async (id, which, request): Promise<Result<AccountSummary>> => {
      const result = await operate<null>(
        id,
        request,
        async (client) => {
          const account = accountOf(id);
          if (!account) throw new MailFailure('no-folder');
          const state = folderState(which, await foldersOf(client, id), account.folders);
          if (state.state === 'ready') return null;
          if (!state.exists) await makeFolder(client, state.path);
          store.setFolder(id, which, state.path);
          folders.set(id, await readFolders(client));
          return null;
        },
        { box: which, moving: false },
      );
      if (!result.ok) return result;
      const account = accountOf(id);
      return account ? { ok: true, value: summary(account) } : { ok: false, error: BAD_CALL };
    },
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

  // ---- sending
  /** Discovery's answer per account, kept until a send through it works and it is stored. */
  const outgoingSearch = new Map<AccountId, Promise<ServerSettings | null>>();
  const accountOf = (id: AccountId) => store.list().find((a) => a.id === id);
  const noServer = (a: Account): MailError => ({
    kind: 'no-outgoing-server',
    sentence: `Scriptorium does not know the outgoing mail server of ${domainOf(a.address)}.`,
  });

  /** Where the account's letters go without asking anyone: stored, or its provider's row. */
  const knownOutgoing = (a: Account): { server: ServerSettings; stored: boolean } | null => {
    // an OAuth account sends through the table's host only: never a token to a discovered or typed server
    const row = a.how === 'google' ? table.oauthFor(a.server.host)?.provider : providerForHost(a.server.host);
    if (a.how === 'google') return row?.smtp ? { server: { ...row.smtp, username: a.server.username }, stored: false } : null;
    if (a.smtp) return { server: a.smtp, stored: true };
    return row?.smtp ? { server: { ...row.smtp, username: a.server.username }, stored: false } : null;
  };
  const searchOutgoing = (id: AccountId) => {
    const a = accountOf(id);
    if (!a || knownOutgoing(a) || outgoingSearch.has(id)) return;
    const search = discoverOutgoing(a.address, network, new AbortController().signal, table)
      .then((found) => (found ? { ...found, username: a.server.username } : null))
      .catch(() => null);
    outgoingSearch.set(id, search);
  };
  const credentialOf = (a: Account): Credential | undefined => {
    const secret = secrets.get(a.id) ?? a.secret ?? undefined;
    return secret === undefined ? undefined : credentialFor(a, secret);
  };

  const outbox = createOutbox({
    store: createPaperStore(path.join(app.getPath('userData'), 'papers.json')),
    enclosures: createEnclosureStore(path.join(app.getPath('userData'), 'enclosures')),
    clock: {
      now: Date.now,
      after: (ms, run) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    },
    online: () => net.isOnline(),
    notify: (event) => {
      for (const w of BrowserWindow.getAllWindows()) if (fromOurPage(w.webContents.getURL())) w.webContents.send(CHANNEL.onPaper, event);
    },
    account: (id) => {
      const a = accountOf(id);
      return a && { address: a.address, name: a.name };
    },
    connect: async (id) => {
      const a = accountOf(id);
      if (!a) return { ok: false, error: BAD_CALL, wait: false };
      const credential = credentialOf(a);
      if (!credential) {
        return { ok: false, wait: false, error: { kind: 'sign-in-refused', sentence: 'Scriptorium needs the password for this account again. The letter is kept.' } };
      }
      const oauth = a.how === 'google' ? { address: a.address, testing: clientFor(a)?.testing ?? false } : undefined;
      let at = knownOutgoing(a)?.server ?? null;
      if (!at && a.how === 'password') {
        searchOutgoing(id);
        at = (await outgoingSearch.get(id)) ?? null;
      }
      if (!at) return { ok: false, error: noServer(a), wait: false };
      return { ok: true, value: { server: at, credential, ...(oauth ? { oauth } : {}) } satisfies Connection };
    },
    deliver: (connection, message) => sendRaw(connection.server, connection.credential, message),
    worked: (id, connection) => {
      const a = accountOf(id);
      if (a && a.how === 'password' && !a.smtp) store.setSmtp(id, connection.server);
      outgoingSearch.delete(id);
    },
    sentCopy: (id) => {
      const a = accountOf(id);
      const row = a && (a.how === 'google' ? table.oauthFor(a.server.host)?.provider : providerForHost(a.server.host));
      // the row's word holds only for the row's own server
      return row?.sentCopy === 'provider' && a && knownOutgoing(a)?.server.host === row.smtp?.host ? 'provider' : 'check';
    },
    file: async (job, raw) => {
      const found = sessionFor(job.account);
      if (!found) throw new Error('no session');
      return found.session.run(async (client) => {
        const { sent } = await foldersOf(client, job.account);
        if (!sent) return 'none';
        return fileSentCopy(client, sent, job.messageId, raw, new Date(job.date));
      });
    },
    uuid: randomUUID,
  });
  outbox.start();

  handle(CHANNEL.papers, () => [] as [], async () => outbox.papers(), []);
  handle(
    CHANNEL.savePaper,
    ([input]) => {
      const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
      const id = i['id'] === null ? null : paperId(i['id']);
      const parsed = all(accountId(i['account']), paperContent(i['content']));
      return parsed && id !== undefined ? ([{ id, account: parsed[0], content: parsed[1] }] as const) : undefined;
    },
    async (input) => (accountOf(input.account) ? outbox.save(input) : refused),
    refused,
  );
  handle(CHANNEL.discardPaper, ([id]) => all(paperId(id)), async (id) => outbox.discard(id), refused);
  handle(CHANNEL.seal, ([id, at]) => all(paperId(id), isoTime(at)), async (id, at) => outbox.seal(id, at), refused);
  handle(CHANNEL.takeBack, ([id]) => all(paperId(id)), async (id) => outbox.takeBack(id), refused);
  handle(CHANNEL.send, ([id]) => all(paperId(id)), (id) => outbox.send(id), refused);
  /** A failure that is not the paper's state: logged by its code, never with a name. */
  const enclosing = async (run: () => Promise<Result<Enclosed>>): Promise<Result<Enclosed>> => {
    try {
      return await run();
    } catch (err) {
      if (err instanceof FileFailure && err.kind === 'cancelled') return { ok: false, error: CANCELLED };
      console.warn(`enclose: ${(err as { code?: string }).code ?? 'failure'}`);
      return refused;
    }
  };
  handle(
    CHANNEL.encloseBytes,
    ([paper, name, data]) => all(paperId(paper), text(name, 255), fileBytes(data)),
    (paper, name, data) => enclosing(() => outbox.enclose(paper, [{ kind: 'bytes', name, data }])),
    refused,
  );
  /** One chooser at a time: a second call while it shows is cancelled. */
  let choosing = false;
  let picked: string[] | null = null;
  handle(
    CHANNEL.chooseEnclosures,
    ([paper]) => all(paperId(paper)),
    async (paper): Promise<Result<Enclosed>> => {
      if (choosing) return { ok: false, error: CANCELLED };
      if (!outbox.papers().some((p) => p.id === paper)) return refused;
      choosing = true;
      try {
        let paths = picked;
        picked = null;
        if (!paths) {
          const win = BrowserWindow.getAllWindows()[0];
          const options = { title: 'Enclose a file', buttonLabel: 'Enclose', properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'> };
          const chosen = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
          if (chosen.canceled) return { ok: false, error: CANCELLED };
          paths = chosen.filePaths;
        }
        const files = paths;
        return await enclosing(() => outbox.enclose(paper, files.map((p) => ({ kind: 'path', path: p }))));
      } finally {
        choosing = false;
      }
    },
    refused,
  );
  handle(
    CHANNEL.encloseParts,
    ([paper, id, ref, parts, r]) =>
      all(paperId(paper), accountId(id), letterRef(ref), Array.isArray(parts) && parts.length >= 1 && parts.length <= 40 && parts.every((p) => partNumber(p)) ? (parts as string[]) : undefined, requestId(r)),
    async (paper, id, ref, parts, request): Promise<Result<Enclosed>> => {
      // the files come over the second connection, as a save does, so reading goes on
      const result = await operate<Result<Enclosed>>(
        id,
        request,
        async (client, signal) => outbox.enclose(paper, await partSources(client, await pathOf(client, id, ref.box), ref, parts), signal),
        undefined,
        { pool: saveSessions, own: (err) => (err instanceof FileFailure && err.kind === 'cancelled' ? CANCELLED : null) },
      );
      return result.ok ? result.value : result;
    },
    refused,
  );
  handle(CHANNEL.unenclose, ([paper, e]) => all(paperId(paper), enclosureId(e)), (paper, e) => outbox.unenclose(paper, e), refused);

  handle(
    CHANNEL.outgoing,
    ([id]) => all(accountId(id)),
    async (id): Promise<Result<{ server: ServerSettings | null; suggestion: OutgoingServer | null; searching: boolean }>> => {
      const a = accountOf(id);
      if (!a) return refused;
      const known = knownOutgoing(a)?.server ?? null;
      const search = outgoingSearch.get(id);
      // a search that has ended is answered at once; one still running says so
      const settled = search ? await Promise.race([search, new Promise<'running'>((r) => setTimeout(() => r('running'), 0))]) : null;
      const server = known ?? (settled === 'running' ? null : settled);
      const suggestion: OutgoingServer | null =
        server || a.how === 'google'
          ? null
          : isLoopback(a.server.host)
            ? { host: a.server.host, port: 1025, security: 'starttls' }
            : a.server.host.startsWith('imap.')
              ? { host: `smtp.${a.server.host.slice(5)}`, port: 465, security: 'tls' }
              : null;
      return { ok: true, value: { server, suggestion, searching: settled === 'running' } };
    },
    refused,
  );

  handle(
    CHANNEL.saveOutgoing,
    ([id, srv, r]) => all(accountId(id), outgoingServer(srv), requestId(r)),
    async (id, typed, request): Promise<Result<null>> => {
      const a = accountOf(id);
      if (!a) return refused;
      // never a token to a typed server
      if (a.how === 'google') return { ok: false, error: { kind: 'unknown', sentence: 'This account sends through its provider only.' } };
      const credential = credentialOf(a);
      if (!credential) return { ok: false, error: { kind: 'sign-in-refused', sentence: 'Scriptorium needs the password for this account again.' } };
      const settings: ServerSettings = { ...typed, username: a.server.username };
      const { signal, done } = track(request);
      try {
        await verifyServer(settings, credential, {}, signal);
        store.setSmtp(id, settings);
        outgoingSearch.delete(id);
        outbox.kick(id);
        return { ok: true, value: null };
      } catch (err) {
        if (signal.aborted) return { ok: false, error: CANCELLED };
        return { ok: false, error: mapSmtpError(err, { server: settings, online: net.isOnline(), recipients: '' }).error };
      } finally {
        done();
      }
    },
    refused,
  );

  handle(
    CHANNEL.setName,
    ([id, n]) => all(accountId(id), text(n, 400, 0)),
    async (id, name): Promise<Result<AccountSummary>> => {
      store.setName(id, cleanName(name));
      const a = accountOf(id);
      return a ? { ok: true, value: summary(a) } : refused;
    },
    refused,
  );

  // ---- the notification while the window is hidden: one at most, worded from main's own copies
  let shown: Notification | null = null;
  handle(
    CHANNEL.announce,
    ([id, refs]) => {
      if (!Array.isArray(refs) || refs.length > ANNOUNCE_REFS_MAX) return undefined;
      const parsed = refs.map(letterRef);
      return all(accountId(id), parsed.every((r) => r !== undefined) ? (parsed as LetterRef[]) : undefined);
    },
    async (id, refs) => {
      shown?.close();
      shown = null;
      const letters = accountOf(id) ? announced.lettersFor(id, refs) : [];
      const body = notificationBody(letters);
      if (!body || !Notification.isSupported()) return;
      const notification = new Notification({ title: 'Scriptorium', body });
      notification.on('click', () => {
        const win = BrowserWindow.getAllWindows()[0];
        if (!win) return;
        win.show();
        win.focus();
      });
      shown = notification;
      notification.show();
    },
    undefined,
  );

  // A letter on its way holds the quit for up to 10 s; a waiting one does not.
  let quitting = false;
  app.on('before-quit', (event) => {
    if (!quitting && outbox.papers().some((p) => p.status.kind === 'sending')) {
      quitting = true;
      event.preventDefault();
      void Promise.race([outbox.idle(), new Promise((r) => setTimeout(r, QUIT_HOLD_MS))]).then(() => app.quit());
      return;
    }
    outbox.stop();
    for (const id of [...watches.keys()]) stopWatch(id);
    for (const session of [...sessions.values(), ...saveSessions.values()]) void session.close().catch(() => undefined);
  });
  return {
    remoteFetches: () => remoteFetches,
    pick: (paths) => {
      if (dev) picked = paths;
    },
    kick: (why) => {
      for (const watch of watches.values()) watch.kick(why);
    },
    sleep: () => {
      for (const watch of watches.values()) watch.sleep();
    },
    wakeUnwatched: () => {
      for (const account of store.list()) if (secrets.has(account.id) && !watches.has(account.id)) send({ kind: 'rebuilt', account: account.id });
    },
    wakeOffline: () => {
      for (const watch of watches.values()) if (watch.state() === 'offline') watch.kick('online');
    },
  };
}
