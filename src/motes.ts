// The small things in the air over the desk: heat and dust at the lamp and steam over the cup, always, and
// something of its own from each desk object while it is hot. All of it is specks in the one particle pool. With reduced motion
// there are none.
import * as THREE from 'three';
import type { DeskObjectId } from './objects';
import type { Particles, Speck } from './particles';
import { need, type Stage } from './scene';

export interface Motes {
  /** `hot` is the desk object under the pointer or the keyboard focus. */
  readonly update: (dt: number, now: number, hot: DeskObjectId | null) => void;
}

export interface MotesEnv {
  readonly stage: Stage;
  readonly particles: Particles;
  readonly reducedMotion: () => boolean;
  readonly candleLit: () => boolean;
  /** Tea stands in the cup: steam rises from it. */
  readonly cupFull: () => boolean;
}

type Triple = [number, number, number];
/** What one emitter sends up: `rate` specks a second, and `burst` at once when it starts. */
interface Source {
  readonly rate: number;
  readonly burst: number;
  readonly speck: (now: number) => Speck;
}

const rand = (from: number, to: number) => from + Math.random() * (to - from);
const color = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const HEAT = [color(1, 0.7, 0.35), color(1, 0.3, 0.08)] as const;
const DUST = [color(1, 0.86, 0.62), color(1, 0.7, 0.4)] as const;
const SPARK = [color(1, 0.8, 0.4), color(1, 0.18, 0.02)] as const;
const SMOKE = [color(0.34, 0.3, 0.27), color(0.2, 0.18, 0.17)] as const;
const WAX_RED = [color(1, 0.22, 0.1), color(0.8, 0.08, 0.03)] as const;
const GOLD = [color(1, 0.78, 0.4), color(1, 0.5, 0.15)] as const;
const PAPER = [color(1, 0.92, 0.74), color(1, 0.8, 0.55)] as const;
const STEAM = [color(0.82, 0.88, 0.95), color(0.5, 0.56, 0.66)] as const;

/** A random point in the box, from `low` to `high` of its height (0 the base, 1 the top). */
const inBox = (box: THREE.Box3, low: number, high: number): Triple => [
  rand(box.min.x, box.max.x),
  box.min.y + (box.max.y - box.min.y) * rand(low, high),
  rand(box.min.z, box.max.z),
];

/** A speck of dust lifted into the light: it drifts up a little and wanders. */
const dust = (at: Triple, now: number, [from, to]: readonly [THREE.Color, THREE.Color], alpha: number): Speck => ({
  at,
  velocity: [rand(-0.01, 0.01), rand(0.012, 0.035), rand(-0.01, 0.01)],
  born: now,
  life: rand(1.4, 2.4),
  size: [rand(0.003, 0.0048), 0.002],
  color: from,
  colorEnd: to,
  alpha,
  lift: 0.004,
  drag: 0.8,
  wobble: 0.008,
  style: 'glow',
});

/** A point of light that twinkles where it is. */
const glint = (at: Triple, now: number, [from, to]: readonly [THREE.Color, THREE.Color]): Speck => ({
  at,
  velocity: [0, rand(0.004, 0.012), 0],
  born: now,
  life: rand(0.6, 1.1),
  size: [rand(0.007, 0.011), 0.004],
  color: from,
  colorEnd: to,
  alpha: 0.9,
  lift: 0,
  drag: 1,
  wobble: 0,
  style: 'glint',
});

const spark = (at: Triple, now: number): Speck => ({
  at,
  velocity: [rand(-0.035, 0.035), rand(0.1, 0.26), rand(-0.035, 0.035)],
  born: now,
  life: rand(0.6, 1.1),
  size: [rand(0.0045, 0.0065), 0.002],
  color: SPARK[0],
  colorEnd: SPARK[1],
  alpha: 1,
  lift: 0.1,
  drag: 1.2,
  wobble: 0.006,
  style: 'glow',
});

/** A curl of steam: faint, slow, and wider as it rises. */
const steam = (at: Triple, now: number): Speck => ({
  at,
  velocity: [rand(-0.004, 0.004), rand(0.025, 0.045), rand(-0.004, 0.004)],
  born: now,
  life: rand(1.6, 2.6),
  size: [rand(0.008, 0.012), rand(0.024, 0.034)],
  color: STEAM[0],
  colorEnd: STEAM[1],
  alpha: 0.08,
  lift: 0.015,
  drag: 0.7,
  wobble: 0.007,
  style: 'glow',
});

export function createMotes({ stage, particles, reducedMotion, candleLit, cupFull }: MotesEnv): Motes {
  const { model } = stage;
  const world = (root: THREE.Object3D, name: string) => need(root, name).getWorldPosition(new THREE.Vector3());
  const near = (p: THREE.Vector3, spread: number, up = 0): Triple => [p.x + rand(-spread, spread), p.y + up, p.z + rand(-spread, spread)];

  // the lamp: heat going up its chimney from the flame, and dust turning in its light
  const lampAt = world(model.lamp, 'light');
  const lamp: readonly Source[] = [
    {
      rate: 2.5,
      burst: 0,
      speck: (now) => ({
        at: near(lampAt, 0.004),
        velocity: [rand(-0.004, 0.004), rand(0.04, 0.07), rand(-0.004, 0.004)],
        born: now,
        life: rand(1.2, 2),
        size: [rand(0.003, 0.0045), 0.0015],
        color: HEAT[0],
        colorEnd: HEAT[1],
        alpha: 0.6,
        lift: 0.02,
        drag: 0.8,
        wobble: 0.003,
        style: 'glow',
      }),
    },
    {
      rate: 1.5,
      burst: 0,
      speck: (now) => ({
        at: [lampAt.x + rand(-0.15, 0.15), rand(0.03, 0.24), lampAt.z + rand(-0.13, 0.15)],
        velocity: [rand(-0.006, 0.006), rand(-0.003, 0.006), rand(-0.006, 0.006)],
        born: now,
        life: rand(4, 7),
        size: [rand(0.0026, 0.004), 0.0022],
        color: DUST[0],
        colorEnd: DUST[1],
        alpha: 0.4,
        lift: 0.003,
        drag: 0.3,
        wobble: 0.01,
        style: 'glow',
      }),
    },
  ];

  const box = (root: THREE.Object3D) => new THREE.Box3().setFromObject(root);
  const sealBox = box(model.seal);
  const cofferBox = box(model.coffer);
  const candleBox = box(model.candle);
  const pileBox = new THREE.Box3();
  const embers = world(model.brazier, 'embers');
  const candleFlame = need(model.candle, 'light');
  const cupBox = box(model.cup);
  const teaAt = world(model.cup, 'steam');
  const poolAt = world(model.cup, 'spill');
  // the cup: steam off the tea while there is tea, and a breath of it off the page when it is spilt
  const cup: readonly Source[] = [{ rate: 3, burst: 0, speck: (now) => steam(near(teaAt, 0.012), now) }];
  const pool: Source = { rate: 0, burst: 6, speck: (now) => steam(near(poolAt, 0.03, 0.004), now) };
  const flameAt = new THREE.Vector3();

  const hover: Record<DeskObjectId, () => readonly Source[]> = {
    // flecks of wax and brass catch the light
    seal: () => [{ rate: 6, burst: 5, speck: (now) => glint(inBox(sealBox, 0.3, 1.05), now, Math.random() < 0.6 ? WAX_RED : GOLD) }],
    letters: () => {
      pileBox.setFromObject(stage.letters);
      if (pileBox.isEmpty()) pileBox.setFromCenterAndSize(stage.letters.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0.1, 0.004, 0.07));
      return [{ rate: 6, burst: 6, speck: (now) => dust(inBox(pileBox, 1, 1), now, PAPER, 0.4) }];
    },
    candle: () => {
      if (!candleLit()) return [{ rate: 4, burst: 4, speck: (now) => glint(inBox(candleBox, 0.1, 0.9), now, GOLD) }];
      // the flame moves down as the candle burns
      candleFlame.getWorldPosition(flameAt);
      return [
        {
          rate: 5,
          burst: 0,
          speck: (now) => ({
            at: near(flameAt, 0.002, 0.012),
            velocity: [rand(-0.004, 0.004), rand(0.05, 0.08), rand(-0.004, 0.004)],
            born: now,
            life: rand(1.2, 1.9),
            size: [0.005, rand(0.016, 0.024)],
            color: SMOKE[0],
            colorEnd: SMOKE[1],
            alpha: 0.1,
            lift: 0.03,
            drag: 0.6,
            wobble: 0.006,
            style: 'smoke',
          }),
        },
        { rate: 2, burst: 3, speck: (now) => ({ ...spark(near(flameAt, 0.002, 0.004), now), velocity: [rand(-0.02, 0.02), rand(0.05, 0.12), rand(-0.02, 0.02)], size: [0.0035, 0.0015] }) },
      ];
    },
    coffer: () => [
      { rate: 5, burst: 6, speck: (now) => dust(inBox(cofferBox, 0.85, 1.05), now, GOLD, 0.4) },
      { rate: 1.5, burst: 1, speck: (now) => glint(inBox(cofferBox, 0.3, 1), now, GOLD) },
    ],
    // more steam, and the glaze catches the light; a spilt cup has neither tea nor steam
    cup: () => [
      ...(cupFull() ? [{ rate: 7, burst: 5, speck: (now: number) => steam(near(teaAt, 0.012), now) }] : []),
      { rate: 3, burst: 3, speck: (now) => glint(inBox(cupBox, 0.2, 1), now, GOLD) },
    ],
    brazier: () => [{ rate: 9, burst: 6, speck: (now) => spark(near(embers, 0.03), now) }],
  };

  /** Each running source with the fraction of a speck it is owed. */
  const running = (sources: readonly Source[]) => sources.map((source) => ({ source, owed: 0 }));
  const lampRunning = running(lamp);
  const cupRunning = running(cup);
  let wasFull = true;
  /** The hot object, and whether the candle burned when it became hot: a lit candle gives other specks. */
  let hotKey = '';
  let hotRunning: ReturnType<typeof running> = [];

  const send = (list: ReturnType<typeof running>, dt: number, now: number) => {
    for (const entry of list) {
      entry.owed += entry.source.rate * dt;
      for (; entry.owed >= 1; entry.owed--) particles.emit(entry.source.speck(now));
    }
  };

  return {
    update: (dt, now, hot) => {
      if (reducedMotion()) {
        hotKey = '';
        hotRunning = [];
        return;
      }
      const full = cupFull();
      if (wasFull && !full) for (let i = 0; i < pool.burst; i++) particles.emit(pool.speck(now));
      wasFull = full;
      const key = hot === 'candle' ? `candle ${candleLit()}` : hot === 'cup' ? `cup ${full}` : (hot ?? '');
      if (key !== hotKey) {
        hotKey = key;
        hotRunning = hot ? running(hover[hot]()) : [];
        for (const { source } of hotRunning) for (let i = 0; i < source.burst; i++) particles.emit(source.speck(now));
      }
      send(lampRunning, dt, now);
      if (full) send(cupRunning, dt, now);
      send(hotRunning, dt, now);
    },
  };
}
