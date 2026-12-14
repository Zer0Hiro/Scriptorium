// Finding the IMAP server for an address, in the order "Finding server settings" gives.
// The network is passed in, so tests can prove a step sends nothing.
import { XMLParser } from 'fast-xml-parser';
import type { Discovery, Security, ServerSettings, SignIn } from '../shared/ipc.ts';
import { MailFailure } from './errors.ts';
import { providerTable, type Provider, type ProviderTable } from './providers.ts';

export interface Network {
  fetch(url: string, init: { signal: AbortSignal }): Promise<{ ok: boolean; text(): Promise<string> }>;
  resolveMx(domain: string): Promise<{ exchange: string; priority: number }[]>;
  resolveSrv(name: string): Promise<{ name: string; port: number; priority: number; weight: number }[]>;
}

const STEP_MS = 5_000;
const TOTAL_MS = 12_000;
const PASSWORD: SignIn = { how: 'password' };
/** Never public names: the test server uses one. Such a domain goes straight to asking. */
const RESERVED = /\.(?:test|example|invalid|localhost|local)$/;

export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase();
}

function fromProvider(table: ProviderTable, address: string, provider: Provider, foundBy: Discovery['foundBy']): Discovery {
  return { address, signIn: table.signIn(provider), server: { ...provider.imap, username: address }, foundBy };
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' });

/** The first IMAP server in an autoconfig document (Thunderbird's format), or null. */
export const parseAutoconfig = (xml: string, address: string) => serverIn(xml, address, 'incomingServer', 'imap');
/** The first SMTP server in an autoconfig document, or null. */
export const parseOutgoing = (xml: string, address: string) => serverIn(xml, address, 'outgoingServer', 'smtp');

function serverIn(xml: string, address: string, kind: 'incomingServer' | 'outgoingServer', type: 'imap' | 'smtp'): ServerSettings | null {
  let doc: unknown;
  try {
    doc = parser.parse(xml);
  } catch {
    return null;
  }
  const provider = (doc as { clientConfig?: { emailProvider?: unknown } })?.clientConfig?.emailProvider;
  const raw = (provider as Record<string, unknown> | undefined)?.[kind];
  const servers = (Array.isArray(raw) ? raw : raw ? [raw] : []) as Record<string, unknown>[];
  const local = address.slice(0, address.lastIndexOf('@'));
  for (const s of servers) {
    if (s['type'] !== type) continue;
    const security: Security | null = s['socketType'] === 'SSL' ? 'tls' : s['socketType'] === 'STARTTLS' ? 'starttls' : null;
    const port = Number(s['port']);
    const host = typeof s['hostname'] === 'string' ? s['hostname'].trim().toLowerCase() : '';
    if (!security || !host || !Number.isInteger(port) || port < 1 || port > 65535) continue;
    const username =
      s['username'] === '%EMAILLOCALPART%' ? local : address; // %EMAILADDRESS% and anything else: the full address
    return { host, port, security, username };
  }
  return null;
}

/** Runs one network step with its own 5 s; any failure is a miss. */
async function step<T>(signal: AbortSignal, work: (signal: AbortSignal) => Promise<T | null>): Promise<T | null> {
  if (signal.aborted) throw new MailFailure('cancelled');
  try {
    return await work(AbortSignal.any([signal, AbortSignal.timeout(STEP_MS)]));
  } catch {
    if (signal.aborted) throw new MailFailure('cancelled');
    return null;
  }
}

type Parse = (xml: string, address: string) => ServerSettings | null;

async function autoconfigAt(net: Network, url: string, address: string, signal: AbortSignal, parse: Parse = parseAutoconfig): Promise<ServerSettings | null> {
  const response = await net.fetch(url, { signal });
  return response.ok ? parse(await response.text(), address) : null;
}

const ispdb = (net: Network, domain: string, address: string, signal: AbortSignal, parse: Parse = parseAutoconfig) =>
  // the domain only, never the address
  autoconfigAt(net, `https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain)}`, address, signal, parse);

/** The registrable part of an MX host, near enough for the ISPDB: mx1.mail.example.co -> example.co. */
const mxDomain = (host: string) => host.replace(/\.$/, '').split('.').slice(-2).join('.');

/**
 * The six steps, stopping at the first hit. `cancel` aborts the whole search, which then rejects
 * with a cancelled MailFailure. The search as a whole has 12 s.
 */
export async function discover(
  address: string,
  net: Network,
  cancel: AbortSignal,
  table: ProviderTable = providerTable(null),
): Promise<Discovery> {
  const domain = domainOf(address);
  const nothing: Discovery = { address, signIn: PASSWORD, server: null, foundBy: 'nothing' };

  const known = table.forDomain(domain);
  if (known) return fromProvider(table, address, known, 'table');
  if (RESERVED.test(domain)) return nothing;

  const signal = AbortSignal.any([cancel, AbortSignal.timeout(TOTAL_MS)]);
  const found = (server: ServerSettings, foundBy: Discovery['foundBy']): Discovery => ({ address, signIn: PASSWORD, server, foundBy });
  const within = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
    if (cancel.aborted) throw new MailFailure('cancelled');
    if (signal.aborted) return fallback; // out of time: ask the user
    return work();
  };

  const fromIspdb = await within(() => step(signal, (s) => ispdb(net, domain, address, s)), null);
  if (fromIspdb) return found(fromIspdb, 'ispdb');

  for (const url of [
    `https://autoconfig.${domain}/mail/config-v1.1.xml`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`,
  ]) {
    const own = await within(() => step(signal, (s) => autoconfigAt(net, url, address, s)), null);
    if (own) return found(own, 'autoconfig');
  }

  const mx = await within(
    () => step(signal, async () => (await net.resolveMx(domain)).sort((a, b) => a.priority - b.priority)[0]?.exchange ?? null),
    null,
  );
  if (mx) {
    const hosted = table.forMx(mx);
    if (hosted) return fromProvider(table, address, hosted, 'mx');
    const viaMx = await within(() => step(signal, (s) => ispdb(net, mxDomain(mx), address, s)), null);
    if (viaMx) return found(viaMx, 'mx');
  }

  const srv = await within(
    () =>
      step(signal, async () => {
        const best = (await net.resolveSrv(`_imaps._tcp.${domain}`)).sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0];
        return best && best.name !== '.' ? { host: best.name.toLowerCase(), port: best.port, security: 'tls' as const, username: address } : null;
      }),
    null,
  );
  if (srv) return found(srv, 'srv');

  if (cancel.aborted) throw new MailFailure('cancelled');
  return nothing;
}

/**
 * The outgoing server for an address whose IMAP host is in no table row: autoconfig, then the MX
 * host, then SRV, in the same 12 s. Null when nothing names one: a host is never guessed.
 */
export async function discoverOutgoing(
  address: string,
  net: Network,
  cancel: AbortSignal,
  table: ProviderTable = providerTable(null),
): Promise<ServerSettings | null> {
  const domain = domainOf(address);
  if (RESERVED.test(domain)) return null;
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(TOTAL_MS)]);
  const attempt = <T>(work: (s: AbortSignal) => Promise<T | null>) => (signal.aborted ? Promise.resolve(null) : step(signal, work));
  const tableSmtp = (p: Provider): ServerSettings | null => (p.smtp ? { ...p.smtp, username: address } : null);

  for (const url of [
    `https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain)}`,
    `https://autoconfig.${domain}/mail/config-v1.1.xml`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`,
  ]) {
    const found = await attempt((s) => autoconfigAt(net, url, address, s, parseOutgoing));
    if (found) return found;
  }
  const mx = await attempt(async () => (await net.resolveMx(domain)).sort((a, b) => a.priority - b.priority)[0]?.exchange ?? null);
  if (mx) {
    const hosted = table.forMx(mx);
    if (hosted) return tableSmtp(hosted);
    const viaMx = await attempt((s) => ispdb(net, mxDomain(mx), address, s, parseOutgoing));
    if (viaMx) return viaMx;
  }
  for (const [name, security] of [
    [`_submissions._tcp.${domain}`, 'tls'],
    [`_submission._tcp.${domain}`, 'starttls'],
  ] as const) {
    const srv = await attempt(async () => {
      const best = (await net.resolveSrv(name)).sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0];
      return best && best.name !== '.' ? { host: best.name.toLowerCase(), port: best.port, security, username: address } : null;
    });
    if (srv) return srv;
  }
  return null;
}
