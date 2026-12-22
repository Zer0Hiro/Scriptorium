// What stands round the page and must follow it: the reading tabs on its left edge, the card beside the To
// line, and the slips under it. The page moves with the parallax and with the window's shape, so its corners
// are projected again whenever either changes. Nothing here lies on the letter's text or on the warm wax.
import * as THREE from 'three';
import { need, type Stage } from './scene';
import type { Slips } from './slips';

const PAGE = { width: 1080, height: 1440 };
const PX = 0.00025; // metres to a page px, as the text layer has it
/** The parchment's left side in page px. */
const LEFT_SIDE = -128;
/** The wax's disc round the seal spot, in metres. */
const WAX = 0.017;
/** Under this the controls take their small size: the page is drawn at half the size it has at 1080p. */
export const SMALL = '(max-width: 1199px), (max-height: 699px)';

export interface Around {
  readonly update: () => void;
}

export interface AroundParts {
  readonly page: HTMLElement;
  readonly tabs: HTMLElement;
  /** The card beside the To or the Cc line, and that line's field when one has the focus. */
  readonly card: HTMLElement;
  readonly field: () => HTMLElement | null;
  readonly slips: Slips;
  readonly status: HTMLElement;
  readonly corner: HTMLElement;
}

export function mountAround(stage: Stage, parts: AroundParts): Around {
  const { camera, textArea } = stage;
  const small = matchMedia(SMALL);
  const at = new THREE.Vector3();
  const seen = new THREE.Vector3(NaN, NaN, NaN);
  const seal = need(stage.model.parchment, 'seal_spot');
  let dirty = true;

  const window2d = (world: THREE.Vector3): [number, number] => {
    world.project(camera);
    return [((world.x + 1) / 2) * innerWidth, ((1 - world.y) / 2) * innerHeight];
  };
  /** Page px to window px. */
  const onPage = (u: number, v: number) => window2d(textArea.localToWorld(at.set((u - PAGE.width / 2) * PX, (PAGE.height / 2 - v) * PX, 0)));

  const px = (e: HTMLElement, name: 'left' | 'top' | 'right' | 'bottom' | 'marginLeft' | 'maxWidth', value: number | null) => {
    const text = value === null ? '' : `${Math.round(value)}px`;
    if (e.style[name] !== text) e.style[name] = text;
  };

  // each tab ends on the sheet's own slanting edge
  const placeTabs = () => {
    if (parts.tabs.hidden) return;
    const top = onPage(LEFT_SIDE, 0);
    const foot = onPage(LEFT_SIDE, PAGE.height);
    const edge = (y: number) => top[0] + ((foot[0] - top[0]) * (y - top[1])) / (foot[1] - top[1]);
    const start = Math.max(6, Math.min(top[1] + (small.matches ? -14 : 6), innerHeight - parts.tabs.offsetHeight - 6));
    px(parts.tabs, 'top', start);
    for (const tab of parts.tabs.children) {
      if (!(tab instanceof HTMLElement) || tab.offsetHeight === 0) continue;
      const over = tab.classList.contains('counter') ? -10 : small.matches ? 8 : 16;
      px(tab, 'marginLeft', Math.max(4, edge(start + tab.offsetTop + tab.offsetHeight / 2) - tab.offsetWidth + over));
    }
  };

  const placeCard = () => {
    const field = parts.field();
    if (parts.card.hidden || !field) return;
    const line = field.getBoundingClientRect();
    const [x] = onPage(-90, 20);
    px(parts.card, 'right', innerWidth - Math.max(x, parts.card.offsetWidth + 4));
    px(parts.card, 'top', Math.min(line.top - 10, innerHeight - parts.card.offsetHeight - 6));
  };

  /**
   * The slips stand in a row under the page, centred on it unless the corner's tags are in the way. A slip that
   * has no room there goes over the corner, right of the page's foot. None reaches over the warm wax: it is the
   * countdown. The status line gives way to the waits.
   */
  const placeSlips = () => {
    const slips = parts.slips.shown();
    const gap = small.matches ? 6 : 12;
    const side = small.matches ? 8 : 18;
    const cornerBox = parts.corner.getBoundingClientRect();
    const waxLeft = window2d(seal.getWorldPosition(at).add(new THREE.Vector3(-WAX, 0, 0)))[0];
    const waxFoot = window2d(seal.getWorldPosition(at).add(new THREE.Vector3(0, 0, WAX)))[1];
    const settings = parts.corner.querySelector<HTMLElement>('#settings-card:not([hidden])');
    const band = settings && settings.getBoundingClientRect().right < cornerBox.right - 40 ? settings.getBoundingClientRect() : null;
    const rowRight = (cornerBox.width > 0 ? cornerBox.left : innerWidth) - side;
    const warm = slips.some((s) => s.dataset['wait'] === 'seal');

    let row: HTMLElement[] = [];
    let width = 0;
    let height = 0;
    const above: HTMLElement[] = [];
    let limit = rowRight - side;
    for (const slip of slips) {
      px(slip, 'maxWidth', small.matches ? limit : Math.min(760, limit));
      const w = slip.offsetWidth;
      const fits = !band && width + (row.length ? gap : 0) + w <= limit;
      if (fits) {
        // a slip tall enough to reach the wax stays left of it
        const bottomRoom = innerHeight - waxFoot - (small.matches ? 7 : 22);
        if (warm && slip.offsetHeight > bottomRoom) {
          limit = Math.min(limit, waxLeft - 8 - side);
          px(slip, 'maxWidth', limit);
        }
        width += (row.length ? gap : 0) + slip.offsetWidth;
        height = Math.max(height, slip.offsetHeight);
        row.push(slip);
      } else above.push(slip);
    }
    let left = Math.max(side, Math.min(innerWidth / 2 - width / 2, side + limit - width));
    for (const slip of row) {
      px(slip, 'left', left);
      px(slip, 'right', null);
      px(slip, 'bottom', small.matches ? 7 : 22);
      left += slip.offsetWidth + gap;
    }
    // over the corner, and over the row too where that reaches under it
    let bottom = Math.max(innerHeight - cornerBox.top, above.length && row.length ? height + (small.matches ? 7 : 22) : 0) + gap;
    for (const slip of above) {
      const footRight = onPage(PAGE.width, PAGE.height)[0];
      px(slip, 'maxWidth', Math.max(280, innerWidth - side - footRight - 12));
      px(slip, 'left', null);
      px(slip, 'right', side);
      px(slip, 'bottom', bottom);
      bottom += slip.offsetHeight + gap;
    }
  };

  /**
   * What can be pressed on the page is 24 px on the screen. `--hit` is that in page px. `--tap` is what a line
   * gives it: in a small window the page has no room for all of it, and the press reaches past the line.
   */
  const setTap = () => {
    const a = onPage(540, 100)[1];
    const scale = (onPage(540, 200)[1] - a) / 100;
    const root = document.documentElement.style;
    root.setProperty('--hit', `${Math.round(Math.max(50, 24.5 / scale))}px`);
    root.setProperty('--tap', `${Math.round(Math.min(100, Math.max(50, 24.5 / scale)))}px`);
  };

  const touch = () => {
    dirty = true;
  };
  const resized = new ResizeObserver(touch);
  for (const e of [parts.tabs, parts.card, parts.corner, parts.status]) resized.observe(e);
  const changed = new MutationObserver(touch);
  changed.observe(parts.status.parentElement!, { childList: true });
  changed.observe(parts.status, { attributes: true, attributeFilter: ['class'], childList: true });
  changed.observe(parts.corner, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  changed.observe(parts.tabs, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
  addEventListener('resize', touch);
  parts.page.addEventListener('focusin', touch);
  void document.fonts.ready.then(touch);

  return {
    update: () => {
      const moved = !camera.position.equals(seen);
      if (!moved && !dirty) return;
      seen.copy(camera.position);
      if (dirty) {
        setTap();
        document.documentElement.style.setProperty('--corner-width', `${parts.corner.offsetWidth}px`);
      }
      dirty = false;
      placeTabs();
      placeCard();
      placeSlips();
    },
  };
}
