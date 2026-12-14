import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRecipients } from '../shared/address.ts';

const values = (line: string) => parseRecipients(line).map((t) => (t.ok ? t.value : { bad: t.raw }));

test('good addresses, with and without a name', () => {
  assert.deepEqual(values('david@example.com'), [{ name: '', address: 'david@example.com' }]);
  assert.deepEqual(values('David Levy <david@Example.COM>'), [{ name: 'David Levy', address: 'david@example.com' }]);
  assert.deepEqual(values("o'brien+tag@mail.example.org"), [{ name: '', address: "o'brien+tag@mail.example.org" }]);
});

test('a name with a comma in quotes, and both separators', () => {
  assert.deepEqual(values('david@example.com, "Levy, Miriam" <miriam@example.org>; nobody'), [
    { name: '', address: 'david@example.com' },
    { name: 'Levy, Miriam', address: 'miriam@example.org' },
    { bad: 'nobody' },
  ]);
});

test('a Hebrew domain is turned to ASCII, a Hebrew local part is refused', () => {
  assert.deepEqual(values('shalom@דוגמה.ישראל'), [{ name: '', address: 'shalom@xn--6dbbec0c.xn--4dbrk0ce' }]);
  assert.deepEqual(values('שלום@example.com'), [{ bad: 'שלום@example.com' }]);
});

test('bad addresses are refused', () => {
  for (const bad of [
    'team: a@x.test, b@x.test;', // a group: the first piece has a colon in its local part
    'a@[127.0.0.1]', // an address literal
    '"a b"@example.com', // a quoted local part
    'a@localhost', // one label
    'a@example.123', // an all-digit last label
    '.a@example.com',
    'a..b@example.com',
    'a.@example.com',
    'a@example.com:25',
    'a@exa mple.com',
    `${'a'.repeat(65)}@example.com`,
  ]) {
    assert.ok(parseRecipients(bad).some((t) => !t.ok), bad);
  }
});

test('a line with a line break and an SMTP command in it is one recipient, shown as read', () => {
  // the strip shows this name and this address; nodemailer never sees the line
  assert.deepEqual(values('b@x.test\r\nRCPT TO:<evil@x.test>'), [{ name: 'b@x.test RCPT TO:', address: 'evil@x.test' }]);
});

test('the same address twice counts once', () => {
  assert.deepEqual(values('a@x.test, A <A@X.TEST>; a@x.test'), [{ name: '', address: 'a@x.test' }]);
});

test('51 recipients parse; the limit is the letter’s to keep', () => {
  const line = Array.from({ length: 51 }, (_, i) => `p${i}@x.test`).join(', ');
  assert.equal(parseRecipients(line).filter((t) => t.ok).length, 51);
});

test('empty pieces are skipped', () => {
  assert.deepEqual(values(' , ;a@x.test,, '), [{ name: '', address: 'a@x.test' }]);
});
