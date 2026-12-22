// The settings control: a tag in the corner, beside the account and the sound. Its card holds
// how letters come, whether the desktop is told, the candle's length and the important senders.
// With no bridge it holds the candle alone.
import { icon } from './icons';
import { button, el, mountCard } from './parts';
import { CANDLE_MINUTES, withImportant, type CustomsHolder, type RoundsChoice } from './customs';

export interface SettingsHost {
  readonly customs: CustomsHolder;
  readonly home: () => void;
  /** Null with no bridge. `line`: when the courier comes next and what waits. `call`: what F5 does. */
  readonly courier: { readonly line: () => string; readonly call: () => void } | null;
}

export interface Settings {
  /** The courier's line changed: say so on the card if it is open. */
  readonly refresh: () => void;
}

const ROUND_LABELS: Record<RoundsChoice, string> = {
  'half-minute': 'Every half minute',
  four: 'At 8, 12, 16 and 20 o’clock',
  two: 'At 9 and 17 o’clock',
  'as-they-come': 'As letters come',
};

const part = (title: string, className: string, ...children: Node[]) => el('fieldset', className, el('legend', '', title), ...children);

function radio<T extends string | number>(name: string, value: T, text: string, onPick: (value: T) => void): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = Object.assign(document.createElement('input'), { type: 'radio', name, value: String(value) });
  input.addEventListener('change', () => input.checked && onPick(value));
  return { label: el('label', 'choice', input, el('span', '', text)), input };
}

export function mountSettings(group: HTMLElement, { customs, home, courier }: SettingsHost): Settings {
  const card = mountCard(group, 'Settings', home, (shown) => shown && show());
  card.tag('Settings', 'cog');
  const rounds = (Object.keys(ROUND_LABELS) as RoundsChoice[]).map((choice) =>
    radio('rounds', choice, ROUND_LABELS[choice], (value) => customs.set({ ...customs.get(), rounds: value })),
  );
  const courierLine = el('p', 'hint');
  const call = button('ink', 'Call the courier now', () => courier?.call());
  const notify = Object.assign(document.createElement('input'), { type: 'checkbox' });
  notify.addEventListener('change', () => customs.set({ ...customs.get(), notify: notify.checked }));
  const candle = CANDLE_MINUTES.map((m) => {
    const made = radio('candle-minutes', m, String(m), (value) => customs.set({ ...customs.get(), candleMinutes: value }));
    made.input.ariaLabel = `${m} minutes`;
    return made;
  });
  const important = el('ul', 'senders');
  const none = el('p', 'hint', 'None yet. Open a letter and choose Important sender.');

  const candlePart = part('The candle burns', 'candle', el('div', 'segments', ...candle.map((r) => r.label), el('span', 'unit', 'minutes')));
  if (courier) {
    card.body.append(
      part('The courier comes', 'rounds', el('div', 'choices', ...rounds.map((r) => r.label)), el('div', 'call', courierLine, call)),
      candlePart,
      part('When the window is hidden', 'notify', el('label', 'choice', notify, el('span', '', 'Tell me on the desktop when letters come'))),
      part('Important senders', 'important', important, none),
    );
  } else card.body.append(candlePart);

  const show = () => {
    const c = customs.get();
    for (const r of rounds) r.input.checked = r.input.value === c.rounds;
    for (const r of candle) r.input.checked = Number(r.input.value) === c.candleMinutes;
    notify.checked = c.notify;
    courierLine.textContent = courier?.line() ?? '';
    important.replaceChildren(
      ...c.important.map((address) => {
        const remove = button('cross', '', () => customs.set(withImportant(customs.get(), address, false)), 'close');
        remove.ariaLabel = `Remove ${address}`;
        return el('li', '', icon('ribbon'), el('bdi', '', address), remove);
      }),
    );
    none.hidden = c.important.length > 0;
  };
  customs.onChange(() => card.isOpen() && show());

  return {
    refresh: () => {
      if (card.isOpen()) courierLine.textContent = courier?.line() ?? '';
    },
  };
}
