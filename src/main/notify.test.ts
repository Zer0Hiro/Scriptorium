import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AccountId, LetterSummary } from '../shared/ipc.ts';
import { createAnnounced, notificationBody, plainName } from './notify.ts';

const letter = (uid: number, name: string): LetterSummary => ({
  box: 'inbox',
  uidValidity: '1',
  uid,
  from: { name, address: 'eve@example.org' },
  subject: 'A private subject',
  date: '2026-12-14T10:00:00.000Z',
  seen: false,
  attachments: 0,
  sort: 'letter',
  to: null,
});

test('a name loses its markup and control characters', () => {
  assert.equal(plainName('<b>Eve</b> & co'), 'b Eve /b co');
  assert.equal(plainName('Eve\u0007\nEvil'), 'Eve Evil');
  assert.equal(plainName('x'.repeat(80)).length, 60);
});

test('a name loses its bidi controls', () => {
  assert.equal(plainName('Eve\u202Egnp.exe'), 'Eve gnp.exe');
  assert.equal(plainName('\u2066\u200E\u200FEve\u202A\u202B\u202C\u202D\u2067\u2068\u2069'), 'Eve');
});

test('one letter, then several: the newest sender and never the subject', () => {
  assert.equal(notificationBody([letter(5, '<b>Eve</b> & co')]), 'A letter from b Eve /b co.');
  const two = notificationBody([letter(5, 'Eve'), letter(6, 'Miriam')]);
  assert.equal(two, '2 letters. The newest is from Miriam.');
  assert.doesNotMatch(two!, /private/);
  assert.equal(notificationBody([]), null);
});

test('a notification names only letters that this account announced', () => {
  const alice = 'a1' as AccountId;
  const stranger = '00000000-0000-4000-8000-000000000000' as AccountId;
  const announced = createAnnounced(200);
  const eve = letter(5, 'Eve');
  announced.remember(alice, [eve]);
  assert.deepEqual(announced.lettersFor(alice, [{ box: 'inbox', uidValidity: '1', uid: 5 }]), [eve]);
  assert.deepEqual(announced.lettersFor(stranger, [{ box: 'inbox', uidValidity: '1', uid: 5 }]), []);
  assert.deepEqual(announced.lettersFor(alice, [{ box: 'inbox', uidValidity: '1', uid: 6 }]), []);
});

test('the ledger keeps the newest letters it was told of', () => {
  const alice = 'a1' as AccountId;
  const announced = createAnnounced(2);
  announced.remember(alice, [letter(1, 'A'), letter(2, 'B'), letter(3, 'C')]);
  const refs = [1, 2, 3].map((uid) => ({ box: 'inbox' as const, uidValidity: '1', uid }));
  assert.deepEqual(announced.lettersFor(alice, refs).map((l) => l.uid), [2, 3]);
});
