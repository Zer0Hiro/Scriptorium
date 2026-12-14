import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { AccountId, PaperId } from '../shared/ipc.ts';
import { createPaperStore, type StoredPaper } from './papers.ts';

const folder = () => mkdtempSync(path.join(tmpdir(), 'papers-'));
const paper = (id: string, account = 'a1'): StoredPaper => ({
  id: id as PaperId,
  account: account as AccountId,
  content: { to: 'bob@example.com', cc: '', subject: 'שלום', text: 'Words.', thread: null },
  status: { kind: 'draft' },
  changed: new Date(0).toISOString(),
  sealedAt: null,
  built: null,
});

test('saved papers read back, and the file is 0600', () => {
  const file = path.join(folder(), 'papers.json');
  const store = createPaperStore(file);
  store.put(paper('p1'));
  store.put({ ...paper('p2'), status: { kind: 'waiting', since: 'x', nextTry: null, error: null } });
  store.putJob({ account: 'a1' as AccountId, messageId: '<m@x>', raw: 'cmF3', date: 'd', since: 's', tries: 1 });
  const again = createPaperStore(file);
  assert.deepEqual(again.list().map((p) => [p.id, p.status.kind, p.content.subject]), [
    ['p1', 'draft', 'שלום'],
    ['p2', 'waiting', 'שלום'],
  ]);
  assert.equal(again.jobs().length, 1);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('a corrupt file is set aside, not overwritten', () => {
  const dir = folder();
  const file = path.join(dir, 'papers.json');
  writeFileSync(file, '{ not json');
  const store = createPaperStore(file);
  assert.deepEqual(store.list(), []);
  assert.ok(readdirSync(dir).some((f) => f.startsWith('papers.json.unreadable-')));
  store.put(paper('p1'));
  assert.equal(createPaperStore(file).list().length, 1);
});

test('removing an account discards its papers and its copies to file', () => {
  const file = path.join(folder(), 'papers.json');
  const store = createPaperStore(file);
  store.put(paper('p1', 'a1'));
  store.put(paper('p2', 'a1'));
  store.put(paper('p3', 'a2'));
  store.putJob({ account: 'a1' as AccountId, messageId: '<m@x>', raw: '', date: '', since: '', tries: 0 });
  assert.equal(store.removeAccount('a1' as AccountId), 2);
  const again = createPaperStore(file);
  assert.deepEqual(again.list().map((p) => p.id), ['p3']);
  assert.equal(again.jobs().length, 0);
});
