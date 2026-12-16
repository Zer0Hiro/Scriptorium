/** The quill's per-frame factor while its nib follows the caret. The ink is written at the same pace. */
export const QUILL_FOLLOW = 0.25;

/** Fraction of the remaining distance to cover this frame, for a per-frame factor `k` tuned at 60 fps. */
export function ease(k: number, dt: number): number {
  return 1 - (1 - k) ** (dt * 60);
}

/** Smooth start and stop over t in 0..1, clamped. */
export function easeInOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** `value` moved toward `target` by at most `step`. */
export function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}
