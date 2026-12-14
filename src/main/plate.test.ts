import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as reference from '../../tools/picture-samples/plate.js';
import { plateSize, printPlate } from '../plate.ts';

const W = 64;
const H = 48;

/** Three made-up pictures: a gradient, a mostly black one, and one with transparent pixels. */
function pictures(): Record<string, Uint8ClampedArray> {
  const make = (pixel: (x: number, y: number) => [number, number, number, number]) => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(pixel(x, y), (y * W + x) * 4);
    return data;
  };
  return {
    gradient: make((x, y) => [x * 4, y * 5, (x + y) * 2, 255]),
    dark: make((x, y) => (x > 50 && y > 40 ? [240, 230, 200, 255] : [8, 6, 4, 255])),
    transparent: make((x, y) => [200, 40, 30, (x * y) % 3 === 0 ? 0 : 180]),
  };
}

describe('the plate', () => {
  for (const [name, picture] of Object.entries(pictures())) {
    it(`gives the reference's bytes for a ${name} picture`, () => {
      const ours = printPlate(new Uint8ClampedArray(picture), W, H);
      const theirs = reference.printPlate(new Uint8ClampedArray(picture), W, H);
      assert.deepEqual(Buffer.from(ours), Buffer.from(theirs));
      assert.ok(ours.some((v, i) => i % 4 === 3 && v > 0), 'some ink');
    });
  }

  it('is sized for the page', () => {
    assert.deepEqual(plateSize(1600, 1067), { width: 1060, height: 707 });
    assert.deepEqual(plateSize(900, 1200), { width: 975, height: 1300 });
    assert.deepEqual(plateSize(32, 32), { width: 58, height: 58 });
  });
});
