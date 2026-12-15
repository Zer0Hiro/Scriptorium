// The coffer and the brazier with mail behind them: the lists of kept and burned letters, the
// 5 second wait before a letter is moved, and the question about a folder the server did not flag.
// Everything a press does happens in its handler; the carried letter only shows it.
import type { Carry } from './carry';
import { key } from './courier';
import type { Say } from './desk';
import { expire, IDLE, press, settled, takeBack, WAIT_MS, type Destination, type Held, type Moving } from './moving';
import type { BoxControl } from './objects';
import type { Reading } from './reading';
import type { AccountSummary, Box, Inbox, LetterRef, LetterSummary, MailApi, MailError, Page, RequestId } from './shared/ipc';
import type { SoundName } from './sound';

const ASK_MS = 5_000;
const ERROR_HOLD_MS = 10_000;
const NAMES = { kept: { object: 'coffer', Object: 'Coffer', done: 'kept' }, burned: { object: 'brazier', Object: 'Brazier', done: 'burned' } } as const;
const STUB = { kept: ['Coffer: keep a letter', 'Nothing to keep yet.'], burned: ['Brazier: burn a letter', 'Nothing to burn yet.'] } as const;

export interface KeepingHost {
  readonly mail: MailApi;
  readonly account: () => AccountSummary | null;
  readonly setAccount: (account: AccountSummary) => void;
  readonly inbox: () => Inbox | null;
  /** The inbox on the page changed here: the pile and the reading follow. */
  readonly inboxChanged: () => void;
  /** Fetches the inbox quietly, as `changed` does. `returned`: a letter just put back, which shows at once. */
  readonly refresh: (returned?: { letter: LetterSummary; moved: LetterRef | null }) => void;
  readonly reading: () => Reading;
  readonly carry: Carry;
  readonly say: Say;
  readonly play: (name: SoundName) => void;
  readonly failed: () => void;
  readonly strip: HTMLElement;
  readonly stripButton: HTMLButtonElement;
}

export interface Keeping {
  readonly boxes: { readonly kept: BoxControl; readonly burned: BoxControl };
  /** The loaded letters of the kept or the burned box, or null until they are fetched. */
  readonly list: (box: Destination) => Page | null;
  readonly more: (box: Destination) => void;
  readonly look: (box: Destination) => void;
  readonly moveKey: (what: Destination | 'back') => void;
  readonly putBack: (letter: LetterSummary) => void;
  /** Letters without the one waiting or going: a fetch made in the wait still holds it. */
  readonly without: (letters: LetterSummary[]) => LetterSummary[];
  /** Read or unread on another device: every list follows. */
  readonly seen: (letters: { ref: LetterRef; seen: boolean }[]) => void;
  /** The account went: forget the lists, take back what waits. */
  readonly forget: () => void;
  readonly dev: object;
}

const newRequest = () => crypto.randomUUID() as RequestId;
const nameOf = (letter: LetterSummary) => letter.from.name || letter.from.address;

export function mountKeeping(host: KeepingHost): Keeping {
  const lists: Record<Destination, Page | null> = { kept: null, burned: null };
  const fetching: Record<Destination, boolean> = { kept: false, burned: false };
  let moving: Moving = IDLE;
  let timer = 0;
  let waitMs = WAIT_MS;
  /** Where each carried letter was in its list, to put it back there. */
  const places = new Map<string, { index: number; unread: boolean }>();
  /** The first press on an object whose folder needs the user's word; a second within 5 s agrees. */
  let asking: { box: Destination; at: number } | null = null;

  const hostName = () => host.account()?.server.host ?? 'The mail server';

  // ---- the lists on the page
  const listOf = (box: Box): { letters: LetterSummary[]; total: number } | null => (box === 'inbox' ? host.inbox() : lists[box]);
  const redraw = (box: Box) => (box === 'inbox' ? host.inboxChanged() : host.reading().changed());

  /** Takes the letter off its list; remembers where it was. */
  const lift = (letter: LetterSummary) => {
    const list = listOf(letter.box);
    if (!list) return;
    const index = list.letters.findIndex((l) => key(l) === key(letter));
    if (index < 0) return;
    list.letters.splice(index, 1);
    list.total = Math.max(0, list.total - 1);
    const unread = !letter.seen;
    if (letter.box === 'inbox' && unread) {
      const inbox = host.inbox();
      if (inbox) inbox.unseen = Math.max(0, inbox.unseen - 1);
    }
    places.set(key(letter), { index, unread });
    redraw(letter.box);
  };

  /** Puts the letter back where it was in its list, read or unread as it was. */
  const restore = (letter: LetterSummary) => {
    const place = places.get(key(letter));
    places.delete(key(letter));
    const list = listOf(letter.box);
    if (!list || !place || list.letters.some((l) => key(l) === key(letter))) return;
    list.letters.splice(Math.min(place.index, list.letters.length), 0, letter);
    list.total += 1;
    if (letter.box === 'inbox' && place.unread) {
      const inbox = host.inbox();
      if (inbox) inbox.unseen += 1;
    }
    redraw(letter.box);
  };

  const fetchList = async (box: Destination, before: LetterRef | null = null) => {
    const account = host.account();
    if (!account || fetching[box]) return;
    fetching[box] = true;
    const result = await host.mail.letters(account.id, box, before, newRequest());
    fetching[box] = false;
    if (host.account()?.id !== account.id) return;
    if (!result.ok) {
      if (result.error.kind === 'cancelled') return;
      host.say(result.error.sentence, ERROR_HOLD_MS, result.error.detail);
      host.failed();
      return;
    }
    const page = { ...result.value, letters: without(result.value.letters) };
    const loaded = lists[box];
    if (before && loaded) {
      const known = new Set(loaded.letters.map(key));
      lists[box] = { ...page, letters: [...loaded.letters, ...page.letters.filter((l) => !known.has(key(l)))] };
    } else lists[box] = page;
    host.reading().changed();
  };

  const without = (letters: LetterSummary[]) => {
    const carried = moving.kind === 'idle' ? null : key(moving.letter);
    return carried ? letters.filter((l) => key(l) !== carried) : letters;
  };

  // ---- the wait
  const showStrip = () => {
    if (moving.kind !== 'held') {
      host.strip.hidden = true;
      return;
    }
    host.stripButton.textContent = moving.to === 'kept' ? 'Take it out' : 'Take it back';
    host.strip.hidden = false;
  };

  const sentenceFor = (error: MailError, letter: LetterSummary, to: Box) => {
    if (error.kind === 'cannot-move' || error.kind === 'no-folder' || error.kind === 'too-many-moves' || error.kind === 'letter-gone') return error.sentence;
    if (to === 'inbox') return error.sentence;
    const not = `The letter from ${nameOf(letter)} was not ${NAMES[to].done}.`;
    return error.kind === 'offline' ? `No connection. ${not}` : `${error.sentence} ${not}`;
  };

  /** Main moves it. On an error it is back in its list. */
  const send = async (letter: LetterSummary, to: Box) => {
    const account = host.account();
    if (!account) return;
    const { box, uidValidity, uid } = letter;
    const result = await host.mail.move(account.id, { box, uidValidity, uid }, to, newRequest());
    moving = settled(moving, letter);
    if (host.account()?.id !== account.id) return;
    if (!result.ok) {
      if (result.error.kind === 'cancelled') return;
      host.carry.drop();
      restore(letter);
      host.say(sentenceFor(result.error, letter, to), ERROR_HOLD_MS, result.error.detail);
      host.failed();
      if (result.error.kind === 'letter-gone') {
        if (letter.box === 'inbox') host.refresh();
        else void fetchList(letter.box);
      }
      return;
    }
    places.delete(key(letter));
    if (to === 'inbox') {
      host.refresh({ letter, moved: result.value.moved });
      return;
    }
    const target = lists[to];
    // a letter the server named in its new folder goes to the top of that list; otherwise the list is fetched when shown
    if (target && result.value.moved) {
      target.letters.unshift({ ...letter, ...result.value.moved });
      target.total += 1;
    } else lists[to] = null;
  };

  const commit = (held: Held) => {
    clearTimeout(timer);
    host.carry.commit(held.to, performance.now());
    host.say(`The letter from ${nameOf(held.letter)} is ${NAMES[held.to].done}.`);
    void send(held.letter, held.to);
  };

  const arm = () => {
    clearTimeout(timer);
    if (moving.kind !== 'held') return;
    // a timer, so the wait ends on time with the window hidden
    timer = window.setTimeout(() => {
      const step = expire(moving, Date.now());
      moving = step.next;
      if (step.commit) commit(step.commit);
      showStrip();
    }, Math.max(0, moving.until - Date.now()));
  };

  const hold = (letter: LetterSummary, to: Destination) => {
    const step = press(moving, letter, to, Date.now(), waitMs);
    if (step.commit) commit(step.commit);
    moving = step.next;
    if (!step.hold) {
      showStrip();
      return;
    }
    lift(letter);
    host.reading().openList(letter.box);
    host.carry.hold(letter.box, to, performance.now());
    host.say(
      to === 'kept'
        ? `The letter from ${nameOf(letter)} is in the coffer. Z takes it out again.`
        : `The letter from ${nameOf(letter)} is at the coals. It burns in ${Math.round(waitMs / 1000)} seconds. Z takes it back.`,
      waitMs,
    );
    arm();
    showStrip();
  };

  const giveBack = () => {
    const { next, returned } = takeBack(moving);
    if (!returned) return;
    moving = next;
    clearTimeout(timer);
    restore(returned.letter);
    host.carry.back(returned.letter.box, returned.to, performance.now());
    host.say(`The letter from ${nameOf(returned.letter)} is back.`);
    showStrip();
  };
  host.stripButton.addEventListener('click', giveBack);

  const putBack = (letter: LetterSummary) => {
    if (letter.box === 'inbox') return;
    if (!host.account()?.folders.canMove) {
      refuseMove();
      return;
    }
    const from = letter.box;
    lift(letter);
    host.reading().openList(from);
    host.carry.putBack(from, performance.now());
    host.say(`The letter from ${nameOf(letter)} is back on the pile.`);
    void send(letter, 'inbox');
  };

  const refuseMove = () => {
    host.say(`${hostName()} cannot move one letter without disturbing others. Scriptorium does not keep or burn letters on this server.`, ERROR_HOLD_MS);
    host.failed();
  };

  // ---- the objects
  /** The folder the server did not flag: ask, or with a second press agree and go on with `then`. */
  const ensureFolder = (box: Destination, then: () => void): boolean => {
    const account = host.account();
    const state = account?.folders[box];
    if (!account || !state || state.state === 'ready') return true;
    const now = Date.now();
    if (asking && asking.box === box && now - asking.at < ASK_MS) {
      asking = null;
      void host.mail.confirmFolder(account.id, box, newRequest()).then((result) => {
        if (!result.ok) {
          if (result.error.kind === 'cancelled') return;
          host.say(result.error.sentence, ERROR_HOLD_MS, result.error.detail);
          host.failed();
          return;
        }
        host.setAccount(result.value);
        then();
      });
      return false;
    }
    asking = { box, at: now };
    const { object } = NAMES[box];
    const kind = box === 'kept' ? 'kept letters' : 'burned letters';
    const use = state.exists ? `use the folder ${state.path}` : `make one named ${state.path}`;
    host.say(`${account.server.host} marks no folder for ${kind}. Press the ${object} again to ${use}.`, ASK_MS);
    host.play('seal-rock');
    return false;
  };

  const showList = (box: Destination) => {
    host.reading().openList(box);
    if (!lists[box]) void fetchList(box);
  };

  const control = (box: Destination): BoxControl => {
    const { Object } = NAMES[box];
    return {
      label: () => {
        if (!host.account()) return STUB[box][0];
        if (moving.kind === 'held' && moving.to === box) return `${Object}: ${box === 'kept' ? 'keep' : 'burn'} it now`;
        const open = host.reading().letter();
        if (open && open.box !== box) return `${Object}: ${box === 'kept' ? 'keep' : 'burn'} this letter`;
        return `${Object}: ${box} letters`;
      },
      activate: () => {
        const account = host.account();
        if (!account || account.needsSignIn) return { said: STUB[box][1], opened: true };
        if (moving.kind === 'held' && moving.to === box) {
          hold(moving.letter, box); // the same object again: it goes now, or nothing within 600 ms
          return { said: null, opened: false };
        }
        const open = host.reading().letter();
        if (open && open.box !== box) {
          if (!account.folders.canMove) {
            refuseMove();
            return { said: null, opened: false };
          }
          if (ensureFolder(box, () => hold(open, box))) hold(open, box);
          return { said: null, opened: false };
        }
        if (!ensureFolder(box, () => showList(box))) return { said: null, opened: false };
        showList(box);
        return { said: null, opened: true };
      },
    };
  };
  const boxes = { kept: control('kept'), burned: control('burned') };

  return {
    boxes,
    list: (box) => lists[box],
    more: (box) => {
      const oldest = lists[box]?.letters.at(-1);
      if (oldest) void fetchList(box, oldest);
    },
    look: (box) => void fetchList(box),
    moveKey: (what) => {
      if (what === 'back') giveBack();
      else boxes[what].activate();
    },
    putBack,
    without,
    seen: (letters) => {
      const told = new Map(letters.map((l) => [key(l.ref), l.seen]));
      for (const box of ['kept', 'burned'] as const) {
        for (const l of lists[box]?.letters ?? []) {
          const seen = told.get(key(l));
          if (seen !== undefined) l.seen = seen;
        }
      }
    },
    forget: () => {
      clearTimeout(timer);
      moving = IDLE;
      places.clear();
      lists.kept = lists.burned = null;
      asking = null;
      host.carry.drop();
      showStrip();
    },
    dev: {
      get state() {
        return moving;
      },
      wait: (ms: number) => {
        waitMs = ms;
      },
      get folders() {
        return host.account()?.folders ?? null;
      },
    },
  };
}
