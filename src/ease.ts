/** Fraction of the remaining distance to cover this frame, for a per-frame factor `k` tuned at 60 fps. */
export function ease(k: number, dt: number): number {
  return 1 - (1 - k) ** (dt * 60);
}
