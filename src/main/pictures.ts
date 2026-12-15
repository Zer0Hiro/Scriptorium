// Pictures in letters, in the main process. No electron import, so node --test runs it.
// Every byte stream is sniffed here before any of it reaches the renderer: the renderer is told the
// type the bytes have, never the one a sender declared. A remote picture is fetched only from a
// public HTTPS server, with a request that carries nothing about the letter or the user.
import { promises as dns } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Picture, PictureType } from '../shared/ipc.ts';

export const PART_BYTES_MAX = 10 * 1024 * 1024;
/** The bodyStructure size of a base64 part whose decoded bytes are within the limit. */
const PART_ENCODED_MAX = 14_000_000;
const REMOTE_BYTES_MAX = 5 * 1024 * 1024;
const REMOTE_MS = 15_000;
const REDIRECTS_MAX = 3;
const PIXELS_MAX = 40_000_000;
const SIDE_MAX = 16_384;

export class PictureFailure extends Error {
  readonly kind: 'not-a-picture' | 'picture-too-large' | 'picture-unreachable';
  constructor(kind: PictureFailure['kind']) {
    super(kind);
    this.kind = kind;
  }
}

export interface PictureHeader {
  type: PictureType;
  width: number;
  height: number;
}

const ascii = (b: Uint8Array, at: number, text: string) => {
  if (at + text.length > b.length) return false;
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};
const u16be = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const u16le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u24le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const u32be = (b: Uint8Array, at: number) => ((b[at]! << 24) >>> 0) + ((b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!);
const u32le = (b: Uint8Array, at: number) => ((b[at + 3]! << 24) >>> 0) + ((b[at + 2]! << 16) | (b[at + 1]! << 8) | b[at]!);

/**
 * The Exif orientation (1 to 8) in an APP1 segment that starts at `at`, or null. Only IFD0 is read,
 * and nothing outside the segment. Chromium turns the picture by it when it decodes.
 */
function exifOrientation(b: Uint8Array, at: number, length: number): number | null {
  const end = Math.min(b.length, at + 2 + length);
  const tiff = at + 4 + 6; // marker, length, "Exif\0\0"
  if (!ascii(b, at + 4, 'Exif\0\0') || tiff + 8 > end) return null;
  const le = ascii(b, tiff, 'II');
  if (!le && !ascii(b, tiff, 'MM')) return null;
  const u16 = (i: number) => (le ? u16le(b, i) : u16be(b, i));
  const ifd = tiff + (le ? u32le(b, tiff + 4) : u32be(b, tiff + 4));
  if (ifd + 2 > end) return null;
  for (let i = 0, entry = ifd + 2; i < u16(ifd) && entry + 12 <= end; i++, entry += 12) {
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

/**
 * The first SOFn segment's size, as the picture is shown: an Exif orientation of 5 to 8 turns it a
 * quarter, so its sides swap. Walks the segments and stops at the end of the bytes.
 */
function jpeg(b: Uint8Array): PictureHeader | null {
  let at = 2;
  let turned = false;
  while (at + 3 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // no length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // the image data began with no frame header
    const length = u16be(b, at + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (at + 9 > b.length) return null;
      const height = u16be(b, at + 5);
      const width = u16be(b, at + 7);
      return turned ? { type: 'image/jpeg', width: height, height: width } : { type: 'image/jpeg', width, height };
    }
    if (marker === 0xe1) {
      // an XMP segment is APP1 too, and says nothing about the turn
      const orientation = exifOrientation(b, at, length);
      if (orientation !== null) turned = orientation >= 5;
    }
    at += 2 + length;
  }
  return null;
}

function webp(b: Uint8Array): PictureHeader | null {
  if (ascii(b, 12, 'VP8 ') && b.length >= 30) return { type: 'image/webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  if (ascii(b, 12, 'VP8L') && b.length >= 25 && b[20] === 0x2f) {
    const width = 1 + (((b[22]! & 0x3f) << 8) | b[21]!);
    const height = 1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6));
    return { type: 'image/webp', width, height };
  }
  if (ascii(b, 12, 'VP8X') && b.length >= 30) return { type: 'image/webp', width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  return null;
}

/** The type and size a picture's own header gives, read from fixed places. Never decodes a pixel. */
export function sniff(bytes: Uint8Array): PictureHeader | null {
  const b = bytes;
  let header: PictureHeader | null = null;
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) header = jpeg(b);
  else if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 'PNG\r\n\x1a\n') && ascii(b, 12, 'IHDR')) {
    header = { type: 'image/png', width: u32be(b, 16), height: u32be(b, 20) };
  } else if (b.length >= 10 && (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a'))) {
    header = { type: 'image/gif', width: u16le(b, 6), height: u16le(b, 8) };
  } else if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) header = webp(b);
  return header && header.width > 0 && header.height > 0 ? header : null;
}

/** Whether a picture of this size may be decoded: 40 million pixels, 16,384 on a side. */
export const withinLimits = (header: PictureHeader) =>
  header.width <= SIDE_MAX && header.height <= SIDE_MAX && header.width * header.height <= PIXELS_MAX;

/** Sniffs the bytes and holds them to the limits; what passes may go to the renderer. */
export function toPicture(bytes: Uint8Array): Picture {
  const header = sniff(bytes);
  if (!header) throw new PictureFailure('not-a-picture');
  if (!withinLimits(header)) throw new PictureFailure('picture-too-large');
  // a copy with a buffer of its own: a view would carry its whole backing buffer across IPC
  return { ...header, data: new Uint8Array(bytes) };
}

const PICTURE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/gif', 'image/webp']);
const PICTURE_NAME = /\.(?:jpe?g|png|gif|webp)$/i;

/** A part shown as a picture: a picture type, or a generic one named like a picture, within the limit. */
export function isPicturePart(part: { type: string; name: string | null; size: number; encoding: string | null }): boolean {
  const type = part.type.toLowerCase();
  const looks = PICTURE_TYPES.has(type) || (type === 'application/octet-stream' && PICTURE_NAME.test(part.name ?? ''));
  const within = part.encoding?.toLowerCase() === 'base64' ? part.size <= PART_ENCODED_MAX : part.size <= PART_BYTES_MAX;
  return looks && within;
}

// ---- remote pictures

const BLOCKED = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  BLOCKED.addSubnet(address, prefix, 'ipv4');
  BLOCKED.addSubnet(`::ffff:${address}`, 96 + prefix, 'ipv6');
}
for (const [address, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED.addSubnet(address, prefix, 'ipv6');
}

/** An address on the public internet: not the user's machine, network, or any reserved range. */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 0) return false;
  return !BLOCKED.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export type Resolve = (host: string) => Promise<{ address: string; family: number }[]>;

export interface RemoteOptions {
  /** Name resolution; the tests inject one. */
  readonly resolve?: Resolve;
  /** For the checks only: an origin (`http://127.0.0.1:1981`) that skips the address rules. */
  readonly testOrigin?: string;
  /** Called for every connection made to send a request, redirects included. */
  readonly onRequest?: () => void;
  readonly signal?: AbortSignal;
}

const HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'image/webp,image/png,image/jpeg,image/gif' };
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const unreachable = () => new PictureFailure('picture-unreachable');

/** Steps 1 and 2: https on its default port, no credentials, a name and not a literal address. */
function allowed(url: URL, testOrigin: string | undefined): 'test' | 'public' | null {
  if (testOrigin && url.origin === testOrigin) return 'test';
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return null;
  // Node does not call `lookup` for a literal address, so the address check would never run
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, ''))) return null;
  return 'public';
}

/** Step 3: a lookup for `https.get` that refuses a name with any address that is not public. */
function guardedLookup(resolve: Resolve): net.LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (found) => {
        if (found.length === 0 || !found.every((a) => isPublicAddress(a.address))) {
          callback(Object.assign(new Error('not a public address'), { code: 'EREFUSED' }), '', 4);
        } else if ((options as { all?: boolean }).all) {
          (callback as unknown as (err: null, all: { address: string; family: number }[]) => void)(null, found);
        } else callback(null, found[0]!.address, found[0]!.family);
      },
      (err: NodeJS.ErrnoException) => callback(err, '', 4),
    );
  };
}

const systemResolve: Resolve = (host) => dns.lookup(host, { all: true });

/** One GET, bound to the checked address, carrying the two headers and nothing else. */
function get(url: URL, kind: 'test' | 'public', options: RemoteOptions, signal: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const agent = new client.Agent({ keepAlive: false }); // one server cannot tie two letters together by the connection
    const request = client.get(url, {
      headers: HEADERS,
      agent,
      signal,
      ...(kind === 'public' ? { lookup: guardedLookup(options.resolve ?? systemResolve) } : {}),
    });
    // a request is made when a connection opens: a refused lookup never gets that far
    request.once('socket', (socket) => socket.once('connect', () => options.onRequest?.()));
    request.once('response', resolve);
    request.once('error', reject);
  });
}

async function readAll(response: http.IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += (chunk as Buffer).length;
    if (size > REMOTE_BYTES_MAX) {
      response.destroy();
      throw unreachable();
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** A picture from a web server, by the rules of "A remote picture". Every failure but the two of `sniff` is `picture-unreachable`. */
export async function fetchRemote(address: string, options: RemoteOptions = {}): Promise<Picture> {
  const signal = AbortSignal.any([AbortSignal.timeout(REMOTE_MS), ...(options.signal ? [options.signal] : [])]);
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw unreachable();
  }
  for (let hop = 0; hop <= REDIRECTS_MAX; hop++) {
    const kind = allowed(url, options.testOrigin);
    if (!kind) throw unreachable();
    let response: http.IncomingMessage;
    try {
      response = await get(url, kind, options, signal);
    } catch {
      throw unreachable();
    }
    const status = response.statusCode ?? 0;
    if (REDIRECTS.has(status) && response.headers.location) {
      response.resume();
      try {
        url = new URL(response.headers.location, url);
      } catch {
        throw unreachable();
      }
      continue;
    }
    if (status !== 200 || Number(response.headers['content-length'] ?? 0) > REMOTE_BYTES_MAX) {
      response.resume();
      throw unreachable();
    }
    let bytes: Uint8Array;
    try {
      bytes = await readAll(response);
    } catch {
      throw unreachable();
    }
    return toPicture(bytes);
  }
  throw unreachable();
}

/** At most `concurrent` tasks at once and `perMinute` started in any minute; the rest wait their turn. */
export function createLimiter(concurrent: number, perMinute: number, now: () => number = Date.now) {
  let running = 0;
  const started: number[] = [];
  const waiting: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pump = () => {
    clearTimeout(timer);
    while (waiting.length > 0 && running < concurrent) {
      while (started.length > 0 && now() - started[0]! >= 60_000) started.shift();
      if (started.length >= perMinute) {
        timer = setTimeout(pump, 60_000 - (now() - started[0]!));
        return;
      }
      started.push(now());
      running++;
      waiting.shift()!();
    }
  };

  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            running--;
            pump();
          });
      });
      pump();
    });
}
