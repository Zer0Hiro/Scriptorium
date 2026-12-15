import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sortOf } from './sort.ts';

const h = (text: string) => Buffer.from(text.replace(/\n/g, '\r\n'), 'latin1');

test('List-Unsubscribe or List-Id make a leaflet', () => {
  assert.equal(sortOf(h('List-Unsubscribe: <mailto:leave@x.example>\n\n')), 'leaflet');
  assert.equal(sortOf(h('List-Id: News <news.x.example>\n\n')), 'leaflet');
});

test('Precedence bulk, list or junk makes a leaflet, any other value a letter', () => {
  for (const value of ['bulk', 'list', 'junk', 'Bulk']) assert.equal(sortOf(h(`Precedence: ${value}\n\n`)), 'leaflet', value);
  assert.equal(sortOf(h('Precedence: first-class\n\n')), 'letter');
});

test('a folded header and upper-case names', () => {
  assert.equal(sortOf(h('PRECEDENCE:\n bulk\n\n')), 'leaflet');
  assert.equal(sortOf(h('LIST-ID:\n\t<news.x.example>\n\n')), 'leaflet');
});

test('empty values, no headers and nothing at all are letters', () => {
  assert.equal(sortOf(h('List-Id: \n\n')), 'letter');
  assert.equal(sortOf(h('List-Unsubscribe:\n\n')), 'letter');
  assert.equal(sortOf(h('\n')), 'letter');
  assert.equal(sortOf(Buffer.alloc(0)), 'letter');
  assert.equal(sortOf(undefined), 'letter');
});

test('Auto-Submitted alone is a letter', () => {
  assert.equal(sortOf(h('Auto-Submitted: auto-generated\n\n')), 'letter');
});
