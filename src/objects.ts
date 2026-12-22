import * as THREE from 'three';
import { approach, easeInOut } from './ease';
import { dress } from './look';
import { createStain } from './stain';
import { createFlame, need, type Stage } from './scene';
import type { Carry } from './carry';
import type { Ceremony } from './delivery';
import type { SoundName } from './sound';

export type DeskObjectId = 'seal' | 'letters' | 'candle' | 'coffer' | 'cup' | 'brazier';

export interface DeskObject {
  readonly id: DeskObjectId;
  /** What the raycaster and the button's bounds use. */
  readonly root: THREE.Object3D;
  /** The visible label, which is also the button's accessible name. */
  readonly label: () => string;
  /** For a toggle button; undefined for a plain one. */
  readonly pressed?: () => boolean;
  /** Does the thing at once and returns the status sentence. A second activation ends the running animation. */
  readonly activate: (now: number) => string;
  readonly update: (dt: number, now: number) => void;
  /** Jumps any running animation to its end state. */
  readonly skip: () => void;
  /** The object's box, when it is not the box of everything under `root` this frame. */
  readonly measure?: (box: THREE.Box3) => THREE.Box3;
}

export interface Seal extends DeskObject {
  /** The letter was edited, taken back, or has left the page: the impression shrinks away. */
  readonly breakSeal: (now: number) => void;
}

/** What pressing the seal does, decided by whoever holds the letter. */
export type SealAnswer =
  | { readonly kind: 'rock'; readonly sentence: string } // refused
  | { readonly kind: 'stamp'; readonly sentence: string; readonly warmUntil: number | null } // sealed; warm until (Date.now() clock)
  | { readonly kind: 'done'; readonly sentence: string } // sent at once: no stamp
  | { readonly kind: 'ignore' }; // a double click

export interface Sealer {
  readonly press: () => SealAnswer;
  /** The wax is warm: a press sends now. */
  readonly warm: () => boolean;
}

export interface Candle extends DeskObject {
  readonly light: (lengthMs: number) => void;
}

/** What the letters object shows and does: the inbox, or why there is none. */
export interface LetterPile {
  readonly label: () => string;
  /** Does the thing at once and returns the status sentence, or null for none. */
  readonly activate: () => string | null;
}

/** The coffer or the brazier as the mail sees it: what a press would do now, and doing it. */
export interface BoxControl {
  readonly label: () => string;
  /** `opened`: the press opened its list, and the object plays step 2's animation for it. */
  readonly activate: () => { readonly said: string | null; readonly opened: boolean };
}

/**
 * What pressing the cup does, decided by whoever holds the draft, who also says it. `rock`: refused, something
 * else than the draft is on the page. `spill`: the tea runs. `settle`: this press ended the wait and the cup is
 * set right. `ignore`: a double click.
 */
export interface CupAnswer {
  readonly kind: 'rock' | 'spill' | 'settle' | 'ignore';
}

export interface CupControl {
  readonly label: () => string;
  readonly press: () => CupAnswer;
}

export interface CupObject extends DeskObject {
  /** The cup is set right and filled, and the page dries: the wait ended, or the letter was taken back. */
  readonly settle: (now: number) => void;
  /** Whether tea stands in it: steam rises only then. */
  readonly full: () => boolean;
}

export interface DeskObjects {
  readonly seal: Seal;
  readonly letters: DeskObject;
  readonly candle: Candle;
  readonly coffer: DeskObject;
  readonly cup: CupObject;
  readonly brazier: DeskObject;
}

interface Env {
  readonly stage: Stage;
  /** Read at each activation, so a change of the setting applies at once. */
  readonly reducedMotion: () => boolean;
  /** For news that does not come from an activation. */
  readonly say: (text: string) => void;
  readonly play: (name: SoundName, pan: number) => void;
  readonly pile: LetterPile;
  readonly sealer: Sealer;
  /** The delivery of new letters onto the pile. */
  readonly ceremony: Ceremony;
  readonly boxes: { readonly kept: BoxControl; readonly burned: BoxControl };
  /** The letter carried to the coffer or the brazier, and its timelines. */
  readonly carry: Carry;
  /** The candle's length the user chose, read when it is lit. */
  readonly candleMinutes: () => number;
  /** The cup as the draft sees it. */
  readonly cup: CupControl;
  /** The quiet time ended, burnt down or snuffed: the courier thinks again. */
  readonly quietEnded: () => void;
}

const deg = THREE.MathUtils.degToRad;

const bounds = new THREE.Box3();
const centre = new THREE.Vector3();
const PAN = 0.35;

/** Plays a sound panned by where the object is across the screen. */
function sfx(env: Env, root: THREE.Object3D, name: SoundName): void {
  bounds.setFromObject(root);
  const x = bounds.isEmpty() ? 0 : bounds.getCenter(centre).project(env.stage.camera).x;
  env.play(name, PAN * Math.max(-1, Math.min(1, x)));
}

/** A timed animation: at rest, or running since `startedAt` (performance.now()). */
type Motion = { readonly kind: 'rest' } | { readonly kind: 'moving'; readonly startedAt: number };
const REST: Motion = { kind: 'rest' };

/** Up over `rise` ms, hold, down over `fall` ms: 0..1..0, eased. Null once it is over. */
function swell(ms: number, rise: number, hold: number, fall: number): number | null {
  if (ms < rise) return easeInOut(ms / rise);
  if (ms < rise + hold) return 1;
  if (ms < rise + hold + fall) return 1 - easeInOut((ms - rise - hold) / fall);
  return null;
}

/** A child that moves out and back with `pose(amount)`, amount 0..1..0. */
function createSwell(
  env: Env,
  timing: readonly [rise: number, hold: number, fall: number],
  pose: (amount: number) => void,
) {
  let motion = REST;
  const skip = () => {
    motion = REST;
    pose(0);
  };
  return {
    skip,
    /** Starts the swing, or ends a running one. */
    start: (now: number) => {
      if (motion.kind === 'moving' || env.reducedMotion()) skip();
      else motion = { kind: 'moving', startedAt: now };
    },
    update: (now: number) => {
      if (motion.kind === 'rest') return;
      const amount = swell(now - motion.startedAt, ...timing);
      if (amount === null) skip();
      else pose(amount);
    },
  };
}

export function createDeskObjects(env: Env): DeskObjects {
  return {
    seal: createSeal(env),
    letters: createLetters(env),
    candle: createCandle(env),
    coffer: createCoffer(env),
    cup: createCup(env),
    brazier: createBrazier(env),
  };
}

const ARC_MS = 450;
const PRESS_MS = 120;
const ROCK_MS = 300;
const BREAK_MS = 200;
const ARC_RISE = 0.06;
const PRESS_HOVER = 0.01; // the face stops this far above the page before pressing
const IMPRESSION_TOP = 0.003;

/**
 * stamp: arc to the page, press, arc back. rock: refuses an empty page.
 * The impression is pressed (growing from `at`) or breaking (shrinking from `at`).
 */
type StampMotion =
  | { readonly kind: 'rest' }
  | { readonly kind: 'stamp'; readonly startedAt: number }
  | { readonly kind: 'rock'; readonly startedAt: number };
type Impression =
  | { readonly kind: 'none' }
  | { readonly kind: 'pressed'; readonly at: number }
  | { readonly kind: 'breaking'; readonly at: number };

function createSeal(env: Env): Seal {
  const root = env.stage.model.seal;
  const stamp = need(root, 'seal_stamp');
  const impression = env.stage.model['seal-impression'];
  const restPosition = stamp.position.clone();
  const restQuaternion = stamp.quaternion.clone();
  const spot = need(env.stage.model.parchment, 'seal_spot').getWorldPosition(new THREE.Vector3());
  const above = new THREE.Vector3();
  const rock = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  let motion: StampMotion = { kind: 'rest' };
  let mark: Impression = { kind: 'none' };
  /** The glow of warm wax: from the press until `until`, on the Date.now() clock. */
  let glow: { from: number; until: number } | null = null;
  const GLOW = new THREE.Color('#ff5a1e');
  const GLOW_MAX = 0.9;
  const waxes: THREE.MeshStandardMaterial[] = [];
  impression.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    const wax = mesh.material.clone(); // its own, so the glow touches nothing else
    dress(wax, 'thing');
    wax.emissive.copy(GLOW);
    wax.emissiveIntensity = 0;
    mesh.material = wax;
    waxes.push(wax);
  });
  const showGlow = () => {
    const t = glow ? (Date.now() - glow.from) / (glow.until - glow.from) : 1;
    const intensity = mark.kind === 'pressed' && t < 1 ? GLOW_MAX * (1 - Math.max(0, t)) : 0;
    for (const w of waxes) w.emissiveIntensity = intensity;
    if (glow && t >= 1) glow = null;
  };

  let thumped = true; // whether this stamp has sounded: once, when it meets the page
  const press = (at: number) => {
    if (mark.kind !== 'pressed') mark = { kind: 'pressed', at };
    if (thumped) return;
    thumped = true;
    sfx(env, root, 'seal-stamp');
  };

  const skip = () => {
    if (motion.kind === 'stamp' || mark.kind === 'pressed') press(-Infinity);
    else if (mark.kind === 'breaking') mark = { kind: 'none' };
    motion = { kind: 'rest' };
    stamp.position.copy(restPosition);
    stamp.quaternion.copy(restQuaternion);
    showMark(0);
  };

  /** Point on the arc from rest (0) to just above the seal spot (1), in the seal's own space. */
  const arc = (t: number) => {
    above.copy(spot);
    above.y += IMPRESSION_TOP + PRESS_HOVER;
    root.updateMatrixWorld();
    root.worldToLocal(above);
    const e = easeInOut(t);
    stamp.position.lerpVectors(restPosition, above, e);
    stamp.position.y += ARC_RISE * Math.sin(Math.PI * e);
  };

  const showMark = (now: number) => {
    if (mark.kind === 'none') {
      impression.visible = false;
      return;
    }
    const t = (now - mark.at) / (mark.kind === 'pressed' ? PRESS_MS : BREAK_MS);
    const scale = mark.kind === 'pressed' ? 0.7 + 0.3 * easeInOut(t) : 1 - easeInOut(t);
    if (mark.kind === 'breaking' && t >= 1) {
      mark = { kind: 'none' };
      impression.visible = false;
      return;
    }
    impression.visible = true;
    impression.scale.setScalar(scale);
  };

  return {
    id: 'seal',
    root,
    label: () => (env.sealer.warm() ? 'Seal: send now' : 'Seal: send the letter'),
    activate: (now) => {
      const answer = env.sealer.press();
      if (answer.kind === 'ignore') return '';
      if (answer.kind === 'done') return answer.sentence;
      const running = motion.kind !== 'rest';
      skip();
      if (answer.kind === 'rock') {
        if (!running && !env.reducedMotion()) motion = { kind: 'rock', startedAt: now };
        sfx(env, root, 'seal-rock');
        return answer.sentence;
      }
      if (!running) thumped = false; // a second activation only ends the running stamp
      if (running || env.reducedMotion()) press(-Infinity);
      else motion = { kind: 'stamp', startedAt: now };
      glow = answer.warmUntil === null ? null : { from: Date.now(), until: answer.warmUntil };
      showMark(now);
      showGlow();
      return answer.sentence;
    },
    breakSeal: (now) => {
      glow = null;
      if (motion.kind === 'stamp') skip();
      if (mark.kind === 'pressed') mark = env.reducedMotion() ? { kind: 'none' } : { kind: 'breaking', at: now };
      showMark(now);
      showGlow();
    },
    update: (_dt, now) => {
      if (motion.kind === 'stamp') {
        const ms = now - motion.startedAt;
        if (ms < ARC_MS) {
          arc(ms / ARC_MS);
        } else if (ms < ARC_MS + PRESS_MS) {
          press(motion.startedAt + ARC_MS);
          arc(1);
          stamp.position.y -= PRESS_HOVER * Math.sin((Math.PI * (ms - ARC_MS)) / PRESS_MS);
        } else if (ms < 2 * ARC_MS + PRESS_MS) {
          arc(1 - (ms - ARC_MS - PRESS_MS) / ARC_MS);
        } else {
          skip();
        }
      } else if (motion.kind === 'rock') {
        const t = (now - motion.startedAt) / ROCK_MS;
        if (t >= 1) skip();
        else stamp.quaternion.copy(restQuaternion).premultiply(rock.setFromAxisAngle(zAxis, deg(6) * Math.sin(4 * Math.PI * t)));
      }
      showMark(now);
      showGlow();
    },
    skip,
  };
}

function createLetters(env: Env): DeskObject {
  const root = env.stage.letters;
  // the pile is rebuilt when an inbox arrives: tip whichever letter is on top now
  let top: { letter: THREE.Object3D; restY: number } | null = null;
  const swing = createSwell(env, [250, 500, 250], (amount) => {
    if (!top) return;
    top.letter.position.y = top.restY + 0.02 * amount;
    top.letter.rotation.x = deg(17) * amount; // the far edge lifts: the letter tips toward the viewer
    if (amount === 0) top = null;
  });
  return {
    id: 'letters',
    root,
    label: env.pile.label,
    activate: (now) => {
      swing.skip();
      env.ceremony.skip();
      const letter = root.children.at(-1);
      if (letter) {
        top = { letter, restY: letter.position.y };
        swing.start(now);
      }
      return env.pile.activate() ?? '';
    },
    update: (_dt, now) => {
      swing.update(now);
      env.ceremony.update(now);
    },
    skip: () => {
      swing.skip();
      env.ceremony.skip();
    },
    measure: env.ceremony.measure,
  };
}

const COFFER_CLOSE_MS = 800; // the lid's rise and hold

function createCoffer(env: Env): DeskObject {
  const root = env.stage.model.coffer;
  const lid = need(root, 'coffer_lid');
  const restX = lid.rotation.x;
  let swung = 0;
  const swing = createSwell(env, [300, 500, 300], (amount) => {
    swung = amount;
  });
  // the close sounds as the lid starts down, so it lands with the sound; or at once when skipped
  let closeAt: number | null = null;
  const close = () => {
    if (closeAt === null) return;
    closeAt = null;
    sfx(env, root, 'coffer-close');
  };
  const skip = () => {
    close();
    swing.skip();
  };
  return {
    id: 'coffer',
    root,
    label: env.boxes.kept.label,
    activate: (now) => {
      env.carry.skip();
      const { said, opened } = env.boxes.kept.activate();
      if (!opened) return said ?? '';
      if (closeAt !== null) skip();
      else if (env.reducedMotion()) sfx(env, root, 'coffer-close');
      else {
        sfx(env, root, 'coffer-open');
        closeAt = now + COFFER_CLOSE_MS;
        swing.start(now);
      }
      return said ?? '';
    },
    update: (_dt, now) => {
      if (closeAt !== null && now >= closeAt) close();
      swing.update(now);
      env.carry.update(now);
      lid.rotation.x = restX - deg(35) * Math.max(swung, env.carry.lid(now));
    },
    skip: () => {
      skip();
      env.carry.skip();
    },
  };
}

const FLARE_UP_MS = 120;
/** The coals' glow while a letter leans on the rim. */
const COALS_RAISED = 1.6;
const FLARE_DOWN_MS = 800;

function createBrazier(env: Env): DeskObject {
  const root = env.stage.model.brazier;
  const embers = (need(root, 'brazier_embers') as THREE.Mesh).material as THREE.MeshStandardMaterial;
  const glow = env.stage.emberGlow;
  let flare: Motion = REST;

  /** 0 at rest, 1 at the height of a flare. */
  const flareAmount = (now: number) => {
    if (flare.kind === 'rest') return 0;
    const ms = now - flare.startedAt;
    if (ms < FLARE_UP_MS) return easeInOut(ms / FLARE_UP_MS);
    if (ms < FLARE_UP_MS + FLARE_DOWN_MS) return 1 - easeInOut((ms - FLARE_UP_MS) / FLARE_DOWN_MS);
    flare = REST;
    return 0;
  };

  return {
    id: 'brazier',
    root,
    label: env.boxes.burned.label,
    // A flare is a glow, not a movement: it runs with reduced motion too.
    activate: (now) => {
      env.carry.skip();
      const { said, opened } = env.boxes.burned.activate();
      if (!opened) return said ?? '';
      flare = flare.kind === 'moving' ? REST : { kind: 'moving', startedAt: now };
      if (flare.kind === 'moving') sfx(env, root, 'brazier-flare');
      return said ?? '';
    },
    update: (_dt, now) => {
      // idle, the coals breathe within 8% of 1 over a few seconds; a letter at the rim raises them
      const s = now / 1000;
      const breath = 1 + 0.08 * (0.6 * Math.sin(s * 2.03) + 0.4 * Math.sin(s * 1.31 + 1));
      const carried = env.carry.coals(now);
      const f = Math.max(flareAmount(now), carried.flare);
      const c = carried.level;
      embers.emissiveIntensity = breath + (COALS_RAISED - breath) * c + 1.5 * f;
      glow.size = 0.22 + 0.06 * c + 0.1 * f;
      glow.opacity = 0.42 + 0.12 * c + 0.25 * f;
    },
    skip: () => {
      flare = REST;
      env.carry.skip();
    },
  };
}

/** The bell after `candle-out` when the candle burns down. */
const CANDLE_END_BELL_MS = 500;
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const CANDLE_INTENSITY = 0.42;
const CANDLE_GLOW = 0.5;
const CANDLE_FADE_PER_S = 1 / 0.25;
const STUB = 0.15; // what is left of a candle that has burned down

type Burn =
  | { readonly kind: 'out' }
  | { readonly kind: 'lit'; readonly startedAt: number; readonly endsAt: number; readonly timer: number };

function createCandle(env: Env): Candle {
  const { candleLight, candleGlow } = env.stage;
  const root = env.stage.model.candle;
  const wax = need(root, 'candle_wax');
  const top = need(root, 'candle_top');
  const flameMesh = need(root, 'candle_flame');
  const anchor = need(top, 'light');
  const height = wax.userData['height'];
  if (typeof height !== 'number') throw new Error('candle_wax has no userData.height');

  const flame = createFlame(0.001);
  let burn: Burn = { kind: 'out' };
  let shown = 0; // the light and glow, faded in and out
  let burntSecond = -1;
  /** It burned down while the window was hidden: said when the window shows. */
  let burntDownAt: number | null = null;

  /** Shortens the wax to `left` (0..1 of the candle) and brings the wick and flame down with it. */
  const setWax = (left: number) => {
    wax.scale.y = STUB + (1 - STUB) * left;
    top.position.y = wax.position.y + (height - 0.003) * wax.scale.y;
  };

  const putOut = () => {
    if (burn.kind === 'lit') clearTimeout(burn.timer);
    burn = { kind: 'out' };
    flameMesh.visible = false;
  };

  /** Burnt down: out, the bell, and the courier thinks again. A hidden page hears nothing. */
  const burnDown = () => {
    putOut();
    setWax(0);
    if (document.hidden) burntDownAt = Date.now();
    else {
      sfx(env, root, 'candle-out');
      window.setTimeout(() => sfx(env, root, 'candle-end'), CANDLE_END_BELL_MS);
      env.say('The candle has burned down.');
    }
    env.quietEnded();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || burntDownAt === null) return;
    env.say(`The candle burned down at ${clock.format(burntDownAt)}.`);
    burntDownAt = null;
  });

  const light = (lengthMs: number) => {
    putOut();
    const startedAt = Date.now();
    // the timer fires while the window is hidden and the render loop is stopped
    const timer = window.setTimeout(burnDown, lengthMs);
    burn = { kind: 'lit', startedAt, endsAt: startedAt + lengthMs, timer };
    burntSecond = -1;
    setWax(1);
    flameMesh.visible = true;
    sfx(env, root, 'candle-light');
  };

  return {
    id: 'candle',
    root,
    label: () => {
      if (burn.kind === 'out') return `Candle: quiet time, ${env.candleMinutes()} minutes`;
      const minutes = Math.ceil((burn.endsAt - Date.now()) / 60_000);
      return `Candle: ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`;
    },
    pressed: () => burn.kind === 'lit',
    activate: () => {
      if (burn.kind === 'lit') {
        putOut();
        sfx(env, root, 'candle-out');
        env.quietEnded();
        return 'The candle is out.';
      }
      const minutes = env.candleMinutes();
      light(minutes * 60_000);
      return `The candle is lit. ${minutes} minutes.`;
    },
    light,
    update: (dt, now) => {
      if (burn.kind === 'lit') {
        const ms = Date.now() - burn.startedAt;
        const second = Math.floor(ms / 1000);
        if (second !== burntSecond) {
          burntSecond = second;
          setWax(Math.max(0, 1 - ms / (burn.endsAt - burn.startedAt)));
        }
      }
      shown = approach(shown, burn.kind === 'lit' ? 1 : 0, CANDLE_FADE_PER_S * dt);
      if (shown === 0) {
        candleLight.intensity = 0;
        candleGlow.opacity = 0;
        return;
      }
      flame.update(dt, now);
      const level = flame.level();
      root.updateMatrixWorld();
      anchor.getWorldPosition(candleLight.position);
      candleGlow.position.copy(candleLight.position);
      candleLight.position.add(flame.offset);
      candleLight.intensity = CANDLE_INTENSITY * level * shown;
      candleGlow.opacity = CANDLE_GLOW * level * shown;
      flameMesh.scale.y = 1 + 0.3 * (level - 0.9);
    },
    skip: () => {
      shown = burn.kind === 'lit' ? 1 : 0;
    },
  };
}

const CUP_TIP_MS = 380;
const CUP_BOUNCE_MS = 260;
const CUP_ROCK_MS = 450;
/** The tea starts to run when the cup is this far over, and takes this long to cross the page. */
const TEA_RUNS_AT_MS = 200;
const TEA_RUN_MS = 1700;
const CUP_RISE_MS = 320;
/** Set right, the cup is filled again from here, over this long. */
const REFILL_AT_MS = 550;
const REFILL_MS = 700;
const REFILL_FROM = 0.03; // metres under its level, where the filling starts
const PAGE_DRIES_MS = 1400;
/** The tea's surface is hidden once the cup leans this far. */
const TEA_LEAVES_AT = deg(25);

/**
 * tipping: it falls and the tea runs, ending in lying. rising: it is set right and filled while the page
 * dries, ending in upright. `still`: with reduced motion the cup does not travel, and only the stain fades.
 */
type CupPose =
  | { readonly kind: 'upright' }
  | { readonly kind: 'rocking'; readonly startedAt: number }
  | { readonly kind: 'tipping'; readonly startedAt: number }
  | { readonly kind: 'lying' }
  | { readonly kind: 'rising'; readonly startedAt: number; readonly still: boolean };

function createCup(env: Env): CupObject {
  const root = env.stage.model.cup;
  const vessel = need(root, 'cup_vessel');
  const tea = need(root, 'cup_tea');
  const teaLevel = tea.position.y;
  env.stage.scene.updateMatrixWorld(true);
  const page = env.stage.textArea.getWorldPosition(new THREE.Vector3());
  const stain = createStain(need(env.stage.model.parchment, 'parchment_sheet') as THREE.Mesh, need(root, 'spill').getWorldPosition(new THREE.Vector3()), page);

  let pose: CupPose = { kind: 'upright' };

  /** The cup `angle` over, with tea at `filled` (0 none, 1 full), and the page as wet as told. */
  const show = (angle: number, filled: number, ran: number, wet: number) => {
    vessel.rotation.x = angle;
    tea.visible = filled > 0 && angle < TEA_LEAVES_AT;
    tea.position.y = teaLevel - REFILL_FROM * (1 - filled);
    stain.set(ran, wet);
  };
  const rest = () => (pose.kind === 'lying' ? show(deg(90), 0, 1, 1) : show(0, 1, 0, 0));
  const skip = () => {
    if (pose.kind === 'tipping') pose = { kind: 'lying' };
    else if (pose.kind !== 'lying') pose = { kind: 'upright' };
    rest();
  };

  return {
    id: 'cup',
    root,
    label: env.cup.label,
    full: () => pose.kind === 'upright' || pose.kind === 'rocking',
    activate: (now) => {
      // whoever holds the draft says what happened, and holds the sentence through the wait
      const answer = env.cup.press();
      if (answer.kind === 'ignore') return '';
      skip();
      if (answer.kind === 'rock') {
        if (!env.reducedMotion()) pose = { kind: 'rocking', startedAt: now };
        sfx(env, root, 'cup-rock');
      } else if (answer.kind === 'spill') {
        pose = env.reducedMotion() ? { kind: 'lying' } : { kind: 'tipping', startedAt: now };
        sfx(env, root, 'cup-spill');
        rest();
      } else {
        pose = { kind: 'rising', startedAt: now, still: env.reducedMotion() };
        sfx(env, root, 'cup-set');
      }
      return '';
    },
    settle: (now) => {
      if (pose.kind !== 'lying' && pose.kind !== 'tipping') return;
      pose = { kind: 'rising', startedAt: now, still: env.reducedMotion() };
      sfx(env, root, 'cup-set');
    },
    update: (_dt, now) => {
      if (pose.kind === 'upright' || pose.kind === 'lying') return;
      const ms = now - pose.startedAt;
      if (pose.kind === 'rocking') {
        const t = ms / CUP_ROCK_MS;
        if (t >= 1) skip();
        else show(deg(9) * Math.abs(Math.sin(2 * Math.PI * t)) * (1 - t), 1, 0, 0);
      } else if (pose.kind === 'tipping') {
        const ran = Math.min(1, Math.max(0, (ms - TEA_RUNS_AT_MS) / TEA_RUN_MS));
        // it falls faster and faster, lands, and rocks once on its belly
        const fall = Math.min(1, ms / CUP_TIP_MS);
        const u = (ms - CUP_TIP_MS) / CUP_BOUNCE_MS;
        const bounce = u > 0 && u < 1 ? deg(7) * Math.sin(Math.PI * u) * (1 - u) : 0;
        if (ran >= 1) skip();
        else show(deg(90) * fall * fall - bounce, 1, 1 - (1 - ran) ** 3, 1);
      } else {
        const up = pose.still ? 1 : easeInOut(Math.min(1, ms / CUP_RISE_MS));
        const filled = pose.still ? 1 : Math.min(1, Math.max(0, (ms - REFILL_AT_MS) / REFILL_MS));
        const wet = 1 - Math.min(1, ms / PAGE_DRIES_MS);
        if (wet <= 0 && filled >= 1) skip();
        else show(deg(90) * (1 - up), filled, 1, wet);
      }
    },
    skip,
  };
}
