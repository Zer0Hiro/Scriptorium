import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { ENCLOSURES_MAX } from '../shared/address.ts';
import type { Enclosure, EnclosureId, PaperId } from '../shared/ipc.ts';
import { FileFailure } from './files.ts';
import { createEnclosureStore } from './enclosures.ts';

const folder = () => mkdtempSync(path.join(tmpdir(), 'enclosures-'));
const P = 'p1' as PaperId;
/** A file the paper already carries, of this size. */
const carrying = (bytes: number): Enclosure => ({ id: 'x' as EnclosureId, name: 'x', bytes });

test('a file added reads back equal, mode 0600, its folder 0700, and its real name only in the answer', async () => {
  const root = path.join(folder(), 'enclosures');
  const store = createEnclosureStore(root);
  const data = new TextEncoder().encode('%PDF-1.4 words');
  const { added, left } = await store.add(P, [], [{ kind: 'bytes', name: '../../חשבון.pdf', data }]);
  assert.deepEqual(left, []);
  assert.equal(added.length, 1);
  assert.equal(added[0]!.name, 'חשבון.pdf');
  assert.equal(added[0]!.bytes, data.byteLength);
  assert.deepEqual(await store.read(P, added[0]!.id), Buffer.from(data));
  const file = path.join(root, P, added[0]!.id);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(path.join(root, P)).mode & 0o777, 0o700);
  assert.deepEqual(readdirSync(path.join(root, P)), [added[0]!.id]);
  assert.ok(store.present(P, added));
  await store.remove(P, added[0]!.id);
  assert.ok(!store.present(P, added));
});

test('the 21st file and the byte past 20,000,000 are left out, and a smaller file after them is taken', async () => {
  const dir = folder();
  const store = createEnclosureStore(path.join(dir, 'enclosures'));
  const small = (i: number) => ({ kind: 'bytes' as const, name: `n${i}.txt`, data: new Uint8Array([i]) });
  const big = { kind: 'bytes' as const, name: 'big.bin', data: new Uint8Array(ENCLOSURES_MAX.bytes - 10) };
  const first = await store.add(P, [], [big, { kind: 'bytes', name: 'over.bin', data: new Uint8Array(11) }, small(1)]);
  assert.deepEqual(first.left, [{ name: 'over.bin', why: 'too-large', bytes: 11 }]);
  assert.deepEqual(first.added.map((e) => e.name), ['big.bin', 'n1.txt']);
  // a file on the disk that passes the limit is read only as far as one byte past it
  const onDisk = path.join(dir, 'ten.bin');
  writeFileSync(onDisk, new Uint8Array(10));
  const second = await store.add(P, first.added, [{ kind: 'path', path: onDisk }, small(2)]);
  assert.deepEqual(second.left, [{ name: 'ten.bin', why: 'too-large', bytes: 10 }]);
  assert.deepEqual(second.added.map((e) => e.name), ['n2.txt']);
  const many = await store.add('p2' as PaperId, [], Array.from({ length: 21 }, (_, i) => small(i)));
  assert.equal(many.added.length, ENCLOSURES_MAX.files);
  assert.deepEqual(many.left, [{ name: 'n20.txt', why: 'too-many' }]);
  // a stream that is longer than its room is too large, whatever it claimed
  const stream = await store.add('p3' as PaperId, [carrying(ENCLOSURES_MAX.bytes - 3)], [
    { kind: 'stream', name: 'part.pdf', bytes: 2, open: async (max) => Readable.from([Buffer.alloc(Math.min(max, 100))]) },
  ]);
  assert.deepEqual(stream.left, [{ name: 'part.pdf', why: 'too-large', bytes: 2 }]);
  // a part the server says is larger than the room is left out without being downloaded
  let opened = false;
  const declared = await store.add('p4' as PaperId, [carrying(ENCLOSURES_MAX.bytes - 3)], [
    { kind: 'stream', name: 'big.dat', bytes: 24_000_000, open: async () => ((opened = true), Readable.from([])) },
  ]);
  assert.deepEqual(declared.left, [{ name: 'big.dat', why: 'too-large', bytes: 24_000_000 }]);
  assert.equal(opened, false);
  assert.deepEqual(readdirSync(path.join(dir, 'enclosures', 'p3')), []);
});

test('a folder, a named pipe and a missing file are refused; a file that grows past its stat size is cut off', async () => {
  const dir = folder();
  const store = createEnclosureStore(path.join(dir, 'enclosures'));
  mkdirSync(path.join(dir, 'a folder'));
  execFileSync('mkfifo', [path.join(dir, 'pipe')]);
  const { added, left } = await store.add(P, [], [
    { kind: 'path', path: path.join(dir, 'a folder') },
    { kind: 'path', path: path.join(dir, 'pipe') },
    { kind: 'path', path: path.join(dir, 'gone.txt') },
  ]);
  assert.deepEqual(added, []);
  assert.deepEqual(left, [
    { name: 'a folder', why: 'not-a-file' },
    { name: 'pipe', why: 'not-a-file' },
    { name: 'gone.txt', why: 'unreadable' },
  ]);
  // /proc says 0 bytes and then gives more: the read stops one byte past the room
  const proc = await store.add('p2' as PaperId, [carrying(ENCLOSURES_MAX.bytes - 5)], [{ kind: 'path', path: '/proc/self/status' }]);
  assert.deepEqual(proc.left, [{ name: 'status', why: 'too-large' }]);
});

test('stopping removes what the call wrote and encloses nothing', async () => {
  const dir = folder();
  const store = createEnclosureStore(path.join(dir, 'enclosures'));
  const stop = new AbortController();
  const slow = (max: number) =>
    Readable.from(
      (async function* () {
        yield Buffer.alloc(Math.min(max, 10));
        stop.abort();
        await new Promise((r) => setTimeout(r, 50));
        yield Buffer.alloc(10);
      })(),
    );
  await assert.rejects(
    store.add(P, [], [{ kind: 'bytes', name: 'a.txt', data: new Uint8Array(3) }, { kind: 'stream', name: 'b.pdf', bytes: 10, open: async (max) => slow(max) }], stop.signal),
    (err) => err instanceof FileFailure && err.kind === 'cancelled',
  );
  assert.deepEqual(readdirSync(path.join(dir, 'enclosures', P)), []);
});

test('the launch sweep removes a folder no paper names and keeps the others', async () => {
  const root = path.join(folder(), 'enclosures');
  const store = createEnclosureStore(root);
  await store.add(P, [], [{ kind: 'bytes', name: 'a.txt', data: new Uint8Array(1) }]);
  await store.add('orphan' as PaperId, [], [{ kind: 'bytes', name: 'b.txt', data: new Uint8Array(1) }]);
  await store.sweep(new Set([P]));
  assert.deepEqual(readdirSync(root), [P]);
  await store.removePaper(P);
  assert.deepEqual(readdirSync(root), []);
});
