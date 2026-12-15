import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as reference from '../../tools/picture-samples/plate.js';
import * as printReference from '../../tools/html-samples/print.js';
import { cutOut, plateSize, printCutOut, printPlate } from '../plate.ts';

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

  it('takes the declared width and the room in a printed letter', () => {
    assert.deepEqual(plateSize(1200, 800, 600, null), { width: 1060, height: 707 });
    assert.deepEqual(plateSize(1200, 800, 248, 500), { width: 446, height: 298 });
    assert.deepEqual(plateSize(1200, 800, 600, 400), { width: 400, height: 267 });
  });
});

describe('the cut-out plate', () => {
  /** A white mark on nothing: a ring of white pixels, clear outside it. */
  const mark = () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const r = Math.hypot(x - W / 2, y - H / 2);
        data.set(r > 10 && r < 18 ? [255, 255, 255, 255] : r < 20 ? [200, 200, 200, 120] : [0, 0, 0, 0], (y * W + x) * 4);
      }
    return data;
  };

  it('tells a picture one tenth clear from an opaque one', () => {
    const tenth = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let i = 0; i < (W * H) / 10; i++) tenth[i * 4 + 3] = 0;
    assert.equal(cutOut(tenth, W, H), true);
    assert.equal(cutOut(new Uint8ClampedArray(W * H * 4).fill(255), W, H), false);
    assert.equal(cutOut(tenth, W, H), printReference.cutOut(tenth, W, H));
  });

  for (const paper of [true, false]) {
    it(`gives the reference's bytes for a white mark, ${paper ? 'as paper' : 'in ink'}`, () => {
      const ours = printCutOut(mark(), W, H, paper);
      const theirs = mark();
      printReference.printCutOut(theirs, W, H, paper);
      assert.deepEqual(Buffer.from(ours), Buffer.from(theirs));
      assert.ok(ours.some((v, i) => i % 4 === 3 && v > 200), 'the mark shows');
    });
  }
});
