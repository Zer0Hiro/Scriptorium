// The account control: plain DOM beside the sound control. Its label is the address; its panel
// holds the name the letters go out under, says where the password is kept, and removes the account
// on a second activation within 5 s.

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
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'corner-button';
  toggle.ariaExpanded = 'false';

  const panel = document.createElement('div');
  panel.className = 'corner-panel';
  panel.id = 'account-panel';
  panel.hidden = true;
  toggle.setAttribute('aria-controls', panel.id);
  const who = document.createElement('p');
  const watching = document.createElement('p');
  watching.hidden = true;
  const kept = document.createElement('p');
  const nameInput = Object.assign(document.createElement('input'), { type: 'text', maxLength: 100, autocomplete: 'off' });
  const nameLabel = document.createElement('label');
  nameLabel.className = 'field';
  const nameText = document.createElement('span');
  nameText.textContent = 'Your name, as your letters show it';
  nameLabel.append(nameText, nameInput);
  nameInput.addEventListener('change', () => setName(nameInput.value.trim()));
  const removeButton = document.createElement('button');
  removeButton.type = 'button';
  removeButton.className = 'corner-button';
  panel.append(who, watching, nameLabel, kept, removeButton);
  group.append(panel, toggle);

  let address = '';
  let confirmUntil = 0;
  let confirmTimer = 0;

  const resetRemove = () => {
    confirmUntil = 0;
    clearTimeout(confirmTimer);
    removeButton.textContent = 'Remove this account';
  };
  const open = (shown: boolean) => {
    panel.hidden = !shown;
    toggle.ariaExpanded = String(shown);
    if (!shown) resetRemove();
  };

  toggle.addEventListener('click', () => open(toggle.ariaExpanded !== 'true'));
  removeButton.addEventListener('click', () => {
    if (performance.now() < confirmUntil) {
      open(false);
      remove();
      return;
    }
    confirmUntil = performance.now() + CONFIRM_MS;
    const n = unsent();
    const thrown = n === 0 ? '' : ` ${n === 1 ? '1 unsent letter' : `${n} unsent letters`} on this computer will be thrown away.`;
    removeButton.textContent = `Remove ${address}? Your letters stay on the server.${thrown}`;
    confirmTimer = window.setTimeout(resetRemove, CONFIRM_MS);
  });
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
    watching: (line) => {
      watching.textContent = line;
      watching.hidden = line === '';
    },
    show: (account) => {
      group.hidden = account === null;
      open(false);
      if (!account) return;
      address = account.address;
      toggle.textContent = account.address;
      who.textContent = `Signed in as ${account.address}`;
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
