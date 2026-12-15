// The numbers of a printed letter: how each colour in a company's HTML becomes an amount of ink, and
// how its sizes are scaled onto the page. Pure, with no DOM, so the sanitiser and the tests share it.
// tools/html-samples/print.js is the reference: the same inputs give the same numbers.

export type Rgb = readonly [number, number, number];

export const PRINT = {
  scale: 1.8, // a mail layout's 600 px on the page's 1080
  fontScale: 2.4, // type grows more than the layout: a mail's 14 px is about 16 px on a 1080p screen
  fontMin: 34,
  fontMax: 110,
  plateInk: [66, 38, 15] as Rgb, // #42260f, the plates' ink: grounds and rules
  textInk: [58, 34, 16] as Rgb, // #3a2210, the writing ink: type
  maxDensity: 0.86,
  gamma: 1.1, // the plate's density curve
  tintMax: 0.34, // a ground under dark type never gets more ink than this
  darkMin: 0.62, // a ground under light type never gets less
  textMin: 0.68, // type on paper or on a tint never gets less ink than this
  paperText: 0.08, // the most ink light type keeps on a dark ground
  darkLuma: 0.4, // a ground darker than this is a dark one
  /** More than this share of the letters stand light on dark grounds: print the letter reversed. Above 1: never. */
  negativeShare: 0.5,
  padMax: 72,
  marginMax: 72,
  borderMax: 8,
  radiusMax: 60,
  spacerMax: 60,
  spacingMax: 20,
  /** A table this wide in the mail fills the page's width. */
  fullWidth: 540,
  /** A ground with less ink than this is not written. */
  groundMin: 0.012,
} as const;

/** What stands on a ground. */
export type Under = 'light' | 'dark' | 'nothing';

/** Relative luminance of an sRGB colour, 0 (black) to 1 (white), as the plate reads it. */
export const luma = ([r, g, b]: Rgb): number => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
/** The plate's curve: how much ink a tone gets. */
export const density = (l: number): number => PRINT.maxDensity * (1 - l) ** PRINT.gamma;

/** Ink for a ground, by what stands on it. */
export function groundDensity(l: number, under: Under): number {
  if (under === 'light') return PRINT.darkMin + (PRINT.maxDensity - PRINT.darkMin) * (1 - l);
  if (under === 'dark') return Math.min(PRINT.tintMax, density(l));
  return density(l);
}

/** Ink for type. On a dark ground the type is paper, with a trace of ink for the greys. */
export function textDensity(l: number, onDark: boolean): number {
  return onDark ? PRINT.paperText * (1 - l) : PRINT.textMin + (1 - PRINT.textMin) * (1 - l) ** 0.8;
}

/** Ink for a rule or a border: its alpha. */
export const lineAlpha = (l: number): number => 0.25 + 0.6 * (1 - l);

/** A colour on the way from bare paper (white: the layer is multiplied onto the parchment) to full ink. */
export const ramp = (ink: Rgb, d: number): string => `rgb(${ink.map((c) => Math.round(255 - d * (255 - c))).join(', ')})`;

/** Type size on the page for a size in a mail, both in px. */
export const fontPx = (px: number): number => Math.min(PRINT.fontMax, Math.max(PRINT.fontMin, Math.round(px * PRINT.fontScale)));

/** A length on the page for a length in a mail, clamped to [0, max]. */
export const lengthPx = (px: number, max = Infinity): number => Math.round(Math.min(max, Math.max(0, px * PRINT.scale)));

/** <font size="1"> to "7", in px. */
export const FONT_SIZES = [10, 13, 16, 18, 24, 32, 48] as const;
export const KEYWORD_SIZES: Readonly<Record<string, number>> = {
  'xx-small': 9,
  'x-small': 10,
  small: 13,
  medium: 16,
  large: 18,
  'x-large': 24,
  'xx-large': 32,
};

/** A CSS length in px, or null: px and pt only. A bare number counts only when it is 0. */
export function px(value: string | null | undefined): number | null {
  const m = /^(-?[\d.]+)(px|pt)?$/.exec(String(value ?? '').trim());
  if (!m || (m[2] === undefined && Number(m[1]) !== 0)) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2] === 'pt' ? (n * 4) / 3 : n;
}
