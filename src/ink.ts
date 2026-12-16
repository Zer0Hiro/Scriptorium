// How new ink comes onto the page. A typed character is written by the nib: for a moment a veil
// lies over it, and draws back in the direction of writing as fast as the quill moves. The veil is
// a hole in the field's clip-path, so the glyph is the browser's own and nothing in the field is
// edited. No DOM here: the editor finds where the run is, and this file says where the veil is.

import { QUILL_FOLLOW } from './ease.ts'; // .ts: node --test reads this file too

/** A stroke is over when the nib has had this long to reach the new caret. */
export const STROKE_MS = 90;
/** How far a glyph may reach past its own advance on the side not yet written, in em. A slanted hand overhangs. */
const OVERHANG_EM = 0.1;
/** How far the veil starts before the run, in em. Small: what was written before must stay. */
const LEAD_EM = 0.04;
/** How far the top of the veil's edge stands to the right of its foot, in em: the slant of the hand and of a held pen. */
const LEAN_EM = 0.25;

/** A newly typed run on its line, in CSS px from the top left corner of its field as it is seen. */
export interface Run {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The field's font size. */
  readonly em: number;
  readonly rtl: boolean;
}

/**
 * What is kept off the page for now: a strip of the run's line, from the nib's leaning edge to the
 * far side of the run, which stands upright. `nearTop` and `nearFoot` are the x of the nib's edge
 * at the top and at the foot of the line.
 */
export interface Veil {
  readonly top: number;
  readonly bottom: number;
  readonly nearTop: number;
  readonly nearFoot: number;
  readonly far: number;
}

/** The share of its way that the quill's nib has covered `age` ms after a key, 1 at STROKE_MS. */
export function written(age: number): number {
  const covered = (ms: number) => 1 - (1 - QUILL_FOLLOW) ** ((ms * 60) / 1000);
  return Math.min(1, Math.max(0, covered(age) / covered(STROKE_MS)));
}

/** The veil over `run`, `age` ms after it was typed. Null when all its ink is on the page. */
export function veilOver(run: Run, age: number): Veil | null {
  const done = written(age);
  if (done >= 1) return null;
  const lean = LEAN_EM * run.em;
  const lead = LEAD_EM * run.em;
  const over = OVERHANG_EM * run.em;
  // The edge leans right whichever way the text runs. Left to right it starts at the run's foot:
  // a hand that leans right leaves the corner above it empty. Right to left it starts upright at the
  // run's right end, leans as it goes, and must clear its own lean at the left end.
  const from = run.rtl ? run.x + run.width + lead : run.x - lead;
  const far = run.rtl ? run.x - over : run.x + run.width + over;
  const foot = from + ((run.rtl ? far - lean : far) - from) * done;
  // never outside the run and its margins: on both sides lies text that is already written
  const within = (x: number) => Math.min(Math.max(x, Math.min(from, far)), Math.max(from, far));
  return { top: run.y, bottom: run.y + run.height, nearTop: within(foot + lean), nearFoot: within(foot), far };
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const ALL = '-9999px -9999px, 9999px -9999px, 9999px 9999px, -9999px 9999px, -9999px -9999px';

/** The veil as a clip-path for its field: everything, with the veil cut out of it. */
export function veilClip(veil: Veil): string {
  const corners = [
    [veil.nearTop, veil.top],
    [veil.far, veil.top],
    [veil.far, veil.bottom],
    [veil.nearFoot, veil.bottom],
    [veil.nearTop, veil.top],
  ] as const;
  return `polygon(evenodd, ${ALL}, ${corners.map(([x, y]) => `${px(x)} ${px(y)}`).join(', ')})`;
}
