import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { AccountId, EnclosureId, PaperId } from '../shared/ipc.ts';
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
  enclosures: [],
});

test('saved papers read back, and the file is 0600', () => {
  const file = path.join(folder(), 'papers.json');
  const store = createPaperStore(file);
  store.put(paper('p1'));
  store.put({ ...paper('p2'), status: { kind: 'waiting', since: 'x', nextTry: null, error: null } });
  store.putJob({ account: 'a1' as AccountId, file: 'f1', messageId: '<m@x>', date: 'd', since: 's', tries: 1 });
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
  store.putJob({ account: 'a1' as AccountId, file: 'f1', messageId: '<m@x>', date: '', since: '', tries: 0 });
  assert.equal(store.removeAccount('a1' as AccountId), 2);
  const again = createPaperStore(file);
  assert.deepEqual(again.list().map((p) => p.id), ['p3']);
  assert.equal(again.jobs().length, 0);
});

test('a built message is a 0600 file in outbox while the paper or a copy to file names it', () => {
  const dir = folder();
  const store = createPaperStore(path.join(dir, 'papers.json'));
  const outbox = path.join(dir, 'outbox');
  store.keepMessage('p1', Buffer.from('bytes'));
  store.put({ ...paper('p1'), built: { messageId: '<m@x>', date: 'd', envelope: { from: 'a@x', to: ['b@x'] } } });
  assert.equal(statSync(path.join(outbox, 'p1.eml')).mode & 0o777, 0o600);
  assert.equal(store.message('p1')?.toString(), 'bytes');
  assert.ok(!readFileSync(path.join(dir, 'papers.json'), 'utf8').includes('Ynl0ZXM'));
  store.keepMessage('c1', Buffer.from('copy'));
  store.putJob({ account: 'a1' as AccountId, file: 'c1', messageId: '<m@x>', date: 'd', since: 's', tries: 0 });
  store.remove('p1' as PaperId);
  assert.deepEqual(readdirSync(outbox), ['c1.eml']);
  store.removeJob('<m@x>');
  assert.deepEqual(readdirSync(outbox), []);
  // a file nobody names goes at the next start
  writeFileSync(path.join(outbox, 'stray.eml'), 'x');
  createPaperStore(path.join(dir, 'papers.json'));
  assert.deepEqual(readdirSync(outbox), []);
});

test('a version 1 file moves its messages to outbox and is version 2 afterwards', () => {
  const dir = folder();
  const file = path.join(dir, 'papers.json');
  const v1paper = { ...paper('p1'), status: { kind: 'waiting', since: 'x', nextTry: null, error: null }, sealedAt: 'x', built: { messageId: '<w@x>', date: 'd', raw: Buffer.from('waiting bytes').toString('base64'), envelope: { from: 'a@x', to: ['b@x'] } } } as Record<string, unknown>;
  delete v1paper['enclosures'];
  const draft: Record<string, unknown> = { ...paper('p2') };
  delete draft['enclosures'];
  const job = { account: 'a1', messageId: '<s@x>', raw: Buffer.from('sent bytes').toString('base64'), date: 'd', since: 's', tries: 0 };
  writeFileSync(file, JSON.stringify({ version: 1, papers: [v1paper, draft], toFile: [job] }));
  const store = createPaperStore(file);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(data.version, 2);
  assert.ok(!JSON.stringify(data).includes('"raw"'));
  const waiting = store.get('p1' as PaperId)!;
  assert.equal(waiting.status.kind, 'waiting');
  assert.equal(waiting.built?.messageId, '<w@x>');
  assert.deepEqual(waiting.enclosures, []);
  assert.deepEqual(store.get('p2' as PaperId)!.enclosures, []);
  assert.equal(store.message('p1')?.toString(), 'waiting bytes');
  const [copy] = store.jobs();
  assert.equal(store.message(copy!.file)?.toString(), 'sent bytes');
  assert.equal(createPaperStore(file).message('p1')?.toString(), 'waiting bytes');
});

test('a paper with enclosures reads back', () => {
  const file = path.join(folder(), 'papers.json');
  createPaperStore(file).put({ ...paper('p1'), enclosures: [{ id: 'e1' as EnclosureId, name: 'חשבון.pdf', bytes: 240 }] });
  assert.deepEqual(createPaperStore(file).get('p1' as PaperId)!.enclosures, [{ id: 'e1', name: 'חשבון.pdf', bytes: 240 }]);
});
