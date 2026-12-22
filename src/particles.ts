// Every particle on the desk: one pool, one material, one draw call. A speck's whole flight is worked out
// in the vertex shader from where and when it was born, so the page only writes a speck once, when it emits it.
import * as THREE from 'three';

/** How a speck is drawn. `glow`, `glint` and `flame` (a tongue, point up) add light; `smoke` and `flake` cover what is behind them. */
export type SpeckStyle = 'glow' | 'smoke' | 'flake' | 'glint' | 'flame';
const STYLE: Record<SpeckStyle, number> = { glow: 0, smoke: 1, flake: 2, glint: 3, flame: 4 };

export interface Speck {
  /** World position at birth, in metres. */
  readonly at: readonly [number, number, number];
  /** Metres a second at birth. */
  readonly velocity: readonly [number, number, number];
  /** When it appears, on the clock of `performance.now()`. It may lie ahead. */
  readonly born: number;
  /** Seconds it lasts. */
  readonly life: number;
  /** Its width at birth and at its end, in metres. */
  readonly size: readonly [number, number];
  readonly color: THREE.Color;
  readonly colorEnd: THREE.Color;
  /** Its strength at its fullest, 0..1. It fades in and out by itself. */
  readonly alpha: number;
  /** Upward pull in m/s²: hot air lifts, weight is negative. */
  readonly lift: number;
  /** How fast the air stops it, 1/s. */
  readonly drag: number;
  /** How far it wanders sideways, in metres. */
  readonly wobble: number;
  readonly style: SpeckStyle;
}

export interface Particles {
  /** `tag` names who emitted it, for `clear`. */
  readonly emit: (speck: Speck, tag?: number) => void;
  /** Takes every speck with this tag off the desk at once. */
  readonly clear: (tag: number) => void;
  readonly update: (now: number) => void;
  /** Specks that are in the air now, for the dev hook. */
  readonly live: (now: number) => number;
}

const POOL = 512;
const STRIDE = 21;
const BIRTH = 6;
const LIFE = 7;
/** The clock is moved forward this often, so a float keeps millisecond steps through a long evening. */
const REBASE_S = 600;

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uPixels;
uniform vec4 uKeepOut;
attribute vec3 aVelocity;
attribute vec2 aTime;
attribute vec2 aSize;
attribute vec4 aColor;
attribute vec3 aColorEnd;
attribute vec4 aMisc;
varying vec4 vColor;
varying float vStyle;
varying vec2 vTurn;

void main() {
  float age = uTime - aTime.x;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 0.0;
  if (age < 0.0 || age >= aTime.y) return;
  float u = age / aTime.y;
  float seed = fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453);

  // drag slows the first push and caps the rise the lift gives
  float k = max(aMisc.y, 0.05);
  float e = (1.0 - exp(-k * age)) / k;
  vec3 p = position + aVelocity * e;
  p.y += aMisc.x * (age - e) / k;
  float w = aMisc.z * min(1.0, age * 3.0);
  p.x += w * sin(age * (5.0 + 4.0 * seed) + seed * 40.0);
  p.z += w * cos(age * (4.0 + 5.0 * fract(seed * 7.3)) + seed * 17.0);

  float size = mix(aSize.x, aSize.y, u);
  // the point on the desk this speck is seen against: no speck may lie over the text
  float s = cameraPosition.y / max(cameraPosition.y - p.y, 0.001);
  vec2 seenOn = cameraPosition.xz + (p.xz - cameraPosition.xz) * s;
  vec2 d = abs(seenOn - uKeepOut.xy) - uKeepOut.zw;
  float clear = smoothstep(size, size + 0.03, max(d.x, d.y));

  float strength = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.55, 1.0, u)) * clear * aColor.a;
  if (aMisc.w > 2.5 && aMisc.w < 3.5) strength *= 0.25 + 0.75 * pow(0.5 + 0.5 * sin(age * (9.0 + 9.0 * seed) + seed * 50.0), 2.0);
  if (strength < 0.004) return;

  vColor = vec4(mix(aColor.rgb, aColorEnd, u), strength);
  vStyle = aMisc.w;
  float turn = seed * 6.2832 + age * (2.0 + 5.0 * seed);
  // a flake shows its edge as it tumbles
  vTurn = vec2(turn, 1.0 + 2.5 * abs(sin(age * (3.0 + 4.0 * seed) + seed * 9.0)));

  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.5, size * uPixels * projectionMatrix[1][1] / -mv.z);
}
`;

const fragmentShader = /* glsl */ `
varying vec4 vColor;
varying float vStyle;
varying vec2 vTurn;

void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  // premultiplied: alpha 0 adds light, alpha 1 covers
  float cover = 0.0;
  float a;
  if (vStyle < 0.5) {
    a = pow(1.0 - r * r, 4.0); // steep, because the screen's own curve lifts what is faint
  } else if (vStyle < 1.5) {
    a = smoothstep(1.0, 0.15, r);
    cover = 1.0;
  } else if (vStyle < 2.5) {
    float c = cos(vTurn.x);
    float s = sin(vTurn.x);
    vec2 f = vec2(c * q.x - s * q.y, (s * q.x + c * q.y) * vTurn.y);
    float ragged = 0.7 + 0.13 * sin(atan(f.y, f.x) * 3.0 + vTurn.x * 3.0);
    a = step(length(f), ragged);
    cover = 1.0;
  } else if (vStyle > 3.5) {
    // narrow at the top, round at the foot
    float up = 0.5 - 0.5 * q.y;
    a = exp(-(q.x * q.x * (4.0 + 16.0 * up) + q.y * q.y * 2.2)) - 0.1;
  } else {
    float star = max(exp(-abs(q.x) * 12.0), exp(-abs(q.y) * 12.0)) * (1.0 - r);
    a = max(exp(-r * r * 9.0), star);
  }
  a = max(a, 0.0) * vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb * a, a * cover);
  #include <colorspace_fragment>
}
`;

/**
 * `keepOut` is the text area on the desk plane, in world metres: its centre (x, z) and half its width and height.
 * No speck is drawn over it.
 */
export function createParticles(renderer: THREE.WebGLRenderer, scene: THREE.Scene, keepOut: THREE.Vector4): Particles {
  const data = new Float32Array(POOL * STRIDE);
  const tags = new Int16Array(POOL);
  const buffer = new THREE.InterleavedBuffer(data, STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  let offset = 0;
  for (const [name, size] of [['position', 3], ['aVelocity', 3], ['aTime', 2], ['aSize', 2], ['aColor', 4], ['aColorEnd', 3], ['aMisc', 4]] as const) {
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
    offset += size;
  }
  const uniforms = { uTime: { value: 0 }, uPixels: { value: 1 }, uKeepOut: { value: keepOut } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'particles';
  // specks are placed by the shader, so the buffer's own bounds say nothing
  points.frustumCulled = false;
  scene.add(points);

  /** Seconds on the shader's clock are `performance.now() / 1000 - epoch`. */
  let epoch = performance.now() / 1000;
  let next = 0;
  let dirty = false;
  const size = new THREE.Vector2();

  return {
    emit: (speck, tag = 0) => {
      const i = next * STRIDE;
      tags[next] = tag;
      next = (next + 1) % POOL;
      data.set(speck.at, i);
      data.set(speck.velocity, i + 3);
      data[i + BIRTH] = speck.born / 1000 - epoch;
      data[i + LIFE] = speck.life;
      data.set(speck.size, i + 8);
      speck.color.toArray(data, i + 10);
      data[i + 13] = speck.alpha;
      speck.colorEnd.toArray(data, i + 14);
      data[i + 17] = speck.lift;
      data[i + 18] = speck.drag;
      data[i + 19] = speck.wobble;
      data[i + 20] = STYLE[speck.style];
      dirty = true;
    },
    clear: (tag) => {
      for (let k = 0; k < POOL; k++) {
        if (tags[k] !== tag) continue;
        data[k * STRIDE + LIFE] = 0;
        tags[k] = 0;
        dirty = true;
      }
    },
    update: (now) => {
      if (now / 1000 - epoch > REBASE_S) {
        epoch += REBASE_S;
        for (let k = 0; k < POOL; k++) data[k * STRIDE + BIRTH]! -= REBASE_S;
        dirty = true;
      }
      if (dirty) buffer.needsUpdate = true;
      dirty = false;
      uniforms.uTime.value = now / 1000 - epoch;
      uniforms.uPixels.value = renderer.getDrawingBufferSize(size).y / 2;
    },
    live: (now) => {
      const t = now / 1000 - epoch;
      let n = 0;
      for (let k = 0; k < POOL; k++) {
        const age = t - data[k * STRIDE + BIRTH]!;
        if (age >= 0 && age < data[k * STRIDE + LIFE]!) n++;
      }
      return n;
    },
  };
}
