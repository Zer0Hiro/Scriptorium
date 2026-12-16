// The cup: full, or spilt over the page until the wet sheet is thrown away. Pure: no DOM and no clock of
// its own, so `src/main/spill.test.ts` runs it. The page acts on what each step returns.

/** What lies on the parchment when the cup is pressed: something else than the draft, an empty draft, or a letter. */
export type PageState = 'away' | 'blank' | 'written';

/** `lost`: the spill took a letter off the page, and it can be taken back until `until`. */
export type Cup =
  | { readonly kind: 'full' }
  | { readonly kind: 'spilt'; readonly lost: boolean; readonly until: number; readonly pressedAt: number };

export const FULL: Cup = { kind: 'full' };
/** How long a spilt letter can be taken back. */
export const WAIT_MS = 8_000;
/** A spill over an empty page loses nothing: the cup is set right after this. */
export const EMPTY_MS = 2_500;
/** A second press sooner than this is the same click twice, and does nothing. */
export const DOUBLE_CLICK_MS = 600;

/**
 * `rock`: refused, the cup stays full. `spill`: the tea runs. `settle`: the wait is over, the cup is set
 * right, and a lost letter is thrown away. `ignore`: nothing.
 */
export interface Step {
  readonly next: Cup;
  readonly effect: 'rock' | 'spill' | 'settle' | 'ignore';
}

/** The cup pressed. */
export function press(cup: Cup, page: PageState, now: number, waitMs = WAIT_MS): Step {
  if (cup.kind === 'spilt') {
    if (now - cup.pressedAt < DOUBLE_CLICK_MS) return { next: cup, effect: 'ignore' };
    return { next: FULL, effect: 'settle' };
  }
  if (page === 'away') return { next: cup, effect: 'rock' };
  const lost = page === 'written';
  return { next: { kind: 'spilt', lost, until: now + (lost ? waitMs : EMPTY_MS), pressedAt: now }, effect: 'spill' };
}

/** The clock reached `now`. */
export function expire(cup: Cup, now: number): Step {
  if (cup.kind === 'spilt' && now >= cup.until) return { next: FULL, effect: 'settle' };
  return { next: cup, effect: 'ignore' };
}

/** Escape, Z or "Take it back": the letter returns. False when there is no letter to return. */
export function takeBack(cup: Cup): { readonly next: Cup; readonly restored: boolean } {
  if (cup.kind === 'spilt' && cup.lost) return { next: FULL, restored: true };
  return { next: cup, restored: false };
}
