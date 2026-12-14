// One pure function from what imapflow (or our own code) threw to a sentence the user reads.
import type { MailError, ServerSettings } from '../shared/ipc.ts';
import { providerForHost } from './providers.ts';

export interface ErrorContext {
  readonly server: Pick<ServerSettings, 'host' | 'port'>;
  /** `net.isOnline()` at the time of the failure. */
  readonly online: boolean;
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

/** The server's own words, cut to what the sheet shows. */
function serverWords(err: unknown): string | undefined {
  const text = field(err, 'responseText');
  if (typeof text !== 'string' || text.trim() === '') return undefined;
  return text.trim().slice(0, DETAIL_MAX);
}

export const CANCELLED: MailError = { kind: 'cancelled', sentence: '' };

export function mapError(err: unknown, { server, online }: ErrorContext): MailError {
  const { host, port } = server;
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
