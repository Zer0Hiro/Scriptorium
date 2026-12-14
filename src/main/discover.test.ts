import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { discover, discoverOutgoing, parseAutoconfig, parseOutgoing, type Network } from './discover.ts';

/** A network that records every call and answers from tables. */
function fakeNetwork(answers: { pages?: Record<string, string>; mx?: Record<string, string> } = {}) {
  const calls: string[] = [];
  const net: Network = {
    fetch: async (url) => {
      calls.push(url);
      const page = answers.pages?.[url];
      return { ok: page !== undefined, text: async () => page ?? '' };
    },
    resolveMx: async (domain) => {
      calls.push(`mx:${domain}`);
      const mx = answers.mx?.[domain];
      if (!mx) throw Object.assign(new Error('no MX'), { code: 'ENODATA' });
      return [{ exchange: mx, priority: 10 }];
    },
    resolveSrv: async (name) => {
      calls.push(`srv:${name}`);
      throw Object.assign(new Error('no SRV'), { code: 'ENODATA' });
    },
  };
  return { net, calls };
}

const never = new AbortController().signal;

const XML = `<?xml version="1.0"?>
<clientConfig version="1.1"><emailProvider id="example.net">
  <incomingServer type="pop3"><hostname>pop.example.net</hostname><port>995</port><socketType>SSL</socketType></incomingServer>
  <incomingServer type="imap"><hostname>imap.example.net</hostname><port>143</port><socketType>STARTTLS</socketType><username>%EMAILLOCALPART%</username></incomingServer>
</emailProvider></clientConfig>`;

describe('discovery', () => {
  it('knows the providers in its table without asking the network', async () => {
    const { net, calls } = fakeNetwork();
    const gmail = await discover('someone@gmail.com', net, never);
    assert.equal(gmail.foundBy, 'table');
    assert.equal(gmail.signIn.how, 'app-password');
    assert.deepEqual(gmail.server, { host: 'imap.gmail.com', port: 993, security: 'tls', username: 'someone@gmail.com' });
    assert.equal((await discover('a@yahoo.co.uk', net, never)).signIn.how, 'app-password');
    assert.equal((await discover('a@icloud.com', net, never)).server?.host, 'imap.mail.me.com');
    const proton = await discover('a@pm.me', net, never);
    assert.equal(proton.signIn.how, 'bridge');
    assert.deepEqual(proton.server, { host: '127.0.0.1', port: 1143, security: 'starttls', username: 'a@pm.me' });
    assert.equal((await discover('a@hotmail.com', net, never)).signIn.how, 'not-yet');
    assert.deepEqual(calls, []);
  });

  it('sends nothing for a reserved domain', async () => {
    const { net, calls } = fakeNetwork();
    for (const address of ['alice@scriptorium.test', 'a@b.example', 'a@c.invalid', 'a@d.localhost', 'a@e.local']) {
      const found = await discover(address, net, never);
      assert.equal(found.foundBy, 'nothing');
      assert.equal(found.server, null);
    }
    assert.deepEqual(calls, []);
  });

  it('parses an autoconfig document: the first IMAP server', () => {
    assert.deepEqual(parseAutoconfig(XML, 'jo@example.net'), { host: 'imap.example.net', port: 143, security: 'starttls', username: 'jo' });
    assert.equal(parseAutoconfig('<not xml', 'jo@example.net'), null);
  });

  it('asks the ISPDB with the domain only', async () => {
    const { net, calls } = fakeNetwork({ pages: { 'https://autoconfig.thunderbird.net/v1.1/example.net': XML } });
    const found = await discover('jo@example.net', net, never);
    assert.equal(found.foundBy, 'ispdb');
    assert.deepEqual(calls, ['https://autoconfig.thunderbird.net/v1.1/example.net']);
  });

  it('recognises a custom domain hosted by Google or Microsoft by its MX', async () => {
    const { net } = fakeNetwork({ mx: { 'firm.org': 'aspmx.l.google.com', 'shop.org': 'shop-org.mail.protection.outlook.com' } });
    const google = await discover('me@firm.org', net, never);
    assert.equal(google.foundBy, 'mx');
    assert.equal(google.server?.host, 'imap.gmail.com');
    assert.equal(google.signIn.how, 'app-password');
    assert.equal((await discover('me@shop.org', net, never)).signIn.how, 'not-yet');
  });

  it('asks for the server when every step misses, and stops when cancelled', async () => {
    const { net, calls } = fakeNetwork();
    const found = await discover('me@nowhere.org', net, never);
    assert.equal(found.foundBy, 'nothing');
    assert.ok(calls.includes('srv:_imaps._tcp.nowhere.org'));
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(discover('me@nowhere.org', net, controller.signal), { kind: 'cancelled' });
  });
});

const OUT = `<?xml version="1.0"?>
<clientConfig version="1.1"><emailProvider id="example.net">
  <incomingServer type="imap"><hostname>imap.example.net</hostname><port>993</port><socketType>SSL</socketType></incomingServer>
  <outgoingServer type="smtp"><hostname>Smtp.Example.net</hostname><port>587</port><socketType>STARTTLS</socketType><username>%EMAILADDRESS%</username></outgoingServer>
</emailProvider></clientConfig>`;

describe('finding the outgoing server', () => {
  it('parses the first SMTP server of an autoconfig document', () => {
    assert.deepEqual(parseOutgoing(OUT, 'jo@example.net'), { host: 'smtp.example.net', port: 587, security: 'starttls', username: 'jo@example.net' });
    assert.equal(parseOutgoing(XML, 'jo@example.net'), null);
  });

  it('a reserved domain sends nothing and finds nothing', async () => {
    const { net, calls } = fakeNetwork();
    assert.equal(await discoverOutgoing('alice@scriptorium.test', net, never), null);
    assert.deepEqual(calls, []);
  });

  it('autoconfig first; then an MX in the table gives its row; then SRV; never a guess', async () => {
    const auto = fakeNetwork({ pages: { 'https://autoconfig.example.net/mail/config-v1.1.xml': OUT } });
    assert.equal((await discoverOutgoing('jo@example.net', auto.net, never))?.host, 'smtp.example.net');
    const mx = fakeNetwork({ mx: { 'firm.org': 'aspmx.l.google.com' } });
    assert.deepEqual(await discoverOutgoing('jo@firm.org', mx.net, never), { host: 'smtp.gmail.com', port: 465, security: 'tls', username: 'jo@firm.org' });
    const none = fakeNetwork();
    assert.equal(await discoverOutgoing('jo@nowhere.org', none.net, never), null);
    assert.ok(none.calls.includes('srv:_submissions._tcp.nowhere.org'));
    assert.ok(none.calls.includes('srv:_submission._tcp.nowhere.org'));
    assert.ok(none.calls.every((c) => !c.includes('smtp.nowhere')));
  });
});
