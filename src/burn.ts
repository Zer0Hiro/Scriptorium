// A letter that can burn: the carried letter's own mesh, cut finer so it can curl, and its own material
// with a burn written into it. A front eats across the sheet from where it touches the coals: ahead of it the
// paper browns and lifts, on it the edge glows, behind it lies char that greys to ash and crumbles away.
// One number drives all of it, the seconds since the letter caught, so nothing is compiled when it burns.
import * as THREE from 'three';
import { dress } from './look';
import type { Particles, Speck } from './particles';

/** The front crosses the whole sheet in this long. */
const SWEEP_S = 1.45;
/** The front is ragged by this much either way. */
const RAGGED_S = 0.15;
/** The last crumb of ash is gone this long after the front passed it. */
const ASH_S = 1;
/** From catching to nothing left of the sheet, in ms. */
export const BURN_MS = (SWEEP_S + RAGGED_S + ASH_S) * 1000;
/** No edge of the mesh is longer than this, so the sheet bends smoothly. */
const FINEST = 0.007;
/** The tag of the burn's specks in the particle pool. */
export const BURN_TAG = 1;

export interface BurnLetter {
  readonly object: THREE.Object3D;
  /** Seconds since it caught. Below 0 it is a plain letter. */
  readonly burnt: (seconds: number) => void;
  /** Sends up the flames, the sparks and the ash of one burn that starts at `at`, with the sheet lying at `centre`. */
  readonly smoke: (particles: Particles, centre: THREE.Vector3, at: number) => void;
}

/** Where the sheet catches: two points on it, the second a little later. All in the sheet's own x and z. */
interface Field {
  readonly a: readonly [number, number];
  readonly b: readonly [number, number];
  readonly lagB: number;
  /** Seconds a metre. */
  readonly pace: number;
  readonly half: readonly [number, number];
}

const dist = (x: number, z: number, p: readonly [number, number]) => Math.hypot(x - p[0], z - p[1]);
/** When the front reaches a point of the sheet, in seconds, before the shader makes it ragged. */
const reachedAt = (f: Field, x: number, z: number) => f.pace * Math.min(dist(x, z, f.a), f.lagB + dist(x, z, f.b));

function fieldOf(box: THREE.Box3): Field {
  const hx = (box.max.x - box.min.x) / 2;
  const hz = (box.max.z - box.min.z) / 2;
  const shape = { a: [-0.2 * hx, 0.15 * hz], b: [0.8 * hx, -0.75 * hz], lagB: 0.35 * hx, pace: 1, half: [hx, hz] } as const;
  const last = Math.max(...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => reachedAt(shape, sx * hx, sz * hz))));
  return { ...shape, pace: SWEEP_S / last };
}

/**
 * Splits every edge longer than `finest` at its middle, until none is. Both triangles on an edge split it at
 * the same point, so the mesh stays closed when it bends.
 */
function refine(source: THREE.BufferGeometry, finest: number): THREE.BufferGeometry {
  const flat = source.index ? source.toNonIndexed() : source.clone();
  const names = Object.keys(flat.attributes);
  const sizes = names.map((n) => flat.getAttribute(n).itemSize);
  const width = sizes.reduce((a, b) => a + b, 0);
  const at = names.indexOf('position');
  const start = sizes.slice(0, at).reduce((a, b) => a + b, 0);
  type Vertex = Float32Array;
  let triangles: Vertex[][] = [];
  const count = flat.getAttribute('position').count;
  const corner = (i: number): Vertex => {
    const v = new Float32Array(width);
    let o = 0;
    names.forEach((n, k) => {
      const attribute = flat.getAttribute(n);
      for (let c = 0; c < sizes[k]!; c++) v[o++] = attribute.getComponent(i, c);
    });
    return v;
  };
  for (let i = 0; i < count; i += 3) triangles.push([corner(i), corner(i + 1), corner(i + 2)]);
  const long = (p: Vertex, q: Vertex) => Math.hypot(p[start]! - q[start]!, p[start + 1]! - q[start + 1]!, p[start + 2]! - q[start + 2]!) > finest;
  const middle = (p: Vertex, q: Vertex): Vertex => p.map((v, i) => (v + q[i]!) / 2);

  for (let pass = 0; pass < 12; pass++) {
    let split = false;
    const out: Vertex[][] = [];
    for (const [a, b, c] of triangles as [Vertex, Vertex, Vertex][]) {
      const ab = long(a, b) ? middle(a, b) : null;
      const bc = long(b, c) ? middle(b, c) : null;
      const ca = long(c, a) ? middle(c, a) : null;
      const n = Number(!!ab) + Number(!!bc) + Number(!!ca);
      if (n === 0) {
        out.push([a, b, c]);
        continue;
      }
      split = true;
      if (ab && bc && ca) out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
      else if (ab && bc) out.push([a, ab, c], [ab, bc, c], [ab, b, bc]);
      else if (bc && ca) out.push([b, bc, a], [bc, ca, a], [bc, c, ca]);
      else if (ca && ab) out.push([c, ca, b], [ca, ab, b], [ca, a, ab]);
      else if (ab) out.push([a, ab, c], [ab, b, c]);
      else if (bc) out.push([b, bc, a], [bc, c, a]);
      else if (ca) out.push([c, ca, b], [ca, a, b]);
    }
    triangles = out;
    if (!split) break;
  }

  const fine = new THREE.BufferGeometry();
  const all = new Float32Array(triangles.length * 3 * width);
  triangles.flat().forEach((v, i) => all.set(v, i * width));
  const buffer = new THREE.InterleavedBuffer(all, width);
  let offset = 0;
  names.forEach((n, k) => {
    fine.setAttribute(n, new THREE.InterleavedBufferAttribute(buffer, sizes[k]!, offset, flat.getAttribute(n).normalized));
    offset += sizes[k]!;
  });
  // a normal halved between two faces is shorter than 1
  const normal = fine.getAttribute('normal');
  if (normal) {
    const n = new THREE.Vector3();
    for (let i = 0; i < normal.count; i++) {
      n.fromBufferAttribute(normal, i).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
  }
  fine.computeBoundingBox();
  fine.computeBoundingSphere();
  flat.dispose();
  return fine;
}

const glsl = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

function shaderParts(f: Field) {
  const field = /* glsl */ `
uniform float uBurn;
varying vec2 vSheet;
float burnReached(vec2 p) {
  return ${glsl(f.pace)} * min(length(p - vec2(${glsl(f.a[0])}, ${glsl(f.a[1])})), ${glsl(f.lagB)} + length(p - vec2(${glsl(f.b[0])}, ${glsl(f.b[1])})));
}
`;
  const reach = Math.hypot(f.half[0], f.half[1]);
  const bend = /* glsl */ `
vSheet = position.xz;
if (uBurn >= 0.0) {
  float age = uBurn - burnReached(position.xz);
  // the heat runs ahead of the front: the paper shrinks toward where it caught and its rim lifts
  float heat = smoothstep(-0.5, 0.05, age);
  float fallen = smoothstep(0.25, 0.85, age);
  vec2 caught = vec2(${glsl(f.a[0])}, ${glsl(f.a[1])});
  vec2 out2 = position.xz - caught;
  float rim = clamp(length(out2) / ${glsl(reach)}, 0.0, 1.0);
  float wave = 0.5 + 0.5 * sin(dot(position.xz, vec2(83.0, 131.0)) + 1.3);
  transformed.xz = caught + out2 * (1.0 - 0.16 * heat);
  float lift = heat * (0.024 * rim * rim * (0.55 + 0.45 * wave) - 0.007 * (1.0 - rim));
  // ash has no stiffness: it falls flat on the coals
  transformed.y = mix(transformed.y + lift, -0.006 + 0.002 * wave, fallen);
}
`;
  const noise = /* glsl */ `
float burnHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float burnNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(burnHash(i), burnHash(i + vec2(1.0, 0.0)), f.x), mix(burnHash(i + vec2(0.0, 1.0)), burnHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float burnFbm(vec2 p) {
  return 0.5 * burnNoise(p) + 0.3 * burnNoise(p * 2.3 + 7.1) + 0.2 * burnNoise(p * 5.1 + 3.7);
}
float burnEdge = 0.0;
float burnSmoulder = 0.0;
`;
  const paint = /* glsl */ `
if (uBurn >= 0.0) {
  float age = uBurn - burnReached(vSheet) - (burnFbm(vSheet * 95.0) - 0.5) * ${glsl(RAGGED_S * 4)};
  float crumb = burnFbm(vSheet * 310.0);
  if (age > ${glsl(ASH_S * 0.3)} + ${glsl(ASH_S * 1.1)} * crumb) discard;
  float scorch = smoothstep(-0.32, -0.02, age);
  float charred = smoothstep(-0.03, 0.05, age);
  float ashen = smoothstep(0.3, 0.8, age);
  vec3 char3 = vec3(0.012, 0.008, 0.006);
  vec3 ash3 = vec3(0.07, 0.08, 0.095) * (0.5 + burnNoise(vSheet * 900.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.34, 0.17, 0.07), scorch);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(char3, ash3, ashen), charred);
  burnEdge = smoothstep(-0.045, 0.0, age) * (1.0 - smoothstep(0.01, 0.11, age));
  // the char keeps a few live points for a moment
  burnSmoulder = step(0.7, burnNoise(vSheet * 520.0 + uBurn * 1.7)) * charred * (1.0 - smoothstep(0.1, 0.55, age));
}
`;
  const glow = /* glsl */ `
totalEmissiveRadiance += mix(vec3(1.0, 0.13, 0.015), vec3(1.0, 0.5, 0.12), burnEdge * burnEdge * burnEdge) * burnEdge * 2.4;
totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * burnSmoulder * 1.4;
`;
  return { field, bend, noise, paint, glow };
}

const rand = (from: number, to: number) => from + Math.random() * (to - from);
const FLAME = { from: new THREE.Color(1, 0.55, 0.14), to: new THREE.Color(1, 0.16, 0.02) };
const SPARK = { from: new THREE.Color(1, 0.8, 0.4), to: new THREE.Color(1, 0.18, 0.02) };
const FLAKE = { from: new THREE.Color(0.05, 0.047, 0.045), to: new THREE.Color(0.02, 0.019, 0.018) };
/** Nothing of a burn is in the air after this, in seconds from when it caught. */
const LAST_FLAKE_S = 3.2;

/** `letter` is a letter of its own: its mesh and its material are replaced. `scene` is where it will be lit. */
export function createBurnLetter(letter: THREE.Object3D, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): BurnLetter {
  const uBurn = { value: -1 };
  const meshes: THREE.Mesh[] = [];
  letter.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const mesh = meshes[0];
  if (!mesh) throw new Error('The letter has no mesh to burn');
  const fine = refine(mesh.geometry as THREE.BufferGeometry, FINEST);
  const made = fieldOf(fine.boundingBox!);
  const parts = shaderParts(made);
  const material = (mesh.material as THREE.MeshStandardMaterial).clone();
  dress(material, 'thing', (shader) => {
    shader.uniforms['uBurn'] = uBurn;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${parts.field}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${parts.bend}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${parts.field}${parts.noise}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${parts.paint}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${parts.glow}`);
  });
  material.customProgramCacheKey = () => 'burn-letter';
  mesh.geometry = fine;
  mesh.material = material;
  // compiled now, under the desk's own lights, so the first letter carried costs no hitch
  renderer.compile(letter, camera, scene);

  return {
    object: letter,
    burnt: (seconds) => {
      uBurn.value = seconds;
    },
    smoke: (particles, centre, at) => {
      const [hx, hz] = made.half;
      const emit = (make: (x: number, z: number, reached: number) => Omit<Speck, 'at'>, n: number) => {
        for (let i = 0; i < n; i++) {
          const x = rand(-hx, hx);
          const z = rand(-hz, hz);
          particles.emit({ at: [centre.x + x * 0.9, centre.y + 0.004, centre.z + z * 0.9], ...make(x, z, reachedAt(made, x, z)) }, BURN_TAG);
        }
      };
      // small flames stand on the front as it passes
      emit(
        (_x, _z, reached) => ({
          velocity: [rand(-0.012, 0.012), rand(0.08, 0.16), rand(-0.012, 0.012)],
          born: at + (reached + rand(-0.04, 0.2)) * 1000,
          life: rand(0.26, 0.46),
          size: [rand(0.014, 0.023), 0.006],
          color: FLAME.from,
          colorEnd: FLAME.to,
          alpha: 0.55,
          lift: 0.3,
          drag: 1,
          wobble: 0.002,
          style: 'flame',
        }),
        170,
      );
      emit(
        (_x, _z, reached) => ({
          velocity: [rand(-0.05, 0.05), rand(0.14, 0.34), rand(-0.05, 0.05)],
          born: at + (reached + rand(0, 0.3)) * 1000,
          life: rand(0.6, 1.2),
          size: [rand(0.004, 0.006), 0.002],
          color: SPARK.from,
          colorEnd: SPARK.to,
          alpha: 1,
          lift: 0.1,
          drag: 1.2,
          wobble: 0.006,
          style: 'glow',
        }),
        36,
      );
      // flakes of ash go up on the heat, then sink
      emit((_x, _z, reached) => {
        const born = reached + rand(0.25, 0.7);
        return {
          velocity: [rand(-0.04, 0.04), rand(0.06, 0.14), rand(-0.04, 0.04)],
          born: at + born * 1000,
          life: Math.min(rand(0.9, 1.5), LAST_FLAKE_S - born),
          size: [rand(0.004, 0.008), 0.003],
          color: FLAKE.from,
          colorEnd: FLAKE.to,
          alpha: 0.9,
          lift: -0.07,
          drag: 1.5,
          wobble: 0.008,
          style: 'flake',
        };
      }, 44);
    },
  };
}
