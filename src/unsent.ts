// The Unsent list: plain DOM in the corner, built like the account control. It holds the papers
// that are not on the page: drafts set aside, letters waiting, letters that came back.
import type { Paper, PaperId } from './shared/ipc';

const CONFIRM_MS = 5000;

export interface UnsentHost {
  /** "To David Levy" or "To nobody yet". */
  readonly to: (paper: Paper) => string;
  readonly open: (id: PaperId) => void;
  readonly sendNow: (id: PaperId) => void;
  readonly takeBack: (id: PaperId) => void;
  readonly throwAway: (id: PaperId) => void;
  readonly home: () => void;
}

export interface Unsent {
  readonly show: (papers: Paper[]) => void;
}

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export function mountUnsent(group: HTMLElement, host: UnsentHost): Unsent {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'corner-button';
  toggle.ariaExpanded = 'false';
  const panel = document.createElement('div');
  panel.className = 'corner-panel unsent-panel';
  panel.id = 'unsent-panel';
  panel.hidden = true;
  toggle.setAttribute('aria-controls', panel.id);
  const list = document.createElement('ul');
  panel.append(list);
  group.append(panel, toggle);

  let papers: Paper[] = [];
  let confirm: { id: PaperId; until: number } | null = null;
  let confirmTimer = 0;

  const open = (shown: boolean) => {
    panel.hidden = !shown;
    toggle.ariaExpanded = String(shown);
    if (!shown) confirm = null;
  };

  const button = (text: string, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'corner-button';
    b.textContent = text;
    b.addEventListener('click', run);
    return b;
  };
  const line = (text: string, className = '') => {
    const p = document.createElement('p');
    p.textContent = text;
    if (className) p.className = className;
    return p;
  };

  const render = () => {
    group.hidden = papers.length === 0;
    toggle.textContent = `Unsent: ${papers.length}`;
    if (papers.length === 0) open(false);
    list.replaceChildren(
      ...papers.map((paper) => {
        const row = document.createElement('li');
        const subject = paper.content.subject.trim();
        const files = paper.enclosures.length;
        const first =
          `${host.to(paper)}. ${subject ? subject.replace(/\.?$/, '.') : 'No subject.'}` + (files === 0 ? '' : files === 1 ? ' 1 file.' : ` ${files} files.`);
        row.append(line(first));
        const s = paper.status;
        const buttons: HTMLButtonElement[] = [];
        if (s.kind === 'sending') row.append(line('On its way.'));
        else if (s.kind === 'waiting') {
          row.append(line(s.error?.sentence ?? 'Waiting for a connection.'));
          if (s.nextTry) row.append(line(`Next try at ${TIME.format(new Date(s.nextTry))}.`));
          buttons.push(button('Send now', () => host.sendNow(paper.id)), button('Take back', () => host.takeBack(paper.id)));
        } else if (s.kind === 'returned') {
          row.append(line(s.error.sentence));
          if (s.error.detail) row.append(line(`The server said: ${s.error.detail.slice(0, 200)}`, 'fine'));
          buttons.push(button('Open', () => host.open(paper.id)));
        } else {
          row.append(line('Set aside.'));
          buttons.push(button('Open', () => host.open(paper.id)));
        }
        if (s.kind !== 'sending') {
          const asking = confirm?.id === paper.id && performance.now() < confirm.until;
          const name = host.to(paper).replace(/^To /, '');
          buttons.push(
            button(asking ? `Throw away the letter to ${name}?` : 'Throw away', () => {
              if (confirm?.id === paper.id && performance.now() < confirm.until) {
                confirm = null;
                host.throwAway(paper.id);
                return;
              }
              confirm = { id: paper.id, until: performance.now() + CONFIRM_MS };
              clearTimeout(confirmTimer);
              confirmTimer = window.setTimeout(() => {
                confirm = null;
                render();
              }, CONFIRM_MS);
              render();
              list.querySelector<HTMLElement>(`[data-paper="${paper.id}"] .throw`)?.focus();
            }),
          );
          buttons.at(-1)!.classList.add('throw');
        }
        row.dataset['paper'] = paper.id;
        row.append(...buttons);
        return row;
      }),
    );
  };

  toggle.addEventListener('click', () => open(toggle.ariaExpanded !== 'true'));
  group.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    e.preventDefault();
    open(false);
    host.home();
  });
  addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !(e.target instanceof Node && group.contains(e.target))) open(false);
  });

  return {
    show: (next) => {
      papers = next;
      render();
    },
  };
}
