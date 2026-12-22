// The ceremony of a delivery on the desk: the knock, the door, the cold light, the letters flying in
// over the left edge and landing on the pile. One state machine advanced in the frame loop. It only
// shows a delivery: the letters are in the inbox and the pile before it starts.
import * as THREE from 'three';
import type { Stage } from './scene';
import type { Carrier } from './courier';
import type { SoundName } from './sound';

/** The deliveries that move anything. `place` and `silent` rebuild the pile in place. */
export type Ceremonial = 'knock' | 'slip' | 'slide';

const DOOR_PAN = -0.6;
const DOOR_PEAK = 2.4;
/** From the first rap: the door opens in the tail of the knock. */
const DOOR_AT = 900;
const LIGHT_RISE_MS = 350;
const FIRST_FLIGHT_AT = { knock: 1150, slip: 0, slide: 0 } as const;
/** The pat, once however many letters fly, after the first flight starts. */
const LAY_AFTER_FLIGHT = 500;
const FLIGHT_MS = 650;
/** A leaflet slides in along the desk, under the door, and does not fly. */
const SLIDE_MS = 800;
/** How far to the left a slide starts. Further than a flight, so a leaflet stays behind the letter it comes after until that is down. */
const SLIDE_FROM = 0.5;
/** A slide clears the seals it passes over, and under another letter there is less room. */
const SLIDE_LIFT = 0.003;
const SLIDE_LIFT_UNDER = 0.001;
/** A letter that goes in under another is this much flatter on the way, or its seal comes up through the sheet above. */
const PRESS = 0.2;
const FLIGHT_GAP_MS = 180;
const LIGHT_HOLD_AFTER_MS = 300;
const LIGHT_FALL_MS = 900;
const SKIP_FALL_MS = 150;
/** A sound whose moment passed this long ago is dropped: a late sound is worse than none. */
const LATE_MS = 250;
const FLY_MAX = 3;
const deg = THREE.MathUtils.degToRad;

/**
 * One letter of the pile on its way in: it flies, or a leaflet slides. `from`: ms after the start.
 * `under`: something above its slot is there before it, so it comes in flat, at the height of its slot.
 */
type Mover = { readonly letter: THREE.Object3D; readonly slides: boolean; readonly under: boolean; readonly from: number };
type Run = {
  readonly kind: 'running';
  readonly manner: Ceremonial;
  readonly carrier: Carrier;
  readonly startedAt: number;
  /** The letters of the pile on their way in: letters first, then leaflets. */
  movers: readonly Mover[];
  /** The light, the draught and the flight are reduced to their times. */
  readonly still: boolean;
  door: boolean;
  lay: boolean;
  rustle: boolean;
};
type State =
  | { readonly kind: 'idle' }
  | Run
  /** Skipped or done: the door light falls from where it was. */
  | { readonly kind: 'fading'; readonly from: number; readonly startedAt: number; readonly ms: number };

export interface Ceremony {
  /**
   * Starts a delivery whose letters are already on the pile: of the top `flying` letters, three at
   * most come in, letters before leaflets. A running ceremony ends at its end state first.
   */
  readonly start: (manner: Ceremonial, carrier: Carrier, flying: number, now: number) => void;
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

  const slides = (letter: THREE.Object3D) => letter.userData['kind'] === 'leaflet';
  /**
   * When each comes in: letters fly first, the leaflets slide after them, 180 ms apart. Of each kind the
   * lowest in the pile comes first, so the next one lands on it and not through it.
   */
  const schedule = (manner: Ceremonial, flying: readonly THREE.Object3D[]): Mover[] => {
    const inPile = letters.children.filter((l) => flying.includes(l));
    const order = [...inPile.filter((l) => !slides(l)), ...inPile.filter(slides)];
    return order.map((letter, i) => ({
      letter,
      slides: slides(letter),
      under: letters.children.slice(letters.children.indexOf(letter) + 1).some((above) => !order.includes(above, i)),
      from: FIRST_FLIGHT_AT[manner] + i * FLIGHT_GAP_MS,
    }));
  };
  const startOf = (run: Run, m: Mover) => (run.still ? FIRST_FLIGHT_AT[run.manner] : m.from);
  /** When the last letter is home. With reduced motion every letter is home at the first one's start. */
  const homeAt = (run: Run) =>
    run.movers.reduce<number>((t, m) => Math.max(t, startOf(run, m) + (run.still ? 0 : m.slides ? SLIDE_MS : FLIGHT_MS)), FIRST_FLIGHT_AT[run.manner]);
  const lightAt = (run: Run, t: number) => {
    if (run.manner !== 'knock') return 0;
    const fallAt = homeAt(run) + LIGHT_HOLD_AFTER_MS;
    if (t < DOOR_AT) return 0;
    if (t < fallAt) return DOOR_PEAK * smooth(clamp01((t - DOOR_AT) / LIGHT_RISE_MS));
    return DOOR_PEAK * (1 - smooth(clamp01((t - fallAt) / LIGHT_FALL_MS)));
  };
  const endsAt = (run: Run) => homeAt(run) + (run.manner === 'knock' ? LIGHT_HOLD_AFTER_MS + LIGHT_FALL_MS : 0);
  const flies = (run: Run) => run.movers.some((m) => !m.slides);
  const firstSlide = (run: Run) => run.movers.find((m) => m.slides);

  /** Puts a letter of the pile in its slot, or on its way there at `t` (0 to 1) of its flight or slide. */
  const place = ({ letter, slides, under }: Mover, t: number) => {
    const k = letters.children.indexOf(letter);
    if (k < 0) return; // the pile was rebuilt under the flight
    const slot = stage.pileSlot(k);
    const e = 1 - (1 - t) ** 3;
    const held = 1 - t ** 4; // kept until the last moment, when nothing passes over a seal any more
    if (slides) {
      letter.position.set(slot.position.x - SLIDE_FROM * (1 - e), slot.position.y + (under ? SLIDE_LIFT_UNDER : SLIDE_LIFT) * held, slot.position.z + 0.05 * (1 - e));
      letter.rotation.set(0, slot.rotY - deg(25) * (1 - e), 0);
      return;
    }
    letter.scale.y = under ? 1 - PRESS * held : 1;
    letter.position.set(slot.position.x - 0.3 * (1 - e), slot.position.y + (under ? 0 : 0.05 * (1 - t) ** 2), slot.position.z + 0.03 * (1 - e));
    letter.rotation.set(0, slot.rotY - deg(40) * (1 - e), under ? 0 : -deg(14) * (1 - e));
  };

  const land = (run: Run) => {
    for (const m of run.movers) {
      m.letter.visible = true;
      place(m, 1);
    }
    letters.updateMatrixWorld(true);
  };

  /** The end state, from wherever the run is: a landing not yet heard sounds, a door that has not is dropped. */
  const finish = (run: Run, fallMs: number) => {
    land(run);
    stage.calm();
    if (!run.lay && flies(run)) play('letter-lay', pilePan());
    if (!run.rustle && firstSlide(run)) play('leaflet', DOOR_PAN);
    state = doorLight.intensity > 0 ? { kind: 'fading', from: doorLight.intensity, startedAt: performance.now(), ms: fallMs } : { kind: 'idle' };
  };

  /** Of the top `n` letters, three at most, letters before leaflets; hidden until their own start. */
  const takeOff = (n: number) => {
    const top = letters.children.slice(letters.children.length - Math.min(n, letters.children.length)).reverse();
    const flying = [...top.filter((l) => !slides(l)), ...top.filter(slides)].slice(0, FLY_MAX);
    for (const letter of flying) letter.visible = false;
    return flying;
  };

  return {
    start: (manner, carrier, flying, now) => {
      if (state.kind === 'running') finish(state, SKIP_FALL_MS);
      const movers = schedule(manner, takeOff(flying));
      state = { kind: 'running', manner, carrier, startedAt: now, movers, still: reducedMotion(), door: false, lay: false, rustle: false };
      if (manner === 'knock') play(carrier === 'messenger' ? 'knock-ring' : 'knock', DOOR_PAN);
    },
    join: (flying, now) => {
      if (state.kind !== 'running' || state.manner !== 'knock' || now - state.startedAt >= FIRST_FLIGHT_AT.knock) return false;
      // the pile was rebuilt with the new letters on top: those that fly are the top ones again
      for (const { letter } of state.movers) letter.visible = true;
      state.movers = schedule(state.manner, takeOff(state.movers.length + flying));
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
      if (!run.lay && flies(run) && t >= layAt) {
        run.lay = true;
        if (t - layAt < LATE_MS) play('letter-lay', pilePan());
      }
      const slide = firstSlide(run);
      if (!run.rustle && slide && t >= startOf(run, slide)) {
        run.rustle = true;
        if (t - startOf(run, slide) < LATE_MS) play('leaflet', DOOR_PAN);
      }
      for (const m of run.movers) {
        const from = startOf(run, m);
        if (t < from) continue;
        m.letter.visible = true;
        place(m, run.still ? 1 : clamp01((t - from) / (m.slides ? SLIDE_MS : FLIGHT_MS)));
      }
      doorLight.intensity = lightAt(run, t);
      if (t >= endsAt(run)) {
        land(run);
        doorLight.intensity = 0;
        state = { kind: 'idle' };
      }
    },
    measure: (box) => {
      if (state.kind !== 'running') return box.setFromObject(letters);
      const poses = state.movers.map(({ letter: l }) => [l.position.clone(), l.rotation.clone(), l.scale.y] as const);
      for (const m of state.movers) place(m, 1);
      letters.updateMatrixWorld(true);
      box.setFromObject(letters);
      state.movers.forEach(({ letter: l }, i) => {
        l.position.copy(poses[i]![0]);
        l.rotation.copy(poses[i]![1]);
        l.scale.y = poses[i]![2];
      });
      letters.updateMatrixWorld(true);
      return box;
    },
  };
}
