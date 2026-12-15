// The wait between pressing the coffer or the brazier and the move. Pure: no DOM and no clock of its own,
// so `src/main/moving.test.ts` runs it. The page acts on what each step returns.
import type { LetterSummary } from './shared/ipc.ts'; // .ts: node --test reads this file too

export type Destination = 'kept' | 'burned';

/** A letter held for a box: the server has not been asked. `pressedAt` is for the double-click rule. */
export interface Held {
  readonly letter: LetterSummary;
  readonly to: Destination;
  readonly until: number;
  readonly pressedAt: number;
}

export type Moving =
  | { readonly kind: 'idle' }
  | ({ readonly kind: 'held' } & Held)
  | { readonly kind: 'going'; readonly letter: LetterSummary; readonly to: Destination }; // main is moving it

export const IDLE: Moving = { kind: 'idle' };
export const WAIT_MS = 5_000;
/** A second press sooner than this is the same click twice, and does nothing. */
export const DOUBLE_CLICK_MS = 600;

/** What a press means. `commit`: send this one now. `hold`: the new letter is held. */
export interface Step {
  readonly next: Moving;
  readonly commit: Held | null;
  readonly hold: Held | null;
}

const nothing = (m: Moving): Step => ({ next: m, commit: null, hold: null });

/** The coffer or the brazier pressed with `letter` on the page (null: no letter to move). */
export function press(m: Moving, letter: LetterSummary | null, to: Destination, now: number, waitMs = WAIT_MS): Step {
  const held = m.kind === 'held' ? m : null;
  if (held && held.to === to && (letter === null || same(letter, held.letter))) {
    if (now - held.pressedAt < DOUBLE_CLICK_MS) return nothing(m);
    return { next: { kind: 'going', letter: held.letter, to }, commit: held, hold: null };
  }
  if (!letter) return nothing(m);
  const hold: Held = { letter, to, until: now + waitMs, pressedAt: now };
  // one letter waits at a time: the one held before goes now
  return { next: { kind: 'held', ...hold }, commit: held, hold };
}

/** The wait is over: the held letter goes. */
export function expire(m: Moving, now: number): Step {
  if (m.kind !== 'held' || now < m.until) return nothing(m);
  const { kind: _, ...held } = m;
  return { next: { kind: 'going', letter: m.letter, to: m.to }, commit: held, hold: null };
}

/** Z, Ctrl+Z or "Take it back": the held letter returns, and nothing was sent. */
export function takeBack(m: Moving): { next: Moving; returned: Held | null } {
  if (m.kind !== 'held') return { next: m, returned: null };
  const { kind: _, ...held } = m;
  return { next: IDLE, returned: held };
}

/** Main answered for `letter`. */
export function settled(m: Moving, letter: LetterSummary): Moving {
  return m.kind === 'going' && same(m.letter, letter) ? IDLE : m;
}

const same = (a: LetterSummary, b: LetterSummary) => a.box === b.box && a.uidValidity === b.uidValidity && a.uid === b.uid;
