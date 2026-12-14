// The words of the desktop notification for letters that came while the window was hidden.
import type { AccountId, LetterRef, LetterSummary } from '../shared/ipc.ts';

const NAME_MAX = 60;

/**
 * A sender's name is text from a stranger, and Linux notification daemons read markup in the body:
 * no `<`, `>`, `&`, control character or bidi control gets through, and the name is cut at 60 characters.
 * A bidi control could show the name, or the words after it, reversed on a lock screen.
 */
export function plainName(name: string): string {
  return name.replace(/[<>&\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
}

/** Names the newest sender and nothing more: a lock screen shows notifications. Null for no letters. */
export function notificationBody(letters: readonly LetterSummary[]): string | null {
  const newest = [...letters].sort((a, b) => b.uid - a.uid)[0];
  if (!newest) return null;
  const name = plainName(newest.from.name) || plainName(newest.from.address) || 'someone';
  return letters.length === 1 ? `A letter from ${name}.` : `${letters.length} letters. The newest is from ${name}.`;
}

/** The letters each account's watch announced, newest last, so main words a notification from its own copies. */
export interface Announced {
  remember(account: AccountId, letters: readonly LetterSummary[]): void;
  /** Only the letters that this account's watch announced. */
  lettersFor(account: AccountId, refs: readonly LetterRef[]): LetterSummary[];
}

export function createAnnounced(max: number): Announced {
  const letters = new Map<string, LetterSummary>();
  const keyOf = (account: AccountId, ref: LetterRef) => `${account}:${ref.box}:${ref.uidValidity}:${ref.uid}`;
  return {
    remember(account, arrived) {
      for (const letter of arrived) {
        letters.delete(keyOf(account, letter));
        letters.set(keyOf(account, letter), letter);
      }
      for (const key of letters.keys()) if (letters.size > max) letters.delete(key);
    },
    lettersFor: (account, refs) => refs.flatMap((ref) => letters.get(keyOf(account, ref)) ?? []),
  };
}
