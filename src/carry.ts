// The letter carried between the pile, the coffer and the brazier, and the two timelines around it:
// the coffer's lid and the brazier's coals. It only shows a move: the lists on the page have changed
// before it starts. Advanced in the frame loop; nothing waits for it.
import * as THREE from 'three';
import { BURN_MS, BURN_TAG, createBurnLetter } from './burn';
import type { Particles } from './particles';
import { need, type Stage } from './scene';
import type { Box } from './shared/ipc';
import type { SoundName } from './sound';

const deg = THREE.MathUtils.degToRad;
const FLIGHT_MS = 550;
const BACK_MS = 450;
const LID_MS = 300;
const COALS_RISE_MS = 400;
const COALS_FALL_MS = { back: 800, burnt: 1200 } as const;
const TIP_MS = 300;
/** The fire's light on the coals: up at once, then steady while the sheet burns, then down. */
const FIRE = { upMs: 120, steady: 0.55, steadyMs: 1500, downMs: 900 } as const;
/** Between the pile and the brazier the letter bends round the lamp through here (world). */
const ROUND_THE_LAMP = new THREE.Vector3(-0.175, 0.12, 0.02);
/** To or from the coffer it crosses the page this high. */
const OVER_THE_PAGE = 0.1;
/** Over the page the letter is drawn above the text. */
const PAGE_HALF_WIDTH = 0.19;

type Place = Box;
interface Pose {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
}
/** A value going from `from` to `to` over `ms` from `at`. */
interface Tween {
  readonly from: number;
  readonly to: number;
  readonly at: number;
  readonly ms: number;
}
/** A sound due at `at`: played when its moment comes, or at a skip. */
interface Cue {
  readonly at: number;
  readonly name: SoundName;
  readonly where: 'coffer' | 'brazier' | 'pile';
}
interface Flight {
  readonly from: Pose;
  readonly to: Pose;
  readonly through: THREE.Vector3;
  readonly at: number;
  readonly ms: number;
  /** What happens when it lands: the letter rests, or is taken off the desk. */
  readonly then: 'rest' | 'gone';
}
interface Burn {
  readonly at: number;
  /** The sheet lies on the coals and its flames and ash are on their way. */
  readonly caught: boolean;
}

export interface Carry {
  /** A letter leaves `from` for the coffer or the brazier and waits there. */
  readonly hold: (from: Place, to: 'kept' | 'burned', now: number) => void;
  /** The wait is over: the coffer shuts on it, or it burns. */
  readonly commit: (to: 'kept' | 'burned', now: number) => void;
  /** Taken back: it flies from where it waits back to `from`. */
  readonly back: (from: Place, to: 'kept' | 'burned', now: number) => void;
  /** A kept or burned letter put back on the pile: from its object to the pile. */
  readonly putBack: (from: 'kept' | 'burned', now: number) => void;
  /** Off the desk at once, with no animation: the move failed. */
  readonly drop: () => void;
  /** Ends the running animation at its end state. A held letter stays where it waits. */
  readonly skip: () => void;
  readonly update: (now: number) => void;
  /** How far the carry holds the coffer's lid open, 0..1. */
  readonly lid: (now: number) => number;
  /** How far the coals are raised for a letter at the rim, 0..1, and a flare when one burns, 0..1. */
  readonly coals: (now: number) => { readonly level: number; readonly flare: number };
  /** True while a letter is on the desk. */
  readonly busy: () => boolean;
}

export interface CarryEnv {
  readonly stage: Stage;
  readonly particles: Particles;
  readonly play: (name: SoundName, where: 'coffer' | 'brazier' | 'pile') => void;
  readonly reducedMotion: () => boolean;
}

const ease = (t: number) => 1 - (1 - t) ** 3;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const valueAt = (t: Tween | null, now: number, rest = 0) => (t ? t.from + (t.to - t.from) * smooth(clamp01((now - t.at) / t.ms)) : rest);

export function createCarry({ stage, particles, play, reducedMotion }: CarryEnv): Carry {
  const coffer = stage.model.coffer;
  const brazier = stage.model.brazier;
  const embers = need(brazier, 'embers');

  // one letter, cut and compiled now, shown whenever a letter is carried
  const burning = createBurnLetter(stage.newLetter(), stage.renderer, stage.scene, stage.camera);
  let letter: THREE.Object3D | null = null;
  let flight: Flight | null = null;
  let burn: Burn | null = null;
  let lid: Tween | null = null;
  let coals: Tween | null = null;
  let flareAt = -Infinity;
  let cues: Cue[] = [];

  /** Where a letter rests in each place, in world space. */
  const poseOf = (place: Place): Pose => {
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const local = new THREE.Object3D();
    if (place === 'inbox') {
      const slot = stage.pileSlot(Math.min(stage.letters.children.length, 4));
      local.position.copy(slot.position).add(new THREE.Vector3(0, 0.0042, 0));
      local.rotation.set(0, slot.rotY, 0);
      stage.letters.add(local);
    } else if (place === 'kept') {
      local.position.set(0, 0.034, 0.004);
      local.rotation.set(deg(-9), deg(6), 0);
      coffer.add(local);
    } else {
      // steep, so that the seal stands above the "Back to writing" tab, which crosses the letter's blank foot
      local.position.set(0.005, 0.038, 0.062);
      local.rotation.set(deg(74), deg(-12), 0, 'YXZ');
      brazier.add(local);
    }
    local.updateMatrixWorld(true);
    local.getWorldPosition(position);
    local.getWorldQuaternion(quaternion);
    local.removeFromParent();
    return { position, quaternion };
  };

  const through = (a: Place, b: Place, from: Pose, to: Pose): THREE.Vector3 => {
    if ((a === 'inbox' && b === 'burned') || (a === 'burned' && b === 'inbox')) return ROUND_THE_LAMP.clone();
    const mid = from.position.clone().lerp(to.position, 0.5);
    // a quadratic curve peaks half way to its control point: this puts the peak at OVER_THE_PAGE
    mid.y = 2 * OVER_THE_PAGE - (from.position.y + to.position.y) / 2;
    return mid;
  };

  const ensureLetter = () => {
    if (letter) return letter;
    stage.scene.add(burning.object);
    letter = burning.object;
    return letter;
  };

  const remove = () => {
    if (!letter) return;
    letter.removeFromParent();
    burning.burnt(-1);
    letter.traverse((o) => {
      o.castShadow = o instanceof THREE.Mesh;
    });
    letter = null;
    flight = null;
    burn = null;
  };

  const put = (pose: Pose) => {
    if (!letter) return;
    letter.position.copy(pose.position);
    letter.quaternion.copy(pose.quaternion);
    letter.scale.setScalar(1);
    stage.aboveText(letter, false);
  };

  const fly = (from: Place, to: Place, now: number, ms: number, then: Flight['then']) => {
    const made = ensureLetter();
    const a = flight && letter ? { position: made.position.clone(), quaternion: made.quaternion.clone() } : poseOf(from);
    const b = poseOf(to);
    if (reducedMotion()) {
      flight = null;
      if (then === 'gone') remove();
      else put(b);
      return;
    }
    flight = { from: a, to: b, through: through(from, to, a, b), at: now, ms, then };
    put(a);
  };

  const cue = (at: number, name: SoundName, where: Cue['where']) => {
    cues.push({ at, name, where });
  };

  /** Moves the letter along its flight; true while it is still in the air. */
  const advance = (now: number) => {
    if (!flight || !letter) return;
    const t = clamp01((now - flight.at) / flight.ms);
    const e = ease(t);
    const { from, to, through: c } = flight;
    // a quadratic Bezier from `from` through the pull of `c` to `to`
    const u = 1 - e;
    letter.position.set(
      u * u * from.position.x + 2 * u * e * c.x + e * e * to.position.x,
      u * u * from.position.y + 2 * u * e * c.y + e * e * to.position.y,
      u * u * from.position.z + 2 * u * e * c.z + e * e * to.position.z,
    );
    letter.quaternion.slerpQuaternions(from.quaternion, to.quaternion, e);
    stage.aboveText(letter, Math.abs(letter.position.x) < PAGE_HALF_WIDTH && t < 1);
    if (t < 1) return;
    const then = flight.then;
    flight = null;
    if (then === 'gone') remove();
    else put(to);
  };

  const burnStep = (now: number) => {
    if (!burn || !letter) return;
    const ms = now - burn.at;
    const rim = poseOf('burned');
    const coalsAt = embers.getWorldPosition(new THREE.Vector3());
    if (ms < TIP_MS) {
      const e = smooth(ms / TIP_MS);
      letter.position.copy(rim.position).lerp(coalsAt, e);
      letter.quaternion.copy(rim.quaternion).slerp(new THREE.Quaternion(), e);
      return;
    }
    letter.position.copy(coalsAt);
    letter.quaternion.identity();
    if (!burn.caught) {
      burn = { ...burn, caught: true };
      // the holes the fire eats are not in the shadow map, so the sheet stops casting as it catches
      letter.traverse((o) => {
        o.castShadow = false;
      });
      burning.smoke(particles, coalsAt, burn.at + TIP_MS);
    }
    burning.burnt((ms - TIP_MS) / 1000);
    if (ms - TIP_MS >= BURN_MS) remove();
  };

  const playDue = (now: number, all = false) => {
    const due = cues.filter((c) => all || c.at <= now);
    cues = cues.filter((c) => !due.includes(c));
    for (const c of due) play(c.name, c.where);
  };

  const skip = () => {
    const now = performance.now();
    playDue(now, true);
    if (flight) {
      const { then, to } = flight;
      flight = null;
      if (then === 'gone') remove();
      else put(to);
    }
    if (burn) {
      particles.clear(BURN_TAG);
      remove();
      // the fire is out: its light on the coals goes down from here
      flareAt = Math.min(flareAt, now - FIRE.steadyMs);
    }
    if (lid) lid = { ...lid, at: now - lid.ms };
    if (coals) coals = { ...coals, at: now - coals.ms };
  };

  return {
    hold: (from, to, now) => {
      skip();
      remove();
      if (to === 'kept') {
        play('coffer-open', 'coffer');
        lid = reducedMotion() ? { from: 1, to: 1, at: now, ms: 1 } : { from: valueAt(lid, now), to: 1, at: now, ms: LID_MS };
        cue(now + FLIGHT_MS, 'letter-lay', 'coffer');
      } else {
        cue(now + FLIGHT_MS, 'brazier-flare', 'brazier');
        coals = { from: valueAt(coals, now), to: 1, at: now + FLIGHT_MS, ms: COALS_RISE_MS };
      }
      fly(from, to, now, FLIGHT_MS, 'rest');
    },
    commit: (to, now) => {
      skip();
      if (to === 'kept') {
        play('coffer-close', 'coffer');
        if (reducedMotion()) {
          lid = null;
          remove();
        } else {
          lid = { from: valueAt(lid, now), to: 0, at: now, ms: LID_MS };
          // taken away when the lid is shut
          const shut = letter;
          window.setTimeout(() => {
            if (letter === shut) remove();
          }, LID_MS);
        }
        return;
      }
      play('brazier-burn', 'brazier');
      flareAt = now;
      coals = { from: valueAt(coals, now, 0), to: 0, at: now, ms: COALS_FALL_MS.burnt };
      if (reducedMotion() || !letter) remove();
      else burn = { at: now, caught: false };
    },
    back: (from, to, now) => {
      skip();
      play('letter-pick', to === 'kept' ? 'coffer' : 'brazier');
      if (to === 'kept') {
        if (reducedMotion()) {
          lid = null;
          play('coffer-close', 'coffer');
        } else {
          lid = { from: 1, to: 0, at: now + BACK_MS, ms: LID_MS };
          cue(now + BACK_MS, 'coffer-close', 'coffer');
        }
      } else coals = { from: valueAt(coals, now), to: 0, at: now, ms: COALS_FALL_MS.back };
      if (!letter) return;
      fly(to, from, now, BACK_MS, 'gone');
    },
    putBack: (from, now) => {
      skip();
      remove();
      play('letter-pick', from === 'kept' ? 'coffer' : 'brazier');
      if (from === 'kept' && !reducedMotion()) {
        lid = { from: 0, to: 1, at: now, ms: LID_MS / 2 };
        // the lid is open as the letter leaves, and shuts behind it
        window.setTimeout(() => {
          lid = { from: 1, to: 0, at: performance.now(), ms: LID_MS };
          play('coffer-close', 'coffer');
        }, FLIGHT_MS);
      } else if (from === 'kept') play('coffer-close', 'coffer');
      fly(from, 'inbox', now, FLIGHT_MS, 'gone');
    },
    drop: () => {
      cues = [];
      if (burn) particles.clear(BURN_TAG);
      remove();
      lid = null;
      coals = null;
    },
    skip,
    update: (now) => {
      playDue(now);
      advance(now);
      burnStep(now);
    },
    lid: (now) => valueAt(lid, now),
    coals: (now) => {
      const ms = now - flareAt;
      const { upMs, steady, steadyMs, downMs } = FIRE;
      const flare =
        ms < 0 || !Number.isFinite(ms)
          ? 0
          : ms < upMs
            ? smooth(ms / upMs)
            : ms < steadyMs
              ? steady + (1 - steady) * (1 - smooth(clamp01((ms - upMs) / 500)))
              : steady * (1 - smooth(clamp01((ms - steadyMs) / downMs)));
      return { level: valueAt(coals, now), flare };
    },
    busy: () => letter !== null,
  };
}
