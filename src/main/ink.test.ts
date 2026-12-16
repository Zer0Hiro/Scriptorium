import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STROKE_MS, veilClip, veilOver, written, type Run, type Veil } from '../ink.ts';

/** A character 40 px wide at x 200 to 240 on the second line of a field set at 80 px. */
const run = (rtl: boolean): Run => ({ x: 200, y: 112, width: 40, height: 112, em: 80, rtl });
const veilAt = (rtl: boolean, age: number): Veil => {
  const veil = veilOver(run(rtl), age);
  assert.ok(veil);
  return veil;
};

test('the nib has written nothing at the key and everything at the end of the stroke', () => {
  assert.equal(written(0), 0);
  assert.equal(written(STROKE_MS), 1);
  assert.equal(written(STROKE_MS * 4), 1);
  assert.equal(written(-5), 0); // a frame's time can predate the input
});

test('the nib writes fastest first, as the quill moves', () => {
  assert.ok(written(STROKE_MS / 2) > 0.5);
  let before = 0;
  for (let age = 10; age <= STROKE_MS; age += 10) {
    assert.ok(written(age) > before);
    before = written(age);
  }
});

test('a new character is under the veil from its foot, on its own line', () => {
  const ltr = veilAt(false, 0);
  assert.ok(ltr.nearFoot < 200 && ltr.far > 240);
  assert.deepEqual([ltr.top, ltr.bottom], [112, 224]);
  // right to left the nib starts at the right end
  const rtl = veilAt(true, 0);
  assert.ok(rtl.nearFoot > 240 && rtl.nearTop >= rtl.nearFoot && rtl.far < 200);
});

test('the veil hides next to nothing of what is already written, on either side', () => {
  for (const age of [0, 30, 60, 89]) {
    for (const rtl of [false, true]) {
      const veil = veilAt(rtl, age);
      const xs = [veil.nearTop, veil.nearFoot, veil.far];
      assert.ok(Math.min(...xs) >= 200 - 0.1 * 80 - 1e-9, `left of the run at ${age} ms`);
      assert.ok(Math.max(...xs) <= 240 + 0.1 * 80 + 1e-9, `right of the run at ${age} ms`);
    }
  }
});

test('the veil draws back the way the text runs and keeps its far side', () => {
  const [early, late] = [veilAt(false, 20), veilAt(false, 60)];
  assert.equal(early.far, late.far);
  assert.ok(late.nearFoot > early.nearFoot && late.nearFoot < late.far);
  const [rtlEarly, rtlLate] = [veilAt(true, 20), veilAt(true, 60)];
  assert.equal(rtlEarly.far, rtlLate.far);
  assert.ok(rtlLate.nearTop < rtlEarly.nearTop && rtlLate.nearTop > rtlLate.far);
});

test('the edge of the veil leans right, as the hand does, whichever way the text runs', () => {
  for (const rtl of [false, true]) {
    const veil = veilAt(rtl, 30);
    assert.ok(veil.nearTop > veil.nearFoot);
  }
});

test('just before the stroke ends the veil is clear of the character', () => {
  const ltr = veilAt(false, STROKE_MS - 0.01);
  assert.ok(ltr.nearFoot > 240 && ltr.nearTop > 240);
  const rtl = veilAt(true, STROKE_MS - 0.01);
  assert.ok(rtl.nearTop < 200 && rtl.nearFoot < 200);
});

test('no veil is left when the stroke is over', () => {
  assert.equal(veilOver(run(false), STROKE_MS), null);
  assert.equal(veilOver(run(true), STROKE_MS + 1), null);
});

test('the clip is the whole field with the veil cut out of it', () => {
  const clip = veilClip({ top: 112, bottom: 224, nearTop: 222.5, nearFoot: 210.5, far: 248 });
  assert.equal(
    clip,
    'polygon(evenodd, -9999px -9999px, 9999px -9999px, 9999px 9999px, -9999px 9999px, -9999px -9999px, ' +
      '222.5px 112px, 248px 112px, 248px 224px, 210.5px 224px, 222.5px 112px)',
  );
});
