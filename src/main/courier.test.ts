import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LetterSummary, Sort } from '../shared/ipc.ts';
import { due, lastRound, leftServer, markAfter, nextRound, plan, sentence, sortFetched, type Arrival, type Delivered, type Desk } from '../courier.ts';

const letter = (uid: number, { seen = false, sort = 'letter' as Sort, name = `Sender ${uid}` } = {}): LetterSummary => ({
  box: 'inbox',
  uidValidity: '1',
  uid,
  from: { name, address: `s${uid}@example.org` },
  subject: 'Hello',
  date: '2026-12-14T10:00:00.000Z',
  seen,
  attachments: 0,
  sort: sort,
  to: null,
});
/** Local wall-clock times on 15 December 2026. */
const at = (hour: number, minute = 0) => new Date(2026, 11, 15, hour, minute).getTime();
const FOUR = [8, 12, 16, 20];
const NOW = at(14);
const arrival = (uid: number, { fresh = true, at: when = NOW, seen = false, important = false, sort = 'letter' as Sort } = {}): Arrival => ({
  letter: letter(uid, { seen, sort }),
  important,
  fresh,
  at: when,
});
const desk = (over: Partial<Desk> = {}): Desk => ({
  hidden: false,
  candle: false,
  lastKey: -Infinity,
  lastKnock: -Infinity,
  rounds: FOUR,
  roundDone: at(12),
  asked: false,
  launch: false,
  dueSince: null,
  ...over,
});
const manner = (waiting: Arrival[], d: Desk, now = NOW) => plan(waiting, d, now).deliver?.manner ?? null;

test('the last and the next round, before, between, after and at a round', () => {
  assert.equal(lastRound(FOUR, at(7)), new Date(2026, 11, 14, 20).getTime());
  assert.equal(nextRound(FOUR, at(7)), at(8));
  assert.equal(lastRound(FOUR, at(14)), at(12));
  assert.equal(nextRound(FOUR, at(14)), at(16));
  assert.equal(lastRound(FOUR, at(21)), at(20));
  assert.equal(nextRound(FOUR, at(21)), new Date(2026, 11, 16, 8).getTime());
  assert.equal(lastRound(FOUR, at(16)), at(16));
  assert.equal(nextRound(FOUR, at(16)), at(20));
  assert.equal(lastRound({ at: at(15) }, at(14)), -Infinity);
  assert.equal(nextRound({ at: at(15) }, at(14)), at(15));
});

test('a round every half minute: the last is on the half minute, the next 30 s on', () => {
  const half = { every: 30_000 };
  const t = at(14) + 45_000;
  assert.equal(lastRound(half, t), at(14) + 30_000);
  assert.equal(nextRound(half, t), at(14) + 60_000);
  assert.equal(lastRound(half, at(14)), at(14));
  assert.equal(nextRound(half, at(14)), at(14) + 30_000);
});

test('what is due, first match wins', () => {
  const waiting = [arrival(1), arrival(2, { important: true })];
  assert.equal(due(waiting, desk({ asked: true, candle: true }), NOW).length, 2);
  assert.equal(due(waiting, desk({ candle: true }), NOW).length, 0);
  assert.equal(due(waiting, desk({ rounds: null }), NOW).length, 2);
  assert.equal(due(waiting, desk({ roundDone: at(8) }), NOW).length, 2);
  assert.deepEqual(due(waiting, desk(), NOW).map((a) => a.letter.uid), [2]);
});

test('a round at 16:00 with three waiting brings all three with a knock, and 16:01 waits for 20:00', () => {
  const waiting = [arrival(1, { fresh: false }), arrival(2, { fresh: false }), arrival(3, { fresh: false })];
  const round = plan(waiting, desk(), at(16));
  assert.equal(round.deliver?.manner, 'knock');
  assert.equal(round.deliver?.carrier, 'courier');
  assert.equal(round.deliver?.round, at(16));
  assert.deepEqual(round.deliver?.letters.map((l) => l.uid), [3, 2, 1]);
  const after = plan([arrival(4, { at: at(16, 1) })], desk({ roundDone: at(16) }), at(16, 1));
  assert.equal(after.deliver, null);
  assert.equal(after.again, at(20));
});

test('a round with nothing waiting is marked made', () => {
  assert.deepEqual(plan([], desk(), at(16)), { deliver: null, again: null, done: at(16) });
  assert.equal(plan([], desk({ candle: true }), at(16)).done, null);
});

test('an important sender between rounds comes alone; the others wait; the candle holds him too', () => {
  const waiting = [arrival(1), arrival(2, { important: true })];
  const r = plan(waiting, desk(), NOW);
  assert.equal(r.deliver?.carrier, 'messenger');
  assert.equal(r.deliver?.manner, 'knock');
  assert.deepEqual(r.deliver?.letters.map((l) => l.uid), [2]);
  assert.equal(r.again, at(16));
  const lit = plan(waiting, desk({ candle: true }), NOW);
  assert.equal(lit.deliver, null);
  assert.equal(lit.again, null);
});

test('the messenger knocks however recent the last knock; not fresh, he places', () => {
  assert.equal(manner([arrival(1, { important: true })], desk({ lastKnock: NOW - 1000 })), 'knock');
  assert.equal(manner([arrival(1, { important: true, fresh: false })], desk()), 'place');
});

test('leaflets alone slide; with a letter at a round the courier knocks', () => {
  assert.equal(manner([arrival(1, { sort: 'leaflet' })], desk({ rounds: null })), 'slide');
  assert.equal(manner([arrival(1, { sort: 'leaflet' }), arrival(2, { sort: 'leaflet' })], desk(), at(16)), 'slide');
  const mixed = plan([arrival(1, { sort: 'leaflet' }), arrival(2)], desk(), at(16)).deliver;
  assert.equal(mixed?.carrier, 'courier');
  assert.equal(mixed?.manner, 'knock');
});

test('asked brings everything with a pat, also while the candle burns', () => {
  const waiting = [arrival(1), arrival(2, { sort: 'leaflet' })];
  const r = plan(waiting, desk({ asked: true, candle: true }), NOW);
  assert.equal(r.deliver?.manner, 'place');
  assert.equal(r.deliver?.letters.length, 2);
});

test('launch: a passed round is delivered in silence; with none passed nothing comes', () => {
  const waiting = [arrival(1), arrival(2)];
  assert.equal(manner(waiting, desk({ launch: true, roundDone: at(8) })), 'silent');
  assert.equal(plan(waiting, desk({ launch: true }), NOW).deliver, null);
});

test('hidden is away; read letters come in silence', () => {
  assert.equal(manner([arrival(1)], desk({ hidden: true }), at(16)), 'away');
  assert.equal(manner([arrival(1, { seen: true })], desk(), at(16)), 'silent');
});

test('typing holds a round for 30 s from dueSince, then the pat', () => {
  const waiting = [arrival(1)];
  const held = plan(waiting, desk({ lastKey: at(16) - 500, dueSince: at(16) - 1000 }), at(16));
  assert.equal(held.deliver, null);
  assert.equal(held.again, at(16) - 500 + 2000);
  const late = at(16) + 31_000;
  assert.equal(manner(waiting, desk({ lastKey: late - 500, dueSince: at(16) }), late), 'place');
  assert.equal(manner(waiting, desk({ lastKey: at(16) - 3000 }), at(16)), 'knock');
});

test('as letters come: step 5 rows', () => {
  const d = desk({ rounds: null });
  assert.equal(manner([arrival(1)], d), 'knock');
  assert.equal(manner([arrival(1)], { ...d, lastKnock: NOW - 60_000 }), 'slip');
  assert.equal(manner([arrival(1, { fresh: false })], d), 'place');
});

test('sortFetched: below the mark and early are shown, the rest held; no mark or another mailbox shows all', () => {
  const letters = [letter(9), letter(7), letter(5), letter(3)];
  const mark: Delivered = { uidValidity: '1', next: 5, early: [9], roundDone: 0 };
  const { shown, held } = sortFetched(letters, mark);
  assert.deepEqual(shown.map((l) => l.uid), [9, 3]);
  assert.deepEqual(held.map((l) => l.uid), [7, 5]);
  assert.equal(sortFetched(letters, null).shown.length, 4);
  assert.equal(sortFetched(letters, { ...mark, uidValidity: '2' }).shown.length, 4);
});

test('the mark after a messenger ahead of a waiting letter, then after the round', () => {
  const mark: Delivered = { uidValidity: '1', next: 10, early: [], roundDone: 0 };
  const early = markAfter(mark, [11], [10]);
  assert.equal(early.next, 10);
  assert.deepEqual(early.early, [11]);
  const round = markAfter(early, [10], []);
  assert.equal(round.next, 12);
  assert.deepEqual(round.early, []);
});

test('the sentences', () => {
  const one = (uid: number, over: Partial<LetterSummary> = {}) => ({ ...letter(uid, { name: 'Miriam Cohen' }), ...over });
  const d = (letters: LetterSummary[], over: Partial<Parameters<typeof sentence>[0]> = {}) => ({
    letters,
    carrier: 'courier' as const,
    manner: 'knock' as const,
    fresh: true,
    round: at(16),
    ...over,
  });
  assert.equal(sentence(d([one(1)]), false), 'The courier has come with a letter from Miriam Cohen.');
  assert.equal(sentence(d([one(3), one(2), one(1)]), false), 'The courier has come with 3 letters. The newest is from Miriam Cohen.');
  const leaf = (uid: number) => one(uid, { sort: 'leaflet', from: { name: 'Mill', address: 'm@x.example' } });
  assert.equal(
    sentence(d([leaf(5), one(4), leaf(3), one(2), leaf(1)]), false),
    'The courier has come with 2 letters and 3 leaflets. The newest letter is from Miriam Cohen.',
  );
  assert.equal(sentence(d([one(1)], { carrier: 'messenger' }), false), 'A messenger has come with a letter from Miriam Cohen.');
  assert.equal(
    sentence(d([one(1)], { carrier: 'messenger', manner: 'place', fresh: false }), false),
    'A messenger came with a letter from Miriam Cohen while Scriptorium was not connected.',
  );
  assert.equal(sentence(d([leaf(1)], { carrier: 'leaflets', manner: 'slide' }), false), 'A leaflet from Mill came under the door.');
  assert.equal(sentence(d([leaf(2), leaf(1)], { carrier: 'leaflets', manner: 'slide' }), false), '2 leaflets came under the door.');
  assert.equal(sentence(d([one(2), leaf(1)], { manner: 'place' }), true), '2 letters were waiting at the door.');
  assert.equal(sentence(d([one(1)], { manner: 'place' }), true), 'A letter from Miriam Cohen was waiting at the door.');
  assert.equal(sentence(d([one(1)], { round: null }), false), 'A letter from Miriam Cohen.');
  assert.equal(sentence(d([one(1)], { manner: 'silent' }), false), null);
});

test('a fetched page drops a waiting letter only inside the UIDs it covered', () => {
  const newest = [letter(40), letter(42), letter(45)];
  const left = leftServer(newest, true);
  assert.equal(left(letter(41)), true, 'missing inside the newest page: gone');
  assert.equal(left(letter(50)), true, 'missing above the newest page: gone, the page runs to the top');
  assert.equal(left(letter(42)), false);
  assert.equal(left(letter(30)), false, 'below the page: not looked at');

  const older = leftServer([letter(10), letter(12), letter(15)], false);
  assert.equal(older(letter(11)), true, 'missing inside the older page: gone');
  assert.equal(older(letter(45)), false, 'above an older page: not looked at');
  assert.equal(older(letter(5)), false);

  assert.equal(leftServer([], true)(letter(1)), false, 'an empty page says nothing');
});
