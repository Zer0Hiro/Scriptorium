// The 15 s tick that notices what the desktop may not tell main: a sleep, the network coming back,
// a change of addresses. Pure, so it is tested without a clock or a network.

export type Kick = 'resume' | 'online' | 'network';

/** What one tick saw. `addresses` is the sorted list of non-internal interface addresses. */
export interface Reading {
  wall: number;
  online: boolean;
  addresses: readonly string[];
}

/** The wall clock moved this much more than one tick: the computer slept between the two. */
const JUMP_MS = 45_000;

export function kicksFor(last: Reading, now: Reading): Kick[] {
  const kicks: Kick[] = [];
  if (now.wall - last.wall > JUMP_MS) kicks.push('resume');
  if (!last.online && now.online) kicks.push('online');
  if (last.addresses.join(' ') !== now.addresses.join(' ')) kicks.push('network');
  return kicks;
}
