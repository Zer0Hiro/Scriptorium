// The sound control: plain DOM in the bottom right corner. A mute button and a panel of volumes.
import type { Sound, SoundSettings } from './sound';

const BELL = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3.2v1.6M6.2 16.5c1-1.4 1.5-3.2 1.5-5.4 0-3.4 1.8-5.5 4.3-5.5s4.3 2.1 4.3 5.5c0 2.2.5 4 1.5 5.4z"/>
  <path d="M10.6 19.2a1.5 1.5 0 0 0 2.8 0"/>
  <path class="slash" d="M4.5 4.5l15 15"/>
</svg>`;

type Volume = 'master' | 'music' | 'effects';
const SLIDERS: readonly [Volume, string][] = [
  ['master', 'Everything'],
  ['music', 'Music'],
  ['effects', 'Effects'],
];

export function mountSoundbar(group: HTMLElement, sound: Sound, home: () => void, say: (text: string) => void): void {
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'corner-button mute';
  mute.innerHTML = `${BELL}<span>Sound</span>`; // our own constant markup, no outside text

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'corner-button';
  toggle.textContent = 'Volumes';
  toggle.ariaExpanded = 'false';

  const panel = document.createElement('div');
  panel.className = 'corner-panel';
  panel.id = 'sound-panel';
  panel.hidden = true;
  toggle.setAttribute('aria-controls', panel.id);

  const sliders = new Map<Volume, HTMLInputElement>();
  for (const [key, text] of SLIDERS) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '1';
    input.step = '0.05';
    input.addEventListener('input', () => sound.set({ [key]: Number(input.value) }));
    label.append(text, input);
    panel.append(label);
    sliders.set(key, input);
  }
  const scratchLabel = document.createElement('label');
  scratchLabel.className = 'check';
  const scratch = document.createElement('input');
  scratch.type = 'checkbox';
  scratch.addEventListener('change', () => sound.set({ scratch: scratch.checked }));
  scratchLabel.append(scratch, 'Quill scratch');
  panel.append(scratchLabel);

  group.append(panel, mute, toggle);

  const show = (s: SoundSettings) => {
    mute.ariaPressed = String(s.muted);
    mute.classList.toggle('muted', s.muted);
    mute.title = s.muted ? 'Sound off. Ctrl+Shift+M unmutes.' : 'Sound on. Ctrl+Shift+M mutes.';
    for (const [key, input] of sliders) input.value = String(s[key]);
    scratch.checked = s.scratch;
  };
  show(sound.settings);

  const setMuted = (muted: boolean) => {
    sound.set({ muted });
    show(sound.settings);
  };
  mute.addEventListener('click', () => setMuted(!sound.settings.muted));

  const open = (shown: boolean) => {
    panel.hidden = !shown;
    toggle.ariaExpanded = String(shown);
  };
  toggle.addEventListener('click', () => open(toggle.ariaExpanded !== 'true'));
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    open(false);
    home();
  });
  toggle.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) {
      open(false);
      home();
    }
  });
  addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !(e.target instanceof Node && group.contains(e.target))) open(false);
  });

  // from anywhere, the editor included; by key position, so it works on any layout
  addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey && e.shiftKey && e.code === 'KeyM')) return;
      e.preventDefault();
      setMuted(!sound.settings.muted);
      say(sound.settings.muted ? 'Sound off.' : 'Sound on.');
    },
    true,
  );
}
