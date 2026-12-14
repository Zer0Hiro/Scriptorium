// Appends new letters to alice's inbox on the test server, as another mail client would, so a
// running Scriptorium hears them arrive.
//
//   npm run mail:knock               one letter, dated now
//   npm run mail:knock -- 3          three letters from three senders
//   npm run mail:knock -- --old      dated an hour back
//   npm run mail:knock -- --seen     already read
//   npm run mail:knock -- --from="<b>Eve</b> & co"   the sender's name
//   npm run mail:knock -- --port=19993   another server (the Dovecot check)
import { randomUUID } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { USER } from './users.mjs';

const SENDERS = [
  ['Miriam Cohen', 'miriam@example.org'],
  ['David Levy', 'david@example.com'],
  ['Anna Petrova', 'anna@example.net'],
  ['Brother Anselm', 'anselm@example.org'],
  ['Eleanor Vane', 'eleanor@example.com'],
];

/** A display name as a header carries it: an encoded word when it is not plain ASCII words. */
function nameHeader(name) {
  return /^[\w .'-]*$/.test(name) ? `"${name}"` : `=?UTF-8?B?${Buffer.from(name).toString('base64')}?=`;
}

function knockLetter(i, { from = null, date = new Date() } = {}) {
  const [name, address] = SENDERS[i % SENDERS.length];
  return [
    `From: ${nameHeader(from ?? name)} <${address}>`,
    `To: ${USER.address}`,
    `Subject: A knock at ${date.toISOString().slice(11, 19)}, letter ${i + 1}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomUUID()}@example.org>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    `This letter came while Scriptorium was watching. It is letter ${i + 1}.`,
    '',
  ].join('\r\n');
}

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const count = Math.max(1, Math.min(20, Number(args.find((a) => /^\d+$/.test(a)) ?? 1)));
const old = args.includes('--old');
const seen = args.includes('--seen');
const from = option('from');
const port = Number(option('port') ?? 1993);

const client = new ImapFlow({
  host: '127.0.0.1',
  port,
  secure: true,
  auth: { user: USER.username, pass: USER.password },
  tls: { rejectUnauthorized: false },
  logger: false,
  disableAutoIdle: true,
});
await client.connect();
try {
  const date = new Date(Date.now() - (old ? 3600_000 : 0));
  for (let i = 0; i < count; i++) {
    await client.append('INBOX', Buffer.from(knockLetter(i, { from, date })), seen ? ['\\Seen'] : [], date);
  }
  console.log(`Appended ${count} letter${count === 1 ? '' : 's'} to ${USER.address} on port ${port}${old ? ', dated an hour back' : ''}${seen ? ', read' : ''}.`);
} finally {
  await client.logout();
}
