import * as THREE from 'three';
import type { PileKind } from './courier';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { ease } from './ease';
import { createGlows, type Glow } from './glows';
import { createFlameMaterial } from './flame';
import { createGlassMaterial } from './glass';
import { dress, MOON_FROM, passTime, setBrush, type Surface } from './look';

const BACKGROUND = 0x0d0a1e;
const QUILL_LAYER = 1;
const LAMP_INTENSITY = 1.95;
const LAMP_GLOW = 0.5;

/** World position of each file's origin and its turn about Y in degrees. See CLAUDE.md, "Scene layout". */
const LAYOUT = {
  desk: [0, 0, 0],
  parchment: [0, 0, 0],
  paperweights: [0, 0, 0],
  lamp: [-0.33, 0, -0.06],
  'lamp-chimney': [-0.33, 0, -0.06],
  inkwell: [0.3, 0, -0.19],
  quill: [0, 0, 0],
  seal: [0.3, 0, 0.172, -14],
  'seal-impression': [0, 0, 0], // moved to the parchment's seal_spot
  coffer: [0.3, 0, -0.05, -8],
  brazier: [-0.262, 0, -0.225],
  candle: [0.335, 0, 0.068],
  cup: [0.212, 0, -0.215, -90], // it tips toward -X, along the top edge of the page
  mat: [-0.365, 0, 0.205, 7],
  books: [-0.05, 0, -0.335, 4],
  scroll: [0.155, 0, -0.295, 22],
  keys: [-0.228, 0, 0.03, -62],
  snuffer: [0.425, 0, -0.07, 100],
  papers: [0.45, 0, 0.27, -17],
  lens: [0.385, 0.004, 0.232, -35],
} as const satisfies Record<string, readonly [number, number, number, number?]>;

type ModelName = keyof typeof LAYOUT;

/** The inbox: clones of letter.glb in a loose pile on the mat. Letter k lies k * LETTER_RISE up. */
const LETTERS_AT = [-0.315, 0.004, 0.155] as const;
const LETTER_RISE = 0.0042;
const LETTER_PILE = [
  [0, 0, 12],
  [0.012, -0.008, -9],
  [-0.006, 0.006, 24],
  [0.008, 0.01, -3],
  [-0.01, -0.004, 15],
] as const; // [dx, dz, rotY degrees]
const DEMO_PILE: readonly PileKind[] = ['letter', 'letter', 'letter'];
const PILE_MODELS: Record<PileKind, string> = { letter: 'letter', ribboned: 'letter-ribboned', leaflet: 'leaflet' };

export interface Stage {
  readonly camera: THREE.PerspectiveCamera;
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly quill: THREE.Object3D;
  /** The parchment's text plane: local +X reading right, +Y page top, +Z off the page. */
  readonly textArea: THREE.Object3D;
  /** World point of the ink surface, where the nib dips and rests. */
  readonly dip: THREE.Vector3;
  readonly model: Readonly<Record<ModelName, THREE.Object3D>>;
  /** The inbox pile, bottom letter first. Each child's `userData.kind` is its `PileKind`. */
  readonly letters: THREE.Group;
  /** Rebuilds the pile with these kinds, bottom first, at most five. Nothing animates in. */
  readonly setPile: (kinds: readonly PileKind[]) => void;
  /** A letter that is not in the pile, for one carried between the pile, the coffer and the brazier. */
  readonly newLetter: () => THREE.Object3D;
  /** Draws an object on the canvas above the text as well, as the quill is drawn, or stops. */
  readonly aboveText: (object: THREE.Object3D, on: boolean) => void;
  /** Where letter k of the pile rests, in the pile's own space: its place and its turn about Y. */
  readonly pileSlot: (k: number) => { readonly position: THREE.Vector3; readonly rotY: number };
  /** The cold light from the door off to the left, at 0 until a letter is delivered. */
  readonly doorLight: THREE.PointLight;
  /** The door opens: for 600 ms the lamp flame leans away from it and the shadows sway. */
  readonly draught: (now: number) => void;
  /** Ends a draught at once. */
  readonly calm: () => void;
  /** Over the hot desk object. Never casts shadows; at intensity 0 when nothing is hot. */
  readonly hoverLight: THREE.PointLight;
  /** The candle's own light and glow, at intensity and opacity 0 while it is out. */
  readonly candleLight: THREE.PointLight;
  readonly candleGlow: Glow;
  /** Always on, over the brazier's coals. */
  readonly emberGlow: Glow;
  readonly flicker: (dt: number, now: number) => void;
  readonly parallax: Parallax;
  readonly resize: () => void;
  readonly render: () => void;
}

export function need(root: THREE.Object3D, name: string): THREE.Object3D {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`${root.name || 'model'} has no node named "${name}"`);
  return node;
}

/** Keep the 57.1 degree horizontal FOV on windows narrower than 16:9; 34 degrees vertical otherwise. */
function verticalFov(aspect: number): number {
  const halfH = THREE.MathUtils.degToRad(28.5);
  return Math.max(34, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfH) / aspect)));
}

/**
 * Gives a loaded file its paint. Glass (blended) and flames (unlit) get materials of their own and neither cast nor
 * receive shadows. Everything else is dressed in the look and does both.
 */
function paint(root: THREE.Object3D, surface: Surface): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material;
    if (material instanceof THREE.MeshBasicMaterial) o.material = createFlameMaterial(o.geometry);
    else if (material.transparent) o.material = createGlassMaterial(o.geometry);
    else {
      dress(material, surface);
      o.castShadow = o.receiveShadow = true;
    }
  });
}

export async function loadStage(): Promise<Stage> {
  const base = import.meta.env.BASE_URL;
  const loader = new GLTFLoader();
  const textures = new THREE.TextureLoader();
  const names = Object.keys(LAYOUT) as ModelName[];
  const kinds = Object.keys(PILE_MODELS) as PileKind[];
  const [gltfs, pileGltfs, glowMap, brush] = await Promise.all([
    Promise.all(names.map((n) => loader.loadAsync(`${base}models/${n}.glb`))),
    Promise.all(kinds.map((k) => loader.loadAsync(`${base}models/${PILE_MODELS[k]}.glb`))),
    textures.loadAsync(`${base}textures/lamp-glow.png`),
    textures.loadAsync(`${base}textures/brush.png`),
  ]);
  glowMap.colorSpace = THREE.SRGBColorSpace;
  setBrush(brush);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap was removed in r18x; PCF with shadow.radius is soft
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.CustomToneMapping;
  const background = new THREE.Color(BACKGROUND);
  renderer.setClearColor(background, 1);
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = background;

  const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.05, 5);
  const restPosition = new THREE.Vector3(0, 0.745, 0.43);
  camera.position.copy(restPosition);
  camera.lookAt(0, 0, 0);

  const model = {} as Record<ModelName, THREE.Object3D>;
  names.forEach((name, i) => {
    const root = gltfs[i]!.scene;
    const [x, y, z, rotY = 0] = LAYOUT[name];
    root.position.set(x, y, z);
    root.rotation.y = THREE.MathUtils.degToRad(rotY);
    scene.add(root);
    model[name] = root;
  });

  const letters = new THREE.Group();
  letters.name = 'letters';
  letters.position.fromArray(LETTERS_AT);
  const [letterModel, ribbonedModel, leafletModel] = pileGltfs.map((g) => g.scene);
  const pileModel: Record<PileKind, THREE.Object3D> = { letter: letterModel!, ribboned: ribbonedModel!, leaflet: leafletModel! };
  for (const letter of Object.values(pileModel)) paint(letter, 'thing');
  const pileSlot = (k: number) => {
    const [dx, dz, rotY] = LETTER_PILE[Math.min(k, LETTER_PILE.length - 1)]!;
    return { position: new THREE.Vector3(dx, k * LETTER_RISE, dz), rotY: THREE.MathUtils.degToRad(rotY) };
  };
  /** Keeps the letters from the bottom up to the first that changes, so a letter that is swinging keeps swinging. */
  const setPile = (wanted: readonly PileKind[]) => {
    const want = wanted.slice(0, LETTER_PILE.length);
    const same = letters.children.findIndex((l, k) => l.userData['kind'] !== want[k]);
    if (same >= 0) letters.remove(...letters.children.slice(same));
    for (let k = letters.children.length; k < want.length; k++) {
      const slot = pileSlot(k);
      const letter = pileModel[want[k]!].clone();
      letter.userData['kind'] = want[k];
      letter.position.copy(slot.position);
      letter.rotation.y = slot.rotY;
      letters.add(letter);
    }
    letters.updateMatrixWorld(true);
  };
  setPile(DEMO_PILE);
  scene.add(letters);

  const surfaceOf = (name: string): Surface => (name === 'desk' ? 'wood' : name === 'parchment' ? 'page' : 'thing');
  for (const name of names) paint(model[name], surfaceOf(name));

  // the parchment's cut edge is an alpha test; with MSAA this smooths its staircase at pixel ratio 1.5
  ((need(model.parchment, 'parchment_sheet') as THREE.Mesh).material as THREE.Material).alphaToCoverage = true;

  need(model.candle, 'candle_flame').visible = false;
  const impression = model['seal-impression'];
  impression.visible = false;
  scene.updateMatrixWorld(true);
  need(model.parchment, 'seal_spot').getWorldPosition(impression.position);
  scene.updateMatrixWorld(true);

  const glow = (at: THREE.Vector3, size: number, opacity: number, color: THREE.ColorRepresentation): Glow => ({
    position: at.clone(),
    color: new THREE.Color(color),
    size,
    opacity,
  });
  // Extra lights are always in the scene, at intensity 0 when unused, so no shader recompiles.
  const softLight = (color: number, distance: number, decay: number) => {
    const l = new THREE.PointLight(color, 0, distance, decay);
    l.layers.enableAll();
    scene.add(l);
    return l;
  };

  // the lamp: one warm point light at the flame, with shadows. What it does not reach is violet, not black: see look.glsl
  const flame = need(model.lamp, 'flame');
  const lightAnchor = need(model.lamp, 'light').getWorldPosition(new THREE.Vector3());
  const light = new THREE.PointLight(0xffc07c, LAMP_INTENSITY, 0, 1);
  light.position.copy(lightAnchor);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.near = 0.01;
  light.shadow.camera.far = 3;
  light.shadow.bias = -0.0015;
  light.shadow.normalBias = 0.0015;
  light.shadow.radius = 6; // soft: a flame behind glass is not a point
  light.shadow.intensity = 0.92;
  light.layers.enableAll();
  scene.add(light);
  const lampGlow = glow(lightAnchor, 0.62, LAMP_GLOW, 0xffc070);

  // the moon, through a leaded window behind the writer's right shoulder. The window's shape is in look.glsl
  const moon = new THREE.DirectionalLight(0x8fc4ff, 1);
  moon.position.copy(MOON_FROM).multiplyScalar(1.2);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  Object.assign(moon.shadow.camera, { left: -0.7, right: 0.7, top: 0.6, bottom: -0.6, near: 0.2, far: 2.4 });
  moon.shadow.bias = -0.001;
  moon.shadow.normalBias = 0.002;
  moon.shadow.radius = 2.5;
  moon.shadow.autoUpdate = false; // it does not flicker: its shadows are drawn again only when something moves
  moon.layers.enableAll();
  scene.add(moon, moon.target);
  const moved = createMovementWatch(scene);

  const candleLight = softLight(0xffb870, 0.9, 1.4);
  const candleGlow = glow(candleLight.position, 0.24, 0, 0xffc070);
  const emberGlow = glow(need(model.brazier, 'embers').getWorldPosition(new THREE.Vector3()), 0.22, 0.42, 0xff6a24);
  // one mesh for the three: a sprite each was a draw call each
  const glows = createGlows(glowMap, [lampGlow, candleGlow, emberGlow]);
  scene.add(glows.mesh);
  const hoverLight = softLight(0xffd9a0, 0.32, 1.5);
  // cold on purpose: a warm light is lost in the lamp's own flicker. Its 0.6 m reach keeps it off the page
  const doorLight = softLight(0xc9dcf4, 0.6, 2);
  doorLight.position.set(-0.7, 0.18, 0.3);

  // the quill pass sees the quill and a depth-only copy of the inkwell, so the pot hides the dipped nib
  model.quill.traverse((o) => o.layers.enable(QUILL_LAYER));
  const potMask = model.inkwell.clone();
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  potMask.traverse((o) => {
    o.layers.set(QUILL_LAYER);
    o.castShadow = false;
    o.receiveShadow = false;
    if (o instanceof THREE.Mesh) o.material = depthOnly;
  });
  scene.add(potMask);

  const css = new CSS3DRenderer();
  css.domElement.className = 'text-layer';
  // three sets `hidden`, which focus and scrollIntoView can still scroll, sliding the page off the parchment
  css.domElement.style.overflow = 'clip';
  renderer.domElement.after(css.domElement);

  const quillCanvas = document.createElement('canvas');
  quillCanvas.className = 'quill-layer';
  css.domElement.after(quillCanvas);
  const quillCtx = quillCanvas.getContext('2d');
  if (!quillCtx) throw new Error('No 2D canvas context for the quill layer');
  // the corners of the window fall away into the dark room: above the scene, below every control
  const vignette = document.createElement('div');
  vignette.className = 'vignette';
  quillCanvas.after(vignette);

  const resize = () => {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h);
    css.setSize(w, h);
    const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
    quillCanvas.width = buffer.x;
    quillCanvas.height = buffer.y;
    quillCanvas.style.width = `${w}px`;
    quillCanvas.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.fov = verticalFov(camera.aspect);
    camera.updateProjectionMatrix();
  };
  resize();

  // Text sits above the WebGL canvas and the quill must sit above the text: render the quill alone
  // on a transparent background, copy it to the 2D canvas on top, then render the whole scene.
  const render = () => {
    glows.update();
    scene.updateMatrixWorld();
    moon.shadow.needsUpdate = moved();
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    camera.layers.set(QUILL_LAYER);
    renderer.render(scene, camera); // reuses last frame's shadow map
    quillCtx.clearRect(0, 0, quillCanvas.width, quillCanvas.height);
    quillCtx.drawImage(renderer.domElement, 0, 0);

    scene.background = background;
    renderer.setClearColor(background, 1);
    camera.layers.set(0);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    css.render(scene, camera);
  };

  // fill the shadow maps once, so the first quill pass has them to read
  renderer.shadowMap.needsUpdate = true;
  moon.shadow.needsUpdate = moved();
  renderer.render(scene, camera);

  return {
    camera,
    scene,
    renderer,
    quill: model.quill,
    model,
    letters,
    setPile,
    hoverLight,
    candleLight,
    candleGlow,
    emberGlow,
    textArea: need(model.parchment, 'text_area'),
    dip: need(model.inkwell, 'dip').getWorldPosition(new THREE.Vector3()),
    doorLight,
    pileSlot,
    newLetter: () => pileModel.letter.clone(),
    aboveText: (object, on) => object.traverse((o) => (on ? o.layers.enable(QUILL_LAYER) : o.layers.disable(QUILL_LAYER))),
    ...createFlicker(light, lightAnchor, lampGlow, flame),
    parallax: createParallax(camera, restPosition),
    resize,
    render,
  };
}

/**
 * Says whether anything that casts a shadow has moved, come or gone since it was last asked. The first answer is
 * yes. World matrices must be up to date.
 */
function createMovementWatch(scene: THREE.Scene): () => boolean {
  const LEAST = 2e-5; // metres: an easing's last crawl is not a movement
  let before: number[] = [];
  return () => {
    const now: number[] = [];
    scene.traverseVisible((o) => {
      if (o instanceof THREE.Mesh && o.castShadow) now.push(o.id, ...o.matrixWorld.elements);
    });
    const same = now.length === before.length && now.every((v, i) => Math.abs(v - before[i]!) < LEAST);
    if (!same) before = now;
    return !same;
  };
}

export interface Flame {
  /** 0.8..1 */
  readonly level: () => number;
  /** Where the light sits relative to its anchor. */
  readonly offset: THREE.Vector3;
  readonly update: (dt: number, now: number) => void;
}

/**
 * Every 60 to 140 ms the flame picks a new level in 0.8..1 and eases toward it. Its light wanders
 * up to `wander` metres from the anchor, so the shadows sway.
 */
export function createFlame(wander: number): Flame {
  let level = 0.9;
  let targetLevel = 0.9;
  let nextAt = 0;
  const offset = new THREE.Vector3();
  const targetOffset = new THREE.Vector3();
  return {
    level: () => level,
    offset,
    update: (dt, now) => {
      if (now >= nextAt) {
        nextAt = now + 60 + Math.random() * 80;
        targetLevel = 0.8 + Math.random() * 0.2;
        targetOffset.randomDirection().multiplyScalar(wander * Math.random());
      }
      const k = ease(0.3, dt);
      level += (targetLevel - level) * k;
      offset.lerp(targetOffset, k);
    },
  };
}

const DRAUGHT_MS = 600;
const DRAUGHT_PUSH = 0.004; // metres toward +X, away from the door
const DRAUGHT_LEAN = 0.3; // radians
const DRAUGHT_LEVEL = 0.85; // the flicker held at or below this: the page must not dim further

/** The lamp's flame drives its light intensity, glow opacity and flame height; a draught leans it. */
function createFlicker(
  light: THREE.PointLight,
  anchor: THREE.Vector3,
  glow: Glow,
  flameMesh: THREE.Object3D,
): Pick<Stage, 'flicker' | 'draught' | 'calm'> {
  const flame = createFlame(0.0015);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let draughtAt = -Infinity;
  return {
    flicker: (dt, now) => {
      if (!reduced.matches) passTime(dt);
      flame.update(dt, now);
      const t = (now - draughtAt) / DRAUGHT_MS;
      const gust = t >= 0 && t < 1 ? Math.sin(Math.PI * t) ** 2 : 0;
      const level = gust > 0 ? Math.min(flame.level(), DRAUGHT_LEVEL) : flame.level();
      light.intensity = LAMP_INTENSITY * level;
      light.position.copy(anchor).add(flame.offset);
      light.position.x += DRAUGHT_PUSH * gust;
      glow.opacity = LAMP_GLOW * level;
      flameMesh.scale.y = 1 + 0.3 * (level - 0.9); // 0.97..1.03
      flameMesh.rotation.z = -DRAUGHT_LEAN * gust;
    },
    draught: (now) => {
      draughtAt = now;
    },
    calm: () => {
      draughtAt = -Infinity;
    },
  };
}

export interface Parallax {
  readonly update: (dt: number, now: number) => void;
  /** Call on any key: pointer movement is ignored for a while after it. */
  readonly key: (now: number) => void;
}

/** The camera follows the pointer a little, always looking at the origin. Never while typing. */
function createParallax(camera: THREE.PerspectiveCamera, rest: THREE.Vector3): Parallax {
  const SIDE = 0.025;
  const UPDOWN = 0.015;
  const KEY_HUSH = 1500;
  const target = rest.clone();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let keyAt = -Infinity;

  addEventListener('pointermove', (e) => {
    if (reduced.matches || performance.now() - keyAt < KEY_HUSH) return;
    const x = (e.clientX / innerWidth) * 2 - 1;
    const y = (e.clientY / innerHeight) * 2 - 1;
    target.set(rest.x + x * SIDE, rest.y - y * UPDOWN, rest.z);
  });

  return {
    key: (now) => {
      keyAt = now;
    },
    update: (dt, now) => {
      if (now - keyAt < KEY_HUSH) return;
      if (reduced.matches) target.copy(rest);
      if (camera.position.distanceToSquared(target) < 1e-12) return;
      camera.position.lerp(target, ease(0.1, dt)); // ~0.6 s to settle
      camera.lookAt(0, 0, 0);
    },
  };
}
