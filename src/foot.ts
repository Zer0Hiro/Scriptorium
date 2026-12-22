// Where a scrolled page ends. The text area stops just above the weights and the painted vine, so a row or a
// line cut in half there reads as a fault. This finds how much to hide so that the last one shows whole.

/** Page px. Up to this height a thing shows whole or not at all: a list row, a heading, a file tag. */
const WHOLE = 170;

/** The top of the highest thing that `foot` would cut in two, or `foot`. `origin` is where offsetTop counts from. */
function cutIn(parent: HTMLElement, origin: number, foot: number): number {
  let cut = foot;
  for (const child of parent.children) {
    if (!(child instanceof HTMLElement)) continue;
    const top = origin + child.offsetTop;
    const height = child.offsetHeight;
    if (height === 0 || top >= foot - 1 || top + height <= foot + 1) continue;
    if (height <= WHOLE) cut = Math.min(cut, top);
    else if ([...child.childNodes].some((n) => n instanceof Text && n.data.trim())) {
      const style = getComputedStyle(child);
      const line = parseFloat(style.lineHeight);
      const start = top + child.clientTop + parseFloat(style.paddingTop);
      cut = Math.min(cut, start + Math.floor((foot - start + 1) / line) * line);
    } else {
      const inner = [...child.children].some((c) => c instanceof HTMLElement && c.offsetParent === child);
      cut = Math.min(cut, cutIn(child, inner ? top + child.clientTop : origin, foot));
    }
  }
  return cut;
}

/** How many page px at the foot of a scrolling box to hide. 0 when nothing small is cut there. */
function footCut(box: HTMLElement): number {
  const edge = box.scrollTop + box.clientHeight;
  // columns end their lines at different heights, so look again from each new foot
  let foot = edge;
  for (let next = cutIn(box, 0, foot); next < foot; next = cutIn(box, 0, foot)) {
    foot = next;
    if (edge - foot > 1.5 * WHOLE) return 0;
  }
  return edge - foot;
}

/** Keeps the foot of `box` whole. Call it every frame: it looks again only when the box has scrolled or changed. */
export function mountFoot(box: HTMLElement): () => void {
  let seen: readonly unknown[] = [];
  return () => {
    if (box.hidden) return;
    const now = [box.scrollTop, box.scrollHeight, box.firstElementChild];
    if (now.every((v, i) => v === seen[i])) return;
    seen = now;
    const cut = footCut(box);
    box.style.clipPath = cut > 0 ? `inset(0 0 ${cut}px)` : '';
  };
}
