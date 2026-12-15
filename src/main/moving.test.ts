import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LetterSummary } from '../shared/ipc.ts';
import { expire, IDLE, press, settled, takeBack, WAIT_MS } from '../moving.ts';

const letter = (uid: number): LetterSummary => ({
  box: 'inbox',
  uidValidity: '1',
  uid,
  from: { name: 'Miriam Cohen', address: 'miriam@example.org' },
  to: null,
  subject: `Letter ${uid}`,
  date: new Date(0).toISOString(),
  seen: false,
  attachments: 0,
  sort: 'letter',
});

test('a press holds the letter for the wait, and nothing is sent yet', () => {
  const step = press(IDLE, letter(1), 'kept', 0);
  assert.equal(step.commit, null);
  assert.equal(step.next.kind, 'held');
  assert.equal(step.next.kind === 'held' && step.next.until, WAIT_MS);
});

test('the end of the wait sends it, and the answer ends the state', () => {
  const held = press(IDLE, letter(1), 'burned', 0).next;
  assert.equal(expire(held, WAIT_MS - 1).commit, null);
  const step = expire(held, WAIT_MS);
  assert.equal(step.commit?.letter.uid, 1);
  assert.equal(step.next.kind, 'going');
  assert.deepEqual(settled(step.next, letter(1)), IDLE);
});

test('a second keep moves the first at once and holds the second', () => {
  const first = press(IDLE, letter(1), 'kept', 0).next;
  const step = press(first, letter(2), 'kept', 2_000);
  assert.equal(step.commit?.letter.uid, 1);
  assert.equal(step.next.kind === 'held' && step.next.letter.uid, 2);
  // a burn of another letter in the wait does the same
  const burn = press(first, letter(3), 'burned', 2_000);
  assert.equal(burn.commit?.letter.uid, 1);
  assert.equal(burn.next.kind === 'held' && burn.next.to, 'burned');
});

test('taking back returns to idle with nothing sent', () => {
  const held = press(IDLE, letter(1), 'kept', 0).next;
  const { next, returned } = takeBack(held);
  assert.deepEqual(next, IDLE);
  assert.equal(returned?.letter.uid, 1);
  assert.equal(expire(next, WAIT_MS * 2).commit, null);
  assert.equal(takeBack(IDLE).returned, null);
});

test('the same object again sends at once, but not sooner than 600 ms', () => {
  const held = press(IDLE, letter(1), 'kept', 0).next;
  const soon = press(held, null, 'kept', 400);
  assert.equal(soon.commit, null);
  assert.equal(soon.next, held);
  const later = press(held, null, 'kept', 1_000);
  assert.equal(later.commit?.letter.uid, 1);
  assert.equal(later.next.kind, 'going');
});
