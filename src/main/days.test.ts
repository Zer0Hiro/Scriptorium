import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayOf, fullDate } from '../days.ts';

const now = new Date(2026, 11, 22, 10, 30); // a Tuesday
const heading = (...at: [number, number, number, number?, number?]) => dayOf(new Date(...at), now).heading;

test('letters go under the day, the week or the month they came in', () => {
  assert.deepEqual(dayOf(new Date(2026, 11, 22, 8, 5), now), { heading: 'Today', when: '08:05' });
  assert.deepEqual(dayOf(new Date(2026, 11, 21, 23, 59), now), { heading: 'Yesterday', when: '23:59' });
  assert.deepEqual(dayOf(new Date(2026, 11, 19, 12), now), { heading: 'Last week', when: 'Sat 19' });
  assert.equal(heading(2026, 11, 14), 'Last week');
  assert.deepEqual(dayOf(new Date(2026, 11, 13, 12), now), { heading: 'December', when: '13 Dec' });
  assert.equal(heading(2026, 2, 3), 'March');
  assert.equal(heading(2025, 11, 30), 'December 2025');
});

test('the rest of this week has its own heading, and a date ahead of the clock is not today', () => {
  const friday = new Date(2026, 11, 25, 9);
  assert.equal(dayOf(new Date(2026, 11, 22), friday).heading, 'This week');
  assert.equal(heading(2026, 11, 23), 'Later');
});

test('an open letter has its whole date, and the year when it is another', () => {
  assert.equal(fullDate(new Date(2026, 11, 21, 18, 30), now), 'Mon 21 December, 18:30');
  assert.equal(fullDate(new Date(2025, 2, 3, 9, 5), now), 'Mon 3 March 2025, 09:05');
});
