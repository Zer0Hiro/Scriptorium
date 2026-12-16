import * as THREE from 'three';
import { CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';
import { veilClip, veilOver, type Run } from './ink';

/** Metres per CSS px of the text layer. */
const PX = 0.00025;
const WIDTH_PX = 1080;
const HEIGHT_PX = 1440;
const LINE_PX = 80 * 1.4;
/** From the middle of a line down to its baseline. */
const BASELINE_DROP_PX = 0.28 * LINE_PX;

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/u;
const STRONG_CHAR = /\p{L}/u;

/** Where the nib should be. Owned and written by the editor; everyone else reads it. */
export interface Caret {
  /** World point on the page at the caret's baseline, or null when the caret is not in the editor. */
  readonly point: THREE.Vector3 | null;
  readonly rtl: boolean;
  /** performance.now() of the last input or caret movement. */
  readonly movedAt: number;
}

export interface Editor {
  readonly caret: Caret;
  /** Re-read the caret after the next render, once the text layer has its new transform. */
  readonly refreshAfterRender: () => void;
  /** Call after each render: draws the new ink on and runs a pending caret refresh. */
  readonly afterRender: (now: number) => void;
  /** Dev only: hold the ink being written at this age in ms, for a still of it. Null lets it go. */
  readonly holdInk: (age: number | null) => void;
}

interface Hooks {
  /** Each input (keystroke, paste, delete). `chars` counts written characters. */
  readonly stroke: (chars: number, now: number) => void;
}

/** The run being written: one at a time, the newest. Whatever came before it is on the page. */
interface Inking {
  readonly field: HTMLElement;
  readonly run: Run;
  readonly born: number;
}

/**
 * Lays `page` on the parchment and follows the caret in whichever of `fields` has it: the letter
 * being written, or the address line of the letter of introduction. Focus anywhere else on the
 * page sends the quill to rest.
 */
export function mountEditor(
  page: HTMLElement,
  fields: readonly HTMLElement[],
  scene: THREE.Scene,
  camera: THREE.Camera,
  textArea: THREE.Object3D,
  hooks: Hooks,
): Editor {
  const object = new CSS3DObject(page);
  textArea.getWorldPosition(object.position);
  textArea.getWorldQuaternion(object.quaternion);
  object.scale.setScalar(PX);
  scene.add(object);
  // CSS3DObject makes its element unselectable and non-draggable; this one holds text editors.
  page.style.userSelect = '';
  page.removeAttribute('draggable');

  object.updateMatrixWorld();

  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
    new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion),
    object.position,
  );
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const caret = { point: null as THREE.Vector3 | null, rtl: false, movedAt: -Infinity };
  let pending = false;

  /** The collapsed caret and the field it is in, or null when no field has it. */
  const focusRange = (): { range: Range; field: HTMLElement } | null => {
    const sel = getSelection();
    const node = sel?.focusNode;
    const field = node ? fields.find((f) => f.contains(node)) : undefined;
    if (!sel || !node || !field) return null;
    const range = document.createRange();
    range.setStart(node, sel.focusOffset);
    range.collapse(true);
    return { range, field };
  };

  /**
   * Ray through the middle of a screen rectangle onto the text plane, in the text layer's own CSS px
   * (origin at its centre, +Y up). Only the middle is exact: under perspective the rectangle is the
   * bounding box of a slanted one.
   */
  const toLayer = (rect: DOMRect): THREE.Vector3 | null => {
    ndc.set(
      ((rect.left + rect.width / 2) / innerWidth) * 2 - 1,
      -((rect.top + rect.height / 2) / innerHeight) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    return hit && object.worldToLocal(hit);
  };

  /** A range over the character just before the caret, if that is a line break. */
  const newlineBefore = (el: HTMLElement, caretAt: Range): Range | null => {
    let last: Text | null = null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      const end = text === caretAt.startContainer ? caretAt.startOffset : text.length;
      if (end > 0 && caretAt.comparePoint(text, end) <= 0) last = text;
      if (text === caretAt.startContainer) break;
    }
    if (!last) return null;
    const end = last === caretAt.startContainer ? caretAt.startOffset : last.length;
    if (last.data[end - 1] !== '\n') return null;
    const range = document.createRange();
    range.setStart(last, end - 1);
    range.setEnd(last, end);
    return range;
  };

  /** Top left corner of `el` on the page, in layer px. */
  const cornerOf = (el: HTMLElement): { left: number; top: number } => {
    let left = 0;
    let top = 0;
    for (let at: HTMLElement | null = el; at && at !== page; at = at.offsetParent as HTMLElement | null) {
      left += at.offsetLeft;
      top += at.offsetTop;
    }
    return { left, top };
  };

  /**
   * Middle of the caret's line, in layer px. A collapsed range on an empty line has no rectangle,
   * and a plaintext-only editor has no <br> to measure: use the line break before the caret, one
   * line up, or the first line when there is no text. Never the editor's own box. An empty
   * one-line field is the one exception: its own box is exactly its first line.
   */
  const caretLine = (el: HTMLElement, caretAt: Range): THREE.Vector3 | null => {
    const rect = caretAt.getClientRects()[0];
    if (rect) return toLayer(rect);
    const newline = newlineBefore(el, caretAt);
    const above = newline && toLayer(newline.getBoundingClientRect());
    if (above) return above.set(-WIDTH_PX / 2, above.y - LINE_PX, 0);
    if (el.textContent !== '') return null;
    if (el !== fields[0]) {
      const box = el.getBoundingClientRect();
      return toLayer(new DOMRect(box.left, box.top, 0, box.height));
    }
    // the body's first line: the heading may sit above it on the page
    return new THREE.Vector3(-WIDTH_PX / 2, HEIGHT_PX / 2 - cornerOf(el).top - LINE_PX / 2 + el.scrollTop, 0);
  };

  /** Direction of the last strong character before the caret; null when there is none. */
  const rtlBefore = (el: HTMLElement, range: Range): boolean | null => {
    const before = document.createRange();
    before.setStart(el, 0);
    before.setEnd(range.startContainer, range.startOffset);
    const text = before.toString();
    for (let i = text.length - 1; i >= 0; i--) {
      const c = text[i]!;
      if (RTL_CHAR.test(c)) return true;
      if (STRONG_CHAR.test(c)) return false;
    }
    return null;
  };

  const refresh = (now: number) => {
    const at = focusRange();
    const line = at && caretLine(at.field, at.range);
    if (!at || !line) return;
    line.y -= BASELINE_DROP_PX;
    const point = object.localToWorld(line);
    if (caret.point && caret.point.distanceToSquared(point) > 1e-8) caret.movedAt = now;
    caret.point = point;
    caret.rtl = rtlBefore(at.field, at.range) ?? caret.rtl;
  };

  /**
   * Where the typed `range` lies in its field. Null when it is not one piece of one line: such a
   * run is on the page at once.
   */
  const runOf = (field: HTMLElement, range: Range, text: string): Run | null => {
    const rects = range.getClientRects();
    const rect = rects[0];
    if (rects.length !== 1 || !rect || rect.width === 0) return null;
    // the two ends of the run at mid height: under perspective only points map exactly
    const start = toLayer(new DOMRect(rect.left, rect.top, 0, rect.height));
    const end = toLayer(new DOMRect(rect.right, rect.top, 0, rect.height));
    if (!start || !end) return null;
    const style = getComputedStyle(field);
    const em = parseFloat(style.fontSize);
    const height = parseFloat(style.lineHeight) || 1.4 * em;
    const corner = cornerOf(field);
    const strong = [...text].find((c) => STRONG_CHAR.test(c));
    return {
      x: start.x + WIDTH_PX / 2 - corner.left,
      y: HEIGHT_PX / 2 - (start.y + end.y) / 2 - corner.top - height / 2,
      width: end.x - start.x,
      height,
      em,
      rtl: strong ? RTL_CHAR.test(strong) : caret.rtl,
    };
  };

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let inking: Inking | null = null;
  let held: number | null = null;

  /** All the ink is on the page. */
  const dry = () => {
    inking?.field.style.removeProperty('clip-path');
    inking = null;
  };

  /** Lays the veil for this moment over the run being written, or ends the writing. */
  const drawInk = (now: number) => {
    if (!inking) return;
    const veil = veilOver(inking.run, held ?? now - inking.born);
    if (!veil) return dry();
    // through the CSSOM: the content security policy stops a style attribute, and this is no edit of the text
    inking.field.style.setProperty('clip-path', veilClip(veil));
  };

  const inField = (target: EventTarget | null) => target instanceof Node && fields.some((f) => f.contains(target));
  page.addEventListener('input', (e) => {
    if (!inField(e.target)) return;
    const now = performance.now();
    const ev = e as InputEvent;
    const typed = ev.inputType === 'insertText' || ev.inputType === 'insertCompositionText';
    const data = typed ? (ev.data ?? '') : '';
    const sel = getSelection();
    const node = sel?.focusNode;
    const field = fields.find((f) => f.contains(e.target as Node));
    dry(); // one run is written at a time: the one before is on the page now
    caret.movedAt = now;
    refresh(now);
    // Only a typed character is a stroke of the nib. An input method rewrites its whole run with
    // each key, and with reduced motion nothing sweeps: both are on the page at once.
    const stroke = ev.inputType === 'insertText' && !reducedMotion.matches;
    if (stroke && field && sel && data && node instanceof Text && sel.focusOffset >= data.length) {
      const range = document.createRange();
      range.setStart(node, sel.focusOffset - data.length);
      range.setEnd(node, sel.focusOffset);
      const run = runOf(field, range, data);
      if (run) {
        inking = { field, run, born: now };
        drawInk(now); // veiled from its first frame, not after one
      }
    }
    hooks.stroke(ev.inputType === 'insertText' ? data.length : 0, now);
  });
  page.addEventListener('compositionend', (e) => {
    if (inField(e.target)) hooks.stroke(e.data.length, performance.now());
  });
  // a plain input, a link or the letter being read has focus: the quill goes to rest
  page.addEventListener('focusin', (e) => {
    if (!inField(e.target)) caret.point = null;
  });
  document.addEventListener('selectionchange', () => refresh(performance.now()));
  for (const field of fields) {
    field.addEventListener('scroll', () => {
      dry(); // the run moved under its veil
      refresh(performance.now());
    });
  }
  document.fonts.addEventListener('loadingdone', () => refresh(performance.now()));
  void document.fonts.ready.then(() => refresh(performance.now()));
  // the Hebrew and Cyrillic faces load on first use; fetch them now so the first letter does not reflow
  void Promise.all([
    document.fonts.load('500 80px Caveat', 'aд'),
    document.fonts.load('400 80px "Gveret Levin"', 'א'),
  ]).then(() => refresh(performance.now()));

  return {
    caret,
    refreshAfterRender: () => {
      pending = true;
    },
    holdInk: (age) => {
      held = age;
    },
    afterRender: (now) => {
      if (pending) {
        pending = false;
        refresh(now);
      }
      drawInk(now);
    },
  };
}
