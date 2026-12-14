// Regenerates the audio: npm run audio
// Synthesises every effect (effects.js) and the music (music.js), sets each to its loudness, encodes
// Ogg Opus into public/audio/, then decodes each file again and measures what the app will play.
// Options: --only=music | --only=sfx | --only=seal-stamp,bell rebuilds a subset; --no-preview skips the pictures.
// Needs `ffmpeg` with libopus on PATH (or FFMPEG=/path/to/binary).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effects } from './effects.js';
import { SR, db, edges, loudness, peak, rng, scale, trimTail, wav } from './lib.js';
import { LOOP_SECONDS, music } from './music.js';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../public/audio');
const preview = join(here, 'preview');
const tmp = mkdtempSync(join(tmpdir(), 'scriptorium-audio-'));
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const wanted = (name, group) => !only || only.includes(name) || only.includes(group);

const MUSIC_LUFS = -23; // integrated
const PEAK_CEILING = -1.5; // dBFS, before encoding
const ffmpeg = (...a) => {
  const r = spawnSync(process.env.FFMPEG || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { maxBuffer: 1 << 30 });
  if (r.error || r.status !== 0) throw new Error(`ffmpeg failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout;
};

function encode(file, channels, bitrate) {
  const source = join(tmp, 'in.wav');
  writeFileSync(source, wav(channels));
  mkdirSync(dirname(file), { recursive: true });
  // -bitexact and a fixed serial keep the bytes the same from run to run
  ffmpeg('-i', source, '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on', '-application', 'audio',
    '-map_metadata', '-1', '-bitexact', '-serial_offset', '1', file);
  const raw = ffmpeg('-i', file, '-f', 'f32le', '-ar', String(SR), '-');
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const c = channels.length;
  return Array.from({ length: c }, (_, k) => Float64Array.from({ length: all.length / c }, (_, i) => all[i * c + k]));
}

const rows = [];
const row = (file, decoded, note = '') => {
  const m = loudness(decoded);
  rows.push([file.slice(out.length + 1), (decoded[0].length / SR).toFixed(2) + ' s', (statSync(file).size / 1024).toFixed(1) + ' kB',
    m.momentary.toFixed(1), decoded[0].length / SR > 3 ? m.integrated.toFixed(1) : '', m.peak.toFixed(1), note]);
};

const sheet = []; // every effect in a row, for the picture
for (const [name, lufs, seed, build] of effects) {
  if (!wanted(name, 'sfx')) continue;
  const x = edges(trimTail(build(rng(seed))));
  scale(x, db(lufs - loudness([x]).momentary));
  const over = 20 * Math.log10(peak(x)) - PEAK_CEILING;
  if (over > 0) scale(x, db(-over));
  const file = join(out, 'sfx', `${name}.ogg`);
  const decoded = encode(file, [x], '64k');
  row(file, decoded, `${over > 0 ? `peak-limited ${over.toFixed(1)} dB; ` : ''}${decoded[0].length - x.length} samples vs source`);
  sheet.push(decoded[0], new Float64Array(Math.round(0.25 * SR)));
}

let seam;
if (wanted('music', 'music')) {
  const mix = music();
  const g = db(MUSIC_LUFS - loudness(mix).integrated);
  mix.forEach((c) => scale(c, g));
  const file = join(out, 'music', 'copyists-evening.ogg');
  const decoded = encode(file, mix, '80k');
  const n = decoded[0].length;
  // The loop: the decoded file must be exactly the loop long, and the step from its last sample to its first
  // must be no bigger than the steps inside it.
  const steps = [];
  for (let i = 1; i < n; i += 7) steps.push(Math.abs(decoded[0][i] - decoded[0][i - 1]), Math.abs(decoded[1][i] - decoded[1][i - 1]));
  steps.sort((a, b) => a - b);
  const jump = Math.max(Math.abs(decoded[0][0] - decoded[0][n - 1]), Math.abs(decoded[1][0] - decoded[1][n - 1]));
  const err = (from, to) => { let s = 0; for (let i = from; i < to; i++) for (const k of [0, 1]) s += (decoded[k][i] - (mix[k][i] ?? 0)) ** 2; return 10 * Math.log10(s / (2 * (to - from)) + 1e-20); };
  const w = Math.round(0.05 * SR);
  const levelAt = (from, to) => loudness([decoded[0].slice(from, to), decoded[1].slice(from, to)]).momentary;
  seam = {
    'length, samples (decoded / loop)': `${n} / ${Math.round(LOOP_SECONDS * SR)}`,
    'step across the seam': jump.toExponential(2),
    'median step inside': steps[steps.length >> 1].toExponential(2),
    '99th percentile step inside': steps[Math.floor(steps.length * 0.99)].toExponential(2),
    'codec error, first 50 ms / last 50 ms / whole file (dBFS)': `${err(0, w).toFixed(1)} / ${err(n - w, n).toFixed(1)} / ${err(0, Math.min(n, mix[0].length)).toFixed(1)}`,
    'loudness, last 2 s / first 2 s (LUFS)': `${levelAt(n - 2 * SR, n).toFixed(1)} / ${levelAt(0, 2 * SR).toFixed(1)}`,
  };
  row(file, decoded, 'loop');
  if (!args.includes('--no-preview')) {
    mkdirSync(preview, { recursive: true });
    const tail = 4 * SR;
    writeFileSync(join(tmp, 'seam.wav'), wav(decoded.map((c) => Float64Array.from([...c.slice(n - tail), ...c.slice(0, tail)]))));
    ffmpeg('-i', join(tmp, 'seam.wav'), '-lavfi', 'showspectrumpic=s=1600x500:legend=1:fscale=log:drange=90:stop=8000', join(preview, 'music-seam.png'));
    ffmpeg('-i', file, '-lavfi', 'showspectrumpic=s=1800x500:legend=1:fscale=log:drange=90:stop=8000', join(preview, 'music.png'));
    ffmpeg('-i', file, '-lavfi', 'showwavespic=s=1800x300:split_channels=1', join(preview, 'music-wave.png'));
  }
}

if (sheet.length && !args.includes('--no-preview')) {
  mkdirSync(preview, { recursive: true });
  const all = new Float64Array(sheet.reduce((a, s) => a + s.length, 0));
  let at = 0;
  for (const s of sheet) { all.set(s, at); at += s.length; }
  writeFileSync(join(tmp, 'sheet.wav'), wav([all]));
  ffmpeg('-i', join(tmp, 'sheet.wav'), '-lavfi', 'showspectrumpic=s=2400x500:legend=1:fscale=log:drange=80', join(preview, 'sfx.png'));
  ffmpeg('-i', join(tmp, 'sheet.wav'), '-lavfi', 'showwavespic=s=2400x240', join(preview, 'sfx-wave.png'));
}
rmSync(tmp, { recursive: true, force: true });

const head = ['file', 'length', 'size', 'loudest 400 ms (LUFS)', 'integrated (LUFS)', 'peak (dBFS)', 'note'];
const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
for (const r of [head, ...rows]) console.log(r.map((c, i) => c.padEnd(width[i])).join('  '));
if (seam) for (const [k, v] of Object.entries(seam)) console.log(`music loop: ${k}: ${v}`);
