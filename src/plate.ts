// A picture printed on the parchment: a "plate". Every pixel is the plate ink and the picture is in
// the alpha channel, so dark parts are dense ink and light parts are bare parchment. Pure functions
// with no DOM: the plate worker imports them and nothing else. tools/picture-samples/plate.js is the
// reference; plate.test.ts holds the two to the same bytes.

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

/** The size a picture has on the 1080 px page: never wider than the text column or taller than about a page. */
export function plateSize(naturalWidth: number, naturalHeight: number): { width: number; height: number } {
  const k = Math.min(MAIL_TO_PAGE, PAGE_WIDTH / naturalWidth, PAGE_HEIGHT / naturalHeight);
  return { width: Math.max(1, Math.round(naturalWidth * k)), height: Math.max(1, Math.round(naturalHeight * k)) };
}
