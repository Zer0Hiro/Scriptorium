import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { ServerSettings } from '../shared/ipc.ts';
import { startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { imapRefusedToken, mapError, mapFileError, mapSmtpError, MailFailure } from './errors.ts';
import { FileFailure } from './files.ts';
import { OAuthFailure, Unreachable } from './oauth.ts';
import { createSession, readFolders, type ConnectOptions } from './imap.ts';

const online = true;

/** What connecting with these settings gives, mapped. */
async function failure(settings: ServerSettings, password = USER.password, options?: ConnectOptions) {
  const session = createSession(settings, { kind: 'password', password }, options);
  try {
    await session.run(readFolders);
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

describe('sign-in with Google, as sentences', () => {
  const oauth = { address: 'alice@gmail.com', testing: true };
  const google = (err: unknown) => mapError(err, { server: { host: 'imap.gmail.com', port: 993 }, online, oauth });

  it('each row of the table', () => {
    assert.deepEqual(google(new OAuthFailure('denied')), { kind: 'sign-in-refused', sentence: 'The sign-in was cancelled at Google. Nothing has changed.' });
    assert.deepEqual(google(new OAuthFailure('refused', 'server_error')), { kind: 'sign-in-refused', sentence: 'Google refused the sign-in.', detail: 'server_error' });
    assert.equal(
      google(new OAuthFailure('refused', 'admin_policy_enforced')).sentence,
      'Your organisation has not allowed Scriptorium. Ask your administrator to approve it, or use an app password.',
    );
    assert.equal(google(new OAuthFailure('no-mail-permission')).kind, 'sign-in-refused');
    assert.match(google(new OAuthFailure('no-mail-permission')).sentence, /without permission to read your mail/);
    assert.deepEqual(google(new OAuthFailure('timeout')), { kind: 'timeout', sentence: 'Nobody finished the sign-in in the browser. Try again.' });
    assert.deepEqual(google(new OAuthFailure('cancelled')), { kind: 'cancelled', sentence: '' });
    assert.deepEqual(google(new OAuthFailure('registration', 'invalid_client: The OAuth client was not found.')), {
      kind: 'unknown',
      sentence: "Scriptorium's registration with Google is not set up correctly.",
      detail: 'invalid_client: The OAuth client was not found.',
    });
    assert.deepEqual(google(new OAuthFailure('no-browser')), { kind: 'unknown', sentence: 'Scriptorium could not open your browser.' });
    assert.deepEqual(google(new OAuthFailure('expired')), {
      kind: 'sign-in-expired',
      sentence: "Google no longer accepts Scriptorium's sign-in for alice@gmail.com. Sign in again. In Google's testing mode this happens every 7 days.",
    });
    const verified = mapError(new OAuthFailure('expired'), { server: { host: 'imap.gmail.com', port: 993 }, online, oauth: { ...oauth, testing: false } });
    assert.ok(!verified.sentence.includes('testing'));
  });

  it("Google's servers out of reach use the network rows with Google's host", () => {
    assert.equal(google(new Unreachable('oauth2.googleapis.com', 'ENOTFOUND')).sentence, 'There is no mail server named oauth2.googleapis.com. Check the server name.');
    assert.equal(google(new Unreachable('oauth2.googleapis.com', 'ETIMEDOUT')).kind, 'timeout');
  });

  it('IMAP refusing a fresh token, with the server status in the detail', () => {
    const err = { authenticationFailed: true, responseText: 'SASL authentication failed', oauthError: { status: 'invalid_token' } };
    const mapped = imapRefusedToken(err);
    assert.equal(mapped.kind, 'sign-in-refused');
    assert.match(mapped.sentence, /^Google accepted the sign-in, but its mail server refused it\./);
    assert.equal(mapped.detail, 'SASL authentication failed invalid_token');
  });
});

describe('moving letters, as sentences', () => {
  const server = { host: 'mail.example.org', port: 993 };
  const map = (err: unknown, folder?: { box: 'kept' | 'burned'; moving: boolean }) => mapError(err, { server, online: true, ...(folder ? { folder } : {}) });

  it('each row of the table', () => {
    assert.deepEqual(map(new MailFailure('cannot-move'), { box: 'kept', moving: true }), {
      kind: 'cannot-move',
      sentence: 'mail.example.org cannot move one letter without disturbing others. Scriptorium does not keep or burn letters on this server.',
    });
    assert.equal(
      map(new MailFailure('no-folder'), { box: 'kept', moving: true }).sentence,
      'The folder for kept letters is gone from mail.example.org. Press the coffer again to choose one.',
    );
    assert.equal(
      map(new MailFailure('no-folder'), { box: 'burned', moving: true }).sentence,
      'The folder for burned letters is gone from mail.example.org. Press the brazier again to choose one.',
    );
    assert.equal(map(new MailFailure('too-many-moves')).sentence, 'Scriptorium moves 60 letters a minute at most. Wait a moment.');
    assert.equal(
      map(new MailFailure('letter-gone'), { box: 'burned', moving: true }).sentence,
      'This letter is no longer where it was. Another device moved or deleted it.',
    );
    assert.equal(map(new MailFailure('letter-gone')).sentence, 'This letter is no longer on the server.');
  });
});

describe('saving and opening files', () => {
  const at = { name: 'report.pdf', folder: 'Downloads' };
  const disk = (code: string, syscall = 'open') => Object.assign(new Error(code), { code, syscall });
  it('says each sentence of the file table', () => {
    assert.equal(mapFileError(new FileFailure('file-too-large'), at)?.sentence, 'report.pdf is too large to save here.');
    assert.equal(mapFileError(new FileFailure('cannot-save', 'copies'), at)?.sentence, 'Downloads already holds 99 files named report.pdf.');
    assert.equal(mapFileError(disk('ENOSPC', 'write'), at)?.sentence, 'There is no room on the disk for report.pdf.');
    assert.equal(mapFileError(disk('EACCES'), at)?.sentence, 'Scriptorium may not write in Downloads.');
    assert.equal(mapFileError(disk('EIO', 'link'), at)?.sentence, 'Scriptorium could not save report.pdf in Downloads.');
    assert.equal(mapFileError(new FileFailure('cannot-open'), at)?.sentence, 'Scriptorium does not open this kind of file. It is in Downloads.');
    assert.equal(mapFileError(new FileFailure('cannot-open', 'gone'), at)?.sentence, 'report.pdf is no longer in Downloads.');
    assert.equal(mapFileError(new FileFailure('too-many-saves'), { ...at, minutes: 4 })?.sentence, 'Scriptorium saves 60 files in 10 minutes at most. Try again in 4 minutes.');
    assert.equal(mapFileError(new FileFailure('cancelled'), at)?.kind, 'cancelled');
  });
  it('leaves the server failures to the mail table', () => {
    assert.equal(mapFileError(new MailFailure('letter-gone'), at), null);
    assert.equal(mapFileError(Object.assign(new Error('x'), { code: 'ETIMEOUT', syscall: 'connect' }), at), null);
  });
});

describe('a file the provider will not carry', () => {
  it('is refused to take, with the words, and not too large', () => {
    const err = Object.assign(new Error('x'), { code: 'EMESSAGE', responseCode: 552, response: '552 5.7.0 This message was blocked because its content presents a potential security issue' });
    const { wait, error } = mapSmtpError(err, { server: { host: 'smtp.gmail.com', port: 465 }, online: true, recipients: 'Bob' });
    assert.equal(wait, false);
    assert.equal(error.kind, 'send-refused');
    assert.equal(error.sentence, 'smtp.gmail.com refused to take the letter.');
    assert.match(error.detail ?? '', /security issue/);
  });
});
