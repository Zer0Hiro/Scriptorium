// The courier: between "main says a letter arrived" and "the letter is in the inbox the user sees".
// It comes at rounds, a messenger brings an important sender's letter at once, and newsletters slide
// in as leaflets. Pure, no DOM, so node --test runs it.
import type { LetterRef, LetterSummary } from './shared/ipc.ts'; // .ts: node --test reads this file too

export type Carrier = 'messenger' | 'courier' | 'leaflets';
export type Manner = 'knock' | 'slip' | 'slide' | 'place' | 'silent' | 'away';
/** `at`: when the page heard of it. `important`: its sender is on the user's list. */
export interface Arrival {
  letter: LetterSummary;
  important: boolean;
  fresh: boolean;
  at: number;
}
/** The hours of the rounds (local wall clock), a round every so many milliseconds, or one round at a fixed time (the dev hook's). */
export type Schedule = readonly number[] | { readonly every: number } | { readonly at: number };
export interface Desk {
  /** document.hidden */
  hidden: boolean;
  /** the candle burns */
  candle: boolean;
  /** time of the last keydown anywhere in the window */
  lastKey: number;
  /** time of the last knock, the courier's or the messenger's */
  lastKnock: number;
  /** null: "as letters come" */
  rounds: Schedule | null;
  /** The time of the last round that was made. */
  roundDone: number;
  /** The user asked for the mail: F5, or "Call the courier now". */
  asked: boolean;
  /** The first fetch of this launch. */
  launch: boolean;
  /** When what is due now first became due, or null. The caller keeps it. */
  dueSince: number | null;
}
/** `letters` newest first. `fresh`: any came in the last few minutes. `round`: the open round it makes. */
export interface Delivery {
  letters: LetterSummary[];
  carrier: Carrier;
  manner: Manner;
  fresh: boolean;
  round: number | null;
}
/** Every UID below `next` is delivered, and so are those in `early`. */
export interface Delivered {
  uidValidity: string;
  next: number;
  early: number[];
  roundDone: number;
}

/** A pause in typing this long is the moment to deliver. */
export const PAUSE_MS = 2_000;
/** A writer who never pauses gets the letters laid down after this long. */
export const LONGEST_WAIT_MS = 30_000;
/** As letters come: one knock in this long at most. */
export const KNOCK_GAP_MS = 2 * 60_000;
const EARLY_MAX = 200;

/** The round times of the day `now` falls on, and of the days either side, ascending. */
function roundTimes(rounds: Schedule, now: number): number[] {
  if (!Array.isArray(rounds)) {
    const r = rounds as { every: number } | { at: number };
    if ('at' in r) return [r.at];
    const base = Math.floor(now / r.every) * r.every;
    return [base - r.every, base, base + r.every];
  }
  const day = new Date(now);
  const times: number[] = [];
  for (const offset of [-1, 0, 1]) {
    for (const hour of [...(rounds as readonly number[])].sort((a, b) => a - b)) {
      times.push(new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, hour).getTime());
    }
  }
  return times;
}

/** The latest round at or before `now`, or -Infinity. */
export function lastRound(rounds: Schedule, now: number): number {
  return roundTimes(rounds, now).reduce((last, t) => (t <= now ? t : last), -Infinity);
}

/** The first round after `now`, or null. */
export function nextRound(rounds: Schedule, now: number): number | null {
  return roundTimes(rounds, now).find((t) => t > now) ?? null;
}

/** The open round: one that has passed and was not made yet. */
const openRound = (desk: Desk, now: number): number | null => {
  if (!desk.rounds) return null;
  const last = lastRound(desk.rounds, now);
  return last > desk.roundDone ? last : null;
};

/** Which of the waiting may come in now. */
export function due(waiting: readonly Arrival[], desk: Desk, now: number): Arrival[] {
  if (desk.asked) return [...waiting];
  if (desk.candle) return [];
  if (desk.rounds === null || openRound(desk, now) !== null) return [...waiting];
  return waiting.filter((a) => a.important);
}

function carrierOf(arrivals: readonly Arrival[]): Carrier {
  if (arrivals.some((a) => a.important)) return 'messenger';
  return arrivals.some((a) => a.letter.sort === 'letter') ? 'courier' : 'leaflets';
}

/**
 * What to deliver now, and when to ask again (a time, like `now`) if something waits. `done` is a
 * round to mark made though nothing came with it, so a letter that comes after it waits for the next.
 */
export function plan(
  waiting: readonly Arrival[],
  desk: Desk,
  now: number,
): { deliver: Delivery | null; again: number | null; done: number | null } {
  const open = openRound(desk, now);
  const coming = due(waiting, desk, now);
  const rest = waiting.length - coming.length;
  const nextTime = rest > 0 && !desk.candle && desk.rounds ? nextRound(desk.rounds, now) : null;
  if (coming.length === 0) return { deliver: null, again: nextTime, done: desk.candle ? null : open };

  const letters = coming.map((a) => a.letter).sort((a, b) => b.uid - a.uid);
  const carrier = carrierOf(coming);
  const fresh = coming.some((a) => a.fresh);
  const go = (manner: Manner) => ({ deliver: { letters, carrier, manner, fresh, round: open }, again: nextTime, done: null });

  if (desk.launch) return go('silent');
  if (desk.hidden) return go('away');
  if (letters.every((l) => l.seen)) return go('silent');
  if (desk.asked) return go('place');
  const since = desk.dueSince ?? now;
  const typing = now - desk.lastKey < PAUSE_MS;
  if (typing && now - since < LONGEST_WAIT_MS) {
    return { deliver: null, again: Math.min(desk.lastKey + PAUSE_MS, since + LONGEST_WAIT_MS), done: null };
  }
  if (typing) return go('place');
  if (carrier === 'leaflets') return go('slide');
  if (carrier === 'messenger') return go(coming.some((a) => a.important && a.fresh) ? 'knock' : 'place');
  if (open !== null) return go('knock');
  if (!fresh) return go('place');
  if (now - desk.lastKnock < KNOCK_GAP_MS) return go('slip');
  return go('knock');
}

/** Which fetched letters are delivered already, and which wait. With no mark for this mailbox, all are. */
export function sortFetched(
  letters: readonly LetterSummary[],
  delivered: Delivered | null,
): { shown: LetterSummary[]; held: LetterSummary[] } {
  if (!delivered) return { shown: [...letters], held: [] };
  const shown: LetterSummary[] = [];
  const held: LetterSummary[] = [];
  for (const l of letters) {
    const isDelivered = l.uidValidity !== delivered.uidValidity || l.uid < delivered.next || delivered.early.includes(l.uid);
    (isDelivered ? shown : held).push(l);
  }
  return { shown, held };
}

/**
 * Whether a fetched page shows that a waiting letter left the server: the page covered its UID and
 * does not hold it. The newest page covers every UID from its lowest up; an older page stops at its highest.
 */
export function leftServer(page: readonly LetterRef[], newest: boolean): (letter: LetterRef) => boolean {
  if (page.length === 0) return () => false;
  const lowest = Math.min(...page.map((l) => l.uid));
  const highest = newest ? Infinity : Math.max(...page.map((l) => l.uid));
  const there = new Set(page.map(key));
  return (letter) => letter.uid >= lowest && letter.uid <= highest && !there.has(key(letter));
}

/**
 * The mark after a delivery. Everything below the lowest UID that still waits is delivered, so
 * `next` moves up to it; delivered UIDs above it are `early` until `next` passes them.
 */
export function markAfter(mark: Delivered, delivered: readonly number[], stillWaiting: readonly number[]): Delivered {
  const all = [...mark.early, ...delivered].filter((uid) => uid >= mark.next);
  const top = all.length > 0 ? Math.max(...all) + 1 : mark.next;
  const lowest = stillWaiting.length > 0 ? Math.min(...stillWaiting) : Infinity;
  const next = Math.max(mark.next, Math.min(top, lowest));
  const early = [...new Set(all.filter((uid) => uid >= next))].sort((a, b) => a - b).slice(-EARLY_MAX);
  return { ...mark, next, early };
}

/** What a letter shows as in the pile: an important sender's is ribboned, a newsletter a leaflet. */
export type PileKind = 'letter' | 'ribboned' | 'leaflet';
export const pileKind = (letter: LetterSummary, important: boolean): PileKind =>
  important ? 'ribboned' : letter.sort === 'leaflet' ? 'leaflet' : 'letter';

/** A letter's identity on the page: the same letter twice has the same key. */
export const key = (ref: LetterRef) => `${ref.box}:${ref.uidValidity}:${ref.uid}`;

const nameOf = (l: LetterSummary) => l.from.name || l.from.address;
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** The status line at the moment of delivery. `asked`: the user called the courier in. Null for none. */
export function sentence(delivery: Delivery, asked: boolean): string | null {
  const { letters, manner, fresh, carrier, round } = delivery;
  const newest = letters[0];
  if (!newest || manner === 'silent' || manner === 'away') return null;
  const many = letters.length > 1;
  if (asked) {
    return many ? `${letters.length} letters were waiting at the door.` : `A letter from ${nameOf(newest)} was waiting at the door.`;
  }
  if (carrier === 'leaflets') {
    return many ? `${letters.length} leaflets came under the door.` : `A leaflet from ${nameOf(newest)} came under the door.`;
  }
  if (carrier === 'messenger') {
    if (manner === 'place' && !fresh) {
      return many
        ? `A messenger came with ${letters.length} letters while Scriptorium was not connected.`
        : `A messenger came with a letter from ${nameOf(newest)} while Scriptorium was not connected.`;
    }
    return many
      ? `A messenger has come with ${letters.length} letters. The newest is from ${nameOf(newest)}.`
      : `A messenger has come with a letter from ${nameOf(newest)}.`;
  }
  if (round !== null) {
    const real = letters.filter((l) => l.sort === 'letter');
    const leaflets = letters.length - real.length;
    const newestLetter = real[0] ?? newest;
    if (leaflets > 0) {
      return `The courier has come with ${count(real.length, 'a letter', 'letters')} and ${count(leaflets, 'a leaflet', 'leaflets')}. The newest letter is from ${nameOf(newestLetter)}.`;
    }
    return many
      ? `The courier has come with ${letters.length} letters. The newest is from ${nameOf(newest)}.`
      : `The courier has come with a letter from ${nameOf(newest)}.`;
  }
  if (manner === 'place' && !fresh) {
    return many
      ? `${letters.length} letters came while Scriptorium was not connected.`
      : `A letter from ${nameOf(newest)} came while Scriptorium was not connected.`;
  }
  return many ? `${letters.length} letters have come. The newest is from ${nameOf(newest)}.` : `A letter from ${nameOf(newest)}.`;
}

/** What the status line says when the window shows again after letters came hidden. Null for none. */
export function cameWhileHidden(count: number): string | null {
  if (count === 0) return null;
  return `${count === 1 ? 'A letter' : `${count} letters`} came while the window was hidden.`;
}
