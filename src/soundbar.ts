// The sound control: a tag in the bottom right corner, and a card with the mute button and the volumes.
import { button, dress, el, keyCap, mountCard } from './parts';
import type { Sound, SoundSettings } from './sound';

type Volume = 'master' | 'music' | 'effects';
const SLIDERS: readonly [Volume, string][] = [
  ['master', 'Everything'],
  ['music', 'Music'],
  ['effects', 'Effects'],
];

export function mountSoundbar(group: HTMLElement, sound: Sound, home: () => void, say: (text: string) => void): void {
  const card = mountCard(group, 'Sound', home);
  const mute = button('go mute', 'Mute', () => setMuted(!sound.settings.muted), 'bell');
  keyCap(mute, 'Ctrl+Shift+M', 'Control+Shift+M');

  const sliders = new Map<Volume, HTMLInputElement>();
  const volumes = el('div', 'part');
  for (const [key, text] of SLIDERS) {
    const input = Object.assign(el('input'), { type: 'range', min: '0', max: '1', step: '0.05' });
    input.addEventListener('input', () => sound.set({ [key]: Number(input.value) }));
    volumes.append(el('label', 'volume', el('span', '', text), input));
    sliders.set(key, input);
  }
  const scratch = Object.assign(el('input'), { type: 'checkbox' });
  scratch.addEventListener('change', () => sound.set({ scratch: scratch.checked }));
  card.body.append(el('div', 'part', mute), volumes, el('div', 'part', el('label', 'choice', scratch, el('span', '', 'Quill scratch'))));

  const show = (s: SoundSettings) => {
    mute.ariaPressed = String(s.muted);
    dress(mute, 'Mute', s.muted ? 'muted' : 'bell');
    mute.title = s.muted ? 'Sound off. Ctrl+Shift+M unmutes.' : 'Sound on. Ctrl+Shift+M mutes.';
    card.tag(s.muted ? 'Sound off' : 'Sound', s.muted ? 'muted' : 'bell');
    for (const [key, input] of sliders) input.value = String(s[key]);
    scratch.checked = s.scratch;
  };
  show(sound.settings);

  const setMuted = (muted: boolean) => {
    sound.set({ muted });
    show(sound.settings);
  };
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
