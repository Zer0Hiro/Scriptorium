// The accounts file: { version: 1, accounts: [{ id, address, server, secret? }] } in userData.
// `secret` is the password encrypted by the system keyring, in base64. With no usable keyring the
// password is never written: it lives in memory until the app closes.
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

export interface Account {
  readonly id: AccountId;
  readonly address: string;
  readonly server: ServerSettings;
  /** The stored password, decrypted; null when none was stored or it would not decrypt. */
  readonly password: string | null;
  readonly remembered: boolean;
}

interface StoredAccount {
  id: string;
  address: string;
  server: ServerSettings;
  secret?: string;
}

export interface AccountStore {
  list(): Account[];
  /** Adds the account, or replaces the one with the same address. */
  save(address: string, server: ServerSettings, password: string): Account;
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

const isStored = (a: unknown): a is StoredAccount => {
  const v = a as Record<string, unknown> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v['id'] === 'string' &&
    typeof v['address'] === 'string' &&
    isServer(v['server']) &&
    (v['secret'] === undefined || typeof v['secret'] === 'string')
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
    let password: string | null = null;
    if (a.secret !== undefined && cipher.usable()) {
      try {
        password = cipher.decrypt(Buffer.from(a.secret, 'base64'));
      } catch {
        password = null; // another machine, or a reset keyring: as if none was stored
      }
    }
    return { id: a.id as AccountId, address: a.address, server: a.server, password, remembered: password !== null };
  };

  return {
    list: () => stored.map(open),
    save: (address, server, password) => {
      const existing = stored.find((a) => a.address === address);
      const entry: StoredAccount = { id: existing?.id ?? randomUUID(), address, server };
      if (cipher.usable()) entry.secret = cipher.encrypt(password).toString('base64');
      stored = existing ? stored.map((a) => (a === existing ? entry : a)) : [...stored, entry];
      write();
      return { id: entry.id as AccountId, address, server, password, remembered: entry.secret !== undefined };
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
