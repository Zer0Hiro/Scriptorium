// A letter's words, made safe to put in the page. HTML goes through DOMPurify in the renderer, because
// the parser that sanitises must be the parser that renders. Nothing a letter carries can load anything:
// no style sheets, frames or scripts, and no picture with an address. Pictures leave as empty slots; the
// addresses go to the caller, and main alone fetches what may be fetched.
//
// A letter a company laid out is printed: its look (inline styles and the old presentational attributes)
// is taken off every element in pass 1, parsed off the page in pass 2, surveyed for which type stands on
// which ground in pass 3, and written back in pass 4 as numbers and fixed words through the CSSOM. No text
// a sender wrote is ever a style's value. See "Step 8 spec" in CLAUDE.md.
import createDOMPurify from 'dompurify';
import {
  FONT_SIZES, KEYWORD_SIZES, PRINT, fontPx, groundDensity, lengthPx, lineAlpha, luma, px, ramp, textDensity, type Rgb, type Under,
} from './print';

export type PictureSource = { kind: 'cid'; cid: string } | { kind: 'remote'; url: string };
export interface FoundPicture {
  slot: number;
  source: PictureSource;
  alt: string;
  width: number | null;
  height: number | null;
  /** The ground the sender set it on. A cut-out picture on a dark ground gets a plate of its own kind. */
  on: 'paper' | 'dark';
  /** The address of a link that held this picture and nothing else. */
  link: string | null;
}
/** How long each pass took, for the dev hook: never a colour, an address or a word. */
export interface PrintStats {
  elements: number;
  ms: { parse: number; purify: number; read: number; survey: number; write: number };
  longestSlice: number;
}
export interface Sanitised {
  form: 'printed' | 'written';
  fragment: DocumentFragment;
  pictures: FoundPicture[];
  /** The sender's letter was light type on dark grounds, and is printed the other way round. */
  reversed: boolean;
  /** What the sender's body said, for the box the fragment goes in. */
  dir: 'ltr' | 'rtl' | null;
  lang: string | null;
  /** Too large to print, or too costly to parse: shown written, with a line that says so. */
  tooLarge: boolean;
  stats: PrintStats;
}

const ALLOWED_TAGS = [
  'p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'center', 'font', 'small', 'sub', 'sup',
];
/** Read by the hooks and taken off: none of these reaches the page as an attribute. `background` is not here, and goes. */
const LOOK = ['style', 'bgcolor', 'color', 'size', 'align', 'valign', 'width', 'height', 'cellpadding', 'cellspacing', 'border'] as const;
type LookName = (typeof LOOK)[number];
type Look = Partial<Record<LookName | 'src', string>>;
// `src` is not here and never will be: the hooks take it before the allow-list runs
const ALLOWED_ATTR = ['href', 'dir', 'lang', 'alt', 'colspan', 'rowspan', 'data-n'];
const BLOCKS = new Set(['P', 'DIV', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'CENTER', 'CAPTION']);
const TABLE_TAGS = new Set(['TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION']);
const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;
/** A link's text that is itself an address, so it may claim to go somewhere it does not. */
const ADDRESS_LIKE = /^(?:https?:\/\/|www\.)\S+$|^[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/i;
/** A declared side this small is a tracking pixel: never fetched, never counted. */
const PIXEL_MAX = 2;
/** More elements than this after pass 1: the letter is shown written. */
const ELEMENTS_MAX = 5000;
/**
 * Parsing a letter costs more than this, or makes more elements than this: it is shown as its words, taken
 * from the HTML without parsing it. A newsletter of 473 kB parses in 7.5 ms to 4,837 elements. Some shapes
 * cost the parser time that grows with the square of their size: 60,000 unclosed `<b>` take 4.7 s.
 */
const PARSE_MS_MAX = 100;
const PARSE_ELEMENTS_MAX = 10_000;
/** The parser is fed this many characters at a time, and yields to the page after about PARSE_SLICE_MS. */
const PARSE_PIECE = 2048;
const PARSE_SLICE_MS = 4;
/** Passes 2 to 4 yield to the page after this many elements. */
const SLICE = 100;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

// ---- pass 1: an instance of our own, so these hooks never touch another caller. The hooks run inside
// one synchronous `sanitize` call, so `taking` is always the letter being sanitised.
const purify = createDOMPurify(window);
interface Taking {
  looks: WeakMap<Element, Look>;
  page: Look & { dir?: string | null; lang?: string | null; text?: string | null };
  bySerial: Look[];
}
let taking: Taking | null = null;

purify.addHook('uponSanitizeAttribute', (node, data) => {
  if (!taking) return;
  const name = data.attrName;
  if (name === 'data-n') {
    data.keepAttr = false; // ours alone: a sender's data-n would point at another element's look
    return;
  }
  if (node.nodeName === 'IMG' && name === 'src') {
    lookOf(node).src = data.attrValue;
    data.keepAttr = false;
    return;
  }
  if (!(LOOK as readonly string[]).includes(name)) return;
  (node.nodeName === 'BODY' ? taking.page : lookOf(node))[name as LookName] = data.attrValue;
  data.keepAttr = false;
});
purify.addHook('uponSanitizeElement', (node) => {
  if (!taking || node.nodeName !== 'BODY' || !(node instanceof Element)) return;
  const root = node.ownerDocument.documentElement;
  taking.page.dir = node.getAttribute('dir') ?? root.getAttribute('dir');
  taking.page.lang = node.getAttribute('lang') ?? root.getAttribute('lang');
  taking.page.text = node.getAttribute('text');
});
// the fragment's nodes are copies of the inert ones: carry each look across by a serial number
purify.addHook('afterSanitizeAttributes', (node) => {
  if (!taking || node.nodeType !== Node.ELEMENT_NODE) return;
  const look = taking.looks.get(node as Element);
  if (!look) return;
  (node as Element).setAttribute('data-n', String(taking.bySerial.length));
  taking.bySerial.push(look);
});
function lookOf(node: Element): Look {
  let look = taking!.looks.get(node);
  if (!look) taking!.looks.set(node, (look = {}));
  return look;
}

// ---- pass 2's tools
let paint: OffscreenCanvasRenderingContext2D | null = null;
/** Any CSS colour as [r, g, b], or null. The canvas is the browser's own colour parser. */
function colour(value: string | null | undefined): Rgb | null {
  let v = String(value ?? '').trim().toLowerCase();
  if (!v || v === 'inherit' || v === 'currentcolor' || v === 'initial' || v === 'unset' || v === 'transparent') return null;
  if (/^[0-9a-f]{6}$/.test(v) || /^[0-9a-f]{3}$/.test(v)) v = '#' + v; // bgcolor="FFFFFF"
  paint ??= new OffscreenCanvas(1, 1).getContext('2d');
  if (!paint) return null;
  paint.fillStyle = '#010203';
  paint.fillStyle = v;
  const out = String(paint.fillStyle);
  if (out === '#010203' && v !== '#010203') return null;
  if (out.startsWith('#')) return [1, 3, 5].map((i) => parseInt(out.slice(i, i + 2), 16)) as unknown as Rgb;
  const m = (out.match(/[\d.]+/g) ?? []).map(Number);
  if (m.length < 3 || (m[3] ?? 1) < 0.5) return null; // a nearly clear colour is no colour
  return [m[0]!, m[1]!, m[2]!];
}

/** What one element declared, in the mail's own units. Numbers and words from fixed lists only. */
interface Read {
  look: Look;
  bg: Rgb | null;
  fg: Rgb | null;
  /** The type size this element has in the mail, in px, worked out against the size around it. */
  mailPx: number;
  sized: boolean;
  lineRatio: number | null;
  weight: string;
  italic: string;
  deco: string;
  transform: string;
  white: string;
  direction: string;
  display: string;
  float: string;
  collapse: string;
  align: string | null;
  alignAttr: string | null;
  valign: string | null;
  width: string;
  maxWidth: string;
  height: number | null;
  pad: (number | null)[];
  margin: (number | 'auto' | null)[];
  border: { w: number; style: string; colour: Rgb | null }[];
  radius: number | null;
  cellpadding: number | null;
  cellspacing: number | null;
}

const intOf = (v: string | undefined): number | null => {
  const n = v === undefined ? NaN : Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

/** Reads one look with the browser's CSS parser on an element that is never in a document. Null: hidden. */
function readLook(probe: HTMLElement, el: Element, look: Look, aroundPx: number): Read | null {
  probe.style.cssText = look.style ?? '';
  const s = probe.style;
  if (s.display === 'none' || s.visibility === 'hidden' || (s.opacity !== '' && Number(s.opacity) < 0.1)) return null;
  if (((px(s.maxHeight) === 0 || px(s.height) === 0) && s.overflow === 'hidden') || /mso-hide\s*:\s*all/i.test(look.style ?? '')) return null;
  const rel = /^[\d.]+(em|%)$/.test(s.fontSize) ? (parseFloat(s.fontSize) / (s.fontSize.endsWith('%') ? 100 : 1)) * aroundPx : null;
  const fontSize =
    px(s.fontSize) ?? KEYWORD_SIZES[s.fontSize] ?? (el.tagName === 'FONT' && look.size ? FONT_SIZES[Math.min(7, Math.max(1, intOf(look.size) ?? 3)) - 1]! : null);
  const mailPx = fontSize ?? rel ?? aroundPx;
  const linePx = px(s.lineHeight);
  const widthAttr = look.width ?? '';
  return {
    look,
    bg: colour(s.backgroundColor) ?? colour(look.bgcolor),
    fg: colour(s.color) ?? (el.tagName === 'FONT' ? colour(look.color) : null),
    mailPx,
    sized: fontSize !== null || rel !== null,
    lineRatio: /^[\d.]+$/.test(s.lineHeight) ? Number(s.lineHeight) : linePx !== null && mailPx ? linePx / mailPx : null,
    weight: s.fontWeight,
    italic: s.fontStyle,
    deco: s.textDecorationLine || s.textDecoration,
    transform: s.textTransform,
    white: s.whiteSpace,
    direction: s.direction,
    display: s.display,
    float: s.float,
    collapse: s.borderCollapse,
    align: s.textAlign || null,
    alignAttr: (look.align ?? '').toLowerCase() || null,
    valign: s.verticalAlign || (look.valign ?? '').toLowerCase() || null,
    width: s.width || (widthAttr ? (/%$/.test(widthAttr) ? widthAttr : `${intOf(widthAttr) ?? ''}px`) : ''),
    maxWidth: s.maxWidth,
    height: px(s.height) ?? (look.height && !/%$/.test(look.height) ? intOf(look.height) : null),
    pad: SIDES.map((side) => px(s.getPropertyValue(`padding-${side.toLowerCase()}`))),
    margin: SIDES.map((side) => {
      const v = s.getPropertyValue(`margin-${side.toLowerCase()}`);
      return v === 'auto' ? 'auto' : px(v);
    }),
    border: SIDES.map((side) => {
      const style = s.getPropertyValue(`border-${side.toLowerCase()}-style`);
      return {
        w: px(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) ?? (style && style !== 'none' ? 1 : 0),
        style,
        colour: colour(s.getPropertyValue(`border-${side.toLowerCase()}-color`)),
      };
    }),
    radius: px(s.borderTopLeftRadius),
    cellpadding: intOf(look.cellpadding),
    cellspacing: intOf(look.cellspacing),
  };
}

/** Lets the page draw a frame. */
const yieldToPage = (): Promise<void> => {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return scheduler?.yield ? scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0));
};

class Aborted extends Error {}

/** Has words of its own: a text node that is a direct child and not white space. */
const ownWords = (el: Element) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && /\S/.test((n as Text).data));

/** The host a link really goes to, or null for one that is not a web address. */
function hostOf(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host : null;
  } catch {
    return null;
  }
}

function sourceOf(src: string, width: number | null, height: number | null): PictureSource | null {
  if (/^cid:/i.test(src)) {
    let cid = src.slice(4).trim();
    try {
      cid = decodeURIComponent(cid);
    } catch {
      // keep it as written
    }
    return cid ? { kind: 'cid', cid } : null;
  }
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null; // data:, javascript: and the rest
  if ((width !== null && width <= PIXEL_MAX) || (height !== null && height <= PIXEL_MAX)) return null;
  return { kind: 'remote', url: url.href };
}

/** One ground: what the type on it is, counted by letters. */
interface Ground {
  el: Element | null;
  luma: number;
  /** The sender's own luma, unturned, for telling where a picture stood. */
  senderLuma: number;
  light: number;
  dark: number;
  page: boolean;
}
const under = (g: Ground): Under => (g.page ? 'dark' : g.light > g.dark ? 'light' : g.light + g.dark ? 'dark' : 'nothing');

/**
 * Parses the letter on an inert document, fed a piece at a time, yielding to the page between slices. The
 * parser is Chromium's, as DOMPurify's own would be. Null when the letter costs more than PARSE_MS_MAX of
 * parsing or makes more than PARSE_ELEMENTS_MAX elements: it is then shown as its words.
 */
async function parseInSlices(html: string, signal: AbortSignal, stats: PrintStats): Promise<HTMLElement | null> {
  const doc = document.implementation.createHTMLDocument('');
  doc.open();
  const all = doc.getElementsByTagName('*');
  for (let at = 0; at < html.length; ) {
    const start = performance.now();
    do {
      doc.write(html.slice(at, at + PARSE_PIECE));
      at += PARSE_PIECE;
    } while (at < html.length && performance.now() - start < PARSE_SLICE_MS);
    const ms = performance.now() - start;
    stats.ms.parse += ms;
    stats.longestSlice = Math.max(stats.longestSlice, ms);
    if (stats.ms.parse > PARSE_MS_MAX || all.length > PARSE_ELEMENTS_MAX) return null;
    await yieldToPage();
    if (signal.aborted) throw new DOMException('The letter left the page.', 'AbortError');
  }
  doc.close();
  const { body, documentElement: root } = doc;
  // the hooks read these off the body: DOMPurify's own document is not the letter's
  for (const name of ['dir', 'lang']) if (!body.hasAttribute(name) && root.hasAttribute(name)) body.setAttribute(name, root.getAttribute(name)!);
  return body;
}

/** Elements whose start or end is a line break in a letter's words. */
const BREAKS = new Set(['br', 'p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'blockquote', 'pre', 'hr', 'center', 'ul', 'ol', 'caption']);
/** Elements whose content is not words. */
const NOT_WORDS = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'template', 'noscript', 'iframe', 'noembed', 'noframes', 'svg', 'math']);

/**
 * A letter's words, taken from its HTML without parsing it: tags become nothing or a line break. One pass
 * with indexOf, so no shape of HTML costs more than its length. Entities are turned into characters by the
 * parser on a string that holds no tag.
 */
function wordsOf(html: string): DocumentFragment {
  const lower = html.toLowerCase();
  let out = '';
  for (let i = 0; i < html.length; ) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    const tag = /^<(\/?)([a-z][a-z0-9-]*)/.exec(lower.slice(lt, lt + 40));
    const gt = html.indexOf('>', lt);
    if (!tag || gt < 0) {
      out += '<'; // a `<` that starts no tag is a character: it is escaped before the entities are read
      i = lt + 1;
      continue;
    }
    const name = tag[2]!;
    if (BREAKS.has(name)) out += '\n';
    else if (name === 'td' || name === 'th') out += ' ';
    i = gt + 1;
    if (!tag[1] && NOT_WORDS.has(name)) {
      const end = lower.indexOf(`</${name}`, i);
      i = end < 0 ? html.length : (lower.indexOf('>', end) + 1 || html.length);
    }
  }
  const words = out.replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n[\n ]*/g, (gap) => (gap.split('\n').length > 2 ? '\n\n' : '\n')).trim();
  const decoder = document.implementation.createHTMLDocument('');
  decoder.body.innerHTML = words.replaceAll('<', '&lt;'); // no tag can be in it: only entities are read
  const box = document.createElement('div');
  box.style.whiteSpace = 'pre-wrap';
  box.style.unicodeBidi = 'plaintext';
  box.style.textAlign = 'start';
  box.append(plainText(decoder.body.textContent ?? ''));
  const fragment = document.createDocumentFragment();
  fragment.append(box);
  return fragment;
}

export async function sanitiseHtml(html: string, signal: AbortSignal): Promise<Sanitised> {
  const stats: PrintStats = { elements: 0, ms: { parse: 0, purify: 0, read: 0, survey: 0, write: 0 }, longestSlice: 0 };
  const body = await parseInSlices(html, signal, stats);
  if (!body) return { form: 'written', fragment: wordsOf(html), pictures: [], reversed: false, dir: null, lang: null, tooLarge: true, stats };
  let sliceStart = performance.now();
  /** Called once an element: every SLICE elements it yields, and stops when the letter left the page. */
  let count = 0;
  const tick = async () => {
    if (++count % SLICE !== 0) return;
    stats.longestSlice = Math.max(stats.longestSlice, performance.now() - sliceStart);
    await yieldToPage();
    if (signal.aborted) throw new Aborted();
    sliceStart = performance.now();
  };

  // ---- pass 1: DOMPurify, one piece of work
  let t = performance.now();
  const took: Taking = { looks: new WeakMap(), page: {}, bySerial: [] };
  taking = took;
  let fragment: DocumentFragment;
  try {
    fragment =
      purify.sanitize(body, {
        RETURN_DOM_FRAGMENT: true,
        ALLOWED_TAGS,
        ALLOWED_ATTR,
        ALLOW_DATA_ATTR: false,
        ALLOW_ARIA_ATTR: false,
        ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
        // without this DOMPurify tests these against the URI expression above and drops every one
        ADD_URI_SAFE_ATTR: ['dir', 'lang', 'colspan', 'rowspan', 'data-n', ...LOOK],
        ADD_FORBID_CONTENTS: ['style', 'script', 'title', 'head'], // on top of DOMPurify's own list
      }) ?? document.createDocumentFragment();
  } finally {
    taking = null;
  }
  stats.ms.purify = performance.now() - t;
  stats.longestSlice = Math.max(stats.longestSlice, stats.ms.purify);
  sliceStart = performance.now();
  const page = took.page;
  const dir = page.dir === 'rtl' || page.dir === 'ltr' ? page.dir : null;
  const lang = page.lang && /^[A-Za-z]{1,8}(-[A-Za-z0-9]{1,8})*$/.test(page.lang) ? page.lang : null;
  const elements = [...fragment.querySelectorAll('*')];
  const tooLarge = elements.length > ELEMENTS_MAX;

  try {
    // ---- pass 2: read every look, and remove what is hidden with everything in it
    t = performance.now();
    const probe = document.createElement('span');
    const read = new Map<Element, Read>();
    probe.style.cssText = page.style ?? '';
    const pageBg = colour(probe.style.backgroundColor) ?? colour(page.bgcolor) ?? WHITE;
    const pageFg = colour(probe.style.color) ?? colour(page.text) ?? BLACK;
    const pagePx = px(probe.style.fontSize) ?? 16;
    const gone = new Set<Node>();
    for (const el of elements) {
      await tick();
      if (el.parentNode && gone.has(el.parentNode)) {
        gone.add(el);
        continue;
      }
      const n = el.getAttribute('data-n');
      el.removeAttribute('data-n');
      const look = n === null ? {} : (took.bySerial[Number(n)] ?? {});
      const around = (el.parentElement && read.get(el.parentElement)?.mailPx) ?? pagePx;
      const d = readLook(probe, el, look, around);
      if (!d) {
        gone.add(el);
        el.remove();
        continue;
      }
      read.set(el, d);
      // Type of 1 px or less hides the element's own text, not what is in it: MJML mail puts
      // font-size 0 on every column wrapper to close the gaps between columns.
      if (d.mailPx <= 1) for (const c of [...el.childNodes]) if (c.nodeType === Node.TEXT_NODE && /\S/.test((c as Text).data)) c.remove();
    }
    const kept = elements.filter((el) => read.has(el));
    stats.elements = kept.length;
    stats.ms.read = performance.now() - t;

    // the page chain: the body's own wrappers, down to the first element with more than one thing in it.
    // Their grounds are the sender's idea of a page, and the page here is the parchment.
    const pageChain = new Set<Element>();
    for (let at: ParentNode = fragment; ; ) {
      const kids = [...at.childNodes].filter((c) => c.nodeType === Node.ELEMENT_NODE || (c.nodeType === Node.TEXT_NODE && /\S/.test((c as Text).data)));
      if (kids.length !== 1 || kids[0]!.nodeType !== Node.ELEMENT_NODE) break;
      const only = kids[0] as Element;
      pageChain.add(only);
      at = only;
    }

    // ---- pass 3: which type stands on which ground. Elements come parent first, so each takes its
    // ground and its colour from its parent's.
    t = performance.now();
    const survey = async (flip: boolean) => {
      const L = (c: Rgb) => (flip ? 1 - luma(c) : luma(c));
      const root: Ground = { el: null, luma: L(pageBg), senderLuma: luma(pageBg), light: 0, dark: 0, page: true };
      const typeOf = new Map<Element | DocumentFragment, { ground: Ground; fg: number }>([[fragment, { ground: root, fg: L(pageFg) }]]);
      let onDark = 0;
      let total = 0;
      const count = (node: Element | DocumentFragment) => {
        const { ground, fg } = typeOf.get(node)!;
        for (const child of node.childNodes) {
          if (child.nodeType !== Node.TEXT_NODE) continue;
          const n = (child as Text).data.replace(/\s+/g, '').length;
          if (!n) continue;
          total += n;
          if (fg > ground.luma) {
            ground.light += n;
            if (ground.luma < PRINT.darkLuma) onDark += n;
          } else ground.dark += n;
        }
      };
      count(fragment);
      for (const el of kept) {
        await tick();
        const d = read.get(el)!;
        const parent = typeOf.get(el.parentElement ?? fragment) ?? typeOf.get(fragment)!;
        const ground: Ground = d.bg ? { el, luma: L(d.bg), senderLuma: luma(d.bg), light: 0, dark: 0, page: pageChain.has(el) } : parent.ground;
        typeOf.set(el, { ground, fg: d.fg ? L(d.fg) : parent.fg });
        count(el);
      }
      return { typeOf, share: total ? onDark / total : 0, L };
    };
    let seen = await survey(false);
    const reversed = seen.share > PRINT.negativeShare;
    if (reversed) seen = await survey(true);
    const typeOf = (el: Element) => seen.typeOf.get(el)!;

    // laid out: a table, a ground or a border that is printed, or a remote picture. A blockquote's border
    // does not count: Gmail quotes with one.
    const laidOut = kept.some((el) => {
      const d = read.get(el)!;
      if (el.tagName === 'TABLE') return true;
      if (el.tagName === 'IMG') return /^https?:\/\//i.test(d.look.src ?? '');
      const { ground } = typeOf(el);
      if (d.bg && ground.el === el && !ground.page && groundDensity(ground.luma, under(ground)) > PRINT.groundMin) return true;
      return el.tagName !== 'BLOCKQUOTE' && d.border.some((b) => b.w > 0 && /^(solid|dashed|dotted|double)$/.test(b.style));
    });
    const form = laidOut && !tooLarge ? 'printed' : 'written';
    stats.ms.survey = performance.now() - t;

    // ---- pass 4: write the look, one property at a time, through the CSSOM. Printed letters only.
    t = performance.now();
    if (form === 'printed') {
      for (const el of kept) {
        await tick();
        if (el.tagName !== 'IMG') writeLook(el as HTMLElement, read, typeOf(el), seen.L);
      }
    }
    // a block takes its direction from its own words. Only a block that holds words: `dir="auto"` on a
    // wrapper skips children that have a `dir`, finds nothing, and turns a right-to-left table round.
    for (const el of kept) if (BLOCKS.has(el.tagName) && !el.hasAttribute('dir') && ownWords(el)) el.setAttribute('dir', 'auto');

    const pictures = placePictures(fragment, kept, read, form, (el) => {
      const { ground } = typeOf(el);
      return ground.senderLuma < PRINT.darkLuma || (!ground.page && under(ground) === 'light') ? 'dark' : 'paper';
    });
    if (form === 'printed') printedLinks(fragment);
    else {
      await unwrapTables(fragment, tick);
      writtenLinks(fragment);
    }
    stats.ms.write = performance.now() - t;
    stats.longestSlice = Math.max(stats.longestSlice, performance.now() - sliceStart);
    return { form, fragment, pictures, reversed: form === 'printed' && reversed, dir, lang, tooLarge: laidOut && tooLarge, stats };
  } catch (err) {
    if (err instanceof Aborted) throw new DOMException('The letter left the page.', 'AbortError');
    throw err;
  }
}

/** Writes one element's look: every value a number the app computed or a word from a fixed list. */
function writeLook(el: HTMLElement, read: Map<Element, Read>, { ground, fg }: { ground: Ground; fg: number }, L: (c: Rgb) => number) {
  const d = read.get(el)!;
  const st = el.style;
  // colours: ink tones, opaque, for a layer multiplied onto the parchment
  if (d.bg && ground.el === el && !ground.page) {
    const dens = groundDensity(ground.luma, under(ground));
    if (dens > PRINT.groundMin) st.backgroundColor = ramp(PRINT.plateInk, dens);
  }
  // colour on every element that gives one or a ground, so type never inherits a colour made for another ground
  if (d.fg || d.bg) st.color = ramp(PRINT.textInk, textDensity(fg, !ground.page && under(ground) === 'light'));
  // type
  if (d.mailPx <= 1) st.fontSize = '0';
  else if (d.sized) st.fontSize = `${fontPx(d.mailPx)}px`;
  if (d.lineRatio !== null && Number.isFinite(d.lineRatio)) st.lineHeight = Math.min(3.2, Math.max(1.15, d.lineRatio)).toFixed(2);
  if (/^(bold|bolder|[5-9]00)$/.test(d.weight)) st.fontWeight = '700';
  else if (/^(normal|lighter|[1-4]00)$/.test(d.weight)) st.fontWeight = '500';
  if (d.italic === 'italic' || d.italic === 'normal') st.fontStyle = d.italic;
  const lines = d.deco.match(/underline|line-through/g);
  if (lines) st.textDecorationLine = [...new Set(lines)].join(' ');
  else if (d.deco === 'none' && (el.tagName !== 'A' || d.bg || (el.parentElement && read.get(el.parentElement)?.bg))) st.textDecorationLine = 'none'; // a button's link
  if (/^(uppercase|lowercase|capitalize)$/.test(d.transform)) st.textTransform = d.transform;
  if (/^(nowrap|pre|pre-wrap|pre-line|normal)$/.test(d.white)) st.whiteSpace = d.white;
  if (d.direction === 'rtl' || d.direction === 'ltr') st.direction = d.direction;
  // boxes
  if (/^(block|inline|inline-block)$/.test(d.display)) st.display = d.display;
  if (d.float === 'left' || d.float === 'right') st.float = d.float;
  if (d.align) st.textAlign = ({ left: 'left', right: 'right', center: 'center', start: 'start', end: 'end' } as Record<string, string>)[d.align] ?? 'start';
  if (d.alignAttr && el.tagName === 'TABLE') {
    if (d.alignAttr === 'center') {
      st.marginLeft = 'auto';
      st.marginRight = 'auto';
    } else if (d.alignAttr === 'left' || d.alignAttr === 'right') st.float = d.alignAttr;
  } else if (d.alignAttr && !d.align && /^(left|right|center)$/.test(d.alignAttr)) st.textAlign = `-webkit-${d.alignAttr}`; // as the attribute does: blocks too
  if (/^(top|middle|bottom|baseline)$/.test(d.valign ?? '')) st.verticalAlign = d.valign!;
  const w = px(d.width);
  if (/^[\d.]+%$/.test(d.width)) st.width = `${Math.min(100, parseFloat(d.width))}%`;
  else if (w !== null && w > 0) st.width = el.tagName === 'TABLE' && w >= PRINT.fullWidth ? '100%' : `${lengthPx(w)}px`;
  const mw = px(d.maxWidth);
  if (/^[\d.]+%$/.test(d.maxWidth)) st.maxWidth = `${Math.min(100, parseFloat(d.maxWidth))}%`;
  else if (mw !== null && mw > 0 && mw < PRINT.fullWidth) st.maxWidth = `${lengthPx(mw)}px`;
  if (d.height !== null && d.height > 0 && d.height <= PRINT.spacerMax && /^(TD|TH|TR|DIV|TABLE|HR)$/.test(el.tagName)) st.height = `${lengthPx(d.height)}px`;
  SIDES.forEach((side, i) => {
    const name = side.toLowerCase();
    const pad = d.pad[i];
    if (pad !== null && pad !== undefined) st.setProperty(`padding-${name}`, `${lengthPx(pad, PRINT.padMax)}px`);
    const margin = d.margin[i];
    if (margin === 'auto') st.setProperty(`margin-${name}`, 'auto');
    else if (margin !== null && margin !== undefined) st.setProperty(`margin-${name}`, `${lengthPx(margin, PRINT.marginMax)}px`);
    const b = d.border[i]!;
    if (b.w > 0 && /^(solid|dashed|dotted|double)$/.test(b.style)) {
      const [r, g, bl] = PRINT.plateInk;
      const alpha = lineAlpha(b.colour ? L(b.colour) : 0).toFixed(3);
      st.setProperty(`border-${name}`, `${Math.max(2, lengthPx(b.w, PRINT.borderMax))}px ${b.style === 'double' ? 'solid' : b.style} rgba(${r}, ${g}, ${bl}, ${alpha})`);
    }
  });
  if (d.radius) st.borderRadius = `${lengthPx(d.radius, PRINT.radiusMax)}px`;
  if (d.collapse === 'collapse') st.borderCollapse = 'collapse';
  if (el.tagName === 'TABLE' && d.cellspacing) st.borderSpacing = `${lengthPx(d.cellspacing, PRINT.spacingMax)}px`;
  if ((el.tagName === 'TD' || el.tagName === 'TH') && d.pad.every((p) => p === null)) {
    const table = el.closest('table');
    const cellpadding = table ? read.get(table)?.cellpadding : null;
    if (cellpadding) st.padding = `${lengthPx(cellpadding, PRINT.padMax)}px`;
  }
}

/** Every img becomes an empty slot with no address, or goes. */
function placePictures(fragment: DocumentFragment, kept: Element[], read: Map<Element, Read>, form: 'printed' | 'written', on: (el: Element) => 'paper' | 'dark'): FoundPicture[] {
  const pictures: FoundPicture[] = [];
  const movedAfter = new Map<Element, Element>();
  for (const img of kept) {
    if (img.tagName !== 'IMG' || !fragment.contains(img)) continue;
    const d = read.get(img)!;
    const width = d.look.width && !/%/.test(d.look.width) ? intOf(d.look.width) : null;
    const height = d.look.height && !/%/.test(d.look.height) ? intOf(d.look.height) : null;
    const source = sourceOf(d.look.src ?? '', width !== null && width >= 0 ? width : null, height !== null && height >= 0 ? height : null);
    if (!source) {
      img.remove();
      continue;
    }
    const slot = document.createElement('span');
    slot.className = 'picture-slot';
    slot.dataset['picture'] = String(pictures.length);
    const alt = img.getAttribute('alt') ?? '';
    const found: FoundPicture = { slot: pictures.length, source, alt, width: width && width > 0 ? width : null, height: height && height > 0 ? height : null, on: 'paper', link: null };
    pictures.push(found);
    const link = img.closest('a');
    if (form === 'written') {
      // step 3c: a slot inside a link moves to just after it
      if (link) {
        (movedAfter.get(link) ?? link).after(slot);
        movedAfter.set(link, slot);
        img.remove();
      } else img.replaceWith(slot);
      continue;
    }
    found.on = on(img);
    if (found.on === 'dark') slot.dataset['ground'] = 'dark';
    slot.textContent = alt; // the sender's words for it, until the plate comes
    if (found.width) {
      slot.style.width = `${lengthPx(found.width)}px`;
      if (found.height) slot.style.aspectRatio = `${found.width} / ${found.height}`;
    }
    if (d.display === 'block') slot.style.display = 'block';
    const bare = link && !link.textContent?.trim() && link.querySelectorAll('img').length === 1;
    img.replaceWith(slot);
    if (link && bare) {
      // a link that held this picture and nothing else: the plate remembers where it went
      const href = link.getAttribute('href');
      found.link = href && hostOf(href) ? href : null;
      link.replaceWith(...link.childNodes);
    } else if (link) {
      // a link with words and a picture keeps the words as the link, and the plate stands after it
      (movedAfter.get(link) ?? link).after(slot);
      movedAfter.set(link, slot);
    }
  }
  return pictures;
}

/** An `a` with no href is its words. A printed link shows another host only when its text claims an address. */
function printedLinks(fragment: DocumentFragment) {
  for (const a of fragment.querySelectorAll('a')) {
    const href = a.getAttribute('href');
    if (href === null) {
      a.replaceWith(...a.childNodes);
      continue;
    }
    a.setAttribute('rel', 'noreferrer');
    const host = hostOf(href);
    const text = a.textContent?.trim() ?? '';
    if (host && ADDRESS_LIKE.test(text) && !text.replace(/^https?:\/\//i, '').toLowerCase().startsWith(host.toLowerCase())) a.after(` [${host}]`);
  }
}

/** Step 3a's rule for a written letter: every link shows where it goes when its text does not say. */
function writtenLinks(fragment: DocumentFragment) {
  for (const a of fragment.querySelectorAll('a')) {
    const href = a.getAttribute('href');
    if (href === null) {
      a.replaceWith(...a.childNodes);
      continue;
    }
    a.setAttribute('rel', 'noreferrer');
    const host = hostOf(href);
    const text = a.textContent?.trim() ?? '';
    if (text === '' && host) a.textContent = host; // a link that only held a picture is still there to follow
    else if (host && text !== host && text !== href && text !== href.replace(/\/$/, '')) a.after(` [${host}]`);
  }
}

/** A written letter is words: a row is a line, a cell is its words and a space. In slices, like passes 2 to 4. */
async function unwrapTables(fragment: DocumentFragment, tick: () => Promise<void>) {
  for (const el of [...fragment.querySelectorAll('*')].reverse()) {
    if (!TABLE_TAGS.has(el.tagName)) continue;
    await tick();
    if (el.tagName === 'TR' || el.tagName === 'CAPTION') {
      const line = document.createElement('div');
      line.append(...el.childNodes);
      if (el.hasAttribute('dir')) line.setAttribute('dir', el.getAttribute('dir')!);
      else if (ownWords(line)) line.setAttribute('dir', 'auto');
      el.replaceWith(line);
    } else if (el.tagName === 'TD' || el.tagName === 'TH') el.replaceWith(...el.childNodes, ' ');
    else el.replaceWith(...el.childNodes);
  }
}

/** Plain text as text nodes, with web addresses turned into links. Never HTML built from a string. */
export function plainText(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  let at = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    fragment.append(text.slice(at, match.index));
    const a = document.createElement('a');
    a.href = match[0];
    a.rel = 'noreferrer';
    a.textContent = match[0];
    fragment.append(a);
    at = match.index + match[0].length;
  }
  fragment.append(text.slice(at));
  return fragment;
}
