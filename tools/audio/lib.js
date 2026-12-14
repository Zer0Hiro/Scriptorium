// Signal helpers for the audio generator. Everything is mono Float64Array at SR unless it says stereo.
export const SR = 48000;
export const TAU = Math.PI * 2;

/** Seeded PRNG (mulberry32): the same seed renders the same file. */
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.bi = () => r() * 2 - 1;
  r.pick = (list) => list[Math.floor(r() * list.length)];
  return r;
}

export const buf = (seconds) => new Float64Array(Math.ceil(seconds * SR));
export const db = (d) => 10 ** (d / 20);
export const toDb = (x) => 20 * Math.log10(Math.max(x, 1e-12));
export const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const lerp = (a, b, t) => a + (b - a) * t;

/** Adds src into dst starting at `at` seconds. With wrap, what runs past the end comes back in at the start. */
export function add(dst, src, at = 0, gain = 1, wrap = false) {
  const start = Math.round(at * SR);
  const n = dst.length;
  for (let i = 0; i < src.length; i++) {
    let j = start + i;
    if (j >= n) { if (!wrap) break; j %= n; }
    if (j < 0) { if (!wrap) continue; j = ((j % n) + n) % n; }
    dst[j] += src[i] * gain;
  }
  return dst;
}

export function scale(x, g) { for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
export function peak(x) { let p = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; } return p; }

export function white(n, rand) { const x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = rand.bi(); return x; }

/** Pink noise, Paul Kellet's filter. */
export function pink(n, rand) {
  const x = new Float64Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rand.bi();
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return x;
}

/**
 * State-variable filter (trapezoidal, stable while swept). type: 'lp' | 'bp' | 'hp'.
 * fc is Hz, or a function of time in seconds. Returns a new array.
 */
export function svf(x, type, fc, q = 0.707) {
  const y = new Float64Array(x.length);
  const moving = typeof fc === 'function';
  let ic1 = 0, ic2 = 0, a1 = 0, a2 = 0, a3 = 0;
  const k = 1 / q;
  const set = (f) => {
    const g = Math.tan(Math.PI * clamp(f, 10, SR * 0.45) / SR);
    a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
  };
  if (!moving) set(fc);
  for (let i = 0; i < x.length; i++) {
    if (moving && (i & 15) === 0) set(fc(i / SR));
    const v3 = x[i] - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
    y[i] = type === 'lp' ? v2 : type === 'bp' ? v1 * k : x[i] - k * v1 - v2;
  }
  return y;
}

/** Multiplies x by env(t). */
export function shape(x, env) { for (let i = 0; i < x.length; i++) x[i] *= env(i / SR); return x; }

/** Attack then exponential decay; `tau` is the time to fall by 1/e. */
export const ad = (attack, tau) => (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));
/** Raised-cosine swell: 0 at 0, 1 at `top`, 0 at `end`. */
export const swell = (top, end) => (t) => (t <= 0 || t >= end ? 0
  : t < top ? 0.5 - 0.5 * Math.cos(Math.PI * t / top) : 0.5 + 0.5 * Math.cos(Math.PI * (t - top) / (end - top)));

/** Sum of damped sines: [freq, tau, amp]. What a struck solid sounds like. */
export function modal(seconds, modes, rand) {
  const y = buf(seconds);
  for (const [f, tau, amp] of modes) {
    const ph = rand ? rand() * TAU : 0;
    const w = TAU * f / SR;
    for (let i = 0; i < y.length; i++) y[i] += amp * Math.exp(-i / (tau * SR)) * Math.sin(w * i + ph);
  }
  // a struck thing starts from rest: 0.3 ms ramp hides the random start phases
  const ramp = Math.round(0.0003 * SR);
  for (let i = 0; i < ramp && i < y.length; i++) y[i] *= i / ramp;
  return y;
}

/**
 * A cloud of tiny filtered noise grains: paper, embers, a wick. `rate(t)` is grains per second,
 * each grain a decaying burst through a band-pass somewhere in fLo..fHi.
 */
export function grains(seconds, rand, { rate, fLo, fHi, durLo = 0.001, durHi = 0.006, q = 1.5, amp = () => 1 }) {
  const y = buf(seconds);
  let t = 0;
  for (;;) {
    const r = Math.max(rate(t), 1e-3);
    t += -Math.log(1 - rand()) / r;
    if (t >= seconds) break;
    if (rate(t) <= 1e-3) continue;
    const d = rand.range(durLo, durHi);
    const n = Math.ceil(d * 5 * SR);
    const g = white(n, rand);
    const a = amp(t) * (0.3 + 0.7 * rand() ** 2);
    for (let i = 0; i < n; i++) g[i] *= a * Math.exp(-i / (d * SR)) * Math.min(1, i / 6);
    const f = Math.exp(rand.range(Math.log(fLo), Math.log(fHi)));
    add(y, svf(g, 'bp', f, q), t);
  }
  return y;
}

/** Fades the first and last few milliseconds so no file starts or ends on a step. */
export function edges(x, fadeIn = 0.002, fadeOut = 0.012) {
  const a = Math.round(fadeIn * SR), b = Math.round(fadeOut * SR);
  for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a;
  for (let i = 0; i < b && i < x.length; i++) x[x.length - 1 - i] *= i / b;
  return x;
}

/** Cuts trailing sound quieter than -66 dB of the peak, keeping 20 ms after it. */
export function trimTail(x) {
  const floor = peak(x) * db(-66);
  let end = x.length - 1;
  while (end > 0 && Math.abs(x[end]) < floor) end--;
  return x.slice(0, Math.min(x.length, end + Math.round(0.02 * SR)));
}

/**
 * Freeverb (Jezar's public-domain design). Mono in, stereo wet out, same length as the input.
 * For a loop, feed it the loop twice and keep the second half: by then the tail of the end is under the start.
 */
export function reverb(x, { room = 0.7, damp = 0.4, predelay = 0.012, spread = 23 } = {}) {
  const k = SR / 44100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const alls = [556, 441, 341, 225];
  const fb = room * 0.28 + 0.7, d1 = damp * 0.4, d2 = 1 - d1;
  const pre = Math.round(predelay * SR);
  const side = (offset) => {
    const y = new Float64Array(x.length);
    for (const len of combs) {
      const line = new Float64Array(Math.round((len + offset) * k));
      let p = 0, store = 0;
      for (let i = 0; i < x.length; i++) {
        const out = line[p];
        store = out * d2 + store * d1;
        line[p] = (i >= pre ? x[i - pre] : 0) * 0.015 + store * fb;
        if (++p === line.length) p = 0;
        y[i] += out;
      }
    }
    for (const len of alls) {
      const line = new Float64Array(Math.round((len + offset) * k));
      let p = 0;
      for (let i = 0; i < x.length; i++) {
        const b = line[p];
        const out = b - y[i];
        line[p] = y[i] + b * 0.5;
        if (++p === line.length) p = 0;
        y[i] = out;
      }
    }
    return y;
  };
  return [side(0), side(spread)];
}

/** The dry sound plus a little of a small wooden room, mono. Gives the effects one shared space. */
export function inRoom(x, wet = 0.5, tail = 0.25, room = 0.3) {
  const padded = new Float64Array(x.length + Math.round(tail * SR));
  padded.set(x);
  const [l, r] = reverb(padded, { room, damp: 0.6, predelay: 0.004 });
  for (let i = 0; i < padded.length; i++) padded[i] += (l[i] + r[i]) * 0.5 * wet;
  return padded;
}

// ---- loudness (ITU-R BS.1770-4, K-weighting at 48 kHz) ----

function biquad(x, b0, b1, b2, a1, a2) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
const kWeight = (x) => biquad(
  biquad(x, 1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585),
  1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621);

/**
 * channels: one or two arrays. Returns integrated loudness (gated, LUFS), the loudest 400 ms
 * (momentary max, LUFS; the file is padded with silence so a short sound still fills one window),
 * and the sample peak in dBFS.
 */
export function loudness(channels) {
  const win = Math.round(0.4 * SR), hop = Math.round(0.1 * SR);
  const n = Math.max(channels[0].length, win);
  const sq = new Float64Array(n);
  let pk = 0;
  for (const ch of channels) {
    pk = Math.max(pk, peak(ch));
    const k = kWeight(ch);
    for (let i = 0; i < k.length; i++) sq[i] += k[i] * k[i];
  }
  const blocks = [];
  let sum = 0;
  for (let i = 0; i < win; i++) sum += sq[i];
  for (let s = 0; ; s += hop) {
    blocks.push(sum / win);
    if (s + hop + win > n) break;
    for (let i = 0; i < hop; i++) sum += sq[s + win + i] - sq[s + i];
  }
  const lufs = (ms) => -0.691 + 10 * Math.log10(Math.max(ms, 1e-12));
  const momentary = lufs(Math.max(...blocks));
  const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1);
  const abs = blocks.filter((b) => lufs(b) > -70);
  const rel = lufs(mean(abs)) - 10;
  const integrated = lufs(mean(abs.filter((b) => lufs(b) > rel)));
  return { integrated, momentary, peak: toDb(pk) };
}

/** 32-bit float WAV, interleaved. */
export function wav(channels) {
  const n = channels[0].length, c = channels.length;
  const out = Buffer.alloc(44 + n * c * 4);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * c * 4, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(3, 20); out.writeUInt16LE(c, 22);
  out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * c * 4, 28); out.writeUInt16LE(c * 4, 32); out.writeUInt16LE(32, 34);
  out.write('data', 36); out.writeUInt32LE(n * c * 4, 40);
  let o = 44;
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { out.writeFloatLE(channels[k][i], o); o += 4; }
  return out;
}
