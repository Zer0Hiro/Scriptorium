import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CUSTOMS, readCustoms, readDelivered, withImportant, writeCustoms, writeDelivered, type Store } from '../customs.ts';

const memory = (items: Record<string, string> = {}): Store & { items: Record<string, string> } => ({
  items,
  getItem: (k) => items[k] ?? null,
  setItem: (k, v) => void (items[k] = v),
});
const customs = (value: unknown) => readCustoms(memory({ 'scriptorium.customs': JSON.stringify(value) }));

test('nothing stored, malformed JSON and a wrong version give the defaults', () => {
  assert.deepEqual(readCustoms(memory()), DEFAULT_CUSTOMS);
  assert.deepEqual(readCustoms(memory({ 'scriptorium.customs': '{nope' })), DEFAULT_CUSTOMS);
  assert.deepEqual(customs({ v: 2, rounds: 'two' }), DEFAULT_CUSTOMS);
});

test('an unknown rounds choice or candle length falls back alone', () => {
  const read = customs({ v: 1, rounds: 'hourly', notify: false, candleMinutes: 30, important: [] });
  assert.deepEqual(read, { ...DEFAULT_CUSTOMS, notify: false });
});

test('201 important addresses are cut to 200, lower-cased and once each', () => {
  const many = Array.from({ length: 201 }, (_, i) => `Person${i}@Example.org`);
  const read = customs({ v: 1, rounds: 'two', notify: true, candleMinutes: 45, important: [...many, 'person0@example.org', 7] });
  assert.equal(read.important.length, 200);
  assert.equal(read.important[0], 'person0@example.org');
  assert.equal(read.rounds, 'two');
  assert.equal(read.candleMinutes, 45);
});

test('what is written reads back', () => {
  const store = memory();
  const chosen = withImportant({ ...DEFAULT_CUSTOMS, rounds: 'as-they-come', candleMinutes: 90 }, 'Miriam@Example.org', true);
  writeCustoms(store, chosen);
  assert.deepEqual(readCustoms(store), { ...chosen, important: ['miriam@example.org'] });
  assert.deepEqual(withImportant(chosen, 'miriam@example.org', false).important, []);
});

test('the mark per account: written, read, removed, and a bad one ignored', () => {
  const store = memory();
  writeDelivered(store, 'a', { uidValidity: '7', next: 12, early: [14], roundDone: 5 });
  writeDelivered(store, 'b', { uidValidity: '8', next: 3, early: [], roundDone: 0 });
  assert.deepEqual(readDelivered(store, 'a'), { uidValidity: '7', next: 12, early: [14], roundDone: 5 });
  writeDelivered(store, 'a', null);
  assert.equal(readDelivered(store, 'a'), null);
  assert.ok(!store.items['scriptorium.courier']!.includes('"a"'));
  assert.equal(readDelivered(store, 'b')?.next, 3);
  assert.equal(readDelivered(memory({ 'scriptorium.courier': JSON.stringify({ v: 1, accounts: { a: { next: -1 } } }) }), 'a'), null);
});
