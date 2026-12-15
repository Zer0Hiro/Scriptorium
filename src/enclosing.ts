// The files of the letter being written: the heading's Files line, the Enclose button, a drop on the
// window, a pasted file, and the sentences for what was enclosed and what was left out. Main holds the bytes; the page gets names.
import type { Say } from './desk';
import { size } from './files';
import type { Papers } from './papers';
import { ENCLOSURES_MAX } from './shared/address';
import type { AccountId, Enclosed, Enclosure, LeftOut, LetterRef, MailApi, RequestId, Result } from './shared/ipc';
import type { SoundName } from './sound';

export interface EnclosingHost {
  readonly mail: MailApi;
  readonly papers: () => Papers;
  readonly say: Say;
  readonly play: (name: SoundName) => void;
  readonly failed: () => void;
  readonly signedIn: () => boolean;
  /** Whether the draft lies on the page, rather than a letter, the list or the sheet. */
  readonly onDraft: () => boolean;
}

export interface Enclosing {
  readonly show: (files: readonly Enclosure[]) => void;
  /** Encloses a forwarded letter's files: main fetches them from the server into the paper. */
  readonly forward: (id: AccountId, letter: LetterRef, parts: readonly string[]) => void;
  /** Whether a forward's files are still on their way: the seal waits for them. */
  readonly fetching: () => boolean;
  /** Says what came of an enclosing call: what was enclosed, and the first file left out. Null: no account. */
  readonly report: (result: Result<Enclosed> | null, before: readonly Enclosure[]) => void;
}

const count = (n: number) => (n === 1 ? '1 file' : `${n} files`);

/** The sentence for one file that was not enclosed. `carried` is what the letter holds without it. */
function leftSentence(left: LeftOut, carried: number): string {
  switch (left.why) {
    case 'too-large':
      return left.bytes === undefined
        ? `${left.name} does not fit. A letter carries 20 MB of files at most.`
        : `${left.name} does not fit. A letter carries 20 MB of files at most, and this one would carry ${size(carried + left.bytes)}.`;
    case 'too-many':
      return `A letter carries ${ENCLOSURES_MAX.files} files at most.`;
    case 'not-a-file':
      return `${left.name} is not a file. A folder cannot be enclosed.`;
    case 'unreadable':
      return `Scriptorium could not read ${left.name}.`;
  }
}

/** "Enclosed report.pdf. X does not fit... and 2 more" */
export function enclosedSentence(added: readonly Enclosure[], left: readonly LeftOut[], carried: number): string {
  const parts: string[] = [];
  if (added.length === 1) parts.push(`Enclosed ${added[0]!.name}.`);
  else if (added.length > 1) parts.push(`Enclosed ${count(added.length)}.`);
  const first = left[0];
  if (first) {
    const sentence = leftSentence(first, carried);
    parts.push(left.length > 1 ? `${sentence.replace(/\.$/, '')}, and ${left.length - 1} more.` : sentence);
  }
  return parts.join(' ');
}

export function mountEnclosing(host: EnclosingHost): Enclosing {
  const line = document.getElementById('files-line')!;
  const list = document.getElementById('files')!;
  const button = document.getElementById('enclose')!;

  /** The request of a forward's fetch, and how many files it brings. */
  let fetching: { request: RequestId; n: number } | null = null;
  let shown: readonly Enclosure[] = [];

  const show = (files: readonly Enclosure[]) => {
    shown = files;
    const focused = list.contains(document.activeElement) ? [...list.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement) : -1;
    list.replaceChildren(
      ...files.map((f) => {
        const li = document.createElement('li');
        const name = document.createElement('bdi');
        name.textContent = f.name;
        const off = document.createElement('button');
        off.type = 'button';
        off.textContent = 'off';
        off.setAttribute('aria-label', `Take ${f.name} off the letter`);
        off.addEventListener('click', () => void takeOff(f));
        li.append(name, ` (${size(f.bytes)})`, off);
        return li;
      }),
    );
    if (files.length >= 2) {
      const total = document.createElement('li');
      total.className = 'total';
      total.textContent = `${size(files.reduce((n, f) => n + f.bytes, 0))} of 20 MB`;
      list.append(total);
    }
    if (fetching) {
      const row = document.createElement('li');
      const stop = document.createElement('button');
      stop.type = 'button';
      stop.textContent = 'Stop';
      stop.addEventListener('click', () => {
        if (fetching) void host.mail.cancel(fetching.request);
      });
      row.append(`Fetching ${count(fetching.n)}.`, stop);
      list.append(row);
    }
    line.hidden = files.length === 0 && !fetching;
    // the focus stays on a row's "off" when the list is redrawn, or moves to the body when the last goes
    const buttons = [...list.querySelectorAll('button')];
    if (focused >= 0) (buttons[Math.min(focused, buttons.length - 1)] ?? document.getElementById('editor'))?.focus();
  };

  const report: Enclosing['report'] = (result, before) => {
    if (!result) {
      host.say('Sign in before you enclose a file.');
      host.failed();
      return;
    }
    if (!result.ok) {
      if (result.error.kind === 'cancelled') return;
      host.say(result.error.sentence);
      host.failed();
      return;
    }
    const known = new Set(before.map((e) => e.id));
    tell(result.value.paper.enclosures.filter((e) => !known.has(e.id)), result.value.left, result.value.paper.enclosures);
  };

  /** One sentence and one sound for a whole enclosing, however many files were in it. */
  const tell = (added: readonly Enclosure[], left: readonly LeftOut[], now: readonly Enclosure[]) => {
    const sentence = enclosedSentence(added, left, now.reduce((n, e) => n + e.bytes, 0));
    if (sentence) host.say(sentence);
    if (added.length > 0) host.play('letter-lay');
    if (left.length > 0) host.failed();
  };

  /**
   * Files a drop or a paste gave the page, one at a time. A file over the room left is not read, and
   * one that cannot be read is a folder.
   */
  const encloseFiles = async (files: readonly File[]) => {
    const papers = host.papers();
    const before = papers.files();
    const added: Enclosure[] = [];
    const left: LeftOut[] = [];
    let now = before;
    for (const file of files) {
      if (now.length >= ENCLOSURES_MAX.files) {
        left.push({ name: file.name, why: 'too-many' });
        continue;
      }
      if (file.size > ENCLOSURES_MAX.bytes - now.reduce((n, e) => n + e.bytes, 0)) {
        left.push({ name: file.name, why: 'too-large', bytes: file.size });
        continue;
      }
      let data: Uint8Array;
      try {
        data = new Uint8Array(await file.arrayBuffer());
      } catch {
        left.push({ name: file.name, why: 'not-a-file' });
        continue;
      }
      const result = await papers.enclose((id) => host.mail.encloseBytes(id, file.name, data));
      if (!result) return report(null, before);
      if (!result.ok) {
        if (result.error.kind !== 'cancelled') left.push({ name: file.name, why: 'unreadable' });
        continue;
      }
      const known = new Set(now.map((e) => e.id));
      added.push(...result.value.paper.enclosures.filter((e) => !known.has(e.id)));
      left.push(...result.value.left);
      now = result.value.paper.enclosures;
    }
    tell(added, left, now);
  };

  /** Why a drop cannot go on the page now, or null when it can. */
  const refusal = () => (!host.signedIn() ? 'Sign in before you enclose a file.' : !host.onDraft() ? 'Go back to your letter first.' : null);
  const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
  let dragging = false;
  /** The drag left the window or ended. Chromium sends no drop for a refused one, so its refusal stays to be read. */
  const release = () => {
    if (dragging) {
      const refused = refusal();
      host.say(refused ?? '', refused ? undefined : 1);
    }
    dragging = false;
  };
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return; // text dropped into the editor is the browser's business
    e.preventDefault();
    const refused = refusal();
    e.dataTransfer!.dropEffect = refused ? 'none' : 'copy';
    if (dragging) return;
    dragging = true;
    // with 'none' Chromium sends no drop: the refusal is said while the file hangs over the window
    const n = e.dataTransfer!.items.length;
    host.say(refused ?? (n === 1 ? 'Let go to enclose the file.' : `Let go to enclose ${n} files.`), true);
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) release();
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    release();
    const refused = refusal();
    if (refused) {
      host.say(refused);
      host.failed();
      return;
    }
    void encloseFiles([...e.dataTransfer!.files]);
  });
  // a pasted file or screenshot; a paste that has text is the editor's
  document.getElementById('draft')!.addEventListener(
    'paste',
    (e) => {
      const data = e.clipboardData;
      if (!data || data.files.length === 0 || data.types.includes('text/plain')) return;
      e.preventDefault();
      const refused = refusal();
      if (refused) return host.say(refused);
      void encloseFiles([...data.files]);
    },
    true,
  );

  const forward: Enclosing['forward'] = (id, letter, parts) => {
    const request = crypto.randomUUID() as RequestId;
    fetching = { request, n: parts.length };
    show(shown);
    const papers = host.papers();
    const before = papers.files();
    void papers
      .enclose((paper) => host.mail.encloseParts(paper, id, letter, [...parts], request))
      .then((result) => {
        if (fetching?.request === request) fetching = null;
        show(papers.files());
        if (!result || !result.ok) return report(result, before);
        const known = new Set(before.map((e) => e.id));
        const added = result.value.paper.enclosures.filter((e) => !known.has(e.id));
        const left = enclosedSentence([], result.value.left, result.value.paper.enclosures.reduce((n, e) => n + e.bytes, 0));
        host.say([added.length > 0 ? `The forward carries ${count(added.length)}.` : '', left].filter(Boolean).join(' '));
        if (added.length > 0) host.play('letter-lay');
        if (result.value.left.length > 0) host.failed();
      });
  };

  const takeOff = async (file: Enclosure) => {
    const result = await host.papers().unenclose(file.id);
    if (!result) return;
    if (!result.ok) {
      host.say(result.error.sentence);
      host.failed();
      return;
    }
    host.play('letter-pick');
    host.say(`Took ${file.name} off the letter.`);
  };

  button.addEventListener('click', () => {
    const papers = host.papers();
    const before = papers.files();
    void papers.enclose((id) => host.mail.chooseEnclosures(id)).then((result) => report(result, before));
  });

  return { show, report, forward, fetching: () => fetching !== null };
}
