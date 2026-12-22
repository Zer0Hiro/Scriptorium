import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spokenName, splitName, withSpokenName } from '../names.ts';

test('the ending is what follows the last dot', () => {
  assert.deepEqual(splitName('report.pdf'), { base: 'report', ending: '.pdf' });
  assert.deepEqual(splitName('a.tar.gz'), { base: 'a.tar', ending: '.gz' });
  assert.deepEqual(splitName('מפה.pdf'), { base: 'מפה', ending: '.pdf' });
  for (const plain of ['attachment', '.hidden', 'dot.', '']) assert.deepEqual(splitName(plain), { base: plain, ending: '' });
});

test('a name with no right-to-left letter is said as it is', () => {
  for (const name of ['report.pdf', 'Билеты.pdf', 'a (2).png']) assert.equal(spokenName(name), name);
});

test('a Hebrew name keeps its letters in order and its ending apart, last', () => {
  for (const name of ['מפה.pdf', 'מפה.7z', 'חשבון 12.5', 'report מפה.exe']) {
    const said = spokenName(name);
    assert.equal(said.replace(/[\u2066-\u2069]/g, ''), name);
    // every isolate that opens closes, so the sentence round the name keeps its own order
    assert.equal(said.match(/[\u2066-\u2068]/g)?.length, said.match(/\u2069/g)?.length);
    assert.ok(said.endsWith(`\u2066${splitName(name).ending}\u2069\u2069`));
  }
});

test('a sentence from main gets the same name', () => {
  assert.equal(withSpokenName('Scriptorium could not save מפה.pdf in Downloads.', 'מפה.pdf'), `Scriptorium could not save ${spokenName('מפה.pdf')} in Downloads.`);
  assert.equal(withSpokenName('No.', ''), 'No.');
  assert.equal(withSpokenName('$& stays', '$&'), '$& stays');
});
