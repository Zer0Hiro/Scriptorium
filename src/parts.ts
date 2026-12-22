// The paper the controls are made of: tabs on the page's edge, tags in the corner and the cards they open.
import { icon, type IconName } from './icons';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export function button(className: string, words: string, run: () => void, picture?: IconName): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  dress(b, words, picture);
  b.addEventListener('click', run);
  return b;
}

/** Gives a button its icon and its words. The key cap, if it has one, stays. */
export function dress(b: HTMLButtonElement, words: string, picture?: IconName): void {
  const cap = b.querySelector('kbd');
  b.replaceChildren(...(picture ? [icon(picture)] : []), el('span', 'words', words), ...(cap ? [cap] : []));
}

/** The key that does the same, drawn as a cap. Assistive technology hears it as the shortcut, not in the name. */
export function keyCap(b: HTMLButtonElement, cap: string, shortcut = cap): void {
  const kbd = el('kbd', '', cap);
  kbd.ariaHidden = 'true';
  b.append(kbd);
  b.setAttribute('aria-keyshortcuts', shortcut);
}

/** A button cut like an index tab. `cap` is its key. */
export function tab(picture: IconName, words: string, run: () => void, cap?: string, shortcut?: string): HTMLButtonElement {
  const b = button('tab', words, run, picture);
  if (cap) keyCap(b, cap, shortcut);
  return b;
}

export interface Card {
  /** What the card holds, under its title. */
  readonly body: HTMLElement;
  readonly isOpen: () => boolean;
  readonly open: (shown: boolean) => void;
  /** The corner tag's words. `said` is its accessible name when that is more than the words. */
  readonly tag: (words: string, picture: IconName, said?: string) => void;
}

/** Shuts each card there is. */
const cards = new Set<() => void>();

/**
 * A tag in the corner and the card pinned above it. Escape and the card's own cross close it and go back to
 * the page; a press outside closes it and leaves the focus where it lands.
 */
export function mountCard(group: HTMLElement, title: string, home: () => void, onToggle?: (shown: boolean) => void): Card {
  const toggle = el('button', 'corner-tag');
  toggle.type = 'button';
  toggle.ariaExpanded = 'false';
  const card = el('div', 'card');
  card.id = `${group.id}-card`;
  card.hidden = true;
  toggle.setAttribute('aria-controls', card.id);

  const open = (shown: boolean) => {
    if (card.hidden === !shown) return;
    if (shown) for (const shutOne of cards) shutOne(); // one card at a time, from the keyboard too
    card.hidden = !shown;
    toggle.ariaExpanded = String(shown);
    onToggle?.(shown);
  };
  cards.add(() => open(false));
  const shut = () => {
    open(false);
    home();
  };
  const cross = button('cross', '', shut, 'close');
  cross.ariaLabel = 'Close';
  const body = el('div', 'card-body');
  card.append(el('h2', '', title), cross, body);
  group.append(card, toggle);

  toggle.addEventListener('click', () => open(card.hidden !== false));
  group.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || card.hidden) return;
    e.preventDefault();
    shut();
  });
  addEventListener('pointerdown', (e) => {
    if (!card.hidden && !(e.target instanceof Node && group.contains(e.target))) open(false);
  });
  return {
    body,
    isOpen: () => !card.hidden,
    open,
    tag: (words, picture, said) => {
      dress(toggle, words, picture);
      if (said) toggle.ariaLabel = said;
      else toggle.removeAttribute('aria-label');
    },
  };
}
