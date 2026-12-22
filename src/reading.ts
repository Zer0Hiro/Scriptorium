// Reading: one letter, or the list of all letters, on the parchment in place of the draft.
// The header is there in the same frame as the click; the body fills in when it arrives.
import { key } from './courier';
import { dayOf, fullDate } from './days';
import type { Files } from './files';
import { icon } from './icons';
import { button, dress, el, tab } from './parts';
import type { Pictures } from './pictures';
import { hasOthers, type Answer } from './reply';
import { plainText, sanitiseHtml, type FoundPicture, type PrintStats, type Sanitised } from './sanitise';
import type { Box, LetterBody, LetterSummary, Picture, Result } from './shared/ipc';
import type { SoundName } from './sound';

/** closed: the draft shows. letter: the letter at `index` in its box's list. list: a box's letters. */
export type ReadingState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'letter'; readonly box: Box; readonly letter: LetterSummary }
  | { readonly kind: 'list'; readonly box: Box };

/** Which form of the open letter's body is on the page. */
type Shown =
  | { readonly kind: 'printed'; readonly hasPlain: boolean } // the HTML part, laid out
  | { readonly kind: 'written-html' } // the HTML part as words: the letter has no plain part
  | { readonly kind: 'plain'; readonly hasPrinted: boolean } // the plain part
  | { readonly kind: 'empty' };

/** The loaded letters of a box, newest first. `older`: the box holds letters before these. */
export interface BoxList {
  readonly letters: LetterSummary[];
  readonly total: number;
  readonly older: boolean;
  /** How many the box holds unread, when that is known. */
  readonly unseen?: number;
}

export interface ReadingHost {
  /** The letters of a box loaded so far, or null while none are. */
  readonly list: (box: Box) => BoxList | null;
  /** Loads the 30 letters before the oldest loaded. */
  readonly more: (box: Box) => void;
  /** Fetches a box's newest letters again. */
  readonly look: (box: Box) => void;
  /** Keeps (E), burns (Delete) or takes back (Z) the open letter, as the coffer and the brazier do. */
  readonly moveKey: (what: 'kept' | 'burned' | 'back') => void;
  /** Moves a kept or burned letter back to the inbox at once. */
  readonly putBack: (letter: LetterSummary) => void;
  readonly body: (letter: LetterSummary) => Promise<Result<LetterBody>>;
  readonly picture: (letter: LetterSummary, part: string) => Promise<Result<Picture>>;
  readonly remotePicture: (url: string) => Promise<Result<Picture>>;
  readonly pictures: Pictures;
  readonly files: Files;
  /** Marks the letter read, here at once and on the server. */
  readonly markRead: (letter: LetterSummary) => void;
  /** A letter went: fetch its box again. */
  readonly gone: (box: Box) => void;
  /** The page shows the letter box, or goes back to the draft. */
  readonly showLetterBox: (shown: boolean) => void;
  readonly openLink: (href: string) => void;
  readonly say: (text: string) => void;
  readonly play: (name: SoundName) => void;
  readonly failed: () => void;
  /** The account's own address: "Reply to all" leaves it out. */
  readonly own: () => string;
  /** Reply, reply to all, or forward: `text` is the letter as the page showed it. */
  readonly answer: (kind: Answer, letter: LetterSummary, body: LetterBody, text: string) => void;
  /** Whether the letter's sender is on the important list, and putting it on or taking it off. */
  readonly important: (letter: LetterSummary) => boolean;
  readonly markImportant: (letter: LetterSummary, on: boolean) => void;
}

export interface Reading {
  readonly state: () => ReadingState;
  readonly open: (box: Box, index: number) => void;
  readonly openList: (box: Box) => void;
  /** The open letter, if one is open. */
  readonly letter: () => LetterSummary | null;
  /** `quiet`: a reply takes the letter's place, with its own sound. */
  readonly close: (quiet?: boolean) => void;
  /** A box's list changed: redraw a list; for an open letter, only its place in the list. */
  readonly changed: () => void;
  /** Forget every body fetched in this session. */
  readonly forget: () => void;
  readonly dev: {
    readonly shown: () => unknown;
    readonly showAs: (form: 'printed' | 'plain') => void;
    readonly looks: () => { properties: string[]; urlStyles: number } | null;
  };
}


const COUNT = new Intl.NumberFormat('en-GB');
const TITLES: Record<Box, string> = { inbox: 'All letters', kept: 'Kept letters', burned: 'Burned letters' };
/** What a row's icon says, in words: an unread letter never rests on its look alone. */
const UNREAD: Record<Kind, string> = { sealed: 'Unread.', ribboned: 'Unread, from an important sender.', leaflet: 'Unread leaflet.' };
type Kind = 'sealed' | 'ribboned' | 'leaflet';

export function mountReading(box: HTMLElement, bar: HTMLElement, host: ReadingHost): Reading {
  let state: ReadingState = { kind: 'closed' };
  const bodies = new Map<string, Result<LetterBody>>();
  const pending = new Set<string>();
  /** Printed letters the user asked to see as plain words, for this session. */
  const asPlain = new Set<string>();
  /** The sanitiser's work for the body being put on the page, stopped when the letter leaves. */
  let rendering: AbortController | null = null;
  let lastShown: ({ form: Shown['kind']; reversed: boolean } & PrintStats) | null = null;
  /** The form on the page now, and where it is: what the switch changes. */
  let laid: { shown: Shown; place: HTMLElement; letter: LetterSummary } | null = null;
  /** The text layer is multiplied onto the parchment only while a printed body is on the page. */
  const printing = (on: boolean) => box.closest('.text-layer')?.classList.toggle('printing', on);
  const stopRendering = () => {
    rendering?.abort();
    rendering = null;
  };

  // ---- the reading tabs on the page's left edge: real buttons, in this order
  const back = tab('quill', 'Back to writing', () => close(), 'Esc', 'Escape');
  back.classList.add('teal');
  const newer = tab('up', 'Newer', () => leaf(-1), 'K');
  const counter = el('span', 'counter');
  const older = tab('down', 'Older', () => leaf(1), 'J');
  const reply = tab('reply', 'Reply', () => respond('reply'), 'R');
  const replyAll = tab('replyAll', 'Reply to all', () => respond('all'), 'A');
  const forward = tab('forward', 'Forward', () => respond('forward'), 'F');
  const importantSender = tab('ribbon', 'Important sender', () => {
    const letter = openLetter();
    if (!letter || isOwn(letter)) return;
    host.markImportant(letter, !host.important(letter));
    showAnswers();
  }, 'I');
  // a printed letter that also has plain words shows either; the choice lasts while its body is in memory
  const form = tab('words', 'Plain words', () => {
    const on = laid;
    if (!on || on.shown.kind === 'written-html' || on.shown.kind === 'empty') return;
    const k = key(on.letter);
    const toPlain = on.shown.kind === 'printed';
    if (on.shown.kind === 'printed' ? !on.shown.hasPlain : !on.shown.hasPrinted) return;
    if (toPlain) asPlain.add(k);
    else asPlain.delete(k);
    renderBody(on.place, on.letter, bodies.get(k));
    host.say(toPlain ? 'Shown as plain words.' : 'Shown as printed.');
  }, 'V');
  const putBack = tab('pile', 'Put back', () => {
    const letter = openLetter();
    if (letter && letter.box !== 'inbox') host.putBack(letter);
  }, 'P');
  putBack.ariaLabel = 'Put back on the pile';
  const all = tab('pile', 'All letters', () => openList(state.kind === 'closed' ? 'inbox' : state.box), 'L');
  // each group starts a little lower
  for (const first of [newer, reply, form, importantSender]) first.classList.add('first');
  bar.append(back, newer, counter, older, all, reply, replyAll, forward, form, importantSender, putBack);
  const answers = [reply, replyAll, forward];

  /** The open letter and its body, when the body has come. */
  const openLetter = () => (state.kind === 'letter' ? state.letter : null);
  const isOwn = (letter: LetterSummary) => letter.from.address.toLowerCase() === host.own().toLowerCase();
  /** Where the open letter is in its list: -1 once it has left it (another device moved it). */
  const indexOf = (letter: LetterSummary) => letters().findIndex((l) => key(l) === key(letter));
  const shownBody = (): { letter: LetterSummary; body: LetterBody } | null => {
    const letter = openLetter();
    const result = letter && bodies.get(key(letter));
    return letter && result?.ok ? { letter, body: result.value } : null;
  };
  function respond(kind: Answer) {
    const shown = shownBody();
    if (!shown) return;
    if (kind === 'all' && !hasOthers(shown.letter, shown.body, host.own())) return;
    const { content } = shown.body;
    const text = content.text ?? (content.html !== null ? (box.querySelector<HTMLElement>('.body')?.innerText ?? '') : '');
    host.answer(kind, shown.letter, shown.body, text);
  }
  const showAnswers = () => {
    const shown = shownBody();
    for (const b of answers) b.disabled = !shown;
    replyAll.hidden = !shown || !hasOthers(shown.letter, shown.body, host.own());
    reply.hidden = forward.hidden = state.kind !== 'letter';
    const letter = openLetter();
    importantSender.hidden = !letter || isOwn(letter);
    importantSender.ariaPressed = String(!!letter && host.important(letter));
    putBack.hidden = state.kind !== 'letter' || state.box === 'inbox';
    showForm();
  };
  /** The switch shows only when the open letter has both forms to choose from. */
  const showForm = () => {
    const shown = laid && openLetter() && key(laid.letter) === key(openLetter()!) ? laid.shown : null;
    form.hidden = !(shown && ((shown.kind === 'printed' && shown.hasPlain) || (shown.kind === 'plain' && shown.hasPrinted)));
    if (shown?.kind === 'plain') dress(form, 'As printed', 'printed');
    else dress(form, 'Plain words', 'words');
    importantSender.classList.toggle('first', form.hidden !== false);
  };

  const letters = () => (state.kind === 'closed' ? [] : (host.list(state.box)?.letters ?? []));

  const renderBody = (place: HTMLElement, letter: LetterSummary, result: Result<LetterBody> | undefined) => {
    place.replaceChildren();
    if (!result) {
      place.append(el('p', 'waiting', 'Fetching the letter.'));
      return;
    }
    if (!result.ok) {
      const retry = button('ink retry', 'Try again', () => {
        bodies.delete(key(letter));
        show();
      }, 'look');
      place.append(el('p', 'error', icon('warn'), el('span', '', result.error.sentence)), retry);
      return;
    }
    const body = result.value;
    const { content } = body;
    lastShown = null;
    laid = null;
    printing(false);
    showForm();
    if (content.html === null) {
      lay(place, letter, body, content.text === null ? { kind: 'empty' } : { kind: 'plain', hasPrinted: false }, null);
      return;
    }
    // the HTML must be sanitised to know whether it was laid out: until then the place says so
    place.append(el('p', 'waiting', 'Fetching the letter.'));
    const render = new AbortController();
    rendering?.abort();
    rendering = render;
    const k = key(letter);
    void sanitiseHtml(content.html, render.signal).then(
      (sanitised) => {
        if (render.signal.aborted) return;
        rendering = null;
        place.replaceChildren();
        const hasPlain = content.text !== null;
        const shown: Shown =
          sanitised.form === 'printed'
            ? asPlain.has(k) && hasPlain
              ? { kind: 'plain', hasPrinted: true }
              : { kind: 'printed', hasPlain }
            : hasPlain
              ? { kind: 'plain', hasPrinted: false }
              : { kind: 'written-html' };
        lay(place, letter, body, shown, sanitised);
      },
      (err: unknown) => {
        if (render.signal.aborted) return;
        rendering = null;
        console.error('printing a letter failed', err instanceof Error ? err.name : 'unknown');
        place.replaceChildren();
        lay(place, letter, body, content.text === null ? { kind: 'empty' } : { kind: 'plain', hasPrinted: false }, null);
      },
    );
  };

  /** Puts the body in the form chosen, with its pictures, its files and its lines, on the page. */
  const lay = (place: HTMLElement, letter: LetterSummary, body: LetterBody, shown: Shown, sanitised: Sanitised | null) => {
    const { content, truncated, attachments } = body;
    const offer = el('div', 'offer');
    offer.hidden = true;
    const text = el('div', 'body');
    let found: FoundPicture[] = [];
    laid = { shown, place, letter };
    lastShown = { form: shown.kind, reversed: shown.kind === 'printed' && !!sanitised?.reversed, ...(sanitised?.stats ?? { elements: 0, ms: { parse: 0, purify: 0, read: 0, survey: 0, write: 0 }, longestSlice: 0 }) };
    showForm();
    printing(shown.kind === 'printed');
    if (shown.kind === 'plain') {
      text.classList.add('plain');
      text.append(plainText(content.text ?? ''));
    } else if ((shown.kind === 'printed' || shown.kind === 'written-html') && sanitised) {
      if (shown.kind === 'printed') {
        text.classList.add('printed');
        if (sanitised.dir) text.dir = sanitised.dir;
        if (sanitised.lang) text.lang = sanitised.lang;
      }
      text.append(sanitised.fragment);
      found = sanitised.pictures;
    }
    if (sanitised?.tooLarge && shown.kind === 'written-html') place.append(el('p', 'aside', 'This letter is too large to show as it was laid out. Here are its words.'));
    const slots = new Map([...text.querySelectorAll<HTMLElement>('.picture-slot')].map((slot) => [Number(slot.dataset['picture']), slot]));
    const after = el('div', 'pictures');
    const line = el('p', 'aside picture-line');
    line.hidden = true;
    const files = host.files.section(letter, attachments);
    if (files) place.append(files);
    place.append(offer, text, after, line);
    if (shown.kind === 'plain' ? truncated.text : shown.kind !== 'empty' && truncated.html) place.append(el('p', 'aside', 'This letter is longer than Scriptorium shows.'));
    host.pictures.show({
      key: key(letter),
      body,
      letter,
      own: host.own(),
      fetch: { part: (part) => host.picture(letter, part), remote: host.remotePicture },
      found,
      printed: shown.kind === 'printed',
      reversed: shown.kind === 'printed' && !!sanitised?.reversed,
      slots,
      offer,
      after,
      line,
    });
  };

  const fetchBody = (letter: LetterSummary) => {
    const k = key(letter);
    if (bodies.has(k) || pending.has(k)) return;
    pending.add(k);
    void host.body(letter).then((result) => {
      pending.delete(k);
      if (!result.ok && result.error.kind === 'cancelled') return;
      bodies.set(k, result);
      if (!result.ok) {
        host.failed();
        if (result.error.kind === 'letter-gone') host.gone(letter.box);
      }
      if (openLetter() && key(openLetter()!) === k) show();
    });
  };

  const showLetter = (letter: LetterSummary) => {
    host.pictures.leave();
    stopRendering();
    printing(false);
    const article = el('div', 'letter');
    delete box.dataset['list'];
    article.append(
      el('p', 'sender', sender(letter)),
      el('p', 'meta', el('bdi', '', letter.from.address), ' ', el('span', '', fullDate(new Date(letter.date), new Date()))),
      el('p', 'subject', letter.subject),
    );
    const place = el('div', 'content');
    article.append(place);
    renderBody(place, letter, bodies.get(key(letter)));
    box.replaceChildren(article);
    box.setAttribute('aria-label', `Letter from ${letter.from.name}: ${letter.subject}`);
    showPlace(letter);
    fetchBody(letter);
  };

  /** The open letter's place in its list: the counter, leafing and the answers. Leaves the page alone. */
  const showPlace = (letter: LetterSummary) => {
    const index = indexOf(letter);
    counter.textContent = `${index + 1} of ${letters().length}`;
    counter.hidden = index < 0;
    newer.hidden = older.hidden = all.hidden = false;
    newer.disabled = index <= 0;
    older.disabled = index < 0 || index === letters().length - 1;
    showAnswers();
  };

  /** "You, to {name}" for a letter the account sent: Gmail's All Mail holds those too. */
  const sender = (letter: LetterSummary) => {
    const own = host.own().toLowerCase();
    if (!own || letter.from.address.toLowerCase() !== own) return letter.from.name;
    return `You, to ${letter.to?.name || letter.to?.address || 'nobody'}`;
  };

  const kindOf = (letter: LetterSummary): Kind => (host.important(letter) ? 'ribboned' : letter.sort === 'leaflet' ? 'leaflet' : 'sealed');

  const showList = (where: Box) => {
    host.pictures.leave();
    stopRendering();
    printing(false);
    const loaded = host.list(where);
    const list = letters();
    const total = loaded ? COUNT.format(loaded.total) : '';
    const count = loaded ? `${loaded.total === 0 ? 'none yet' : list.length < loaded.total ? `${list.length} of ${total}` : total}${loaded.unseen ? `, ${COUNT.format(loaded.unseen)} unread` : ''}` : '';
    const look = button('ink look', where === 'inbox' ? 'Look for new letters' : 'Look again', () => host.look(where), 'look');
    const parts: Node[] = [el('header', '', el('h1', '', TITLES[where]), el('p', 'meta', count), look)];
    if (where === 'burned') parts.push(el('p', 'aside note', 'The mail server throws these away for good after a while. Gmail does it after 30 days.'));
    if (!loaded) parts.push(el('p', 'waiting', 'Fetching the letters.'));
    const now = new Date();
    let day = '';
    let rows = el('ol', 'rows');
    list.forEach((letter, i) => {
      const { heading, when } = dayOf(new Date(letter.date), now);
      if (heading !== day) {
        day = heading;
        rows = el('ol', 'rows');
        parts.push(el('h2', 'day', heading), rows);
      }
      const kind = kindOf(letter);
      const from = sender(letter);
      const files = letter.attachments === 0 ? '' : letter.attachments === 1 ? '1 file' : `${letter.attachments} files`;
      const date = el('span', 'date', when);
      if (files) date.prepend(el('span', 'clipped', icon('clip'), String(letter.attachments)));
      const row = el('button', letter.seen ? 'row' : 'row unread', icon(letter.seen ? 'opened' : kind), el('span', 'from', el('bdi', '', from)), date, el('span', 'subject-line', el('bdi', '', letter.subject)));
      row.type = 'button';
      const said = `${from}: ${letter.subject}, ${day}, ${when}${files ? `. With ${files}.` : ''}`;
      row.setAttribute('aria-label', letter.seen ? said : `${UNREAD[kind]} ${said}`);
      row.addEventListener('click', () => open(where, i));
      rows.append(el('li', '', row));
    });
    if (loaded?.older) parts.push(button('ink more', 'Older letters', () => host.more(where), 'down'));
    // more letters below keep the scroll place; a different list starts at the top
    const top = box.scrollTop;
    const same = box.dataset['list'] === where;
    box.replaceChildren(...parts);
    box.dataset['list'] = where;
    if (same) box.scrollTop = top;
    box.setAttribute('aria-label', TITLES[where]);
    for (const b of [newer, counter, older, all]) b.hidden = true;
    showAnswers();
  };

  /** Redraw whatever is open. */
  const show = () => {
    if (state.kind === 'letter') showLetter(state.letter);
    else if (state.kind === 'list') showList(state.box);
  };

  const enter = (next: ReadingState) => {
    const wasClosed = state.kind === 'closed';
    state = next;
    bar.hidden = false;
    if (wasClosed) host.showLetterBox(true);
    box.scrollTop = 0;
    delete box.dataset['list'];
    show();
    box.focus();
  };

  function open(where: Box, index: number) {
    const letter = host.list(where)?.letters[index];
    if (!letter) return;
    if (!letter.seen) host.markRead(letter);
    enter({ kind: 'letter', box: where, letter });
    host.play('letter-open');
    host.say(`Letter from ${letter.from.name}.`);
  }

  function leaf(step: number) {
    if (state.kind !== 'letter') return;
    const at = indexOf(state.letter);
    const letter = at < 0 ? undefined : letters()[at + step];
    if (!letter) return;
    if (!letter.seen) host.markRead(letter);
    enter({ kind: 'letter', box: state.box, letter });
    host.play('letter-pick');
  }

  function openList(where: Box) {
    enter({ kind: 'list', box: where });
  }

  function close(quiet = false) {
    if (state.kind === 'closed') return;
    state = { kind: 'closed' };
    host.pictures.leave();
    stopRendering();
    printing(false);
    bar.hidden = true;
    box.replaceChildren();
    host.showLetterBox(false);
    if (!quiet) host.play('letter-close');
  }

  // keys act only while the letter or the bar has focus; letter keys by position, for any layout
  const onKey = (e: KeyboardEvent) => {
    if (state.kind === 'closed' || e.altKey || e.metaKey) return;
    if (e.ctrlKey) {
      if (e.code !== 'KeyZ' || e.shiftKey) return;
      e.preventDefault();
      host.moveKey('back');
      return;
    }
    const keys: Record<string, () => void> = {
      KeyK: () => leaf(-1),
      KeyJ: () => leaf(1),
      KeyL: () => openList(state.kind === 'closed' ? 'inbox' : state.box),
      KeyR: () => respond('reply'),
      KeyA: () => respond('all'),
      KeyF: () => respond('forward'),
      KeyI: () => importantSender.click(),
      KeyE: () => host.moveKey('kept'),
      Delete: () => host.moveKey('burned'),
      KeyZ: () => host.moveKey('back'),
      KeyP: () => putBack.click(),
      KeyV: () => form.click(),
    };
    const action = e.key === 'Escape' ? () => close() : (keys[e.code] ?? null);
    if (!action) return;
    e.preventDefault();
    action();
  };
  box.addEventListener('keydown', onKey);
  bar.addEventListener('keydown', onKey);

  // Chromium does not wheel-scroll a box inside the page's 3D transform, so scroll it here,
  // converting the screen distance to page pixels
  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    const perLine = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? box.clientHeight : 1;
    const scale = box.clientHeight / box.getBoundingClientRect().height;
    box.scrollTop += e.deltaY * perLine * scale;
  });

  // a link opens in the system browser, through main; hover or focus shows where it goes
  box.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    if (!a) return;
    e.preventDefault();
    if (a.href) host.openLink(a.href);
  });
  const showHref = (e: Event) => {
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    if (a?.href) host.say(a.href);
  };
  box.addEventListener('mouseover', showHref);
  box.addEventListener('focusin', showHref);

  return {
    state: () => state,
    open,
    openList,
    close,
    letter: openLetter,
    changed: () => {
      // an open letter stays as it is, plates and picture view included: only its place in the list follows
      if (state.kind === 'letter') showPlace(state.letter);
      else show();
    },
    dev: {
      shown: () => (state.kind === 'letter' ? lastShown : null),
      showAs: (want) => {
        if (laid && !form.hidden && (laid.shown.kind === 'printed') !== (want === 'printed')) form.click();
      },
      /** Every property name written in the open letter, and how many elements hold a style with url( in it. */
      looks: () => {
        const body = state.kind === 'letter' ? box.querySelector<HTMLElement>('.body') : null;
        if (!body) return null;
        const properties = new Set<string>();
        let urlStyles = 0;
        for (const e of body.querySelectorAll<HTMLElement>('[style]')) {
          for (let i = 0; i < e.style.length; i++) properties.add(e.style.item(i));
          if (/url\(/i.test(e.getAttribute('style') ?? '')) urlStyles++;
        }
        return { properties: [...properties].sort(), urlStyles };
      },
    },
    forget: () => {
      stopRendering();
      printing(false);
      bodies.clear();
      pending.clear();
      host.pictures.forget();
      if (state.kind !== 'closed') {
        state = { kind: 'closed' };
        bar.hidden = true;
        box.replaceChildren();
        host.showLetterBox(false);
      }
    },
  };
}
