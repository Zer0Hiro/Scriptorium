// IMAP in the main process. No electron imports, so node --test runs it against a local server.
import { unlink } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { ImapFlow, type FetchMessageObject, type FetchQueryObject, type MessageStructureObject } from 'imapflow';
import type { Attachment, Box, Correspondent, Inbox, LetterBody, LetterHeading, LetterRef, LetterSummary, Page, Picture, PicturePart, ServerSettings } from '../shared/ipc.ts';
import { MESSAGE_ID } from './compose.ts';
import { isLoopback, MailFailure } from './errors.ts';
import type { Source } from './enclosures.ts';
import { fileName, saveStream } from './files.ts';
import { isPicturePart, PART_BYTES_MAX, PictureFailure, toPicture } from './pictures.ts';
import type { TokenSource } from './oauth.ts';
import type { Mark } from './watch.ts';
import { sortOf } from './sort.ts';

export const INBOX_SIZE = 30;
const BODY_MAX = 512 * 1024;
const IDLE_LOGOUT_MS = 30_000;

export interface ConnectOptions {
  /** Accept a self-signed certificate on a loopback host (Proton Mail Bridge). On unless a test turns it off. */
  readonly trustLoopback?: boolean;
  /**
   * Makes the watch's client, which idles. `expiresAt`: when the access token this connection signs
   * in with stops working, for an OAuth account; imapflow closes the session 5 minutes before.
   */
  readonly watch?: { readonly expiresAt: number | null };
  /** The tests cut these to seconds. */
  readonly timeouts?: { readonly socketTimeout?: number; readonly maxIdleTime?: number };
}

/** A folder that stands for a box. `byServer`: the server flagged it; otherwise imapflow matched its name. */
export interface Folder {
  readonly path: string;
  readonly byServer: boolean;
}
/** What the server offers: Sent, the folders for the kept and the burned letters, and whether it can move one letter alone. */
export interface Folders {
  readonly sent: string | null;
  readonly kept: Folder | null;
  readonly burned: Folder | null;
  /** Every folder path the server listed, to check a stored one. */
  readonly paths: ReadonlySet<string>;
  readonly canMove: boolean;
}

export type Credential = { kind: 'password'; password: string } | { kind: 'oauth'; tokens: TokenSource };
/** What one connection signs in with: a password, or an access token that is good now. */
export type ClientAuth = { pass: string } | { accessToken: string };

export function createClient(server: ServerSettings, auth: ClientAuth, options: ConnectOptions = {}): ImapFlow {
  const trust = (options.trustLoopback ?? true) && isLoopback(server.host);
  return new ImapFlow({
    host: server.host,
    port: server.port,
    secure: server.security === 'tls', // 993
    doSTARTTLS: server.security === 'starttls' ? true : undefined, // fail if the server offers no STARTTLS
    auth: { user: server.username, ...auth }, // imapflow picks OAUTHBEARER for a token when offered, else XOAUTH2
    tls: trust ? { rejectUnauthorized: false } : {},
    logger: false, // the default logger prints every command, the password included
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: options.timeouts?.socketTimeout ?? 60_000,
    ...(options.watch
      ? {
          disableAutoIdle: false,
          autoIdleDelay: 1_000, // IDLE starts 1 s after the last command
          maxIdleTime: options.timeouts?.maxIdleTime ?? 20 * 60_000, // RFC 2177 asks for less than 29 minutes
          ...(options.watch.expiresAt ? { sessionExpires: options.watch.expiresAt } : {}),
        }
      : { disableAutoIdle: true }),
  });
}

/** MOVE, or UIDPLUS for imapflow's copy and `UID EXPUNGE`. Without both, the only way left expunges letters it was not asked about. */
export function canMove(client: ImapFlow): boolean {
  return client.capabilities.has('MOVE') || client.capabilities.has('UIDPLUS');
}

/**
 * The folders by special use. imapflow also matches folders by their names in many languages and
 * says so in `specialUseSource`: such a folder is a suggestion, never a destination by itself.
 * Gmail has no \Archive: its \All stands in.
 */
export async function readFolders(client: ImapFlow): Promise<Folders> {
  const found = new Map<string, Folder>();
  const paths = new Set<string>();
  for (const box of await client.list()) {
    paths.add(box.path);
    if (box.specialUse && !found.has(box.specialUse)) found.set(box.specialUse, { path: box.path, byServer: box.specialUseSource === 'extension' });
  }
  return {
    sent: found.get('\\Sent')?.path ?? null,
    kept: found.get('\\Archive') ?? found.get('\\All') ?? null,
    burned: found.get('\\Trash') ?? null,
    paths,
    canMove: canMove(client),
  };
}

/** Runs `work` with the folder at `path` open and locked. A folder that will not open is the inbox's failure, or a missing folder's. */
async function withBox<T>(client: ImapFlow, path: string, work: () => Promise<T>): Promise<T> {
  let lock;
  try {
    lock = await client.getMailboxLock(path);
  } catch (err) {
    if (typeof (err as { code?: unknown }).code === 'string') throw err; // the connection, not the folder
    throw new MailFailure(path === 'INBOX' ? 'no-inbox' : 'no-folder');
  }
  try {
    return await work();
  } finally {
    lock.release();
  }
}

function correspondent(from: { name?: string; address?: string } | undefined): Correspondent {
  const address = from?.address ?? '';
  return { name: from?.name?.trim() || address, address };
}

/** What a list row counts as files: the attachments, and the pictures the letter does not show in its words. */
function countFiles(node: MessageStructureObject | undefined): number {
  if (!node) return 0;
  const parts = walk(node);
  return parts.attachments.length + parts.pictures.filter((p) => !p.cid).length;
}

/** The fields a letter's summary is made from, for the inbox and for the watch. */
export const SUMMARY_FIELDS: FetchQueryObject = {
  uid: true,
  envelope: true,
  flags: true,
  internalDate: true,
  bodyStructure: true,
  headers: ['list-unsubscribe', 'list-id', 'precedence'],
};

/** One letter as the page lists it, and when it arrived (0 when the server did not say). */
export function summarise(m: FetchMessageObject, box: Box, uidValidity: string): LetterSummary & { arrived: number } {
  const arrived = m.internalDate ? new Date(m.internalDate).getTime() : 0;
  const to = m.envelope?.to?.find((p) => p.address);
  return {
    box,
    uidValidity,
    uid: m.uid,
    from: correspondent(m.envelope?.from?.[0]),
    subject: m.envelope?.subject?.trim() || '(no subject)',
    date: new Date(m.envelope?.date ?? arrived).toISOString(),
    seen: m.flags?.has('\\Seen') ?? false,
    attachments: countFiles(m.bodyStructure),
    to: to ? correspondent(to) : null,
    sort: sortOf(m.headers),
    arrived,
  };
}

/**
 * The newest 30 by arrival, newest first, with the server's totals. `mark` is one above the highest
 * UID fetched, 1 for an empty inbox: the watch announces nothing below it.
 */
export async function readInbox(client: ImapFlow): Promise<Inbox & { mark: Mark }> {
  return withBox(client, 'INBOX', async () => {
    await settle(client);
    const mailbox = client.mailbox;
    if (!mailbox) throw new MailFailure('no-inbox');
    const total = mailbox.exists;
    const uidValidity = String(mailbox.uidValidity);
    const letters: (LetterSummary & { arrived: number })[] = [];
    if (total > 0) {
      const range = `${Math.max(1, total - INBOX_SIZE + 1)}:*`;
      for await (const m of client.fetch(range, SUMMARY_FIELDS)) letters.push(summarise(m, 'inbox', uidValidity));
    }
    letters.sort((a, b) => b.arrived - a.arrived || b.uid - a.uid);
    const status = await client.status('INBOX', { unseen: true });
    return {
      letters: letters.map(({ arrived: _, ...letter }) => letter),
      total,
      unseen: (status ? status.unseen : undefined) ?? letters.filter((l) => !l.seen).length,
      mark: { uidValidity, next: Math.max(0, ...letters.map((l) => l.uid)) + 1 },
    };
  });
}

interface Parts {
  plain: string | null;
  html: string | null;
  attachments: Attachment[];
  pictures: PicturePart[];
}

const BODY_TYPES = new Set(['text/plain', 'text/html']);
/** The name a part has when its sender gave none. */
const unnamed = (type: string) => (type === 'message/rfc822' ? 'letter.eml' : type === 'text/calendar' ? 'invite.ics' : 'attachment');

/**
 * One reading of a letter's parts, for the body, the list row and the save. Depth first: the picture
 * parts whatever their disposition; the first text/plain and text/html with no file name and no
 * attachment disposition as the body; every other leaf with a name, that disposition or another type
 * as an attachment. An attached letter is one file: its own parts are never read. Inside an
 * alternative, a part with no name is another form of the body and is not listed.
 */
function walk(node: MessageStructureObject, parts: Parts = { plain: null, html: null, attachments: [], pictures: [] }, alternative = false): Parts {
  const part = node.part ?? '1'; // a single-part message has no part number on its root
  const type = (node.type ?? 'application/octet-stream').toLowerCase();
  if (type.startsWith('multipart/')) {
    for (const child of node.childNodes ?? []) walk(child, parts, type === 'multipart/alternative');
    return parts;
  }
  const raw = node.dispositionParameters?.['filename'] ?? node.parameters?.['name'] ?? null;
  // the server gives the encoded size: base64 is 4 characters for every 3 bytes, in lines of 76 and a
  // line break. A sender that does not break lines makes this a little low, never high.
  const bytes = node.encoding?.toLowerCase() === 'base64' ? Math.floor((((node.size ?? 0) * 76) / 78) * 3 / 4) : (node.size ?? 0);
  if (type !== 'message/rfc822' && isPicturePart({ type, name: raw, size: node.size ?? 0, encoding: node.encoding ?? null })) {
    const cid = node.id ? node.id.trim().replace(/^<|>$/g, '') : null;
    parts.pictures.push({ part, name: fileName(raw, 'picture'), bytes, cid: cid || null });
    return parts;
  }
  const named = raw !== null && raw.trim() !== '';
  const body = BODY_TYPES.has(type) && !named && node.disposition !== 'attachment';
  if (body) {
    if (type === 'text/plain' && parts.plain === null) parts.plain = part;
    else if (type === 'text/html' && parts.html === null) parts.html = part;
    return parts;
  }
  if (alternative && !named) return parts;
  parts.attachments.push({ part, name: fileName(raw, unnamed(type)), type, bytes });
  return parts;
}

const REFERENCES_MAX = 30;
const people = (list: { name?: string; address?: string }[] | undefined): Correspondent[] =>
  (list ?? []).filter((p) => p.address).map(correspondent);

/** What a reply or a forward needs. Only ids that pass the strict expression are kept. */
function headingOf(
  envelope: { messageId?: string; replyTo?: { name?: string; address?: string }[]; to?: { name?: string; address?: string }[]; cc?: { name?: string; address?: string }[] } | undefined,
  headers: Buffer | undefined,
): LetterHeading {
  const messageId = envelope?.messageId?.trim() ?? '';
  // the raw References lines, unfolded; each id between angle brackets
  const references = (headers?.toString('latin1').match(/<[^<>\s]+>/g) ?? []).filter((id) => MESSAGE_ID.test(id));
  return {
    messageId: MESSAGE_ID.test(messageId) ? messageId : null,
    references: references.length > REFERENCES_MAX ? [references[0]!, ...references.slice(-(REFERENCES_MAX - 1))] : references,
    replyTo: people(envelope?.replyTo),
    to: people(envelope?.to),
    cc: people(envelope?.cc),
  };
}

/** imapflow has already converted the part to UTF-8. A cut may land inside a character. */
async function downloadText(client: ImapFlow, uid: number, part: string): Promise<{ text: string; truncated: boolean }> {
  const { content } = await client.download(String(uid), part, { uid: true, maxBytes: BODY_MAX });
  if (!content) throw new MailFailure('letter-gone');
  const chunks: Buffer[] = [];
  for await (const chunk of content) chunks.push(chunk as Buffer);
  const bytes = Buffer.concat(chunks);
  const truncated = bytes.length >= BODY_MAX;
  let text = bytes.toString('utf8');
  if (truncated) text = text.replace(/\uFFFD$/, '');
  // mail lines end in CRLF; a stray \r is a visible gap at the end of a right-to-left line
  return { text: text.replace(/\r\n?/g, '\n'), truncated };
}

/**
 * A connection kept open between operations has not yet heard what other clients removed: the server
 * tells it at its next command, and until then a FETCH can still return a removed letter. A NOOP first.
 */
async function settle(client: ImapFlow): Promise<void> {
  await client.noop();
}

/** Makes the folder, or finds it there: safe to repeat. */
export async function makeFolder(client: ImapFlow, path: string): Promise<void> {
  await client.mailboxCreate(path);
}

/**
 * Thirty letters of a folder, newest first: the newest 30, or the 30 before `before`. `older`: the
 * folder holds letters before these.
 */
export async function readPage(client: ImapFlow, path: string, box: Box, before: LetterRef | null): Promise<Page> {
  return withBox(client, path, async () => {
    await settle(client);
    const mailbox = client.mailbox;
    if (!mailbox) throw new MailFailure(path === 'INBOX' ? 'no-inbox' : 'no-folder');
    const total = mailbox.exists;
    const uidValidity = String(mailbox.uidValidity);
    const empty: Page = { box, letters: [], total, older: false };
    if (total === 0) return empty;
    let range: string;
    let byUid = false;
    if (!before) range = `${Math.max(1, total - INBOX_SIZE + 1)}:*`;
    else {
      if (before.uidValidity !== uidValidity) throw new MailFailure('letter-gone');
      const at = await client.fetchOne(String(before.uid), { uid: true }, { uid: true });
      if (at) {
        if (at.seq <= 1) return empty;
        range = `${Math.max(1, at.seq - INBOX_SIZE)}:${at.seq - 1}`;
      } else {
        // the letter went: the 30 UIDs below it that are still there
        if (before.uid <= 1) return empty;
        const below = (await client.search({ uid: `1:${before.uid - 1}` }, { uid: true })) || [];
        if (below.length === 0) return empty;
        range = below.slice(-INBOX_SIZE).join(',');
        byUid = true;
      }
    }
    const found: (LetterSummary & { arrived: number; seq: number })[] = [];
    for await (const m of client.fetch(range, SUMMARY_FIELDS, { uid: byUid })) found.push({ ...summarise(m, box, uidValidity), seq: m.seq });
    found.sort((a, b) => b.arrived - a.arrived || b.uid - a.uid);
    const lowest = Math.min(...found.map((l) => l.seq));
    return { box, letters: found.map(({ arrived: _, seq: __, ...letter }) => letter), total, older: lowest > 1 };
  });
}

/**
 * Moves one letter from the folder `from` to `to`, and returns its reference there when the server
 * told. Never an expunge of its own: on a server without MOVE, imapflow copies and sends `UID EXPUNGE`
 * for this UID alone, which needs UIDPLUS.
 */
export async function moveLetter(client: ImapFlow, from: string, ref: LetterRef, to: string, toBox: Box): Promise<LetterRef | null> {
  if (!canMove(client)) throw new MailFailure('cannot-move');
  return withBox(client, from, async () => {
    if (String(client.mailbox && client.mailbox.uidValidity) !== ref.uidValidity) throw new MailFailure('letter-gone');
    // a move of a missing UID resolves like one that worked: look first
    if (!(await client.fetchOne(String(ref.uid), { uid: true }, { uid: true }))) throw new MailFailure('letter-gone');
    const moved = await client.messageMove(String(ref.uid), to, { uid: true });
    if (!moved) throw new MailFailure('no-folder');
    const uid = moved.uidMap?.get(ref.uid);
    return uid && moved.uidValidity !== undefined ? { box: toBox, uidValidity: String(moved.uidValidity), uid } : null;
  });
}

/** The text of one letter, never the whole message. Plain text wins when it says anything. */
export async function readBody(client: ImapFlow, path: string, ref: LetterRef): Promise<LetterBody> {
  return withBox(client, path, async () => {
    if (String(client.mailbox && client.mailbox.uidValidity) !== ref.uidValidity) throw new MailFailure('letter-gone');
    const message = await client.fetchOne(String(ref.uid), { uid: true, bodyStructure: true, envelope: true, headers: ['references'] }, { uid: true });
    if (!message || !message.bodyStructure) throw new MailFailure('letter-gone');
    const parts = walk(message.bodyStructure);
    const base = { ref, attachments: parts.attachments, pictures: parts.pictures, heading: headingOf(message.envelope, message.headers) };
    if (parts.plain !== null) {
      const plain = await downloadText(client, ref.uid, parts.plain);
      if (/\S/.test(plain.text)) return { ...base, content: { kind: 'text', text: plain.text }, truncated: plain.truncated };
    }
    if (parts.html !== null) {
      const html = await downloadText(client, ref.uid, parts.html);
      return { ...base, content: { kind: 'html', html: html.text }, truncated: html.truncated };
    }
    return { ...base, content: { kind: 'empty' }, truncated: false };
  });
}

/** One picture part's bytes, sniffed. More than 10 MB arriving is too large. */
export async function readPicture(client: ImapFlow, path: string, ref: LetterRef, part: string): Promise<Picture> {
  return withBox(client, path, async () => {
    if (String(client.mailbox && client.mailbox.uidValidity) !== ref.uidValidity) throw new MailFailure('letter-gone');
    const { content } = await client.download(String(ref.uid), part, { uid: true, maxBytes: PART_BYTES_MAX + 1 });
    if (!content) throw new MailFailure('letter-gone');
    const chunks: Buffer[] = [];
    for await (const chunk of content) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    if (bytes.length > PART_BYTES_MAX) throw new PictureFailure('picture-too-large');
    return toPicture(bytes);
  });
}

/** The largest file Scriptorium saves from a letter. */
export const SAVE_BYTES_MAX = 100_000_000;

/** One file of a letter, as the walker read it, and its bytes as a stream. */
export interface PartStream {
  readonly name: string;
  /** What the server's structure says, decoded: 0 for an empty part. */
  readonly expected: number;
  readonly content: Readable;
}

/**
 * Runs `use` on one attachment or picture part of a letter, under the folder's lock. The name is the
 * walker's own. A part the letter does not have is a letter that is gone: the page never names a part
 * main did not list. More than `maxBytes` may arrive: imapflow stops at `maxBytes` and the reader counts.
 */
export async function withPart<T>(client: ImapFlow, path: string, ref: LetterRef, part: string, maxBytes: number, use: (file: PartStream) => Promise<T>): Promise<T> {
  return withBox(client, path, async () => {
    if (String(client.mailbox && client.mailbox.uidValidity) !== ref.uidValidity) throw new MailFailure('letter-gone');
    const message = await client.fetchOne(String(ref.uid), { uid: true, bodyStructure: true }, { uid: true });
    if (!message || !message.bodyStructure) throw new MailFailure('letter-gone');
    const parts = walk(message.bodyStructure);
    const file = [...parts.attachments, ...parts.pictures].find((p) => p.part === part);
    if (!file) throw new MailFailure('letter-gone');
    const { content } = await client.download(String(ref.uid), part, { uid: true, maxBytes });
    if (!content) throw new MailFailure('letter-gone');
    return use({ name: file.name, expected: file.bytes, content });
  });
}

/**
 * The named files of a letter as sources for the enclosure store, for a forward: each with the
 * walker's name, its stream opened only when the store asks for it, with the store's limit. A part
 * the letter does not have makes the whole call `letter-gone`. The streams must be read inside the
 * same session operation.
 */
export async function partSources(client: ImapFlow, path: string, ref: LetterRef, parts: readonly string[]): Promise<Source[]> {
  const files = await withBox(client, path, async () => {
    if (String(client.mailbox && client.mailbox.uidValidity) !== ref.uidValidity) throw new MailFailure('letter-gone');
    const message = await client.fetchOne(String(ref.uid), { uid: true, bodyStructure: true }, { uid: true });
    if (!message || !message.bodyStructure) throw new MailFailure('letter-gone');
    const found = walk(message.bodyStructure);
    return [...found.attachments, ...found.pictures];
  });
  return parts.map((part) => {
    const file = files.find((f) => f.part === part);
    if (!file) throw new MailFailure('letter-gone');
    return {
      kind: 'stream' as const,
      name: file.name,
      bytes: file.bytes,
      // the stream is handed out at once and the lock is held until it has been read to the end
      open: (maxBytes: number) =>
        new Promise<Readable>((resolve, reject) => {
          withPart(client, path, ref, part, maxBytes, async (f) => {
            resolve(f.content);
            await finished(f.content).catch(() => undefined);
          }).catch(reject);
        }),
    };
  });
}

/**
 * Saves one file of a letter into `dir` under the walker's cleaned name. Nothing arriving for a part
 * that is not empty means the server no longer has it: the empty file goes again.
 */
export async function savePart(client: ImapFlow, path: string, ref: LetterRef, part: string, dir: string, signal: AbortSignal, onName?: (name: string) => void) {
  return withPart(client, path, ref, part, SAVE_BYTES_MAX + 1, async (file) => {
    onName?.(file.name);
    const saved = await saveStream(dir, file.name, file.content, SAVE_BYTES_MAX, signal);
    if (saved.bytes === 0 && file.expected > 0) {
      await unlink(saved.path).catch(() => undefined);
      throw new MailFailure('letter-gone');
    }
    return saved;
  });
}

/**
 * The copy of a sent letter in Sent, unless the provider filed it already: the server answers the
 * question each time, so running this twice leaves one copy.
 */
export async function fileSentCopy(client: ImapFlow, sent: string, messageId: string, raw: Buffer, date: Date): Promise<'filed' | 'found'> {
  const lock = await client.getMailboxLock(sent);
  try {
    const found = await client.search({ header: { 'message-id': messageId } }, { uid: true });
    if (found && found.length > 0) return 'found';
    await client.append(sent, raw, ['\\Seen'], date);
    return 'filed';
  } finally {
    lock.release();
  }
}

export async function markSeen(client: ImapFlow, path: string, ref: LetterRef): Promise<void> {
  await withBox(client, path, async () => {
    if (String(client.mailbox && client.mailbox.uidValidity) !== ref.uidValidity) throw new MailFailure('letter-gone');
    await client.messageFlagsAdd(String(ref.uid), ['\\Seen'], { uid: true });
  });
}

/**
 * One connection per account, opened on first use and closed after 30 s without an operation.
 * Operations run one at a time, in the order asked. Aborting an operation closes the connection,
 * which is the only way to stop imapflow mid-command; the next operation connects again.
 */
export interface Session {
  run<T>(op: (client: ImapFlow) => Promise<T>, signal?: AbortSignal): Promise<T>;
  close(): Promise<void>;
}

const refused = (err: unknown) => typeof err === 'object' && err !== null && (err as { authenticationFailed?: unknown }).authenticationFailed === true;

export function createSession(server: ServerSettings, credential: Credential, options: ConnectOptions = {}): Session {
  let client: ImapFlow | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | undefined;

  const drop = (c: ImapFlow) => {
    if (client === c) client = null;
    c.close();
  };

  const open = async (signal?: AbortSignal): Promise<ImapFlow> => {
    const auth: ClientAuth = credential.kind === 'password' ? { pass: credential.password } : { accessToken: await credential.tokens.get(signal) };
    const c = createClient(server, auth, options);
    c.on('error', () => drop(c)); // a dropped socket after connect; the next operation reconnects
    c.on('close', () => {
      if (client === c) client = null;
    });
    client = c;
    try {
      await c.connect();
    } catch (err) {
      drop(c);
      throw err;
    }
    return c;
  };

  const connected = async (signal?: AbortSignal): Promise<ImapFlow> => {
    if (client?.usable) return client;
    if (client) drop(client);
    try {
      return await open(signal);
    } catch (err) {
      // a refused token may have been revoked or rotated early: refresh once and try again
      if (credential.kind !== 'oauth' || !refused(err) || signal?.aborted) throw err;
      credential.tokens.invalidate();
      return open(signal);
    }
  };

  const exec = async <T>(op: (client: ImapFlow) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    clearTimeout(idle);
    if (signal?.aborted) throw new MailFailure('cancelled');
    let c: ImapFlow | null = null;
    const abort = () => {
      if (c) drop(c);
      else if (client) drop(client);
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      c = await connected(signal);
      return await op(c);
    } catch (err) {
      if (signal?.aborted) throw new MailFailure('cancelled');
      throw err;
    } finally {
      signal?.removeEventListener('abort', abort);
      idle = setTimeout(() => {
        const last = client;
        client = null;
        if (last?.usable) last.logout().catch(() => last.close());
        else last?.close();
      }, IDLE_LOGOUT_MS);
      idle.unref?.();
    }
  };

  return {
    run: (op, signal) => {
      const result = queue.then(() => exec(op, signal));
      queue = result.catch(() => undefined);
      return result;
    },
    close: async () => {
      clearTimeout(idle);
      await queue;
      const last = client;
      client = null;
      if (last?.usable) await last.logout().catch(() => last.close());
      else last?.close();
    },
  };
}
