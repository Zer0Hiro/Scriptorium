// The files of a letter that is read: one row each, saved with one click into the Downloads folder.
// Main names the file and decides whether it may be opened. The page only asks, by part number.
import { key } from './courier';
import { icon, type IconName } from './icons';
import { nameElement, spokenName, withSpokenName } from './names';
import { button, el } from './parts';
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
  /** The section under the letter's header: a row per file and "Save all". Null when the letter has no file. */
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

/** A file's tag: its icon, its name over a line of small print, and what can be done with it. */
const tagOf = (picture: IconName, name: string, note: string, ...acts: HTMLElement[]): Node[] => {
  const parts: Node[] = [icon(picture), el('span', 'named', nameElement(name), el('small', '', note))];
  if (acts.length > 0) parts.push(el('span', 'acts', ...acts));
  return parts;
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
    saved.name === asked ? `Saved in ${saved.folder}.` : `Saved in ${saved.folder} as ${spokenName(saved.name)}.`;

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
      host.say(withSpokenName(result.error.sentence, name));
      host.failed();
      return;
    }
    const saved = result.value;
    set(k, { kind: 'saved', saved });
    const said = spokenName(name);
    const where = saved.name === name ? `Saved ${said} in ${saved.folder}.` : `Saved ${said} in ${saved.folder} as ${spokenName(saved.name)}.`;
    host.say(saved.program ? `${where} ${PROGRAM}` : where);
  }

  const afterOpening = (saved: Saved) => (result: Result<null>) => {
    if (result.ok) return;
    host.say(withSpokenName(result.error.sentence, saved.name));
    host.failed();
  };

  /** The tag's own elements for its state. An idle tag is one button, so all of it can be pressed. */
  function rowContent(letter: LetterSummary, file: Attachment): Node[] {
    const state = row(letter, file.part);
    switch (state.kind) {
      case 'idle': {
        const b = button('save', '', () => void save(letter, file.part, file.name));
        b.replaceChildren(...tagOf('file', file.name, size(file.bytes), el('span', 'act', icon('save'), 'Save')));
        b.setAttribute('aria-label', `Save ${file.name}, ${size(file.bytes)}`);
        return [b];
      }
      case 'saving':
        return tagOf('file', file.name, 'Saving.', button('act', 'Stop', () => host.cancel(state.request)));
      case 'saved': {
        const { saved } = state;
        const show = button('act', 'Show in folder', () => void host.show(saved).then(afterOpening(saved)));
        if (saved.program) return tagOf('warn', saved.name, PROGRAM, show);
        const open = button('act', 'Open', () => void host.open(saved).then(afterOpening(saved)));
        return tagOf('check', saved.name, `Saved in ${saved.folder}`, ...(saved.opens ? [open] : []), show);
      }
      case 'failed':
        return tagOf('warn', file.name, withSpokenName(state.error.sentence, file.name), button('act', 'Try again', () => void save(letter, file.part, file.name)));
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
    const all = button('ink', `Save all ${attachments.length}`, () => {
      void (async () => {
        for (const file of attachments) if (row(letter, file.part).kind === 'idle') await save(letter, file.part, file.name);
      })();
    }, 'save');
    all.hidden = attachments.length < 3; // two tags are two presses
    const place = el('section', 'files', list, all);
    place.setAttribute('aria-label', 'Files with this letter');

    const render = () => {
      for (const item of items) {
        const state = row(letter, item.file.part);
        const signature = state.kind === 'saving' ? `saving:${state.request}` : state.kind;
        if (signature === item.state) continue;
        item.state = signature;
        // a row that held the focus gives it to its first button, so the keyboard stays on it
        const hadFocus = item.li.contains(document.activeElement);
        item.li.className = `file-tag ${state.kind}${state.kind === 'failed' || (state.kind === 'saved' && state.saved.program) ? ' wide' : ''}`;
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
