// The outbox: every paper's life, and sending. No electron imports: the clock, the timers, the
// online test, the window to notify and the network are passed in, so node --test runs it.
//
// A paper's life, and nothing outside this table can happen:
//   none, draft, sealed, returned --save--> draft
//   draft --seal (a valid letter)--> sealed
//   sealed, waiting --takeBack--> draft
//   sealed, waiting --send--> sending
//   sending --the server took it--> gone, with a `sent` event
//   sending --a failure that may pass--> waiting;  --a failure that will not--> returned
//   waiting --72 hours since sealed--> returned
//   at launch: sealed --> returned (not-sent);  sending --> waiting
//   any but sending --discard--> gone
import { formatRecipient, type Parsed } from '../shared/address.ts';
import type { AccountId, Correspondent, Enclosed, EnclosureId, MailError, Paper, PaperContent, PaperEvent, PaperId, PaperStatus, Result, SentCopy, ServerSettings } from '../shared/ipc.ts';
import { build, messageIdFor, toLetter, type Letter } from './compose.ts';
import type { EnclosureStore, Source } from './enclosures.ts';
import { mapSmtpError, refusedSentence } from './errors.ts';
import type { Credential } from './imap.ts';
import type { Built, FileJob, PaperStore, StoredPaper } from './papers.ts';
import type { Delivery, Outgoing } from './smtp.ts';

export interface Clock {
  now(): number;
  /** Runs `run` after `ms`; the returned function cancels it. */
  after(ms: number, run: () => void): () => void;
}

/** Where an account's letters go, and what it signs in with. */
export interface Connection {
  readonly server: ServerSettings;
  readonly credential: Credential;
  /** For a browser sign-in account: for the expired sentence. */
  readonly oauth?: { readonly address: string; readonly testing: boolean };
}

export interface OutboxDeps {
  readonly store: PaperStore;
  readonly enclosures: EnclosureStore;
  readonly clock: Clock;
  readonly online: () => boolean;
  readonly notify: (event: PaperEvent) => void;
  /** The account's address and the name its letters go under; undefined when it is gone. */
  readonly account: (id: AccountId) => { address: string; name: string } | undefined;
  /** The outgoing server and the credential, or why there is none. `wait`: try again later. */
  readonly connect: (id: AccountId) => Promise<{ ok: true; value: Connection } | { ok: false; error: MailError; wait: boolean }>;
  readonly deliver: (connection: Connection, message: Outgoing) => Promise<Delivery>;
  /** A send through this connection worked: keep a server that discovery found. */
  readonly worked?: (id: AccountId, connection: Connection) => void;
  /** Whether the provider files the sent copy itself. */
  readonly sentCopy: (id: AccountId) => 'provider' | 'check';
  /** Puts the copy in Sent unless it is there already. Throws when IMAP fails. */
  readonly file: (job: FileJob, raw: Buffer) => Promise<'filed' | 'found' | 'none'>;
  readonly uuid: () => string;
  readonly log?: (line: string) => void;
}

export interface Outbox {
  readonly papers: () => Paper[];
  readonly save: (input: { id: PaperId | null; account: AccountId; content: PaperContent }) => Result<Paper>;
  readonly discard: (id: PaperId) => Result<null>;
  readonly seal: (id: PaperId, leavesAt: string) => Result<Paper>;
  readonly takeBack: (id: PaperId) => Result<Paper>;
  /** Puts files with a draft, sealed or returned paper, which becomes a draft. Throws `cancelled` on abort. */
  readonly enclose: (id: PaperId, sources: readonly Source[], signal?: AbortSignal) => Promise<Result<Enclosed>>;
  readonly unenclose: (id: PaperId, enclosure: EnclosureId) => Promise<Result<Paper>>;
  /** Resolves when the paper is queued; what happens next comes through `notify`. */
  readonly send: (id: PaperId) => Promise<Result<null>>;
  /** At launch: sealed papers come back and sending ones wait, until `kick` tries them. */
  readonly start: () => void;
  /** The account has its credential, or the connection is back: try what waits now. */
  readonly kick: (account?: AccountId) => void;
  /** An IMAP operation of this account worked: file the copies that could not be filed. */
  readonly fileLater: (account: AccountId) => void;
  readonly removeAccount: (account: AccountId) => number;
  /** Resolves when no attempt is running. */
  readonly idle: () => Promise<void>;
  readonly stop: () => void;
}

const RETRY_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];
const ONLINE_POLL_MS = 15_000;
const WAIT_LIMIT_MS = 72 * 3600_000;
const COPY_DELAY_MS = 5_000;
const COPY_TRIES = 5;
const COPY_LIMIT_MS = 7 * 24 * 3600_000;
const LIMITS = [
  { count: 20, ms: 10 * 60_000 },
  { count: 150, ms: 24 * 3600_000 },
] as const;

const BAD_CALL: MailError = { kind: 'unknown', sentence: 'Something went wrong inside Scriptorium.' };
const refusedCall = (sentence: string): { ok: false; error: MailError } => ({ ok: false, error: { kind: 'unknown', sentence } });

/** "David Levy", "David Levy and 2 others". */
export function recipientsPhrase(letter: Pick<Letter, 'to' | 'cc'>): string {
  const all = [...letter.to, ...letter.cc];
  const first = all[0] ? all[0].name || all[0].address : 'nobody';
  return all.length > 1 ? `${first} and ${all.length - 1} ${all.length === 2 ? 'other' : 'others'}` : first;
}

const publicPaper = ({ sealedAt: _s, built: _b, ...paper }: StoredPaper): Paper => paper;
const correspondent = (p: Parsed): Correspondent => ({ name: p.name || p.address, address: p.address });
const isEmpty = (c: PaperContent) => !c.to.trim() && !c.cc.trim() && !c.subject.trim() && !c.text.trim();
const MISSING_FILE: MailError = { kind: 'bad-letter', sentence: 'A file of this letter is missing. Take it off and enclose it again.' };

export function createOutbox(deps: OutboxDeps): Outbox {
  const { store, clock } = deps;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const iso = () => new Date(clock.now()).toISOString();
  /** One attempt at a time per account, in the order asked. */
  const queues = new Map<AccountId, Promise<void>>();
  const running = new Set<Promise<void>>();
  const retries = new Map<PaperId, { cancel: () => void; tries: number }>();
  const filing = new Set<string>();
  const enclosing = new Map<PaperId, Promise<void>>();
  const accepted: number[] = [];
  let pollCancel: (() => void) | null = null;
  let wasOnline = deps.online();

  const put = (paper: StoredPaper) => {
    paper.changed = iso();
    store.put(paper);
    deps.notify({ kind: 'changed', paper: publicPaper(paper) });
    return paper;
  };
  const setStatus = (paper: StoredPaper, status: PaperStatus) => put({ ...paper, status });
  /** What the user changed is a new letter: a sealed or returned paper becomes a draft, with new bytes at the next send. */
  const asDraft = (paper: StoredPaper) => setStatus({ ...paper, sealedAt: null, built: null }, { kind: 'draft' });

  const letterOf = (paper: StoredPaper) => {
    const account = deps.account(paper.account);
    return account ? toLetter(paper.content, account) : null;
  };
  const phraseOf = (paper: StoredPaper) => {
    const r = letterOf(paper);
    return r?.ok ? recipientsPhrase(r.letter) : 'nobody';
  };

  // ---- the rate limits, in memory: a fault or a hostile page that sends in a loop meets them first
  const overLimit = (): MailError | null => {
    const now = clock.now();
    for (const { count, ms } of LIMITS) {
      const inWindow = accepted.filter((t) => now - t < ms);
      if (inWindow.length >= count) {
        const minutes = Math.max(1, Math.ceil((inWindow[0]! + ms - now) / 60_000));
        const sentence =
          count === 20
            ? `Scriptorium sends 20 letters in 10 minutes at most. Try again in ${minutes} minutes.`
            : `Scriptorium sends 150 letters in a day at most. Try again in ${Math.ceil(minutes / 60)} hours.`;
        return { kind: 'too-many', sentence };
      }
    }
    return null;
  };

  // ---- waiting: 30 s, 2 min, 10 min, then every 30 min; and at once when the connection comes back
  const cancelRetry = (id: PaperId) => {
    retries.get(id)?.cancel();
    retries.delete(id);
  };
  const anyWaiting = () => store.list().some((p) => p.status.kind === 'waiting');
  const poll = () => {
    pollCancel?.();
    pollCancel = null;
    if (!anyWaiting()) return;
    pollCancel = clock.after(ONLINE_POLL_MS, () => {
      const online = deps.online();
      if (online && !wasOnline) kick();
      wasOnline = online;
      poll();
    });
  };

  const wait = (paper: StoredPaper, error: MailError | null) => {
    const sealedAt = paper.sealedAt ? Date.parse(paper.sealedAt) : clock.now();
    if (clock.now() - sealedAt > WAIT_LIMIT_MS) {
      cancelRetry(paper.id);
      setStatus(paper, { kind: 'returned', error: { kind: 'timeout', sentence: `The letter to ${phraseOf(paper)} could not go in three days. It was not sent.` } });
      return;
    }
    const tries = (retries.get(paper.id)?.tries ?? 0) + 1;
    cancelRetry(paper.id);
    const ms = RETRY_MS[Math.min(tries - 1, RETRY_MS.length - 1)]!;
    const since = paper.status.kind === 'waiting' ? paper.status.since : iso();
    setStatus(paper, { kind: 'waiting', since, nextTry: new Date(clock.now() + ms).toISOString(), error });
    retries.set(paper.id, { tries, cancel: clock.after(ms, () => void send(paper.id)) });
    wasOnline = deps.online();
    poll();
  };

  // ---- the copy in Sent: asked of the server each time, so one copy either way
  const fileJob = async (job: FileJob): Promise<SentCopy> => {
    if (filing.has(job.messageId)) return 'later';
    filing.add(job.messageId);
    try {
      const raw = store.message(job.file);
      if (!raw) {
        store.removeJob(job.messageId);
        log('A sent copy lost its message file and was dropped.');
        return 'none';
      }
      const found = await deps.file(job, raw);
      store.removeJob(job.messageId);
      return found === 'none' ? 'none' : 'filed';
    } catch (err) {
      const next = { ...job, tries: job.tries + 1 };
      if (next.tries >= COPY_TRIES || clock.now() - Date.parse(job.since) > COPY_LIMIT_MS) {
        store.removeJob(job.messageId);
        log(`A sent copy could not be filed after ${next.tries} tries and was dropped: ${(err as { code?: string }).code ?? 'failure'}`);
      } else store.putJob(next);
      return 'later';
    } finally {
      filing.delete(job.messageId);
    }
  };

  /** The copy to file, kept before the paper goes, so a restart files it too. Null when the provider files it. */
  const keepCopy = (paper: StoredPaper, built: Built, raw: Buffer): FileJob | null => {
    if (deps.sentCopy(paper.account) === 'provider') return null;
    const job: FileJob = { account: paper.account, file: deps.uuid(), messageId: built.messageId, date: built.date, since: iso(), tries: 0 };
    store.keepMessage(job.file, raw);
    store.putJob(job);
    return job;
  };

  const copyOf = async (job: FileJob | null): Promise<SentCopy> => {
    if (!job) return 'provider';
    await new Promise<void>((r) => clock.after(COPY_DELAY_MS, r)); // a provider that files it has done it by now
    return fileJob(job);
  };

  // ---- one attempt
  const attempt = async (id: PaperId) => {
    const paper = store.get(id);
    const built = paper?.built;
    if (!paper || paper.status.kind !== 'sending' || !built) return;
    const raw = store.message(paper.id);
    if (!raw) {
      // the message file is gone: the letter cannot go as it was built
      setStatus({ ...paper, built: null }, { kind: 'returned', error: BAD_CALL });
      return;
    }
    const letter = letterOf(paper);
    const phrase = letter?.ok ? recipientsPhrase(letter.letter) : 'nobody';
    const connection = await deps.connect(paper.account);
    if (!connection.ok) {
      if (connection.wait) wait(paper, connection.error);
      else setStatus({ ...paper, built: null }, { kind: 'returned', error: connection.error });
      return;
    }
    const message: Outgoing = { envelope: built.envelope, raw };
    let delivery: Delivery;
    try {
      delivery = await deps.deliver(connection.value, message);
    } catch (err) {
      const failure = mapSmtpError(err, {
        server: connection.value.server,
        online: deps.online(),
        recipients: phrase,
        ...(connection.value.oauth ? { oauth: connection.value.oauth } : {}),
      });
      log(`paper ${id} did not go: ${String((err as { code?: unknown }).code ?? 'failure')} ${String((err as { responseCode?: unknown }).responseCode ?? '')}`.trim());
      const current = store.get(id) ?? paper;
      if (failure.wait) wait(current, failure.error);
      else setStatus({ ...current, built: null }, { kind: 'returned', error: failure.error });
      return;
    }
    cancelRetry(id);
    deps.worked?.(paper.account, connection.value);
    const recipients = letter?.ok ? [...letter.letter.to, ...letter.letter.cc] : [];
    const refusedSet = new Set(delivery.rejected.map((a) => a.toLowerCase()));
    const refused = recipients.filter((r) => refusedSet.has(r.address.toLowerCase()));
    const took = recipients.filter((r) => !refusedSet.has(r.address.toLowerCase()));
    // the server took it: the paper goes now, so a restart cannot send it again
    const job = keepCopy(paper, built, raw);
    store.remove(id);
    // the copy for refused addresses keeps the files; a letter that went to everyone takes them away
    if (refused.length === 0) await deps.enclosures.removePaper(id);
    const copy = await copyOf(job);
    deps.notify({ kind: 'sent', id, to: took.map(correspondent), refused: refused.map(correspondent), copy });
    if (refused.length > 0) {
      // the copy for the refused addresses comes back, so the user can correct them and seal again
      const sentence = refusedSentence(connection.value.server.host, refused.map((r) => r.address), true);
      put({
        ...paper,
        content: { ...paper.content, to: refused.map(formatRecipient).join(', '), cc: '' },
        status: { kind: 'returned', error: { kind: 'recipient-refused', sentence } },
        built: null,
        sealedAt: null,
      });
    }
  };

  const enqueue = (account: AccountId, id: PaperId) => {
    const previous = queues.get(account) ?? Promise.resolve();
    const next = previous.then(() => attempt(id)).catch((err: unknown) => log(`paper ${id}: ${err instanceof Error ? err.name : 'failure'}`));
    queues.set(account, next);
    running.add(next);
    void next.finally(() => running.delete(next));
  };

  // ---- the commands
  async function send(id: PaperId): Promise<Result<null>> {
    const paper = store.get(id);
    if (!paper || (paper.status.kind !== 'sealed' && paper.status.kind !== 'waiting')) return refusedCall('Only a sealed letter can be sent.');
    cancelRetry(id);
    let built = paper.built;
    if (!built) {
      const limit = overLimit();
      if (limit) {
        setStatus(paper, { kind: 'returned', error: limit });
        return { ok: true, value: null };
      }
      const account = deps.account(paper.account);
      const letter = account && toLetter(paper.content, account);
      if (!account || !letter?.ok) {
        setStatus(paper, { kind: 'returned', error: letter && !letter.ok ? letter.error : BAD_CALL });
        return { ok: true, value: null };
      }
      const messageId = messageIdFor(letter.letter.from.address, deps.uuid());
      const date = new Date(clock.now());
      let files;
      try {
        files = await Promise.all(paper.enclosures.map(async (e) => ({ name: e.name, content: await deps.enclosures.read(paper.id, e.id) })));
      } catch {
        setStatus(paper, { kind: 'returned', error: MISSING_FILE });
        return { ok: true, value: null };
      }
      const bytes = await build(letter.letter, messageId, date, files);
      accepted.push(clock.now());
      store.keepMessage(id, bytes.raw);
      built = { messageId, date: date.toISOString(), envelope: bytes.envelope };
    }
    const latest = store.get(id);
    if (!latest || (latest.status.kind !== 'sealed' && latest.status.kind !== 'waiting')) return refusedCall('Only a sealed letter can be sent.');
    setStatus({ ...latest, built }, { kind: 'sending' });
    enqueue(latest.account, id);
    return { ok: true, value: null };
  }

  function kick(account?: AccountId) {
    for (const p of store.list()) {
      if (p.status.kind === 'waiting' && (!account || p.account === account)) void send(p.id);
    }
  }

  return {
    papers: () => store.list().map(publicPaper),

    save: ({ id, account, content }) => {
      if (!deps.account(account)) return { ok: false, error: BAD_CALL };
      const existing = id ? store.get(id) : undefined;
      if (id && !existing) return refusedCall('This letter is no longer kept.');
      if (existing && (existing.status.kind === 'waiting' || existing.status.kind === 'sending')) return refusedCall('This letter is on its way. Take it back first.');
      if (existing && existing.account !== account) return { ok: false, error: BAD_CALL };
      const paper: StoredPaper = {
        id: existing?.id ?? (deps.uuid() as PaperId),
        account,
        content,
        status: { kind: 'draft' },
        changed: iso(),
        sealedAt: null,
        built: null, // what the user changed is a new letter: new bytes at the next send
        enclosures: existing?.enclosures ?? [],
      };
      store.put(paper);
      return { ok: true, value: publicPaper(paper) };
    },

    discard: (id) => {
      const paper = store.get(id);
      if (paper?.status.kind === 'sending') return refusedCall('This letter is on its way.');
      cancelRetry(id);
      store.remove(id);
      void deps.enclosures.removePaper(id);
      return { ok: true, value: null };
    },

    seal: (id, leavesAt) => {
      const paper = store.get(id);
      if (!paper || paper.status.kind !== 'draft') return refusedCall('Only a letter being written can be sealed.');
      if (isEmpty(paper.content) && paper.enclosures.length === 0) return { ok: false, error: { kind: 'bad-letter', sentence: 'Nothing to seal. The page is empty.' } };
      const letter = letterOf(paper);
      if (!letter) return { ok: false, error: BAD_CALL };
      if (!letter.ok) return letter;
      if (!deps.enclosures.present(paper.id, paper.enclosures)) return { ok: false, error: MISSING_FILE };
      const sealed = setStatus({ ...paper, sealedAt: iso() }, { kind: 'sealed', leavesAt });
      return { ok: true, value: publicPaper(sealed) };
    },

    enclose: (id, sources, signal) => {
      // one at a time per paper, so two calls cannot both fill the room that is left
      const run = (enclosing.get(id) ?? Promise.resolve()).then(async (): Promise<Result<Enclosed>> => {
        const paper = store.get(id);
        if (!paper || paper.status.kind === 'waiting' || paper.status.kind === 'sending') return refusedCall('This letter is on its way. Take it back first.');
        const { added, left } = await deps.enclosures.add(id, paper.enclosures, sources, signal);
        const latest = store.get(id);
        if (!latest || latest.status.kind === 'waiting' || latest.status.kind === 'sending') {
          await Promise.all(added.map((e) => deps.enclosures.remove(id, e.id)));
          return refusedCall('This letter is on its way. Take it back first.');
        }
        const next = added.length === 0 ? latest : asDraft({ ...latest, enclosures: [...latest.enclosures, ...added] });
        return { ok: true, value: { paper: publicPaper(next), left } };
      });
      enclosing.set(id, run.then(() => undefined, () => undefined));
      return run;
    },

    unenclose: async (id, enclosure) => {
      const paper = store.get(id);
      if (!paper || paper.status.kind === 'waiting' || paper.status.kind === 'sending') return refusedCall('This letter is on its way. Take it back first.');
      if (!paper.enclosures.some((e) => e.id === enclosure)) return { ok: false, error: BAD_CALL };
      await deps.enclosures.remove(id, enclosure);
      const latest = store.get(id) ?? paper;
      const next = asDraft({ ...latest, enclosures: latest.enclosures.filter((e) => e.id !== enclosure) });
      return { ok: true, value: publicPaper(next) };
    },

    takeBack: (id) => {
      const paper = store.get(id);
      if (!paper || (paper.status.kind !== 'sealed' && paper.status.kind !== 'waiting')) return refusedCall('This letter cannot be taken back now.');
      cancelRetry(id);
      const draft = setStatus({ ...paper, sealedAt: null, built: null }, { kind: 'draft' });
      return { ok: true, value: publicPaper(draft) };
    },

    send,

    start: () => {
      for (const paper of store.list()) {
        if (paper.status.kind === 'sealed') {
          setStatus(
            { ...paper, sealedAt: null },
            { kind: 'returned', error: { kind: 'not-sent', sentence: `Scriptorium closed before the letter to ${phraseOf(paper)} left. It was not sent.` } },
          );
        } else if (paper.status.kind === 'sending') {
          // it may or may not have gone: tried again with the same Message-ID
          setStatus(paper, { kind: 'waiting', since: iso(), nextTry: null, error: null });
        }
      }
      // the waiting letters go at the account's first kick, once the page has said that they wait
      for (const job of store.jobs()) void fileJob(job);
      // files a crash left without a paper
      void deps.enclosures.sweep(new Set(store.list().map((p) => p.id)));
    },

    kick,

    fileLater: (account) => {
      for (const job of store.jobs()) if (job.account === account) void fileJob(job);
    },

    removeAccount: (account) => {
      const gone = store.list().filter((p) => p.account === account);
      for (const p of gone) cancelRetry(p.id);
      for (const p of gone) void deps.enclosures.removePaper(p.id);
      return store.removeAccount(account);
    },

    idle: () => Promise.all([...running]).then(() => undefined),

    stop: () => {
      for (const id of [...retries.keys()]) cancelRetry(id);
      pollCancel?.();
    },
  };
}
