// Suggestions beside the address line: people from the mail read in this session, in memory only.
// Never saved, never sent to main.
import type { Correspondent } from './shared/ipc';

const MAX = 5;
const MIN_CHARS = 2;

interface Contact {
  readonly name: string;
  readonly address: string;
  readonly last: number;
}

export interface Contacts {
  /** People seen at `when` (ms): senders, recipients, people written to. */
  readonly add: (people: readonly Correspondent[], when: number) => void;
  /** The account's own address, left out. */
  readonly setOwn: (address: string) => void;
  readonly forget: () => void;
  readonly size: () => number;
}

/** The token the caret is in: from the last comma or semicolon before it to the next one. */
function tokenAt(text: string, caret: number): { start: number; end: number; word: string } {
  const before = text.slice(0, caret);
  const start = Math.max(before.lastIndexOf(','), before.lastIndexOf(';')) + 1;
  const rest = text.slice(caret).search(/[,;]/);
  const end = rest < 0 ? text.length : caret + rest;
  return { start, end, word: text.slice(start, caret).trim() };
}

const matches = (c: Contact, word: string) => {
  const w = word.toLowerCase();
  const name = c.name.toLowerCase();
  return c.address.startsWith(w) || name.startsWith(w) || name.split(/\s+/).some((part) => part.startsWith(w));
};

const shown = (c: Contact) => (c.name && c.name !== c.address ? `${c.name} <${c.address}>` : c.address);

export function mountSuggestions(fields: readonly HTMLElement[], list: HTMLElement): Contacts {
  const contacts = new Map<string, Contact>();
  let own = '';
  let rows: Contact[] = [];
  let chosen = -1;
  let field: HTMLElement | null = null;

  const close = () => {
    rows = [];
    chosen = -1;
    list.hidden = true;
    list.replaceChildren();
    field?.removeAttribute('aria-activedescendant');
  };

  const render = () => {
    list.hidden = rows.length === 0;
    list.replaceChildren(
      ...rows.map((c, i) => {
        const li = document.createElement('li');
        li.id = `suggestion-${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === chosen));
        const name = document.createElement('b');
        name.dir = 'auto';
        name.textContent = c.name || c.address;
        li.append(name);
        if (c.name && c.name !== c.address) {
          const address = document.createElement('span');
          address.textContent = c.address;
          li.append(' ', address);
        }
        li.addEventListener('pointerdown', (e) => {
          e.preventDefault(); // the field keeps its focus
          chosen = i;
          take();
        });
        return li;
      }),
    );
    if (field && chosen >= 0) field.setAttribute('aria-activedescendant', `suggestion-${chosen}`);
    else field?.removeAttribute('aria-activedescendant');
  };

  const caretIn = (f: HTMLElement): number | null => {
    const sel = getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !f.contains(sel.anchorNode)) return null;
    const r = document.createRange();
    r.setStart(f, 0);
    r.setEnd(sel.anchorNode!, sel.anchorOffset);
    return r.toString().length;
  };

  const update = (f: HTMLElement) => {
    field = f;
    const caret = caretIn(f);
    const word = caret === null ? '' : tokenAt(f.textContent ?? '', caret).word;
    if (word.length < MIN_CHARS) return close();
    rows = [...contacts.values()].filter((c) => matches(c, word)).sort((a, b) => b.last - a.last).slice(0, MAX);
    chosen = -1;
    render();
  };

  /** Replaces the token with the chosen row: a script edit, and the field's undo starts again here. */
  const take = () => {
    const f = field;
    const c = rows[chosen];
    if (!f || !c) return;
    const text = f.textContent ?? '';
    const { start, end } = tokenAt(text, caretIn(f) ?? text.length);
    const lead = start > 0 ? ' ' : '';
    const head = `${text.slice(0, start)}${lead}${shown(c)}, `;
    const tail = text.slice(end).replace(/^[,;]\s*/, '');
    f.textContent = head + tail;
    const node = f.firstChild;
    if (node) getSelection()?.collapse(node, head.length);
    close();
    f.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
  };

  for (const f of fields) {
    f.addEventListener('input', (e) => {
      if ((e as InputEvent).isComposing || (e as InputEvent).inputType === 'insertReplacementText') return;
      update(f);
    });
    f.addEventListener('blur', close);
    // capture: before the heading moves between fields on the arrows
    f.addEventListener(
      'keydown',
      (e) => {
        if (e.isComposing || list.hidden || rows.length === 0) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.key === 'ArrowDown') chosen = (chosen + 1) % rows.length;
          else chosen = chosen <= 0 ? rows.length - 1 : chosen - 1;
          render();
        } else if ((e.key === 'Enter' || e.key === 'Tab') && chosen >= 0 && !e.shiftKey) {
          e.preventDefault();
          e.stopImmediatePropagation();
          take();
        } else if (e.key === 'Escape') {
          // closes the list and does nothing else
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      },
      true,
    );
  }

  return {
    add: (people, when) => {
      for (const p of people) {
        const address = p.address.toLowerCase();
        if (!address || address === own) continue;
        const known = contacts.get(address);
        if (known && known.last >= when) continue;
        contacts.set(address, { name: p.name && p.name !== p.address ? p.name : (known?.name ?? ''), address, last: when });
      }
    },
    setOwn: (address) => {
      own = address.toLowerCase();
      contacts.delete(own);
    },
    forget: () => {
      contacts.clear();
      close();
    },
    size: () => contacts.size,
  };
}
