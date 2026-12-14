// The watch: one IMAP connection per account that idles on the inbox and announces new letters.
// No electron import: the clock, the online test and the listener are passed in, like the outbox's.

/** Every UID below `next` has been handed out. */
export interface Mark {
  uidValidity: string;
  next: number;
}

/** Pure. The UIDs nobody has had yet, oldest first, and the mark after them. */
export function claim(mark: Mark, uidValidity: string, uids: readonly number[]): { mark: Mark; fresh: number[] } {
  if (uidValidity !== mark.uidValidity) return { mark, fresh: [] };
  const fresh = [...new Set(uids)].filter((uid) => Number.isInteger(uid) && uid >= mark.next).sort((a, b) => a - b);
  const last = fresh.at(-1);
  return { mark: last === undefined ? mark : { uidValidity, next: last + 1 }, fresh };
}
