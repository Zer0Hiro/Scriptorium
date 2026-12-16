// The sound effects, each built from noise and damped sines. No samples.
// Every entry: [name, loudest 400 ms in LUFS, seed, build(rand) -> mono samples].
// The level is the mix: the app plays every effect at the same gain. To rebalance, change the number and run `npm run audio`.
import { SR, TAU, ad, add, buf, grains, inRoom, modal, pink, reverb, scale, shape, svf, swell, white } from './lib.js';

/** A knuckle or a block on wood: a few low modes and a short dull click. */
function woodHit(rand, { f = 180, tau = 0.05, click = 0.4, bright = 1500 }) {
  const y = modal(tau * 8, [
    [f, tau, 1], [f * 1.58, tau * 0.8, 0.6], [f * 2.31, tau * 0.6, 0.4], [f * 3.4, tau * 0.4, 0.22], [f * 5.1, tau * 0.25, 0.1],
  ], rand);
  const c = shape(white(Math.round(0.012 * SR), rand), ad(0.0004, 0.002));
  return add(y, svf(c, 'lp', bright), 0, click);
}

/** Paper being handled: a hiss of sliding fibre under a cloud of crackles. `body` lowers it toward parchment. */
function rustle(rand, seconds, { density, body = 1, slide = 0.5 }) {
  const y = grains(seconds, rand, { rate: density, fLo: 1400 / body, fHi: 9000 / body, durLo: 0.0006, durHi: 0.004, q: 1.2 });
  const low = grains(seconds, rand, { rate: (t) => density(t) * 0.25, fLo: 350 / body, fHi: 1200 / body, durLo: 0.002, durHi: 0.008, q: 1 });
  add(y, low, 0, 0.7);
  const hiss = svf(svf(white(y.length, rand), 'bp', 3200 / body, 0.6), 'lp', 7000);
  const peakRate = Math.max(...Array.from({ length: 50 }, (_, i) => density(seconds * i / 50)));
  for (let i = 0; i < y.length; i++) y[i] += hiss[i] * slide * 0.05 * density(i / SR) / peakRate;
  return y;
}

/** A soft flat slap: a leaf of paper or a lid of air meeting a surface. */
function pat(rand, f = 900, tau = 0.012) {
  return svf(shape(white(Math.round(tau * 8 * SR), rand), ad(0.001, tau)), 'lp', f);
}

/** Dry hinge: stick-slip pulses through three wood resonances. f0..f1 is the pulse rate in Hz. */
function creak(rand, seconds, f0, f1) {
  const x = buf(seconds);
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / x.length;
    phase += (f0 + (f1 - f0) * t) * (1 + 0.25 * rand.bi()) / SR;
    if (phase >= 1) { phase -= 1; x[i] = 0.5 + 0.5 * rand(); }
  }
  const y = svf(x, 'bp', 640, 9);
  add(y, svf(x, 'bp', 1320, 12), 0, 0.7);
  add(y, svf(x, 'bp', 2350, 10), 0, 0.35);
  return scale(shape(svf(y, 'lp', 3800), swell(seconds * 0.45, seconds)), 8);
}

/** Fire taking a breath: filtered noise that opens and closes. */
function whoosh(rand, seconds, { top, f0, f1, f2, q = 0.8 }) {
  const fc = (t) => (t < top ? f0 * (f1 / f0) ** (t / top) : f1 * (f2 / f1) ** ((t - top) / (seconds - top)));
  return shape(svf(svf(white(Math.ceil(seconds * SR), rand), 'lp', fc, q), 'hp', (t) => fc(t) * 0.12), swell(top, seconds));
}

const embers = (rand, seconds, rate, amp = () => 1) =>
  grains(seconds, rand, { rate, fLo: 900, fHi: 6500, durLo: 0.0004, durHi: 0.003, q: 2.5, amp });

function sealStamp(rand) {
  const y = buf(0.5);
  // the matrix lands: the desk answers low, the wax gives under it
  const thump = buf(0.3);
  let ph = 0;
  for (let i = 0; i < thump.length; i++) {
    const t = i / SR;
    ph += TAU * (74 + 80 * Math.exp(-t / 0.018)) / SR;
    thump[i] = Math.sin(ph) * ad(0.002, 0.05)(t);
  }
  add(y, thump, 0, 1);
  add(y, woodHit(rand, { f: 172, tau: 0.045, click: 0.5, bright: 1800 }), 0, 0.55);
  add(y, svf(shape(pink(Math.round(0.25 * SR), rand), ad(0.012, 0.045)), 'lp', 850), 0.004, 1.6);
  return inRoom(y, 0.35);
}

function sealRock(rand) {
  const y = buf(0.5);
  [0, 0.085, 0.165, 0.24].forEach((t, i) => add(y, woodHit(rand, { f: 410 + 60 * (i % 2), tau: 0.014, click: 0.25, bright: 2600 }), t, 1 - i * 0.2));
  return inRoom(y, 0.25);
}

function letterPick(rand) {
  const y = rustle(rand, 0.34, { density: (t) => 900 * swell(0.09, 0.34)(t), slide: 1 });
  add(y, svf(shape(white(Math.round(0.16 * SR), rand), swell(0.05, 0.16)), 'bp', 2400, 0.9), 0.01, 0.06);
  return inRoom(y, 0.2);
}

function letterLay(rand) {
  const y = buf(0.4);
  add(y, pat(rand, 1100, 0.011), 0, 0.9);
  add(y, modal(0.12, [[140, 0.022, 0.5], [236, 0.016, 0.3]], rand), 0.001, 0.5);
  add(y, rustle(rand, 0.22, { density: (t) => 700 * Math.exp(-t / 0.05), slide: 0.6 }), 0.004, 0.8);
  return inRoom(y, 0.25);
}

function letterOpen(rand) {
  const y = buf(0.85);
  // the wax seal cracks, then two folds open
  add(y, modal(0.05, [[2300, 0.004, 1], [3900, 0.003, 0.7], [1250, 0.006, 0.6]], rand), 0, 0.05);
  add(y, pat(rand, 3000, 0.003), 0, 0.06);
  const folds = (t) => 1100 * (swell(0.1, 0.3)(t - 0.05) + 0.9 * swell(0.12, 0.36)(t - 0.36)) + 120 * swell(0.3, 0.8)(t);
  add(y, rustle(rand, 0.8, { density: folds, body: 1.25, slide: 0.9 }), 0.02, 1);
  return inRoom(y, 0.2);
}

function letterClose(rand) {
  const y = buf(0.6);
  add(y, rustle(rand, 0.42, { density: (t) => 1000 * swell(0.14, 0.4)(t), body: 1.25, slide: 0.9 }), 0, 1);
  add(y, pat(rand, 1400, 0.009), 0.36, 0.35);
  return inRoom(y, 0.2);
}

function candleLight(rand) {
  const y = buf(0.75);
  add(y, whoosh(rand, 0.55, { top: 0.07, f0: 350, f1: 1900, f2: 420 }), 0, 1);
  add(y, svf(shape(white(Math.round(0.1 * SR), rand), ad(0.004, 0.022)), 'hp', 3500), 0, 0.08);
  add(y, embers(rand, 0.5, (t) => 70 * Math.exp(-t / 0.15)), 0.03, 0.35);
  return inRoom(svf(y, 'hp', 180), 0.2);
}

function candleOut(rand) {
  const y = buf(0.7);
  // a puff of breath, then the wick hisses
  const puff = svf(pink(Math.round(0.3 * SR), rand), 'bp', (t) => 900 * Math.exp(-t / 0.15) + 260, 0.9);
  add(y, shape(puff, ad(0.02, 0.07)), 0, 1);
  const hiss = svf(white(Math.round(0.45 * SR), rand), 'hp', 4800);
  add(y, shape(hiss, (t) => ad(0.01, 0.11)(t) * (0.6 + 0.4 * Math.sin(t * 190))), 0.07, 0.045);
  add(y, embers(rand, 0.3, (t) => 45 * Math.exp(-t / 0.09)), 0.08, 0.12);
  return inRoom(svf(y, 'hp', 200), 0.2);
}

function cofferOpen(rand) {
  const y = buf(0.6);
  add(y, modal(0.06, [[1900, 0.006, 1], [3150, 0.004, 0.6], [5200, 0.003, 0.3]], rand), 0, 0.2); // the hasp
  add(y, creak(rand, 0.3, 48, 120), 0.02, 1);
  return inRoom(y, 0.3);
}

function cofferClose(rand) {
  const y = buf(0.8);
  // the lid meets the box 0.27 s in, where the 300 ms swing ends
  add(y, creak(rand, 0.24, 110, 55), 0, 0.55);
  add(y, woodHit(rand, { f: 138, tau: 0.06, click: 0.6, bright: 2200 }), 0.27, 1.5);
  add(y, modal(0.1, [[2140, 0.012, 1], [3420, 0.009, 0.7], [5230, 0.006, 0.4], [7100, 0.004, 0.2]], rand), 0.272, 0.1); // iron straps
  return inRoom(y, 0.35);
}

function brazierFlare(rand) {
  const y = buf(1.5);
  // follows the coals: up in 120 ms, down over 800 ms
  add(y, whoosh(rand, 1.05, { top: 0.13, f0: 220, f1: 2300, f2: 300 }), 0, 1);
  add(y, svf(shape(pink(Math.round(0.9 * SR), rand), swell(0.15, 0.9)), 'lp', 140), 0, 0.7);
  add(y, embers(rand, 1.3, (t) => 12 + 110 * Math.exp(-t / 0.3), (t) => Math.exp(-t / 0.8)), 0.02, 1.1);
  return inRoom(svf(y, 'hp', 70), 0.25);
}

function brazierBurn(rand) {
  const y = buf(2.9);
  // a letter on the coals: it catches, flares, curls and is gone
  add(y, whoosh(rand, 2.2, { top: 0.5, f0: 250, f1: 1800, f2: 320 }), 0.1, 0.8);
  add(y, svf(shape(pink(Math.round(2.2 * SR), rand), swell(0.6, 2.2)), 'lp', 150), 0.1, 0.6);
  add(y, embers(rand, 2.7, (t) => 25 + 200 * swell(0.7, 2.6)(t), (t) => 0.5 + 0.5 * swell(0.6, 2.6)(t)), 0, 1.1);
  add(y, rustle(rand, 1.2, { density: (t) => 350 * swell(0.4, 1.2)(t), slide: 0.2 }), 0.15, 0.4);
  return inRoom(svf(y, 'hp', 70), 0.25);
}

function quillDip(rand) {
  const y = buf(0.5);
  const tink = (amp) => scale(modal(0.2, [[2640, 0.03, 1], [4180, 0.02, 0.5], [6350, 0.012, 0.25], [1480, 0.012, 0.3]], rand), amp);
  const plip = buf(0.09);
  let ph = 0;
  for (let i = 0; i < plip.length; i++) {
    const t = i / SR;
    ph += TAU * (480 * (1150 / 480) ** Math.min(1, t / 0.045)) / SR;
    plip[i] = Math.sin(ph) * ad(0.003, 0.016)(t);
  }
  add(y, plip, 0, 0.7);
  add(y, tink(0.35), 0.11);
  add(y, tink(0.2), 0.2);
  return inRoom(y, 0.2);
}

/** One stroke of the nib: a narrow hiss, roughened the way a nib catches on fibre. */
function stroke(rand, seconds, pitch) {
  const n = white(Math.round(seconds * SR), rand);
  const rough = svf(white(n.length, rand), 'lp', 140);
  for (let i = 0; i < n.length; i++) n[i] *= 0.55 + 6 * Math.abs(rough[i]);
  const y = svf(svf(n, 'bp', (t) => pitch * (1 + 0.25 * t / seconds), 1.4), 'lp', 6500);
  return shape(y, swell(seconds * 0.35, seconds));
}
const quillScratch = (strokes) => (rand) => {
  const y = buf(0.3);
  let t = 0;
  for (const [len, pitch, amp] of strokes) { add(y, stroke(rand, len, pitch), t, amp); t += len * 0.8; }
  return y;
};

function sheet(rand) {
  const y = buf(0.9);
  // a full sheet of parchment slid onto the desk, then it settles
  const slide = svf(white(Math.round(0.5 * SR), rand), 'bp', (t) => 1500 + 900 * t, 0.7);
  add(y, shape(slide, swell(0.22, 0.5)), 0, 0.07);
  add(y, rustle(rand, 0.6, { density: (t) => 500 * swell(0.2, 0.6)(t), body: 1.7, slide: 0.5 }), 0, 0.8);
  add(y, pat(rand, 800, 0.014), 0.5, 0.7);
  add(y, modal(0.12, [[120, 0.025, 0.5], [205, 0.018, 0.3]], rand), 0.5, 0.4);
  return inRoom(y, 0.25);
}

function bell(rand) {
  // a small hand bell on D: hum, prime, tierce, quint, nominal and up
  const f = 1174.66;
  const y = modal(2.2, [
    [f * 0.5, 0.9, 0.35], [f, 0.7, 1], [f * 1.2, 0.5, 0.35], [f * 1.5, 0.4, 0.3], [f * 2.0, 0.3, 0.5],
    [f * 2.52, 0.18, 0.22], [f * 3.01, 0.12, 0.15], [f * 4.07, 0.07, 0.1],
  ], rand);
  add(y, pat(rand, 5000, 0.002), 0, 0.3);
  return inRoom(svf(y, 'lp', 7000), 0.4, 0.5, 0.5);
}

function thud(rand) {
  const y = buf(0.5);
  add(y, woodHit(rand, { f: 128, tau: 0.05, click: 0.3, bright: 900 }), 0, 1);
  add(y, woodHit(rand, { f: 118, tau: 0.05, click: 0.25, bright: 800 }), 0.15, 0.7);
  return inRoom(y, 0.3);
}

function knock(rand) {
  // three raps on a heavy door at the far end of the room
  const y = buf(1.2);
  [[0, 1], [0.23, 0.8], [0.47, 0.92]].forEach(([t, a]) =>
    add(y, woodHit(rand, { f: 104 + 8 * rand.bi(), tau: 0.075, click: 0.9, bright: 1400 }), t + 0.01 * rand(), a));
  return inRoom(svf(y, 'lp', 1700), 1.6, 0.9, 0.72);
}

function door(rand) {
  // the same far door opens a hand's width: the latch lifts, then the hinge gives a slow, low creak
  const y = buf(1.0);
  add(y, modal(0.08, [[820, 0.012, 1], [1340, 0.009, 0.6], [2100, 0.006, 0.3]], rand), 0, 0.3);
  add(y, woodHit(rand, { f: 96, tau: 0.05, click: 0.3, bright: 900 }), 0.03, 0.12);
  add(y, creak(rand, 0.6, 20, 44), 0.14, 2.4);
  return inRoom(svf(y, 'lp', 1700), 1.6, 0.9, 0.72); // the knock's room and distance
}

function knockRing(rand) {
  // the messenger: two strokes of the iron ring on the same door. The wood answers under each, the ring sings over it
  const y = buf(1.2);
  [[0, 1], [0.36, 0.9]].forEach(([t, a]) => {
    const at = t + 0.01 * rand();
    add(y, woodHit(rand, { f: 98 + 6 * rand.bi(), tau: 0.085, click: 1, bright: 1800 }), at, a);
    add(y, modal(0.5, [[612, 0.11, 1], [1466, 0.08, 0.7], [2381, 0.05, 0.45], [3090, 0.03, 0.25]], rand), at, 0.16 * a);
    add(y, modal(0.2, [[1466, 0.03, 1], [2381, 0.02, 0.6]], rand), at + 0.055, 0.05 * a); // the ring falls back on its plate
  });
  return inRoom(svf(y, 'lp', 3400), 1.6, 0.9, 0.72); // the knock's room, a brighter door
}

function leaflet(rand) {
  // a printed leaf pushed under the door: it scrapes the sill, slides free and stops
  const y = buf(1.1);
  const scrape = svf(white(Math.round(0.8 * SR), rand), 'bp', (t) => 2100 - 700 * t, 0.8);
  add(y, shape(scrape, swell(0.3, 0.8)), 0, 0.09);
  add(y, rustle(rand, 0.8, { density: (t) => 420 * swell(0.3, 0.8)(t), body: 1.3, slide: 0.9 }), 0, 0.7);
  add(y, pat(rand, 1100, 0.01), 0.8, 0.35);
  return inRoom(svf(y, 'lp', 5200), 0.9, 0.7, 0.6);
}

function candleEnd(rand) {
  // the hour is over: two strokes of a small bell, A then the home note D a fifth below
  const stroke = (f, seconds) => {
    const b = modal(seconds, [
      [f * 0.5, 0.75, 0.3], [f, 0.6, 1], [f * 1.2, 0.5, 0.3], [f * 1.5, 0.45, 0.28], [f * 2.0, 0.32, 0.4],
      [f * 2.52, 0.2, 0.18], [f * 3.01, 0.12, 0.1],
    ], rand);
    return add(b, pat(rand, 4000, 0.002), 0, 0.22);
  };
  const y = buf(4.4);
  add(y, stroke(880, 3.6), 0, 0.85);
  add(y, stroke(587.33, 3.7), 0.62, 1);
  return inRoom(svf(y, 'lp', 6000), 0.45, 0.6, 0.55);
}

function pigeon(rand) {
  // a carrier pigeon leaves by the window with the letter: a soft coo, wings clapped together on the first
  // strokes, then wingbeats that slow, thin out and go into the distance
  const seconds = 2.7, start = 0.5;
  const near = buf(seconds), far = buf(seconds + 0.6);

  // the coo: a low hooting note that rises and rolls, "coo-rrooo"
  const coo = buf(0.44);
  let ph = 0;
  for (let i = 0; i < coo.length; i++) {
    const t = i / SR;
    const second = t >= 0.15;
    const u = second ? (t - 0.15) / 0.29 : t / 0.13;
    const f = second ? 372 + 46 * Math.sin(Math.PI * Math.min(1, u)) - 40 * u : 338 + 30 * u;
    ph += TAU * f / SR;
    const env = second ? swell(0.07, 0.29)(t - 0.15) : 0.7 * swell(0.05, 0.13)(t);
    const roll = second ? 1 - 0.45 * (0.5 + 0.5 * Math.sin(TAU * 18 * t)) : 1;
    coo[i] = (Math.sin(ph) + 0.22 * Math.sin(2 * ph) + 0.06 * Math.sin(3 * ph)) * env * roll;
  }
  const breath = shape(svf(pink(coo.length, rand), 'bp', 700, 1.2), swell(0.2, 0.44));
  add(near, svf(add(coo, breath, 0, 0.5), 'lp', 1400), 0, 0.11);

  // one stroke of the wings: air pushed down, low and short, with the feathers' hiss over it
  const beat = (down, bright) => {
    const n = Math.round(0.085 * SR);
    const push = svf(white(n, rand), 'bp', (t) => (down ? 520 : 760) * Math.exp(-t / 0.06), 0.9);
    const hiss = svf(white(n, rand), 'bp', down ? 2300 : 3100, 0.8);
    const y = shape(push, swell(down ? 0.018 : 0.012, down ? 0.08 : 0.05));
    add(y, shape(hiss, swell(0.012, 0.05)), 0, 0.22 * bright);
    return svf(y, 'lp', 1500 + 5500 * bright);
  };
  // the wingtips meet over the bird's back: a dry slap
  const clap = () => {
    const y = svf(shape(white(Math.round(0.05 * SR), rand), ad(0.0005, 0.006)), 'bp', rand.range(1500, 2100), 0.7);
    return add(y, pat(rand, 500, 0.008), 0, 0.5);
  };
  // the whistle pigeons' wings make on the downstroke
  const whistle = () => shape(svf(white(Math.round(0.06 * SR), rand), 'bp', rand.range(2700, 3100), 14), swell(0.02, 0.06));

  let t = start;
  for (let k = 0; t < seconds - 0.12; k++) {
    const d = (t - start) / (seconds - start); // 0 on the sill, 1 out of hearing
    const at = t + 0.006 * rand.bi();
    const a = (0.75 + 0.25 * rand()) * (k === 0 ? 0.7 : 1);
    const close = Math.exp(-3.4 * d), away = Math.sin(Math.PI * Math.min(1, d * 1.15)) ** 0.7 * (1 - 0.55 * d);
    const stroke = add(beat(true, 1 - 0.8 * d), beat(false, 1 - 0.8 * d), 0.052 + 0.02 * d, 0.5);
    if (k < 5) add(stroke, clap(), 0.004, [1.5, 1.7, 1.3, 0.8, 0.4][k]);
    add(stroke, whistle(), 0.01, 0.1);
    add(near, stroke, at, a * close);
    add(far, stroke, at, a * away);
    t += 0.098 + 0.045 * d + 0.006 * rand.bi(); // 10 strokes a second off the sill, 7 in level flight
  }
  // the room answers what is still inside it, and only the open air answers the rest
  const y = inRoom(near, 0.3, 0.6);
  const dull = svf(far, 'lp', (s) => 3600 * Math.exp(-Math.max(0, s - start) / 1.1) + 500, 0.7);
  const [l, r] = reverb(dull, { room: 0.62, damp: 0.7, predelay: 0.02 });
  for (let i = 0; i < y.length && i < dull.length; i++) y[i] += dull[i] * 0.35 + (l[i] + r[i]) * 0.7;
  return svf(y, 'hp', 150);
}

/** Water moving: a cloud of bubbles, each a short sine that rises in pitch as it closes. `rate(t)` is bubbles per second. */
function bubbles(rand, seconds, { rate, fLo, fHi, amp = () => 1 }) {
  const y = buf(seconds);
  let t = 0;
  for (;;) {
    t += -Math.log(1 - rand()) / Math.max(rate(t), 1e-3);
    if (t >= seconds) break;
    const f0 = Math.exp(rand.range(Math.log(fLo(t)), Math.log(fHi(t))));
    const tau = rand.range(0.006, 0.022) * (900 / f0) ** 0.5; // a large bubble rings longer
    const rise = rand.range(1.15, 1.7);
    const b = buf(tau * 6);
    const a = amp(t) * (0.25 + 0.75 * rand() ** 2);
    let ph = 0;
    for (let i = 0; i < b.length; i++) {
      const u = i / SR;
      ph += TAU * f0 * rise ** Math.min(1, u / (tau * 3)) / SR;
      b[i] = a * Math.sin(ph) * ad(0.0015, tau)(u);
    }
    add(y, b, t);
  }
  return y;
}

/** Glazed stoneware meeting wood: the desk's low answer under a short clay ring. `ring` is longer for an empty cup. */
function cupHit(rand, { f = 200, ring = 0.018, bright = 1 }) {
  const y = woodHit(rand, { f, tau: 0.035, click: 0.5, bright: 2400 });
  return add(y, modal(ring * 8, [[1840, ring, 1], [3130, ring * 0.7, 0.6], [4780, ring * 0.45, 0.3], [6900, ring * 0.3, 0.12]], rand), 0, 0.16 * bright);
}

function cupSpill(rand) {
  // the cup goes over: the tea leaves it in one slosh, the cup lands on its side and rocks once, and the tea
  // runs out over the page in a thinning trickle
  const y = buf(2.1);
  const slosh = svf(pink(Math.round(0.7 * SR), rand), 'bp', (t) => 280 + 620 * Math.exp(-t / 0.16), 1.1);
  add(y, shape(slosh, swell(0.1, 0.7)), 0.16, 2.2);
  add(y, bubbles(rand, 1.7, { rate: (t) => 8 + 110 * Math.exp(-t / 0.3), fLo: () => 380, fHi: (t) => 1500 + 1400 * Math.min(1, t), amp: (t) => 0.35 + 0.65 * Math.exp(-t / 0.5) }), 0.2, 0.34);
  const run = svf(white(Math.round(1.5 * SR), rand), 'bp', (t) => 2600 + 1500 * t, 0.7);
  add(y, shape(run, swell(0.3, 1.5)), 0.28, 0.03);
  add(y, cupHit(rand, { f: 215, ring: 0.03 }), 0.37, 0.85); // it lands 380 ms in, as the cup does on the desk
  add(y, cupHit(rand, { f: 240, ring: 0.024 }), 0.54, 0.3);
  return inRoom(svf(svf(y, 'lp', 7500), 'hp', 110), 0.25);
}

function cupSet(rand) {
  // the cup is stood up again, empty, and filled: the pitch of the pour climbs as the cup fills
  const y = buf(1.6);
  add(y, cupHit(rand, { f: 190, ring: 0.045 }), 0.3, 0.9);
  const fill = (t) => Math.min(1, Math.max(0, t / 0.7));
  const pour = svf(pink(Math.round(0.8 * SR), rand), 'bp', (t) => 500 + 900 * fill(t), 1.4);
  add(y, shape(pour, swell(0.12, 0.8)), 0.52, 1.1);
  add(y, bubbles(rand, 0.8, { rate: (t) => 90 * swell(0.15, 0.8)(t) + 4, fLo: (t) => 420 + 500 * fill(t), fHi: (t) => 900 + 1500 * fill(t), amp: (t) => swell(0.12, 0.8)(t) }), 0.52, 0.3);
  add(y, bubbles(rand, 0.25, { rate: () => 9, fLo: () => 1300, fHi: () => 2100 }), 1.3, 0.12); // the last drops
  return inRoom(svf(y, 'lp', 7000), 0.25);
}

function cupRock(rand) {
  // refused: the cup rocks on its foot and comes down twice, and the tea in it laps once
  const y = buf(0.6);
  add(y, cupHit(rand, { f: 300, ring: 0.012, bright: 0.7 }), 0.22, 1);
  add(y, cupHit(rand, { f: 320, ring: 0.01, bright: 0.6 }), 0.44, 0.5);
  add(y, bubbles(rand, 0.3, { rate: () => 14, fLo: () => 500, fHi: () => 1100 }), 0.08, 0.1);
  return inRoom(y, 0.25);
}

export const effects = [
  ['seal-stamp', -21, 11, sealStamp],
  ['seal-rock', -30, 12, sealRock],
  ['letter-pick', -27, 21, letterPick],
  ['letter-lay', -27, 22, letterLay],
  ['letter-open', -25, 23, letterOpen],
  ['letter-close', -26, 24, letterClose],
  ['candle-light', -25, 31, candleLight],
  ['candle-out', -27, 32, candleOut],
  ['coffer-open', -26, 41, cofferOpen],
  ['coffer-close', -23, 42, cofferClose],
  ['brazier-flare', -23, 51, brazierFlare],
  ['brazier-burn', -23, 52, brazierBurn],
  ['quill-dip', -31, 61, quillDip],
  ['quill-scratch-1', -38, 71, quillScratch([[0.09, 3600, 1]])],
  ['quill-scratch-2', -38, 72, quillScratch([[0.12, 3100, 1]])],
  ['quill-scratch-3', -38, 73, quillScratch([[0.06, 4000, 0.9], [0.07, 3300, 1]])],
  ['quill-scratch-4', -38, 74, quillScratch([[0.14, 2800, 1]])],
  ['sheet', -26, 81, sheet],
  ['bell', -27, 82, bell],
  ['thud', -26, 83, thud],
  ['knock', -22, 84, knock],
  ['door', -29, 85, door],
  ['knock-ring', -22, 86, knockRing],
  ['leaflet', -30, 87, leaflet],
  ['candle-end', -27, 88, candleEnd],
  ['pigeon', -26, 89, pigeon],
  ['cup-spill', -24, 91, cupSpill],
  ['cup-set', -27, 92, cupSet],
  ['cup-rock', -31, 93, cupRock],
];
