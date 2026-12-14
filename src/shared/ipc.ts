// The contract between the renderer and the main process: types and channel names only.

export type AccountId = string & { readonly __brand: 'AccountId' };
export type RequestId = string & { readonly __brand: 'RequestId' };
export type Result<T> = { ok: true; value: T } | { ok: false; error: MailError };

export type MailErrorKind =
  | 'offline'
  | 'host-not-found'
  | 'refused'
  | 'timeout'
  | 'wrong-security'
  | 'certificate'
  | 'no-encryption'
  | 'sign-in-refused'
  | 'no-inbox'
  | 'letter-gone'
  | 'cancelled'
  | 'unknown'
  | 'sign-in-expired'
  | 'not-a-picture'
  | 'picture-too-large'
  | 'picture-unreachable';
/** `sentence` is what the user reads. `detail` is the server's own words, shown small under it. */
export interface MailError {
  kind: MailErrorKind;
  sentence: string;
  detail?: string;
}

export type Security = 'tls' | 'starttls';
export interface ServerSettings {
  host: string;
  port: number;
  security: Security;
  username: string;
}
export type AppPassword = { how: 'app-password'; provider: string; helpUrl: string; note: string };
export type SignIn =
  | { how: 'oauth'; provider: 'google'; name: string; testing: boolean; otherwise: AppPassword }
  | AppPassword
  | { how: 'password' }
  | { how: 'bridge'; note: string }
  | { how: 'not-yet'; note: string }; // Microsoft, until it is built
export interface Discovery {
  address: string;
  signIn: SignIn;
  server: ServerSettings | null;
  foundBy: 'table' | 'ispdb' | 'autoconfig' | 'mx' | 'srv' | 'nothing';
}

export interface AccountSummary {
  id: AccountId;
  address: string;
  server: ServerSettings;
  how: 'password' | 'google';
  remembered: boolean;
  /** No password or refresh token in hand: the sheet must ask again. */
  needsSignIn: boolean;
}
export interface KeyringState {
  usable: boolean;
  backend: string;
}

export interface LetterRef {
  uidValidity: string;
  uid: number;
}
export interface Correspondent {
  name: string;
  address: string;
}
export interface LetterSummary extends LetterRef {
  from: Correspondent;
  subject: string;
  date: string;
  seen: boolean;
  attachments: number;
}
export interface Inbox {
  letters: LetterSummary[];
  total: number;
  unseen: number;
}
export interface Attachment {
  name: string;
  type: string;
  bytes: number;
}
export type PictureType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
/** A picture the message carries. `part` is its IMAP part number. `cid` has no angle brackets. */
export interface PicturePart {
  part: string;
  name: string;
  bytes: number;
  cid: string | null;
}
/** What main gives back: the bytes as they are, with what their header says. */
export interface Picture {
  type: PictureType;
  width: number;
  height: number;
  data: Uint8Array<ArrayBuffer>;
}

export interface LetterBody {
  ref: LetterRef;
  /** `html` is exactly what the server sent. The renderer must sanitise it before it touches the DOM. */
  content: { kind: 'text'; text: string } | { kind: 'html'; html: string } | { kind: 'empty' };
  truncated: boolean;
  attachments: Attachment[];
  pictures: PicturePart[];
}

export interface MailApi {
  accounts(): Promise<{ accounts: AccountSummary[]; keyring: KeyringState }>;
  discover(address: string, request: RequestId): Promise<Result<Discovery>>;
  signIn(input: { address: string; password: string; server: ServerSettings }, request: RequestId): Promise<Result<AccountSummary>>;
  /** Opens the system browser, waits for Google, then signs in to IMAP. Resolves when that is done or stopped. */
  signInWithBrowser(input: { address: string; server: ServerSettings }, request: RequestId): Promise<Result<AccountSummary>>;
  /** Opens the browser again on the sign-in that `request` started. Does nothing if that sign-in is over. */
  reopenBrowser(request: RequestId): Promise<void>;
  /** `revoked`: for an OAuth account, whether the provider confirmed it withdrew the access. */
  removeAccount(id: AccountId): Promise<Result<{ revoked: boolean | null }>>;
  inbox(id: AccountId, request: RequestId): Promise<Result<Inbox>>;
  body(id: AccountId, ref: LetterRef, request: RequestId): Promise<Result<LetterBody>>;
  markSeen(id: AccountId, ref: LetterRef): Promise<Result<null>>;
  picture(id: AccountId, ref: LetterRef, part: string, request: RequestId): Promise<Result<Picture>>;
  remotePicture(url: string, request: RequestId): Promise<Result<Picture>>;
  cancel(request: RequestId): Promise<void>;
  openLink(url: string): Promise<void>;
}

export const CHANNEL = {
  accounts: 'mail:accounts',
  discover: 'mail:discover',
  signIn: 'mail:sign-in',
  signInWithBrowser: 'mail:sign-in-with-browser',
  reopenBrowser: 'mail:reopen-browser',
  removeAccount: 'mail:remove-account',
  inbox: 'mail:inbox',
  body: 'mail:body',
  markSeen: 'mail:mark-seen',
  picture: 'mail:picture',
  remotePicture: 'mail:remote-picture',
  cancel: 'mail:cancel',
  openLink: 'mail:open-link',
} as const satisfies Record<keyof MailApi, `mail:${string}`>;

/** Dev builds only: how many requests the filter in main has cancelled. */
export const DEV_BLOCKED = 'dev:blocked';
/** Dev builds only: how many remote picture requests main has made. */
export const DEV_REMOTE_FETCHES = 'dev:remote-fetches';
/** Passed to the renderer process in dev, so the preload exposes `window.scriptoriumDev`. */
export const DEV_FLAG = '--scriptorium-dev';
