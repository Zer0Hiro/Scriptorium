// The papers file: { version: 1, papers: [...], toFile: [...] } in userData, mode 0600. A paper is a
// letter the user wrote that has not left. The text is stored as it is, readable by the user's own
// account like the mail store of any desktop client: a keyring that is reset must not take the
// user's unsent letters with it. A file that does not parse is set aside, never overwritten.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { AccountId, Paper, PaperId } from '../shared/ipc.ts';

/** What main keeps beside a paper once it has been sent once: the same bytes go on every retry. */
export interface Built {
  messageId: string;
  /** ISO time of the first send: the letter's Date. */
  date: string;
  /** The message, base64. */
  raw: string;
  envelope: { from: string; to: string[] };
}

export interface StoredPaper extends Paper {
  /** When it was sealed, for the 72 hour limit on waiting. */
  sealedAt: string | null;
  built: Built | null;
}

/** A sent letter whose copy is not yet in Sent. */
export interface FileJob {
  account: AccountId;
  messageId: string;
  raw: string;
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
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const STATUS = new Set(['draft', 'sealed', 'waiting', 'sending', 'returned']);

const isPaper = (p: unknown): p is StoredPaper =>
  isObject(p) &&
  typeof p['id'] === 'string' &&
  typeof p['account'] === 'string' &&
  isObject(p['content']) &&
  typeof p['content']['to'] === 'string' &&
  typeof p['content']['cc'] === 'string' &&
  typeof p['content']['subject'] === 'string' &&
  typeof p['content']['text'] === 'string' &&
  isObject(p['status']) &&
  STATUS.has(p['status']['kind'] as string) &&
  typeof p['changed'] === 'string';

const isJob = (j: unknown): j is FileJob =>
  isObject(j) && typeof j['account'] === 'string' && typeof j['messageId'] === 'string' && typeof j['raw'] === 'string' && typeof j['tries'] === 'number';

/** Parse at the boundary. */
function read(file: string): { papers: StoredPaper[]; toFile: FileJob[] } {
  if (!existsSync(file)) return { papers: [], toFile: [] };
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const papers = data['papers'];
    const toFile = data['toFile'] ?? [];
    if (data['version'] === 1 && Array.isArray(papers) && papers.every(isPaper) && Array.isArray(toFile) && toFile.every(isJob)) {
      return { papers: papers.map((p) => ({ ...p, sealedAt: p.sealedAt ?? null, built: p.built ?? null })), toFile };
    }
  } catch {
    // falls through to setting it aside
  }
  const aside = `${file}.unreadable-${Date.now()}`;
  renameSync(file, aside);
  console.warn(`The papers file could not be read. It was kept as ${aside}.`);
  return { papers: [], toFile: [] };
}

export function createPaperStore(file: string): PaperStore {
  let { papers, toFile } = read(file);

  const write = () => {
    const temp = `${file}.tmp`;
    writeFileSync(temp, JSON.stringify({ version: 1, papers, toFile }, null, 2), { mode: 0o600 });
    renameSync(temp, file);
  };

  return {
    list: () => papers.map((p) => structuredClone(p)),
    get: (id) => {
      const p = papers.find((x) => x.id === id);
      return p && structuredClone(p);
    },
    put: (paper) => {
      papers = papers.some((p) => p.id === paper.id) ? papers.map((p) => (p.id === paper.id ? paper : p)) : [...papers, paper];
      write();
    },
    remove: (id) => {
      if (!papers.some((p) => p.id === id)) return;
      papers = papers.filter((p) => p.id !== id);
      write();
    },
    removeAccount: (account) => {
      const gone = papers.filter((p) => p.account === account).length;
      const jobs = toFile.length;
      papers = papers.filter((p) => p.account !== account);
      toFile = toFile.filter((j) => j.account !== account);
      if (gone > 0 || jobs !== toFile.length) write();
      return gone;
    },
    jobs: () => toFile.map((j) => ({ ...j })),
    putJob: (job) => {
      toFile = [...toFile.filter((j) => j.messageId !== job.messageId), job];
      write();
    },
    removeJob: (messageId) => {
      if (!toFile.some((j) => j.messageId === messageId)) return;
      toFile = toFile.filter((j) => j.messageId !== messageId);
      write();
    },
  };
}
