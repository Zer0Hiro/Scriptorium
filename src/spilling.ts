// The cup's wait on the page: the strip with "Take it back", the timer, and what is said. The state itself
// is `src/spill.ts`; the cup's motion is in `src/objects.ts`.
import type { Say } from './desk';
import type { CupAnswer, CupControl } from './objects';
import { expire, FULL, press, takeBack, WAIT_MS, type Cup, type PageState } from './spill';

/** A letter the tea took off the page: the way back, and the way out. */
export interface Taken {
  /** Lays the letter on the page again, as it was. */
  readonly restore: () => void;
  /** Throws it away for good. */
  readonly discard: () => void;
}

/** The draft as the cup sees it. */
export interface Spillable {
  readonly state: () => PageState;
  /** Takes the letter off the page at once, leaving an empty sheet. */
  readonly take: () => Taken;
}

export interface SpillingHost {
  readonly draft: Spillable;
  /** The strip with "Take it back" while a letter lies under the tea. */
  readonly strip: HTMLElement;
  readonly stripButton: HTMLButtonElement;
  readonly say: Say;
  /** The cup is set right by something other than a press on it: the wait ended, or the letter was taken back. */
  readonly settle: () => void;
  readonly home: () => void;
}

export interface Spilling extends CupControl {
  /** Escape, Z or the strip's button. Returns whether a letter came back. */
  readonly takeBack: () => boolean;
  /** A letter lies under the tea and can still be taken back. */
  readonly waiting: () => boolean;
  readonly dev: { readonly state: () => Cup; readonly wait: (ms: number) => void };
}

export function mountSpilling(host: SpillingHost): Spilling {
  let cup: Cup = FULL;
  let taken: Taken | null = null;
  let timer = 0;
  let waitMs = WAIT_MS;

  /** The wait is over: the wet sheet goes, and the strip with it. Returns what to say. */
  const settle = (): string => {
    const lost = taken;
    clearTimeout(timer);
    cup = FULL;
    taken = null;
    if (host.strip.contains(document.activeElement)) host.home();
    host.strip.hidden = true;
    if (!lost) return 'The cup is set right.';
    lost.discard();
    return 'The wet sheet is thrown away. A fresh one lies ready.';
  };

  const back = (): boolean => {
    const step = takeBack(cup);
    if (!step.restored) return false;
    const lost = taken;
    clearTimeout(timer);
    cup = step.next;
    taken = null;
    host.strip.hidden = true;
    lost?.restore();
    host.settle();
    host.say('The tea is blotted up. Your letter is as it was.');
    return true;
  };

  host.stripButton.addEventListener('click', () => {
    back();
    host.home();
  });

  const onPress = (): CupAnswer => {
    const now = Date.now();
    const step = press(cup, host.draft.state(), now, waitMs);
    if (step.effect === 'ignore') return { kind: 'ignore' };
    if (step.effect === 'rock') {
      host.say('The cup rocks and settles. Tea spills only over what you write.');
      return { kind: 'rock' };
    }
    if (step.effect === 'settle') {
      host.say(settle());
      return { kind: 'settle' };
    }
    cup = step.next;
    if (cup.kind !== 'spilt') return { kind: 'ignore' };
    const wait = cup.until - now;
    timer = window.setTimeout(() => {
      if (expire(cup, Date.now()).effect !== 'settle') return;
      const lost = taken !== null;
      const sentence = settle();
      host.settle();
      if (lost) host.say(sentence);
    }, wait);
    if (!cup.lost) {
      host.say('Tea runs over the empty page. Nothing was lost.');
      return { kind: 'spill' };
    }
    taken = host.draft.take();
    host.strip.hidden = false;
    const seconds = Math.round(wait / 1000);
    host.say(`Tea all over your letter. The wet sheet is thrown away in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}. Escape takes it back.`, wait);
    return { kind: 'spill' };
  };

  return {
    label: () => (cup.kind === 'full' ? 'Cup: spill the tea' : cup.lost ? 'Cup: throw the wet sheet away' : 'Cup: set it right'),
    press: onPress,
    takeBack: back,
    waiting: () => cup.kind === 'spilt' && cup.lost,
    dev: {
      state: () => cup,
      wait: (ms) => {
        waitMs = ms;
      },
    },
  };
}
