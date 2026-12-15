// One pure function from what imapflow (or our own code) threw to a sentence the user reads.
import type { MailError, ServerSettings } from '../shared/ipc.ts';
import { OAuthFailure, Unreachable } from './oauth.ts';
import { FileFailure } from './files.ts';
import { PictureFailure } from './pictures.ts';
import { providerForHost } from './providers.ts';

export interface ErrorContext {
  readonly server: Pick<ServerSettings, 'host' | 'port'>;
  /** `net.isOnline()` at the time of the failure. */
  readonly online: boolean;
  /** For a browser sign-in: the account's address and whether the client is in Google's testing mode. */
  readonly oauth?: { readonly address: string; readonly testing: boolean };
  /** For a move, or for a letter read in the kept or burned folder: which folder it concerns. */
  readonly folder?: { readonly box: 'kept' | 'burned'; readonly moving: boolean };
}

/** Thrown by our own IMAP code for the states imapflow has no error for. */
export class MailFailure extends Error {
  readonly kind: 'letter-gone' | 'no-inbox' | 'no-folder' | 'cannot-move' | 'too-many-moves' | 'cancelled';
  constructor(kind: MailFailure['kind']) {
    super(kind);
    this.kind = kind;
  }
}

const DETAIL_MAX = 200;
const LOOPBACK = /^(?:127\.\d+\.\d+\.\d+|::1|localhost)$/i;

const CERTIFICATE = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);
const TIMEOUT = new Set(['CONNECT_TIMEOUT', 'ETIMEOUT', 'ETIMEDOUT']);
const WRONG_SECURITY = new Set(['ERR_SSL_WRONG_VERSION_NUMBER', 'GREETING_TIMEOUT']);

export function isLoopback(host: string): boolean {
  return LOOPBACK.test(host);
}

const field = (err: unknown, name: string): unknown =>
  typeof err === 'object' && err !== null ? (err as Record<string, unknown>)[name] : undefined;

/** The server's own words, cut to what the sheet shows. A refused token adds the server's decoded status. */
function serverWords(err: unknown): string | undefined {
  const text = field(err, 'responseText');
  const status = field(field(err, 'oauthError'), 'status');
  const words = [text, status].filter((w): w is string => typeof w === 'string' && w.trim() !== '').map((w) => w.trim());
  return words.length ? words.join(' ').slice(0, DETAIL_MAX) : undefined;
}

export const CANCELLED: MailError = { kind: 'cancelled', sentence: '' };

/** The renderer names the picture in its own sentence; these stand when it has no name. */
const PICTURE_ERRORS: Record<PictureFailure['kind'], MailError> = {
  'not-a-picture': { kind: 'not-a-picture', sentence: 'This is not a picture Scriptorium can show.' },
  'picture-too-large': { kind: 'picture-too-large', sentence: 'This picture is too large to show here.' },
  'picture-unreachable': { kind: 'picture-unreachable', sentence: 'This picture could not be fetched.' },
};

export function mapError(err: unknown, { server, online, oauth, folder }: ErrorContext): MailError {
  if (err instanceof OAuthFailure) return mapOAuthFailure(err, oauth ?? { address: '', testing: false });
  if (err instanceof PictureFailure) return PICTURE_ERRORS[err.kind];
  // Google's servers did not answer: the network rows below, with Google's host
  const { host, port } = err instanceof Unreachable ? { host: err.host, port: 443 } : server;
  if (err instanceof MailFailure) {
    if (err.kind === 'cancelled') return CANCELLED;
    if (err.kind === 'letter-gone') {
      return folder?.moving
        ? { kind: 'letter-gone', sentence: 'This letter is no longer where it was. Another device moved or deleted it.' }
        : { kind: 'letter-gone', sentence: 'This letter is no longer on the server.' };
    }
    if (err.kind === 'no-folder') {
      const box = folder?.box ?? 'kept';
      const object = box === 'kept' ? 'coffer' : 'brazier';
      return { kind: 'no-folder', sentence: `The folder for ${box} letters is gone from ${host}. Press the ${object} again to choose one.` };
    }
    if (err.kind === 'cannot-move') {
      return {
        kind: 'cannot-move',
        sentence: `${host} cannot move one letter without disturbing others. Scriptorium does not keep or burn letters on this server.`,
      };
    }
    if (err.kind === 'too-many-moves') return { kind: 'too-many-moves', sentence: 'Scriptorium moves 60 letters a minute at most. Wait a moment.' };
    return { kind: 'no-inbox', sentence: 'This account has no inbox that Scriptorium can open.' };
  }
  const code = field(err, 'code');
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return online
      ? { kind: 'host-not-found', sentence: `There is no mail server named ${host}. Check the server name.` }
      : { kind: 'offline', sentence: 'This computer is offline. Connect to the network and try again.' };
  }
  if (code === 'ECONNREFUSED') {
    return {
      kind: 'refused',
      sentence: isLoopback(host)
        ? `Nothing answers on ${host} port ${port}. Start Proton Mail Bridge and try again.`
        : `${host} does not accept mail connections on port ${port}. Check the port.`,
    };
  }
  if (typeof code === 'string' && TIMEOUT.has(code)) {
    return { kind: 'timeout', sentence: `${host} did not answer. Check the server name and the port, or try again later.` };
  }
  if (typeof code === 'string' && WRONG_SECURITY.has(code)) {
    return {
      kind: 'wrong-security',
      sentence: `${host} did not answer as a secure mail server on port ${port}. Port 993 goes with TLS. Ports 143 and 1143 go with STARTTLS.`,
    };
  }
  if (typeof code === 'string' && CERTIFICATE.has(code)) {
    return { kind: 'certificate', sentence: `${host} could not prove who it is. Scriptorium did not send your password.` };
  }
  // measured: imapflow rejects with `tlsFailed: true` and no code when STARTTLS is required but not offered
  if (field(err, 'tlsFailed') === true) {
    return { kind: 'no-encryption', sentence: `${host} offers no encryption. Scriptorium did not send your password.` };
  }
  if (field(err, 'authenticationFailed') === true) {
    const provider = providerForHost(host);
    const sentence =
      provider?.id === 'gmail'
        ? 'Google refused the sign-in. Gmail takes an app password here, not your usual password. Check it and try again.'
        : provider && provider.signIn.how === 'app-password'
          ? `${provider.name} refused the sign-in. ${provider.signIn.provider} takes an app password here, not your usual password. Check it and try again.`
          : `${host} refused this user name and password.`;
    return withDetail({ kind: 'sign-in-refused', sentence }, err);
  }
  return withDetail({ kind: 'unknown', sentence: `Something went wrong with ${host}.` }, err);
}

function withDetail(error: MailError, err: unknown): MailError {
  const detail = serverWords(err);
  return detail ? { ...error, detail } : error;
}

/** A browser sign-in or a token refresh that did not work, as the sentence the sheet shows. */
export function mapOAuthFailure(err: OAuthFailure, { address, testing }: { address: string; testing: boolean }): MailError {
  const detail = err.detail ? { detail: err.detail.slice(0, DETAIL_MAX) } : {};
  switch (err.kind) {
    case 'cancelled':
      return CANCELLED;
    case 'denied':
      return { kind: 'sign-in-refused', sentence: 'The sign-in was cancelled at Google. Nothing has changed.' };
    case 'refused':
      return {
        kind: 'sign-in-refused',
        sentence:
          err.detail === 'admin_policy_enforced'
            ? 'Your organisation has not allowed Scriptorium. Ask your administrator to approve it, or use an app password.'
            : 'Google refused the sign-in.',
        ...detail,
      };
    case 'no-mail-permission':
      return {
        kind: 'sign-in-refused',
        sentence: 'Google signed you in, but without permission to read your mail. Sign in again and allow access to Gmail.',
      };
    case 'timeout':
      return { kind: 'timeout', sentence: 'Nobody finished the sign-in in the browser. Try again.' };
    case 'registration':
      return { kind: 'unknown', sentence: "Scriptorium's registration with Google is not set up correctly.", ...detail };
    case 'no-browser':
      return { kind: 'unknown', sentence: 'Scriptorium could not open your browser.' };
    case 'expired':
      return {
        kind: 'sign-in-expired',
        sentence:
          `Google no longer accepts Scriptorium's sign-in for ${address}. Sign in again.` +
          (testing ? " In Google's testing mode this happens every 7 days." : ''),
      };
  }
}

/** IMAP refused a token Google had just given: the account or its organisation has IMAP off. */
export function imapRefusedToken(err: unknown): MailError {
  const sentence =
    'Google accepted the sign-in, but its mail server refused it. If this is a work or school account, its administrator may have switched IMAP off.';
  return withDetail({ kind: 'sign-in-refused', sentence }, err);
}

// ---- SMTP: nodemailer's errors carry code, command, responseCode, response, and for a socket originalCode

export interface SmtpContext {
  readonly server: Pick<ServerSettings, 'host' | 'port'>;
  readonly online: boolean;
  /** Who the letter is for, as sentences name them: "David Levy and 2 others". */
  readonly recipients: string;
  /** For a browser sign-in account: the address and whether the client is in testing mode. */
  readonly oauth?: { readonly address: string; readonly testing: boolean };
}

/** The sentence for a send, and whether the letter waits to be tried again or comes back to the user. */
export interface SmtpFailure {
  readonly error: MailError;
  readonly wait: boolean;
}

const SMTP_PORTS = 'Port 465 goes with TLS. Ports 587 and 1025 go with STARTTLS.';
const PASSING_SOCKET = new Set(['ENETUNREACH', 'EHOSTUNREACH', 'ECONNRESET', 'EPIPE']);

/** "{host} does not accept the address {a}..." for addresses refused alone, or after the others got the letter. */
export function refusedSentence(host: string, addresses: readonly string[], wentToOthers: boolean): string {
  const list = addresses.join(', ');
  if (wentToOthers) return `The letter went to the others. ${host} does not accept ${list}. Correct ${addresses.length === 1 ? 'it' : 'them'} to send this copy.`;
  return addresses.length === 1
    ? `${host} does not accept the address ${list}. Check it and seal the letter again.`
    : `${host} does not accept these addresses: ${list}. Check them and seal the letter again.`;
}

const smtpWords = (err: unknown): string | undefined => {
  const response = field(err, 'response');
  return typeof response === 'string' && response.trim() ? response.trim().slice(0, DETAIL_MAX) : undefined;
};

/** What a send that failed means for the letter. */
export function mapSmtpError(err: unknown, { server, online, recipients, oauth }: SmtpContext): SmtpFailure {
  const { host, port } = server;
  const back = (kind: MailError['kind'], sentence: string): SmtpFailure => {
    const detail = smtpWords(err);
    return { wait: false, error: { kind, sentence, ...(detail ? { detail } : {}) } };
  };
  const waiting = (kind: MailError['kind'], sentence: string): SmtpFailure => {
    const detail = smtpWords(err);
    return { wait: true, error: { kind, sentence, ...(detail ? { detail } : {}) } };
  };
  const offline = () => waiting('offline', `No connection. The letter to ${recipients} waits and will go when the connection is back.`);
  const timeout = () => waiting('timeout', `${host} did not answer. Scriptorium will try again.`);

  if (err instanceof OAuthFailure) return { wait: false, error: mapOAuthFailure(err, oauth ?? { address: '', testing: false }) };
  if (err instanceof Unreachable) return online ? timeout() : offline();
  if (err instanceof MailFailure && err.kind === 'cancelled') return { wait: false, error: CANCELLED };

  const code = field(err, 'code');
  const original = field(err, 'originalCode');
  const responseCode = field(err, 'responseCode');
  const response = String(field(err, 'response') ?? '');
  const message = err instanceof Error ? err.message : '';

  if (code === 'EENVELOPE') {
    const rejected = field(err, 'rejected');
    const addresses = Array.isArray(rejected) ? rejected.map(String) : [];
    if (addresses.length > 0) return back('recipient-refused', refusedSentence(host, addresses, false));
  }
  if (code === 'EDNS') {
    return online ? back('host-not-found', `There is no mail server named ${host}. Check the server name.`) : offline();
  }
  if (code === 'ETIMEDOUT' && /greeting/i.test(message)) {
    return back('wrong-security', `${host} did not answer as a secure mail server on port ${port}. ${SMTP_PORTS}`);
  }
  if (code === 'ETIMEDOUT' || code === 'ECONNECTION') return online ? timeout() : offline();
  if (code === 'ESOCKET' && typeof original === 'string') {
    if (PASSING_SOCKET.has(original)) return online ? timeout() : offline();
    if (original === 'ECONNREFUSED') {
      // the letter waits: acceptance check 15 stops the server and expects the letter to go when it is back
      return waiting(
        'refused',
        isLoopback(host)
          ? `Nothing answers on ${host} port ${port}. Start Proton Mail Bridge and try again.`
          : `${host} does not accept mail connections on port ${port}. Check the port.`,
      );
    }
    if (CERTIFICATE.has(original)) return back('certificate', `${host} could not prove who it is. Scriptorium did not send your password.`);
    if (WRONG_SECURITY.has(original)) return back('wrong-security', `${host} did not answer as a secure mail server on port ${port}. ${SMTP_PORTS}`);
  }
  if (code === 'ETLS') return back('no-encryption', `${host} offers no encryption. Scriptorium did not send your password.`);
  if (code === 'EAUTH') {
    const provider = providerForHost(host);
    const sentence =
      provider?.id === 'gmail'
        ? 'Google refused the sign-in. Gmail takes an app password here, not your usual password. Check it and try again.'
        : provider && provider.signIn.how === 'app-password'
          ? `${provider.name} refused the sign-in. ${provider.signIn.provider} takes an app password here, not your usual password. Check it and try again.`
          : `${host} refused this user name and password.`;
    return back('sign-in-refused', `${sentence} The letter is kept.`);
  }
  if (typeof responseCode === 'number') {
    if (responseCode >= 400 && responseCode < 500) return waiting('send-refused', `${host} cannot take the letter now. Scriptorium will try again.`);
    if (/\b5\.4\.5\b/.test(response)) {
      const name = providerForHost(host)?.name ?? host;
      return back('sending-limit', `${name} says this account has sent as much as it may today. The letter is kept. Try again tomorrow.`);
    }
    // a file the provider will not carry: its words say which and why, and the letter is not too large
    if (/ 5\.7\./.test(response)) return back('send-refused', `${host} refused to take the letter.`);
    if (responseCode === 552) return back('too-large', `${host} says this letter is too large.`);
    if (responseCode >= 500 && responseCode < 600) return back('send-refused', `${host} refused to take the letter.`);
  }
  return back('unknown', `Something went wrong with ${host}.`);
}

const FILE_CALLS = new Set(['open', 'write', 'close', 'link', 'copyfile', 'mkdir', 'realpath', 'unlink', 'read', 'stat', 'lstat']);

/** A save or an opening that did not work, as the sentence the row shows. `name` is the cleaned name; `folder` the folder's own name. */
export function mapFileError(err: unknown, { name, folder, minutes }: { name: string; folder: string; minutes?: number }): MailError | null {
  if (!(err instanceof FileFailure)) {
    // a failure of the disk, not of the server: the file system calls a save makes
    if (!FILE_CALLS.has(String(field(err, 'syscall')))) return null;
    const code = field(err, 'code');
    if (code === 'ENOSPC') return { kind: 'cannot-save', sentence: `There is no room on the disk for ${name}.` };
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return { kind: 'cannot-save', sentence: `Scriptorium may not write in ${folder}.` };
    return { kind: 'cannot-save', sentence: `Scriptorium could not save ${name} in ${folder}.` };
  }
  switch (err.kind) {
    case 'cancelled':
      return CANCELLED;
    case 'file-too-large':
      return { kind: 'file-too-large', sentence: `${name} is too large to save here.` };
    case 'too-many-saves':
      return { kind: 'too-many-saves', sentence: `Scriptorium saves 60 files in 10 minutes at most. Try again in ${minutes ?? 10} minute${minutes === 1 ? '' : 's'}.` };
    case 'cannot-open':
      return err.reason === 'gone'
        ? { kind: 'cannot-open', sentence: `${name} is no longer in ${folder}.` }
        : { kind: 'cannot-open', sentence: `Scriptorium does not open this kind of file. It is in ${folder}.` };
    case 'cannot-save':
      return err.reason === 'copies'
        ? { kind: 'cannot-save', sentence: `${folder} already holds 99 files named ${name}.` }
        : { kind: 'cannot-save', sentence: `Scriptorium could not save ${name} in ${folder}.` };
  }
}
