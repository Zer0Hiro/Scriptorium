// Whether a letter's remote pictures look like more than pictures. Remote pictures are fetched as the
// letter opens, unless this finds a reason not to: then the letter offers them and says why.
// No DOM, so Node runs it.
import type { Correspondent } from './shared/ipc.ts'; // .ts: node --test reads this file too

const ADDRESS = /[a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;

function isIp(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[');
}

/** The forms an address takes when a sender writes it into a link to know who opened the letter. */
function forms(own: string): string[] {
  const a = own.trim().toLowerCase();
  if (!a.includes('@')) return [];
  const out = [a, encodeURIComponent(a).toLowerCase()];
  try {
    const b64 = btoa(a);
    out.push(b64.toLowerCase(), b64.replace(/=+$/, '').toLowerCase());
  } catch {
    // an address outside Latin-1 has no base64 form that a sender would write
  }
  return out;
}

/** The sentence that says why these pictures are not fetched by themselves, or null when nothing looks wrong. */
export function suspicion(urls: readonly string[], from: Correspondent, own: string): string | null {
  for (const u of urls) {
    let host: string;
    try {
      host = new URL(u).hostname;
    } catch {
      continue;
    }
    if (isIp(host)) return 'Its pictures are kept at a bare internet address, not on a named server.';
  }
  const mine = forms(own);
  if (mine.length > 0 && urls.some((u) => mine.some((m) => u.toLowerCase().includes(m))))
    return 'Its picture addresses carry your own email address, so fetching them tells the sender that you opened it.';
  const fromDomain = from.address.split('@')[1]?.toLowerCase() ?? '';
  for (const m of from.name.matchAll(ADDRESS)) {
    if (m[1]!.toLowerCase() !== fromDomain) return `The sender's name shows the address ${m[0]}, but the letter came from ${from.address}.`;
  }
  return null;
}
