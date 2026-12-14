// "The Copyist's Evening": the background music. An original piece in D Dorian, 6/8, for lute, harp,
// recorder, frame drum and a drone, all synthesised here. No samples, no borrowed tune.
// Twelve sections of eight bars. Everything that rings past the last bar is folded back onto the first,
// and the drone and its slow swells complete whole cycles in the loop, so the file loops with no seam.
import { SR, TAU, ad, add, buf, db, loudness, midiHz, reverb, rng, scale, shape, svf, white } from './lib.js';

const EIGHTH = 0.37; // seconds: a dotted quarter is 54 to the minute
const BAR = 6;
const SECTION = 8 * BAR;
const SECTIONS = 12;
export const LOOP_SECONDS = SECTIONS * SECTION * EIGHTH; // 213.12
const LOOP = Math.round(LOOP_SECONDS * SR);

// ---- the score ----

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "A4:2 D5 -:1 | ..." -> [{ at, len, midi }] in eighths. A bare name lasts one eighth; "-" rests; "|" is for the eye. */
function tune(text, transpose = 0) {
  const notes = [];
  let at = 0;
  for (const word of text.split(/\s+/)) {
    if (!word || word === '|') continue;
    const [name, len = '1'] = word.split(':');
    if (name !== '-') notes.push({ at, len: +len, midi: 12 * (+name[1] + 1) + NOTE[name[0]] + transpose });
    at += +len;
  }
  if (at !== SECTION) throw new Error(`a tune must fill ${SECTION} eighths, this one fills ${at}: ${text}`);
  return notes;
}

const TUNES = {
  a: 'A4:2 D5 E5:2 F5 | E5:2 D5 D5:3 | C5:2 D5 E5:2 C5 | D5:3 A4:3 | A4:2 D5 E5:2 F5 | G5:2 F5 E5:2 D5 | E5:2 D5 C5:3 | D5:5 -:1',
  a2: 'A4:2 D5 E5:2 F5 | E5 F5 E5 D5:3 | C5:2 D5 E5 D5 C5 | D5:3 A4:2 C5 | D5:2 E5 F5:2 G5 | G5:2 A5 G5 E5 D5 | E5:2 D5 C5:2 E5 | D5:5 -:1',
  b: 'F5:2 G5 A5:3 | G5:2 E5 G5:3 | F5:2 E5 D5:2 F5 | E5:3 A4:3 | F5:2 G5 A5:2 C6 | B5:2 A5 G5:3 | A5:2 G5 E5:2 C5 | D5:5 -:1',
  c: 'E5 A4 C5 E5:2 D5 | D5 G4 B4 D5:3 | C5:2 B4 A4:2 C5 | D5:3 F5:3 | G5 D5 B4 G4:2 B4 | C5:2 E5 G5:3 | E5:2 D5 C5:2 B4 | A4:2 C5 D5:3',
  over: 'E5:5 -:1 | D5:5 -:1 | C5:3 E5:3 | D5:3 A4:2 -:1 | B4:5 -:1 | C5:3 E5:3 | E5:3 C5:3 | D5:5 -:1',
};

// bass, then the three tones the arpeggio climbs through
const CHORD = { Dm: [50, 57, 62, 65], C: [48, 55, 60, 64], G: [43, 50, 55, 59], Am: [45, 52, 57, 60], F: [41, 48, 53, 57] };
// one chord per half bar
const HARMONY = {
  a: 'Dm Dm Dm Dm C C Dm Dm Dm Dm G G C C Dm Dm',
  b: 'F F C C Dm Dm Am Am F F G G Am C Dm Dm',
  c: 'Am Am G G Am Am Dm Dm G G C C Am Am Dm Dm',
};
// which chord tone the lute plays on each eighth of a bar: 0 is the bass, null is a rest
const ARP = { full: [0, 1, 2, 3, 2, 1], thin: [0, null, 1, 2, null, 1], lilt: [0, 2, 1, 3, 1, 2], bass: [0, null, null, 1, null, null] };
const HARP_ARP = [null, 2, 3, null, 3, 2];
// frame drum: D is the low centre stroke, t the edge
const DRUM = ['D', null, 't', 'D', null, 't'];
const DRUM_TURN = ['D', null, 't', 'D', 't', 't'];

const PLAN = [
  { harmony: 'a', lute: 'thin' },
  { harmony: 'a', lute: 'bass', luteTune: 'a' },
  { harmony: 'a', lute: 'full', recorder: 'a' },
  { harmony: 'b', lute: 'full', recorder: 'b', harp: 'arp' },
  { harmony: 'c', lute: 'bass', harp: 'c' },
  { harmony: 'a', lute: 'lilt', recorder: 'a2', drum: 1 },
  { harmony: 'b', lute: 'full', recorder: 'b', harp: 'arp', drum: 1 },
  { harmony: 'b', lute: 'bass', luteTune: 'b', harp: 'arp', drum: 0.9 },
  { harmony: 'c', lute: 'bass', harp: 'c', recorder: 'over' },
  { harmony: 'a', lute: 'full', recorder: 'a2', harp: 'arp', drum: 1 },
  { harmony: 'a', lute: 'bass', luteTune: 'a', drum: 0.7, drumBars: 4 },
  { harmony: 'a', lute: 'thin', fade: true },
];

// ---- the instruments ----

/** A plucked string (Karplus-Strong, with an all-pass in the loop so high notes stay in tune). */
export function pluck(rand, hz, { seconds, t60, bright, pos, vel }) {
  const period = SR / hz;
  const s = 0.5 - 0.4 * bright; // the loss filter's weight on the older sample, and its delay in samples
  const n = Math.floor(period - s - 0.1);
  const frac = period - s - n;
  const c = (1 - frac) / (1 + frac);
  const rho = 10 ** (-3 / (hz * t60));
  const line = new Float64Array(n);
  // the pluck: a burst of noise, duller when soft, with the notch a finger leaves at its place on the string
  let lp = 0, mean = 0;
  const a = 0.25 + 0.6 * bright * vel;
  const k = Math.max(1, Math.round(pos * n));
  for (let i = 0; i < n; i++) { lp += a * (rand.bi() - lp); line[i] = lp; }
  for (let i = n - 1; i >= k; i--) line[i] -= line[i - k];
  for (let i = 0; i < n; i++) mean += line[i] / n;
  let rms = 0;
  for (let i = 0; i < n; i++) { line[i] -= mean; rms += line[i] * line[i] / n; }
  const norm = vel / Math.sqrt(rms + 1e-12);
  for (let i = 0; i < n; i++) line[i] *= norm;
  const y = buf(seconds);
  let p = 0, prev = 0, apx = 0, apy = 0;
  for (let i = 0; i < y.length; i++) {
    const out = line[p];
    const f = rho * ((1 - s) * out + s * prev);
    prev = out;
    apy = c * f + apx - c * apy; apx = f;
    line[p] = apy;
    if (++p === n) p = 0;
    y[i] = out;
  }
  const fade = Math.round(0.05 * SR);
  for (let i = 0; i < fade; i++) y[y.length - 1 - i] *= i / fade;
  return y;
}

/** A lute course: two gut strings a hair apart, plucked a few milliseconds apart. */
function luteNote(rand, midi, vel) {
  const hz = midiHz(midi);
  const o = { seconds: 2.6, t60: 3.4 - midi * 0.028, bright: 0.38, pos: 0.16, vel };
  const y = pluck(rand, hz * 2 ** (-2.5 / 1200), o);
  return add(y, pluck(rand, hz * 2 ** (2.5 / 1200), o), 0.004, 0.8);
}
const harpNote = (rand, midi, vel) =>
  pluck(rand, midiHz(midi), { seconds: 3.6, t60: 4.6 - midi * 0.03, bright: 0.5, pos: 0.32, vel });

/** A recorder: nearly a sine, a little breath, a soft chiff as the tongue lets go, vibrato only on held notes. */
function recorderNote(rand, midi, seconds, vel) {
  const hz = midiHz(midi) * 2 ** (rand.bi() * 3 / 1200);
  const release = 0.09;
  const y = buf(seconds + release);
  const rate = rand.range(4.5, 5);
  let ph = 0;
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    const vib = 7 * Math.min(1, Math.max(0, (t - 0.3) / 0.4)) * Math.sin(TAU * rate * t);
    ph += TAU * hz * 2 ** ((vib - 22 * Math.exp(-t / 0.02)) / 1200) / SR;
    const attack = t < 0.045 ? 0.5 - 0.5 * Math.cos(Math.PI * t / 0.045) : 1;
    const end = t > seconds ? 0.5 + 0.5 * Math.cos(Math.PI * (t - seconds) / release) : 1;
    const breathe = 0.82 + 0.18 * Math.sin(Math.PI * Math.min(1, t / seconds));
    y[i] = attack * end * breathe * (Math.sin(ph) + 0.1 * Math.sin(2 * ph + 0.3) + 0.2 * Math.sin(3 * ph) + 0.03 * Math.sin(4 * ph) + 0.05 * Math.sin(5 * ph));
  }
  const air = svf(white(y.length, rand), 'bp', hz * 2.2, 1.2);
  const chiff = shape(svf(white(Math.round(0.08 * SR), rand), 'bp', hz * 3, 2), ad(0.003, 0.016));
  for (let i = 0; i < y.length; i++) y[i] += air[i] * 0.03 * Math.abs(y[i]) + (i < chiff.length ? chiff[i] * 0.1 : 0);
  return scale(y, vel);
}

/** A frame drum under a hand. */
function drumNote(rand, kind, vel) {
  const y = buf(kind === 'D' ? 0.9 : 0.25);
  const modes = kind === 'D'
    ? [[76, 0.2, 1], [121, 0.1, 0.5], [163, 0.07, 0.3], [201, 0.05, 0.2]]
    : [[305, 0.045, 0.6], [517, 0.03, 0.45], [760, 0.022, 0.3]];
  for (const [f, tau, amp] of modes) {
    let ph = rand() * 0.3;
    for (let i = 0; i < y.length; i++) {
      const t = i / SR;
      ph += TAU * f * (1 + 0.1 * Math.exp(-t / 0.03)) / SR;
      y[i] += amp * Math.exp(-t / tau) * Math.sin(ph) * Math.min(1, i / 40);
    }
  }
  const skin = shape(white(Math.round(0.08 * SR), rand), ad(0.001, kind === 'D' ? 0.008 : 0.012));
  add(y, svf(skin, 'bp', kind === 'D' ? 500 : 1700, 0.9), 0, kind === 'D' ? 0.35 : 0.5);
  return scale(svf(y, 'lp', 2600), vel);
}

/**
 * The drone: D2, A2 and a little D3, each a pair of voices beating slowly, every partial swelling on its own.
 * Every frequency is a whole number of cycles per loop, so the end meets the start in phase.
 */
function drone(rand) {
  const left = new Float64Array(LOOP), right = new Float64Array(LOOP);
  const whole = (hz) => Math.round(hz * LOOP_SECONDS) / LOOP_SECONDS;
  for (const [midi, level] of [[38, 1], [45, 0.7], [50, 0.35]]) {
    for (const [detune, pan] of [[-0.11, 0.25], [0.11, 0.75]]) {
      for (let h = 1; h <= 8; h++) {
        const w = TAU * whole(h * (midiHz(midi) + detune)) / SR;
        const slow = TAU * Math.round(rand.range(9, 26)) / LOOP;
        const p0 = rand() * TAU, p1 = rand() * TAU;
        const amp = level / h ** 1.7;
        for (let i = 0; i < LOOP; i++) {
          const v = amp * (0.6 + 0.4 * Math.sin(slow * i + p1)) * Math.sin(w * i + p0);
          left[i] += v * (1 - pan); right[i] += v * pan;
        }
      }
    }
  }
  return [loopFx(left, (x) => svf(x, 'lp', 650)), loopFx(right, (x) => svf(x, 'lp', 650))];
}

/** Runs a filter over the loop twice and keeps the second pass, so its memory of the end lies under the start. */
function loopFx(x, fx) {
  const twice = new Float64Array(x.length * 2);
  twice.set(x); twice.set(x, x.length);
  return fx(twice).slice(x.length);
}

// ---- performance and mix ----

export function music() {
  const rand = rng(1348);
  const stems = { lute: new Float64Array(LOOP), harp: new Float64Array(LOOP), recorder: new Float64Array(LOOP), drum: new Float64Array(LOOP) };
  const play = (stem, note, eighths, jitter) => add(stems[stem], note, eighths * EIGHTH + rand.bi() * jitter, 1, true);
  const accent = (pos) => (pos === 0 ? 1 : pos === 3 ? 0.85 : 0.68);

  PLAN.forEach((section, index) => {
    const t0 = index * SECTION;
    const chords = HARMONY[section.harmony].split(' ').map((name) => CHORD[name]);
    for (let bar = 0; bar < 8; bar++) {
      // the last section thins out to nothing, so the loop comes round on the drone alone
      const fade = section.fade ? 1 - bar / 9 : 1;
      for (let pos = 0; pos < BAR; pos++) {
        const at = t0 + bar * BAR + pos;
        const chord = chords[bar * 2 + (pos < 3 ? 0 : 1)];
        const changed = chords[bar * 2] !== chords[bar * 2 + 1];
        let tone = ARP[section.lute][pos];
        if (pos === 3 && changed) tone = 0;
        if (section.fade && bar === 7 && pos > 0) tone = null;
        if (tone !== null) play('lute', luteNote(rand, chord[tone], accent(pos) * fade * (section.luteTune ? 0.6 : 0.8) * rand.range(0.9, 1.05)), at, 0.007);
        if (section.harp === 'arp' && HARP_ARP[pos] !== null) play('harp', harpNote(rand, chord[HARP_ARP[pos]] + 12, 0.5 * rand.range(0.85, 1.05)), at, 0.008);
        const stroke = (bar % 4 === 3 ? DRUM_TURN : DRUM)[pos];
        if (section.drum && stroke && bar < (section.drumBars ?? 8)) play('drum', drumNote(rand, stroke, section.drum * accent(pos) * rand.range(0.85, 1)), at, 0.005);
      }
    }
    // a phrase leans toward its middle
    const lean = (note) => 0.85 + 0.15 * Math.sin(Math.PI * ((note.at % (4 * BAR)) / (4 * BAR)));
    if (section.luteTune) for (const n of tune(TUNES[section.luteTune], -12)) play('lute', luteNote(rand, n.midi, lean(n) * rand.range(0.92, 1.05)), t0 + n.at, 0.007);
    if (section.harp && section.harp !== 'arp') for (const n of tune(TUNES[section.harp])) play('harp', harpNote(rand, n.midi, 0.85 * lean(n) * rand.range(0.92, 1.05)), t0 + n.at, 0.007);
    if (section.recorder) {
      const quiet = section.recorder === 'over' ? 0.6 : 1;
      for (const n of tune(TUNES[section.recorder])) play('recorder', recorderNote(rand, n.midi, n.len * EIGHTH - 0.05, quiet * lean(n)), t0 + n.at, 0.004);
    }
  });

  // each instrument's own colour
  const lute = stems.lute;
  const body = loopFx(lute, (x) => { const y = svf(x, 'lp', 5200); add(y, svf(x, 'bp', 190, 3), 0, 0.5); add(y, svf(x, 'bp', 410, 4), 0, 0.3); return y; });
  const harp = loopFx(stems.harp, (x) => svf(x, 'lp', 7500));
  const recorder = loopFx(stems.recorder, (x) => svf(x, 'lp', 6000));
  const [droneL, droneR] = drone(rand);

  // Mixed by measurement, since nobody is listening: each part is set to its own loudness, then the sum to the target.
  const level = (channels, lufs) => { const g = db(lufs - loudness(channels).integrated); channels.forEach((c) => scale(c, g)); };
  level([body], -24); level([recorder], -27); level([harp], -26.5); level([stems.drum], -31); level([droneL, droneR], -33);

  const send = new Float64Array(LOOP);
  const outL = new Float64Array(LOOP), outR = new Float64Array(LOOP);
  const place = (x, pan, wet) => {
    const l = Math.cos(pan * Math.PI / 2), r = Math.sin(pan * Math.PI / 2); // pan 0 is left, 1 is right
    for (let i = 0; i < LOOP; i++) { outL[i] += x[i] * l; outR[i] += x[i] * r; send[i] += x[i] * wet; }
  };
  place(body, 0.38, 0.6); place(harp, 0.68, 0.8); place(recorder, 0.52, 1); place(stems.drum, 0.45, 0.6);
  for (let i = 0; i < LOOP; i++) { outL[i] += droneL[i]; outR[i] += droneR[i]; send[i] += (droneL[i] + droneR[i]) * 0.2; }

  // one stone room for everyone
  const twice = new Float64Array(LOOP * 2);
  twice.set(send); twice.set(send, LOOP);
  const wet = reverb(twice, { room: 0.84, damp: 0.45, predelay: 0.018 }).map((side) => svf(side, 'lp', 5000).slice(LOOP));
  level(wet, -35);
  for (let i = 0; i < LOOP; i++) { outL[i] += wet[0][i]; outR[i] += wet[1][i]; }

  const master = (x) => loopFx(x, (y) => svf(svf(y, 'hp', 35), 'lp', 11000));
  return [master(outL), master(outR)];
}
