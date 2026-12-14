// A letter's words, made safe to put in the page. HTML goes through DOMPurify in the renderer,
// because the parser that sanitises must be the parser that renders. Nothing a letter carries can
// load anything: no pictures, styles, frames or scripts, and no switch to allow them.
import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
];
const ALLOWED_ATTR = ['href', 'dir', 'lang'];
const BLOCKS = new Set(['P', 'DIV', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/** The host a link really goes to, or null for one that is not a web address. */
function hostOf(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host : null;
  } catch {
    return null;
  }
}

/** Every block takes its own direction; every link shows where it goes when its text does not say. */
function finish(root: DocumentFragment): DocumentFragment {
  for (const el of root.querySelectorAll('*')) {
    if (BLOCKS.has(el.tagName) && !el.hasAttribute('dir')) el.setAttribute('dir', 'auto');
  }
  for (const a of root.querySelectorAll('a')) {
    a.setAttribute('rel', 'noreferrer');
    const href = a.getAttribute('href');
    if (href === null) continue;
    const host = hostOf(href);
    const text = a.textContent?.trim() ?? '';
    if (host && text !== href && text !== href.replace(/\/$/, '')) a.after(` [${host}]`);
  }
  return root;
}

export function sanitiseHtml(html: string): DocumentFragment {
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
    ADD_FORBID_CONTENTS: ['style', 'script', 'title', 'head'], // on top of DOMPurify's own list
  });
  return finish(fragment ?? document.createDocumentFragment());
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
