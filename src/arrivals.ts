// Between "main says letters arrived" and the desk: the courier's wait list, the delivery mark, the
// rounds, and how each delivery is shown (the ceremony, a pat, silence, or a desktop notification).
import {
  cameWhileHidden,
  due,
  key,
  leftServer,
  markAfter,
  nextRound,
  pileKind,
  plan,
  sentence,
  sortFetched,
  type Arrival,
  type Delivered,
  type Delivery,
  type Manner,
  type PileKind,
  type Schedule,
} from './courier';
import { ROUNDS, type CustomsHolder } from './customs';
import type { Ceremony } from './delivery';
import type { LetterRef, LetterSummary, WatchState } from './shared/ipc';
import type { SoundName } from './sound';

/** Letters the dev hook makes up: they change the pile and never the inbox. */
const INVENTED = 'invented';
/** After the candle goes out, before what it held comes, so the bell and the knock do not fall together. */
const CANDLE_GAP_MS = 2_000;
/** The courier also thinks once a minute: a round is found by the clock, also after a suspend. */
const THINK_EVERY_MS = 60_000;
const WAITING_MAX = 500;
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** The delivery mark of the signed-in account, or null with no account. */
export interface MarkStore {
  readonly read: () => Delivered | null;
  readonly write: (mark: Delivered) => void;
}

export interface ArrivalsEnv {
  readonly ceremony: Ceremony;
  readonly candle: () => boolean;
  readonly customs: CustomsHolder;
  readonly say: (text: string) => void;
  readonly play: (name: SoundName, pan?: number) => void;
  readonly pilePan: () => number;
  /** Puts the delivered letters in the inbox and on the pile, at once. */
  readonly land: (delivery: Delivery) => void;
  /** Lays made-up letters of these kinds on the pile alone. */
  readonly grow: (kinds: readonly PileKind[]) => void;
  /** Whether the inbox the user sees already holds this letter. */
  readonly holds: (ref: LetterRef) => boolean;
  /** False until the first inbox fetch: what waits is decided against it. */
  readonly ready: () => boolean;
  /** One desktop notification for these letters; an empty list takes it away. */
  readonly announce: (letters: LetterRef[]) => void;
  readonly mark: () => MarkStore | null;
}

export interface Arrivals {
  /** Main announced these letters. The same letter twice is one letter. */
  readonly heard: (letters: readonly LetterSummary[], fresh: boolean) => void;
  /** An inbox fetch, the newest page or an older one: what is delivered is shown, the rest waits. Returns the letters to show. */
  readonly fetched: (letters: readonly LetterSummary[], newest: boolean) => LetterSummary[];
  /** The user put this letter back on the pile: the next fetch shows it at once, under its new UID when the server named it. */
  readonly returned: (letter: LetterSummary, moved: LetterRef | null) => void;
  /** After a fetch is shown: the courier thinks, with the user's call or the launch. The delivery, if one came. */
  readonly think: (why: { asked?: boolean; launch?: boolean }) => Delivery | null;
  /** Another device read or unread letters: those that wait follow. */
  readonly seen: (told: ReadonlyMap<string, boolean>) => void;
  readonly waitingUnread: () => number;
  readonly waitingCount: () => number;
  /** In a mode with rounds, the next round's time. */
  readonly nextRoundAt: () => number | null;
  /** The settings panel's line: when the courier comes next, and what waits. */
  readonly line: () => string;
  /** Whether this letter's sender is on the user's list. */
  readonly important: (letter: LetterSummary) => boolean;
  /** The account went: nothing waits for it. */
  readonly forget: () => void;
  /** The quiet time ended: what the candle held comes 2 s later. */
  readonly quietEnded: () => void;
  readonly watchState: (state: WatchState) => void;
  /** Something the panel shows may have changed. */
  readonly onChange: (listener: () => void) => void;
  readonly dev: object;
}

export function mountArrivals(env: ArrivalsEnv): Arrivals {
  let waiting: Arrival[] = [];
  let lastKey = -Infinity;
  let lastKnock = -Infinity;
  let dueSince: number | null = null;
  /** The round last made, when there is no stored mark to keep it. */
  let roundDone = Date.now();
  let timer = 0;
  /** Letters that came while the window was hidden, for the notification and the sentence after. */
  let away: LetterSummary[] = [];
  let last: { manner: Manner; letters: LetterSummary[]; at: number } | null = null;
  let watch: WatchState | null = null;
  let invented = 0;
  const inventedImportant = new Set<string>();
  /** The dev hook's one round, for this session. */
  let roundAt: number | null = null;
  /** The last knock, which later letters may still join. */
  let knocking: Delivery | null = null;
  const listeners: (() => void)[] = [];
  /** Letters put back on the pile and not fetched yet. MOVE keeps a letter's date, so without its new UID it is known by sender, subject and date. */
  let returning: { letter: LetterSummary; moved: LetterRef | null }[] = [];
  const isReturning = (l: LetterSummary) =>
    returning.findIndex(({ letter, moved }) =>
      moved
        ? moved.uid === l.uid && moved.uidValidity === l.uidValidity
        : letter.from.address === l.from.address && letter.subject === l.subject && letter.date === l.date,
    );
  const changed = () => listeners.forEach((l) => l());

  const important = (letter: LetterSummary) =>
    inventedImportant.has(key(letter)) || env.customs.get().important.includes(letter.from.address.toLowerCase());
  const schedule = (): Schedule | null => {
    const rounds = ROUNDS[env.customs.get().rounds];
    return rounds && roundAt !== null ? { at: roundAt } : rounds;
  };
  const isReal = (l: LetterSummary) => l.uidValidity !== INVENTED;
  const roundDoneNow = () => env.mark()?.read()?.roundDone ?? roundDone;
  const setRoundDone = (at: number) => {
    roundDone = at;
    const store = env.mark();
    const mark = store?.read();
    if (store && mark) store.write({ ...mark, roundDone: at });
  };

  /** Moves the mark past what was delivered. */
  const markDelivered = (letters: readonly LetterSummary[]) => {
    const store = env.mark();
    const real = letters.filter(isReal);
    if (!store || real.length === 0) return;
    const uidValidity = real[0]!.uidValidity;
    const stored = store.read();
    const base: Delivered =
      stored?.uidValidity === uidValidity ? stored : { uidValidity, next: Math.min(...real.map((l) => l.uid)), early: [], roundDone: roundDoneNow() };
    const stillWaiting = waiting.filter((a) => a.letter.uidValidity === uidValidity).map((a) => a.letter.uid);
    store.write(markAfter(base, real.map((l) => l.uid), stillWaiting));
  };

  const show = (delivery: Delivery, asked: boolean, now: number) => {
    const real = delivery.letters.filter(isReal);
    if (real.length > 0) env.land({ ...delivery, letters: real });
    const made = delivery.letters.filter((l) => !isReal(l));
    if (made.length > 0) env.grow(made.map((l) => pileKind(l, important(l))).reverse());
    last = { manner: delivery.manner, letters: delivery.letters, at: now };
    const said = sentence(delivery, asked);
    switch (delivery.manner) {
      case 'away':
        if (env.customs.get().notify && !env.candle()) {
          away = [...delivery.letters.filter((l) => l.sort === 'letter'), ...away];
          env.announce(away.filter(isReal));
        }
        return;
      case 'silent':
        return;
      case 'place':
        env.play('letter-lay', env.pilePan());
        break;
      case 'knock':
      case 'slip':
      case 'slide': {
        const flying = delivery.letters.filter((l) => !l.seen).length;
        if (delivery.manner === 'slip' && knocking && env.ceremony.join(flying, performance.now())) {
          // the door is still opening: these letters come in with the knock, and its sentence counts them
          knocking = { ...knocking, letters: [...delivery.letters, ...knocking.letters] };
          last = { manner: 'knock', letters: knocking.letters, at: now };
          env.say(sentence(knocking, false)!);
          return;
        }
        knocking = delivery.manner === 'knock' ? delivery : null;
        if (delivery.manner === 'knock') lastKnock = now;
        env.ceremony.start(delivery.manner, delivery.carrier, flying, performance.now());
        break;
      }
    }
    if (said) env.say(said);
  };

  /** The courier thinks: delivers what is due, or asks again when it says. */
  const consider = ({ asked = false, launch = false, asTheyCome = false } = {}): Delivery | null => {
    clearTimeout(timer);
    if (!env.ready()) return null;
    const now = Date.now();
    for (const a of waiting) a.important = important(a.letter);
    const desk = { hidden: document.hidden, candle: env.candle(), lastKey, lastKnock, rounds: asTheyCome ? null : schedule(), roundDone: roundDoneNow(), asked, launch, dueSince };
    if (due(waiting, desk, now).length === 0) dueSince = null;
    else dueSince ??= now;
    const { deliver: delivery, again, done } = plan(waiting, { ...desk, dueSince }, now);
    if (done !== null) setRoundDone(done);
    if (delivery) {
      const gone = new Set(delivery.letters.map(key));
      waiting = waiting.filter((a) => !gone.has(key(a.letter)));
      if (delivery.round !== null) setRoundDone(delivery.round);
      markDelivered(delivery.letters);
      dueSince = null;
      show(delivery, asked, now);
    }
    if (again !== null) timer = window.setTimeout(() => consider(), Math.max(0, again - now));
    changed();
    return delivery;
  };

  /** Whether the mark says this letter has been delivered. */
  const delivered = (letter: LetterSummary) => {
    const mark = env.mark()?.read();
    return !!mark && sortFetched([letter], mark).shown.length === 1;
  };
  const wait = (letter: LetterSummary, fresh: boolean, at: number) => {
    if (waiting.some((a) => key(a.letter) === key(letter))) return;
    waiting.push({ letter, important: important(letter), fresh, at });
    if (waiting.length > WAITING_MAX) waiting = waiting.slice(-WAITING_MAX);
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
  env.customs.onChange(() => consider());
  setInterval(() => consider(), THINK_EVERY_MS);

  const nextRoundAt = () => {
    const rounds = schedule();
    return rounds ? nextRound(rounds, Date.now()) : null;
  };

  return {
    heard: (letters, fresh) => {
      const at = Date.now();
      for (const letter of letters) {
        if (env.holds(letter) || delivered(letter)) continue;
        wait(letter, fresh, at);
      }
      consider();
    },
    fetched: (letters, newest) => {
      const store = env.mark();
      let mark = store?.read() ?? null;
      const first = letters[0];
      if (store && first && mark?.uidValidity !== first.uidValidity) {
        // a first launch, a new account or a rebuilt mailbox: all there is is delivered, in silence
        mark = { uidValidity: first.uidValidity, next: Math.max(...letters.map((l) => l.uid)) + 1, early: [], roundDone: Date.now() };
        store.write(mark);
        roundDone = mark.roundDone;
      }
      const sorted = sortFetched(letters, mark);
      const back: LetterSummary[] = [];
      const held = sorted.held.filter((l) => {
        const i = isReturning(l);
        if (i < 0) return true;
        returning.splice(i, 1);
        back.push(l);
        return false;
      });
      const shownKeys = new Set([...sorted.shown, ...back].map(key));
      const shown = letters.filter((l) => shownKeys.has(key(l)));
      // a letter that waits and is no longer on the server is dropped
      const left = leftServer(letters, newest);
      waiting = waiting.filter((a) => !isReal(a.letter) || !left(a.letter));
      const at = Date.now();
      for (const letter of held) wait(letter, false, at);
      markDelivered(back);
      changed();
      return shown;
    },
    returned: (letter, moved) => {
      returning = [...returning.slice(-9), { letter, moved }];
    },
    think: (why) => consider(why),
    seen: (told) => {
      for (const a of waiting) {
        const seen = told.get(key(a.letter));
        if (seen !== undefined) a.letter.seen = seen;
      }
      changed();
    },
    waitingUnread: () => waiting.filter((a) => isReal(a.letter) && !a.letter.seen).length,
    waitingCount: () => waiting.filter((a) => isReal(a.letter)).length,
    nextRoundAt,
    line: () => {
      const next = nextRoundAt();
      const n = waiting.length;
      const what = n === 0 ? 'Nothing waits at the door.' : `${n === 1 ? '1 letter waits' : `${n} letters wait`} at the door.`;
      if (next === null) return what;
      return env.customs.get().rounds === 'half-minute' ? `The courier comes every half minute. ${what}` : `The courier comes next at ${clock.format(next)}. ${what}`;
    },
    important,
    forget: () => {
      clearTimeout(timer);
      waiting = [];
      away = [];
      returning = [];
      dueSince = null;
      changed();
    },
    quietEnded: () => {
      window.setTimeout(() => consider(), CANDLE_GAP_MS);
    },
    watchState: (state) => {
      watch = state;
    },
    onChange: (listener) => void listeners.push(listener),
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
      get customs() {
        return env.customs.get();
      },
      get delivered() {
        return env.mark()?.read() ?? null;
      },
      get held() {
        return waiting.map(({ letter: { box, uidValidity, uid } }) => ({ box, uidValidity, uid }));
      },
      /** For this session the one round is at this time (Date.now() clock). */
      roundAt: (ms: number) => {
        roundAt = ms;
        consider();
      },
      /**
       * `n` made-up arrivals through the courier and the ceremony, as if letters came as they come.
       * `kinds`: l letter, r an important sender's, f leaflet.
       */
      knock: (n = 1, fresh = true, kinds = '') => {
        const at = Date.now();
        for (let i = 0; i < n; i++) {
          invented++;
          const kind = kinds[i] ?? 'l';
          const letter: LetterSummary = {
            box: 'inbox',
            uidValidity: INVENTED,
            uid: invented,
            from: { name: `Invented sender ${invented}`, address: `sender${invented}@scriptorium.test` },
            subject: 'An invented letter',
            date: new Date(at).toISOString(),
            seen: false,
            attachments: 0,
            sort: kind === 'f' ? 'leaflet' : 'letter',
            to: null,
          };
          if (kind === 'r') inventedImportant.add(key(letter));
          wait(letter, fresh, at);
        }
        consider({ asTheyCome: true });
      },
    },
  };
}
