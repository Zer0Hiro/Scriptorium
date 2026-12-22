import * as THREE from 'three';
import { approach } from './ease';
import { el } from './parts';
import type { Stage } from './scene';
import type { DeskObject, DeskObjectId, DeskObjects } from './objects';

/** Tab order after the editor: most used first, the two that destroy last, and the brazier, which alone touches the server, after the cup. */
const ORDER: readonly DeskObjectId[] = ['seal', 'letters', 'candle', 'coffer', 'cup', 'brazier'];

const RISE = 0.004;
const RISE_PER_S = RISE / 0.12;
const HOVER_INTENSITY = 0.35;
const HOVER_PER_S = HOVER_INTENSITY / 0.15;
const OUTLINE = 9; // CSS px: the focus outline's width plus its offset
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
  /** The tag on its string: the object's name, and what a press would do. */
  readonly tag: HTMLElement;
  readonly name: HTMLElement;
  readonly does: HTMLElement;
  readonly string: SVGPathElement;
  /** The label the tag shows now, which is also the button's accessible name. */
  label: string;
  /** The tag is out, and where it hangs is worked out. */
  hung: boolean;
  readonly restY: number;
  lift: number;
  /** Last written button box, in CSS px: left, top, width, height. */
  box: [number, number, number, number];
}

/**
 * Where an object's tag hangs: over bare wood, clear of the page, the reading tabs and the next object. `tied`:
 * the point of the object's box, in parts of it, that the string is tied to. `hole`: the hole in the tag, in
 * parts of the box and then in px at 1920 wide. `side`: the end of the tag that has the hole.
 */
interface Hang {
  readonly tied: readonly [number, number];
  readonly hole: readonly [number, number, number, number];
  readonly side: 'left' | 'right';
}
const HANG: Record<DeskObjectId, Hang> = {
  seal: { tied: [0.12, 0.45], hole: [0, 0.5, -26, 34], side: 'right' },
  letters: { tied: [0.42, 0.95], hole: [0.5, 1, 6, 16], side: 'left' },
  candle: { tied: [0.05, 0.75], hole: [0, 0.6, -22, 44], side: 'right' },
  coffer: { tied: [0.16, 0.86], hole: [0, 1, -45, 48], side: 'left' },
  cup: { tied: [0.85, 0.12], hole: [1, 0, 22, -10], side: 'left' },
  brazier: { tied: [0.95, 0.35], hole: [1, 0.4, 22, 14], side: 'left' },
};
const HOLE_IN = 17; // px from the tag's end to its hole
const SVG = 'http://www.w3.org/2000/svg';

export function mountDesk(
  stage: Stage,
  objects: DeskObjects,
  /** The page and every control above the scene: a pointer over one of them means no object is hot. */
  covers: readonly HTMLElement[],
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
    button.dataset['object'] = id;
    const svg = document.createElementNS(SVG, 'svg');
    svg.classList.add('string');
    svg.setAttribute('aria-hidden', 'true');
    const string = document.createElementNS(SVG, 'path');
    svg.append(string);
    const name = el('b');
    const does = el('span');
    const tag = el('span', `hang hole-${HANG[id].side}`, el('span', 'in', name, does));
    button.append(svg, tag);
    group.append(button);
    return { object, button, tag, name, does, string, label: '', hung: false, restY: object.root.position.y, lift: 0, box: [0, 0, 0, 0] };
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

  // picking: one ray against the desk objects, never the clutter; the page and the controls win over them
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const roots = slots.map((s) => s.object.root);
  const pointer = { x: 0, y: 0, present: false, covered: false, moved: false };
  const lastCamera = new THREE.Vector3();

  const pick = (): Slot | null => {
    if (!pointer.present || pointer.covered) return null;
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
    pointer.covered = covers.some((c) => e.target instanceof Node && c.contains(e.target));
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

  /** Lays the button over its object. Returns whether it moved. */
  const placeButton = (slot: Slot): boolean => {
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
    if (box.every((v, i) => Math.abs(v - slot.box[i]!) < 0.5)) return false;
    slot.box = box;
    const style = slot.button.style;
    style.left = `${box[0]}px`;
    style.top = `${box[1]}px`;
    style.width = `${box[2]}px`;
    style.height = `${box[3]}px`;
    return true;
  };

  /** Hangs the tag, in the button's own px, and ties the string to it. */
  const hang = ({ object, tag, string, box: [left, top, width, height] }: Slot) => {
    const { tied, hole, side } = HANG[object.id];
    const k = innerWidth / 1920;
    const [w, h] = [tag.offsetWidth, tag.offsetHeight];
    const out = side === 'left' ? -HOLE_IN : HOLE_IN - w;
    const x = Math.min(Math.max(left + width * hole[0] + hole[2] * k + out, OUTLINE), innerWidth - w - OUTLINE) - left;
    const y = Math.min(Math.max(top + height * hole[1] + hole[3] * k - h / 2, OUTLINE), innerHeight - h - OUTLINE) - top;
    tag.style.left = `${x}px`;
    tag.style.top = `${y}px`;
    const [ax, ay] = [width * tied[0], height * tied[1]];
    const [bx, by] = [x - out, y + h / 2];
    string.setAttribute('d', `M${ax} ${ay} C ${ax + (bx - ax) * 0.2} ${ay + (by - ay) * 0.6 + 8}, ${bx - (bx - ax) * 0.3} ${by - (by - ay) * 0.3}, ${bx} ${by}`);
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
        const { object, button } = slot;
        const hot = slot === pointerHot || slot === focusHot;
        slot.lift = reduced.matches ? 0 : approach(slot.lift, hot ? RISE : 0, RISE_PER_S * dt);
        object.root.position.y = slot.restY + slot.lift;
        object.update(dt, now);
        object.root.updateMatrixWorld(true);
        const moved = placeButton(slot);
        const turned = button.classList.toggle('hot', hot);
        const text = object.label();
        const renamed = slot.label !== text;
        if (renamed) {
          slot.label = text;
          button.ariaLabel = text;
          const colon = text.indexOf(': ');
          slot.name.textContent = text.slice(0, colon);
          slot.does.textContent = text.charAt(colon + 2).toUpperCase() + text.slice(colon + 3);
        }
        if (turned && (moved || renamed || !slot.hung)) hang(slot);
        slot.hung = turned;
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
