// From a letter on the page to the paper that answers it or sends it on. Pure: no DOM.
import type { Correspondent, LetterBody, LetterSummary, PaperContent } from './shared/ipc.ts'; // .ts: node --test reads this file too
import { cleanName, formatRecipient, parseRecipients } from './shared/address.ts';

export type Answer = 'reply' | 'all' | 'forward';

const QUOTE_MAX = 16_000;
const REFERENCES_KEEP = 20;
const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' });

/** A name or subject from a stranger, on one line. */
const oneLine = (text: string) => text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/**
 * One recipient as a To or Cc line writes it, so that `parseRecipients` reads back exactly this
 * person and no one else. A sender's name can hold commas, quotes and addresses; an address that
 * does not read back as itself is written so that it cannot be read as any address.
 */
function person(p: Correspondent): string {
  const name = cleanName(p.name).replace(/["\\<>]/g, '').trim();
  const text = formatRecipient({ name: name === p.address ? '' : name, address: p.address });
  const back = parseRecipients(text);
  if (back.length === 1 && back[0]!.ok && same(back[0]!.value.address, p.address)) return text;
  return `<${p.address.replace(/[\s<>",;\u0000-\u001f\u007f]/g, '')} (not an address)>`;
}
const line = (people: Correspondent[]) => people.map(person).join(', ');
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** "Re: Friday", never "Re: Re: Friday"; "(no subject)" gives the prefix alone. */
export function prefixed(prefix: 'Re: ' | 'Fwd: ', subject: string): string {
  const s = subject === '(no subject)' ? '' : subject;
  const has = prefix === 'Re: ' ? /^re:/i.test(s) : /^(fwd?|fw):/i.test(s);
  return has ? s : `${prefix}${s}`;
}

/** The letter's own references, then its id: the first and the last 20. */
function references(body: LetterBody): string[] {
  const all = [...body.heading.references, ...(body.heading.messageId ? [body.heading.messageId] : [])];
  return all.length > REFERENCES_KEEP + 1 ? [all[0]!, ...all.slice(-REFERENCES_KEEP)] : all;
}

/** Each line with "> " in front, or ">" when it already starts with ">". Not rewrapped. */
export function quote(text: string): string {
  const cut = text.length > QUOTE_MAX;
  const lines = (cut ? text.slice(0, QUOTE_MAX) : text).split('\n').map((l) => (l.startsWith('>') ? `>${l}` : `> ${l}`));
  if (cut) lines.push('> [...]');
  return lines.join('\n');
}

/**
 * The paper for a reply, a reply to all, or a forward. `text` is the letter as the page showed it;
 * `own` is the account's address, left out of the recipients.
 */
export function answer(kind: Answer, letter: LetterSummary, body: LetterBody, text: string, own: string): PaperContent {
  const { heading } = body;
  const notOwn = (p: Correspondent) => !same(p.address, own);
  const date = DATE.format(new Date(letter.date));
  if (kind === 'forward') {
    const block = [
      '---------- Forwarded letter ----------',
      `From: ${person(letter.from)}`,
      `Date: ${date}`,
      `Subject: ${oneLine(letter.subject)}`,
      `To: ${line(heading.to)}`,
      '',
      text,
    ].join('\n');
    return {
      to: '',
      cc: '',
      subject: prefixed('Fwd: ', oneLine(letter.subject)),
      text: `\n\n${block}`,
      thread: { kind: 'forward', inReplyTo: null, references: references(body) },
    };
  }
  const replyTo = heading.replyTo.length > 0 ? heading.replyTo : [letter.from];
  const to = kind === 'all' ? dedupe([...replyTo, ...heading.to.filter(notOwn)]) : replyTo;
  const inTo = new Set(to.map((p) => p.address.toLowerCase()));
  const cc = kind === 'all' ? dedupe(heading.cc.filter((p) => notOwn(p) && !inTo.has(p.address.toLowerCase()))) : [];
  return {
    to: line(to),
    cc: line(cc),
    subject: prefixed('Re: ', oneLine(letter.subject)),
    text: `\n\nOn ${date}, ${cleanName(letter.from.name) || letter.from.address} wrote:\n${quote(text)}`,
    thread: { kind: 'reply', inReplyTo: heading.messageId, references: references(body) },
  };
}

/** "Reply to all" shows only when the letter went to someone besides the user and the sender. */
export function hasOthers(letter: LetterSummary, body: LetterBody, own: string): boolean {
  return [...body.heading.to, ...body.heading.cc].some((p) => !same(p.address, own) && !same(p.address, letter.from.address));
}

function dedupe(people: Correspondent[]): Correspondent[] {
  const seen = new Set<string>();
  return people.filter((p) => {
    const k = p.address.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
