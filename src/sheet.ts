// The letter of introduction: account setup on a sheet on the parchment. Its fields live for the
// whole session, so a failure goes back to them with everything the user wrote still there.
import type { AccountSummary, Discovery, MailApi, MailError, RequestId, ServerSettings, SignIn } from './shared/ipc';

/**
 * address: asks for the address. finding: discovery runs. secret: one password field. server: the
 * full server form. not-yet: an OAuth provider. connecting: sign-in runs, then back to `back`.
 * A failure is `secret` or `server` with its error shown.
 */
export type SheetState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'address'; readonly error: string | null }
  | { readonly kind: 'finding'; readonly address: string; readonly request: RequestId }
  | { readonly kind: 'secret'; readonly found: Discovery; readonly server: ServerSettings; readonly error: MailError | null }
  | { readonly kind: 'server'; readonly found: Discovery; readonly error: MailError | null }
  | { readonly kind: 'not-yet'; readonly found: Discovery }
  | { readonly kind: 'connecting'; readonly back: 'secret' | 'server'; readonly found: Discovery; readonly server: ServerSettings; readonly request: RequestId };

export interface SheetHost {
  readonly mail: MailApi;
  readonly signedIn: (account: AccountSummary) => void;
  /** The sheet was put aside: the page goes back to the draft. */
  readonly putAside: () => void;
  /** An error sentence appeared. */
  readonly failed: () => void;
  /** The sheet went on or off the page. */
  readonly rustle: () => void;
}

export interface Sheet {
  readonly state: () => SheetState;
  /** Shows the sheet at the address, or at the password for an account that needs it again. */
  readonly open: (again?: { found: Discovery; server: ServerSettings }) => void;
  readonly close: () => void;
  /** The address line, which the quill follows like the draft. */
  readonly addressLine: HTMLElement;
}

const DEFAULT_PORT = 993;
const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1);
const looksLikeAddress = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const newRequest = () => crypto.randomUUID() as RequestId;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function field(text: string, input: HTMLInputElement): HTMLLabelElement {
  return el('label', { className: 'field' }, el('span', {}, text), input);
}

export function mountSheet(root: HTMLElement, host: SheetHost): Sheet {
  // ---- the parts, made once
  const heading = el('h1', {}, 'A letter of introduction.');
  const say = el('p', { className: 'say' });
  const note = el('p', { className: 'note' });
  const addressLine = el('div', { className: 'address-line', contentEditable: 'plaintext-only', spellcheck: false });
  addressLine.setAttribute('role', 'textbox');
  addressLine.setAttribute('aria-label', 'Email address');
  addressLine.setAttribute('inputmode', 'email');
  addressLine.dataset['autofocus'] = '';

  const input = (props: Partial<HTMLInputElement>): HTMLInputElement =>
    Object.assign(document.createElement('input'), { autocomplete: 'off', spellcheck: false }, props);
  const password = input({ type: 'password' });
  const hostInput = input({ type: 'text' });
  const portInput = input({ type: 'text', inputMode: 'numeric' });
  const userInput = input({ type: 'text' });
  const tls = input({ type: 'radio', name: 'security', value: 'tls' });
  const starttls = input({ type: 'radio', name: 'security', value: 'starttls' });
  const security = el('fieldset', { className: 'security' }, el('legend', {}, 'Security'), el('label', {}, tls, 'TLS'), el('label', {}, starttls, 'STARTTLS'));
  const passwordField = field('Password', password);
  const serverFields = el('div', { className: 'server-fields' }, field('Server', hostInput), field('Port', portInput), security, field('User name', userInput));
  const fields = el('div', { className: 'fields' }, addressLine, serverFields, passwordField);

  const errorSentence = el('span');
  const errorDetail = el('small');
  const error = el('p', { className: 'error' }, errorSentence, errorDetail);
  error.setAttribute('role', 'alert');
  const actions = el('div', { className: 'actions' });
  const form = el('form', {}, fields, error, actions);
  form.noValidate = true;
  root.append(heading, say, note, form);

  let state: SheetState = { kind: 'closed' };

  const button = (text: string, run: () => void, primary = false) => {
    const b = el('button', { type: primary ? 'submit' : 'button', textContent: text });
    if (!primary) b.addEventListener('click', run);
    return b;
  };
  let submit: (() => void) | null = null;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit?.();
  });

  const showError = (sentence: string | null, detail?: string) => {
    error.hidden = sentence === null;
    errorSentence.textContent = sentence ?? '';
    errorDetail.textContent = detail ? `The server said: ${detail.slice(0, 200)}` : '';
    errorDetail.hidden = !detail;
  };

  const showNote = (signIn: SignIn | null) => {
    note.replaceChildren();
    note.hidden = !signIn || signIn.how === 'password';
    if (!signIn || signIn.how === 'password') return;
    note.append(signIn.note);
    if (signIn.how === 'app-password') {
      const link = el('a', { href: signIn.helpUrl, textContent: `Make an app password for ${signIn.provider}` });
      link.addEventListener('click', (e) => {
        e.preventDefault();
        void host.mail.openLink(link.href);
      });
      note.append(' ', link, '.');
    }
  };

  /** Show exactly the parts a state needs; each part keeps its contents. */
  const render = () => {
    const s = state;
    say.textContent = '';
    showNote(null);
    showError(null);
    addressLine.hidden = s.kind !== 'address';
    serverFields.hidden = s.kind !== 'server';
    passwordField.hidden = s.kind !== 'secret' && s.kind !== 'server';
    for (const f of [addressLine, password, hostInput]) delete f.dataset['autofocus'];
    actions.replaceChildren();
    submit = null;

    switch (s.kind) {
      case 'closed':
        return;
      case 'address':
        say.textContent = 'To receive your letters here, write your email address.';
        addressLine.dataset['autofocus'] = '';
        if (s.error) showError(s.error);
        submit = continueToServer;
        actions.append(button('Continue', continueToServer, true), button('Not now', putAside));
        break;
      case 'finding':
        say.textContent = `Looking for the mail server of ${domainOf(s.address)}.`;
        actions.append(button('Stop', stop));
        break;
      case 'secret':
        if (s.found.signIn.how === 'app-password') showNote(s.found.signIn);
        else say.textContent = `Write the password for ${s.found.address}.`;
        password.dataset['autofocus'] = '';
        if (s.error) showError(s.error.sentence, s.error.detail);
        submit = signIn;
        actions.append(button('Sign in', signIn, true), button('Use another address', restart));
        break;
      case 'server':
        if (s.found.signIn.how === 'bridge') showNote(s.found.signIn);
        else say.textContent = `Scriptorium could not find the mail server for ${domainOf(s.found.address)}. Write its details.`;
        hostInput.dataset['autofocus'] = '';
        if (s.error) showError(s.error.sentence, s.error.detail);
        submit = signIn;
        actions.append(button('Sign in', signIn, true), button('Use another address', restart));
        break;
      case 'not-yet':
        showNote(s.found.signIn);
        actions.append(button('Use another address', restart), button('Not now', putAside));
        break;
      case 'connecting':
        say.textContent = `Signing in to ${s.server.host}.`;
        actions.append(button('Stop', stop));
        break;
    }
  };

  const go = (next: SheetState) => {
    state = next;
    render();
    const focus = root.querySelector<HTMLElement>('[data-autofocus]:not([hidden])');
    if (focus && !focus.closest('[hidden]')) focus.focus();
    else actions.querySelector('button')?.focus();
  };

  const fillServer = (server: ServerSettings | null, address: string) => {
    hostInput.value = server?.host ?? '';
    portInput.value = String(server?.port ?? DEFAULT_PORT);
    (server?.security === 'starttls' ? starttls : tls).checked = true;
    userInput.value = server?.username ?? address;
  };

  /** Where a discovery leads: the password alone when the server is known, else the form. */
  const after = (found: Discovery, error: MailError | null = null): SheetState => {
    if (found.signIn.how === 'not-yet') return { kind: 'not-yet', found };
    if (found.server && found.signIn.how !== 'bridge') return { kind: 'secret', found, server: found.server, error };
    fillServer(found.server, found.address);
    return { kind: 'server', found, error };
  };

  function continueToServer() {
    const address = (addressLine.textContent ?? '').trim();
    if (!looksLikeAddress(address)) {
      go({ kind: 'address', error: 'Write a whole email address, like name@example.com.' });
      return;
    }
    const request = newRequest();
    go({ kind: 'finding', address, request });
    void host.mail.discover(address, request).then((result) => {
      if (state.kind !== 'finding' || state.request !== request) return; // stopped, or replaced
      if (result.ok) go(after(result.value));
      else if (result.error.kind !== 'cancelled') {
        host.failed();
        go({ kind: 'address', error: result.error.sentence });
      }
    });
  }

  function readServer(): ServerSettings | string {
    const port = Number(portInput.value.trim());
    const hostName = hostInput.value.trim();
    if (!hostName) return 'Write the name of the mail server.';
    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'The port is a number from 1 to 65535.';
    return { host: hostName, port, security: starttls.checked ? 'starttls' : 'tls', username: userInput.value.trim() || hostName };
  }

  function signIn() {
    if (state.kind !== 'secret' && state.kind !== 'server') return;
    const { found } = state;
    const back = state.kind;
    const server = state.kind === 'secret' ? state.server : readServer();
    if (typeof server === 'string') {
      showError(server);
      return;
    }
    if (password.value === '') {
      showError('Write the password.');
      password.focus();
      return;
    }
    const request = newRequest();
    go({ kind: 'connecting', back, found, server, request });
    void host.mail.signIn({ address: found.address, password: password.value, server }, request).then((result) => {
      if (state.kind !== 'connecting' || state.request !== request) return;
      if (result.ok) {
        password.value = '';
        state = { kind: 'closed' };
        render();
        host.signedIn(result.value);
        return;
      }
      if (result.error.kind === 'cancelled') return;
      host.failed();
      go(back === 'secret' ? { kind: 'secret', found, server, error: result.error } : { kind: 'server', found, error: result.error });
    });
  }

  /** Stop: back to the fields at once, with no sentence. The cancelled call resolves quietly later. */
  function stop() {
    if (state.kind === 'finding') {
      void host.mail.cancel(state.request);
      go({ kind: 'address', error: null });
    } else if (state.kind === 'connecting') {
      void host.mail.cancel(state.request);
      const { back, found, server } = state;
      go(back === 'secret' ? { kind: 'secret', found, server, error: null } : { kind: 'server', found, error: null });
    }
  }

  function restart() {
    stop();
    go({ kind: 'address', error: null });
  }

  function putAside() {
    stop();
    password.value = '';
    state = { kind: 'closed' };
    render();
    host.putAside();
    host.rustle();
  }

  addressLine.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // one line: Enter continues and never makes a new line
    continueToServer();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || state.kind === 'closed') return;
    e.preventDefault();
    putAside();
  });

  return {
    state: () => state,
    addressLine,
    open: (again) => {
      const wasClosed = state.kind === 'closed';
      go(again ? after({ ...again.found, server: again.server }) : { kind: 'address', error: null });
      if (again) fillServer(again.server, again.found.address);
      if (wasClosed) host.rustle();
    },
    close: () => {
      stop();
      password.value = '';
      state = { kind: 'closed' };
      render();
    },
  };
}
