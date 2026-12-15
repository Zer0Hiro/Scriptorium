import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LetterSummary } from '../shared/ipc.ts';
import { cameWhile, dropHeld, plan, sentence, type Arrival, type Desk } from '../courier.ts';

const letter = (uid: number, seen = false, name = `Sender ${uid}`): LetterSummary => ({
  box: 'inbox',
  uidValidity: '1',
  uid,
  from: { name, address: `s${uid}@example.org` },
  subject: 'Hello',
  date: '2026-12-14T10:00:00.000Z',
  seen,
  attachments: 0,
  sort: 'letter',
  to: null,
});
const NOW = 1_000_000;
const arrival = (uid: number, { fresh = true, at = NOW, seen = false } = {}): Arrival => ({ letter: letter(uid, seen), fresh, at });
const desk = (over: Partial<Desk> = {}): Desk => ({ hidden: false, candle: false, lastKey: -Infinity, lastKnock: -Infinity, ...over });
const manner = (waiting: Arrival[], d: Desk, now = NOW) => plan(waiting, d, now).deliver?.manner ?? null;

test('nothing waits: nothing to deliver and nothing to wait for', () => {
  assert.deepEqual(plan([], desk(), NOW), { deliver: null, again: null });
});

test('each row of the table, first match wins', () => {
  assert.equal(manner([arrival(1)], desk({ hidden: true, candle: true })), 'away');
  assert.equal(manner([arrival(1)], desk({ candle: true })), 'silent');
  assert.equal(manner([arrival(1, { seen: true }), arrival(2, { seen: true })], desk()), 'silent');
  assert.equal(manner([arrival(1, { fresh: false })], desk()), 'place');
  assert.equal(manner([arrival(1)], desk({ lastKnock: NOW - 60_000 })), 'slip');
  assert.equal(manner([arrival(1)], desk({ lastKnock: NOW - 120_000 })), 'knock');
  assert.equal(manner([arrival(1)], desk()), 'knock');
});

test('one unread letter among read ones still counts', () => {
  assert.equal(manner([arrival(1, { seen: true }), arrival(2)], desk()), 'knock');
});

test('a key less than 2 s ago holds the delivery until the pause', () => {
  const result = plan([arrival(1, { at: NOW - 5_000 })], desk({ lastKey: NOW - 500 }), NOW);
  assert.equal(result.deliver, null);
  assert.equal(result.again, NOW - 500 + 2_000);
  // the pause came: the whole ceremony
  assert.equal(manner([arrival(1, { at: NOW - 5_000 })], desk({ lastKey: NOW - 500 }), NOW + 1_600), 'knock');
});

test('the wait ends 30 s after the oldest arrival, with a pat and no knock', () => {
  const waiting = [arrival(1, { at: NOW - 29_000 })];
  assert.equal(plan(waiting, desk({ lastKey: NOW - 100 }), NOW).again, NOW + 1_000);
  assert.equal(manner(waiting, desk({ lastKey: NOW + 900 }), NOW + 1_000), 'place');
});

test('hidden, the candle and read letters do not wait for a pause', () => {
  const typing = { lastKey: NOW - 10 };
  assert.equal(manner([arrival(1)], desk({ ...typing, hidden: true })), 'away');
  assert.equal(manner([arrival(1)], desk({ ...typing, candle: true })), 'silent');
});

test('everything that waits goes in one delivery, newest first', () => {
  const delivery = plan([arrival(4), arrival(2), arrival(3)], desk(), NOW).deliver!;
  assert.deepEqual(delivery.letters.map((l) => l.uid), [4, 3, 2]);
  assert.equal(delivery.manner, 'knock');
});

test('an arrival is dropped when a fetched inbox holds it', () => {
  const waiting = [arrival(1), arrival(2)];
  assert.deepEqual(dropHeld(waiting, [{ box: 'inbox', uidValidity: '1', uid: 2 }, { box: 'inbox', uidValidity: '9', uid: 1 }]).map((a) => a.letter.uid), [1]);
});

test('the sentences', () => {
  const one = plan([arrival(1)], desk(), NOW).deliver!;
  assert.equal(sentence(one), 'A letter from Sender 1.');
  const three = plan([arrival(1), arrival(2), arrival(3)], desk(), NOW).deliver!;
  assert.equal(sentence(three), '3 letters have come. The newest is from Sender 3.');
  const old = plan([arrival(1, { fresh: false })], desk(), NOW).deliver!;
  assert.equal(sentence(old), 'A letter from Sender 1 came while Scriptorium was not connected.');
  const oldTwo = plan([arrival(1, { fresh: false }), arrival(2, { fresh: false })], desk(), NOW).deliver!;
  assert.equal(sentence(oldTwo), '2 letters came while Scriptorium was not connected.');
  const typedThrough = plan([arrival(1, { at: NOW - 31_000 })], desk({ lastKey: NOW }), NOW).deliver!;
  assert.equal(sentence(typedThrough), 'A letter from Sender 1.');
  assert.equal(sentence(plan([arrival(1)], desk({ candle: true }), NOW).deliver!), null);
  assert.equal(cameWhile(2, 'quiet'), '2 letters came during the quiet time.');
  assert.equal(cameWhile(2, 'hidden'), '2 letters came while the window was hidden.');
  assert.equal(cameWhile(0, 'hidden'), null);
});
