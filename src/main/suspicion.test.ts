import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suspicion } from '../suspicion.ts';

const from = { name: 'Patreon', address: 'bingo@patreon.com' };
const own = 'alice@example.org';

test('ordinary pictures on named servers are not suspicious', () => {
  assert.equal(suspicion(['https://c10.patreonusercontent.com/a.png', 'https://img.northwind.example/lake.jpg?w=600'], from, own), null);
  assert.equal(suspicion([], from, own), null);
});

test('a picture on a bare internet address is suspicious', () => {
  assert.match(suspicion(['https://203.0.113.9/x.png'], from, own) ?? '', /bare internet address/);
  assert.match(suspicion(['https://[2001:db8::1]/x.png'], from, own) ?? '', /bare internet address/);
});

test("a picture address that carries the reader's own address is suspicious", () => {
  for (const u of [
    'https://t.example/o.png?to=alice@example.org',
    'https://t.example/o.png?to=ALICE%40example.org',
    `https://t.example/o.png?u=${btoa(own)}`,
    `https://t.example/${btoa(own).replace(/=+$/, '')}.png`,
  ])
    assert.match(suspicion([u], from, own) ?? '', /your own email address/, u);
});

test('a sender name that shows another address is suspicious', () => {
  assert.match(suspicion(['https://a.example/x.png'], { name: 'service@paypal.com', address: 'x@evil.example' }, own) ?? '', /paypal\.com/);
  assert.equal(suspicion(['https://a.example/x.png'], { name: 'Bingo (bingo@patreon.com)', address: 'bingo@patreon.com' }, own), null);
});
