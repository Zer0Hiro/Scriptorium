// The courier: between "main says a letter arrived" and "the letter is in the inbox the user sees".
// Pure, no DOM, so node --test runs it. Step 6 rewrites this module and nothing else.
import type { LetterRef, LetterSummary } from './shared/ipc.ts'; // .ts: node --test reads this file too

export type Carrier = 'courier'; // step 6 adds 'messenger' and 'leaflets'
export type Manner = 'knock' | 'slip' | 'place' | 'silent' | 'away';
/** `at`: when the page heard of it. */
export interface Arrival {
  letter: LetterSummary;
  fresh: boolean;
  at: number;
}
export interface Desk {
  /** document.hidden */
  hidden: boolean;
  /** the candle burns */
  candle: boolean;
  /** time of the last keydown anywhere in the window */
  lastKey: number;
  /** time of the last 'knock' delivery */
  lastKnock: number;
}
/** `letters` newest first. `fresh`: any of them came in the last few minutes. */
export interface Delivery {
  letters: LetterSummary[];
  carrier: Carrier;
  manner: Manner;
  fresh: boolean;
}

/** A pause in typing this long is the moment to deliver. */
export const PAUSE_MS = 2_000;
/** A writer who never pauses gets the letter laid down after this long. */
export const LONGEST_WAIT_MS = 30_000;
/** One knock in this long at most. */
export const KNOCK_GAP_MS = 2 * 60_000;

/** What to deliver now, and when to ask again (a time, like `now`) if something waits. */
export function plan(waiting: readonly Arrival[], desk: Desk, now: number): { deliver: Delivery | null; again: number | null } {
  if (waiting.length === 0) return { deliver: null, again: null };
  const letters = waiting.map((a) => a.letter).sort((a, b) => b.uid - a.uid);
  const fresh = waiting.some((a) => a.fresh);
  const go = (manner: Manner) => ({ deliver: { letters, carrier: 'courier' as const, manner, fresh }, again: null });
  if (desk.hidden) return go('away');
  if (desk.candle) return go('silent');
  if (letters.every((l) => l.seen)) return go('silent');
  const oldest = Math.min(...waiting.map((a) => a.at));
  const typing = now - desk.lastKey < PAUSE_MS;
  if (typing && now - oldest < LONGEST_WAIT_MS) return { deliver: null, again: Math.min(desk.lastKey + PAUSE_MS, oldest + LONGEST_WAIT_MS) };
  if (!fresh || typing) return go('place');
  if (now - desk.lastKnock < KNOCK_GAP_MS) return go('slip');
  return go('knock');
}

/** An inbox fetch is the truth: what it holds no longer waits. */
export function dropHeld(waiting: readonly Arrival[], held: readonly LetterRef[]): Arrival[] {
  const keys = new Set(held.map(key));
  return waiting.filter((a) => !keys.has(key(a.letter)));
}

/** A letter's identity on the page: the same letter twice has the same key. */
export const key = (ref: LetterRef) => `${ref.box}:${ref.uidValidity}:${ref.uid}`;

/** The status line at the moment of delivery. Null for the deliveries that say nothing. */
export function sentence(delivery: Delivery): string | null {
  const { letters, manner, fresh } = delivery;
  const newest = letters[0];
  if (!newest || manner === 'silent' || manner === 'away') return null;
  const name = newest.from.name || newest.from.address;
  if (manner === 'place' && !fresh) {
    return letters.length === 1
      ? `A letter from ${name} came while Scriptorium was not connected.`
      : `${letters.length} letters came while Scriptorium was not connected.`;
  }
  return letters.length === 1 ? `A letter from ${name}.` : `${letters.length} letters have come. The newest is from ${name}.`;
}

/** What the status line says when the quiet time ends or the window shows again. Null for none. */
export function cameWhile(count: number, while_: 'quiet' | 'hidden'): string | null {
  if (count === 0) return null;
  const letters = count === 1 ? 'A letter' : `${count} letters`;
  return while_ === 'quiet' ? `${letters} came during the quiet time.` : `${letters} came while the window was hidden.`;
}
