// What an email address is, and how long a letter's fields may be, for the renderer and for main at
// the boundary. The one module in src/shared with code that runs: a rule about a letter must not
// exist twice. No imports.

/** `address` is ASCII, with its domain in lower case. */
export interface Parsed {
  name: string;
  address: string;
}
export type Token = { ok: true; value: Parsed; raw: string } | { ok: false; raw: string };

const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[a-z0-9-]{1,63}$/;
/** Characters that would make `new URL` read a port, a path or a user, or that no domain holds. */
const NOT_IN_DOMAIN = /[\s/\\:?#@[\]%<>"(),;]/;
const CONTROL = /[\u0000-\u001f\u007f]/g;
const NAME_MAX = 100;
const ADDRESS_MAX = 254;

/** The domain in ASCII and lower case, or null when it is not a domain mail can go to. */
function asciiDomain(domain: string): string | null {
  if (domain === '' || NOT_IN_DOMAIN.test(domain)) return null;
  let host: string;
  try {
    host = new URL(`http://${domain}`).hostname;
  } catch {
    return null;
  }
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2) return null;
  if (!labels.every((l) => LABEL.test(l))) return null;
  if (/^\d+$/.test(labels.at(-1)!)) return null;
  return host;
}

/** `local@domain`, checked, with the domain converted; null when it is not an address. */
export function parseAddress(text: string): string | null {
  const at = text.lastIndexOf('@');
  if (at < 1) return null;
  const local = text.slice(0, at);
  const domain = asciiDomain(text.slice(at + 1));
  if (local.length > 64 || !LOCAL.test(local) || !domain) return null;
  const address = `${local}@${domain}`;
  return address.length <= ADDRESS_MAX ? address : null;
}

/** A display name with its quotes and control characters gone, at most 100 characters. */
export function cleanName(name: string): string {
  let n = name.replace(CONTROL, ' ').trim();
  if (n.length >= 2 && n.startsWith('"') && n.endsWith('"')) n = n.slice(1, -1).replace(/\\(.)/g, '$1').trim();
  return n.replace(/\s+/g, ' ').slice(0, NAME_MAX).trim();
}

/** `address` or `name <address>`. */
function parseToken(raw: string): Token {
  const angled = /^(.*)<([^<>]*)>$/s.exec(raw);
  const address = parseAddress((angled ? angled[2]! : raw).trim());
  if (!address) return { ok: false, raw };
  const name = angled ? cleanName(angled[1]!) : '';
  if (angled && /[<>]/.test(angled[1]!)) return { ok: false, raw };
  return { ok: true, value: { name, address }, raw };
}

/**
 * Splits a To or Cc line on commas and semicolons outside quotes and angle brackets. Empty pieces
 * are skipped, and the same address twice counts once.
 */
export function parseRecipients(line: string): Token[] {
  const pieces: string[] = [];
  let piece = '';
  let quoted = false;
  let angled = false;
  for (const c of line.replace(/[\r\n\t]+/g, ' ')) {
    if (c === '"' && !angled) quoted = !quoted;
    else if (c === '<' && !quoted) angled = true;
    else if (c === '>' && !quoted) angled = false;
    if ((c === ',' || c === ';') && !quoted && !angled) {
      pieces.push(piece);
      piece = '';
    } else piece += c;
  }
  pieces.push(piece);
  const seen = new Set<string>();
  const tokens: Token[] = [];
  for (const p of pieces) {
    const raw = p.trim();
    if (!raw) continue;
    const token = parseToken(raw);
    if (token.ok) {
      const key = token.value.address.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
    }
    tokens.push(token);
  }
  return tokens;
}

/** "David Levy <david@example.com>", or the address alone. */
export function formatRecipient(p: Parsed): string {
  if (!p.name) return p.address;
  return /[",;<>@]/.test(p.name) ? `"${p.name.replace(/(["\\])/g, '\\$1')}" <${p.address}>` : `${p.name} <${p.address}>`;
}

export const RECIPIENTS_MAX = 50;

/** The longest To or Cc line, subject and text a paper may hold, and the most ids in its thread. */
export const PAPER_MAX = { line: 4_000, subject: 255, text: 500_000, references: 30 } as const;
/** What one letter carries in files. The page refuses a file before it reads it, and main again. */
export const ENCLOSURES_MAX = { bytes: 20_000_000, files: 20 } as const;

/**
 * The To and Cc lines as the seal reads them, in both processes: the recipients, or the sentence
 * the seal shows and the line at fault. An address in To is not repeated in Cc.
 */
export function checkRecipients(
  toLine: string,
  ccLine: string,
): { ok: true; to: Parsed[]; cc: Parsed[] } | { ok: false; sentence: string; line: 'to' | 'cc' } {
  const lines = [
    ['to', 'To', parseRecipients(toLine)],
    ['cc', 'Cc', parseRecipients(ccLine)],
  ] as const;
  for (const [line, name, tokens] of lines) {
    const wrong = tokens.find((t) => !t.ok);
    if (wrong) return { ok: false, sentence: `"${wrong.raw}" is not an email address. Check the ${name} line.`, line };
  }
  const to = lines[0][2].flatMap((t) => (t.ok ? [t.value] : []));
  const inTo = new Set(to.map((p) => p.address.toLowerCase()));
  const cc = lines[1][2].flatMap((t) => (t.ok && !inTo.has(t.value.address.toLowerCase()) ? [t.value] : []));
  if (to.length === 0) return { ok: false, sentence: 'Write who the letter is for on the To line.', line: 'to' };
  if (to.length + cc.length > RECIPIENTS_MAX) {
    return { ok: false, sentence: `A letter can go to 50 people at most. This one has ${to.length + cc.length}.`, line: 'to' };
  }
  return { ok: true, to, cc };
}
