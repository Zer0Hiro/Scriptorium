// Reading: one letter, or the list of all letters, on the parchment in place of the draft.
// The header is there in the same frame as the click; the body fills in when it arrives.
import type { Pictures } from './pictures';
import { hasOthers, type Answer } from './reply';
import { plainText, sanitiseHtml, type FoundPicture } from './sanitise';
import type { Inbox, LetterBody, LetterSummary, Picture, Result } from './shared/ipc';
import type { SoundName } from './sound';

/** closed: the draft shows. letter: the letter at `index` in the inbox. list: all letters. */
export type ReadingState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'letter'; readonly index: number }
  | { readonly kind: 'list' };

export interface ReadingHost {
  readonly inbox: () => Inbox | null;
  readonly body: (letter: LetterSummary) => Promise<Result<LetterBody>>;
  readonly picture: (letter: LetterSummary, part: string) => Promise<Result<Picture>>;
  readonly remotePicture: (url: string) => Promise<Result<Picture>>;
  readonly pictures: Pictures;
  /** Marks the letter read, here at once and on the server. */
  readonly markRead: (letter: LetterSummary) => void;
  readonly refresh: () => void;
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
}

export interface Reading {
  readonly state: () => ReadingState;
  readonly open: (index: number) => void;
  readonly openList: () => void;
  /** `quiet`: a reply takes the letter's place, with its own sound. */
  readonly close: (quiet?: boolean) => void;
  /** The inbox changed: keep the open letter if it is still there, redraw the list. */
  readonly inboxChanged: () => void;
  /** Forget every body fetched in this session. */
  readonly forget: () => void;
}

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });
const SHORT_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const key = (l: { uidValidity: string; uid: number }) => `${l.uidValidity}:${l.uid}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function size(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function mountReading(box: HTMLElement, bar: HTMLElement, host: ReadingHost): Reading {
  let state: ReadingState = { kind: 'closed' };
  const bodies = new Map<string, Result<LetterBody>>();
  const pending = new Set<string>();

  // ---- the reading bar: real buttons, in this order
  const barButton = (text: string, run: () => void) => {
    const b = el('button', 'corner-button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', run);
    return b;
  };
  const back = barButton('Back to writing', () => close());
  const newer = barButton('Newer', () => leaf(-1));
  const counter = el('span', 'counter');
  const older = barButton('Older', () => leaf(1));
  const reply = barButton('Reply', () => respond('reply'));
  const replyAll = barButton('Reply to all', () => respond('all'));
  const forward = barButton('Forward', () => respond('forward'));
  const all = barButton('All letters', () => openList());
  bar.append(back, newer, counter, older, reply, replyAll, forward, all);
  const answers = [reply, replyAll, forward];

  /** The open letter and its body, when the body has come. */
  const shownBody = (): { letter: LetterSummary; body: LetterBody } | null => {
    if (state.kind !== 'letter') return null;
    const letter = letters()[state.index];
    const result = letter && bodies.get(key(letter));
    return letter && result?.ok ? { letter, body: result.value } : null;
  };
  function respond(kind: Answer) {
    const shown = shownBody();
    if (!shown) return;
    if (kind === 'all' && !hasOthers(shown.letter, shown.body, host.own())) return;
    const { content } = shown.body;
    const text =
      content.kind === 'text' ? content.text : content.kind === 'html' ? (box.querySelector<HTMLElement>('.body')?.innerText ?? '') : '';
    host.answer(kind, shown.letter, shown.body, text);
  }
  const showAnswers = () => {
    const shown = shownBody();
    for (const b of answers) b.disabled = !shown;
    replyAll.hidden = !shown || !hasOthers(shown.letter, shown.body, host.own());
    reply.hidden = forward.hidden = state.kind !== 'letter';
  };

  const letters = () => host.inbox()?.letters ?? [];

  const renderBody = (place: HTMLElement, letter: LetterSummary, result: Result<LetterBody> | undefined) => {
    place.replaceChildren();
    if (!result) {
      place.append(el('p', 'waiting', 'Fetching the letter.'));
      return;
    }
    if (!result.ok) {
      const retry = el('button', 'retry', 'Try again');
      retry.type = 'button';
      retry.addEventListener('click', () => {
        bodies.delete(key(letter));
        show();
      });
      place.append(el('p', 'error', result.error.sentence), retry);
      return;
    }
    const { content, truncated, attachments } = result.value;
    const offer = el('div', 'offer');
    offer.hidden = true;
    const text = el('div', 'body');
    let found: FoundPicture[] = [];
    if (content.kind === 'text') {
      text.classList.add('plain');
      text.append(plainText(content.text));
    } else if (content.kind === 'html') {
      const sanitised = sanitiseHtml(content.html);
      text.append(sanitised.fragment);
      found = sanitised.pictures;
    }
    const slots = new Map([...text.querySelectorAll<HTMLElement>('.picture-slot')].map((slot) => [Number(slot.dataset['picture']), slot]));
    const after = el('div', 'pictures');
    const line = el('p', 'aside picture-line');
    line.hidden = true;
    place.append(offer, text, after, line);
    if (truncated) place.append(el('p', 'aside', 'This letter is longer than Scriptorium shows.'));
    if (attachments.length > 0) {
      const names = attachments.map((a) => `${a.name} (${size(a.bytes)})`).join(', ');
      place.append(el('p', 'aside', `With this letter: ${names}. Scriptorium cannot open attachments yet.`));
    }
    host.pictures.show({
      key: key(letter),
      body: result.value,
      fetch: { part: (part) => host.picture(letter, part), remote: host.remotePicture },
      found,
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
        if (result.error.kind === 'letter-gone') host.refresh();
      }
      if (state.kind === 'letter' && letters()[state.index] && key(letters()[state.index]!) === k) show();
    });
  };

  let shownKey = '';
  const showLetter = (index: number) => {
    const letter = letters()[index];
    if (!letter) return;
    shownKey = key(letter);
    host.pictures.leave();
    const article = el('div', 'letter');
    article.append(
      el('p', 'sender', letter.from.name),
      el('p', 'meta', `${letter.from.address}, ${DATE.format(new Date(letter.date))}`),
      el('p', 'subject', letter.subject),
    );
    const place = el('div', 'content');
    article.append(place);
    renderBody(place, letter, bodies.get(key(letter)));
    box.replaceChildren(article);
    box.setAttribute('aria-label', `Letter from ${letter.from.name}: ${letter.subject}`);
    counter.textContent = `${index + 1} of ${letters().length}`;
    counter.hidden = false;
    newer.disabled = index === 0;
    older.disabled = index === letters().length - 1;
    all.disabled = false;
    showAnswers();
    fetchBody(letter);
  };

  const showList = () => {
    host.pictures.leave();
    const inbox = host.inbox();
    const list = letters();
    const heading = el('h1', '', `${list.length} of ${plural(inbox?.total ?? list.length, 'letter', 'letters')}`);
    const look = el('button', 'look', 'Look for new letters');
    look.type = 'button';
    look.addEventListener('click', () => host.refresh());
    const ol = el('ol', 'rows');
    list.forEach((letter, i) => {
      const row = el('button', letter.seen ? 'row' : 'row unread');
      row.type = 'button';
      if (!letter.seen) row.append(el('span', 'dot'));
      row.append(el('span', 'from', letter.from.name), el('span', 'subject', letter.subject), el('span', 'date', SHORT_DATE.format(new Date(letter.date))));
      const said = `${letter.from.name}: ${letter.subject}, ${SHORT_DATE.format(new Date(letter.date))}`;
      row.setAttribute('aria-label', letter.seen ? said : `Unread. ${said}`);
      row.addEventListener('click', () => open(i));
      ol.append(el('li', '', row));
    });
    box.replaceChildren(heading, look, ol);
    box.setAttribute('aria-label', 'All letters');
    counter.hidden = true;
    newer.disabled = older.disabled = true;
    all.disabled = true;
    showAnswers();
  };

  /** Redraw whatever is open. */
  const show = () => {
    if (state.kind === 'letter') showLetter(state.index);
    else if (state.kind === 'list') showList();
  };

  const enter = (next: ReadingState) => {
    const wasClosed = state.kind === 'closed';
    state = next;
    bar.hidden = false;
    if (wasClosed) host.showLetterBox(true);
    box.scrollTop = 0;
    show();
    box.focus();
  };

  function open(index: number) {
    const letter = letters()[index];
    if (!letter) return;
    if (!letter.seen) host.markRead(letter);
    enter({ kind: 'letter', index });
    host.play('letter-open');
    host.say(`Letter from ${letter.from.name}.`);
  }

  function leaf(step: number) {
    if (state.kind !== 'letter') return;
    const index = state.index + step;
    const letter = letters()[index];
    if (!letter) return;
    if (!letter.seen) host.markRead(letter);
    enter({ kind: 'letter', index });
    host.play('letter-pick');
  }

  function openList() {
    enter({ kind: 'list' });
  }

  function close(quiet = false) {
    if (state.kind === 'closed') return;
    state = { kind: 'closed' };
    host.pictures.leave();
    bar.hidden = true;
    box.replaceChildren();
    host.showLetterBox(false);
    if (!quiet) host.play('letter-close');
  }

  // keys act only while the letter or the bar has focus; letter keys by position, for any layout
  const onKey = (e: KeyboardEvent) => {
    if (state.kind === 'closed' || e.ctrlKey || e.altKey || e.metaKey) return;
    const keys: Record<string, () => void> = {
      KeyK: () => leaf(-1),
      KeyJ: () => leaf(1),
      KeyL: openList,
      KeyR: () => respond('reply'),
      KeyA: () => respond('all'),
      KeyF: () => respond('forward'),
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
    inboxChanged: () => {
      if (state.kind === 'letter') {
        // new letters arrive at the front: follow the open letter to its new place
        const index = letters().findIndex((l) => key(l) === shownKey);
        state = index >= 0 ? { kind: 'letter', index } : { kind: 'list' };
      }
      show();
    },
    forget: () => {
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
