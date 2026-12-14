import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { ServerSettings } from '../shared/ipc.ts';
import { startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { mapError, MailFailure } from './errors.ts';
import { createSession, specialUse, type ConnectOptions } from './imap.ts';

const online = true;

/** What connecting with these settings gives, mapped. */
async function failure(settings: ServerSettings, password = USER.password, options?: ConnectOptions) {
  const session = createSession(settings, password, options);
  try {
    await session.run(specialUse);
  } catch (err) {
    return mapError(err, { server: settings, online });
  } finally {
    await session.close();
  }
  assert.fail('connected, but should have failed');
}

describe('real failures against the local server', () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  before(async () => {
    server = await startTestServer({ plaintext: true });
  });
  after(() => server.close());
  const at = (change: Partial<ServerSettings> = {}): ServerSettings => ({
    host: server.host,
    port: server.port,
    security: 'tls',
    username: USER.username,
    ...change,
  });

  it('a wrong password is refused, with the server words', async () => {
    const error = await failure(at(), 'wrong');
    assert.equal(error.kind, 'sign-in-refused');
    assert.equal(error.sentence, '127.0.0.1 refused this user name and password.');
    assert.ok(error.detail && error.detail.length > 0);
  });

  it('a closed port on a loopback host points at Proton Mail Bridge', async () => {
    const error = await failure(at({ port: 1 }));
    assert.equal(error.kind, 'refused');
    assert.equal(error.sentence, 'Nothing answers on 127.0.0.1 port 1. Start Proton Mail Bridge and try again.');
  });

  it('TLS to a plaintext port is the wrong security', async () => {
    const error = await failure(at({ port: server.plaintextPort! }));
    assert.equal(error.kind, 'wrong-security');
  });

  it('STARTTLS required but not offered sends no password', async () => {
    const error = await failure(at({ port: server.plaintextPort!, security: 'starttls' }));
    assert.equal(error.kind, 'no-encryption');
    assert.equal(error.sentence, '127.0.0.1 offers no encryption. Scriptorium did not send your password.');
  });

  it('a self-signed certificate is refused without the loopback exception', async () => {
    const error = await failure(at(), USER.password, { trustLoopback: false });
    assert.equal(error.kind, 'certificate');
  });
});

describe('the rest of the table, from hand-made errors', () => {
  const server = { host: 'mail.example.org', port: 993 };
  const map = (err: unknown, isOnline = true) => mapError(err, { server, online: isOnline });

  it('a missing host, online and offline', () => {
    assert.equal(map({ code: 'ENOTFOUND' }).kind, 'host-not-found');
    assert.equal(map({ code: 'EAI_AGAIN' }, false).kind, 'offline');
    assert.equal(map({ code: 'ENOTFOUND' }).sentence, 'There is no mail server named mail.example.org. Check the server name.');
  });

  it('a refused port off the loopback names the port', () => {
    assert.equal(map({ code: 'ECONNREFUSED' }).sentence, 'mail.example.org does not accept mail connections on port 993. Check the port.');
  });

  it('timeouts, wrong security and certificates', () => {
    for (const code of ['CONNECT_TIMEOUT', 'ETIMEOUT', 'ETIMEDOUT']) assert.equal(map({ code }).kind, 'timeout');
    for (const code of ['ERR_SSL_WRONG_VERSION_NUMBER', 'GREETING_TIMEOUT']) assert.equal(map({ code }).kind, 'wrong-security');
    for (const code of ['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'])
      assert.equal(map({ code }).kind, 'certificate');
  });

  it('sign-in refused, by provider', () => {
    const refused = { authenticationFailed: true, responseText: 'Invalid credentials (Failure)' };
    const gmail = mapError(refused, { server: { host: 'imap.gmail.com', port: 993 }, online });
    assert.equal(gmail.sentence, 'Google refused the sign-in. Gmail takes an app password here, not your usual password. Check it and try again.');
    assert.equal(gmail.detail, 'Invalid credentials (Failure)');
    const icloud = mapError(refused, { server: { host: 'imap.mail.me.com', port: 993 }, online });
    assert.match(icloud.sentence, /^Apple refused the sign-in\. iCloud takes an app password/);
  });

  it('our own failures, and anything else', () => {
    assert.equal(map(new MailFailure('letter-gone')).kind, 'letter-gone');
    assert.equal(map(new MailFailure('no-inbox')).kind, 'no-inbox');
    assert.deepEqual(map(new MailFailure('cancelled')), { kind: 'cancelled', sentence: '' });
    const other = map({ responseText: 'x'.repeat(500) });
    assert.equal(other.kind, 'unknown');
    assert.equal(other.detail?.length, 200);
  });
});
