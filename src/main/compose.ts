// The one place a letter becomes MIME. Pure: from what the user wrote, the account, an id and a date
// to an envelope and the bytes that are sent, filed in Sent, and kept for every retry.
import MailComposer from 'nodemailer/lib/mail-composer';
import { parseAddress, parseRecipients, type Parsed } from '../shared/address.ts';
import type { MailError, PaperContent, Thread } from '../shared/ipc.ts';

export interface Letter {
  from: Parsed;
  to: Parsed[];
  cc: Parsed[];
  subject: string;
  text: string;
  thread: Thread | null;
}

export const RECIPIENTS_MAX = 50;
export const TEXT_MAX = 500_000;
const SUBJECT_MAX = 255;
export const MESSAGE_ID = /^<[^\s<>@]{1,200}@[^\s<>@]{1,200}>$/;
const REFERENCES_KEPT = 20;

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/u;
const STRONG_CHAR = /\p{L}/u;

const bad = (sentence: string): { ok: false; error: MailError } => ({ ok: false, error: { kind: 'bad-letter', sentence } });

/** Control characters, CR and LF become spaces; trimmed; 255 characters at most. */
export function cleanSubject(subject: string): string {
  return subject.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, SUBJECT_MAX).trim();
}

/** Line ends made `\n`; NUL and the other C0 controls except tab and line feed removed. */
export function cleanText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

/** A thread's ids checked again: only those that pass the strict expression stay. */
export function cleanThread(thread: Thread | null): Thread | null {
  if (!thread) return null;
  const inReplyTo = thread.inReplyTo && MESSAGE_ID.test(thread.inReplyTo) ? thread.inReplyTo : null;
  let references = thread.references.filter((id) => MESSAGE_ID.test(id));
  if (references.length > REFERENCES_KEPT + 1) references = [references[0]!, ...references.slice(-REFERENCES_KEPT)];
  return { kind: thread.kind, inReplyTo, references };
}

/** Parses and checks what the user wrote. The error is the sentence the seal shows. */
export function toLetter(
  content: PaperContent,
  account: { address: string; name: string },
): { ok: true; letter: Letter } | { ok: false; error: MailError } {
  const lines = [
    ['To', parseRecipients(content.to)],
    ['Cc', parseRecipients(content.cc)],
  ] as const;
  for (const [line, tokens] of lines) {
    const wrong = tokens.find((t) => !t.ok);
    if (wrong) return bad(`"${wrong.raw}" is not an email address. Check the ${line} line.`);
  }
  const to = lines[0][1].flatMap((t) => (t.ok ? [t.value] : []));
  const inTo = new Set(to.map((p) => p.address.toLowerCase()));
  const cc = lines[1][1].flatMap((t) => (t.ok && !inTo.has(t.value.address.toLowerCase()) ? [t.value] : []));
  if (to.length === 0) return bad('Write who the letter is for on the To line.');
  if (to.length + cc.length > RECIPIENTS_MAX) return bad(`A letter can go to 50 people at most. This one has ${to.length + cc.length}.`);
  const text = cleanText(content.text);
  if (text.length > TEXT_MAX) return bad('This letter is too long to send.');
  const from = parseAddress(account.address);
  if (!from) return { ok: false, error: { kind: 'unknown', sentence: 'Something went wrong inside Scriptorium.' } };
  return {
    ok: true,
    letter: { from: { name: account.name, address: from }, to, cc, subject: cleanSubject(content.subject), text, thread: cleanThread(content.thread) },
  };
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Each line a div that says which way it runs, by its first strong character, as the editor shows it. */
export function letterHtml(text: string): string {
  let dir: 'ltr' | 'rtl' = 'ltr';
  const lines = text.split('\n').map((line) => {
    if (line === '') return '<div><br></div>';
    const strong = [...line].find((c) => STRONG_CHAR.test(c));
    if (strong) dir = RTL_CHAR.test(strong) ? 'rtl' : 'ltr';
    return `<div dir="${dir}">${escape(line)}</div>`;
  });
  return `<!DOCTYPE html><html><body>${lines.join('')}</body></html>`;
}

/** `<uuid@domain of the account's address>`. It names no machine. */
export function messageIdFor(address: string, uuid: string): string {
  return `<${uuid}@${address.slice(address.lastIndexOf('@') + 1)}>`;
}

/** The message, field by field from a Letter: nothing from the renderer is ever spread into it. */
export async function build(letter: Letter, messageId: string, date: Date): Promise<{ envelope: { from: string; to: string[] }; raw: Buffer }> {
  const person = (p: Parsed) => ({ name: p.name, address: p.address });
  const composer = new MailComposer({
    from: person(letter.from),
    to: letter.to.map(person),
    cc: letter.cc.map(person),
    subject: letter.subject,
    // CRLF here: the composer keeps a bare LF as it is, and the bytes go to Sent unchanged
    text: letter.text.replace(/\n/g, '\r\n'),
    html: letterHtml(letter.text),
    messageId,
    date,
    ...(letter.thread?.inReplyTo ? { inReplyTo: letter.thread.inReplyTo } : {}),
    ...(letter.thread && letter.thread.references.length > 0 ? { references: letter.thread.references } : {}),
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const node = composer.compile();
  const { from, to } = node.getEnvelope();
  return { envelope: { from: from || letter.from.address, to }, raw: await node.build() };
}
