// A letter's words, made safe to put in the page. HTML goes through DOMPurify in the renderer,
// because the parser that sanitises must be the parser that renders. Nothing a letter carries can
// load anything: no styles, frames or scripts. Pictures leave as empty slots with no address; the
// addresses go to the caller, and main alone fetches what may be fetched.
import createDOMPurify from 'dompurify';

export type PictureSource = { kind: 'cid'; cid: string } | { kind: 'remote'; url: string };
export interface FoundPicture {
  slot: number;
  source: PictureSource;
  alt: string;
  width: number | null;
  height: number | null;
}

const ALLOWED_TAGS = [
  'p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img',
];
// `src` is not here and never will be: the hooks below take it before the allow-list runs
const ALLOWED_ATTR = ['href', 'dir', 'lang', 'alt', 'width', 'height'];
const BLOCKS = new Set(['P', 'DIV', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;
/** A declared side this small is a tracking pixel: never fetched, never counted. */
const PIXEL_MAX = 2;

// an instance of our own, so these hooks never touch another caller
const purify = createDOMPurify(window);
const sources = new WeakMap<Element, string>();
let found: FoundPicture[] = [];

purify.addHook('uponSanitizeAttribute', (node, data) => {
  if (node.nodeName !== 'IMG' || data.attrName !== 'src') return;
  sources.set(node, data.attrValue);
  data.keepAttr = false;
});

const declared = (value: string | null): number | null => {
  const n = value === null ? NaN : Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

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

// runs on DOMPurify's inert document, before anything reaches the page, so no load can start
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName !== 'IMG') return;
  const width = declared(node.getAttribute('width'));
  const height = declared(node.getAttribute('height'));
  const source = sourceOf(sources.get(node) ?? '', width, height);
  if (!source) return; // dropped: `finish` removes an img with no slot
  const slot = found.length;
  found.push({ slot, source, alt: node.getAttribute('alt') ?? '', width, height });
  node.setAttribute('data-picture', String(slot));
});

/** The host a link really goes to, or null for one that is not a web address. */
function hostOf(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host : null;
  } catch {
    return null;
  }
}

/**
 * Every img becomes an empty slot, or goes. A slot inside a link moves to just after it. Every block
 * takes its own direction; every link shows where it goes when its text does not say.
 */
function finish(root: DocumentFragment): DocumentFragment {
  const movedAfter = new Map<Element, Element>();
  for (const img of root.querySelectorAll('img')) {
    const slot = img.getAttribute('data-picture');
    if (slot === null) {
      img.remove();
      continue;
    }
    const place = document.createElement('span');
    place.className = 'picture-slot';
    place.dataset['picture'] = slot;
    const link = img.closest('a');
    if (link) {
      (movedAfter.get(link) ?? link).after(place);
      movedAfter.set(link, place);
      img.remove();
    } else img.replaceWith(place);
  }
  for (const el of root.querySelectorAll('*')) {
    if (BLOCKS.has(el.tagName) && !el.hasAttribute('dir')) el.setAttribute('dir', 'auto');
  }
  for (const a of root.querySelectorAll('a')) {
    a.setAttribute('rel', 'noreferrer');
    const href = a.getAttribute('href');
    if (href === null) continue;
    const host = hostOf(href);
    const text = a.textContent?.trim() ?? '';
    if (text === '' && host) a.textContent = host; // a link that only held a picture is still there to follow
    else if (host && text !== host && text !== href && text !== href.replace(/\/$/, '')) a.after(` [${host}]`);
  }
  return root;
}

export function sanitiseHtml(html: string): { fragment: DocumentFragment; pictures: FoundPicture[] } {
  found = [];
  const fragment = purify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
    // without this DOMPurify tests these against the URI expression above and drops every one
    ADD_URI_SAFE_ATTR: ['dir', 'lang', 'width', 'height'],
    ADD_FORBID_CONTENTS: ['style', 'script', 'title', 'head'], // on top of DOMPurify's own list
  });
  const pictures = found;
  found = [];
  return { fragment: finish(fragment ?? document.createDocumentFragment()), pictures };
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
