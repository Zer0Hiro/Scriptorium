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
  | 'picture-unreachable'
  | 'bad-letter'
  | 'no-outgoing-server'
  | 'recipient-refused'
  | 'send-refused'
  | 'too-large'
  | 'sending-limit'
  | 'too-many'
  | 'not-sent'
  | 'cannot-move'
  | 'no-folder'
  | 'too-many-moves'
  | 'cannot-save'
  | 'file-too-large'
  | 'cannot-open'
  | 'too-many-saves';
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
  /** The name the account's letters go out under; '' for none. */
  name: string;
  /** Whether the coffer and the brazier have their folders, and whether the server can move one letter alone. */
  folders: { kept: FolderState; burned: FolderState; canMove: boolean };
}
/** Whether a box has its folder. `ask`: the user must agree to `path` first, a folder that exists or one to make. */
export type FolderState = { state: 'ready' } | { state: 'ask'; path: string; exists: boolean };
export interface KeyringState {
  usable: boolean;
  backend: string;
}

/** The three places a letter can be. Main turns each into a folder path. */
export type Box = 'inbox' | 'kept' | 'burned';
export interface LetterRef {
  box: Box;
  uidValidity: string;
  uid: number;
}
export interface Correspondent {
  name: string;
  address: string;
}
/** What kind of mail a letter is, by its list headers. */
export type Sort = 'letter' | 'leaflet';
export interface LetterSummary extends LetterRef {
  from: Correspondent;
  subject: string;
  date: string;
  seen: boolean;
  attachments: number;
  /** The first recipient, for a row whose sender is the account itself. */
  to: Correspondent | null;
  sort: Sort;
}
/** Thirty letters of a box, newest first. `older`: the box holds letters before these. */
export interface Page {
  box: Box;
  letters: LetterSummary[];
  total: number;
  older: boolean;
}
export interface Inbox {
  letters: LetterSummary[];
  total: number;
  unseen: number;
}
/** A file that came with a letter. `part` is its IMAP part number. */
export interface Attachment {
  part: string;
  name: string;
  type: string;
  bytes: number;
}
export type SavedId = string & { readonly __brand: 'SavedId' };
/** A file main saved in this session. `folder` is the folder's own name, never its path. */
export interface Saved {
  id: SavedId;
  name: string;
  folder: string;
  opens: boolean;
  program: boolean;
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

/** What a reply or a forward needs from the letter it answers. */
export interface LetterHeading {
  messageId: string | null;
  references: string[];
  replyTo: Correspondent[];
  to: Correspondent[];
  cc: Correspondent[];
}

export interface LetterBody {
  ref: LetterRef;
  /**
   * Each part as the server sent it, or null when the letter has none. A plain part of white space is
   * null. `html` must be sanitised before it touches the DOM: the renderer decides which form shows.
   */
  content: { text: string | null; html: string | null };
  truncated: { text: boolean; html: boolean };
  attachments: Attachment[];
  pictures: PicturePart[];
  heading: LetterHeading;
}

export type PaperId = string & { readonly __brand: 'PaperId' };
/** What ties a reply or a forward to the letter it answers. */
export interface Thread {
  kind: 'reply' | 'forward';
  inReplyTo: string | null;
  references: string[];
}
/** What the user wrote, as typed. `to` and `cc` are the lines' own text: main parses them again. */
export interface PaperContent {
  to: string;
  cc: string;
  subject: string;
  text: string;
  thread: Thread | null;
}
export type PaperStatus =
  | { kind: 'draft' }
  | { kind: 'sealed'; leavesAt: string } // the wax is warm
  | { kind: 'waiting'; since: string; nextTry: string | null; error: MailError | null } // will be tried again
  | { kind: 'sending' }
  | { kind: 'returned'; error: MailError }; // needs the user
export type EnclosureId = string & { readonly __brand: 'EnclosureId' };
/** A file that goes with a paper. Its bytes stay in main. */
export interface Enclosure {
  id: EnclosureId;
  name: string;
  bytes: number;
}
/** A file that was not enclosed, and why. */
export interface LeftOut {
  name: string;
  why: 'too-large' | 'too-many' | 'not-a-file' | 'unreadable';
  /** For `too-large`, when it is known: the file's own size, for the sentence. */
  bytes?: number;
}
export interface Enclosed {
  paper: Paper;
  left: LeftOut[];
}
export interface Paper {
  id: PaperId;
  account: AccountId;
  content: PaperContent;
  status: PaperStatus;
  changed: string;
  enclosures: Enclosure[];
}
export type SentCopy = 'provider' | 'filed' | 'later' | 'none';
export type PaperEvent =
  | { kind: 'changed'; paper: Paper }
  | { kind: 'sent'; id: PaperId; to: Correspondent[]; refused: Correspondent[]; copy: SentCopy };
export type OutgoingServer = Omit<ServerSettings, 'username'>;

/** What the watch on an account's inbox is doing. */
export type WatchState = 'watching' | 'polling' | 'reconnecting' | 'offline' | 'stopped';
export type MailEvent =
  | { kind: 'arrived'; account: AccountId; letters: LetterSummary[]; total: number; unseen: number; fresh: boolean }
  | { kind: 'rebuilt'; account: AccountId } // fetch the inbox again
  | { kind: 'watch'; account: AccountId; state: WatchState; error?: MailError }
  | { kind: 'read'; account: AccountId; letters: { ref: LetterRef; seen: boolean }[] } // read or unread elsewhere
  | { kind: 'changed'; account: AccountId }; // removed elsewhere: fetch the inbox quietly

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
  papers(): Promise<Paper[]>;
  /** Makes a draft, or changes one. A sealed or returned paper becomes a draft again. Refused while it is waiting or sending. */
  savePaper(input: { id: PaperId | null; account: AccountId; content: PaperContent }): Promise<Result<Paper>>;
  discardPaper(id: PaperId): Promise<Result<null>>;
  /** Checks the letter and marks it sealed. Sends nothing. */
  seal(id: PaperId, leavesAt: string): Promise<Result<Paper>>;
  /** A sealed or waiting paper becomes a draft. Refused while it is sending. */
  takeBack(id: PaperId): Promise<Result<Paper>>;
  /** A sealed or waiting paper goes now. Resolves when it is queued. What happens next comes through `onPaper`. */
  send(id: PaperId): Promise<Result<null>>;
  onPaper(listener: (event: PaperEvent) => void): void;
  /** The outgoing server, or what to put in the form when none is known. */
  outgoing(id: AccountId): Promise<Result<{ server: ServerSettings | null; suggestion: OutgoingServer | null; searching: boolean }>>;
  /** Signs in to the outgoing server once, then keeps it. */
  saveOutgoing(id: AccountId, server: OutgoingServer, request: RequestId): Promise<Result<null>>;
  setName(id: AccountId, name: string): Promise<Result<AccountSummary>>;
  onMail(listener: (event: MailEvent) => void): void;
  /** Shows one desktop notification for these letters, or takes it away when the list is empty. */
  announce(id: AccountId, letters: LetterRef[]): Promise<void>;
  /** The newest 30 of a box, or the 30 before `before`. */
  letters(id: AccountId, box: Box, before: LetterRef | null, request: RequestId): Promise<Result<Page>>;
  /** Moves one letter. `moved` is its reference in `to`, when the server told. */
  move(id: AccountId, ref: LetterRef, to: Box, request: RequestId): Promise<Result<{ moved: LetterRef | null }>>;
  /** The user agreed to the folder that `folders` asked about: use it, or make it. */
  confirmFolder(id: AccountId, box: 'kept' | 'burned', request: RequestId): Promise<Result<AccountSummary>>;
  /** Saves one attachment or picture part to the Downloads folder. Main reads the name from the server. */
  saveAttachment(id: AccountId, ref: LetterRef, part: string, request: RequestId): Promise<Result<Saved>>;
  /** Opens a file saved in this session with the system's handler, when its type allows. */
  openSaved(id: SavedId): Promise<Result<null>>;
  /** Shows a saved file in the file manager. */
  showSaved(id: SavedId): Promise<Result<null>>;
  /** Shows the system's file chooser and encloses what the user picks. Main reads the files. */
  chooseEnclosures(paper: PaperId): Promise<Result<Enclosed>>;
  /** Encloses bytes that a drop or a paste gave the page. */
  encloseBytes(paper: PaperId, name: string, data: Uint8Array): Promise<Result<Enclosed>>;
  /** Encloses parts of a letter on the server, for a forward. Main fetches them. */
  encloseParts(paper: PaperId, id: AccountId, ref: LetterRef, parts: string[], request: RequestId): Promise<Result<Enclosed>>;
  unenclose(paper: PaperId, enclosure: EnclosureId): Promise<Result<Paper>>;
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
  papers: 'mail:papers',
  savePaper: 'mail:save-paper',
  discardPaper: 'mail:discard-paper',
  seal: 'mail:seal',
  takeBack: 'mail:take-back',
  send: 'mail:send',
  onPaper: 'mail:paper',
  outgoing: 'mail:outgoing',
  saveOutgoing: 'mail:save-outgoing',
  setName: 'mail:set-name',
  onMail: 'mail:mail',
  announce: 'mail:announce',
  letters: 'mail:letters',
  move: 'mail:move',
  confirmFolder: 'mail:confirm-folder',
  saveAttachment: 'mail:save-attachment',
  openSaved: 'mail:open-saved',
  showSaved: 'mail:show-saved',
  chooseEnclosures: 'mail:choose-enclosures',
  encloseBytes: 'mail:enclose-bytes',
  encloseParts: 'mail:enclose-parts',
  unenclose: 'mail:unenclose',
} as const satisfies Record<keyof MailApi, `mail:${string}`>;

/** Dev builds only: how many requests the filter in main has cancelled. */
export const DEV_BLOCKED = 'dev:blocked';
/** Dev builds only: how many remote picture requests main has made. */
export const DEV_REMOTE_FETCHES = 'dev:remote-fetches';
/** Dev builds only: hides the window and shows it again after that many seconds. */
export const DEV_HIDE = 'dev:hide';
/** Dev builds only: the next file chooser takes these paths and shows no window. */
export const DEV_PICK = 'dev:pick';
/** Dev builds only: drops these files on the middle of the window, through the debugger. */
export const DEV_DROP = 'dev:drop';
/** Passed to the renderer process in dev, so the preload exposes `window.scriptoriumDev`. */
export const DEV_FLAG = '--scriptorium-dev';
