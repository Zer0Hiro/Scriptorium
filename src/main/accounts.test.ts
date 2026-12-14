import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ServerSettings } from '../shared/ipc.ts';
import { createAccountStore, type Cipher } from './accounts.ts';

const SERVER: ServerSettings = { host: '127.0.0.1', port: 1993, security: 'tls', username: 'alice' };
const PASSWORD = 's3cret-password';

/** Reverses the bytes: enough to prove the file never holds the clear text. */
const working: Cipher = {
  usable: () => true,
  encrypt: (s) => Buffer.from(s).reverse(),
  decrypt: (b) => Buffer.from(b).reverse().toString(),
};
const unusable: Cipher = {
  usable: () => false,
  encrypt: () => assert.fail('must not encrypt without a keyring'),
  decrypt: () => assert.fail('must not decrypt without a keyring'),
};

const fresh = () => path.join(mkdtempSync(path.join(tmpdir(), 'scriptorium-accounts-')), 'accounts.json');

describe('the accounts file', () => {
  it('holds no clear password and reads it back through the cipher', () => {
    const file = fresh();
    const saved = createAccountStore(file, working).save('alice@scriptorium.test', SERVER, PASSWORD, 'password');
    assert.equal(saved.remembered, true);
    const raw = readFileSync(file, 'utf8');
    assert.ok(!raw.includes(PASSWORD));
    const [again] = createAccountStore(file, working).list();
    assert.equal(again?.secret, PASSWORD);
    assert.deepEqual(again?.server, SERVER);
  });

  it('writes no secret at all when the keyring is unusable', () => {
    const file = fresh();
    const saved = createAccountStore(file, unusable).save('alice@scriptorium.test', SERVER, PASSWORD, 'password');
    assert.equal(saved.remembered, false);
    const data = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(data.version, 1);
    assert.equal(data.accounts.length, 1);
    assert.equal('secret' in data.accounts[0], false);
    assert.equal(createAccountStore(file, unusable).list()[0]?.secret, null);
  });

  it('treats a secret that will not decrypt as missing', () => {
    const file = fresh();
    createAccountStore(file, working).save('alice@scriptorium.test', SERVER, PASSWORD, 'password');
    const broken: Cipher = { ...working, decrypt: () => { throw new Error('bad key'); } };
    assert.equal(createAccountStore(file, broken).list()[0]?.secret, null);
  });

  it('replaces an account with the same address, and removes', () => {
    const file = fresh();
    const store = createAccountStore(file, working);
    const first = store.save('alice@scriptorium.test', SERVER, PASSWORD, 'password');
    const second = store.save('alice@scriptorium.test', { ...SERVER, port: 993 }, 'new', 'password');
    assert.equal(second.id, first.id);
    assert.equal(store.list().length, 1);
    assert.equal(store.remove(first.id), true);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).accounts, []);
  });

  it('keeps a Google account with its refresh token encrypted, and forgets the token on demand', () => {
    const file = fresh();
    const token = '1//refresh-token-that-must-not-show';
    const store = createAccountStore(file, working);
    const saved = store.save('alice@gmail.com', { ...SERVER, host: 'imap.gmail.com', username: 'alice@gmail.com' }, token, 'google');
    const raw = readFileSync(file, 'utf8');
    assert.ok(!raw.includes(token));
    assert.equal(JSON.parse(raw).accounts[0].oauth, 'google');
    const [again] = createAccountStore(file, working).list();
    assert.equal(again?.how, 'google');
    assert.equal(again?.secret, token);
    store.forgetSecret(saved.id);
    const [after] = createAccountStore(file, working).list();
    assert.equal(after?.secret, null);
    assert.equal(after?.address, 'alice@gmail.com');
  });

  it('reads a step 3a file as a password account', () => {
    const file = fresh();
    const secret = working.encrypt(PASSWORD).toString('base64');
    writeFileSync(file, JSON.stringify({ version: 1, accounts: [{ id: 'a1', address: 'alice@scriptorium.test', server: SERVER, secret }] }));
    const [account] = createAccountStore(file, working).list();
    assert.equal(account?.how, 'password');
    assert.equal(account?.secret, PASSWORD);
  });

  it('sets a corrupt file aside and starts empty, without overwriting it', () => {
    const file = fresh();
    writeFileSync(file, '{ not json');
    const store = createAccountStore(file, working);
    assert.deepEqual(store.list(), []);
    const aside = readdirSync(path.dirname(file)).filter((f) => f.startsWith('accounts.json.unreadable-'));
    assert.equal(aside.length, 1);
    assert.equal(readFileSync(path.join(path.dirname(file), aside[0]!), 'utf8'), '{ not json');
  });
});

describe('the outgoing server and the name', () => {
  it('are stored, read back, and kept when the account signs in again', () => {
    const file = fresh();
    const store = createAccountStore(file, working);
    const { id } = store.save('alice@scriptorium.test', SERVER, PASSWORD, 'password');
    const smtp: ServerSettings = { host: '127.0.0.1', port: 1587, security: 'starttls', username: 'alice' };
    store.setSmtp(id, smtp);
    store.setName(id, 'Alice Liddell');
    const again = createAccountStore(file, working);
    again.save('alice@scriptorium.test', SERVER, 'new-password', 'password');
    const [account] = createAccountStore(file, working).list();
    assert.equal(account?.id, id);
    assert.deepEqual(account?.smtp, smtp);
    assert.equal(account?.name, 'Alice Liddell');
    assert.equal(account?.secret, 'new-password');
  });

  it('a step 3a file without them reads as none and an empty name', () => {
    const file = fresh();
    writeFileSync(file, JSON.stringify({ version: 1, accounts: [{ id: 'x', address: 'a@b.test', server: SERVER }] }));
    const [account] = createAccountStore(file, working).list();
    assert.equal(account?.smtp, null);
    assert.equal(account?.name, '');
  });
});

describe('the folders the user agreed to', () => {
  it('are stored, read back, and kept when the account signs in again', () => {
    const file = fresh();
    const store = createAccountStore(file, working);
    const { id } = store.save('alice@scriptorium.test', SERVER, PASSWORD, 'password');
    store.setFolder(id, 'kept', 'Archive');
    store.setFolder(id, 'burned', 'Papierkorb');
    createAccountStore(file, working).save('alice@scriptorium.test', SERVER, 'new-password', 'password');
    const [account] = createAccountStore(file, working).list();
    assert.deepEqual(account?.folders, { kept: 'Archive', burned: 'Papierkorb' });
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 1);
  });

  it('a file without them reads as none agreed', () => {
    const file = fresh();
    writeFileSync(file, JSON.stringify({ version: 1, accounts: [{ id: 'x', address: 'a@b.test', server: SERVER }] }));
    assert.deepEqual(createAccountStore(file, working).list()[0]?.folders, {});
  });
});
