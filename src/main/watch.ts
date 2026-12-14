// The watch: one IMAP connection per account that idles on the inbox and announces new letters.
// No electron import: the clock, the online test and the listener are passed in, like the outbox's.
import type { FetchMessageObject, ImapFlow } from 'imapflow';
import type { LetterSummary, ServerSettings } from '../shared/ipc.ts';
import { createClient, SUMMARY_FIELDS, summarise, type ClientAuth, type ConnectOptions, type Credential } from './imap.ts';
import { OAuthFailure } from './oauth.ts';
import type { Clock } from './outbox.ts';

/** Every UID below `next` has been handed out. */
export interface Mark {
  uidValidity: string;
  next: number;
}

/** Pure. The UIDs nobody has had yet, oldest first, and the mark after them. */
export function claim(mark: Mark, uidValidity: string, uids: readonly number[]): { mark: Mark; fresh: number[] } {
  if (uidValidity !== mark.uidValidity) return { mark, fresh: [] };
  const fresh = [...new Set(uids)].filter((uid) => Number.isInteger(uid) && uid >= mark.next).sort((a, b) => a - b);
  const last = fresh.at(-1);
  return { mark: last === undefined ? mark : { uidValidity, next: last + 1 }, fresh };
}

export interface WatchTimings {
  /** The waits after a failed or lost connection. The last one repeats. */
  backoff: readonly number[];
  /** A connection that lived this long clears the backoff. */
  settledMs: number;
  /** A letter younger than this on arrival is news, and knocks. */
  freshMs: number;
  /** How long a probe after a network change waits for an answer. */
  probeMs: number;
  /** At least this long between two planned reconnects. */
  plannedGapMs: number;
  /** Read flags from other devices are gathered this long into one event. */
  readGatherMs: number;
  /** A `changed` goes this long after the last removal heard... */
  changedQuietMs: number;
  /** ...and at most once in this long. */
  changedGapMs: number;
  /** A hush nobody releases ends after this long. */
  hushMs: number;
}
export interface WatchDeps {
  server: ServerSettings;
  credential: Credential;
  clock: Clock;
  online(): boolean;
  /** For the jitter. */
  random(): number;
  emit(event: WatchEvent): void;
  /** The tests pass short ones. */
  timings?: Partial<WatchTimings>;
  options?: ConnectOptions;
  log?(line: string): void;
}
export type WatchEvent =
  | { kind: 'arrived'; letters: LetterSummary[]; total: number; unseen: number; fresh: boolean }
  | { kind: 'rebuilt' } // UIDVALIDITY changed
  | { kind: 'state'; state: WatchState; error?: unknown }
  /** Letters read or unread on another device, by UID in the inbox of `uidValidity`. */
  | { kind: 'read'; uidValidity: string; letters: { uid: number; seen: boolean }[] }
  /** A letter left the inbox somewhere: fetch the inbox again. */
  | { kind: 'changed' };
export type WatchState = 'watching' | 'polling' | 'reconnecting' | 'offline' | 'stopped';
export interface Watch {
  /** Starts from this mark. Called again while running, it only moves the mark forward, or takes a mark with a new `uidValidity`. */
  start(mark: Mark): void;
  stop(): Promise<void>;
  /** Something changed outside: look now. Never throws and is safe at any moment. */
  kick(why: 'online' | 'resume' | 'network' | 'user'): void;
  /** The computer is about to sleep: close, and wait for a kick. */
  sleep(): void;
  state(): WatchState;
  /** A letter is about to be moved into the inbox by this app: announce nothing until `release`. */
  hush(): { release(mark: Mark | null): void };
}

const TIMINGS: WatchTimings = {
  backoff: [1_000, 5_000, 15_000, 30_000, 60_000],
  settledMs: 60_000,
  freshMs: 300_000,
  probeMs: 10_000,
  plannedGapMs: 30_000,
  readGatherMs: 300,
  changedQuietMs: 1_000,
  changedGapMs: 5_000,
  hushMs: 10_000,
};
/** imapflow closes a session this long before `sessionExpires` (its default `sessionExpiryLead`). */
const SESSION_LEAD_MS = 5 * 60_000;
/** Each wait changes by up to this much either way, so many clients do not come back at once. */
const JITTER = 0.2;
const STOP_LOGOUT_MS = 1_000;

type Phase =
  | { kind: 'stopped' }
  | { kind: 'connecting'; client: ImapFlow | null }
  | { kind: 'open'; client: ImapFlow; since: number; expiresAt: number | null; idles: boolean }
  | { kind: 'waiting'; cancel: () => void }
  | { kind: 'offline' }
  | { kind: 'asleep' };

const refused = (err: unknown) => typeof err === 'object' && err !== null && (err as { authenticationFailed?: unknown }).authenticationFailed === true;
const codeOf = (err: unknown) => (typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : 'no code');
const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

export function createWatch(deps: WatchDeps): Watch {
  const t: WatchTimings = { ...TIMINGS, ...deps.timings };
  const { clock, credential } = deps;
  const log = (line: string) => deps.log?.(`watch: ${line}`);

  let phase: Phase = { kind: 'stopped' };
  let mark: Mark | null = null;
  /** Each connect or wait gets a number; a step that finds a newer one gives up. */
  let attempt = 0;
  /** How many waits in a row: the index into the backoff. */
  let failures = 0;
  let lastPlanned = -Infinity;
  /** stop() was called: no event after it. */
  let ended = false;
  let told: WatchState | null = null;

  const state = (): WatchState => {
    switch (phase.kind) {
      case 'open':
        return phase.idles ? 'watching' : 'polling';
      case 'offline':
      case 'stopped':
        return phase.kind;
      default:
        return 'reconnecting';
    }
  };
  const emit = (event: WatchEvent) => {
    if (!ended) deps.emit(event);
  };
  /** Moves to the next phase, with one log line, and tells the listener when its state changed. */
  const enter = (next: Phase, line: string, error?: unknown) => {
    phase = next;
    log(line);
    const now = state();
    if (now !== told || error !== undefined) {
      told = now;
      emit(error === undefined ? { kind: 'state', state: now } : { kind: 'state', state: now, error });
    }
  };
  const clientOf = (p: Phase) => (p.kind === 'open' || p.kind === 'connecting' ? p.client : null);
  const isOpen = (c: ImapFlow) => phase.kind === 'open' && phase.client === c;

  // ---- finding letters: one catch-up at a time; a request during a run makes it go round again
  let running = false;
  let again = false;
  let pushed = false;

  const lookOnce = async (c: ImapFlow, push: boolean) => {
    const box = c.mailbox;
    if (!box || !mark) throw new Error('no inbox');
    const uidValidity = String(box.uidValidity);
    if (uidValidity !== mark.uidValidity) {
      // the server built the mailbox again: start over from here and announce nothing
      mark = { uidValidity, next: Number(box.uidNext) };
      log('the inbox was rebuilt');
      emit({ kind: 'rebuilt' });
      return;
    }
    const found: FetchMessageObject[] = [];
    for await (const m of c.fetch(`${mark.next}:*`, SUMMARY_FIELDS, { uid: true })) found.push(m);
    const status = await c.status('INBOX', { messages: true, unseen: true });
    // status() can resolve false with no error when the connection closes under it
    if (!status || !Number.isInteger(status.messages)) throw new Error('no status');
    // from here to the emit, no await: an inbox fetch cannot claim a UID in between
    if (!mark || mark.uidValidity !== uidValidity) return;
    // a hush began while this look ran: what it found may be the moved letter, so leave it for the release
    if (hushed) {
      again = true;
      return;
    }
    const claimed = claim(mark, uidValidity, found.map((m) => m.uid));
    mark = claimed.mark;
    if (claimed.fresh.length === 0) return;
    const fresh = new Set(claimed.fresh);
    const now = clock.now();
    const letters = found
      .filter((m) => fresh.has(m.uid))
      .sort((a, b) => a.uid - b.uid)
      .map((m) => summarise(m, 'inbox', uidValidity));
    // a letter that says when it arrived is news only when that was recent; a push is news otherwise
    const news = letters.some((l) => (l.arrived > 0 ? now - l.arrived < t.freshMs : push));
    emit({
      kind: 'arrived',
      letters: letters.map(({ arrived: _, ...letter }) => letter),
      total: status.messages!,
      unseen: status.unseen ?? letters.filter((l) => !l.seen).length,
      fresh: news,
    });
  };

  const catchUp = async (push: boolean) => {
    again = true;
    pushed ||= push;
    if (running || hushed) return; // a hush runs the catch-up it held back when it is released
    running = true;
    try {
      while (again && phase.kind === 'open' && !hushed) {
        again = false;
        const push = pushed;
        pushed = false;
        try {
          await lookOnce(phase.client, push);
        } catch (err) {
          // nothing moved; the next catch-up fetches the same range
          log(`catch-up failed (${codeOf(err)})`);
        }
      }
    } finally {
      running = false;
    }
  };

  // ---- what other devices did: read flags gathered into one event, removals into a quiet `changed`
  let reads = new Map<number, boolean>();
  let readTimer: (() => void) | null = null;
  const heardFlags = (uid: number, seen: boolean) => {
    reads.set(uid, seen);
    readTimer ??= clock.after(t.readGatherMs, () => {
      readTimer = null;
      const letters = [...reads].map(([uid, seen]) => ({ uid, seen }));
      reads = new Map();
      if (mark && letters.length > 0) emit({ kind: 'read', uidValidity: mark.uidValidity, letters });
    });
  };
  let changedTimer: (() => void) | null = null;
  let lastChanged = -Infinity;
  const heardRemoval = () => {
    changedTimer?.();
    const at = Math.max(clock.now() + t.changedQuietMs, lastChanged + t.changedGapMs);
    changedTimer = clock.after(at - clock.now(), () => {
      changedTimer = null;
      lastChanged = clock.now();
      emit({ kind: 'changed' });
    });
  };

  // ---- the hush: while the app moves a letter into the inbox, its EXISTS is not news
  let hushed: object | null = null;
  const moveMark = (next: Mark) => {
    if (!mark || next.uidValidity !== mark.uidValidity || next.next > mark.next) mark = { ...next };
  };
  const hush = () => {
    const token = {};
    hushed = token;
    let done = false;
    const end = async (next: Mark | null) => {
      if (done) return;
      done = true;
      cancel();
      try {
        if (next) moveMark(next);
        else if (phase.kind === 'open') {
          // the server gave no new UID: whatever is in the inbox now is not news
          const c = phase.client;
          const status = await c.status('INBOX', { uidNext: true, uidValidity: true });
          if (status && status.uidNext !== undefined && status.uidValidity !== undefined) {
            moveMark({ uidValidity: String(status.uidValidity), next: Number(status.uidNext) });
          }
        }
      } catch (err) {
        log(`release failed (${codeOf(err)})`);
      } finally {
        if (hushed === token) hushed = null;
        if (again) void catchUp(pushed);
      }
    };
    const cancel = clock.after(t.hushMs, () => void end(null));
    return { release: (next: Mark | null) => void end(next) };
  };

  // ---- the connection
  const halt = (error: unknown) => {
    attempt++;
    enter({ kind: 'stopped' }, 'stopped, the sign-in was refused', error);
  };

  const schedule = (ms: number) => {
    const id = ++attempt;
    const cancel = clock.after(ms, () => {
      if (id === attempt && phase.kind === 'waiting') void connect();
    });
    enter({ kind: 'waiting', cancel }, `waiting ${seconds(ms)}`);
  };

  const wait = () => {
    if (!deps.online()) return enter({ kind: 'offline' }, 'offline');
    const base = t.backoff[Math.min(failures, t.backoff.length - 1)] ?? 60_000;
    failures++;
    schedule(Math.round(base * (1 + (deps.random() * 2 - 1) * JITTER)));
  };

  /** The open connection is gone. `planned`: imapflow closed it before the token ran out. */
  const closed = (c: ImapFlow, cause: 'event' | 'probe') => {
    if (phase.kind !== 'open' || phase.client !== c) return;
    const now = clock.now();
    const { since, expiresAt } = phase;
    const planned = cause === 'event' && c.closedByClient && expiresAt !== null && now >= expiresAt - SESSION_LEAD_MS - 1_000;
    if (planned) {
      log('closed, planned');
      const at = Math.max(now, lastPlanned + t.plannedGapMs);
      lastPlanned = at;
      if (at > now) return schedule(at - now);
      return void connect();
    }
    log(cause === 'probe' ? 'closed, the probe had no answer' : 'closed');
    if (now - since >= t.settledMs) failures = 0;
    wait();
  };

  const listen = (c: ImapFlow) => {
    c.on('error', (err: unknown) => log(`error ${codeOf(err)}`)); // imapflow closes the client itself
    c.on('close', () => closed(c, 'event'));
    c.on('exists', (event: { count: number; prevCount: number }) => {
      if (isOpen(c) && event.count > event.prevCount) void catchUp(true);
    });
    // a flag change names its letter; a removal may name only a sequence number, so it means: look again
    c.on('flags', (event: { uid?: number; flags?: Set<string> }) => {
      if (!isOpen(c)) return;
      if (event.uid) heardFlags(event.uid, event.flags?.has('\\Seen') ?? false);
      else heardRemoval();
    });
    c.on('expunge', () => {
      if (isOpen(c)) heardRemoval();
    });
  };

  const connect = async () => {
    const id = ++attempt;
    enter({ kind: 'connecting', client: null }, 'connecting');
    for (let retried = false; ; retried = true) {
      let c: ImapFlow | null = null;
      try {
        let auth: ClientAuth;
        let expiresAt: number | null = null;
        if (credential.kind === 'password') auth = { pass: credential.password };
        else {
          const accessToken = await credential.tokens.get();
          // no await between the two: the session ends with the token it signed in with
          expiresAt = credential.tokens.expiresAt();
          auth = { accessToken };
        }
        if (id !== attempt) return;
        c = createClient(deps.server, auth, { ...deps.options, watch: { expiresAt } });
        phase = { kind: 'connecting', client: c };
        listen(c);
        await c.connect();
        if (id !== attempt) return void c.close();
        await c.mailboxOpen('INBOX');
        if (id !== attempt) return void c.close();
        const idles = c.capabilities.has('IDLE');
        enter({ kind: 'open', client: c, since: clock.now(), expiresAt, idles }, idles ? 'watching' : 'polling');
        void catchUp(false);
        return;
      } catch (err) {
        c?.close();
        if (id !== attempt) return;
        if (refused(err)) {
          // a refused token may have been revoked or rotated early: refresh once; never a password twice
          if (credential.kind === 'oauth' && !retried) {
            credential.tokens.invalidate();
            continue;
          }
          return halt(err);
        }
        if (err instanceof OAuthFailure && err.kind === 'expired') return halt(err);
        log(`could not connect (${err instanceof OAuthFailure ? err.kind : codeOf(err)})`);
        return wait();
      }
    }
  };

  /** Closes whatever is open and connects again at once. */
  const reconnect = () => {
    const c = clientOf(phase);
    if (phase.kind === 'waiting') phase.cancel();
    failures = 0;
    void connect(); // moves the phase on first, so the close below is not taken for a drop
    c?.close();
  };

  const probe = (c: ImapFlow) => {
    let answered = false;
    const cancel = clock.after(t.probeMs, () => {
      if (answered || !isOpen(c)) return;
      closed(c, 'probe');
      c.close();
    });
    c.noop().then(
      () => {
        answered = true;
        cancel();
        void catchUp(false);
      },
      () => {
        answered = true;
        cancel();
      },
    );
  };

  return {
    start: (next) => {
      if (!mark || next.uidValidity !== mark.uidValidity || next.next > mark.next) mark = { ...next };
      if (phase.kind === 'stopped' && !ended) void connect();
    },
    stop: async () => {
      if (ended) return;
      const c = clientOf(phase);
      if (phase.kind === 'waiting') phase.cancel();
      attempt++;
      enter({ kind: 'stopped' }, 'stopped');
      ended = true;
      if (!c) return;
      if (c.usable) await Promise.race([c.logout().catch(() => undefined), new Promise<void>((r) => clock.after(STOP_LOGOUT_MS, r))]);
      c.close();
    },
    kick: (why) => {
      try {
        switch (phase.kind) {
          case 'stopped':
            return;
          case 'waiting':
          case 'offline':
          case 'asleep':
            return reconnect();
          case 'connecting':
            if (why === 'resume') reconnect();
            return;
          case 'open':
            if (why === 'resume') return reconnect(); // a socket that slept is not trusted
            if (why === 'network') return probe(phase.client);
            return;
        }
      } catch (err) {
        log(`kick failed (${codeOf(err)})`);
      }
    },
    sleep: () => {
      if (phase.kind === 'stopped') return;
      const c = clientOf(phase);
      if (phase.kind === 'waiting') phase.cancel();
      attempt++;
      enter({ kind: 'asleep' }, 'asleep');
      c?.close();
    },
    state,
    hush,
  };
}
