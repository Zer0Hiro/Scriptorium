// The providers Scriptorium knows by name: their domains, IMAP server and how they sign in.
import type { ServerSettings, SignIn } from '../shared/ipc.ts';

export interface Provider {
  readonly id: 'gmail' | 'icloud' | 'fastmail' | 'yahoo' | 'aol' | 'proton' | 'microsoft';
  /** The name the user knows, used in sentences. */
  readonly name: string;
  readonly domains: (domain: string) => boolean;
  /** Custom domains hosted by the provider are recognised by their MX host. */
  readonly mxSuffix?: string;
  readonly imap: Omit<ServerSettings, 'username'>;
  readonly signIn: SignIn;
}

const oneOf = (...names: string[]) => (domain: string) => names.includes(domain);

const GMAIL_NOTE =
  'Gmail takes an app password for apps like this one. Your Google account needs 2-Step Verification first. The password is 16 letters.';
const YAHOO: SignIn = { how: 'app-password', provider: 'Yahoo', helpUrl: 'https://login.yahoo.com/account/security', note: 'Yahoo takes an app password.' };

export const PROVIDERS: readonly Provider[] = [
  {
    id: 'gmail',
    name: 'Google',
    domains: oneOf('gmail.com', 'googlemail.com'),
    mxSuffix: 'google.com',
    imap: { host: 'imap.gmail.com', port: 993, security: 'tls' },
    signIn: { how: 'app-password', provider: 'Gmail', helpUrl: 'https://myaccount.google.com/apppasswords', note: GMAIL_NOTE },
  },
  {
    id: 'icloud',
    name: 'Apple',
    domains: oneOf('icloud.com', 'me.com', 'mac.com'),
    imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' },
    signIn: {
      how: 'app-password',
      provider: 'iCloud',
      helpUrl: 'https://account.apple.com',
      note: 'Apple takes an app-specific password. Make one under Sign-In and Security.',
    },
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    domains: oneOf('fastmail.com', 'fastmail.fm'),
    mxSuffix: 'messagingengine.com',
    imap: { host: 'imap.fastmail.com', port: 993, security: 'tls' },
    signIn: {
      how: 'app-password',
      provider: 'Fastmail',
      helpUrl: 'https://app.fastmail.com/settings/security/apps',
      note: 'Fastmail takes an app password. Your usual password does not work here.',
    },
  },
  {
    id: 'yahoo',
    name: 'Yahoo',
    // yahoo.com and its country domains: yahoo.fr, yahoo.co.uk, yahoo.com.au
    domains: (domain) => /^yahoo\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(domain),
    imap: { host: 'imap.mail.yahoo.com', port: 993, security: 'tls' },
    signIn: YAHOO,
  },
  {
    id: 'aol',
    name: 'AOL',
    domains: oneOf('aol.com'),
    imap: { host: 'imap.aol.com', port: 993, security: 'tls' },
    signIn: YAHOO,
  },
  {
    id: 'proton',
    name: 'Proton',
    domains: oneOf('proton.me', 'protonmail.com', 'pm.me'),
    imap: { host: '127.0.0.1', port: 1143, security: 'starttls' },
    signIn: {
      how: 'bridge',
      note: 'Proton needs Proton Mail Bridge running on this computer. Copy the host, port, user name and password that Bridge shows.',
    },
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    domains: oneOf('outlook.com', 'hotmail.com', 'live.com', 'msn.com'),
    mxSuffix: 'outlook.com',
    imap: { host: 'outlook.office365.com', port: 993, security: 'tls' },
    signIn: { how: 'not-yet', note: 'Microsoft accounts sign in through the browser. Scriptorium cannot do that yet.' },
  },
];

const endsWithDomain = (host: string, suffix: string) => host === suffix || host.endsWith('.' + suffix);

export function providerForDomain(domain: string): Provider | undefined {
  return PROVIDERS.find((p) => p.domains(domain));
}

export function providerForMx(mxHost: string): Provider | undefined {
  const host = mxHost.toLowerCase().replace(/\.$/, '');
  return PROVIDERS.find((p) => p.mxSuffix !== undefined && endsWithDomain(host, p.mxSuffix));
}

/** The provider whose IMAP server this is: for the sign-in sentence and Gmail's app-password spaces. */
export function providerForHost(host: string): Provider | undefined {
  const h = host.toLowerCase();
  return PROVIDERS.find((p) => p.id !== 'proton' && p.imap.host === h);
}
