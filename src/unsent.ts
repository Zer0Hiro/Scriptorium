// The Unsent list: a tag in the corner, and a card built like the account's. It holds the papers
// that are not on the page: drafts set aside, letters waiting, letters that came back.
import { icon, type IconName } from './icons';
import { button, el, mountCard } from './parts';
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
  const card = mountCard(group, 'Unsent letters', host.home, (shown) => {
    if (!shown) confirm = null;
  });
  const list = el('ul', 'papers');
  card.body.append(list);

  let papers: Paper[] = [];
  let confirm: { id: PaperId; until: number } | null = null;
  let confirmTimer = 0;

  /** What became of the letter: an icon, the sentence, and a server's own words. */
  const news = (picture: IconName, words: string, detail?: string) =>
    el('p', 'news', icon(picture), el('span', '', words, ...(detail ? [el('small', '', `The server said: ${detail.slice(0, 200)}`)] : [])));

  const render = () => {
    group.hidden = papers.length === 0;
    card.tag(`Unsent ${papers.length}`, 'unsent', `Unsent: ${papers.length}`);
    if (papers.length === 0) card.open(false);
    list.replaceChildren(
      ...papers.map((paper) => {
        const subject = paper.content.subject.trim();
        const files = paper.enclosures.length;
        const about = el('span', 'about', el('bdi', '', subject || 'No subject'), files === 0 ? '' : files === 1 ? ', 1 file' : `, ${files} files`);
        const row = el('li', '', el('b', '', host.to(paper)), about);
        const s = paper.status;
        const buttons: HTMLButtonElement[] = [];
        if (s.kind === 'sending') row.append(news('pile', 'On its way.'));
        else if (s.kind === 'waiting') {
          const next = s.nextTry ? ` Next try at ${TIME.format(new Date(s.nextTry))}.` : '';
          row.append(news('unsent', `${s.error?.sentence ?? 'Waiting for a connection.'}${next}`, s.error?.detail));
          buttons.push(button('go', 'Send now', () => host.sendNow(paper.id)), button('ink', 'Take back', () => host.takeBack(paper.id)));
        } else if (s.kind === 'returned') {
          row.append(news('warn', s.error.sentence, s.error.detail));
          buttons.push(button('go', 'Open', () => host.open(paper.id)));
        } else {
          row.append(news('file', 'Set aside.'));
          buttons.push(button('go', 'Open', () => host.open(paper.id)));
        }
        if (s.kind !== 'sending') {
          const asking = confirm?.id === paper.id && performance.now() < confirm.until;
          const name = host.to(paper).replace(/^To /, '');
          buttons.push(
            button('ink throw', asking ? `Throw away the letter to ${name}?` : 'Throw away', () => {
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
        }
        row.dataset['paper'] = paper.id;
        if (buttons.length > 0) row.append(el('div', 'acts', ...buttons));
        return row;
      }),
    );
  };

  return {
    show: (next) => {
      papers = next;
      render();
    },
  };
}
