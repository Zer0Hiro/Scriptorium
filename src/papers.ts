// The paper on the page, its saving, and the seal's wait. Main keeps the papers; this keeps which
// one is on the page and what the seal is doing to it.
import type { Say, Slips } from './slips';
import type { Heading, FieldName } from './heading';
import type { SealAnswer } from './objects';
import { checkRecipients, PAPER_MAX, parseRecipients } from './shared/address';
import { size } from './files';
import type { AccountSummary, Correspondent, Enclosed, Enclosure, EnclosureId, MailApi, MailError, Paper, PaperContent, PaperEvent, PaperId, Result, Thread } from './shared/ipc';
import type { SoundName } from './sound';
import type { Taken } from './spilling';
import { mountUnsent } from './unsent';

const WAIT_MS = 10_000;
const DOUBLE_CLICK_MS = 600;
const SAVE_AFTER_MS = 1_000;
const SHEET_AFTER_MS = 350;
/** The pigeon leaves by the window on the right, after the fold's pat and the fresh sheet. */
const PIGEON_AFTER_MS = 600;
const PIGEON_PAN = 0.5;
const HELD_MS = 10_000;

/** The seal: at rest, or warm on the page's paper until `leavesAt` (Date.now() clock). */
type Wax =
  | { readonly kind: 'cold' }
  | { readonly kind: 'warm'; readonly pressedAt: number; readonly leavesAt: number; readonly timer: number; readonly sealed: Promise<PaperId | null> };

export interface PapersHost {
  readonly mail: MailApi;
  readonly heading: Heading;
  readonly unsentGroup: HTMLElement;
  readonly account: () => AccountSummary | null;
  /** Whether the draft lies on the page, rather than the sheet or a letter. */
  readonly onDraft: () => boolean;
  readonly showDraft: () => void;
  readonly home: () => void;
  /** Main is still looking for the outgoing server, or has found none: null while unknown. */
  readonly noOutgoing: () => boolean;
  readonly askOutgoing: (error?: MailError) => void;
  readonly askSignIn: () => void;
  readonly expired: (error: MailError) => void;
  readonly breakSeal: () => void;
  readonly say: Say;
  readonly slips: Slips;
  readonly play: (name: SoundName, pan?: number) => void;
  readonly failed: () => void;
  readonly reducedMotion: () => boolean;
  /** Everyone written to in this session, for the suggestions. */
  readonly wroteTo: (people: Correspondent[]) => void;
  /** The files of the paper on the page, whenever they or the page change. */
  readonly showFiles: (files: readonly Enclosure[]) => void;
  /** Files of a forward are still coming. */
  readonly fetchingFiles: () => boolean;
}

export interface Papers {
  /** What pressing the seal does, decided inside the click or key handler. */
  readonly press: () => SealAnswer;
  readonly warm: () => boolean;
  /** Escape while the focus is in the draft, on the seal or on body: the seal is taken back. Returns whether it was warm. */
  readonly escape: () => boolean;
  /** An edit in the heading or the body. */
  readonly edited: () => void;
  /** Saves at once: a letter or the list opens, or the window is hidden. */
  readonly saveNow: () => void;
  /** Lays a new paper on the page, setting aside an unfinished letter first. `note` is said with it. */
  readonly lay: (content: PaperContent, focus: FieldName) => void;
  /** At launch, once the account is known. Gives the sentence to say once the inbox has had its say. */
  readonly launch: () => Promise<{ text: string; hold?: number } | null>;
  readonly forgetAccount: () => void;
  /** How many papers are on this computer, for the account removal sentence. */
  readonly count: () => number;
  /**
   * Puts files with the paper on the page: saved first, so it has an id, even with four empty fields.
   * A warm seal breaks, as an edit breaks it. Null when there is no account.
   */
  readonly enclose: (run: (id: PaperId) => Promise<Result<Enclosed>>) => Promise<Result<Enclosed> | null>;
  readonly unenclose: (enclosure: EnclosureId) => Promise<Result<Paper> | null>;
  readonly files: () => readonly Enclosure[];
  /** No words and no files on the page. */
  readonly blank: () => boolean;
  /**
   * The cup is spilt over the page: the letter is saved and taken off it at once, and a fresh sheet lies there.
   * Main keeps the paper until `discard`, so a letter under the tea is still there if Scriptorium closes.
   */
  readonly spill: () => Taken;
  readonly dev: object;
}

/** A sheet on the page. `id` is its paper, null until it is first saved. */
interface Leaf {
  id: PaperId | null;
}

const people = (n: number) => (n === 1 ? '1 other' : `${n} others`);

/** "David Levy and 2 others", or "nobody" for a letter with no readable recipient. */
function phraseOf(content: Pick<PaperContent, 'to' | 'cc'>): string {
  const all = [...parseRecipients(content.to), ...parseRecipients(content.cc)].flatMap((t) => (t.ok ? [t.value] : []));
  if (all.length === 0) return 'nobody';
  const first = all[0]!.name || all[0]!.address;
  return all.length === 1 ? first : `${first} and ${people(all.length - 1)}`;
}

export function mountPapers(host: PapersHost): Papers {
  const { mail, heading } = host;
  const papers = new Map<PaperId, Paper>();
  /** The sheet on the page. Each new sheet is a new object, so a save that ends late still names its own sheet. */
  let leaf: Leaf = { id: null };
  /** The sheet under the tea, until it is taken back or thrown away. */
  let spilt: Leaf | null = null;
  let pageThread: Thread | null = null;
  let wax: Wax = { kind: 'cold' };
  let waitMs = WAIT_MS;
  let saveTimer = 0;
  /** One save at a time, so a new sheet never becomes two papers. */
  let saving: Promise<PaperId | null> = Promise.resolve(null);
  /** Letters that left the page and whose news is still to come. */
  const leaving = new Set<PaperId>();
  /** Letters that went to some and came back for the rest: they go to Unsent, not on the page. */
  const partial = new Set<PaperId>();

  const unsent = mountUnsent(host.unsentGroup, {
    to: (p) => {
      const phrase = phraseOf(p.content);
      return phrase === 'nobody' ? 'To nobody yet' : `To ${phrase}`;
    },
    open: (id) => openPaper(id),
    sendNow: (id) => void mail.send(id),
    takeBack: (id) => {
      void mail.takeBack(id).then((r) => {
        if (r.ok) {
          papers.set(id, r.value);
          openPaper(id);
        } else host.say(r.error.sentence);
      });
    },
    throwAway: (id) => {
      papers.delete(id);
      void mail.discardPaper(id);
      showUnsent();
    },
    home: host.home,
  });
  const pageFiles = (): readonly Enclosure[] => (leaf.id ? (papers.get(leaf.id)?.enclosures ?? []) : []);
  /** No words and no files: a sheet that is no paper. */
  const blank = () => heading.isEmpty() && pageFiles().length === 0;
  const showUnsent = () => {
    host.showFiles(pageFiles());
    const away = [...papers.values()].filter((p) => p.id !== leaf.id && p.id !== spilt?.id && !leaving.has(p.id));
    away.sort((a, b) => b.changed.localeCompare(a.changed));
    unsent.show(away);
  };

  /** What main keeps: a subject cut where the letter would cut it. */
  const content = (): PaperContent => {
    const c = heading.content();
    return { ...c, subject: c.subject.slice(0, PAPER_MAX.subject), thread: pageThread };
  };

  /** Saves the page: a sheet with four empty fields is no paper, and a paper that becomes empty is thrown away. */
  const persist = (keep = false): Promise<PaperId | null> => {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const account = host.account();
    const c = content();
    const empty = !keep && blank();
    const on = leaf;
    saving = saving.then(async () => {
      if (!account) return null;
      if (empty) {
        if (on.id) {
          const id = on.id;
          on.id = null;
          papers.delete(id);
          await mail.discardPaper(id);
        }
        return null;
      }
      const result = await mail.savePaper({ id: on.id, account: account.id, content: c });
      if (!result.ok) {
        console.warn(`The letter was not saved: ${result.error.kind}`);
        return on.id;
      }
      papers.set(result.value.id, result.value);
      on.id = result.value.id;
      return result.value.id;
    });
    return saving;
  };

  const clearPage = () => {
    leaf = { id: null };
    pageThread = null;
    heading.set({ to: '', cc: '', subject: '', text: '' });
    host.showFiles([]);
  };

  /** Puts a paper on the page, the letter there saved and set aside first. */
  const putOnPage = (paper: Paper, focus: FieldName | null) => {
    leaf = { id: paper.id };
    pageThread = paper.content.thread;
    heading.set(paper.content);
    showUnsent();
    host.showDraft();
    if (focus) heading.focus(focus);
  };

  /** After a script edit of the sheet: the caret goes back to the body, unless the focus is elsewhere. */
  const refocus = () => {
    if (host.onDraft() && heading.has(document.activeElement)) heading.focus('body');
  };

  const setAside = (): boolean => {
    if (blank()) return false;
    void persist();
    clearPage();
    return true;
  };

  function openPaper(id: PaperId) {
    const paper = papers.get(id);
    if (!paper || id === leaf.id) return;
    if (wax.kind === 'warm') return; // the warm letter stays until it leaves or is taken back
    setAside();
    host.play('sheet');
    putOnPage(paper, 'body');
  }

  const faultField = (error: MailError, c: PaperContent): FieldName | null => {
    if (error.kind === 'bad-letter' || error.kind === 'recipient-refused') {
      const r = checkRecipients(c.to, c.cc);
      return r.ok ? 'to' : r.line;
    }
    return null;
  };

  // ---- the seal
  const takeBack = (sentence: boolean) => {
    if (wax.kind !== 'warm') return;
    const { sealed, timer } = wax;
    clearTimeout(timer);
    wax = { kind: 'cold' };
    host.slips.hide('seal');
    host.breakSeal();
    void sealed.then((id) => id && mail.takeBack(id).then((r) => r.ok && papers.set(id, r.value)));
    if (sentence) host.say('The seal is broken. The letter was not sent.');
  };

  const leave = () => {
    if (wax.kind !== 'warm') return;
    const { sealed, timer } = wax;
    clearTimeout(timer);
    wax = { kind: 'cold' };
    host.slips.hide('seal');
    host.breakSeal();
    void sealed.then(async (id) => {
      if (!id) return;
      leaving.add(id);
      const sent = await mail.send(id);
      if (!sent.ok) {
        leaving.delete(id);
        host.say(sent.error.sentence, HELD_MS, sent.error.detail);
        host.failed();
      }
    });
    host.play('letter-close');
    clearPage();
    if (!host.reducedMotion()) setTimeout(() => host.play('sheet'), SHEET_AFTER_MS);
    // at the leaving, never at the late `sent` event: that can come an hour or a launch later
    setTimeout(() => host.play('pigeon', PIGEON_PAN), PIGEON_AFTER_MS);
    host.say('The letter is on its way.');
    if (host.onDraft()) heading.focus('body');
  };

  const press = (): SealAnswer => {
    if (wax.kind === 'warm') {
      if (performance.now() - wax.pressedAt < DOUBLE_CLICK_MS) return { kind: 'ignore' };
      leave();
      return { kind: 'done', sentence: 'The letter is on its way.' };
    }
    if (!host.onDraft()) return { kind: 'rock', sentence: 'Go back to your letter first. The seal is for what you write.' };
    const account = host.account();
    if (!account || account.needsSignIn) {
      host.askSignIn();
      return { kind: 'rock', sentence: 'Sign in before you send.' };
    }
    const c = content();
    const files = pageFiles();
    if (host.fetchingFiles()) return { kind: 'rock', sentence: 'The files are still on their way. Wait a moment.' };
    if (!c.text.trim() && !c.subject.trim() && files.length === 0) return { kind: 'rock', sentence: 'Nothing to seal. The page is empty.' };
    if (c.text.length > PAPER_MAX.text || c.to.length > PAPER_MAX.line || c.cc.length > PAPER_MAX.line) {
      return { kind: 'rock', sentence: 'This letter is too long to send.' };
    }
    // the recipients before the outgoing server: a letter that could not go anyway does not ask for a server
    const recipients = checkRecipients(c.to, c.cc);
    if (!recipients.ok) {
      heading.focus(recipients.line);
      return { kind: 'rock', sentence: recipients.sentence };
    }
    if (host.noOutgoing()) {
      const domain = account.address.slice(account.address.lastIndexOf('@') + 1);
      const sentence = `Scriptorium does not know the outgoing mail server of ${domain}.`;
      host.askOutgoing({ kind: 'no-outgoing-server', sentence });
      return { kind: 'rock', sentence };
    }
    const leavesAt = Date.now() + waitMs;
    const sealed = persist().then(async (id) => {
      if (!id) return null;
      const result = await mail.seal(id, new Date(leavesAt).toISOString());
      if (result.ok) {
        papers.set(id, result.value);
        return id;
      }
      // only a difference between the two processes gets here
      if (wax.kind === 'warm') {
        clearTimeout(wax.timer);
        wax = { kind: 'cold' };
        host.slips.hide('seal');
        host.breakSeal();
      }
      host.say(result.error.sentence);
      host.failed();
      return null;
    });
    wax = { kind: 'warm', pressedAt: performance.now(), leavesAt, timer: window.setTimeout(leave, waitMs), sealed };
    const seconds = Math.round(waitMs / 1000);
    const carried = files.length === 0 ? '' : `It carries ${files.length === 1 ? '1 file' : `${files.length} files`}, ${size(files.reduce((n, f) => n + f.bytes, 0))}. `;
    const sentence = host.slips.show('seal', {
      title: `Sealed for ${phraseOf(c)}.`,
      rest: `${c.subject.trim() ? '' : 'It has no subject. '}${carried}It leaves in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
      how: 'Escape takes it back.',
      cap: 'Esc',
      action: 'Take it back',
      takeBack: () => takeBack(true),
      detail: heading.readAs(),
    });
    host.say(sentence, true);
    return { kind: 'stamp', sentence, warmUntil: leavesAt };
  };

  // ---- what comes back
  mail.onPaper((event: PaperEvent) => {
    if (event.kind === 'sent') {
      papers.delete(event.id);
      leaving.delete(event.id);
      if (event.refused.length > 0) partial.add(event.id); // its sentence comes with the returned copy
      else {
        host.wroteTo(event.to);
        const names = event.to.map((p) => p.name || p.address);
        const phrase = names.length <= 1 ? (names[0] ?? 'nobody') : `${names[0]} and ${people(names.length - 1)}`;
        host.say(`Sent to ${phrase}.`);
      }
      showUnsent();
      return;
    }
    const before = papers.get(event.paper.id);
    const paper = event.paper;
    papers.set(paper.id, paper);
    const s = paper.status;
    if (s.kind === 'waiting') leaving.delete(paper.id); // it is in Unsent from now on
    if (s.kind === 'waiting' && before?.status.kind !== 'waiting' && s.error) {
      host.say(s.error.sentence, undefined, s.error.detail);
      host.failed();
    } else if (s.kind === 'returned' && before?.status.kind !== 'returned') {
      leaving.delete(paper.id);
      if (s.error.kind === 'sign-in-expired') host.expired(s.error);
      const wentToOthers = partial.delete(paper.id);
      if (!wentToOthers && wax.kind === 'cold' && leaf.id === null && blank()) {
        putOnPage(paper, faultField(s.error, paper.content));
        host.say(s.error.sentence, HELD_MS, s.error.detail);
      } else host.say(wentToOthers ? s.error.sentence : `${s.error.sentence} It is under Unsent.`, HELD_MS, s.error.detail);
      host.failed();
      if (s.error.kind === 'no-outgoing-server') host.askOutgoing(s.error);
    }
    showUnsent();
  });

  return {
    press,
    warm: () => wax.kind === 'warm',
    escape: () => {
      if (wax.kind !== 'warm') return false;
      takeBack(true);
      return true;
    },
    edited: () => {
      if (wax.kind === 'warm') takeBack(true);
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => void persist(), SAVE_AFTER_MS);
    },
    saveNow: () => {
      if (wax.kind === 'cold') void persist();
    },
    lay: (c, focus) => {
      if (wax.kind === 'warm') takeBack(true);
      if (setAside()) host.say('Your unfinished letter is set aside under Unsent.');
      pageThread = c.thread;
      heading.set(c);
      host.showDraft();
      host.play('sheet');
      heading.focus(focus);
      void persist();
      showUnsent();
    },
    launch: async () => {
      const list = await mail.papers();
      for (const p of list) papers.set(p.id, p);
      const first = list
        .filter((p) => p.status.kind === 'draft' || (p.status.kind === 'returned' && p.status.error.kind === 'not-sent'))
        .sort((a, b) => b.changed.localeCompare(a.changed))[0];
      if (first && blank() && leaf.id === null) {
        leaf = { id: first.id };
        pageThread = first.content.thread;
        heading.set(first.content);
      }
      showUnsent();
      if (first?.status.kind === 'returned' && leaf.id === first.id) return { text: first.status.error.sentence, hold: HELD_MS };
      const waiting = list.filter((p) => p.status.kind === 'waiting').length;
      if (waiting > 0) return { text: waiting === 1 ? '1 letter is still waiting to go.' : `${waiting} letters are still waiting to go.` };
      return null;
    },
    forgetAccount: () => {
      takeBack(false);
      papers.clear();
      spilt = null;
      clearPage();
      showUnsent();
    },
    count: () => papers.size,
    enclose: async (run) => {
      if (wax.kind === 'warm') takeBack(true);
      const id = await persist(true);
      if (!id) return null;
      const result = await run(id);
      if (result.ok) papers.set(id, result.value.paper);
      showUnsent();
      return result;
    },
    unenclose: async (enclosure) => {
      if (wax.kind === 'warm') takeBack(true);
      const id = leaf.id;
      if (!id) return null;
      const result = await mail.unenclose(id, enclosure);
      if (result.ok) papers.set(id, result.value);
      showUnsent();
      return result;
    },
    files: pageFiles,
    blank,
    spill: () => {
      if (wax.kind === 'warm') takeBack(false);
      const wet = leaf;
      const c = content();
      const saved = persist(); // with the words of the last second
      spilt = wet;
      clearPage();
      showUnsent();
      void saved.then(showUnsent);
      refocus();
      return {
        restore: () => {
          if (spilt !== wet) return; // the account was removed meanwhile
          if (wax.kind === 'warm') takeBack(false);
          if (!setAside()) void persist(); // what was begun on the fresh sheet goes under Unsent; an emptied one is thrown away
          spilt = null;
          leaf = wet;
          pageThread = c.thread;
          heading.set(c);
          host.showDraft();
          refocus();
          showUnsent();
          void saving.then(showUnsent);
        },
        discard: () => {
          if (spilt !== wet) return;
          spilt = null;
          void saved.then(async () => {
            if (!wet.id) return;
            papers.delete(wet.id);
            await mail.discardPaper(wet.id);
            showUnsent();
          });
        },
      };
    },
    dev: {
      list: () => mail.papers(),
      get page() {
        return leaf.id;
      },
      get sealed() {
        return wax.kind === 'warm' ? wax.leavesAt : null;
      },
      wait: (ms: number) => {
        waitMs = ms;
      },
    },
  };
}
