import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOUBLE_CLICK_MS, EMPTY_MS, expire, FULL, press, takeBack, WAIT_MS } from '../spill.ts';

test('a spill over a letter can be taken back for the whole wait, and the cup is full again', () => {
  const step = press(FULL, 'written', 0);
  assert.equal(step.effect, 'spill');
  assert.equal(expire(step.next, WAIT_MS - 1).effect, 'ignore');
  const back = takeBack(step.next);
  assert.equal(back.restored, true);
  assert.deepEqual(back.next, FULL);
});

test('the end of the wait sets the cup right, and nothing is left to take back', () => {
  const spilt = press(FULL, 'written', 0).next;
  const step = expire(spilt, WAIT_MS);
  assert.equal(step.effect, 'settle');
  assert.equal(takeBack(step.next).restored, false);
});

test('a spill over an empty page loses nothing and ends sooner', () => {
  const step = press(FULL, 'blank', 0);
  assert.equal(step.effect, 'spill');
  assert.equal(takeBack(step.next).restored, false);
  assert.equal(expire(step.next, EMPTY_MS - 1).effect, 'ignore');
  assert.equal(expire(step.next, EMPTY_MS).effect, 'settle');
});

test('with a letter or the sheet on the page the cup only rocks', () => {
  const step = press(FULL, 'away', 0);
  assert.equal(step.effect, 'rock');
  assert.deepEqual(step.next, FULL);
});

test('a second press sooner than a double click does nothing, and a later one ends the wait', () => {
  const spilt = press(FULL, 'written', 1000).next;
  const twice = press(spilt, 'blank', 1000 + DOUBLE_CLICK_MS - 1);
  assert.equal(twice.effect, 'ignore');
  assert.equal(takeBack(twice.next).restored, true);
  const again = press(spilt, 'blank', 1000 + DOUBLE_CLICK_MS);
  assert.equal(again.effect, 'settle');
  assert.deepEqual(again.next, FULL);
});

test('the wait can be set shorter for a check', () => {
  const spilt = press(FULL, 'written', 0, 200).next;
  assert.equal(expire(spilt, 200).effect, 'settle');
});
