// The slips of paper under the page: the status line, and one slip for each wait in which something can
// still be taken back. A wait's sentence is said once through the status line, which is the live region,
// and stands on the wait's own slip until the wait ends, with the button that ends it.
import { icon } from './icons';
import { el, keyCap } from './parts';

/** The letter under warm wax, the one held for the coffer or the brazier, and the one under the tea. */
export type WaitName = 'seal' | 'held' | 'cup';

export interface Wait {
  /** What happened, in bold, and what comes next. */
  readonly title: string;
  readonly rest: string;
  /** The key that takes it back, said in the sentence and drawn on the button. */
  readonly how: string;
  readonly cap: 'Esc' | 'Z';
  readonly action: string;
  readonly takeBack: () => void;
  /** Small print: who the letter is for. */
  readonly detail?: string;
}

/**
 * Shows a sentence for 4 s, for `hold` ms, or with `hold: true` until the next sentence. It fades, but stays
 * in the DOM. `detail` is a server's own words, shown small under it.
 */
export type Say = (text: string, hold?: number | true, detail?: string) => void;

export interface Slips {
  readonly say: Say;
  /** Puts the wait's slip under the page. Returns the sentence to say, which the slip then shows. */
  readonly show: (name: WaitName, wait: Wait) => string;
  readonly hide: (name: WaitName) => void;
  /** Every slip on the page now, waits first: what the layout places. */
  readonly shown: () => HTMLElement[];
}

const STATUS_MS = 4000;
const DETAIL_MAX = 200;

/** `home` takes the focus when a slip goes while its button has it. */
export function mountSlips(status: HTMLElement, home: () => void): Slips {
  const waits = new Map<WaitName, { slip: HTMLElement; sentence: string }>();
  let timer = 0;

  return {
    say: (text, hold, detail) => {
      status.textContent = text;
      if (detail) status.append(el('small', '', `The server said: ${detail.slice(0, DETAIL_MAX)}`));
      // a wait's own slip has the sentence already: here it is only heard
      status.classList.toggle('spoken', [...waits.values()].some((w) => w.sentence === text));
      status.classList.toggle('shown', text !== '');
      clearTimeout(timer);
      if (hold !== true) timer = window.setTimeout(() => status.classList.remove('shown'), hold ?? STATUS_MS);
    },
    show: (name, wait) => {
      waits.get(name)?.slip.remove();
      const back = el('button', 'go', icon('undo'), el('span', 'words', wait.action));
      back.type = 'button';
      keyCap(back, wait.cap, wait.cap === 'Esc' ? 'Escape' : wait.cap);
      back.addEventListener('click', wait.takeBack);
      const words = el('p', '', el('b', '', wait.title), ` ${wait.rest}`);
      if (wait.detail) words.append(el('small', '', wait.detail));
      const slip = el('div', 'slip wait', words, back);
      slip.dataset['wait'] = name;
      status.before(slip);
      const sentence = `${wait.title} ${wait.rest} ${wait.how}`;
      waits.set(name, { slip, sentence });
      return sentence;
    },
    hide: (name) => {
      const wait = waits.get(name);
      if (!wait) return;
      waits.delete(name);
      const focused = wait.slip.contains(document.activeElement);
      wait.slip.remove();
      if (focused) home();
    },
    shown: () => [...[...waits.values()].map((w) => w.slip), ...(status.matches('.shown:not(.spoken)') ? [status] : [])],
  };
}
