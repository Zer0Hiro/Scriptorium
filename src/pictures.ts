// Pictures in the open letter: fetched from main one at a time in the order of the letter, baked
// into sepia plates by the worker, and laid on the page. The originals stay compressed in memory and
// are decoded only in the original-colours view above the scene.
import type { Files } from './files';
import { nameElement, spokenName } from './names';
import { dress, tab } from './parts';
import { plateSize } from './plate';
import type { PlateReply, PlateRequest } from './plate.worker';
import type { FoundPicture } from './sanitise';
import { suspicion } from './suspicion.ts';
import type { LetterBody, LetterSummary, MailErrorKind, Picture, PicturePart, Result } from './shared/ipc';

/**
 * Remote pictures are fetched by main as the letter opens, unless `suspicion` finds a reason not to:
 * then the letter offers them and says why. The owner's decision of 2026-12-15.
 */
export const REMOTE_PICTURES = true;

const PARTS_AT_ONCE = 12;
const REMOTE_MAX = 20;
/** A shop's printed letter has this many. */
const REMOTE_MAX_PRINTED = 40;
const SMALLEST = 48;
/** In a printed letter an icon is part of the layout: only a spacer goes. */
const SMALLEST_PRINTED = 8;
const MEMORY_MAX = 150 * 1024 * 1024;
const CAPTION_MAX = 120;

export interface PictureFetch {
  readonly part: (part: string) => Promise<Result<Picture>>;
  readonly remote: (url: string) => Promise<Result<Picture>>;
}

/** What the reading view gives for one letter on the page. */
export interface LetterView {
  readonly key: string;
  readonly letter: LetterSummary;
  /** The account's own address: a picture address that carries it is a read receipt. */
  readonly own: string;
  readonly body: LetterBody;
  readonly fetch: PictureFetch;
  /** The sanitiser's pictures, for an HTML letter; empty for plain text. */
  readonly found: readonly FoundPicture[];
  /** The letter is printed: its pictures stand at their places in the layout, with no caption. */
  readonly printed: boolean;
  /** The printed letter is reversed: a cut-out picture on a dark ground is printed in ink. */
  readonly reversed: boolean;
  /** Where each found picture stands, by slot number. */
  readonly slots: ReadonlyMap<number, HTMLElement>;
  /** At the top of the body: the offer of remote pictures. */
  readonly offer: HTMLElement;
  /** After the body: the picture parts nothing refers to. */
  readonly after: HTMLElement;
  /** Under them: "Fetching 3 pictures." and the failures. */
  readonly line: HTMLElement;
}

type State = 'waiting' | 'shown' | 'dropped' | 'failed';

/** A picture once it has been through main and the worker, kept for the session within the memory limit. */
type Baked =
  | { readonly kind: 'plate'; readonly original: Blob; readonly plate: Blob; readonly width: number; readonly height: number; readonly ms: number }
  | { readonly kind: 'dropped' }
  | { readonly kind: 'failed'; readonly why: MailErrorKind | 'worker' };

/** One picture in the open letter. A remote address used twice is two entries with one `fetchKey`. */
interface Entry {
  /** Its place among the letter's pictures: the same each time the letter opens. */
  readonly index: number;
  readonly fetchKey: string;
  readonly source: { kind: 'part'; part: PicturePart } | { kind: 'remote'; url: string };
  /** The file name for a part, the address for a remote picture. */
  readonly name: string;
  readonly caption: string;
  readonly declaredWidth: number | null;
  /** It stands in the layout of a printed letter: a plate alone, sized to its room. */
  readonly printed: boolean;
  /** The plate of printCutOut, for a cut-out picture the sender set on a dark ground. */
  readonly cut: 'paper' | 'ink' | null;
  /** Where the link that held this picture alone went. */
  readonly link: string | null;
  readonly place: HTMLElement;
  state: State;
  plate: { width: number; height: number; ms: number } | null;
}

/** A plate on the page, with the object address its img loads. */
interface Shown {
  readonly figure: HTMLElement;
  readonly url: string;
  readonly plate: Blob;
}

interface LetterMemory {
  readonly baked: Map<string, Baked>;
  /**
   * The plate elements by entry index, kept as long as the plates are. Opening the letter again puts
   * the same elements back: a new img on a new object address made the renderer copy the plate's
   * bytes again on every visit, and those copies were never freed (measured, step 3c check 15).
   */
  readonly shown: Map<number, Shown>;
  /** The user asked for this letter's remote pictures in this session. */
  remoteAsked: boolean;
  lastUsed: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sizeOf = (b: Baked) => (b.kind === 'plate' ? b.original.size + b.plate.size : 0);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** "a", "a and b", "a, b and c", "a, b, c and 2 more", most pictures first. */
function hostList(hosts: string[]): string {
  if (hosts.length <= 1) return hosts.join('');
  if (hosts.length <= 3) return `${hosts.slice(0, -1).join(', ')} and ${hosts.at(-1)}`;
  return `${hosts.slice(0, 3).join(', ')} and ${hosts.length - 3} more`;
}

export interface Pictures {
  /** Lays the letter's pictures on the page as they come. */
  readonly show: (view: LetterView) => void;
  /** The letter left the page: stop fetching, and revoke its object addresses. */
  readonly leave: () => void;
  /** Drop every picture kept in memory: the account went. */
  readonly forget: () => void;
  readonly dev: {
    readonly allowRemote: (on: boolean) => void;
    readonly state: () => { name: string; state: State; plate: [number, number] | null; workerMs: number | null }[];
  };
}

const hostOf = (href: string): string | null => {
  try {
    return new URL(href).host || null;
  } catch {
    return null;
  }
};

export function mountPictures(dialog: HTMLElement, files: Files, openLink: (href: string) => void): Pictures {
  let remoteAllowed = REMOTE_PICTURES;
  const memory = new Map<string, LetterMemory>();
  let current: { view: LetterView; entries: Entry[]; shown: Entry[]; limit: number } | null = null;
  /** Which entry a plate element stands for now, for its click. */
  const owners = new WeakMap<HTMLElement, Entry>();
  let generation = 0;

  // ---- the worker: one, started on first use, one picture at a time
  let worker: Worker | null = null;
  let workerBroken = false;
  let nextId = 0;
  const replies = new Map<number, (reply: PlateReply) => void>();
  let baking: Promise<unknown> = Promise.resolve();
  /** One at a time, so decoding never holds more than one picture's memory. */
  const bake = (picture: Picture, width: number, height: number, cut: PlateRequest['cut']): Promise<PlateReply> => {
    const turn = baking.then(() => bakeNow(picture, width, height, cut));
    baking = turn;
    return turn;
  };
  const bakeNow = (picture: Picture, width: number, height: number, cut: PlateRequest['cut']): Promise<PlateReply> => {
    if (workerBroken) return Promise.resolve({ id: -1, ok: false });
    if (!worker) {
      worker = new Worker(new URL('./plate.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<PlateReply>) => {
        replies.get(e.data.id)?.(e.data);
        replies.delete(e.data.id);
      };
      worker.onerror = () => {
        // no fallback to the page's thread: every waiting picture fails
        workerBroken = true;
        for (const [id, resolve] of replies) resolve({ id, ok: false });
        replies.clear();
      };
    }
    const id = nextId++;
    // handed over, not copied: main's bytes are used once, and the worker makes the original's Blob
    const whole = picture.data.byteOffset === 0 && picture.data.byteLength === picture.data.buffer.byteLength;
    const bytes = whole ? picture.data.buffer : picture.data.slice().buffer;
    const request: PlateRequest = { id, bytes, type: picture.type, width, height, cut };
    return new Promise((resolve) => {
      replies.set(id, resolve);
      worker!.postMessage(request, [bytes]);
    });
  };

  // ---- memory: originals and plates within 150 MB; the letters opened longest ago lose theirs first
  const remember = (key: string): LetterMemory => {
    let m = memory.get(key);
    if (!m) memory.set(key, (m = { baked: new Map(), shown: new Map(), remoteAsked: false, lastUsed: 0 }));
    m.lastUsed = performance.now();
    return m;
  };
  const drop = (m: LetterMemory) => {
    for (const { url } of m.shown.values()) URL.revokeObjectURL(url);
    m.shown.clear();
  };
  const trim = () => {
    let total = 0;
    for (const m of memory.values()) for (const b of m.baked.values()) total += sizeOf(b);
    const oldest = [...memory.entries()].filter(([key]) => key !== current?.view.key).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, m] of oldest) {
      if (total <= MEMORY_MAX) break;
      for (const b of m.baked.values()) total -= sizeOf(b);
      drop(m);
      memory.delete(key);
    }
  };

  // ---- the plate on the page
  const figureFor = (entry: Entry, baked: Extract<Baked, { kind: 'plate' }>, url: string): HTMLElement => {
    const button = el('button', 'plate-view');
    // in a printed letter the plate stands alone, with no figure and no caption
    const figure = entry.printed ? button : el('figure', 'plate');
    button.type = 'button';
    button.setAttribute('aria-label', entry.printed && !entry.caption ? 'Picture.' : `Picture: ${entry.caption || entry.name}. Show it in its own colours.`);
    const img = el('img');
    img.src = url;
    img.width = baked.width;
    img.height = baked.height;
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    button.append(img);
    button.addEventListener('click', () => {
      const owner = owners.get(figure);
      if (owner) openOriginal(owner);
    });
    if (figure === button) return button;
    figure.append(button);
    if (entry.caption) {
      const words = el('figcaption');
      words.append(entry.source.kind === 'part' && entry.caption === entry.name ? nameElement(entry.caption) : entry.caption);
      figure.append(words);
    }
    return figure;
  };

  const place = (entry: Entry, baked: Baked) => {
    if (!current) return;
    if (baked.kind === 'dropped') {
      entry.state = 'dropped';
      entry.place.remove();
      return;
    }
    if (baked.kind === 'failed') {
      entry.state = 'failed';
      if (!entry.printed) entry.place.remove(); // in a printed letter the place and its words stay: nothing moves
      return;
    }
    const m = remember(current.view.key);
    let shown = m.shown.get(entry.index);
    if (!shown || shown.plate !== baked.plate) {
      if (shown) URL.revokeObjectURL(shown.url);
      const url = URL.createObjectURL(baked.plate);
      shown = { figure: figureFor(entry, baked, url), url, plate: baked.plate };
      m.shown.set(entry.index, shown);
    }
    owners.set(shown.figure, entry);
    entry.state = 'shown';
    entry.plate = { width: baked.width, height: baked.height, ms: baked.ms };
    entry.place.replaceChildren(shown.figure);
    entry.place.classList.add('filled');
    entry.place.style.removeProperty('height');
    current.shown = current.entries.filter((e) => e.state === 'shown');
  };

  /** One picture: from memory, or from main and the worker. */
  async function obtain(entry: Entry, m: LetterMemory): Promise<Baked> {
    const known = m.baked.get(entry.fetchKey);
    if (known) return known;
    const fetch = current!.view.fetch;
    const result = entry.source.kind === 'part' ? await fetch.part(entry.source.part.part) : await fetch.remote(entry.source.url);
    let baked: Baked;
    if (!result.ok) {
      if (result.error.kind === 'cancelled') return { kind: 'failed', why: 'cancelled' }; // not kept: try again next time
      baked = { kind: 'failed', why: result.error.kind };
    } else if (Math.min(result.value.width, result.value.height) < (entry.printed ? SMALLEST_PRINTED : SMALLEST)) {
      baked = { kind: 'dropped' }; // an icon, a spacer or a tracking pixel
    } else {
      const picture = result.value;
      let size: { width: number; height: number };
      if (entry.printed) size = plateSize(picture.width, picture.height, entry.declaredWidth, roomOf(entry.place));
      else {
        // in an HTML letter a declared width stands in for the natural one, with the picture's own proportions
        const w = entry.declaredWidth ?? picture.width;
        size = plateSize(w, (w * picture.height) / picture.width);
      }
      const reply = await bake(picture, size.width, size.height, entry.cut);
      baked = reply.ok ? { kind: 'plate', original: reply.original, plate: reply.plate, width: size.width, height: size.height, ms: reply.ms } : { kind: 'failed', why: 'worker' };
    }
    m.baked.set(entry.fetchKey, baked);
    trim();
    return baked;
  }

  /** The inner width of the block a printed picture stands in: the most its plate may take. */
  const roomOf = (place: HTMLElement): number | null => {
    let box = place.parentElement;
    while (box && getComputedStyle(box).display === 'inline') box = box.parentElement;
    if (!box) return null;
    const style = getComputedStyle(box);
    const inner = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return inner > 0 ? Math.floor(inner) : null;
  };

  const sentence = (entry: Entry, why: MailErrorKind | 'worker') => {
    const name = entry.source.kind === 'part' ? spokenName(entry.name) : entry.name;
    if (why === 'not-a-picture' || why === 'worker') return `${name} is not a picture Scriptorium can show.`;
    if (why === 'picture-too-large') return `${name} is too large to show here.`;
    return `${name} could not be fetched.`;
  };

  /** Works through `entries` in order while this letter is on the page; `progress` sees each one done. */
  async function run(entries: Entry[], progress: (entry: Entry, baked: Baked) => void) {
    const mine = generation;
    const m = remember(current!.view.key);
    const fetched = new Map<string, Baked>();
    for (const entry of entries) {
      if (mine !== generation) return; // the letter left the page
      const baked = fetched.get(entry.fetchKey) ?? (await obtain(entry, m));
      fetched.set(entry.fetchKey, baked);
      if (mine !== generation) return;
      place(entry, baked);
      progress(entry, baked);
    }
  }

  // ---- picture parts: twelve at a time, with a line that counts down and keeps the failures
  function runParts(parts: Entry[]) {
    const view = current!.view;
    const failures: string[] = [];
    let left = parts.filter((e) => e.state === 'waiting').length;
    const say = () => {
      view.line.replaceChildren();
      if (left > 0) view.line.append(el('span', '', `Fetching ${plural(left, 'picture', 'pictures')}.`));
      for (const f of failures) view.line.append(el('span', '', f));
      view.line.hidden = view.line.childElementCount === 0;
    };
    say();
    void run(parts, (entry, baked) => {
      left--;
      if (baked.kind === 'failed' && baked.why !== 'cancelled') failures.push(sentence(entry, baked.why));
      say();
    });
  }

  function moreButton(parts: Entry[]) {
    if (!current) return;
    const rest = parts.length - current.limit;
    current.view.line.parentElement?.querySelector('.more-pictures')?.remove();
    if (rest <= 0) return;
    const more = el('button', 'ink more-pictures', `Show ${plural(Math.min(rest, PARTS_AT_ONCE), 'more picture', 'more pictures')}`);
    more.type = 'button';
    more.addEventListener('click', () => {
      if (!current) return;
      const from = current.limit;
      current.limit += PARTS_AT_ONCE;
      const batch = parts.slice(from, current.limit);
      for (const e of batch) e.place.hidden = false;
      moreButton(parts);
      runParts(batch);
      batch[0]?.place.querySelector('button')?.focus();
    });
    current.view.line.before(more);
  }

  // ---- remote pictures: fetched at once, or offered when something looks wrong
  function offerRemote(remote: Entry[], dropped: number) {
    if (!current) return;
    const view = current.view;
    const m = remember(view.key);
    const addresses = [...new Set(remote.map((e) => e.fetchKey))];
    if (addresses.length === 0) return;
    const fetchAll = () => {
      m.remoteAsked = true;
      let left = addresses.filter((a) => !m.baked.has(a)).length;
      let failed = 0;
      const say = () => {
        view.offer.replaceChildren();
        if (left > 0) view.offer.append(el('p', 'aside', `Fetching ${plural(left, 'picture', 'pictures')}.`));
        else if (failed > 0) view.offer.append(el('p', 'aside', `${plural(failed, 'picture', 'pictures')} could not be fetched.`));
        view.offer.hidden = view.offer.childElementCount === 0;
      };
      say();
      const counted = new Set<string>();
      void run(remote, (entry, baked) => {
        if (counted.has(entry.fetchKey)) return;
        counted.add(entry.fetchKey);
        if (left > 0) left--;
        if (baked.kind === 'failed') failed++;
        say();
      });
    };
    if (!remoteAllowed) {
      for (const e of remote) e.place.remove(); // no offer: no empty places either
      return;
    }
    const why = m.remoteAsked ? null : suspicion(addresses, view.letter.from, view.own);
    if (why === null) {
      fetchAll();
      return;
    }
    const byHost = new Map<string, number>();
    for (const a of addresses) {
      const host = new URL(a).host;
      byHost.set(host, (byHost.get(host) ?? 0) + 1);
    }
    const hosts = [...byHost.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h);
    const n = addresses.length;
    const words =
      `${why} This letter has ${plural(n, 'picture', 'pictures')} kept on other servers: ${hostList(hosts)}. ` +
      `Fetching ${n === 1 ? 'it tells those servers' : 'them tells those servers'} that you opened this letter, when, and from which internet address.` +
      (dropped > 0 ? ` ${plural(dropped, 'more picture is', 'more pictures are')} left out.` : '');
    const button = el('button', 'ink fetch-pictures', n === 1 ? 'Fetch the picture' : 'Fetch the pictures');
    button.type = 'button';
    button.addEventListener('click', () => {
      fetchAll();
      current?.view.offer.closest<HTMLElement>('[tabindex]')?.focus();
    });
    view.offer.replaceChildren(el('p', 'aside', words), button);
    view.offer.hidden = false;
  }

  // ---- the original colours, above the scene
  const frame = el('div', 'frame');
  const caption = el('p', 'caption');
  const counter = el('span', 'counter');
  const previous = tab('left', 'Previous', () => step(-1));
  const next = tab('right', 'Next', () => step(1));
  const back = tab('quill', 'Back to the letter', () => closeOriginal(), 'Esc', 'Escape');
  back.classList.add('teal');
  // a picture that is a part of the letter can be saved; a remote one is not the letter's
  const save = tab('save', 'Save', () => {
    const entry = viewing && current?.shown[viewing.index];
    if (current && entry?.source.kind === 'part') void files.save(current.view.letter, entry.source.part.part, entry.source.part.name);
  });
  // a picture that was a link and nothing else: the link is followed from here
  const follow = tab('link', 'Follow the link', () => {
    const entry = viewing && current?.shown[viewing.index];
    if (entry?.link) openLink(entry.link);
  });
  const savedNote = el('p', 'saved-note');
  const under = el('div', 'under');
  under.append(caption, counter);
  const mount = el('div', 'mount');
  mount.append(frame, under, savedNote);
  const bar = el('div', 'bar');
  bar.append(previous, next, save, follow, back);
  dialog.append(mount, bar);
  /** The Save button and the line under the caption, for the picture in view. */
  const showSaving = () => {
    const entry = viewing && current?.shown[viewing.index];
    const part = entry?.source.kind === 'part' ? entry.source.part : null;
    const row = part && current ? files.row(current.view.letter, part.part) : null;
    const off = !part || row?.kind === 'saving' || row?.kind === 'saved';
    // a focused button that is disabled or hidden drops focus to the body, out of the dialog
    if (off && document.activeElement === save) back.focus();
    save.hidden = !part;
    save.disabled = off;
    savedNote.textContent = row?.kind === 'saved' ? files.savedWords(row.saved, part!.name) : row?.kind === 'saving' ? 'Saving.' : '';
    savedNote.hidden = !savedNote.textContent;
  };
  files.listen(() => {
    if (viewing) showSaving();
  });
  let viewing: { index: number; url: string; from: HTMLElement | null } | null = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  async function showOriginal(index: number) {
    if (!current) return;
    const entry = current.shown[index];
    const baked = entry && remember(current.view.key).baked.get(entry.fetchKey);
    if (!entry || baked?.kind !== 'plate') return;
    if (viewing) URL.revokeObjectURL(viewing.url);
    const url = URL.createObjectURL(baked.original);
    viewing = { index, url, from: viewing?.from ?? (document.activeElement as HTMLElement | null) };
    const label = entry.caption || entry.name;
    dialog.setAttribute('aria-label', `Picture: ${label}`);
    // a part's caption is its file name; in an HTML letter it is the sender's words for it
    caption.replaceChildren(entry.source.kind === 'part' && label === entry.source.part.name ? nameElement(label) : label);
    counter.textContent = `${index + 1} of ${current.shown.length}`;
    previous.disabled = index === 0;
    next.disabled = index === current.shown.length - 1;
    showSaving();
    const host = entry.link ? hostOf(entry.link) : null;
    follow.hidden = !host;
    dress(follow, host ? `Follow the link [${host}]` : 'Follow the link', 'link');
    // an animated picture plays here, unless motion is reduced: then its first frame, on a canvas
    if (reduced.matches && (baked.original.type === 'image/gif' || baked.original.type === 'image/webp')) {
      const bitmap = await createImageBitmap(baked.original);
      const canvas = el('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      bitmap.close();
      frame.replaceChildren(canvas);
    } else {
      const img = el('img');
      img.src = url;
      img.alt = label;
      frame.replaceChildren(img);
    }
  }

  function openOriginal(entry: Entry) {
    if (!current) return;
    const index = current.shown.indexOf(entry);
    if (index < 0) return;
    viewing = null;
    dialog.hidden = false;
    void showOriginal(index);
    back.focus();
  }

  function step(by: number) {
    if (!viewing || !current) return;
    const index = viewing.index + by;
    if (index >= 0 && index < current.shown.length) void showOriginal(index);
  }

  function closeOriginal() {
    if (!viewing) return;
    const { url, from } = viewing;
    viewing = null;
    URL.revokeObjectURL(url);
    dialog.hidden = true;
    frame.replaceChildren();
    from?.focus();
  }

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) closeOriginal();
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOriginal();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'Tab') {
      // focus stays inside the dialog
      const stops = [previous, next, save, follow, back].filter((b) => !b.disabled && !b.hidden);
      const at = stops.indexOf(document.activeElement as HTMLButtonElement);
      const to = (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[to]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation(); // the letter keys and the desk never see these
  });

  // ---- the letter on the page
  function entriesOf(view: LetterView): { entries: Entry[]; parts: Entry[]; remote: Entry[]; droppedRemote: number } {
    const used = new Set<string>();
    const byCid = new Map(view.body.pictures.filter((p) => p.cid).map((p) => [p.cid!.toLowerCase(), p]));
    const inPlace: Entry[] = [];
    const printedAs = (f: FoundPicture) =>
      view.printed
        ? { printed: true, cut: f.on === 'dark' ? (view.reversed ? ('ink' as const) : ('paper' as const)) : null, link: f.link }
        : { printed: false, cut: null, link: null };
    const remoteAddresses = new Set<string>();
    let droppedRemote = 0;
    for (const f of view.found) {
      const slot = view.slots.get(f.slot);
      if (!slot) continue;
      const alt = f.alt.trim().slice(0, CAPTION_MAX);
      if (f.source.kind === 'cid') {
        const part = byCid.get(f.source.cid.toLowerCase());
        if (!part) {
          slot.remove();
          continue;
        }
        used.add(part.part);
        inPlace.push({ index: inPlace.length, fetchKey: `part:${part.part}`, source: { kind: 'part', part }, name: part.name, caption: alt, declaredWidth: f.width, ...printedAs(f), place: slot, state: 'waiting', plate: null });
      } else {
        if (!remoteAddresses.has(f.source.url) && remoteAddresses.size >= (view.printed ? REMOTE_MAX_PRINTED : REMOTE_MAX)) {
          droppedRemote++;
          slot.remove();
          continue;
        }
        remoteAddresses.add(f.source.url);
        inPlace.push({ index: inPlace.length, fetchKey: f.source.url, source: { kind: 'remote', url: f.source.url }, name: f.source.url, caption: alt, declaredWidth: f.width, ...printedAs(f), place: slot, state: 'waiting', plate: null });
      }
      // the declared size holds its space from the start; a printed slot already has it, from the sanitiser
      if (f.width && f.height && !view.printed) slot.style.height = `${plateSize(f.width, f.height).height}px`;
    }
    const trailing = view.body.pictures
      .filter((p) => !used.has(p.part))
      .map((part, i): Entry => {
        const holder = el('div', 'picture-slot');
        view.after.append(holder);
        return { index: inPlace.length + i, fetchKey: `part:${part.part}`, source: { kind: 'part', part }, name: part.name, caption: part.name.slice(0, CAPTION_MAX), declaredWidth: null, printed: false, cut: null, link: null, place: holder, state: 'waiting', plate: null };
      });
    const all = [...inPlace, ...trailing];
    return {
      entries: all,
      parts: all.filter((e) => e.source.kind === 'part'),
      remote: all.filter((e) => e.source.kind === 'remote'),
      droppedRemote,
    };
  }

  /** The plates' object addresses stay with their elements in memory, for the next opening. */
  function leave() {
    generation++;
    closeOriginal();
    current = null;
  }

  return {
    show: (view) => {
      leave();
      const { entries, parts, remote, droppedRemote } = entriesOf(view);
      current = { view, entries, shown: [], limit: PARTS_AT_ONCE };
      remember(view.key);
      parts.slice(PARTS_AT_ONCE).forEach((e) => (e.place.hidden = true));
      moreButton(parts);
      if (parts.length > 0) runParts(parts.slice(0, PARTS_AT_ONCE));
      else view.line.hidden = true;
      offerRemote(remote, droppedRemote);
    },
    leave,
    forget: () => {
      leave();
      for (const m of memory.values()) drop(m);
      memory.clear();
    },
    dev: {
      allowRemote: (on) => {
        remoteAllowed = on;
      },
      state: () =>
        (current?.entries ?? []).map((e) => ({
          name: e.name,
          state: e.state,
          plate: e.plate ? [e.plate.width, e.plate.height] : null,
          workerMs: e.plate?.ms ?? null,
        })),
    },
  };
}
