import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kicksFor, type Reading } from './tick.ts';

const at = (wall: number, online = true, addresses = ['10.0.0.2']): Reading => ({ wall, online, addresses });

test('an ordinary tick kicks nothing', () => {
  assert.deepEqual(kicksFor(at(0), at(15_000)), []);
});

test('a 60 s jump of the wall clock is a resume', () => {
  assert.deepEqual(kicksFor(at(0), at(60_000)), ['resume']);
});

test('the network coming back is online', () => {
  assert.deepEqual(kicksFor(at(0, false), at(15_000, true)), ['online']);
  assert.deepEqual(kicksFor(at(0, true), at(15_000, false)), []);
});

test('a changed address set is a network change', () => {
  assert.deepEqual(kicksFor(at(0), at(15_000, true, ['10.0.0.3'])), ['network']);
  assert.deepEqual(kicksFor(at(0, true, ['a', 'b']), at(15_000, true, ['a', 'b'])), []);
});
