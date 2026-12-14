// The account control: plain DOM beside the sound control. Its label is the address; its panel
// says where the password is kept and removes the account on a second activation within 5 s.

const CONFIRM_MS = 5000;

export interface AccountControl {
  /** Shows the control for this account, or hides it when there is none. */
  readonly show: (account: { address: string; how: 'password' | 'google'; remembered: boolean } | null) => void;
}

export function mountAccount(group: HTMLElement, remove: () => void, home: () => void): AccountControl {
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
  const kept = document.createElement('p');
  const removeButton = document.createElement('button');
  removeButton.type = 'button';
  removeButton.className = 'corner-button';
  panel.append(who, kept, removeButton);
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
    removeButton.textContent = `Remove ${address}? Your letters stay on the server.`;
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
    show: (account) => {
      group.hidden = account === null;
      open(false);
      if (!account) return;
      address = account.address;
      toggle.textContent = account.address;
      who.textContent = `Signed in as ${account.address}`;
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
