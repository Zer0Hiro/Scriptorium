// The settings control: plain DOM in the corner, beside the account and the sound. Its panel holds
// how letters come, whether the desktop is told, the candle's length and the important senders.
// With no bridge it holds the candle alone.
import { CANDLE_MINUTES, withImportant, type CustomsHolder, type RoundsChoice } from './customs';

export interface SettingsHost {
  readonly customs: CustomsHolder;
  readonly home: () => void;
  /** Null with no bridge. `line`: when the courier comes next and what waits. `call`: what F5 does. */
  readonly courier: { readonly line: () => string; readonly call: () => void } | null;
}

export interface Settings {
  /** The courier's line changed: say so in the panel if it is open. */
  readonly refresh: () => void;
}

const ROUND_LABELS: Record<RoundsChoice, string> = {
  'half-minute': 'Every half minute',
  four: "Four rounds a day, at 8, 12, 16 and 20 o'clock",
  two: "Two rounds a day, at 9 and 17 o'clock",
  'as-they-come': 'As letters come',
};

function part(title: string): { fieldset: HTMLFieldSetElement } {
  const fieldset = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = title;
  fieldset.append(legend);
  return { fieldset };
}

function radio<T extends string | number>(name: string, value: T, text: string, onPick: (value: T) => void): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = Object.assign(document.createElement('input'), { type: 'radio', name, value: String(value) });
  input.addEventListener('change', () => input.checked && onPick(value));
  const label = document.createElement('label');
  label.append(input, ` ${text}`);
  return { label, input };
}

export function mountSettings(group: HTMLElement, { customs, home, courier }: SettingsHost): Settings {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'corner-button';
  toggle.textContent = 'Settings';
  toggle.ariaExpanded = 'false';
  const panel = document.createElement('div');
  panel.className = 'corner-panel';
  panel.id = 'settings-panel';
  panel.hidden = true;
  toggle.setAttribute('aria-controls', panel.id);

  const rounds = (Object.keys(ROUND_LABELS) as RoundsChoice[]).map((choice) =>
    radio('rounds', choice, ROUND_LABELS[choice], (value) => customs.set({ ...customs.get(), rounds: value })),
  );
  const courierLine = document.createElement('p');
  const call = document.createElement('button');
  call.type = 'button';
  call.className = 'corner-button';
  call.textContent = 'Call the courier now';
  call.addEventListener('click', () => courier?.call());
  const notify = Object.assign(document.createElement('input'), { type: 'checkbox' });
  notify.addEventListener('change', () => customs.set({ ...customs.get(), notify: notify.checked }));
  const notifyLabel = document.createElement('label');
  notifyLabel.append(notify, ' Tell me on the desktop when letters come');
  const candle = CANDLE_MINUTES.map((m) => radio('candle-minutes', m, `${m} minutes`, (value) => customs.set({ ...customs.get(), candleMinutes: value })));
  const important = document.createElement('ul');
  const none = document.createElement('p');
  none.textContent = 'None yet. Open a letter and choose Important sender.';

  const deliveries = part('Deliveries');
  deliveries.fieldset.append(...rounds.map((r) => r.label), courierLine, call);
  const hidden = part('When the window is hidden');
  hidden.fieldset.append(notifyLabel);
  const candlePart = part('Candle');
  candlePart.fieldset.append(...candle.map((r) => r.label));
  const senders = part('Important senders');
  senders.fieldset.append(important, none);
  panel.append(...(courier ? [deliveries.fieldset, hidden.fieldset] : []), candlePart.fieldset, ...(courier ? [senders.fieldset] : []));
  group.append(panel, toggle);

  const show = () => {
    const c = customs.get();
    for (const r of rounds) r.input.checked = r.input.value === c.rounds;
    for (const r of candle) r.input.checked = Number(r.input.value) === c.candleMinutes;
    notify.checked = c.notify;
    courierLine.textContent = courier?.line() ?? '';
    important.replaceChildren(
      ...c.important.map((address) => {
        const row = document.createElement('li');
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'corner-button';
        remove.textContent = 'Remove';
        remove.ariaLabel = `Remove ${address}`;
        remove.addEventListener('click', () => customs.set(withImportant(customs.get(), address, false)));
        row.append(`${address} `, remove);
        return row;
      }),
    );
    none.hidden = c.important.length > 0;
  };
  const open = (shown: boolean) => {
    panel.hidden = !shown;
    toggle.ariaExpanded = String(shown);
    if (shown) show();
  };

  toggle.addEventListener('click', () => open(toggle.ariaExpanded !== 'true'));
  customs.onChange(() => !panel.hidden && show());
  group.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    e.preventDefault();
    open(false);
    home();
  });
  addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !(e.target instanceof Node && group.contains(e.target))) open(false);
  });

  return {
    refresh: () => {
      if (!panel.hidden) courierLine.textContent = courier?.line() ?? '';
    },
  };
}
