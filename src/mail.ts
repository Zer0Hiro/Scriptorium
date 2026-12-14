// Mail in the renderer: the account, the inbox, and what the letters object says and does.
// The bridge is optional: in a plain browser `window.mail` is undefined and the desk is step 2.
import { mountAccount } from './account';
import type { LetterPile } from './objects';
import type { Page } from './page';
import { mountPictures } from './pictures';
import { mountReading, type Reading } from './reading';
import { mountSheet, type Sheet } from './sheet';
import type { AccountSummary, Inbox, KeyringState, LetterSummary, MailApi, MailError, RequestId } from './shared/ipc';
import type { SoundName } from './sound';

declare global {
  interface Window {
    mail?: MailApi;
    scriptoriumDev?: { blocked(): Promise<number>; remoteFetches(): Promise<number> };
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
  readonly say: (text: string) => void;
  readonly play: (name: SoundName, pan?: number) => void;
  /** Where the pile is across the screen, for panning its sound. */
  readonly pilePan: () => number;
  readonly setPile: (letters: number) => void;
}

export interface Mail {
  readonly pile: LetterPile;
  /** The address line of the letter of introduction, when there is a bridge. */
  readonly addressLine: HTMLElement | null;
  readonly dev: object;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const newRequest = () => crypto.randomUUID() as RequestId;

export function mountMail(env: MailEnv): Mail {
  const bridge = window.mail;
  if (!bridge) {
    const sentence = 'Open Scriptorium as an app to read mail.';
    return {
      pile: { label: () => 'Letters: open Scriptorium as an app to read mail', activate: () => sentence },
      addressLine: null,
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
  let fetch: Fetch = { kind: 'idle' };
  let thudAt = -Infinity;
  /** Why the account must sign in again, shown on the sheet when it opens. */
  let expiredBy: MailError | null = null;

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

  const accountControl = mountAccount(env.accountGroup, () => void removeAccount(), env.page.home);

  const sheet: Sheet = mountSheet(env.introduction, {
    mail,
    signedIn: (signed) => {
      account = signed;
      expiredBy = null;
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
  });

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
    inbox: () => inbox,
    body: async (letter) => {
      if (!account) return { ok: false, error: { kind: 'cancelled', sentence: '' } };
      const result = await mail.body(account.id, letter, newRequest());
      if (!result.ok && result.error.kind === 'sign-in-expired') expire(result.error);
      return result;
    },
    markRead: (letter) => markRead(letter),
    refresh: () => void refresh(true),
    showLetterBox: (shown) => env.page.show(shown ? 'letter' : 'draft'),
    openLink: (href) => void mail.openLink(href),
    say: env.say,
    play: (name) => env.play(name),
    failed,
  });

  const pileSize = () => {
    if (!inbox || inbox.letters.length === 0) return 0;
    return inbox.unseen > 0 ? Math.min(PILE_MAX, inbox.unseen) : 1; // one letter stays to click
  };

  function markRead(letter: LetterSummary) {
    if (!account || !inbox || letter.seen) return;
    letter.seen = true;
    inbox.unseen = Math.max(0, inbox.unseen - 1);
    env.setPile(pileSize());
    void mail.markSeen(account.id, letter).then((r) => {
      if (!r.ok) console.warn(`The server did not keep a letter as read: ${r.error.kind}`);
    });
  }

  async function refresh(asked: boolean): Promise<void> {
    if (!account || account.needsSignIn || fetch.kind === 'fetching') return;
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
      env.say(result.error.sentence);
      failed();
      return;
    }
    const known = new Set((inbox?.letters ?? []).map((l) => `${l.uidValidity}:${l.uid}`));
    const arrived = result.value.letters.filter((l) => !known.has(`${l.uidValidity}:${l.uid}`)).length;
    inbox = result.value;
    fetch = { kind: 'fetched' };
    env.setPile(pileSize());
    reading.inboxChanged();
    if (arrived > 0) {
      env.play('letter-lay', env.pilePan());
      env.say(`${plural(inbox.total, 'letter', 'letters')}, ${inbox.unseen} unread.`);
    } else if (asked) env.say('No new letters.');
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
        reading.open(unread);
        return null;
      }
      if (reading.state().kind === 'letter') return 'No unread letters.';
      reading.openList();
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
    accountControl.show(account);
    if (!account) {
      void showSheet();
      return;
    }
    if (account.needsSignIn) {
      sayKeyringOnce();
      void showSheet();
      return;
    }
    void refresh(false);
  });

  return {
    pile,
    addressLine: sheet.addressLine,
    dev: {
      state: () => ({ bridge: true, account, keyring, inbox, fetch, reading: reading.state(), sheet: sheet.state(), view: env.page.view() }),
      open: (uid: number) => {
        const index = inbox?.letters.findIndex((l) => l.uid === uid) ?? -1;
        if (index >= 0) reading.open(index);
      },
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
