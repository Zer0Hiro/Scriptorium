import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as reference from '../../tools/html-samples/print.js';
import { density, fontPx, groundDensity, lengthPx, lineAlpha, luma, px, ramp, textDensity, PRINT, type Rgb } from '../print.ts';

const TONES = [0, 0.05, 0.2, 0.39, 0.4, 0.5, 0.73, 0.9, 1];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

describe('the print', () => {
  it('has the reference numbers', () => {
    for (const [k, v] of Object.entries(reference.PRINT)) assert.deepEqual((PRINT as Record<string, unknown>)[k], v, k);
  });

  it('reads luma and density as the reference does', () => {
    for (const c of [[0, 0, 0], [255, 255, 255], [250, 250, 250], [30, 60, 120], [200, 40, 30]] as Rgb[]) near(luma(c), reference.luma([...c]));
    for (const l of TONES) near(density(l), reference.density(l));
  });

  it('gives a ground its ink by what stands on it', () => {
    for (const l of TONES) for (const under of ['light', 'dark', 'nothing'] as const) near(groundDensity(l, under), reference.groundDensity(l, under));
    // the table's three rows: a tint under dark type, a dark ground under light type, a band with nothing
    assert.ok(groundDensity(0, 'dark') <= PRINT.tintMax);
    assert.ok(groundDensity(1, 'light') >= PRINT.darkMin);
    near(groundDensity(0.3, 'nothing'), density(0.3));
  });

  it('gives type its ink on both kinds of ground', () => {
    for (const l of TONES) for (const onDark of [false, true]) near(textDensity(l, onDark), reference.textDensity(l, onDark));
    near(textDensity(1, false), PRINT.textMin); // white on paper is still readable ink
    near(textDensity(0, false), 1);
    near(textDensity(1, true), 0);
  });

  it('gives rules and colours as the reference does', () => {
    for (const l of TONES) near(lineAlpha(l), reference.lineAlpha(l));
    for (const d of [0, 0.012, 0.34, 0.62, 1]) {
      assert.equal(ramp(PRINT.plateInk, d), reference.ramp(reference.PRINT.plateInk, d));
      assert.equal(ramp(PRINT.textInk, d), reference.ramp(reference.PRINT.textInk, d));
    }
    assert.equal(ramp(PRINT.textInk, 0), 'rgb(255, 255, 255)');
  });

  it('scales type and lengths', () => {
    assert.equal(fontPx(14), 34);
    assert.equal(fontPx(16), 38);
    assert.equal(fontPx(28), 67);
    assert.equal(fontPx(300), 110);
    for (const n of [0, 1, 9, 12.5, 14, 600]) assert.equal(fontPx(n), reference.fontPx(n));
    assert.equal(lengthPx(10), 18);
    assert.equal(lengthPx(100, PRINT.padMax), 72);
    assert.equal(lengthPx(-5), 0);
    for (const [n, max] of [[10, undefined], [100, 72], [-3, undefined], [33.3, 60]] as const) assert.equal(lengthPx(n, max), reference.lengthPx(n, max));
  });

  it('reads px and pt, and nothing relative', () => {
    assert.equal(px('12pt'), 16);
    assert.equal(px('2em'), null);
    assert.equal(px('14px'), 14);
    assert.equal(px('0'), 0);
    assert.equal(px('5'), null);
    assert.equal(px(''), null);
    assert.equal(px(null), null);
    for (const v of ['12pt', '2em', '14px', '0', '5', '', '-3px', '50%', 'auto']) assert.equal(px(v), reference.px(v), v);
  });
});
