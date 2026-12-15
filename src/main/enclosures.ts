// The files the user put with a letter, until it leaves: userData/enclosures/<paper id>/<enclosure id>,
// folders 0700 and files 0600. A file's name on disk is its id; its real name is in the paper and
// nowhere else. No electron imports: the outbox and the handlers pass the sources in.
import { randomUUID } from 'node:crypto';
import { createReadStream, lstatSync, statSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ENCLOSURES_MAX } from '../shared/address.ts';
import type { Enclosure, EnclosureId, LeftOut, PaperId } from '../shared/ipc.ts';
import { FileFailure, fileName, folderFor, saveStream } from './files.ts';

/** One way in: bytes the page gave, a file the chooser picked, or a part fetched from the server. */
export type Source =
  | { kind: 'bytes'; name: string; data: Uint8Array }
  | { kind: 'path'; path: string }
  /**
   * `open` gets the most it may read and returns the stream. `name` is the walker's, already clean.
   * `bytes` is what the server's structure says: one over the room is left out without a download.
   */
  | { kind: 'stream'; name: string; bytes: number; open: (maxBytes: number) => Promise<Readable> };

export interface EnclosureStore {
  /**
   * Writes each source that fits beside what the paper carries. One that does not fit goes into `left`
   * and the next is tried. On abort, what this call wrote is removed and the call throws `cancelled`.
   */
  add(paper: PaperId, carried: readonly Enclosure[], sources: readonly Source[], signal?: AbortSignal): Promise<{ added: Enclosure[]; left: LeftOut[] }>;
  read(paper: PaperId, enclosure: EnclosureId): Promise<Buffer>;
  /** Whether every file is there with its size, within the limit. A few stats: the seal asks it at once. */
  present(paper: PaperId, enclosures: readonly Enclosure[]): boolean;
  remove(paper: PaperId, enclosure: EnclosureId): Promise<void>;
  removePaper(paper: PaperId): Promise<void>;
  /** At launch: every folder no paper in `keep` names goes. */
  sweep(keep: ReadonlySet<string>): Promise<void>;
}

const NEVER = new AbortController().signal;

/** What a file that did not fit would have weighed, for the sentence: known for bytes and for a file on disk. */
const sizeOf = (source: Source): { bytes?: number } => {
  if (source.kind === 'bytes') return { bytes: source.data.byteLength };
  if (source.kind === 'stream') return source.bytes > 0 ? { bytes: source.bytes } : {};
  if (source.kind === 'path') {
    const stat = statSync(source.path, { throwIfNoEntry: false });
    if (stat?.isFile() && stat.size > 0) return { bytes: stat.size };
  }
  return {};
};

/** The name the paper will show: cleaned, from the page's word or the file's own. */
const nameOf = (source: Source) => (source.kind === 'path' ? fileName(path.basename(source.path)) : source.kind === 'bytes' ? fileName(source.name) : source.name);

export function createEnclosureStore(root: string): EnclosureStore {
  const folder = (paper: PaperId) => path.join(root, paper);
  const file = (paper: PaperId, id: EnclosureId) => path.join(folder(paper), id);

  /** The stream of one source, its name, and the bytes it may carry before it is too large. */
  const open = async (source: Source, room: number): Promise<Readable | LeftOut['why']> => {
    if (source.kind === 'bytes') {
      if (source.data.byteLength > room) return 'too-large';
      return Readable.from([Buffer.from(source.data.buffer, source.data.byteOffset, source.data.byteLength)]);
    }
    if (source.kind === 'stream') return source.bytes > room ? 'too-large' : source.open(room + 1);
    try {
      const real = await fs.realpath(source.path);
      if (!(await fs.stat(real)).isFile()) return 'not-a-file';
      // whatever stat said: a file under /proc says 0 and never ends
      return createReadStream(real, { end: room });
    } catch {
      return 'unreadable';
    }
  };

  return {
    async add(paper, carried, sources, signal = NEVER) {
      const added: Enclosure[] = [];
      const left: LeftOut[] = [];
      const used = () => [...carried, ...added].reduce((n, e) => n + e.bytes, 0);
      try {
        for (const source of sources) {
          if (signal.aborted) throw new FileFailure('cancelled');
          const name = nameOf(source);
          if (carried.length + added.length >= ENCLOSURES_MAX.files) {
            left.push({ name, why: 'too-many' });
            continue;
          }
          const room = ENCLOSURES_MAX.bytes - used();
          const stream = await open(source, room).catch(() => 'unreadable' as const);
          if (typeof stream === 'string') {
            left.push(stream === 'too-large' ? { name, why: stream, ...sizeOf(source) } : { name, why: stream });
            continue;
          }
          const id = randomUUID() as EnclosureId;
          try {
            await folderFor(root);
            const written = await saveStream(folder(paper), id, stream, room, signal);
            added.push({ id, name, bytes: written.bytes });
          } catch (err) {
            if (signal.aborted || (err instanceof FileFailure && err.kind === 'cancelled')) throw new FileFailure('cancelled');
            if (err instanceof FileFailure && err.kind === 'file-too-large') left.push({ name, why: 'too-large', ...sizeOf(source) });
            else left.push({ name, why: 'unreadable' });
          }
        }
      } catch (err) {
        await Promise.all(added.map((e) => fs.unlink(file(paper, e.id)).catch(() => undefined)));
        throw err;
      }
      return { added, left };
    },

    read: (paper, id) => fs.readFile(file(paper, id)),

    present(paper, enclosures) {
      for (const e of enclosures) {
        const stat = lstatSync(file(paper, e.id), { throwIfNoEntry: false });
        if (!stat?.isFile() || stat.size !== e.bytes) return false;
      }
      return [...enclosures].reduce((n, e) => n + e.bytes, 0) <= ENCLOSURES_MAX.bytes && enclosures.length <= ENCLOSURES_MAX.files;
    },

    remove: (paper, id) => fs.unlink(file(paper, id)).catch(() => undefined),

    removePaper: (paper) => fs.rm(folder(paper), { recursive: true, force: true }),

    async sweep(keep) {
      const names = await fs.readdir(root).catch(() => [] as string[]);
      await Promise.all(names.filter((n) => !keep.has(n)).map((n) => fs.rm(path.join(root, n), { recursive: true, force: true })));
    },
  };
}
