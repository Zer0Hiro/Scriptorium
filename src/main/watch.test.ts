import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claim } from './watch.ts';

test('claim: UIDs below the mark are dropped, each UID counts once, oldest first', () => {
  const { mark, fresh } = claim({ uidValidity: '7', next: 10 }, '7', [12, 9, 10, 12, 11]);
  assert.deepEqual(fresh, [10, 11, 12]);
  assert.deepEqual(mark, { uidValidity: '7', next: 13 });
});

test('claim: the mark does not move when nothing is fresh', () => {
  const before = { uidValidity: '7', next: 10 };
  assert.deepEqual(claim(before, '7', [9, 3]), { mark: before, fresh: [] });
  assert.deepEqual(claim(before, '7', []), { mark: before, fresh: [] });
});

test('claim: a UID handed out once is never handed out again', () => {
  const first = claim({ uidValidity: '7', next: 1 }, '7', [5]);
  assert.deepEqual(claim(first.mark, '7', [5]).fresh, []);
});

test('claim: nothing is handed out for another mailbox', () => {
  assert.deepEqual(claim({ uidValidity: '7', next: 1 }, '8', [5]).fresh, []);
});
