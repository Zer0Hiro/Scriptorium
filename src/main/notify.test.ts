import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LetterSummary } from '../shared/ipc.ts';
import { notificationBody, plainName } from './notify.ts';

const letter = (uid: number, name: string): LetterSummary => ({
  uidValidity: '1',
  uid,
  from: { name, address: 'eve@example.org' },
  subject: 'A private subject',
  date: '2026-12-14T10:00:00.000Z',
  seen: false,
  attachments: 0,
});

test('a name loses its markup and control characters', () => {
  assert.equal(plainName('<b>Eve</b> & co'), 'b Eve /b co');
  assert.equal(plainName('Eve\u0007\nEvil'), 'Eve Evil');
  assert.equal(plainName('x'.repeat(80)).length, 60);
});

test('one letter, then several: the newest sender and never the subject', () => {
  assert.equal(notificationBody([letter(5, '<b>Eve</b> & co')]), 'A letter from b Eve /b co.');
  const two = notificationBody([letter(5, 'Eve'), letter(6, 'Miriam')]);
  assert.equal(two, '2 letters. The newest is from Miriam.');
  assert.doesNotMatch(two!, /private/);
  assert.equal(notificationBody([]), null);
});
