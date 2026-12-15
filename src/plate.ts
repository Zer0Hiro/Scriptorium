// A picture printed on the parchment: a "plate". Every pixel is the plate ink and the picture is in
// the alpha channel, so dark parts are dense ink and light parts are bare parchment. Pure functions
// with no DOM: the plate worker imports them and nothing else. tools/picture-samples/plate.js is the
// reference; plate.test.ts holds the two to the same bytes.

import { luma } from './print.ts'; // .ts: node --test reads this file too

const INK = [66, 38, 15] as const; // #42260f, a little warmer than the writing ink
const MAX_DENSITY = 0.86;
const GAMMA = 1.1;
const GRAIN = 0.035;
const EDGE = 10;
const PAGE_WIDTH = 1060;
const PAGE_HEIGHT = 1300;
/** The page's 1080 px over a mail layout's usual 600 px. */
const MAIL_TO_PAGE = 1.8;

/** A small seeded generator, so two runs print the same grain. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 1st and 99th percentile of luma, limited so a dark picture stays dark, only readable. */
function levels(luma: Uint8Array): { lo: number; hi: number } {
  const hist = new Uint32Array(256);
  for (let i = 0; i < luma.length; i++) hist[luma[i]!]!++;
  const at = (fraction: number) => {
    const want = luma.length * fraction;
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += hist[v]!;
      if (seen >= want) return v;
    }
    return 255;
  };
  return { lo: Math.min(at(0.01), 40), hi: Math.max(at(0.99), 150) };
}

/**
 * Turns an RGBA picture, already scaled to its size on the page, into a plate, in place.
 * `data` is width * height * 4 bytes.
 */
export function printPlate(data: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const n = width * height;
  const luma = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    // a transparent pixel is bare paper: put it on white first
    const a = data[p + 3]! / 255;
    const r = data[p]! * a + 255 * (1 - a);
    const g = data[p + 1]! * a + 255 * (1 - a);
    const b = data[p + 2]! * a + 255 * (1 - a);
    luma[i] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  const { lo, hi } = levels(luma);
  const density = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const tone = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    density[v] = MAX_DENSITY * (1 - tone) ** GAMMA;
  }
  const random = mulberry32(width * 31 + height);
  for (let y = 0, i = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++, p += 4) {
      let d = density[luma[i]!]!;
      d += (random() - 0.5) * 2 * GRAIN * (0.4 + d); // more grain in the ink than on bare paper
      // no ruled edge: the ink thins out over the last few pixels
      const border = Math.min(x, y, width - 1 - x, height - 1 - y);
      if (border < EDGE) d *= 0.35 + 0.65 * (border / EDGE) + (random() - 0.5) * 0.15;
      d = Math.min(1, Math.max(0, d));
      data[p] = INK[0];
      data[p + 1] = INK[1];
      data[p + 2] = INK[2];
      data[p + 3] = Math.round(d * 255);
    }
  }
  return data;
}

/**
 * The size a picture has on the 1080 px page: never wider than the text column or taller than about a page.
 * In a printed letter, `declared` (the width the sender gave the img) stands in for the natural width, and
 * `room` (the inner width of the element it stands in) is the most it may take.
 */
export function plateSize(naturalWidth: number, naturalHeight: number, declared: number | null = null, room: number | null = null): { width: number; height: number } {
  const wide = Math.min(PAGE_WIDTH, room ?? PAGE_WIDTH, (declared ?? naturalWidth) * MAIL_TO_PAGE);
  const k = Math.min(wide / naturalWidth, PAGE_HEIGHT / naturalHeight);
  return { width: Math.max(1, Math.round(naturalWidth * k)), height: Math.max(1, Math.round(naturalHeight * k)) };
}

/** A cut-out picture: more than a twentieth of its pixels are mostly clear. A logo on nothing. */
export function cutOut(data: Uint8ClampedArray, width: number, height: number): boolean {
  let clear = 0;
  for (let i = 3; i < width * height * 4; i += 4) if (data[i]! < 128) clear++;
  return clear > (width * height) / 20;
}

/**
 * A plate for a cut-out picture the sender set on a dark ground, where printPlate (the picture laid on
 * white) would print a white logo as nothing. The picture is laid on black. `paper` true: the ground is
 * still dark here, so where the picture is light there is paper, which the multiply turns into bare
 * parchment. `paper` false: the letter is printed reversed and the ground is bare, so the light is ink.
 * No grain and no edge: a logo is line work.
 */
export function printCutOut(data: Uint8ClampedArray, width: number, height: number, paper: boolean): Uint8ClampedArray {
  for (let i = 0; i < width * height * 4; i += 4) {
    const a = data[i + 3]! / 255;
    const tone = luma([data[i]! * a, data[i + 1]! * a, data[i + 2]! * a]);
    const [r, g, b] = paper ? [255, 255, 255] : INK;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = Math.round(255 * (paper ? Math.min(1, tone * 1.05) : MAX_DENSITY * tone ** (1 / GAMMA) * a + 0));
  }
  return data;
}
