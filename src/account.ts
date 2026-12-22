// The account control: a tag in the corner. It shows the address up to the @ and is named by all of it; its
// card holds the name the letters go out under, says where the password is kept, and removes the account
// on a second activation within 5 s.
import { button, dress, el, mountCard } from './parts';

const CONFIRM_MS = 5000;

export interface AccountControl {
  /** Shows the control for this account, or hides it when there is none. */
  readonly show: (account: { address: string; name: string; how: 'password' | 'google'; remembered: boolean } | null) => void;
  /** The line under "Signed in as": what the watch on the inbox is doing. Empty hides it. */
  readonly watching: (line: string) => void;
}

export interface AccountHost {
  readonly remove: () => void;
  readonly home: () => void;
  /** How many unsent letters on this computer go with the account. */
  readonly unsent: () => number;
  readonly setName: (name: string) => void;
}

export function mountAccount(group: HTMLElement, { remove, home, unsent, setName }: AccountHost): AccountControl {
  const card = mountCard(group, 'Your account', home, (shown) => !shown && resetRemove());
  const who = el('p');
  const watching = el('p', 'hint');
  watching.hidden = true;
  const kept = el('p', 'hint');
  const nameInput = Object.assign(el('input'), { type: 'text', maxLength: 100, autocomplete: 'off' });
  nameInput.addEventListener('change', () => setName(nameInput.value.trim()));
  const nameLabel = el('label', 'named-field', el('span', '', 'Your name, as your letters show it'), nameInput);
  const removeButton = button('ink', '', () => {
    if (performance.now() < confirmUntil) {
      card.open(false);
      remove();
      return;
    }
    confirmUntil = performance.now() + CONFIRM_MS;
    const n = unsent();
    const thrown = n === 0 ? '' : ` ${n === 1 ? '1 unsent letter' : `${n} unsent letters`} on this computer will be thrown away.`;
    dress(removeButton, `Remove ${address}? Your letters stay on the server.${thrown}`, 'warn');
    confirmTimer = window.setTimeout(resetRemove, CONFIRM_MS);
  });
  card.body.append(el('div', 'part', who, watching), el('div', 'part', nameLabel), el('div', 'part', kept, removeButton));

  let address = '';
  let confirmUntil = 0;
  let confirmTimer = 0;

  const resetRemove = () => {
    confirmUntil = 0;
    clearTimeout(confirmTimer);
    dress(removeButton, 'Remove this account');
  };
  resetRemove();

  return {
    watching: (line) => {
      watching.textContent = line;
      watching.hidden = line === '';
    },
    show: (account) => {
      group.hidden = account === null;
      card.open(false);
      if (!account) return;
      address = account.address;
      card.tag(address.slice(0, address.lastIndexOf('@')) || address, 'person', address);
      who.replaceChildren('Signed in as ', el('b', '', address));
      if (document.activeElement !== nameInput) nameInput.value = account.name;
      if (account.how === 'google') {
        kept.textContent = account.remembered
          ? 'Scriptorium signs in through Google. The sign-in is kept in the system keyring.'
          : 'Scriptorium signs in through Google. The sign-in is kept until you close Scriptorium.';
      } else {
        kept.textContent = account.remembered
          ? 'The password is in the system keyring.'
          : 'The password is kept until you close Scriptorium.';
      }
    },
  };
}
