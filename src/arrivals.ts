// Between "main says letters arrived" and the desk: the courier's wait list, the moment of each
// delivery, and how it is shown (the ceremony, a pat, silence, or a desktop notification).
import { cameWhileHidden, key, plan, sentence, type Arrival, type Delivery, type Manner } from './courier';
import type { Ceremony } from './delivery';
import type { LetterRef, LetterSummary, WatchState } from './shared/ipc';
import type { SoundName } from './sound';

/** The flying letters of a delivery: its unread ones, three at most. */
const FLY_MAX = 3;
/** After the candle goes out, before what it held comes. */
const CANDLE_GAP_MS = 2_000;
/** Letters the dev hook makes up: they change the pile and never the inbox. */
const INVENTED = 'invented';

export interface ArrivalsEnv {
  readonly ceremony: Ceremony;
  readonly candle: () => boolean;
  readonly say: (text: string) => void;
  readonly play: (name: SoundName, pan?: number) => void;
  readonly pilePan: () => number;
  /** Puts the delivered letters in the inbox and on the pile, at once. */
  readonly land: (delivery: Delivery) => void;
  /** Lays this many made-up letters on the pile alone. */
  readonly grow: (letters: number) => void;
  /** Whether the inbox the user sees already holds this letter. */
  readonly holds: (ref: LetterRef) => boolean;
  /** False until the first inbox fetch: what waits is decided against it, so a reload cannot knock and pat. */
  readonly ready: () => boolean;
  /** One desktop notification for these letters; an empty list takes it away. */
  readonly announce: (letters: LetterRef[]) => void;
}

export interface Arrivals {
  /** Main announced these letters. The same letter twice is one letter. */
  readonly heard: (letters: readonly LetterSummary[], fresh: boolean) => void;
  /** An inbox fetch is the truth: what it holds no longer waits. */
  readonly fetched: (held: readonly LetterRef[]) => void;
  /** The account went: nothing waits for it. */
  readonly forget: () => void;
  /** The quiet time ended: what the candle held comes 2 s later, so the bell and the knock do not fall together. */
  readonly quietEnded: () => void;
  readonly watchState: (state: WatchState) => void;
  readonly dev: {
    readonly waiting: number;
    readonly last: { manner: Manner; letters: LetterSummary[]; at: number } | null;
    readonly watch: WatchState | null;
    /** `n` made-up arrivals through the courier and the ceremony, with no bridge needed. */
    readonly knock: (n?: number, fresh?: boolean) => void;
  };
}

export function mountArrivals(env: ArrivalsEnv): Arrivals {
  let waiting: Arrival[] = [];
  let lastKey = -Infinity;
  let lastKnock = -Infinity;
  let timer = 0;
  /** Letters that came while the window was hidden, for the notification and the sentence after. */
  let away: LetterSummary[] = [];
  /** Letters that came in silence while the candle burned. */
  let quiet = 0;
  let last: Arrivals['dev']['last'] = null;
  let watch: WatchState | null = null;
  let invented = 0;
  /** The last knock, which later letters may still join. */
  let knocking: Delivery | null = null;

  const deliver = (delivery: Delivery, now: number) => {
    const real = delivery.letters.filter((l) => l.uidValidity !== INVENTED);
    if (real.length > 0) env.land({ ...delivery, letters: real });
    if (real.length < delivery.letters.length) env.grow(delivery.letters.length - real.length);
    last = { manner: delivery.manner, letters: delivery.letters, at: now };
    const said = sentence(delivery, false);
    switch (delivery.manner) {
      case 'away':
        if (env.candle()) quiet += delivery.letters.length;
        else {
          away = [...away, ...delivery.letters];
          env.announce(away.filter((l) => l.uidValidity !== INVENTED));
        }
        return;
      case 'silent':
        if (env.candle()) quiet += delivery.letters.length;
        return;
      case 'place':
        env.play('letter-lay', env.pilePan());
        break;
      case 'knock':
      case 'slip': {
        const flying = Math.min(FLY_MAX, delivery.letters.filter((l) => !l.seen).length);
        if (delivery.manner === 'slip' && knocking && env.ceremony.join(flying, performance.now())) {
          // the door is still opening: these letters come in with the knock, and its sentence counts them
          knocking = { ...knocking, letters: [...delivery.letters, ...knocking.letters] };
          last = { manner: 'knock', letters: knocking.letters, at: now };
          env.say(sentence(knocking, false)!);
          return;
        }
        knocking = delivery.manner === 'knock' ? delivery : null;
        if (delivery.manner === 'knock') lastKnock = now;
        env.ceremony.start(delivery.manner, flying, performance.now());
        break;
      }
    }
    if (said) env.say(said);
  };

  /** Delivers what waits when the courier says so, or asks again when it says. */
  const consider = () => {
    clearTimeout(timer);
    if (!env.ready()) return;
    const now = Date.now();
    const dueSince = waiting.length > 0 ? Math.min(...waiting.map((a) => a.at)) : null;
    const desk = { hidden: document.hidden, candle: env.candle(), lastKey, lastKnock, rounds: null, roundDone: 0, asked: false, launch: false, dueSince };
    const { deliver: delivery, again } = plan(waiting, desk, now);
    if (delivery) {
      waiting = [];
      deliver(delivery, now);
    }
    if (again !== null) timer = window.setTimeout(consider, Math.max(0, again - now));
  };

  addEventListener('keydown', () => void (lastKey = Date.now()), true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && away.length > 0) {
      const said = cameWhileHidden(away.length);
      away = [];
      env.announce([]);
      if (said) env.say(said);
    }
    consider();
  });

  return {
    heard: (letters, fresh) => {
      const at = Date.now();
      const known = new Set(waiting.map((a) => key(a.letter)));
      for (const letter of letters) {
        if (known.has(key(letter)) || env.holds(letter)) continue;
        known.add(key(letter));
        waiting.push({ letter, important: false, fresh, at });
      }
      consider();
    },
    fetched: (held) => {
      const keys = new Set(held.map(key));
      waiting = waiting.filter((a) => !keys.has(key(a.letter)));
      consider();
    },
    forget: () => {
      clearTimeout(timer);
      waiting = [];
      away = [];
      quiet = 0;
    },
    quietEnded: () => {
      quiet = 0;
      window.setTimeout(consider, CANDLE_GAP_MS);
    },
    watchState: (state) => {
      watch = state;
    },
    dev: {
      get waiting() {
        return waiting.length;
      },
      get last() {
        return last;
      },
      get watch() {
        return watch;
      },
      knock: (n = 1, fresh = true) => {
        const at = Date.now();
        for (let i = 0; i < n; i++) {
          invented++;
          const letter: LetterSummary = {
            box: 'inbox',
            uidValidity: INVENTED,
            uid: invented,
            from: { name: `Invented sender ${invented}`, address: `sender${invented}@scriptorium.test` },
            subject: 'An invented letter',
            date: new Date(at).toISOString(),
            seen: false,
            attachments: 0,
            sort: 'letter',
            to: null,
          };
          waiting.push({ letter, important: false, fresh, at });
        }
        consider();
      },
    },
  };
}
