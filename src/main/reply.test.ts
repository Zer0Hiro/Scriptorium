import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LetterBody, LetterSummary } from '../shared/ipc.ts';
import { answer, hasOthers, prefixed, quote } from '../reply.ts';
import { checkRecipients, parseAddress, parseRecipients } from '../shared/address.ts';

const OWN = 'alice@scriptorium.test';
const letter: LetterSummary = {
  box: 'inbox',
  uidValidity: '1',
  uid: 7,
  from: { name: 'David Levy', address: 'david@scriptorium.test' },
  subject: 'Friday supper',
  date: new Date(2026, 11, 14, 10, 2).toISOString(),
  seen: true,
  attachments: 0,
  sort: 'letter',
  to: null,
};
const body: LetterBody = {
  ref: { box: 'inbox', uidValidity: '1', uid: 7 },
  content: { text: 'Come at seven.\n> earlier\nשלום', html: null },
  truncated: { text: false, html: false },
  attachments: [],
  pictures: [],
  heading: {
    messageId: '<thread-3@scriptorium.test>',
    references: ['<thread-1@scriptorium.test>', '<thread-2@scriptorium.test>'],
    replyTo: [{ name: 'Levy Household', address: 'household@scriptorium.test' }],
    to: [
      { name: 'alice@scriptorium.test', address: 'alice@scriptorium.test' },
      { name: 'Miriam Cohen', address: 'miriam@scriptorium.test' },
    ],
    cc: [
      { name: 'Ruth Abrams', address: 'ruth@scriptorium.test' },
      { name: 'alice', address: 'Alice@scriptorium.test' },
    ],
  },
};
const TEXT = 'Come at seven.\n> earlier\nשלום';

test('reply goes to Reply-To, with Re:, the thread and the quote under an attribution', () => {
  const r = answer('reply', letter, body, TEXT, OWN);
  assert.equal(r.to, 'Levy Household <household@scriptorium.test>');
  assert.equal(r.cc, '');
  assert.equal(r.subject, 'Re: Friday supper');
  assert.deepEqual(r.thread, {
    kind: 'reply',
    inReplyTo: '<thread-3@scriptorium.test>',
    references: ['<thread-1@scriptorium.test>', '<thread-2@scriptorium.test>', '<thread-3@scriptorium.test>'],
  });
  assert.equal(r.text, '\n\nOn 14 December 2026 at 10:02, David Levy wrote:\n> Come at seven.\n>> earlier\n> שלום');
});

test('reply to all adds the other To and the Cc, never the user', () => {
  const r = answer('all', letter, body, TEXT, OWN);
  assert.equal(r.to, 'Levy Household <household@scriptorium.test>, Miriam Cohen <miriam@scriptorium.test>');
  assert.equal(r.cc, 'Ruth Abrams <ruth@scriptorium.test>');
  assert.equal(hasOthers(letter, body, OWN), true);
  assert.equal(hasOthers(letter, { ...body, heading: { ...body.heading, to: [body.heading.to[0]!], cc: [] } }, OWN), false);
});

test('forward: Fwd:, an empty To, the block unquoted, no In-Reply-To', () => {
  const f = answer('forward', letter, body, TEXT, OWN);
  assert.equal(f.to, '');
  assert.equal(f.subject, 'Fwd: Friday supper');
  assert.equal(f.thread?.inReplyTo, null);
  assert.match(f.text, /^\n\n---------- Forwarded letter ----------\nFrom: David Levy <david@scriptorium.test>\nDate: 14 December 2026 at 10:02\nSubject: Friday supper\nTo: alice@scriptorium.test, Miriam Cohen <miriam@scriptorium.test>\n\nCome at seven\./);
});

test('one prefix, and (no subject) gives the prefix alone', () => {
  assert.equal(prefixed('Re: ', 'RE: hi'), 'RE: hi');
  assert.equal(prefixed('Fwd: ', 'Fw: hi'), 'Fw: hi');
  assert.equal(prefixed('Re: ', '(no subject)'), 'Re: ');
});

test('a long quote ends with [...], and references keep the first and the last 20', () => {
  assert.match(quote('x'.repeat(20_000)), /\n> \[\.\.\.\]$/);
  const many = Array.from({ length: 30 }, (_, i) => `<r${i}@x.test>`);
  const r = answer('reply', letter, { ...body, heading: { ...body.heading, references: many } }, '', OWN);
  assert.equal(r.thread!.references.length, 21);
  assert.equal(r.thread!.references[0], '<r0@x.test>');
  assert.equal(r.thread!.references.at(-1), '<thread-3@scriptorium.test>');
});

test('every recipient a reply writes reads back as that one person and no one else', () => {
  const hostile = [
    { name: 'spy@evil.test, Friend', address: 'friend@scriptorium.test' },
    { name: 'Rep\r\nBcc: evil2@evil.test', address: 'reply@scriptorium.test' },
    { name: 'Evil" <evil4@evil.test>', address: 'sink2@scriptorium.test' },
    { name: 'a; b "c" \\ d', address: 'd@scriptorium.test' },
    { name: '', address: 'a@b.test,spy@evil.test' },
    { name: 'X', address: 'x@b.test>, spy@evil.test' },
  ];
  for (const from of hostile) {
    const letterFrom = { ...letter, from, subject: 'Plans\r\nBcc: evil6@evil.test' };
    const bodyFrom = { ...body, heading: { ...body.heading, replyTo: [from], to: [], cc: [] } };
    const paper = answer('reply', letterFrom, bodyFrom, TEXT, OWN);
    const tokens = parseRecipients(paper.to);
    assert.equal(tokens.length, 1, paper.to);
    const valid = parseAddress(from.address) !== null;
    if (valid) assert.deepEqual(tokens[0]!.ok && tokens[0]!.value.address, from.address, paper.to);
    else assert.equal(tokens[0]!.ok, false, paper.to);
    assert.equal(paper.subject, 'Re: Plans Bcc: evil6@evil.test');
  }
});

test('reply to all on a letter with hostile names gives lines that seal', () => {
  const heading = {
    ...body.heading,
    replyTo: [{ name: 'spy@evil.test, Friend', address: 'friend@scriptorium.test' }],
    to: [{ name: 'Evil" <evil4@evil.test>', address: 'sink2@scriptorium.test' }],
    cc: [{ name: '=?utf-8?q?_evil5@evil.test?=', address: 'ruth@scriptorium.test' }],
  };
  const paper = answer('all', letter, { ...body, heading }, TEXT, OWN);
  const checked = checkRecipients(paper.to, paper.cc);
  assert.ok(checked.ok);
  assert.deepEqual(
    [...checked.to, ...checked.cc].map((p) => p.address),
    ['friend@scriptorium.test', 'sink2@scriptorium.test', 'ruth@scriptorium.test'],
  );
});
