import * as THREE from 'three';
import { ease, QUILL_FOLLOW } from './ease';
import type { Caret } from './editor';

const IDLE_MS = 2000;
const DIP_EVERY = 40; // characters
const DIP_PAUSE_MS = 350;
const DIP_HOLD_MS = 180;
const ARRIVED = 0.002; // metres

const LEAN_WRITING = THREE.MathUtils.degToRad(45);
const LEAN_INKWELL = THREE.MathUtils.degToRad(20);
const INKWELL_REACH = 0.07; // horizontal distance at which the lean starts easing upright
const JITTER_LEAN = THREE.MathUtils.degToRad(3);
const JITTER_TURN = THREE.MathUtils.degToRad(5);
const BOB = 0.003;

/**
 * follow: nib on the caret. dip: a quick trip to the ink after a run of writing.
 * rest: idle, nib in the inkwell.
 */
type Mode =
  | { readonly kind: 'follow' }
  | { readonly kind: 'dip'; readonly arrivedAt: number | null }
  | { readonly kind: 'rest' };

const EASE: Record<Mode['kind'], number> = { follow: QUILL_FOLLOW, dip: 0.2, rest: 0.08 };

export interface Quill {
  /** An input landed in the editor: `chars` characters were written. */
  readonly stroke: (chars: number, now: number) => void;
  /** Any key went down in the editor. */
  readonly key: (now: number) => void;
  readonly update: (dt: number, now: number, caret: Caret) => void;
  readonly mode: () => Mode['kind'];
}

export function createQuill(
  quill: THREE.Object3D,
  dip: THREE.Vector3,
  camera: THREE.Camera,
  /** The nib reached the ink on a quick dip (not on going to rest). */
  onDip: () => void,
): Quill {
  const nib = dip.clone();
  let mode: Mode = { kind: 'rest' };
  let written = 0;
  let keyAt = -Infinity;
  let side = 1; // +1 leans right for left-to-right text, -1 leans left for right-to-left
  let lean = 0;
  let turn = 0;
  let bob = 0;

  const goal = new THREE.Vector3();
  const shaft = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const xAxis = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  const horizontal = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

  const nextMode = (now: number, caret: Caret): Mode => {
    if (!caret.point || now - caret.movedAt > IDLE_MS) return { kind: 'rest' };
    if (mode.kind === 'dip') {
      if (mode.arrivedAt === null) return nib.distanceTo(dip) < ARRIVED ? { kind: 'dip', arrivedAt: now } : mode;
      if (now - mode.arrivedAt < DIP_HOLD_MS) return mode;
      written = 0;
      return { kind: 'follow' };
    }
    if (written >= DIP_EVERY && now - keyAt > DIP_PAUSE_MS) return { kind: 'dip', arrivedAt: null };
    return { kind: 'follow' };
  };

  return {
    mode: () => mode.kind,
    stroke: (chars, now) => {
      written += chars;
      keyAt = now;
      lean = (Math.random() * 2 - 1) * JITTER_LEAN;
      turn = (Math.random() * 2 - 1) * JITTER_TURN;
      bob = BOB;
      if (mode.kind === 'dip') mode = { kind: 'follow' };
    },
    key: (now) => {
      keyAt = now;
      if (mode.kind === 'dip') mode = { kind: 'follow' };
    },
    update: (dt, now, caret) => {
      const next = nextMode(now, caret);
      if (next.kind === 'rest' && mode.kind !== 'rest') written = 0;
      if (next.kind === 'dip' && next.arrivedAt !== null && mode.kind === 'dip' && mode.arrivedAt === null) onDip();
      mode = next;

      // travel: the nib rises with its distance from the target, so it arcs over the inkwell rim
      const target = mode.kind === 'follow' && caret.point ? caret.point : dip;
      goal.copy(target);
      goal.y += Math.min(0.08, 1.5 * horizontal(nib, target)) + bob;
      nib.lerp(goal, ease(EASE[mode.kind], dt));

      const fade = Math.exp(-dt / 0.12);
      lean *= fade;
      turn *= fade;
      bob *= Math.exp(-dt / 0.08);
      side += ((caret.rtl ? -1 : 1) - side) * ease(0.12, dt);

      // pose: lean away from what was just written and a little away from the viewer; upright at the ink
      const nearInk = THREE.MathUtils.smoothstep(1 - horizontal(nib, dip) / INKWELL_REACH, 0, 1);
      const tilt = THREE.MathUtils.lerp(LEAN_WRITING, LEAN_INKWELL, nearInk) + lean;
      const heading = Math.atan2(-0.29, 0.64 * side) + turn;
      shaft.set(Math.cos(heading) * Math.sin(tilt), Math.cos(tilt), Math.sin(heading) * Math.sin(tilt));

      // spin about the shaft so the vane faces the camera
      toCam.subVectors(camera.position, nib);
      toCam.addScaledVector(shaft, -toCam.dot(shaft)).normalize();
      xAxis.crossVectors(shaft, toCam);
      quill.quaternion.setFromRotationMatrix(basis.makeBasis(xAxis, shaft, toCam));
      quill.position.copy(nib);
    },
  };
}
