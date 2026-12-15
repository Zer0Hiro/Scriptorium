// What kind of mail a letter is, by its list headers alone: a newsletter is a leaflet.
import type { Sort } from '../shared/ipc.ts';

const LIST_PRECEDENCE = new Set(['bulk', 'list', 'junk']);

/** The header lines imapflow gives for `headers: [...]`, unfolded, by lower-case name. Later lines lose. */
function fields(headers: Buffer): Map<string, string> {
  const found = new Map<string, string>();
  const unfolded = headers.toString('latin1').replace(/\r?\n[ \t]+/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!found.has(name)) found.set(name, line.slice(colon + 1).trim());
  }
  return found;
}

/** A leaflet has a non-empty List-Unsubscribe or List-Id, or a Precedence of bulk, list or junk. */
export function sortOf(headers: Buffer | undefined): Sort {
  if (!headers || headers.length === 0) return 'letter';
  const found = fields(headers);
  if (found.get('list-unsubscribe') || found.get('list-id')) return 'leaflet';
  return LIST_PRECEDENCE.has((found.get('precedence') ?? '').toLowerCase()) ? 'leaflet' : 'letter';
}
