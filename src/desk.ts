import * as THREE from 'three';
import { approach } from './ease';
import type { Stage } from './scene';
import type { DeskObject, DeskObjectId, DeskObjects } from './objects';

/** Tab order after the editor: most used first, the two that destroy last, and the brazier, which alone touches the server, after the cup. */
const ORDER: readonly DeskObjectId[] = ['seal', 'letters', 'candle', 'coffer', 'cup', 'brazier'];

const RISE = 0.004;
const RISE_PER_S = RISE / 0.12;
const HOVER_INTENSITY = 0.35;
const HOVER_PER_S = HOVER_INTENSITY / 0.15;
const STATUS_MS = 4000;
const OUTLINE = 6; // CSS px: the focus outline's width plus its offset
const LABEL_ROOM = 44; // CSS px under a button that its label needs
const EMPTY_PLACE = new THREE.Vector3(0.115, 0.004, 0.078); // one letter

export interface Desk {
  /** The object under the pointer, else the one whose button has focus. */
  readonly hot: () => DeskObjectId | null;
  /** As a keyboard activation: does it, and shows the status sentence. */
  readonly activate: (id: DeskObjectId) => void;
  readonly skipAll: () => void;
  readonly update: (dt: number, now: number) => void;
}

interface Slot {
  readonly object: DeskObject;
  readonly button: HTMLButtonElement;
  readonly label: HTMLSpanElement;
  readonly restY: number;
  lift: number;
  /** Last written button box, in CSS px: left, top, width, height. */
  box: [number, number, number, number];
}

/** One sentence at a time at the bottom of the window; it fades, but stays in the DOM until the next. */
/** Shows a sentence for 4 s, for `hold` ms, or with `hold: true` until the next sentence. */
/** `detail` is a server's own words, shown small under the sentence. */
export type Say = (text: string, hold?: number | true, detail?: string) => void;

const DETAIL_MAX = 200;

/**
 * The status line, kept clear of the corner controls. CSS places it from two numbers kept here: the corner's
 * width, and the line's own height, which lifts the reading bar when a sentence wraps.
 */
export function createStatus(el: HTMLElement, corner: HTMLElement): Say {
  const root = document.documentElement.style;
  const measure = new ResizeObserver(() => {
    root.setProperty('--corner-width', `${corner.offsetWidth}px`);
    root.setProperty('--status-height', `${el.offsetHeight}px`);
  });
  measure.observe(corner);
  measure.observe(el);
  let timer = 0;
  return (text, hold, detail) => {
    el.textContent = text;
    if (detail) {
      const small = document.createElement('small');
      small.textContent = `The server said: ${detail.slice(0, DETAIL_MAX)}`;
      el.append(small);
    }
    el.classList.add('shown');
    clearTimeout(timer);
    if (hold !== true) timer = window.setTimeout(() => el.classList.remove('shown'), hold ?? STATUS_MS);
  };
}

export function mountDesk(
  stage: Stage,
  objects: DeskObjects,
  /** What lies on the parchment: a pointer over it means no object is hot. */
  page: HTMLElement,
  group: HTMLElement,
  say: (text: string) => void,
  /** Back to the page: the draft, or whatever lies on it. */
  home: () => void,
): Desk {
  const { camera, hoverLight } = stage;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const slots = ORDER.map((id): Slot => {
    const object = objects[id];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'desk-object';
    const label = document.createElement('span');
    label.className = 'label';
    button.append(label);
    group.append(button);
    return { object, button, label, restY: object.root.position.y, lift: 0, box: [0, 0, 0, 0] };
  });
  const byRoot = new Map(slots.map((s) => [s.object.root, s]));

  let pointerHot: Slot | null = null;
  let focusHot: Slot | null = null;
  let pressedOn: Slot | null = null;

  const activate = (slot: Slot) => {
    const text = slot.object.activate(performance.now());
    if (text) say(text);
  };
  const skipAll = () => {
    for (const s of slots) s.object.skip();
  };

  // picking: one ray against the desk objects, never the clutter; the page wins over them
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const roots = slots.map((s) => s.object.root);
  const pointer = { x: 0, y: 0, present: false, overPage: false, moved: false };
  const lastCamera = new THREE.Vector3();

  const pick = (): Slot | null => {
    if (!pointer.present || pointer.overPage) return null;
    ndc.set((pointer.x / innerWidth) * 2 - 1, -(pointer.y / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(roots, true)[0];
    for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) {
      const slot = byRoot.get(o);
      if (slot) return slot;
    }
    return null;
  };

  const track = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.present = true;
    pointer.overPage = e.target instanceof Node && page.contains(e.target);
    pointer.moved = true;
  };
  addEventListener('pointermove', track);
  addEventListener('pointerdown', (e) => {
    track(e);
    pointerHot = pick();
    pressedOn = pointerHot;
    // keep the editor's focus and selection: the user lights the candle and goes on typing
    if (pressedOn) e.preventDefault();
  });
  addEventListener('pointerup', (e) => {
    track(e);
    pointerHot = pick();
    if (pointerHot && pointerHot === pressedOn) activate(pointerHot);
    pressedOn = null;
  });
  document.documentElement.addEventListener('pointerleave', () => {
    pointer.present = false;
    pointer.moved = true;
  });

  // keyboard: real buttons, in Tab order after the editor
  for (const slot of slots) {
    slot.button.addEventListener('click', () => activate(slot));
    slot.button.addEventListener('focus', () => {
      focusHot = slot;
    });
    slot.button.addEventListener('blur', () => {
      if (focusHot === slot) focusHot = null;
    });
  }
  // Escape also ends every animation, through the window's own keydown listener
  group.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') home();
  });

  // each frame: hot state, rise, hover light, button boxes and labels
  const bounds = new THREE.Box3();
  const corner = new THREE.Vector3();
  const lightAt = new THREE.Vector3();

  /** The object's box; an empty pile keeps a letter-sized place, so its button stays for the keyboard. */
  const boundsOf = ({ root, measure }: DeskObject) => {
    if (measure) measure(bounds);
    else bounds.setFromObject(root);
    if (bounds.isEmpty()) bounds.setFromCenterAndSize(root.getWorldPosition(lightAt), EMPTY_PLACE);
    return bounds;
  };

  const placeButton = (slot: Slot) => {
    boundsOf(slot.object);
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z);
      corner.project(camera);
      const x = ((corner.x + 1) / 2) * innerWidth;
      const y = ((1 - corner.y) / 2) * innerHeight;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    // a tall object's box leans past the frame edge; keep the focus outline on screen
    left = Math.max(left, OUTLINE);
    top = Math.max(top, OUTLINE);
    right = Math.min(right, innerWidth - OUTLINE);
    bottom = Math.min(bottom, innerHeight - OUTLINE);
    const box: Slot['box'] = [left, top, right - left, bottom - top];
    if (box.every((v, i) => Math.abs(v - slot.box[i]!) < 0.5)) return;
    slot.box = box;
    const style = slot.button.style;
    style.left = `${box[0]}px`;
    style.top = `${box[1]}px`;
    style.width = `${box[2]}px`;
    style.height = `${box[3]}px`;
    // the label goes under the object, or over it when the window's bottom edge has no room for it
    slot.button.classList.toggle('label-above', bottom + LABEL_ROOM > innerHeight);
  };

  return {
    hot: () => (pointerHot ?? focusHot)?.object.id ?? null,
    activate: (id) => {
      const slot = slots.find((s) => s.object.id === id);
      if (slot) activate(slot);
    },
    skipAll,
    update: (dt, now) => {
      camera.updateMatrixWorld(); // the parallax moved it this frame; the renderer would only update it later
      if (pointer.moved || !camera.position.equals(lastCamera)) {
        pointer.moved = false;
        lastCamera.copy(camera.position);
        pointerHot = pick();
      }
      document.body.classList.toggle('pointing', pointerHot !== null);

      for (const slot of slots) {
        const { object, button, label } = slot;
        const hot = slot === pointerHot || slot === focusHot;
        slot.lift = reduced.matches ? 0 : approach(slot.lift, hot ? RISE : 0, RISE_PER_S * dt);
        object.root.position.y = slot.restY + slot.lift;
        object.update(dt, now);
        object.root.updateMatrixWorld(true);
        placeButton(slot);
        button.classList.toggle('hot', hot);
        const text = object.label();
        if (label.textContent !== text) label.textContent = text;
        const pressed = object.pressed?.();
        if (pressed !== undefined && button.ariaPressed !== String(pressed)) button.ariaPressed = String(pressed);
      }

      // the hover light: over the top centre of the hot object, a little toward the viewer
      const lit = pointerHot ?? focusHot;
      if (lit) {
        boundsOf(lit.object);
        bounds.getCenter(lightAt);
        hoverLight.position.set(lightAt.x, bounds.max.y + 0.06, lightAt.z + 0.03);
      }
      hoverLight.intensity = approach(hoverLight.intensity, lit ? HOVER_INTENSITY : 0, HOVER_PER_S * dt);
    },
  };
}
