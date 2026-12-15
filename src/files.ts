// The files of a letter that is read: one row each, saved with one click into the Downloads folder.
// Main names the file and decides whether it may be opened. The page only asks, by part number.
import { key } from './courier';
import type { Attachment, LetterSummary, MailError, RequestId, Result, Saved } from './shared/ipc';
import type { SoundName } from './sound';

/** One file's row. Kept for the session with the letter's body, so a saved file shows as saved when the user comes back. */
export type FileRow =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving'; readonly request: RequestId }
  | { readonly kind: 'saved'; readonly saved: Saved }
  | { readonly kind: 'failed'; readonly error: MailError };

export interface FilesHost {
  readonly save: (letter: LetterSummary, part: string, request: RequestId) => Promise<Result<Saved>>;
  readonly cancel: (request: RequestId) => void;
  readonly open: (saved: Saved) => Promise<Result<null>>;
  readonly show: (saved: Saved) => Promise<Result<null>>;
  readonly say: (text: string) => void;
  readonly play: (name: SoundName) => void;
  readonly failed: () => void;
}

export interface Files {
  /** The section after the body: a row per file and "Save all". Null when the letter has no file. */
  readonly section: (letter: LetterSummary, attachments: readonly Attachment[]) => HTMLElement | null;
  readonly row: (letter: LetterSummary, part: string) => FileRow;
  readonly save: (letter: LetterSummary, part: string, name: string) => Promise<void>;
  /** Called on every change of a row. Returns the way to stop listening. */
  readonly listen: (run: () => void) => () => void;
  /** "Saved in Downloads." or "Saved in Downloads as report (2).pdf.", as the row says it. */
  readonly savedWords: (saved: Saved, asked: string) => string;
  readonly forget: () => void;
  readonly dev: { readonly saved: () => { id: string; name: string; opens: boolean; program: boolean }[] };
}

const PROGRAM = 'This is a program or a script. Scriptorium saved it and will not open it.';

export function size(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}
const bdi = (text: string) => {
  const b = el('bdi');
  b.textContent = text;
  return b;
};
const button = (text: string, run: () => void) => {
  const b = el('button', '', text);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
};

export function mountFiles(host: FilesHost): Files {
  const rows = new Map<string, FileRow>();
  const listeners = new Set<() => void>();
  const rowKey = (letter: LetterSummary, part: string) => `${key(letter)}#${part}`;
  const set = (k: string, row: FileRow) => {
    rows.set(k, row);
    for (const run of [...listeners]) run();
  };
  const row = (letter: LetterSummary, part: string): FileRow => rows.get(rowKey(letter, part)) ?? { kind: 'idle' };
  const savedWords = (saved: Saved, asked: string) =>
    saved.name === asked ? `Saved in ${saved.folder}.` : `Saved in ${saved.folder} as ${saved.name}.`;

  /** Starts a save and resolves when it has ended. The row changes at once; nothing waits on it but "Save all". */
  async function save(letter: LetterSummary, part: string, name: string) {
    const k = rowKey(letter, part);
    const now = rows.get(k);
    if (now?.kind === 'saving' || now?.kind === 'saved') return;
    const request = crypto.randomUUID() as RequestId;
    set(k, { kind: 'saving', request });
    host.play('letter-pick');
    const result = await host.save(letter, part, request);
    if (!result.ok && result.error.kind === 'cancelled') {
      set(k, { kind: 'idle' });
      return;
    }
    if (!result.ok) {
      set(k, { kind: 'failed', error: result.error });
      host.say(result.error.sentence);
      host.failed();
      return;
    }
    const saved = result.value;
    set(k, { kind: 'saved', saved });
    const where = saved.name === name ? `Saved ${name} in ${saved.folder}.` : `Saved ${name} in ${saved.folder} as ${saved.name}.`;
    host.say(saved.program ? `${where} ${PROGRAM}` : where);
  }

  const afterOpening = (result: Result<null>) => {
    if (result.ok) return;
    host.say(result.error.sentence);
    host.failed();
  };

  /** The row's own elements for its state. */
  function rowContent(letter: LetterSummary, file: Attachment): (Node | string)[] {
    const state = row(letter, file.part);
    switch (state.kind) {
      case 'idle': {
        const b = el('button', 'file', bdi(file.name), ` (${size(file.bytes)})`);
        b.type = 'button';
        b.setAttribute('aria-label', `Save ${file.name}, ${size(file.bytes)}`);
        b.addEventListener('click', () => void save(letter, file.part, file.name));
        return [b];
      }
      case 'saving':
        return [el('span', 'file', 'Saving ', bdi(file.name), '.'), ' ', button('Stop', () => host.cancel(state.request))];
      case 'saved': {
        const { saved } = state;
        const name = el('span', 'file', bdi(saved.name));
        const show = button('Show in folder', () => void host.show(saved).then(afterOpening));
        if (saved.program) return [name, ` ${PROGRAM} `, show];
        const parts: (Node | string)[] = [name, ` ${savedWords(saved, file.name)} `];
        if (saved.opens) parts.push(button('Open', () => void host.open(saved).then(afterOpening)), ' ');
        parts.push(show);
        return parts;
      }
      case 'failed':
        return [el('span', 'file', bdi(file.name)), ' ', el('span', 'error', state.error.sentence), ' ', button('Try again', () => void save(letter, file.part, file.name))];
    }
  }

  function section(letter: LetterSummary, attachments: readonly Attachment[]): HTMLElement | null {
    if (attachments.length === 0) return null;
    const list = el('ul');
    const items = attachments.map((file) => {
      const li = el('li');
      li.dataset['part'] = file.part;
      list.append(li);
      return { li, file, state: '' };
    });
    const all = button(`Save all ${attachments.length}`, () => {
      void (async () => {
        for (const file of attachments) if (row(letter, file.part).kind === 'idle') await save(letter, file.part, file.name);
      })();
    });
    all.hidden = attachments.length < 2;
    const place = el('section', 'files', el('p', 'aside', 'With this letter:'), list, all);
    place.setAttribute('aria-label', 'Files with this letter');

    const render = () => {
      for (const item of items) {
        const state = row(letter, item.file.part);
        const signature = state.kind === 'saving' ? `saving:${state.request}` : state.kind;
        if (signature === item.state) continue;
        item.state = signature;
        // a row that held the focus gives it to its first button, so the keyboard stays on it
        const hadFocus = item.li.contains(document.activeElement);
        item.li.replaceChildren(...rowContent(letter, item.file));
        if (hadFocus) item.li.querySelector<HTMLElement>('button')?.focus();
      }
      all.disabled = items.every((i) => row(letter, i.file.part).kind !== 'idle');
    };
    const stop = listen(() => {
      if (!place.isConnected) return stop();
      render();
    });
    render();
    return place;
  }

  function listen(run: () => void) {
    listeners.add(run);
    return () => void listeners.delete(run);
  }

  return {
    section,
    row,
    save,
    listen,
    savedWords,
    forget: () => {
      for (const state of rows.values()) if (state.kind === 'saving') host.cancel(state.request);
      rows.clear();
    },
    dev: {
      saved: () =>
        [...rows.values()].flatMap((r) => (r.kind === 'saved' ? [{ id: r.saved.id, name: r.saved.name, opens: r.saved.opens, program: r.saved.program }] : [])),
    },
  };
}
