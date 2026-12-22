// What lies on the parchment: the draft, the letter of introduction, or a letter being read.
// The draft is never removed or touched while something else lies over it: it is hidden and inert,
// so its text, caret and undo history are there when it comes back.

export type PageView = 'draft' | 'introduction' | 'letter';

export interface Page {
  readonly view: () => PageView;
  readonly show: (view: PageView) => void;
  /** Focus whatever lies on the page now; the draft gets its caret back where it was. */
  readonly home: () => void;
}

/** `draft` holds the heading and the body; the caret comes back to whichever field had it. */
export function mountPage(draft: HTMLElement, body: HTMLElement, introduction: HTMLElement, letter: HTMLElement): Page {
  let current: PageView = 'draft';
  let caret: Range | null = null;

  const saveCaret = () => {
    const sel = getSelection();
    if (sel && sel.rangeCount > 0 && draft.contains(sel.getRangeAt(0).startContainer)) caret = sel.getRangeAt(0).cloneRange();
  };

  const home = () => {
    if (current === 'introduction') {
      introduction.querySelector<HTMLElement>('[data-autofocus]:not([hidden])')?.focus();
      return;
    }
    if (current === 'letter') {
      letter.focus();
      return;
    }
    const at = caret?.startContainer;
    const field = (at instanceof Element ? at : at?.parentElement)?.closest<HTMLElement>('[contenteditable]');
    (field && draft.contains(field) ? field : body).focus();
    if (caret && field) {
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(caret);
    }
  };

  // the strip under the body's last whole line is still the page: a press there writes on
  draft.addEventListener('pointerdown', (e) => {
    if (e.target !== draft) return;
    e.preventDefault();
    body.focus();
  });

  return {
    view: () => current,
    home,
    show: (view) => {
      if (view === current) return;
      if (current === 'draft') saveCaret();
      current = view;
      const away = view !== 'draft';
      draft.style.visibility = away ? 'hidden' : '';
      draft.inert = away;
      introduction.hidden = view !== 'introduction';
      letter.hidden = view !== 'letter';
      if (!away) home();
    },
  };
}
