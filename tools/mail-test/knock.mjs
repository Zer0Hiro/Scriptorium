// Appends new letters to alice's inbox on the test server, as another mail client would, so a
// running Scriptorium hears them arrive.
//
//   npm run mail:knock               one letter, dated now
//   npm run mail:knock -- 3          three letters from three senders
//   npm run mail:knock -- --old      dated an hour back
//   npm run mail:knock -- --seen     already read
//   npm run mail:knock -- --from="<b>Eve</b> & co"   the sender's name
//   npm run mail:knock -- --from-address=miriam@example.org   every letter from that address
//   npm run mail:knock -- 2 --leaflet   newsletters: with List-Unsubscribe and List-Id
//   npm run mail:knock -- --port=19993   another server (the Dovecot check)
//   npm run mail:knock -- --read-newest     another device reads the newest unread letter
//   npm run mail:knock -- --remove-newest   another device removes the newest letter for good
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

function knockLetter(i, { from = null, fromAddress = null, leaflet = false, date = new Date() } = {}) {
  const [name, address] = fromAddress
    ? (SENDERS.find(([, a]) => a === fromAddress) ?? [fromAddress.split('@')[0], fromAddress])
    : SENDERS[i % SENDERS.length];
  const list = leaflet ? [`List-Id: News from ${name} <news.${address.split('@')[1]}>`, `List-Unsubscribe: <mailto:leave@${address.split('@')[1]}>`] : [];
  return [
    `From: ${nameHeader(from ?? name)} <${address}>`,
    ...list,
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
const fromAddress = option('from-address');
const leaflet = args.includes('--leaflet');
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
  if (args.includes('--read-newest') || args.includes('--remove-newest')) {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const read = args.includes('--read-newest');
      const uids = (await client.search(read ? { seen: false } : { all: true }, { uid: true })) || [];
      const uid = Math.max(0, ...uids);
      if (!uid) console.log(read ? 'No unread letter.' : 'The inbox is empty.');
      else if (read) {
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
        console.log(`Marked the letter with UID ${uid} read, as another device would.`);
      } else {
        await client.messageDelete(String(uid), { uid: true });
        console.log(`Removed the letter with UID ${uid}, as another device would.`);
      }
    } finally {
      lock.release();
    }
  } else {
    const date = new Date(Date.now() - (old ? 3600_000 : 0));
    for (let i = 0; i < count; i++) {
      await client.append('INBOX', Buffer.from(knockLetter(i, { from, fromAddress, leaflet, date })), seen ? ['\\Seen'] : [], date);
    }
    console.log(`Appended ${count} letter${count === 1 ? '' : 's'} to ${USER.address} on port ${port}${old ? ', dated an hour back' : ''}${seen ? ', read' : ''}${leaflet ? ', as leaflets' : ''}.`);
  }
} finally {
  await client.logout();
}
