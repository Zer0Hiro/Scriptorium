// SMTP in the main process. No electron imports, so node --test runs it against a local server.
// One transport per attempt, closed afterwards. TLS always: implicit on 465, required STARTTLS elsewhere.
import nodemailer from 'nodemailer';
import type { ServerSettings } from '../shared/ipc.ts';
import { isLoopback } from './errors.ts';
import type { Credential } from './imap.ts';

export interface SmtpOptions {
  /** Accept a self-signed certificate on a loopback host (Proton Mail Bridge). On unless a test turns it off. */
  readonly trustLoopback?: boolean;
}

/** The bytes to send and who they go to, as `compose.build` made them. */
export interface Outgoing {
  readonly envelope: { from: string; to: string[] };
  readonly raw: Buffer;
}

export interface Delivery {
  readonly accepted: string[];
  readonly rejected: string[];
}

const field = (err: unknown, name: string): unknown =>
  typeof err === 'object' && err !== null ? (err as Record<string, unknown>)[name] : undefined;

async function transportFor(server: ServerSettings, credential: Credential, options: SmtpOptions, signal?: AbortSignal) {
  const trust = (options.trustLoopback ?? true) && isLoopback(server.host);
  return nodemailer.createTransport({
    host: server.host,
    port: server.port,
    secure: server.security === 'tls', // 465
    requireTLS: server.security === 'starttls', // 587, 1025: fail if the server will not upgrade
    auth:
      credential.kind === 'password'
        ? { user: server.username, pass: credential.password }
        : { type: 'OAuth2', user: server.username, accessToken: await credential.tokens.get(signal) },
    name: '[127.0.0.1]', // what EHLO says: never the machine's name
    tls: trust ? { rejectUnauthorized: false } : {},
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
    dnsTimeout: 10_000,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
  });
}

/**
 * Runs `work` on a fresh transport. A refused token is retried once with a fresh one, as IMAP does:
 * nodemailer is given the token and no client ID, so all refreshing stays in the TokenSource.
 */
async function attempt<T>(
  server: ServerSettings,
  credential: Credential,
  options: SmtpOptions,
  work: (transport: Awaited<ReturnType<typeof transportFor>>) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const once = async () => {
    const transport = await transportFor(server, credential, options, signal);
    try {
      return await work(transport);
    } finally {
      transport.close();
    }
  };
  try {
    return await once();
  } catch (err) {
    if (credential.kind !== 'oauth' || field(err, 'code') !== 'EAUTH' || signal?.aborted) throw err;
    credential.tokens.invalidate();
    return once();
  }
}

/** Sends exactly these bytes. Once the server is waiting to answer, nothing can stop it. */
export function sendRaw(server: ServerSettings, credential: Credential, message: Outgoing, options: SmtpOptions = {}): Promise<Delivery> {
  return attempt(server, credential, options, async (transport) => {
    const info = await transport.sendMail({ envelope: message.envelope, raw: message.raw });
    const addresses = (list: unknown) => (Array.isArray(list) ? list.map((a) => (typeof a === 'string' ? a : String(field(a, 'address') ?? ''))) : []);
    return { accepted: addresses(info.accepted), rejected: addresses(info.rejected) };
  });
}

/** Signs in once and says nothing else. Rejects with the same errors a send gives. */
export async function verifyServer(server: ServerSettings, credential: Credential, options: SmtpOptions = {}, signal?: AbortSignal): Promise<void> {
  await attempt(server, credential, options, (transport) => transport.verify(), signal);
}
