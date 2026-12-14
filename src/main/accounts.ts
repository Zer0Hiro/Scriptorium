// The accounts file: { version: 1, accounts: [{ id, address, server, oauth?, secret?, smtp?, name?, folders? }] }
// in userData. `smtp` is the outgoing server, stored once a send through it worked or the user typed
// it; `name` is what goes before the address on a letter; `folders` the paths the user agreed to for
// the kept and the burned letters, where the server flagged none.
// `secret` is the password, or for an `oauth: 'google'` account the refresh token, encrypted by the
// system keyring, in base64. With no usable keyring it is never written: it lives in memory until
// the app closes. An entry without `oauth` is a password account, so step 3a files read unchanged.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { AccountId, ServerSettings } from '../shared/ipc.ts';

/** Electron's safeStorage, or a stand-in in the tests. */
export interface Cipher {
  /** A real keyring is unlocked: not Chromium's hard-coded fallback key. */
  usable(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export type SignInKind = 'password' | 'google';

export interface Account {
  readonly id: AccountId;
  readonly address: string;
  readonly server: ServerSettings;
  readonly how: SignInKind;
  /** The stored password or refresh token, decrypted; null when none was stored or it would not decrypt. */
  readonly secret: string | null;
  readonly remembered: boolean;
  readonly smtp: ServerSettings | null;
  readonly name: string;
  readonly folders: AgreedFolders;
}

/** The folder paths the user agreed to, by box. */
export type AgreedFolders = { readonly kept?: string; readonly burned?: string };

interface StoredAccount {
  id: string;
  address: string;
  server: ServerSettings;
  oauth?: 'google';
  secret?: string;
  smtp?: ServerSettings;
  name?: string;
  folders?: { kept?: string; burned?: string };
}

export interface AccountStore {
  list(): Account[];
  /** Adds the account, or replaces the one with the same address. */
  save(address: string, server: ServerSettings, secret: string, how: SignInKind): Account;
  /** Keeps the account but drops its stored secret: the sign-in is over and must be done again. */
  forgetSecret(id: AccountId): void;
  setSmtp(id: AccountId, smtp: ServerSettings): void;
  setName(id: AccountId, name: string): void;
  setFolder(id: AccountId, box: 'kept' | 'burned', path: string): void;
  remove(id: AccountId): boolean;
}

const isServer = (s: unknown): s is ServerSettings => {
  const v = s as Record<string, unknown> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v['host'] === 'string' &&
    typeof v['port'] === 'number' &&
    (v['security'] === 'tls' || v['security'] === 'starttls') &&
    typeof v['username'] === 'string'
  );
};

const isFolders = (f: unknown): boolean => {
  if (typeof f !== 'object' || f === null) return false;
  const v = f as Record<string, unknown>;
  return (v['kept'] === undefined || typeof v['kept'] === 'string') && (v['burned'] === undefined || typeof v['burned'] === 'string');
};

const isStored = (a: unknown): a is StoredAccount => {
  const v = a as Record<string, unknown> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v['id'] === 'string' &&
    typeof v['address'] === 'string' &&
    isServer(v['server']) &&
    (v['oauth'] === undefined || v['oauth'] === 'google') &&
    (v['secret'] === undefined || typeof v['secret'] === 'string') &&
    (v['smtp'] === undefined || isServer(v['smtp'])) &&
    (v['name'] === undefined || typeof v['name'] === 'string') &&
    (v['folders'] === undefined || isFolders(v['folders']))
  );
};

/** Parse at the boundary. A file that is not ours is set aside, never overwritten. */
function read(file: string): StoredAccount[] {
  if (!existsSync(file)) return [];
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown; accounts?: unknown };
    if (data.version === 1 && Array.isArray(data.accounts) && data.accounts.every(isStored)) return data.accounts;
  } catch {
    // falls through to setting it aside
  }
  const aside = `${file}.unreadable-${Date.now()}`;
  renameSync(file, aside);
  console.warn(`The accounts file could not be read. It was kept as ${aside}.`);
  return [];
}

export function createAccountStore(file: string, cipher: Cipher): AccountStore {
  let stored = read(file);

  const write = () => {
    const temp = `${file}.tmp`;
    writeFileSync(temp, JSON.stringify({ version: 1, accounts: stored }, null, 2), { mode: 0o600 });
    renameSync(temp, file);
  };

  const open = (a: StoredAccount): Account => {
    let secret: string | null = null;
    if (a.secret !== undefined && cipher.usable()) {
      try {
        secret = cipher.decrypt(Buffer.from(a.secret, 'base64'));
      } catch {
        secret = null; // another machine, or a reset keyring: as if none was stored
      }
    }
    return {
      id: a.id as AccountId,
      address: a.address,
      server: a.server,
      how: a.oauth ?? 'password',
      secret,
      remembered: secret !== null,
      smtp: a.smtp ?? null,
      name: a.name ?? '',
      folders: { ...a.folders },
    };
  };

  return {
    list: () => stored.map(open),
    save: (address, server, secret, how) => {
      const existing = stored.find((a) => a.address === address);
      const entry: StoredAccount = {
        id: existing?.id ?? randomUUID(),
        address,
        server,
        ...(how === 'google' ? { oauth: how } : {}),
        // signing in again keeps what was learned and named
        ...(existing?.smtp ? { smtp: existing.smtp } : {}),
        ...(existing?.name ? { name: existing.name } : {}),
        ...(existing?.folders ? { folders: existing.folders } : {}),
      };
      if (cipher.usable()) entry.secret = cipher.encrypt(secret).toString('base64');
      stored = existing ? stored.map((a) => (a === existing ? entry : a)) : [...stored, entry];
      write();
      return { ...open(entry), secret, remembered: entry.secret !== undefined };
    },
    forgetSecret: (id) => {
      const entry = stored.find((a) => a.id === id);
      if (!entry || entry.secret === undefined) return;
      delete entry.secret;
      write();
    },
    setSmtp: (id, smtp) => {
      const entry = stored.find((a) => a.id === id);
      if (!entry) return;
      entry.smtp = smtp;
      write();
    },
    setName: (id, name) => {
      const entry = stored.find((a) => a.id === id);
      if (!entry) return;
      if (name) entry.name = name;
      else delete entry.name;
      write();
    },
    setFolder: (id, box, path) => {
      const entry = stored.find((a) => a.id === id);
      if (!entry) return;
      entry.folders = { ...entry.folders, [box]: path };
      write();
    },
    remove: (id) => {
      const before = stored.length;
      stored = stored.filter((a) => a.id !== id);
      if (stored.length === before) return false;
      write();
      return true;
    },
  };
}
