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
  | 'unknown';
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
export type SignIn =
  | { how: 'app-password'; provider: string; helpUrl: string; note: string }
  | { how: 'password' }
  | { how: 'bridge'; note: string }
  | { how: 'not-yet'; note: string }; // OAuth providers, until step 3b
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
  remembered: boolean;
  needsPassword: boolean;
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
export interface LetterBody {
  ref: LetterRef;
  /** `html` is exactly what the server sent. The renderer must sanitise it before it touches the DOM. */
  content: { kind: 'text'; text: string } | { kind: 'html'; html: string } | { kind: 'empty' };
  truncated: boolean;
  attachments: Attachment[];
}

export interface MailApi {
  accounts(): Promise<{ accounts: AccountSummary[]; keyring: KeyringState }>;
  discover(address: string, request: RequestId): Promise<Result<Discovery>>;
  signIn(input: { address: string; password: string; server: ServerSettings }, request: RequestId): Promise<Result<AccountSummary>>;
  removeAccount(id: AccountId): Promise<Result<null>>;
  inbox(id: AccountId, request: RequestId): Promise<Result<Inbox>>;
  body(id: AccountId, ref: LetterRef, request: RequestId): Promise<Result<LetterBody>>;
  markSeen(id: AccountId, ref: LetterRef): Promise<Result<null>>;
  cancel(request: RequestId): Promise<void>;
  openLink(url: string): Promise<void>;
}

export const CHANNEL = {
  accounts: 'mail:accounts',
  discover: 'mail:discover',
  signIn: 'mail:sign-in',
  removeAccount: 'mail:remove-account',
  inbox: 'mail:inbox',
  body: 'mail:body',
  markSeen: 'mail:mark-seen',
  cancel: 'mail:cancel',
  openLink: 'mail:open-link',
} as const satisfies Record<keyof MailApi, `mail:${string}`>;

/** Dev builds only: how many requests the filter in main has cancelled. */
export const DEV_BLOCKED = 'dev:blocked';
/** Passed to the renderer process in dev, so the preload exposes `window.scriptoriumDev`. */
export const DEV_FLAG = '--scriptorium-dev';
