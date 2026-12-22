// The heading on the parchment: To, Cc and Subject, three one-line fields the quill writes in, and
// the card beside the address line that repeats in plain type who the letter is for.
// The fields are never edited by script while the user writes in them: that would break undo and IME.
import { parseRecipients, formatRecipient } from './shared/address';
import type { PaperContent } from './shared/ipc';

export type FieldName = 'to' | 'cc' | 'subject' | 'body';

export interface Heading {
  /** To, Cc, Subject and the body, in Tab order: what `mountEditor` follows. */
  readonly fields: readonly HTMLElement[];
  readonly body: HTMLElement;
  /** What is written, with each run of CR, LF and Tab in a one-line field read as one space. */
  readonly content: () => Omit<PaperContent, 'thread'>;
  /** Lays a paper on the sheet: a script edit of an empty sheet, so undo starts there. */
  readonly set: (content: Omit<PaperContent, 'thread'>) => void;
  readonly isEmpty: () => boolean;
  readonly focus: (field: FieldName) => void;
  /** What Scriptorium read on the To and Cc lines, in one sentence. */
  readonly readAs: () => string;
  /** The address line being written in, while one has the focus. */
  readonly addressField: () => HTMLElement | null;
  /** Whether focus is in a field of the heading or the body. */
  readonly has: (node: Node | null) => boolean;
}

const oneLine = (text: string) => text.replace(/[\r\n\t]+/g, ' ');

export function mountHeading(): Heading {
  const byId = (id: string) => document.getElementById(id)!;
  const to = byId('to');
  const cc = byId('cc');
  const subject = byId('subject');
  const body = byId('editor');
  const ccLine = byId('cc-line');
  const addCc = byId('add-cc');
  const strip = byId('recipients');
  const line = byId('recipients-line');
  const fields = [to, cc, subject, body];

  const shownFields = () => fields.filter((f) => f !== cc || !ccLine.hidden);
  const showCc = (shown: boolean) => {
    ccLine.hidden = !shown;
    addCc.hidden = shown;
  };

  const caretToEnd = (el: HTMLElement, atStart = false) => {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(atStart);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  // ---- the card: what parseRecipients read, a bad token marked by more than colour
  const renderStrip = () => {
    line.replaceChildren('Read as: ');
    const lead = line.childNodes.length;
    const part = (label: string, text: string) => {
      const tokens = parseRecipients(oneLine(text));
      if (tokens.length === 0) return;
      if (line.childNodes.length > lead) line.append(' ');
      if (label === 'Cc') line.append('Cc: ');
      tokens.forEach((t, i) => {
        if (i > 0) line.append(', ');
        if (t.ok) line.append(formatRecipient(t.value));
        else {
          const bad = document.createElement('span');
          bad.className = 'bad';
          bad.textContent = t.raw;
          line.append(bad, ' (not an address)');
        }
      });
      line.append('.');
    };
    part('To', to.textContent ?? '');
    part('Cc', cc.textContent ?? '');
    if (line.childNodes.length === lead) line.append('nobody yet.');
  };
  const addressField = () => [to, cc].find((f) => f === document.activeElement) ?? null;
  const updateStrip = () => {
    strip.hidden = addressField() === null;
    if (!strip.hidden) renderStrip();
  };

  for (const f of [to, cc]) {
    f.addEventListener('focus', updateStrip);
    f.addEventListener('blur', () => setTimeout(updateStrip, 0));
    f.addEventListener('input', updateStrip);
  }

  // ---- moving between the fields: Enter in beforeinput, so the Enter that confirms an IME candidate stays
  for (const f of [to, cc, subject]) {
    f.addEventListener('beforeinput', (e) => {
      // Chromium keeps a pasted line break as a second line, nowrap or not (measured): paste it as one
      // line. execCommand is an edit the browser makes, so undo still has it.
      if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') {
        const pasted = e.data ?? e.dataTransfer?.getData('text/plain') ?? ''; // plaintext-only puts it in data
        if (!/[\r\n\t]/.test(pasted)) return;
        e.preventDefault();
        document.execCommand('insertText', false, oneLine(pasted));
        return;
      }
      if (e.inputType !== 'insertParagraph' && e.inputType !== 'insertLineBreak') return;
      e.preventDefault();
      const order = shownFields();
      const next = order[order.indexOf(f) + 1]!;
      caretToEnd(next, next === body);
    });
    f.addEventListener('keydown', (e) => {
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (e.defaultPrevented) return; // the suggestions took it
      const order = shownFields();
      const next = order[order.indexOf(f) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      e.preventDefault();
      caretToEnd(next, next === body);
    });
  }
  // ArrowUp on the body's first line goes to Subject
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const sel = getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
    const before = document.createRange();
    before.setStart(body, 0);
    before.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
    if (before.toString().includes('\n')) return;
    e.preventDefault();
    caretToEnd(subject);
  });

  addCc.addEventListener('click', () => {
    showCc(true);
    caretToEnd(cc);
  });

  const content = () => ({
    to: oneLine(to.textContent ?? ''),
    cc: oneLine(cc.textContent ?? ''),
    subject: oneLine(subject.textContent ?? ''),
    text: body.textContent ?? '',
  });

  return {
    fields: [to, cc, subject, body],
    body,
    content,
    set: (c) => {
      to.textContent = c.to;
      cc.textContent = c.cc;
      subject.textContent = c.subject;
      body.textContent = c.text;
      showCc(c.cc.trim() !== '');
      updateStrip();
    },
    isEmpty: () => {
      const c = content();
      return !c.to.trim() && !c.cc.trim() && !c.subject.trim() && !c.text.trim();
    },
    focus: (field) => {
      if (field === 'cc') showCc(true);
      const el = field === 'to' ? to : field === 'cc' ? cc : field === 'subject' ? subject : body;
      if (el === body) {
        // the caret on the body's first line, above a quote
        caretToEnd(body, true);
      } else caretToEnd(el);
    },
    readAs: () => {
      const names = (text: string | null) => parseRecipients(oneLine(text ?? '')).flatMap((t) => (t.ok ? [formatRecipient(t.value)] : []));
      const copies = names(cc.textContent);
      return `To: ${names(to.textContent).join(', ')}.${copies.length > 0 ? ` Cc: ${copies.join(', ')}.` : ''}`;
    },
    addressField,
    has: (node) => node !== null && fields.some((f) => f.contains(node)),
  };
}
