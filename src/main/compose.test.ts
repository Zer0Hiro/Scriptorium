import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, letterHtml, toLetter, type Letter } from './compose.ts';
import type { PaperContent } from '../shared/ipc.ts';

const account = { address: 'alice@scriptorium.test', name: 'Alice' };
const content = (c: Partial<PaperContent>): PaperContent => ({ to: 'bob@example.com', cc: '', subject: 'Hello', text: 'Words.', thread: null, ...c });
const sentence = (c: Partial<PaperContent>) => {
  const r = toLetter(content(c), account);
  return r.ok ? null : r.error.sentence;
};

test('toLetter gives each bad-letter sentence', () => {
  assert.equal(sentence({ to: '' }), 'Write who the letter is for on the To line.');
  assert.equal(sentence({ to: 'bob@example.com, nobody' }), '"nobody" is not an email address. Check the To line.');
  assert.equal(sentence({ cc: 'x@' }), '"x@" is not an email address. Check the Cc line.');
  const many = Array.from({ length: 51 }, (_, i) => `p${i}@x.test`).join(', ');
  assert.equal(sentence({ to: many }), 'A letter can go to 50 people at most. This one has 51.');
  assert.equal(sentence({ text: 'x'.repeat(500_001) }), 'This letter is too long to send.');
  assert.equal(sentence({}), null);
});

test('toLetter drops from Cc whoever is in To, and cleans the subject and the text', () => {
  const r = toLetter(content({ cc: 'BOB@example.com, carol@example.com', subject: ' a\r\nb\tc ', text: 'x\r\ny\u0000z\u0007\tw' }), account);
  assert.ok(r.ok);
  assert.deepEqual(r.letter.cc, [{ name: '', address: 'carol@example.com' }]);
  assert.equal(r.letter.subject, 'a  b c');
  assert.equal(r.letter.text, 'x\nyz\tw');
});

test('letterHtml gives each line its direction and escapes the text', () => {
  const html = letterHtml('Hello\nשלום עולם\n12345\n\nПривет\n<script>"&"</script>');
  assert.equal(
    html,
    '<!DOCTYPE html><html><body><div dir="ltr">Hello</div><div dir="rtl">שלום עולם</div><div dir="rtl">12345</div>' +
      '<div><br></div><div dir="ltr">Привет</div><div dir="ltr">&lt;script&gt;&quot;&amp;&quot;&lt;/script&gt;</div></body></html>',
  );
  assert.doesNotMatch(html, /style|class|font|<a |<img/);
});

const letter = (over: Partial<Letter> = {}): Letter => ({
  from: { name: 'Alice', address: 'alice@scriptorium.test' },
  to: [{ name: 'Bob', address: 'bob@example.com' }],
  cc: [],
  subject: 'Hello',
  text: 'Words.',
  thread: null,
  ...over,
});
const headersOf = (raw: Buffer) => raw.toString('latin1').split('\r\n\r\n')[0]!;

test('the built message has the id, the date in +0000 and the thread', async () => {
  const { envelope, raw } = await build(
    letter({ thread: { kind: 'reply', inReplyTo: '<a@x.test>', references: ['<r1@x.test>', '<a@x.test>'] } }),
    '<1234@scriptorium.test>',
    new Date('2026-12-14T10:02:00Z'),
  );
  const h = headersOf(raw);
  assert.deepEqual(envelope, { from: 'alice@scriptorium.test', to: ['bob@example.com'] });
  assert.match(h, /^Message-ID: <1234@scriptorium\.test>$/m);
  assert.match(h, /^Date: Mon, 14 Dec 2026 10:02:00 \+0000$/m);
  assert.match(h, /^In-Reply-To: <a@x\.test>$/m);
  assert.match(h, /^References: <r1@x\.test> <a@x\.test>$/m);
  assert.match(h, /^Content-Type: multipart\/alternative/m);
});

test('no line over 78 bytes for Hebrew, Russian and a 1,500 character line, and no telling headers', async () => {
  const text = `${'שלום עולם, '.repeat(40)}\n${'Привет, мир. '.repeat(40)}\n${'a'.repeat(1500)}`;
  const { raw } = await build(letter({ text, subject: 'שלום Привет' }), '<x@scriptorium.test>', new Date());
  assert.doesNotMatch(raw.toString('latin1'), /[^\r]\n/); // no bare line feed
  for (const line of raw.toString('latin1').split('\r\n')) assert.ok(Buffer.byteLength(line, 'latin1') <= 78, line.slice(0, 40));
  const h = headersOf(raw);
  assert.doesNotMatch(h, /^(Bcc|User-Agent|X-Mailer):/im);
  assert.doesNotMatch(raw.toString('latin1'), /nodemailer|scriptorium-app/i);
});

test('a subject and a name with CR LF in them make no extra header', async () => {
  const r = toLetter(content({ subject: 'Hi\r\nBcc: evil@x.test' }), { address: account.address, name: 'A\r\nBcc: evil@x.test' });
  assert.ok(r.ok);
  const { raw, envelope } = await build(r.letter, '<x@scriptorium.test>', new Date());
  assert.doesNotMatch(headersOf(raw), /^Bcc:/im);
  assert.deepEqual(envelope.to, ['bob@example.com']);
});

test('ids that are not message ids are dropped from the thread', () => {
  const r = toLetter(content({ thread: { kind: 'reply', inReplyTo: '<a b@x>', references: ['<ok@x.test>', 'nope', '<c@d>\r\nX: y'] } }), account);
  assert.ok(r.ok);
  assert.deepEqual(r.letter.thread, { kind: 'reply', inReplyTo: null, references: ['<ok@x.test>'] });
});

test('References keeps the first id and the last 20', () => {
  const refs = Array.from({ length: 30 }, (_, i) => `<r${i}@x.test>`);
  const r = toLetter(content({ thread: { kind: 'forward', inReplyTo: null, references: refs } }), account);
  assert.ok(r.ok);
  assert.deepEqual(r.letter.thread?.references, [refs[0], ...refs.slice(-20)]);
});
