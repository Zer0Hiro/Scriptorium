// Every icon of the controls, drawn for Scriptorium on a 24 px grid. `f` is the spot of colour, `l` a line
// with no fill, the rest are parts with a colour of their own. Constant markup: no outside text comes near it.
const DRAWN = {
quill: '<path class="f" d="M20.5 3C13.5 3.4 8.6 7.6 7 14.6l2.6 1.9c6-1.2 10.2-5.7 10.9-13.5z"/><path class="l" d="M3.6 21 15 8.6M9.6 16.5l5.6-.9M12 13.4l5.6-1.2"/>',
  up: '<path class="l" d="M12 20V5M5.8 11 12 4.6 18.2 11"/>',
  down: '<path class="l" d="M12 4v15M5.8 13 12 19.4 18.2 13"/>',
  left: '<path class="l" d="M20 12H5M11 5.8 4.6 12l6.4 6.2"/>',
  right: '<path class="l" d="M4 12h15M13 5.8 19.4 12 13 18.2"/>',
  pile: '<path class="f" d="M5.5 4.2h15v9.6h-15z"/><path class="f" d="M3 9.2h15v10.6H3z"/><path class="l" d="m3 9.4 7.5 5.8L18 9.4"/>',
  reply: '<path class="f" d="M10.4 4.8 3.4 11l7 6.4v-3.9c5.2-.1 8.2 1.5 10.2 5.7.5-7-3.3-10.6-10.2-10.9z"/>',
  replyAll: '<path class="f" d="M12.6 5.2 6.9 11l5.7 5.9v-3.5c4.3-.1 6.7 1.3 8.3 5.1.4-6.1-2.6-9.4-8.3-9.7z"/><path class="l" d="M8 5.2 2.3 11 8 16.9"/>',
  forward: '<path class="f" d="m13.6 4.8 7 6.2-7 6.4v-3.9c-5.2-.1-8.2 1.5-10.2 5.7-.5-7 3.3-10.6 10.2-10.9z"/>',
  ribbon: '<path class="f" d="M8.6 13 6.8 21.2l5.2-2.7 5.2 2.7L15.4 13"/><circle class="f" cx="12" cy="8.6" r="5.6"/><path class="l" d="m9.7 8.7 1.7 1.7 3-3.4"/>',
  words: '<path class="f" d="M5 3h14v18H5z"/><path class="l" d="M8 8h8M8 12h8M8 16h5"/>',
  sealed: '<path class="f" d="M2.6 5.4h18.8v13.4H2.6z"/><path class="l" d="m2.8 5.8 9.2 7 9.2-7"/><circle class="wax" cx="12" cy="12.8" r="3.3"/>',
  opened: '<path class="f" d="M3.4 10.2 12 4l8.6 6.2v9.6H3.4z"/><path class="l" d="m3.6 10.4 8.4 5.8 8.4-5.8"/>',
  ribboned: '<path class="f" d="M2.6 5.4h18.8v13.4H2.6z"/><path class="band" d="M10.6 5.4h2.8v13.4h-2.8zM2.6 10.7h18.8v2.7H2.6z"/><circle class="wax" cx="12" cy="12" r="3.2"/>',
  leaflet: '<path class="f" d="M5 3h14v18H5z"/><path class="l" d="M8 6.5h8M8 16h3M13 16h3M8 18.3h3M13 18.3h3"/><path class="band" d="M8.5 9h7v4.5h-7z"/>',
  unsent: '<path class="f" d="M2.6 7.4h13.8v10.4H2.6z"/><path class="l" d="m2.8 7.8 6.7 5 6.7-5"/><circle class="face" cx="17.6" cy="8.2" r="4.6"/><path class="l" d="M17.6 5.8v2.6l1.7 1"/>',
  person: '<path class="f" d="M4 20.6c.4-5 3.4-7.3 8-7.3s7.6 2.3 8 7.3z"/><circle class="f" cx="12" cy="8" r="4.6"/>',
  cog: '<path class="f" d="m10.5 2.8-.5 2.5-1.9.8-2.2-1.4-2 2 1.4 2.2-.8 1.9-2.2.5v3l2.2.5.8 1.9-1.4 2.2 2 2 2.2-1.4 1.9.8.5 2.2h3l.5-2.2 1.9-.8 2.2 1.4 2-2-1.4-2.2.8-1.9 2.2-.5v-3l-2.2-.5-.8-1.9 1.4-2.2-2-2-2.2 1.4-1.9-.8-.5-2.5z"/><circle class="face" cx="12" cy="12.3" r="3"/>',
  bell: '<path class="f" d="M12 4.6c-3 0-4.6 2.2-4.6 5.5 0 2.7-.7 4.9-2 6.7h13.2c-1.3-1.8-2-4-2-6.7 0-3.3-1.6-5.5-4.6-5.5z"/><path class="l" d="M12 2.6v2M10.2 19.4a1.9 1.9 0 0 0 3.6 0"/>',
  file: '<path class="f" d="M5 2.8h9.4L19 7.6v13.6H5z"/><path class="l" d="M14.2 3v4.8H19"/>',
  clip: '<path class="l" d="m19.5 11-7.7 7.8a4.6 4.6 0 0 1-6.6-6.5l8-8.1a3.1 3.1 0 0 1 4.5 4.3l-8 8.1a1.6 1.6 0 0 1-2.3-2.2l7-7.2"/>',
  save: '<path class="l" d="M12 3.5v10.8M7.4 10 12 14.6 16.6 10M4 16v4.5h16V16"/>',
  folder: '<path class="f" d="M2.8 5h7l2 2.5h9.4V19H2.8z"/>',
  close: '<path class="l" d="m6 6 12 12M18 6 6 18"/>',
  look: '<path class="l" d="M19.6 12a7.6 7.6 0 1 1-2.4-5.5M19.8 3v4.6h-4.6"/>',
  warn: '<path class="f" d="M12 3 2.6 20.2h18.8z"/><path class="l" d="M12 9.2v5M12 16.9v.3"/>',
  check: '<path class="l" d="m4.5 12.6 5 5L19.5 6.6"/>',
  link: '<path class="l" d="M13.5 4.5h6v6M19 5l-8.5 8.5M10 6H4.5v13.5H18V14"/>',
  undo: '<path class="l" d="M4 9.5h10.5a5 5 0 0 1 0 10H8M8.5 4.5 3.6 9.5l4.9 5"/>',
  muted: '<path class="f" d="M12 4.6c-3 0-4.6 2.2-4.6 5.5 0 2.7-.7 4.9-2 6.7h13.2c-1.3-1.8-2-4-2-6.7 0-3.3-1.6-5.5-4.6-5.5z"/><path class="l" d="M12 2.6v2M10.2 19.4a1.9 1.9 0 0 0 3.6 0M3.5 3.5l17 17"/>',
  printed: '<path class="f" d="M5 3h14v18H5z"/><path class="l" d="M8 7h8M8 11h3.5v3.5H8zM14 11h2M14 14h2M8 18h8"/>',
} as const;

export type IconName = keyof typeof DRAWN;

const made = new Map<IconName, SVGElement>();

/** A new copy of the icon, hidden from assistive technology: the control beside it has the words. */
export function icon(name: IconName): SVGElement {
  let svg = made.get(name);
  if (!svg) {
    const holder = document.createElement('template');
    holder.innerHTML = `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true">${DRAWN[name]}</svg>`;
    svg = holder.content.firstElementChild as SVGElement;
    made.set(name, svg);
  }
  return svg.cloneNode(true) as SVGElement;
}
