import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ease } from './ease';

const BACKGROUND = 0x050302;
const QUILL_LAYER = 1;

const LAYOUT = {
  desk: [0, 0, 0],
  parchment: [0, 0, 0],
  lamp: [-0.33, 0, -0.06],
  inkwell: [0.26, 0, -0.04],
  quill: [0, 0, 0],
} as const satisfies Record<string, readonly [number, number, number]>;

type ModelName = keyof typeof LAYOUT;

export interface Stage {
  readonly camera: THREE.PerspectiveCamera;
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly quill: THREE.Object3D;
  /** The parchment's text plane: local +X reading right, +Y page top, +Z off the page. */
  readonly textArea: THREE.Object3D;
  /** World point of the ink surface, where the nib dips and rests. */
  readonly dip: THREE.Vector3;
  readonly flicker: (dt: number, now: number) => void;
  readonly parallax: Parallax;
  readonly resize: () => void;
  readonly render: () => void;
}

function need(root: THREE.Object3D, name: string): THREE.Object3D {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`${root.name || 'model'} has no node named "${name}"`);
  return node;
}

/** Keep the 57.1 degree horizontal FOV on windows narrower than 16:9; 34 degrees vertical otherwise. */
function verticalFov(aspect: number): number {
  const halfH = THREE.MathUtils.degToRad(28.5);
  return Math.max(34, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfH) / aspect)));
}

export async function loadStage(): Promise<Stage> {
  const base = import.meta.env.BASE_URL;
  const loader = new GLTFLoader();
  const names = Object.keys(LAYOUT) as ModelName[];
  const [gltfs, glowMap] = await Promise.all([
    Promise.all(names.map((n) => loader.loadAsync(`${base}models/${n}.glb`))),
    new THREE.TextureLoader().loadAsync(`${base}textures/lamp-glow.png`),
  ]);
  glowMap.colorSpace = THREE.SRGBColorSpace;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap was removed in r18x; PCF with shadow.radius is soft
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  const background = new THREE.Color(BACKGROUND);
  renderer.setClearColor(background, 1);
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = background;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.1;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.05, 5);
  const restPosition = new THREE.Vector3(0, 0.745, 0.43);
  camera.position.copy(restPosition);
  camera.lookAt(0, 0, 0);

  const model = {} as Record<ModelName, THREE.Object3D>;
  names.forEach((name, i) => {
    const root = gltfs[i]!.scene;
    root.position.fromArray(LAYOUT[name]);
    root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    scene.add(root);
    model[name] = root;
  });
  scene.updateMatrixWorld(true);

  // the lamp: one warm point light at the flame, with shadows, and a soft fill so shadows keep detail
  const flame = need(model.lamp, 'flame');
  flame.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).toneMapped = false;
  });
  const lightAnchor = need(model.lamp, 'light').getWorldPosition(new THREE.Vector3());
  const light = new THREE.PointLight(0xffc387, 1.7, 0, 1);
  light.position.copy(lightAnchor);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.near = 0.01;
  light.shadow.camera.far = 3;
  light.shadow.bias = -0.0015;
  light.shadow.normalBias = 0.0015;
  light.shadow.radius = 3;
  light.layers.enableAll();
  scene.add(light);
  const fill = new THREE.HemisphereLight(0xffc890, 0x2a1408, 0.22);
  fill.layers.enableAll();
  scene.add(fill);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.6,
    }),
  );
  glow.position.copy(lightAnchor);
  glow.scale.setScalar(0.34);
  scene.add(glow);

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
  renderer.domElement.after(css.domElement);

  const quillCanvas = document.createElement('canvas');
  quillCanvas.className = 'quill-layer';
  css.domElement.after(quillCanvas);
  const quillCtx = quillCanvas.getContext('2d');
  if (!quillCtx) throw new Error('No 2D canvas context for the quill layer');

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

  // fill the shadow map once, so the first quill pass has one to read
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);

  return {
    camera,
    scene,
    renderer,
    quill: model.quill,
    textArea: need(model.parchment, 'text_area'),
    dip: need(model.inkwell, 'dip').getWorldPosition(new THREE.Vector3()),
    flicker: createFlicker(light, lightAnchor, glow.material, flame),
    parallax: createParallax(camera, restPosition),
    resize,
    render,
  };
}

/**
 * Every 60 to 140 ms the flame picks a new level in 0.8..1 and eases toward it. The level drives
 * light intensity, glow opacity and flame height; the light wanders up to 1.5 mm so shadows sway.
 */
function createFlicker(
  light: THREE.PointLight,
  anchor: THREE.Vector3,
  glow: THREE.SpriteMaterial,
  flame: THREE.Object3D,
): (dt: number, now: number) => void {
  const WANDER = 0.0015;
  let level = 0.9;
  let targetLevel = 0.9;
  let nextAt = 0;
  const offset = new THREE.Vector3();
  const targetOffset = new THREE.Vector3();

  return (dt, now) => {
    if (now >= nextAt) {
      nextAt = now + 60 + Math.random() * 80;
      targetLevel = 0.8 + Math.random() * 0.2;
      targetOffset.randomDirection().multiplyScalar(WANDER * Math.random());
    }
    const k = ease(0.3, dt);
    level += (targetLevel - level) * k;
    offset.lerp(targetOffset, k);
    light.intensity = 1.7 * level;
    light.position.copy(anchor).add(offset);
    glow.opacity = 0.6 * level;
    flame.scale.y = 1 + 0.3 * (level - 0.9); // 0.97..1.03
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
