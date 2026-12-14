// The providers Scriptorium knows by name: their domains, IMAP server and how they sign in.
import type { AppPassword, ServerSettings, SignIn } from '../shared/ipc.ts';

export interface OAuthProvider {
  readonly id: 'google';
  /** Used in sentences. */
  readonly name: string;
  readonly authUrl: string;
  readonly tokenUrl: string;
  readonly revokeUrl: string;
  readonly scopes: readonly string[];
  /** The one scope that must be granted. */
  readonly mailScope: string;
  readonly clientId: string;
  /** '' when there is none. */
  readonly clientSecret: string;
  /** True until Google has verified the app. */
  readonly testing: boolean;
}

export interface Provider {
  readonly id: 'gmail' | 'icloud' | 'fastmail' | 'yahoo' | 'aol' | 'proton' | 'microsoft' | 'oauth-mock';
  /** The name the user knows, used in sentences. */
  readonly name: string;
  readonly domains: (domain: string) => boolean;
  /** Custom domains hosted by the provider are recognised by their MX host. */
  readonly mxSuffix?: string;
  readonly imap: Omit<ServerSettings, 'username'>;
  /** The outgoing server. Proton has none: Bridge's port is the user's to copy. */
  readonly smtp?: Omit<ServerSettings, 'username'>;
  /** `provider`: the provider files the sent copy itself. `check`: look in Sent and append when it is missing. */
  readonly sentCopy: 'provider' | 'check';
  readonly signIn: SignIn;
  /** Signs in through the browser when a client ID for this provider is configured. */
  readonly oauth?: 'google';
}

const oneOf = (...names: string[]) => (domain: string) => names.includes(domain);

const GMAIL_SCOPE = 'https://mail.google.com/';

/** Null when no client ID is configured: Gmail then offers the app password alone, as in step 3a. */
export function googleOAuth(env: Record<string, string | undefined>): OAuthProvider | null {
  const clientId = env['SCRIPTORIUM_GOOGLE_CLIENT_ID']?.trim();
  if (!clientId) return null;
  return {
    id: 'google',
    name: 'Google',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scopes: ['openid', 'email', GMAIL_SCOPE],
    mailScope: GMAIL_SCOPE,
    clientId,
    clientSecret: env['SCRIPTORIUM_GOOGLE_CLIENT_SECRET']?.trim() ?? '',
    testing: true,
  };
}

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
    smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' },
    sentCopy: 'provider',
    signIn: { how: 'app-password', provider: 'Gmail', helpUrl: 'https://myaccount.google.com/apppasswords', note: GMAIL_NOTE },
    oauth: 'google',
  },
  {
    id: 'icloud',
    name: 'Apple',
    domains: oneOf('icloud.com', 'me.com', 'mac.com'),
    imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' },
    sentCopy: 'check',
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
    smtp: { host: 'smtp.fastmail.com', port: 465, security: 'tls' },
    sentCopy: 'check',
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
    smtp: { host: 'smtp.mail.yahoo.com', port: 465, security: 'tls' },
    sentCopy: 'check',
    signIn: YAHOO,
  },
  {
    id: 'aol',
    name: 'AOL',
    domains: oneOf('aol.com'),
    imap: { host: 'imap.aol.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.aol.com', port: 465, security: 'tls' },
    sentCopy: 'check',
    signIn: YAHOO,
  },
  {
    id: 'proton',
    name: 'Proton',
    domains: oneOf('proton.me', 'protonmail.com', 'pm.me'),
    imap: { host: '127.0.0.1', port: 1143, security: 'starttls' },
    sentCopy: 'check',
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
    smtp: { host: 'smtp.office365.com', port: 587, security: 'starttls' },
    sentCopy: 'check',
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

/** The provider whose IMAP or SMTP server this is: for the sign-in sentence and Gmail's app-password spaces. */
export function providerForHost(host: string): Provider | undefined {
  const h = host.toLowerCase();
  return PROVIDERS.find((p) => p.id !== 'proton' && (p.imap.host === h || p.smtp?.host === h));
}

/**
 * The table with what this run of the app knows about OAuth: Google's client, and in dev the mock
 * row for `oauth.scriptorium.test`, whose endpoints are the mock server at `mockUrl`.
 */
export interface ProviderTable {
  forDomain(domain: string): Provider | undefined;
  forMx(mxHost: string): Provider | undefined;
  /** How this provider signs in now: the browser first when its client is configured. */
  signIn(provider: Provider): SignIn;
  /** The provider and its OAuth client for an IMAP host, when it signs in through the browser. */
  oauthFor(host: string): { provider: Provider; client: OAuthProvider } | undefined;
}

const MOCK_DOMAIN = 'oauth.scriptorium.test';

function mockRow(): Provider {
  return {
    id: 'oauth-mock',
    name: 'Google',
    domains: oneOf(MOCK_DOMAIN),
    imap: { host: '127.0.0.1', port: 1993, security: 'tls' },
    smtp: { host: '127.0.0.1', port: 1465, security: 'tls' },
    sentCopy: 'provider',
    signIn: { how: 'app-password', provider: 'Gmail', helpUrl: 'https://myaccount.google.com/apppasswords', note: GMAIL_NOTE },
    oauth: 'google',
  };
}

function mockClient(mockUrl: string): OAuthProvider {
  const base = mockUrl.replace(/\/$/, '');
  return {
    id: 'google',
    name: 'Google',
    authUrl: `${base}/auth`,
    tokenUrl: `${base}/token`,
    revokeUrl: `${base}/revoke`,
    scopes: ['openid', 'email', GMAIL_SCOPE],
    mailScope: GMAIL_SCOPE,
    clientId: 'mock-client',
    clientSecret: '',
    testing: true,
  };
}

/** `mockUrl` is honoured only in dev; a built app ignores it. */
export function providerTable(google: OAuthProvider | null, mockUrl?: string): ProviderTable {
  const mock = mockUrl ? { provider: mockRow(), client: mockClient(mockUrl) } : null;
  const rows = mock ? [mock.provider, ...PROVIDERS] : PROVIDERS;
  const clientOf = (p: Provider) => (p === mock?.provider ? mock.client : p.oauth === 'google' ? google : null);
  return {
    forDomain: (domain) => rows.find((p) => p.domains(domain)),
    forMx: providerForMx,
    signIn: (provider) => {
      const client = clientOf(provider);
      if (!client || provider.signIn.how !== 'app-password') return provider.signIn;
      const otherwise: AppPassword = provider.signIn;
      return { how: 'oauth', provider: 'google', name: client.name, testing: client.testing, otherwise };
    },
    oauthFor: (host) => {
      const h = host.toLowerCase();
      const provider = rows.find((p) => p.oauth && p.imap.host === h);
      const client = provider && clientOf(provider);
      return provider && client ? { provider, client } : undefined;
    },
  };
}
