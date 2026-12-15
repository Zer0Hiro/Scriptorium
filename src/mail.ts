// Mail in the renderer: the account, the inbox, and what the letters object says and does.
// The bridge is optional: in a plain browser `window.mail` is undefined and the desk is step 2.
import { mountAccount } from './account';
import { mountArrivals, type Arrivals, type ArrivalsEnv } from './arrivals';
import type { Carry } from './carry';
import { mountKeeping } from './keeping';
import { key } from './courier';
import type { Ceremony } from './delivery';
import type { Say } from './desk';
import type { Heading } from './heading';
import type { Contacts } from './suggestions';
import type { BoxControl, LetterPile, Sealer } from './objects';
import type { Page } from './page';
import { mountPapers, type Papers } from './papers';
import { answer, type Answer } from './reply';
import { mountPictures } from './pictures';
import { mountReading, type Reading } from './reading';
import { mountSheet, type Sheet } from './sheet';
import type { AccountSummary, Box, Inbox, KeyringState, LetterBody, LetterSummary, MailApi, MailError, OutgoingServer, RequestId, ServerSettings, WatchState } from './shared/ipc';
import type { SoundName } from './sound';

declare global {
  interface Window {
    mail?: MailApi;
    scriptoriumDev?: { blocked(): Promise<number>; remoteFetches(): Promise<number>; hide(seconds: number): Promise<void> };
  }
}

const PILE_MAX = 5;
const THUD_MS = 2000;
const KEYRING_SENTENCE = {
  password:
    'No keyring is unlocked, so Scriptorium will not save your password. Install and unlock gnome-keyring or KWallet to stay signed in.',
  google:
    'No keyring is unlocked, so Scriptorium will ask you to sign in with Google at every start. Install and unlock gnome-keyring or KWallet to stay signed in.',
} as const;

/** idle: nothing asked yet. fetching: a fetch runs (`asked` by the user). */
type Fetch =
  | { readonly kind: 'idle' }
  | { readonly kind: 'fetching'; readonly request: RequestId; readonly asked: boolean }
  | { readonly kind: 'fetched' }
  | { readonly kind: 'failed'; readonly error: MailError };

export interface MailEnv {
  readonly page: Page;
  readonly introduction: HTMLElement;
  readonly letterBox: HTMLElement;
  readonly readingBar: HTMLElement;
  readonly accountGroup: HTMLElement;
  /** The original-colours view of a picture, above the scene. */
  readonly pictureDialog: HTMLElement;
  readonly say: Say;
  readonly play: (name: SoundName, pan?: number) => void;
  readonly heading: Heading;
  readonly contacts: Contacts;
  readonly unsentGroup: HTMLElement;
  /** The seal's impression shrinks away: the letter left, or was taken back. */
  readonly breakSeal: () => void;
  readonly reducedMotion: () => boolean;
  /** Where the pile is across the screen, for panning its sound. */
  readonly pilePan: () => number;
  readonly setPile: (letters: number) => void;
  /** How many letters the pile shows now. */
  readonly pileCount: () => number;
  /** The delivery of new letters on the desk. */
  readonly ceremony: Ceremony;
  /** The candle burns: quiet time. */
  readonly candle: () => boolean;
  /** The letter carried to the coffer or the brazier. */
  readonly carry: Carry;
  /** The strip with "Take it out" while a letter waits at the coffer or the brazier. */
  readonly heldStrip: HTMLElement;
  readonly heldButton: HTMLButtonElement;
}

export interface Mail {
  readonly pile: LetterPile;
  readonly boxes: { readonly kept: BoxControl; readonly burned: BoxControl };
  readonly sealer: Sealer;
  /** The paper on the page, when there is a bridge: edits, Escape and saving go through it. */
  readonly papers: Papers | null;
  /** The address line of the letter of introduction, when there is a bridge. */
  readonly addressLine: HTMLElement | null;
  /** New letters on their way from the door. */
  readonly arrivals: Arrivals;
  readonly dev: object;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const newRequest = () => crypto.randomUUID() as RequestId;

/** The account panel's line about the watch. A reconnect is not news: it never goes to the status line. */
function watchLine(host: string, state: WatchState, error: MailError | undefined): string {
  switch (state) {
    case 'watching':
      return 'Scriptorium is watching for new letters.';
    case 'polling':
      return `${host} cannot announce new letters. Scriptorium looks every 2 minutes.`;
    case 'reconnecting':
    case 'offline':
      return `Not connected to ${host}. Scriptorium tries again by itself.`;
    case 'stopped':
      return error?.sentence ?? '';
  }
}

/** The courier and the ceremony on this desk; `inbox` is where delivered letters go besides the pile. */
const arrivalsFor = (env: MailEnv, inbox: Pick<ArrivalsEnv, 'land' | 'holds' | 'announce' | 'ready'>) =>
  mountArrivals({
    ...inbox,
    ceremony: env.ceremony,
    candle: env.candle,
    say: env.say,
    play: env.play,
    pilePan: env.pilePan,
    grow: (n) => env.setPile(Math.min(PILE_MAX, env.pileCount() + n)),
  });

export function mountMail(env: MailEnv): Mail {
  const bridge = window.mail;
  if (!bridge) {
    const sentence = 'Open Scriptorium as an app to read mail.';
    // step 2's seal: it stamps, and says where sending is
    const sealer: Sealer = {
      warm: () => false,
      press: () =>
        env.heading.isEmpty()
          ? { kind: 'rock', sentence: 'Nothing to seal. The page is empty.' }
          : { kind: 'stamp', sentence: 'Sealed. Open Scriptorium as an app with a mail account to send.', warmUntil: null },
    };
    // no inbox: the dev hook's made-up letters change the pile alone
    const arrivals = arrivalsFor(env, { land: () => undefined, holds: () => false, announce: () => undefined, ready: () => true });
    const stub = (label: string, said: string): BoxControl => ({ label: () => label, activate: () => ({ said, opened: true }) });
    return {
      pile: { label: () => 'Letters: open Scriptorium as an app to read mail', activate: () => sentence },
      boxes: { kept: stub('Coffer: keep a letter', 'Nothing to keep yet.'), burned: stub('Brazier: burn a letter', 'Nothing to burn yet.') },
      sealer,
      papers: null,
      addressLine: null,
      arrivals,
      dev: { state: () => ({ bridge: false }) },
    };
  }
  return mountWithBridge(bridge, env);
}

function mountWithBridge(mail: MailApi, env: MailEnv): Mail {
  let account: AccountSummary | null = null;
  let keyring: KeyringState | null = null;
  let keyringSaid = false;
  let inbox: Inbox | null = null;
  /** The inbox holds letters before the loaded ones: "Older letters". */
  let inboxOlder = false;
  let fetch: Fetch = { kind: 'idle' };
  let thudAt = -Infinity;
  /** Why the account must sign in again, shown on the sheet when it opens. */
  let expiredBy: MailError | null = null;
  /** What main knows of the outgoing server: asked after the inbox is first fetched, and after the form. */
  let outgoing: { server: ServerSettings | null; suggestion: OutgoingServer | null; searching: boolean } | null = null;

  const failed = () => {
    const now = performance.now();
    if (now - thudAt < THUD_MS) return;
    thudAt = now;
    env.play('thud');
  };

  const sayKeyringOnce = () => {
    if (keyringSaid || !keyring || keyring.usable || !account) return;
    keyringSaid = true;
    env.say(KEYRING_SENTENCE[account.how]);
  };

  const accountControl = mountAccount(env.accountGroup, {
    remove: () => void removeAccount(),
    home: env.page.home,
    unsent: () => papers.count(),
    setName: async (name) => {
      if (!account) return;
      const result = await mail.setName(account.id, name);
      if (result.ok) account = result.value;
    },
  });

  const askOutgoing = async () => {
    if (!account) return;
    const id = account.id;
    const result = await mail.outgoing(id);
    if (result.ok && account?.id === id) outgoing = result.value;
  };

  const sheet: Sheet = mountSheet(env.introduction, {
    mail,
    signedIn: (signed) => {
      account = signed;
      expiredBy = null;
      outgoing = null;
      env.contacts.setOwn(signed.address);
      accountControl.show(signed);
      env.page.show('draft');
      env.play('bell');
      env.say(`Signed in as ${signed.address}.`);
      inbox = null;
      // the sentence about the keyring outlives the letter count, which the pile shows anyway
      void refresh(false).then(() => {
        if (!signed.remembered) sayKeyringOnce();
      });
    },
    putAside: () => env.page.show('draft'),
    failed,
    rustle: () => env.play('sheet'),
    outgoingSaved: () => {
      env.say('Outgoing server saved. Seal the letter again.');
      void askOutgoing();
    },
  });

  const papers: Papers = mountPapers({
    mail,
    heading: env.heading,
    unsentGroup: env.unsentGroup,
    account: () => account,
    onDraft: () => env.page.view() === 'draft',
    showDraft: () => {
      if (reading.state().kind !== 'closed') reading.close(true);
      env.page.show('draft');
    },
    home: env.page.home,
    noOutgoing: () => outgoing !== null && outgoing.server === null && !outgoing.searching,
    askOutgoing: (error) => {
      if (!account) return;
      const signed = account;
      env.page.show('introduction');
      const open = () => sheet.openOutgoing(signed, outgoing?.suggestion ?? null, error);
      if (outgoing) open();
      else void askOutgoing().then(open);
    },
    askSignIn: () => void showSheet(),
    expired: (error) => expire(error),
    breakSeal: env.breakSeal,
    say: env.say,
    play: (name) => env.play(name),
    failed,
    reducedMotion: env.reducedMotion,
    wroteTo: (people) => env.contacts.add(people, Date.now()),
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) papers.saveNow();
  });

  /** Reply, reply to all, or forward the open letter: the paper lies on the page. */
  const answerLetter = (kind: Answer, letter: LetterSummary, body: LetterBody, text: string) => {
    if (!account) return;
    const content = answer(kind, letter, body, text, account.address);
    const wordsOnly = kind === 'forward' && (body.pictures.length > 0 || body.attachments.length > 0);
    const note = wordsOnly ? 'Forwarding the words only. Scriptorium cannot forward pictures or attachments yet.' : undefined;
    papers.lay(content, kind === 'forward' ? 'to' : 'body', note);
  };

  /** The sign-in is over (Google withdrew it): the account stays, and the pile asks for a new sign-in. */
  const expire = (error: MailError) => {
    if (!account) return;
    account = { ...account, needsSignIn: true };
    expiredBy = error;
  };

  const pictures = mountPictures(env.pictureDialog);
  const cancelled = { ok: false as const, error: { kind: 'cancelled' as const, sentence: '' } };
  const reading: Reading = mountReading(env.letterBox, env.readingBar, {
    pictures,
    picture: (letter, part) => (account ? mail.picture(account.id, letter, part, newRequest()) : Promise.resolve(cancelled)),
    remotePicture: (url) => mail.remotePicture(url, newRequest()),
    list: (box) => (box === 'inbox' ? inbox && { letters: inbox.letters, total: inbox.total, older: inboxOlder } : keeping.list(box)),
    more: (box) => (box === 'inbox' ? void olderInbox() : keeping.more(box)),
    look: (box) => (box === 'inbox' ? void refresh(true) : keeping.look(box)),
    moveKey: (what) => keeping.moveKey(what),
    putBack: (letter) => keeping.putBack(letter),
    gone: (box: Box) => (box === 'inbox' ? void refresh(false) : keeping.look(box)),
    body: async (letter) => {
      if (!account) return { ok: false, error: { kind: 'cancelled', sentence: '' } };
      const result = await mail.body(account.id, letter, newRequest());
      if (!result.ok && result.error.kind === 'sign-in-expired') expire(result.error);
      if (result.ok) {
        const { to, cc, replyTo } = result.value.heading;
        env.contacts.add([...replyTo, ...to, ...cc], Date.now());
      }
      return result;
    },
    markRead: (letter) => markRead(letter),
    showLetterBox: (shown) => {
      if (shown) papers.saveNow();
      env.page.show(shown ? 'letter' : 'draft');
    },
    own: () => account?.address ?? '',
    answer: answerLetter,
    openLink: (href) => void mail.openLink(href),
    say: env.say,
    play: (name) => env.play(name),
    failed,
  });

  const keeping = mountKeeping({
    mail,
    account: () => account,
    setAccount: (next) => {
      account = next;
    },
    inbox: () => inbox,
    inboxChanged: () => {
      env.setPile(pileSize());
      reading.changed();
    },
    refresh: () => void refresh(false, true),
    reading: () => reading,
    carry: env.carry,
    say: env.say,
    play: (name) => env.play(name),
    failed,
    strip: env.heldStrip,
    stripButton: env.heldButton,
  });

  const pileSize = () => {
    if (!inbox || inbox.letters.length === 0) return 0;
    return inbox.unseen > 0 ? Math.min(PILE_MAX, inbox.unseen) : 1; // one letter stays to click
  };

  function markRead(letter: LetterSummary) {
    if (!account || letter.seen) return;
    letter.seen = true;
    if (letter.box === 'inbox' && inbox) {
      inbox.unseen = Math.max(0, inbox.unseen - 1);
      env.setPile(pileSize());
    }
    void mail.markSeen(account.id, letter).then((r) => {
      if (!r.ok) console.warn(`The server did not keep a letter as read: ${r.error.kind}`);
    });
  }

  /** The server's totals from the newest announcement, for the inbox the delivery changes. */
  let totals: { total: number; unseen: number } | null = null;
  const arrivals = arrivalsFor(env, {
    land: (delivery) => {
      if (!inbox) return;
      const known = new Set(inbox.letters.map(key));
      const added = delivery.letters.filter((l) => !known.has(key(l)));
      inbox = {
        letters: [...added, ...inbox.letters],
        total: totals?.total ?? inbox.total + added.length,
        unseen: totals?.unseen ?? inbox.unseen + added.filter((l) => !l.seen).length,
      };
      for (const l of added) env.contacts.add([l.from], Date.parse(l.date));
      env.setPile(pileSize());
      reading.changed();
    },
    holds: (ref) => inbox?.letters.some((l) => key(l) === key(ref)) ?? false,
    ready: () => inbox !== null,
    announce: (letters) => {
      if (account) void mail.announce(account.id, letters.map(({ box, uidValidity, uid }) => ({ box, uidValidity, uid })));
    },
  });
  mail.onMail((event) => {
    if (!account || event.account !== account.id) return;
    switch (event.kind) {
      case 'arrived':
        totals = { total: event.total, unseen: event.unseen };
        arrivals.heard(event.letters, event.fresh);
        return;
      case 'rebuilt':
        void refresh(false);
        return;
      case 'changed':
        void refresh(false, true);
        return;
      case 'read': {
        // another device read or unread letters: no sound and no sentence
        const told = new Map(event.letters.map((l) => [key(l.ref), l.seen]));
        for (const l of inbox?.letters ?? []) {
          const seen = told.get(key(l));
          if (seen === undefined || seen === l.seen) continue;
          l.seen = seen;
          if (inbox) inbox.unseen = Math.max(0, inbox.unseen + (seen ? -1 : 1));
        }
        keeping.seen(event.letters);
        env.setPile(pileSize());
        reading.changed();
        return;
      }
      case 'watch':
        arrivals.watchState(event.state);
        accountControl.watching(watchLine(account.server.host, event.state, event.error));
        if (event.error?.kind === 'sign-in-expired') expire(event.error);
        return;
    }
  });

  /** A quiet fetch asked for while another ran: it runs once that one ends. */
  let quietAgain = false;
  /**
   * Fetches the newest 30 of the inbox. `quiet`: another device changed the inbox, so no sound and
   * no sentence whatever comes.
   */
  async function refresh(asked: boolean, quiet = false): Promise<void> {
    if (!account || account.needsSignIn) return;
    if (fetch.kind === 'fetching') {
      quietAgain ||= quiet;
      return;
    }
    const request = newRequest();
    fetch = { kind: 'fetching', request, asked };
    const result = await mail.inbox(account.id, request);
    if (fetch.kind !== 'fetching' || fetch.request !== request) return; // the account went
    if (!result.ok) {
      if (result.error.kind === 'cancelled') {
        fetch = { kind: 'idle' };
        return;
      }
      if (result.error.kind === 'sign-in-expired') {
        expire(result.error);
        fetch = { kind: 'idle' };
      } else fetch = { kind: 'failed', error: result.error };
      if (!quiet) {
        env.say(result.error.sentence);
        failed();
      }
      return;
    }
    const known = new Set((inbox?.letters ?? []).map(key));
    const arrived = result.value.letters.filter((l) => !known.has(key(l))).length;
    // a letter waiting at the coffer or the brazier is still in the server's inbox
    const shown = keeping.without(result.value.letters);
    inbox = { ...result.value, letters: shown, total: result.value.total - (result.value.letters.length - shown.length) };
    inboxOlder = result.value.total > result.value.letters.length;
    totals = null;
    fetch = { kind: 'fetched' };
    arrivals.fetched(inbox.letters);
    for (const l of inbox.letters) env.contacts.add([l.from], Date.parse(l.date));
    if (!outgoing) void askOutgoing();
    env.setPile(pileSize());
    reading.changed();
    // the folders are read with the inbox: the coffer and the brazier learn whether they must ask
    const id = account.id;
    void mail.accounts().then((state) => {
      const fresh = state.accounts.find((a) => a.id === id);
      if (fresh && account?.id === id) account = { ...fresh, needsSignIn: account.needsSignIn };
    });
    if (quietAgain) {
      quietAgain = false;
      void refresh(false, true);
    }
    if (quiet) return;
    if (arrived > 0) {
      env.play('letter-lay', env.pilePan());
      env.say(`${plural(inbox.total, 'letter', 'letters')}, ${inbox.unseen} unread.`);
    } else if (asked) env.say('No new letters.');
  }

  /** The 30 inbox letters before the oldest loaded. */
  let fetchingOlder = false;
  async function olderInbox(): Promise<void> {
    const oldest = inbox?.letters.at(-1);
    if (!account || !oldest || fetchingOlder) return;
    fetchingOlder = true;
    const result = await mail.letters(account.id, 'inbox', oldest, newRequest());
    fetchingOlder = false;
    if (!inbox || !result.ok) {
      if (!result.ok && result.error.kind !== 'cancelled') {
        env.say(result.error.sentence, undefined, result.error.detail);
        failed();
      }
      return;
    }
    const known = new Set(inbox.letters.map(key));
    inbox.letters.push(...keeping.without(result.value.letters).filter((l) => !known.has(key(l))));
    inboxOlder = result.value.older;
    reading.changed();
  }

  /** The sheet, at the address or at the sign-in of an account that needs it again. */
  async function showSheet() {
    env.page.show('introduction');
    if (account?.needsSignIn) {
      const found = await mail.discover(account.address, newRequest());
      if (found.ok && account) sheet.open({ found: found.value, server: account.server, ...(expiredBy ? { error: expiredBy } : {}) });
      else sheet.open();
    } else sheet.open();
  }

  async function removeAccount() {
    if (!account) return;
    const { id, address, how } = account;
    account = null;
    expiredBy = null;
    outgoing = null;
    papers.forgetAccount();
    env.contacts.forget();
    arrivals.forget();
    keeping.forget();
    inbox = null;
    fetch = { kind: 'idle' };
    reading.forget();
    env.setPile(0);
    accountControl.show(null);
    const removed = await mail.removeAccount(id);
    if (how === 'google' && removed.ok) {
      env.say(
        removed.value.revoked
          ? `Removed ${address}. Google has withdrawn Scriptorium's access.`
          : `Removed ${address}. To withdraw Scriptorium's access at Google, open myaccount.google.com/connections.`,
      );
    }
    void showSheet();
  }

  const firstUnread = () => inbox?.letters.findIndex((l) => !l.seen) ?? -1;

  const pile: LetterPile = {
    label: () => {
      if (!account) return 'Letters: no account yet';
      if (account.needsSignIn) return 'Letters: sign in again';
      if (fetch.kind === 'fetching') return 'Letters: looking for letters';
      if (fetch.kind === 'failed') return 'Letters: could not reach the server';
      if (!inbox) return 'Letters: looking for letters';
      return inbox.unseen > 0 ? `Letters: ${inbox.unseen} unread` : 'Letters: nothing new';
    },
    activate: () => {
      if (!account || account.needsSignIn) {
        void showSheet();
        return null;
      }
      if (fetch.kind === 'failed') {
        void refresh(true);
        return null;
      }
      if (!inbox) return null;
      const unread = firstUnread();
      if (unread >= 0) {
        reading.open('inbox', unread);
        return null;
      }
      if (reading.state().kind === 'letter') return 'No unread letters.';
      reading.openList('inbox');
      return null;
    },
  };

  // F5 and Ctrl+R look for letters and never reload the page
  addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'F5' && !(e.ctrlKey && !e.shiftKey && e.code === 'KeyR')) return;
      e.preventDefault();
      void refresh(true);
    },
    true,
  );

  // at launch: the stored account, or the sheet
  env.setPile(0);
  void mail.accounts().then((state) => {
    keyring = state.keyring;
    account = state.accounts[0] ?? null;
    if (account) env.contacts.setOwn(account.address);
    accountControl.show(account);
    if (!account) {
      void showSheet();
      return;
    }
    const launched = papers.launch();
    if (account.needsSignIn) {
      sayKeyringOnce();
      void showSheet();
      void launched.then((said) => said && env.say(said.text, said.hold));
      return;
    }
    // after the inbox's own sentence, so it is the one that stays
    void Promise.all([launched, refresh(false)]).then(([said]) => said && env.say(said.text, said.hold));
  });

  return {
    pile,
    boxes: keeping.boxes,
    sealer: { press: papers.press, warm: papers.warm },
    papers,
    addressLine: sheet.addressLine,
    arrivals,
    dev: {
      state: () => {
        const r = reading.state();
        const letter = reading.letter();
        return { bridge: true, account, keyring, inbox, letter, fetch, outgoing, reading: r, sheet: sheet.state(), view: env.page.view() };
      },
      papers: papers.dev,
      open: (uid: number, box: Box = 'inbox') => {
        const list = box === 'inbox' ? inbox?.letters : keeping.list(box)?.letters;
        const index = list?.findIndex((l) => l.uid === uid) ?? -1;
        if (index >= 0) reading.open(box, index);
      },
      /** Moves the inbox letter with this UID at once, with no wait. */
      move: async (uid: number, to: Box) => {
        const letter = inbox?.letters.find((l) => l.uid === uid);
        if (!account || !letter) return null;
        const { box, uidValidity } = letter;
        return mail.move(account.id, { box, uidValidity, uid }, to, newRequest());
      },
      page: (box: Box) => (box === 'inbox' ? (inbox && { ...inbox, older: inboxOlder }) : keeping.list(box)),
      moving: keeping.dev,
      refresh: () => refresh(true),
      blocked: () => window.scriptoriumDev?.blocked() ?? Promise.resolve(null),
      remoteFetches: () => window.scriptoriumDev?.remoteFetches() ?? Promise.resolve(null),
      allowRemotePictures: (on: boolean) => pictures.dev.allowRemote(on),
      pictures: () => pictures.dev.state(),
      probe: (url: string) => {
        const img = document.createElement('img');
        img.src = url;
        document.body.append(img);
      },
    },
  };
}
