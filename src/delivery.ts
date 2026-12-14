// The ceremony of a delivery on the desk: the knock, the door, the cold light, the letters flying in
// over the left edge and landing on the pile. One state machine advanced in the frame loop. It only
// shows a delivery: the letters are in the inbox and the pile before it starts.
import * as THREE from 'three';
import type { Stage } from './scene';
import type { SoundName } from './sound';

/** The two deliveries that move anything. `place` and `silent` rebuild the pile in place. */
export type Ceremonial = 'knock' | 'slip';

const DOOR_PAN = -0.6;
const DOOR_PEAK = 1.6;
/** From the first rap: the door opens in the tail of the knock. */
const DOOR_AT = 900;
const LIGHT_RISE_MS = 350;
const FIRST_FLIGHT_AT = { knock: 1150, slip: 0 } as const;
/** The pat, once however many letters fly, after the first flight starts. */
const LAY_AFTER_FLIGHT = 500;
const FLIGHT_MS = 650;
const FLIGHT_GAP_MS = 180;
const LIGHT_HOLD_AFTER_MS = 300;
const LIGHT_FALL_MS = 900;
const SKIP_FALL_MS = 150;
/** A sound whose moment passed this long ago is dropped: a late sound is worse than none. */
const LATE_MS = 250;
const FLY_MAX = 3;
const deg = THREE.MathUtils.degToRad;

type Run = {
  readonly kind: 'running';
  readonly manner: Ceremonial;
  readonly startedAt: number;
  /** The letters of the pile that fly, bottom first. */
  flying: readonly THREE.Object3D[];
  /** The light, the draught and the flight are reduced to their times. */
  readonly still: boolean;
  door: boolean;
  lay: boolean;
};
type State =
  | { readonly kind: 'idle' }
  | Run
  /** Skipped or done: the door light falls from where it was. */
  | { readonly kind: 'fading'; readonly from: number; readonly startedAt: number; readonly ms: number };

export interface Ceremony {
  /**
   * Starts a delivery whose letters are already on the pile: the top `flying` letters fly in.
   * A running ceremony ends at its end state first.
   */
  readonly start: (manner: Ceremonial, flying: number, now: number) => void;
  /**
   * More letters, delivered while a knock has not yet sent its first letter in, join its flight:
   * the letters of one `mail:knock -- 3` reach the page in two announcements. False when nothing runs that can take them.
   */
  readonly join: (flying: number, now: number) => boolean;
  /** Ends the ceremony at its end state: every letter in its slot, the light falling over 150 ms, no draught. */
  readonly skip: () => void;
  readonly update: (now: number) => void;
  /** The pile's box with every letter in its slot, so the button does not follow a letter in the air. */
  readonly measure: (box: THREE.Box3) => THREE.Box3;
  readonly state: () => { kind: State['kind']; manner: Ceremonial | null };
}

export interface CeremonyEnv {
  readonly stage: Stage;
  readonly play: (name: SoundName, pan?: number) => void;
  readonly pilePan: () => number;
  readonly reducedMotion: () => boolean;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export function createCeremony({ stage, play, pilePan, reducedMotion }: CeremonyEnv): Ceremony {
  const { letters, doorLight } = stage;
  let state: State = { kind: 'idle' };

  const flightStart = (run: Run, i: number) => FIRST_FLIGHT_AT[run.manner] + i * FLIGHT_GAP_MS;
  /** When the last letter is home. With reduced motion every letter is home at the first flight's start. */
  const homeAt = (run: Run) => (run.still ? FIRST_FLIGHT_AT[run.manner] : flightStart(run, run.flying.length - 1) + FLIGHT_MS);
  const lightAt = (run: Run, t: number) => {
    if (run.manner !== 'knock') return 0;
    const fallAt = homeAt(run) + LIGHT_HOLD_AFTER_MS;
    if (t < DOOR_AT) return 0;
    if (t < fallAt) return DOOR_PEAK * smooth(clamp01((t - DOOR_AT) / LIGHT_RISE_MS));
    return DOOR_PEAK * (1 - smooth(clamp01((t - fallAt) / LIGHT_FALL_MS)));
  };
  const endsAt = (run: Run) => homeAt(run) + (run.manner === 'knock' ? LIGHT_HOLD_AFTER_MS + LIGHT_FALL_MS : 0);

  /** Puts letter k of the pile in its slot, or on its way there at `t` (0 to 1) of its flight. */
  const place = (letter: THREE.Object3D, t: number) => {
    const k = letters.children.indexOf(letter);
    if (k < 0) return; // the pile was rebuilt under the flight
    const slot = stage.pileSlot(k);
    const e = 1 - (1 - t) ** 3;
    letter.position.set(slot.position.x - 0.3 * (1 - e), slot.position.y + 0.05 * (1 - t) ** 2, slot.position.z + 0.03 * (1 - e));
    letter.rotation.set(0, slot.rotY - deg(40) * (1 - e), -deg(14) * (1 - e));
  };

  const land = (run: Run) => {
    for (const letter of run.flying) {
      letter.visible = true;
      place(letter, 1);
    }
    letters.updateMatrixWorld(true);
  };

  /** The end state, from wherever the run is: the pat that has not sounded sounds, a door that has not is dropped. */
  const finish = (run: Run, fallMs: number) => {
    land(run);
    stage.calm();
    if (!run.lay) play('letter-lay', pilePan());
    state = doorLight.intensity > 0 ? { kind: 'fading', from: doorLight.intensity, startedAt: performance.now(), ms: fallMs } : { kind: 'idle' };
  };

  /** The top `n` letters of the pile, hidden until their own start. */
  const takeOff = (n: number) => {
    const flying = letters.children.slice(letters.children.length - Math.min(FLY_MAX, n, letters.children.length));
    for (const letter of flying) letter.visible = false;
    return flying;
  };

  return {
    start: (manner, flying, now) => {
      if (state.kind === 'running') finish(state, SKIP_FALL_MS);
      state = { kind: 'running', manner, startedAt: now, flying: takeOff(flying), still: reducedMotion(), door: false, lay: false };
      if (manner === 'knock') play('knock', DOOR_PAN);
    },
    join: (flying, now) => {
      if (state.kind !== 'running' || state.manner !== 'knock' || now - state.startedAt >= FIRST_FLIGHT_AT.knock) return false;
      // the pile was rebuilt with the new letters on top: those that fly are the top ones again
      for (const letter of state.flying) letter.visible = true;
      state.flying = takeOff(state.flying.length + flying);
      return true;
    },
    skip: () => {
      if (state.kind === 'running') finish(state, SKIP_FALL_MS);
      else if (state.kind === 'fading') {
        const { from, startedAt, ms } = state;
        const left = from * (1 - clamp01((performance.now() - startedAt) / ms));
        state = { kind: 'fading', from: left, startedAt: performance.now(), ms: Math.min(ms, SKIP_FALL_MS) };
      }
    },
    update: (now) => {
      if (state.kind === 'idle') return;
      if (state.kind === 'fading') {
        const t = clamp01((now - state.startedAt) / state.ms);
        doorLight.intensity = state.from * (1 - t);
        if (t >= 1) state = { kind: 'idle' };
        return;
      }
      const run = state;
      const t = now - run.startedAt;
      if (run.manner === 'knock' && !run.door && t >= DOOR_AT) {
        run.door = true;
        if (t - DOOR_AT < LATE_MS) play('door', DOOR_PAN);
        if (!run.still) stage.draught(run.startedAt + DOOR_AT);
      }
      const layAt = FIRST_FLIGHT_AT[run.manner] + (run.still && run.manner === 'knock' ? 0 : LAY_AFTER_FLIGHT);
      if (!run.lay && t >= layAt) {
        run.lay = true;
        if (t - layAt < LATE_MS) play('letter-lay', pilePan());
      }
      run.flying.forEach((letter, i) => {
        const from = run.still ? FIRST_FLIGHT_AT[run.manner] : flightStart(run, i);
        if (t < from) return;
        letter.visible = true;
        place(letter, run.still ? 1 : clamp01((t - from) / FLIGHT_MS));
      });
      doorLight.intensity = lightAt(run, t);
      if (t >= endsAt(run)) {
        land(run);
        doorLight.intensity = 0;
        state = { kind: 'idle' };
      }
    },
    measure: (box) => {
      if (state.kind !== 'running') return box.setFromObject(letters);
      const poses = state.flying.map((l) => [l.position.clone(), l.rotation.clone()] as const);
      for (const letter of state.flying) place(letter, 1);
      letters.updateMatrixWorld(true);
      box.setFromObject(letters);
      state.flying.forEach((l, i) => {
        l.position.copy(poses[i]![0]);
        l.rotation.copy(poses[i]![1]);
      });
      letters.updateMatrixWorld(true);
      return box;
    },
    state: () => ({ kind: state.kind, manner: state.kind === 'running' ? state.manner : null }),
  };
}
