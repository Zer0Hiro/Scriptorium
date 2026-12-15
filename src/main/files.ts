// Files that came with a letter, on their way to the disk. No electron import, so node --test runs it.
// A stranger chose the name and the bytes. The name is cleaned by one function, which a file the user
// encloses also passes. A file is written with no exec bit, under a name that was free, and is never
// opened unless its name and its first bytes both say a kind of document.
import { randomBytes } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { PictureType } from '../shared/ipc.ts';
import { sniff, withinLimits } from './pictures.ts';

const NAME_MAX = 120;
const ENDING_MAX = 16;
const COPIES_MAX = 99;
/** What `judge` reads: every magic number in its tables, and a JPEG's segments up to its frame header. */
export const HEAD_BYTES = 64 * 1024;
const PART_PREFIX = '.scriptorium-';
const PART_SUFFIX = '.part';

export type FileFailureKind = 'cannot-save' | 'file-too-large' | 'cannot-open' | 'too-many-saves' | 'cancelled';
/** `reason` says which sentence: the error's `code` (`ENOSPC`, `EACCES`), `copies` for 99 taken names, `gone` for a file that went. */
export class FileFailure extends Error {
  readonly kind: FileFailureKind;
  readonly reason: string | undefined;
  constructor(kind: FileFailureKind, reason?: string) {
    super(kind);
    this.kind = kind;
    this.reason = reason;
  }
}

// U+061C, U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069, U+FEFF
const INVISIBLE = /[؜​-‏‪-‮⁦-⁩﻿]/g;
const DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** The one cleaning a file's name gets, whether a stranger or the user wrote it. Never empty, never a path. */
export function fileName(raw: string | null | undefined, fallback = 'attachment'): string {
  let name = (raw ?? '').normalize('NFC');
  name = name.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  name = name.replace(INVISIBLE, '');
  name = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  name = name.replace(/[<>:"|?*]/g, '_');
  name = name.replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  if (DEVICE.test(name.split('.')[0] ?? '')) name = `_${name}`;
  name = shorten(name);
  return name || fallback;
}

/** At most 120 characters, taken from the middle: an ending of up to 16 characters is kept in view. */
function shorten(name: string): string {
  const chars = Array.from(name);
  if (chars.length <= NAME_MAX) return name;
  const dot = name.lastIndexOf('.');
  const ending = dot > 0 ? Array.from(name.slice(dot)) : [];
  const keep = ending.length > 0 && ending.length <= ENDING_MAX + 1 ? ending : [];
  const stem = chars.slice(0, NAME_MAX - keep.length).join('').replace(/[\s.]+$/, '');
  return stem + keep.join('');
}

/** What follows the last dot, in lower case, or '' with none. */
const endingOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

const starts = (b: Uint8Array, text: string, at = 0) => {
  if (b.length < at + text.length) return false;
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};

const PROGRAM_ENDINGS = new Set(
  (
    'exe msi bat cmd com scr pif cpl dll ps1 vbs vbe js jse wsf wsh hta lnk reg jar sh bash zsh fish py pl rb php ' +
    'desktop appimage run bin elf so deb rpm pkg dmg app apk html htm xhtml svg docm xlsm pptm'
  ).split(' '),
);

const zip = (b: Uint8Array) => starts(b, 'PK\x03\x04');
/** A picture that step 3c would show: its header is read, its type is the ending's, and its size is within the limits. */
const picture = (type: PictureType) => (b: Uint8Array) => {
  const header = sniff(b);
  return header?.type === type && withinLimits(header);
};
const jpeg = picture('image/jpeg');
const text = (b: Uint8Array) => b.every((byte) => byte >= 0x09) && !starts(b, '#!');

/** The endings Scriptorium opens, each with the first bytes it must have. An allow-list: a type nobody thought of is not opened. */
const OPENS: Record<string, (head: Uint8Array) => boolean> = {
  pdf: (b) => starts(b, '%PDF-'),
  png: picture('image/png'),
  jpg: jpeg,
  jpeg,
  gif: picture('image/gif'),
  webp: picture('image/webp'),
  txt: text,
  csv: text,
  docx: zip,
  xlsx: zip,
  pptx: zip,
  odt: zip,
  ods: zip,
  odp: zip,
  epub: zip,
  mp3: (b) => starts(b, 'ID3') || (b[0] === 0xff && b.length > 1 && (b[1]! & 0xe0) === 0xe0),
  ogg: (b) => starts(b, 'OggS'),
  opus: (b) => starts(b, 'OggS'),
  flac: (b) => starts(b, 'fLaC'),
  wav: (b) => starts(b, 'RIFF') && starts(b, 'WAVE', 8),
  m4a: (b) => starts(b, 'ftyp', 4),
  mp4: (b) => starts(b, 'ftyp', 4),
  mov: (b) => starts(b, 'ftyp', 4),
  webm: (b) => starts(b, '\x1a\x45\xdf\xa3'),
  mkv: (b) => starts(b, '\x1a\x45\xdf\xa3'),
};

/** What Scriptorium does with a saved file, from its cleaned name and its first bytes. A program is never also a document. */
export function judge(name: string, head: Uint8Array): { opens: boolean; program: boolean } {
  const ending = endingOf(name);
  const program =
    PROGRAM_ENDINGS.has(ending) || starts(head, '\x7fELF') || starts(head, 'MZ') || starts(head, '#!') || starts(head, '[Desktop Entry]');
  if (program) return { opens: false, program: true };
  const check = Object.hasOwn(OPENS, ending) ? OPENS[ending] : undefined;
  return { opens: check ? check(head) : false, program: false };
}

/** `report (2).pdf`: the number before the ending. */
function numbered(name: string, n: number): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

const codeOf = (err: unknown) => (typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined);

/** Gives the part file a name that was free. A link fails on a name that is there, a dangling link included. */
async function settle(dir: string, part: string, name: string): Promise<string> {
  for (let n = 1; n <= COPIES_MAX; n++) {
    const candidate = n === 1 ? name : numbered(name, n);
    const target = path.join(dir, candidate);
    try {
      await fs.link(part, target);
      return candidate;
    } catch (err) {
      const code = codeOf(err);
      if (code === 'EEXIST') continue;
      if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'EOPNOTSUPP') throw err;
    }
    // a file system with no links: a copy that refuses a name that is there
    try {
      await fs.copyFile(part, target, constants.COPYFILE_EXCL);
      return candidate;
    } catch (err) {
      if (codeOf(err) !== 'EEXIST') throw err;
    }
  }
  throw new FileFailure('cannot-save', 'copies');
}

/** The folder, resolved, and made with mode 0700 when it is not there. */
export async function folderFor(dir: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  return fs.realpath(dir);
}

/**
 * Writes the stream into `dir` under the first free name of `name`, `name (2)` and on. The bytes go to
 * a part file first, made with `wx` and mode 0600, and the part file is linked to the name: no
 * overwrite, no link followed, no exec bit, no half-written file under a real name. Whatever fails or
 * is stopped leaves nothing behind.
 */
export async function saveStream(
  dir: string,
  name: string,
  content: Readable,
  limit: number,
  signal: AbortSignal,
): Promise<{ path: string; name: string; bytes: number; head: Uint8Array }> {
  const folder = await folderFor(dir);
  const part = path.join(folder, `${PART_PREFIX}${randomBytes(8).toString('hex')}${PART_SUFFIX}`);
  const file = await fs.open(part, 'wx', 0o600);
  let bytes = 0;
  const head: Buffer[] = [];
  let headBytes = 0;
  const stop = () => content.destroy(new FileFailure('cancelled'));
  signal.addEventListener('abort', stop, { once: true });
  try {
    if (signal.aborted) throw new FileFailure('cancelled');
    for await (const chunk of content) {
      const buffer = chunk as Buffer;
      bytes += buffer.length;
      if (bytes > limit) throw new FileFailure('file-too-large');
      if (headBytes < HEAD_BYTES) {
        const piece = buffer.subarray(0, HEAD_BYTES - headBytes);
        head.push(piece);
        headBytes += piece.length;
      }
      await file.write(buffer);
    }
    if (signal.aborted) throw new FileFailure('cancelled');
    await file.close();
    const saved = await settle(folder, part, name);
    return { path: path.join(folder, saved), name: saved, bytes, head: new Uint8Array(Buffer.concat(head)) };
  } catch (err) {
    if (signal.aborted) throw new FileFailure('cancelled');
    throw err;
  } finally {
    signal.removeEventListener('abort', stop);
    await file.close().catch(() => undefined);
    await fs.unlink(part).catch(() => undefined);
  }
}

/** Part files a crash left in the folder. They are Scriptorium's own, by their name. */
export async function sweepParts(dir: string): Promise<void> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  await Promise.all(
    names.filter((n) => n.startsWith(PART_PREFIX) && n.endsWith(PART_SUFFIX)).map((n) => fs.unlink(path.join(dir, n)).catch(() => undefined)),
  );
}
