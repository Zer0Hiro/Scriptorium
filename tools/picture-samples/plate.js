// The reference for how a picture in a letter is printed on the parchment: a "plate".
// A plate is ink on the page. Every pixel is the plate ink colour, and the picture is in the
// alpha channel: dark parts of the photograph are dense ink, light parts are bare parchment.
// The app's own version lives in src/ and must give the same numbers; nothing imports this file
// but the sample sheet beside it.

/** Named treatments for the sample sheet. `plate` is the one the app uses. */
export const TREATMENTS = {
  plate: { ink: [66, 38, 15], maxDensity: 0.86, gamma: 1.1, grain: 0.035, edge: 10, levels: true, halftone: 0, opaque: false },
  noGrain: { ink: [66, 38, 15], maxDensity: 0.86, gamma: 1.1, grain: 0, edge: 0, levels: true, halftone: 0, opaque: false },
  noLevels: { ink: [66, 38, 15], maxDensity: 0.86, gamma: 1.1, grain: 0.035, edge: 10, levels: false, halftone: 0, opaque: false },
  halftone: { ink: [66, 38, 15], maxDensity: 0.92, gamma: 1.1, grain: 0, edge: 10, levels: true, halftone: 7, opaque: false },
  duotone: { ink: [66, 38, 15], maxDensity: 1, gamma: 1, grain: 0, edge: 0, levels: false, halftone: 0, opaque: true },
};
/** The parchment colour an opaque duotone would need. Only the rejected `duotone` column uses it. */
const PAPER = [236, 217, 172];

/** A small seeded generator, so two runs print the same grain. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The darkest and lightest tones worth keeping: the 1st and 99th percentile of luma (0..255).
 * The stretch is limited so a picture that is meant to be dark stays dark, only readable:
 * black never moves up by more than 40 and white never comes down from below 150.
 */
export function levels(luma) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < luma.length; i++) hist[luma[i]]++;
  const at = (fraction) => {
    const want = luma.length * fraction;
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += hist[v];
      if (seen >= want) return v;
    }
    return 255;
  };
  const lo = Math.min(at(0.01), 40);
  const hi = Math.max(at(0.99), 150);
  return { lo, hi };
}

/**
 * Turns an RGBA picture, already scaled to the size it has on the page, into a plate.
 * Works in place on `data` (Uint8ClampedArray of width * height * 4) and returns it.
 */
export function printPlate(data, width, height, t = TREATMENTS.plate, seed = width * 31 + height) {
  const n = width * height;
  const luma = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    // a transparent pixel is bare paper: put it on white first
    const a = data[p + 3] / 255;
    const r = data[p] * a + 255 * (1 - a);
    const g = data[p + 1] * a + 255 * (1 - a);
    const b = data[p + 2] * a + 255 * (1 - a);
    luma[i] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  const { lo, hi } = t.levels ? levels(luma) : { lo: 0, hi: 255 };
  // one table from luma to ink density, 0 (bare parchment) to maxDensity
  const density = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const tone = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    density[v] = t.maxDensity * (1 - tone) ** t.gamma;
  }
  const random = mulberry32(seed);
  const [ir, ig, ib] = t.ink;
  for (let y = 0, i = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++, p += 4) {
      let d = density[luma[i]];
      if (t.halftone) {
        // a 45 degree dot screen: the dot grows with the density
        const s = t.halftone;
        const u = ((x + y) / Math.SQRT2 / s) % 1;
        const v = ((x - y) / Math.SQRT2 / s + 1000) % 1;
        const dist = Math.hypot(u - 0.5, v - 0.5) * 2; // 0 at the dot centre, 1.41 at the cell corner
        const radius = Math.sqrt(d / t.maxDensity) * 1.2;
        d = t.maxDensity * Math.min(1, Math.max(0, (radius - dist) * s * 0.5 + 0.5));
      }
      if (t.grain) d += (random() - 0.5) * 2 * t.grain * (0.4 + d); // more grain in the ink than on the paper
      if (t.edge) {
        // the plate does not end on a ruled line: the ink thins out over the last few pixels
        const border = Math.min(x, y, width - 1 - x, height - 1 - y);
        if (border < t.edge) d *= 0.35 + 0.65 * (border / t.edge) + (random() - 0.5) * 0.15;
      }
      d = Math.min(1, Math.max(0, d));
      if (t.opaque) {
        data[p] = PAPER[0] + (ir - PAPER[0]) * d;
        data[p + 1] = PAPER[1] + (ig - PAPER[1]) * d;
        data[p + 2] = PAPER[2] + (ib - PAPER[2]) * d;
        data[p + 3] = 255;
      } else {
        data[p] = ir;
        data[p + 1] = ig;
        data[p + 2] = ib;
        data[p + 3] = Math.round(d * 255);
      }
    }
  }
  return data;
}

/** The size a picture takes on the 1080 px page: email pixels are 1.8 page pixels, and it never outgrows the page. */
export function plateSize(naturalWidth, naturalHeight, maxWidth = 1060, maxHeight = 1300) {
  const k = Math.min(1.8, maxWidth / naturalWidth, maxHeight / naturalHeight);
  return { width: Math.max(1, Math.round(naturalWidth * k)), height: Math.max(1, Math.round(naturalHeight * k)) };
}
