// The reference for "Step 8 spec": how an HTML letter is printed on the parchment.
// The first half is pure (numbers in, numbers out) and is what src/print.ts must reproduce: a test may
// import it. The second half walks a sanitised letter in the browser. App code does not import from tools/.

export const PRINT = {
  scale: 1.8,           // a mail layout's 600 px on the page's 1080
  fontScale: 2.4,       // type grows more than the layout, so 14 px in a mail is about 16 px on a 1080p screen
  fontMin: 34, fontMax: 110,
  plateInk: [66, 38, 15],   // #42260f, the ink of step 3c's plates: grounds and rules
  textInk: [58, 34, 16],    // #3a2210, the writing ink: type
  maxDensity: 0.86, gamma: 1.1, // the plate's density curve
  tintMax: 0.34,        // a ground under dark type never gets more ink than this
  darkMin: 0.62,        // a ground under light type never gets less
  textMin: 0.68,        // type on paper or on a tint never gets less ink than this
  paperText: 0.08,      // the most ink light type keeps on a dark ground
  darkLuma: 0.4,        // a ground darker than this is a dark one, for telling a dark-mode letter
  negativeShare: 0.5,   // more than this share of the letters on dark grounds: print the letter reversed
  padMax: 72, marginMax: 72, borderMax: 8, radiusMax: 60, spacerMax: 60,
};

/** Relative luminance of an sRGB colour, 0 (black) to 1 (white), as the plate reads it. */
export const luma = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
/** The plate's curve: how much ink a tone gets. */
export const density = (l) => PRINT.maxDensity * (1 - l) ** PRINT.gamma;
/** Ink for a ground. `under` says what stands on it: 'light' type, 'dark' type, or 'nothing'. */
export function groundDensity(l, under) {
  if (under === 'light') return PRINT.darkMin + (PRINT.maxDensity - PRINT.darkMin) * (1 - l);
  if (under === 'dark') return Math.min(PRINT.tintMax, density(l));
  return density(l);
}
/** Ink for type. On a dark ground the type is paper, with a trace of ink for the greys. */
export function textDensity(l, onDark) {
  return onDark ? PRINT.paperText * (1 - l) : PRINT.textMin + (1 - PRINT.textMin) * (1 - l) ** 0.8;
}
/** Ink for a rule or a border. */
export const lineAlpha = (l) => 0.25 + 0.6 * (1 - l);
/** A colour on the way from bare paper (white: the page is multiplied onto the parchment) to full ink. */
export const ramp = (ink, d) => `rgb(${ink.map((c) => Math.round(255 - d * (255 - c))).join(', ')})`;
/** Type size on the page for a size in a mail, both in px. */
export const fontPx = (px) => Math.min(PRINT.fontMax, Math.max(PRINT.fontMin, Math.round(px * PRINT.fontScale)));
/** A length on the page for a length in a mail. */
export const lengthPx = (px, max = Infinity) => Math.round(Math.min(max, Math.max(0, px * PRINT.scale)));
const FONT_SIZES = [10, 13, 16, 18, 24, 32, 48]; // <font size="1"> to "7"
const KEYWORD_SIZES = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 };
/** A CSS length in px, or null: px and pt only. Anything relative is not a length here. */
export function px(value) {
  const m = /^(-?[\d.]+)(px|pt)?$/.exec(String(value ?? '').trim());
  if (!m || (m[2] === undefined && +m[1] !== 0)) return null;
  return m[2] === 'pt' ? (+m[1] * 4) / 3 : +m[1];
}

/** Whether a picture is cut out: more than a twentieth of it is clear. A logo, not a photograph. */
export function cutOut(data, width, height) {
  let clear = 0;
  for (let i = 3; i < width * height * 4; i += 4) if (data[i] < 128) clear++;
  return clear > (width * height) / 20;
}
/**
 * A plate for a cut-out picture that the sender set on a dark ground, where step 3c's plate (the picture
 * laid on white) would print a white logo as nothing. The picture is laid on black instead.
 * `paper` true: the ground is still dark here, so where the picture is light there is paper (white, which
 * the multiply turns into bare parchment). `paper` false: the letter is printed reversed and the ground is
 * bare, so where the picture is light there is ink.
 */
export function printCutOut(data, width, height, paper) {
  for (let i = 0; i < width * height * 4; i += 4) {
    const a = data[i + 3] / 255;
    const tone = luma([data[i] * a, data[i + 1] * a, data[i + 2] * a]);
    const [r, g, b] = paper ? [255, 255, 255] : PRINT.plateInk;
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
    data[i + 3] = Math.round(255 * (paper ? Math.min(1, tone * 1.05) : PRINT.maxDensity * tone ** (1 / PRINT.gamma) * a + 0));
  }
}

// ---------------------------------------------------------------------------------------------------
// The browser half.

const TAGS = ['p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'center', 'font', 'small', 'sub', 'sup'];
// read by the hooks, then taken off: none of these reaches the page as an attribute
const LOOK = ['style', 'bgcolor', 'color', 'size', 'align', 'valign', 'width', 'height', 'cellpadding', 'cellspacing', 'border'];
const ATTRS = ['href', 'dir', 'lang', 'alt', 'colspan', 'rowspan'];
const BLOCKS = new Set(['P', 'DIV', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'CENTER']);
const SIDES = ['Top', 'Right', 'Bottom', 'Left'];
const ADDRESS_LIKE = /^(?:https?:\/\/|www\.)\S+$|^[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/i;

let paint = null;
/** Any CSS colour as [r, g, b, a], or null. The canvas is the browser's own colour parser. */
function colour(value) {
  let v = String(value ?? '').trim().toLowerCase();
  if (!v || v === 'inherit' || v === 'currentcolor' || v === 'initial' || v === 'unset' || v === 'transparent') return null;
  if (/^[0-9a-f]{6}$/.test(v) || /^[0-9a-f]{3}$/.test(v)) v = '#' + v; // bgcolor="FFFFFF"
  paint ??= new OffscreenCanvas(1, 1).getContext('2d');
  paint.fillStyle = '#010203';
  paint.fillStyle = v;
  const out = paint.fillStyle;
  if (out === '#010203' && v !== '#010203') return null;
  if (out[0] === '#') return [1, 3, 5].map((i) => parseInt(out.slice(i, i + 2), 16)).concat(1);
  const m = out.match(/[\d.]+/g).map(Number);
  return m[3] < 0.5 ? null : m; // a nearly clear colour is no colour
}

/**
 * Sanitises a letter's HTML and prints it: layout kept through an allow-list of properties, every colour
 * turned to ink. Returns a fragment that holds no style attribute, no img and no address but a link's.
 * `blend`: 'multiply' (grounds are opaque tones, for a page multiplied onto the parchment) or 'alpha'
 * (grounds are ink with alpha, for a page laid over it). The spec chooses 'multiply'.
 */
export function printLetter(html, createDOMPurify, { blend = 'multiply' } = {}) {
  const purify = createDOMPurify(window);
  const looks = new WeakMap(); // element -> { style, bgcolor, ... } as the sender wrote them
  const sources = new WeakMap();
  const page = {}; // what the body said: it does not come back in the fragment
  purify.addHook('uponSanitizeAttribute', (node, data) => {
    const name = data.attrName;
    if (node.nodeName === 'IMG' && name === 'src') { sources.set(node, data.attrValue); data.keepAttr = false; return; }
    if (!LOOK.includes(name)) return;
    const look = node.nodeName === 'BODY' ? page : looks.get(node) ?? (looks.set(node, {}), looks.get(node));
    look[name] = data.attrValue;
    data.keepAttr = false;
  });
  purify.addHook('uponSanitizeElement', (node) => {
    if (node.nodeName !== 'BODY') return;
    page.dir = node.getAttribute('dir') ?? node.ownerDocument.documentElement.getAttribute('dir');
    page.lang = node.getAttribute('lang') ?? node.ownerDocument.documentElement.getAttribute('lang');
    page.text = node.getAttribute('text');
  });
  // looks are keyed by the inert nodes, and the fragment's nodes are copies: carry them over by a number
  let serial = 0;
  const bySerial = [];
  purify.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeType !== 1) return;
    const look = looks.get(node) ?? {};
    if (node.nodeName === 'IMG') look.src = sources.get(node) ?? '';
    if (Object.keys(look).length) { bySerial[serial] = look; node.setAttribute('data-n', String(serial++)); }
  });
  const clock = [performance.now()];
  const fragment = purify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS: TAGS, ALLOWED_ATTR: [...ATTRS, 'data-n'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i, ADD_URI_SAFE_ATTR: ['dir', 'lang', 'colspan', 'rowspan', 'data-n', ...LOOK],
    ADD_FORBID_CONTENTS: ['style', 'script', 'title', 'head'],
  });

  clock.push(performance.now());
  // 1. read every look with the browser's own CSS parser, on an element that is never in a document
  const probe = document.createElement('span');
  const read = new Map(); // element -> what it declared, in the mail's own units
  const pictures = [], gone = new Set();
  for (const el of [...fragment.querySelectorAll('*')]) {
    if (gone.has(el.parentNode)) { gone.add(el); continue; } // went with a hidden parent
    const look = el.hasAttribute('data-n') ? bySerial[+el.getAttribute('data-n')] : {};
    el.removeAttribute('data-n');
    probe.style.cssText = look.style ?? '';
    const s = probe.style;
    const hidden = s.display === 'none' || s.visibility === 'hidden' || (s.opacity !== '' && +s.opacity < 0.1) || px(s.fontSize) === 0 || (px(s.fontSize) ?? 9) <= 1
      || px(s.maxHeight) === 0 || (px(s.height) === 0 && s.overflow === 'hidden') || /mso-hide\s*:\s*all/i.test(look.style ?? '');
    if (hidden) { gone.add(el); el.remove(); continue; }
    const d = { tag: el.tagName, look };
    d.bg = colour(s.backgroundColor) ?? colour(look.bgcolor);
    d.fg = colour(s.color) ?? (el.tagName === 'FONT' ? colour(look.color) : null);
    d.fontPx = px(s.fontSize) ?? KEYWORD_SIZES[s.fontSize] ?? (el.tagName === 'FONT' && look.size ? FONT_SIZES[Math.min(7, Math.max(1, parseInt(look.size, 10) || 3)) - 1] : null);
    d.fontRel = /^[\d.]+(em|%)$/.test(s.fontSize) ? s.fontSize : null;
    d.linePx = px(s.lineHeight);
    d.lineRatio = /^[\d.]+$/.test(s.lineHeight) ? +s.lineHeight : null;
    d.weight = s.fontWeight; d.italic = s.fontStyle; d.deco = s.textDecorationLine || s.textDecoration; d.transform = s.textTransform;
    d.white = s.whiteSpace; d.direction = s.direction; d.display = s.display; d.float = s.float; d.collapse = s.borderCollapse;
    d.align = s.textAlign || null; d.alignAttr = (look.align ?? '').toLowerCase() || null;
    d.valign = s.verticalAlign || (look.valign ?? '').toLowerCase() || null;
    d.width = s.width || (look.width ? (/%$/.test(look.width) ? look.width : parseInt(look.width, 10) + 'px') : '');
    d.maxWidth = s.maxWidth;
    d.height = px(s.height) ?? (look.height && !/%$/.test(look.height) ? parseInt(look.height, 10) : null);
    d.pad = SIDES.map((side) => px(s['padding' + side]));
    d.margin = SIDES.map((side) => (s['margin' + side] === 'auto' ? 'auto' : px(s['margin' + side])));
    d.border = SIDES.map((side) => ({ w: px(s[`border${side}Width`]) ?? (s[`border${side}Style`] && s[`border${side}Style`] !== 'none' ? 1 : 0), style: s[`border${side}Style`], colour: colour(s[`border${side}Color`]) }));
    d.radius = px(s.borderTopLeftRadius);
    d.cellpadding = look.cellpadding != null ? parseInt(look.cellpadding, 10) : null;
    d.cellspacing = look.cellspacing != null ? parseInt(look.cellspacing, 10) : null;
    read.set(el, d);
  }
  clock.push(performance.now());
  probe.style.cssText = page.style ?? '';
  const pageBg = colour(probe.style.backgroundColor) ?? colour(page.bgcolor) ?? [255, 255, 255, 1];
  const pageFg = colour(probe.style.color) ?? colour(page.text) ?? [0, 0, 0, 1];

  // the page chain: the body's own wrappers, down to the first element with more than one thing in it.
  // Their grounds are the sender's idea of the page, and the page here is the parchment.
  const pageChain = new Set();
  for (let at = fragment; ;) {
    const kids = [...at.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && /\S/.test(n.data)));
    if (kids.length !== 1 || kids[0].nodeType !== 1) break;
    at = kids[0];
    pageChain.add(at);
  }

  // 2. which type stands on which ground
  function survey(flip) {
    const L = (c) => (flip ? 1 - luma(c) : luma(c));
    const root = { el: null, luma: L(pageBg), light: 0, dark: 0, page: true };
    const grounds = new Map(), typeOf = new Map();
    let onDark = 0, total = 0;
    (function visit(node, ground, fg) {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          const n = child.data.replace(/\s+/g, '').length;
          if (!n) continue;
          total += n;
          if (fg > ground.luma) { ground.light += n; if (ground.luma < PRINT.darkLuma) onDark += n; } else ground.dark += n;
        } else if (child.nodeType === 1) {
          const d = read.get(child);
          let g = ground, f = fg;
          if (d?.bg) { g = { el: child, luma: L(d.bg), light: 0, dark: 0, page: pageChain.has(child) }; grounds.set(child, g); }
          if (d?.fg) f = L(d.fg);
          typeOf.set(child, { ground: g, fg: f });
          visit(child, g, f);
        }
      }
    })(fragment, root, L(pageFg));
    return { root, grounds, typeOf, share: total ? onDark / total : 0, L };
  }
  let seen = survey(false);
  const negative = seen.share > PRINT.negativeShare;
  if (negative) seen = survey(true);
  const under = (g) => (g.page ? 'dark' : g.light > g.dark ? 'light' : g.light + g.dark ? 'dark' : 'nothing');

  clock.push(performance.now());
  // 3. write the look, one property at a time, through the CSSOM
  const ink = (rgb, a) => `rgba(${rgb.join(', ')}, ${a.toFixed(3)})`;
  let laidOut = false, mailPx = 16;
  const stack = [];
  (function write(node, inheritedPx) {
    for (const el of [...node.children]) {
      const d = read.get(el);
      if (!d) continue;
      const st = el.style, { ground, fg } = seen.typeOf.get(el);
      // a relative size is worked out against the size around it in the mail, so it meets the same floor, and the same end
      const rel = d.fontRel ? (parseFloat(d.fontRel) / (d.fontRel.endsWith('%') ? 100 : 1)) * inheritedPx : null;
      if (rel !== null && rel <= 1) { el.remove(); continue; } // hidden text, by another road
      const fpx = d.fontPx ?? rel ?? inheritedPx;
      // colours
      if (d.bg && !ground.page) {
        const dens = groundDensity(ground.luma, under(ground));
        if (dens > 0.012) { st.backgroundColor = blend === 'multiply' ? ramp(PRINT.plateInk, dens) : ink(PRINT.plateInk, dens); laidOut = true; }
      }
      if (d.fg || d.bg) {
        const onDark = !ground.page && under(ground) === 'light';
        const dens = textDensity(fg, onDark);
        st.color = blend === 'multiply' || !onDark ? ramp(PRINT.textInk, dens) : '#efdcb0';
      }
      // type
      if (d.fontPx !== null || rel !== null) st.fontSize = fontPx(fpx) + 'px';
      const ratio = d.lineRatio ?? (d.linePx !== null && fpx ? d.linePx / fpx : null);
      if (ratio !== null) st.lineHeight = String(Math.min(3.2, Math.max(1.15, ratio)).toFixed(2));
      if (/^(bold|bolder|[5-9]00)$/.test(d.weight)) st.fontWeight = '700';
      else if (/^(normal|[1-4]00)$/.test(d.weight)) st.fontWeight = '500';
      if (d.italic === 'italic' || d.italic === 'normal') st.fontStyle = d.italic;
      if (/underline|line-through/.test(d.deco)) st.textDecorationLine = d.deco.match(/underline|line-through/g).join(' ');
      else if (d.deco === 'none' && (el.tagName !== 'A' || d.bg || read.get(el.parentElement)?.bg)) st.textDecorationLine = 'none'; // a button's link
      if (/^(uppercase|lowercase|capitalize)$/.test(d.transform)) st.textTransform = d.transform;
      if (/^(nowrap|pre|pre-wrap|pre-line|normal)$/.test(d.white)) st.whiteSpace = d.white;
      if (d.direction === 'rtl' || d.direction === 'ltr') st.direction = d.direction;
      // boxes
      if (/^(block|inline|inline-block)$/.test(d.display)) st.display = d.display;
      if (d.float === 'left' || d.float === 'right') st.float = d.float;
      if (d.align) st.textAlign = { left: 'left', right: 'right', center: 'center', start: 'start', end: 'end' }[d.align] ?? 'start';
      if (d.alignAttr && el.tagName === 'TABLE') {
        if (d.alignAttr === 'center') { st.marginLeft = 'auto'; st.marginRight = 'auto'; } else if (d.alignAttr === 'left' || d.alignAttr === 'right') st.float = d.alignAttr;
      } else if (d.alignAttr && !d.align && /^(left|right|center)$/.test(d.alignAttr)) st.textAlign = '-webkit-' + d.alignAttr; // as the attribute does: blocks too
      if (/^(top|middle|bottom|baseline)$/.test(d.valign ?? '')) st.verticalAlign = d.valign;
      const w = px(d.width);
      if (/^[\d.]+%$/.test(d.width)) st.width = d.width;
      else if (w !== null && w > 0) st.width = el.tagName === 'TABLE' && w >= 540 ? '100%' : lengthPx(w) + 'px';
      const mw = px(d.maxWidth);
      if (/^[\d.]+%$/.test(d.maxWidth)) st.maxWidth = d.maxWidth; else if (mw !== null && mw > 0 && mw < 540) st.maxWidth = lengthPx(mw) + 'px';
      if (d.height !== null && d.height > 0 && d.height <= PRINT.spacerMax && /^(TD|TH|TR|DIV|TABLE|HR)$/.test(el.tagName)) st.height = lengthPx(d.height) + 'px';
      SIDES.forEach((side, i) => {
        if (d.pad[i] !== null) st['padding' + side] = lengthPx(d.pad[i], PRINT.padMax) + 'px';
        if (d.margin[i] === 'auto') st['margin' + side] = 'auto'; else if (d.margin[i] !== null) st['margin' + side] = lengthPx(d.margin[i], PRINT.marginMax) + 'px';
        const b = d.border[i];
        if (b.w > 0 && /^(solid|dashed|dotted|double)$/.test(b.style)) {
          st[`border${side}`] = `${Math.max(2, lengthPx(b.w, PRINT.borderMax))}px ${b.style === 'double' ? 'solid' : b.style} ${ink(PRINT.plateInk, lineAlpha(b.colour ? seen.L(b.colour) : 0))}`;
          laidOut ||= el.tagName !== 'BLOCKQUOTE';
        }
      });
      if (d.radius) st.borderRadius = lengthPx(d.radius, PRINT.radiusMax) + 'px';
      if (d.collapse === 'collapse') st.borderCollapse = 'collapse';
      if (el.tagName === 'TABLE') {
        laidOut = true;
        if (d.cellspacing) st.borderSpacing = lengthPx(d.cellspacing, 20) + 'px';
        stack.push(d.cellpadding);
      }
      if ((el.tagName === 'TD' || el.tagName === 'TH') && stack.at(-1) != null && d.pad.every((p) => p === null)) st.padding = lengthPx(stack.at(-1), PRINT.padMax) + 'px';
      // a block takes its direction from its own words. Only a block that holds words: `dir="auto"` on a wrapper
      // skips children that have a `dir`, finds nothing, and turns a right-to-left table left-to-right.
      if (BLOCKS.has(el.tagName) && !el.hasAttribute('dir') && [...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.data))) el.setAttribute('dir', 'auto');
      // pictures: an empty place with no address
      if (el.tagName === 'IMG') {
        const src = d.look.src ?? '', iw = d.look.width && !/%/.test(d.look.width) ? parseInt(d.look.width, 10) : null, ih = d.look.height && !/%/.test(d.look.height) ? parseInt(d.look.height, 10) : null;
        const tiny = (iw !== null && iw <= 2) || (ih !== null && ih <= 2);
        const kind = /^cid:/i.test(src) ? 'cid' : /^https?:\/\//i.test(src) ? 'remote' : null;
        if (!kind || tiny) { el.remove(); continue; }
        const slot = document.createElement('span');
        slot.className = 'picture-slot';
        slot.dataset.picture = String(pictures.length);
        if (luma(read.get(ground.el)?.bg ?? pageBg) < PRINT.darkLuma || (!ground.page && under(ground) === 'light')) slot.dataset.ground = 'dark'; // as the sender had it
        slot.textContent = el.getAttribute('alt') ?? '';
        if (iw) { slot.style.width = lengthPx(iw) + 'px'; if (ih) slot.style.aspectRatio = `${iw} / ${ih}`; }
        if (d.display === 'block') slot.style.display = 'block';
        pictures.push({ slot: pictures.length, source: kind === 'cid' ? { kind, cid: src.slice(4) } : { kind, url: src }, alt: slot.textContent, width: iw, height: ih });
        if (kind === 'remote') laidOut = true;
        const link = el.closest('a'), bare = link && !link.textContent.trim();
        el.replaceWith(slot);
        if (bare) { slot.dataset.link = link.getAttribute('href') ?? ''; link.replaceWith(...link.childNodes); } // a link that only held a picture
        continue;
      }
      write(el, fpx);
      if (el.tagName === 'TABLE') stack.pop();
    }
  })(fragment, mailPx);

  // links: where a link goes shows when its text claims another address
  for (const a of fragment.querySelectorAll('a')) {
    a.setAttribute('rel', 'noreferrer');
    let host = null;
    try { const u = new URL(a.getAttribute('href') ?? ''); host = /^https?:$/.test(u.protocol) ? u.host : null; } catch { /* not an address */ }
    const text = a.textContent.trim();
    if (host && ADDRESS_LIKE.test(text) && !text.replace(/^https?:\/\//i, '').startsWith(host)) a.after(` [${host}]`);
  }
  clock.push(performance.now());
  const ms = clock.slice(1).map((t, i) => +(t - clock[i]).toFixed(2)); // sanitise, read, survey, write
  return { ms, fragment, pictures, laidOut, negative, dir: page.dir ?? null, lang: page.lang ?? null, elements: read.size };
}
