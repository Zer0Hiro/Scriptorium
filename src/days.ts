// The list of letters is grouped by day: which heading a letter goes under, and the short date in its row.

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric' });
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const LONG_DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const LONG_DAY_YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const SHORT_WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long' });
const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

/** Midnight of the day `back` days before `d`. Built from the calendar, so a change of the clocks needs no rule. */
const dayStart = (d: Date, back = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();

export function dayOf(date: Date, now: Date): { heading: string; when: string } {
  const at = date.getTime();
  if (at >= dayStart(now, -1)) return { heading: 'Later', when: DAY.format(date) }; // a sender's clock runs ahead
  if (at >= dayStart(now)) return { heading: 'Today', when: TIME.format(date) };
  if (at >= dayStart(now, 1)) return { heading: 'Yesterday', when: TIME.format(date) };
  const monday = (now.getDay() + 6) % 7; // days since this week's Monday
  if (at >= dayStart(now, monday)) return { heading: 'This week', when: WEEKDAY.format(date) };
  if (at >= dayStart(now, monday + 7)) return { heading: 'Last week', when: WEEKDAY.format(date) };
  const sameYear = date.getFullYear() === now.getFullYear();
  return { heading: (sameYear ? MONTH : MONTH_YEAR).format(date), when: DAY.format(date) };
}

/** The date over an open letter: "Mon 21 December, 18:30", with the year when it is not this one. */
export function fullDate(date: Date, now: Date): string {
  const day = (date.getFullYear() === now.getFullYear() ? LONG_DAY : LONG_DAY_YEAR).format(date);
  return `${SHORT_WEEKDAY.format(date)} ${day}, ${TIME.format(date)}`;
}
