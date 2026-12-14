// One pure function from what imapflow (or our own code) threw to a sentence the user reads.
import type { MailError, ServerSettings } from '../shared/ipc.ts';
import { OAuthFailure, Unreachable } from './oauth.ts';
import { PictureFailure } from './pictures.ts';
import { providerForHost } from './providers.ts';

export interface ErrorContext {
  readonly server: Pick<ServerSettings, 'host' | 'port'>;
  /** `net.isOnline()` at the time of the failure. */
  readonly online: boolean;
  /** For a browser sign-in: the account's address and whether the client is in Google's testing mode. */
  readonly oauth?: { readonly address: string; readonly testing: boolean };
}

/** Thrown by our own IMAP code for the two states imapflow has no error for. */
export class MailFailure extends Error {
  readonly kind: 'letter-gone' | 'no-inbox' | 'cancelled';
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

export function mapError(err: unknown, { server, online, oauth }: ErrorContext): MailError {
  if (err instanceof OAuthFailure) return mapOAuthFailure(err, oauth ?? { address: '', testing: false });
  if (err instanceof PictureFailure) return PICTURE_ERRORS[err.kind];
  // Google's servers did not answer: the network rows below, with Google's host
  const { host, port } = err instanceof Unreachable ? { host: err.host, port: 443 } : server;
  if (err instanceof MailFailure) {
    if (err.kind === 'cancelled') return CANCELLED;
    if (err.kind === 'letter-gone') return { kind: 'letter-gone', sentence: 'This letter is no longer on the server.' };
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
