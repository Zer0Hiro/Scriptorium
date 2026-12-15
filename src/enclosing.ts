// The files of the letter being written: the heading's Files line, the Enclose button, and the
// sentences for what was enclosed and what was left out. Main holds the bytes; the page gets names.
import { size } from './files';
import type { Papers } from './papers';
import { ENCLOSURES_MAX } from './shared/address';
import type { Enclosed, Enclosure, LeftOut, MailApi, Result } from './shared/ipc';
import type { SoundName } from './sound';

export interface EnclosingHost {
  readonly mail: MailApi;
  readonly papers: () => Papers;
  readonly say: (text: string) => void;
  readonly play: (name: SoundName) => void;
  readonly failed: () => void;
}

export interface Enclosing {
  readonly show: (files: readonly Enclosure[]) => void;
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

  const show = (files: readonly Enclosure[]) => {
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
    line.hidden = files.length === 0;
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
    const added = result.value.paper.enclosures.filter((e) => !known.has(e.id));
    const carried = result.value.paper.enclosures.reduce((n, e) => n + e.bytes, 0);
    const sentence = enclosedSentence(added, result.value.left, carried);
    if (sentence) host.say(sentence);
    if (added.length > 0) host.play('letter-lay');
    if (result.value.left.length > 0) host.failed();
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

  return { show, report };
}
