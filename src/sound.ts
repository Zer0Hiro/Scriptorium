// Sound effects and the background music, on Web Audio. Nothing here is ever awaited by input:
// `play` is synchronous, and a sound that is not ready does not play.

export type SoundName =
  | 'seal-stamp' | 'seal-rock' | 'letter-pick' | 'letter-lay' | 'letter-open' | 'letter-close'
  | 'candle-light' | 'candle-out' | 'coffer-open' | 'coffer-close' | 'brazier-flare' | 'brazier-burn'
  | 'quill-dip' | 'quill-scratch' | 'sheet' | 'bell' | 'thud' | 'knock' | 'door'
  | 'knock-ring' | 'leaflet' | 'candle-end' | 'pigeon' | 'cup-spill' | 'cup-set' | 'cup-rock';

/** Volumes are slider positions, 0 to 1. */
export interface SoundSettings {
  muted: boolean;
  master: number;
  music: number;
  effects: number;
  scratch: boolean;
}

export interface Sound {
  /** Plays at once or not at all. Never throws, never returns a promise. `pan` is -1 (left) to 1 (right). */
  play(name: SoundName, pan?: number): void;
  readonly settings: SoundSettings;
  set(change: Partial<SoundSettings>): void;
  /** The context's state, or 'none' before the first gesture. */
  readonly state: () => AudioContextState | 'none';
  /** The last 50 sounds that started, with performance.now() times. */
  readonly played: readonly { name: SoundName; at: number }[];
  /** Start fetching the effects; call after the first frame is drawn. */
  readonly preload: () => void;
}

const SCRATCH_TAKES = 4;
const EFFECTS: readonly Exclude<SoundName, 'quill-scratch'>[] = [
  'seal-stamp', 'seal-rock', 'letter-pick', 'letter-lay', 'letter-open', 'letter-close',
  'candle-light', 'candle-out', 'coffer-open', 'coffer-close', 'brazier-flare', 'brazier-burn',
  'quill-dip', 'sheet', 'bell', 'thud', 'knock', 'door', 'knock-ring', 'leaflet', 'candle-end', 'pigeon',
  'cup-spill', 'cup-set', 'cup-rock',
];
/** Effect file stems: one per name, four takes of the scratch. */
const FILES = [...EFFECTS, ...Array.from({ length: SCRATCH_TAKES }, (_, i) => `quill-scratch-${i + 1}`)];
const MUSIC_FILE = 'copyists-evening';

const STORE_KEY = 'scriptorium.sound';
const DEFAULTS: SoundSettings = { muted: false, master: 0.9, music: 0.6, effects: 0.9, scratch: true };

const GAIN_TC = 0.03; // s, time constant for every gain change
const MUTE_S = 0.06;
const HIDE_S = 1;
const MUSIC_DELAY_S = 1.5;
const MUSIC_FADE_S = 3;
const MAX_VOICES = 8;
const REPEAT_MS = 40;
const SCRATCH_MS = 110;
const PLAYED_KEPT = 50;
/** One log line for every way a file can be missing: a blocked fetch would otherwise log for each. */
const UNAVAILABLE = 'unavailable';

/** Parse the stored settings at the boundary: anything missing or malformed gives the defaults. */
function loadSettings(): SoundSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
  } catch {
    return { ...DEFAULTS };
  }
  if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== 1) return { ...DEFAULTS };
  const r = raw as Record<string, unknown>;
  const level = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
  const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  return {
    muted: flag(r['muted'], DEFAULTS.muted),
    master: level(r['master'], DEFAULTS.master),
    music: level(r['music'], DEFAULTS.music),
    effects: level(r['effects'], DEFAULTS.effects),
    scratch: flag(r['scratch'], DEFAULTS.scratch),
  };
}

/** The context and its graph exist only after the first gesture. */
interface Engine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly effects: GainNode;
  readonly music: GainNode;
  readonly buffers: Map<string, AudioBuffer>;
}

/**
 * The music, from silence to playing. `fetching` covers the fetch and the decode; `waiting` the
 * 1.5 s before it starts. It is loaded only when it will be heard.
 */
type Music =
  | { readonly kind: 'none' }
  | { readonly kind: 'fetching' }
  | { readonly kind: 'waiting'; readonly buffer: AudioBuffer }
  | { readonly kind: 'playing' }
  | { readonly kind: 'failed' };

export function createSound(base: string): Sound {
  const settings = loadSettings();
  const played: { name: SoundName; at: number }[] = [];
  const files = new Map<string, ArrayBuffer>(); // fetched, not yet decoded
  const lastStart = new Map<SoundName, number>();
  const logged = new Set<string>();
  let engine: Engine | null = null;
  let music: Music = { kind: 'none' };
  let voices = 0;
  let lastTake = -1;
  let hidden = document.hidden;
  let suspendTimer = 0;

  const logOnce = (key: string, message: string) => {
    if (logged.has(key)) return;
    logged.add(key);
    console.warn(message);
  };

  const fetchFile = async (url: string): Promise<ArrayBuffer> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.arrayBuffer();
  };

  const decode = (stem: string, data: ArrayBuffer) => {
    if (!engine) return;
    const buffers = engine.buffers;
    engine.ctx.decodeAudioData(data).then(
      (buffer) => buffers.set(stem, buffer),
      () => logOnce(UNAVAILABLE, `Scriptorium could not decode the sound ${stem}. It works on without it.`),
    );
  };

  const level = (slider: number) => slider * slider;
  const ramp = (param: AudioParam, value: number) => {
    if (engine) param.setTargetAtTime(value, engine.ctx.currentTime, GAIN_TC);
  };

  /** The master level the settings and the window ask for. */
  const masterTarget = () => (settings.muted || hidden ? 0 : level(settings.master));
  const audible = () => !settings.muted && settings.music > 0;

  const startMusic = (buffer: AudioBuffer) => {
    if (!engine) return;
    const { ctx } = engine;
    const fade = ctx.createGain();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(fade).connect(engine.music);
    const at = ctx.currentTime;
    fade.gain.setValueAtTime(0, at);
    fade.gain.linearRampToValueAtTime(1, at + MUSIC_FADE_S);
    source.start(at);
    music = { kind: 'playing' };
  };

  /** Fetch and decode the music the first time it will be heard, then start it 1.5 s later. */
  const ensureMusic = () => {
    if (!engine || music.kind !== 'none' || !audible()) return;
    music = { kind: 'fetching' };
    const { ctx } = engine;
    fetchFile(`${base}audio/music/${MUSIC_FILE}.ogg`)
      .then((data) => ctx.decodeAudioData(data))
      .then(
        (buffer) => {
          music = { kind: 'waiting', buffer };
          window.setTimeout(() => {
            if (music.kind === 'waiting') startMusic(music.buffer);
          }, MUSIC_DELAY_S * 1000);
        },
        () => {
          music = { kind: 'failed' };
          logOnce(UNAVAILABLE, 'Scriptorium could not load its music. It works on without it.');
        },
      );
  };

  /** Bring the context's run state and the master level in line with the settings and the window. */
  const settle = (fadeSeconds: number) => {
    if (!engine) return;
    const { ctx, master } = engine;
    const target = masterTarget();
    clearTimeout(suspendTimer);
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    if (target === 0) {
      master.gain.linearRampToValueAtTime(0, ctx.currentTime + fadeSeconds);
      // a muted or hidden app does no audio work
      suspendTimer = window.setTimeout(() => {
        if (masterTarget() === 0) void ctx.suspend();
      }, fadeSeconds * 1000 + 20);
    } else {
      void ctx.resume();
      master.gain.linearRampToValueAtTime(target, ctx.currentTime + fadeSeconds);
      ensureMusic();
    }
  };

  const createEngine = () => {
    if (engine) return;
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    const master = ctx.createGain();
    const effects = ctx.createGain();
    const musicGain = ctx.createGain();
    master.gain.value = 0;
    effects.gain.value = level(settings.effects);
    musicGain.gain.value = level(settings.music);
    effects.connect(master);
    musicGain.connect(master);
    master.connect(ctx.destination);
    engine = { ctx, master, effects, music: musicGain, buffers: new Map() };
    for (const [stem, data] of files) decode(stem, data);
    files.clear();
    settle(MUTE_S);
  };

  // Nothing sounds before the first gesture: the context is made inside it.
  const gesture = () => {
    removeEventListener('pointerdown', gesture, true);
    removeEventListener('keydown', gesture, true);
    createEngine();
  };
  addEventListener('pointerdown', gesture, true);
  addEventListener('keydown', gesture, true);

  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    settle(HIDE_S);
  });

  const save = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, ...settings }));
    } catch {
      logOnce('save', 'Scriptorium could not save the sound settings.');
    }
  };

  /** The file to play for a name, or null when this play is dropped by a rule. */
  const pickFile = (name: SoundName, now: number): { stem: string; rate: number; gain: number } | null => {
    const last = lastStart.get(name) ?? -Infinity;
    if (name !== 'quill-scratch') return now - last < REPEAT_MS ? null : { stem: name, rate: 1, gain: 1 };
    if (!settings.scratch || now - last < SCRATCH_MS) return null;
    let take = Math.floor(Math.random() * (SCRATCH_TAKES - 1));
    if (take >= lastTake && lastTake >= 0) take++; // never the take just played
    lastTake = take;
    return { stem: `quill-scratch-${take + 1}`, rate: 0.9 + Math.random() * 0.2, gain: 0.7 + Math.random() * 0.3 };
  };

  const play = (name: SoundName, pan = 0) => {
    try {
      if (!engine || engine.ctx.state !== 'running') {
        logOnce('stopped', 'Sound is not running yet, so a sound was skipped.');
        return;
      }
      if (voices >= MAX_VOICES) return;
      const now = performance.now();
      const pick = pickFile(name, now);
      if (!pick) return;
      const buffer = engine.buffers.get(pick.stem);
      if (!buffer) {
        logOnce(UNAVAILABLE, `The sound ${pick.stem} is not loaded, so it was skipped.`);
        return;
      }
      const { ctx } = engine;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = pick.rate;
      let node: AudioNode = source;
      if (pick.gain !== 1) {
        const gain = ctx.createGain();
        gain.gain.value = pick.gain;
        node = node.connect(gain);
      }
      if (pan !== 0) {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, pan));
        node = node.connect(panner);
      }
      node.connect(engine.effects);
      voices++;
      source.onended = () => voices--;
      source.start();
      lastStart.set(name, now);
      played.push({ name, at: now });
      if (played.length > PLAYED_KEPT) played.shift();
    } catch (err) {
      logOnce('play', `A sound failed to play: ${String(err)}`);
    }
  };

  return {
    play,
    settings,
    played,
    state: () => engine?.ctx.state ?? 'none',
    set: (change) => {
      const wasMuted = settings.muted;
      Object.assign(settings, change);
      save();
      if (!engine) return;
      ramp(engine.effects.gain, level(settings.effects));
      ramp(engine.music.gain, level(settings.music));
      if (settings.muted !== wasMuted) settle(MUTE_S);
      else if (masterTarget() > 0) {
        ramp(engine.master.gain, masterTarget());
        ensureMusic();
      }
    },
    preload: () => {
      for (const stem of FILES) {
        fetchFile(`${base}audio/sfx/${stem}.ogg`).then(
          (data) => (engine ? decode(stem, data) : files.set(stem, data)),
          () => logOnce(UNAVAILABLE, 'Scriptorium could not load its sounds. It works on in silence.'),
        );
      }
    },
  };
}
