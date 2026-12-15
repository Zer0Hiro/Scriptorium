// The papers file: { version: 2, papers: [...], toFile: [...] } in userData, mode 0600. A paper is a
// letter the user wrote that has not left. The text is stored as it is, readable by the user's own
// account like the mail store of any desktop client: a keyring that is reset must not take the
// user's unsent letters with it. A file that does not parse is set aside, never overwritten.
//
// A built message is not in the file: its bytes are outbox/<paper id>.eml beside it, mode 0600, kept
// while the paper holds it or a copy to file names it. A version 1 file had the bytes inline as
// `raw`: reading one writes each to its file and the store to version 2.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AccountId, Paper, PaperId } from '../shared/ipc.ts';

/** What main keeps beside a paper once it has been sent once: the same bytes go on every retry. */
export interface Built {
  messageId: string;
  /** ISO time of the first send: the letter's Date. */
  date: string;
  envelope: { from: string; to: string[] };
}

export interface StoredPaper extends Paper {
  /** When it was sealed, for the 72 hour limit on waiting. */
  sealedAt: string | null;
  built: Built | null;
}

/** A sent letter whose copy is not yet in Sent. Its bytes are the message file named `file`. */
export interface FileJob {
  account: AccountId;
  /** The message file's id: outbox/<file>.eml. Not the paper's: a refused copy can come back under that one. */
  file: string;
  messageId: string;
  date: string;
  since: string;
  tries: number;
}

export interface PaperStore {
  list(): StoredPaper[];
  get(id: PaperId): StoredPaper | undefined;
  put(paper: StoredPaper): void;
  remove(id: PaperId): void;
  /** Discards an account's papers and copies to file; returns how many papers went. */
  removeAccount(account: AccountId): number;
  jobs(): FileJob[];
  putJob(job: FileJob): void;
  removeJob(messageId: string): void;
  /** Keeps a message under a paper's id, or a copy's file id. Call before the `put` or `putJob` that names it. */
  keepMessage(id: string, raw: Buffer): void;
  /** The message kept under this id; null when there is none. */
  message(id: string): Buffer | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const STATUS = new Set(['draft', 'sealed', 'waiting', 'sending', 'returned']);

const isPaper = (p: unknown): p is Record<string, unknown> & StoredPaper =>
  isObject(p) &&
  typeof p['id'] === 'string' &&
  /^[\w-]{1,64}$/.test(p['id']) &&
  typeof p['account'] === 'string' &&
  isObject(p['content']) &&
  typeof p['content']['to'] === 'string' &&
  typeof p['content']['cc'] === 'string' &&
  typeof p['content']['subject'] === 'string' &&
  typeof p['content']['text'] === 'string' &&
  isObject(p['status']) &&
  STATUS.has(p['status']['kind'] as string) &&
  typeof p['changed'] === 'string';

const isEnclosure = (e: unknown) => isObject(e) && typeof e['id'] === 'string' && typeof e['name'] === 'string' && typeof e['bytes'] === 'number';

const isJob = (j: unknown, version: 1 | 2): j is Record<string, unknown> =>
  isObject(j) &&
  typeof j['account'] === 'string' &&
  typeof j['messageId'] === 'string' &&
  typeof j['tries'] === 'number' &&
  (version === 1 ? typeof j['raw'] === 'string' : typeof j['file'] === 'string' && /^[\w-]{1,64}$/.test(j['file']));

interface Contents {
  papers: StoredPaper[];
  toFile: FileJob[];
  /** Version 1 bytes still to write to the outbox folder, by file id. */
  carried: Map<string, Buffer>;
  /** Read from version 1: write version 2 now. */
  upgraded: boolean;
}

/** Parse at the boundary. */
function read(file: string, uuid: () => string): Contents {
  const carried = new Map<string, Buffer>();
  if (!existsSync(file)) return { papers: [], toFile: [], carried, upgraded: false };
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const version = data['version'];
    const papers = data['papers'];
    const toFile = data['toFile'] ?? [];
    if (
      (version === 1 || version === 2) &&
      Array.isArray(papers) &&
      papers.every(isPaper) &&
      (version === 1 || papers.every((p) => Array.isArray(p['enclosures']) && (p['enclosures'] as unknown[]).every(isEnclosure))) &&
      Array.isArray(toFile) &&
      toFile.every((j) => isJob(j, version))
    ) {
      if (version === 2) return { papers: papers.map((p) => ({ ...p, sealedAt: p.sealedAt ?? null, built: p.built ?? null })), toFile: toFile as unknown as FileJob[], carried, upgraded: false };
      return fromVersion1(papers, toFile, carried, uuid);
    }
  } catch {
    // falls through to setting it aside
  }
  const aside = `${file}.unreadable-${Date.now()}`;
  renameSync(file, aside);
  console.warn(`The papers file could not be read. It was kept as ${aside}.`);
  return { papers: [], toFile: [], carried, upgraded: false };
}

/** A version 1 paper kept its message as `raw`, and so did a copy to file: both move to the outbox folder. */
function fromVersion1(papers: Record<string, unknown>[], toFile: Record<string, unknown>[], carried: Map<string, Buffer>, uuid: () => string): Contents {
  const next: StoredPaper[] = papers.map((p) => {
    const old = isObject(p['built']) ? p['built'] : null;
    const { raw, ...built } = (old ?? {}) as Record<string, unknown>;
    const id = p['id'] as PaperId;
    if (old && typeof raw === 'string') carried.set(id, Buffer.from(raw, 'base64'));
    return { ...(p as unknown as StoredPaper), enclosures: [], sealedAt: (p['sealedAt'] as string | null) ?? null, built: old && typeof raw === 'string' ? (built as unknown as Built) : null };
  });
  const jobs: FileJob[] = toFile.map(({ raw, ...job }) => {
    const id = uuid();
    carried.set(id, Buffer.from(raw as string, 'base64'));
    return { ...(job as unknown as Omit<FileJob, 'file'>), file: id };
  });
  return { papers: next, toFile: jobs, carried, upgraded: true };
}

export function createPaperStore(file: string, uuid: () => string = () => crypto.randomUUID()): PaperStore {
  const contents = read(file, uuid);
  let { papers, toFile } = contents;
  const folder = path.join(path.dirname(file), 'outbox');
  const messageFile = (id: string) => path.join(folder, `${id}.eml`);

  const write = () => {
    const temp = `${file}.tmp`;
    writeFileSync(temp, JSON.stringify({ version: 2, papers, toFile }, null, 2), { mode: 0o600 });
    renameSync(temp, file);
  };

  const needed = () => new Set<string>([...papers.filter((p) => p.built).map((p) => p.id), ...toFile.map((j) => j.file)]);
  /** A message file no paper and no copy to file names goes. */
  const sweep = () => {
    if (!existsSync(folder)) return;
    const keep = needed();
    for (const name of readdirSync(folder)) {
      if (!name.endsWith('.eml') || !keep.has(name.slice(0, -4))) unlinkSync(path.join(folder, name));
    }
  };
  const drop = (id: string) => {
    if (!needed().has(id)) rmQuiet(messageFile(id));
  };
  const keepMessage = (id: string, raw: Buffer) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const temp = `${messageFile(id)}.tmp`;
    writeFileSync(temp, raw, { mode: 0o600 });
    renameSync(temp, messageFile(id));
  };

  // the bytes are on disk before the file that no longer holds them
  for (const [id, raw] of contents.carried) keepMessage(id, raw);
  if (contents.upgraded) write();
  sweep();

  return {
    list: () => papers.map((p) => structuredClone(p)),
    get: (id) => {
      const p = papers.find((x) => x.id === id);
      return p && structuredClone(p);
    },
    put: (paper) => {
      papers = papers.some((p) => p.id === paper.id) ? papers.map((p) => (p.id === paper.id ? paper : p)) : [...papers, paper];
      write();
      if (!paper.built) drop(paper.id);
    },
    remove: (id) => {
      if (!papers.some((p) => p.id === id)) return;
      papers = papers.filter((p) => p.id !== id);
      write();
      drop(id);
    },
    removeAccount: (account) => {
      const gone = papers.filter((p) => p.account === account).length;
      const jobs = toFile.length;
      papers = papers.filter((p) => p.account !== account);
      toFile = toFile.filter((j) => j.account !== account);
      if (gone > 0 || jobs !== toFile.length) write();
      sweep();
      return gone;
    },
    jobs: () => toFile.map((j) => ({ ...j })),
    putJob: (job) => {
      toFile = [...toFile.filter((j) => j.messageId !== job.messageId), job];
      write();
    },
    removeJob: (messageId) => {
      const job = toFile.find((j) => j.messageId === messageId);
      if (!job) return;
      toFile = toFile.filter((j) => j.messageId !== messageId);
      write();
      drop(job.file);
    },
    keepMessage,
    message: (id) => {
      try {
        return readFileSync(messageFile(id));
      } catch {
        return null;
      }
    },
  };
}

function rmQuiet(file: string) {
  try {
    unlinkSync(file);
  } catch {
    // already gone
  }
}
