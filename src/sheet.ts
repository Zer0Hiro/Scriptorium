// The letter of introduction: account setup on a sheet on the parchment. Its fields live for the
// whole session, so a failure goes back to them with everything the user wrote still there.
import { icon } from './icons';
import { dress } from './parts';
import type { AccountSummary, Discovery, MailApi, MailError, OutgoingServer, RequestId, ServerSettings, SignIn } from './shared/ipc';

/**
 * address: asks for the address. finding: discovery runs. secret: one password field, or for a
 * provider that signs in through the browser, that way first (`way`). server: the full server form.
 * not-yet: a provider Scriptorium cannot sign in to. connecting: a password sign-in runs, then back to
 * `back`. browser: a browser sign-in runs. A failure is `secret` or `server` with its error shown.
 */
export type SheetState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'address'; readonly error: string | null }
  | { readonly kind: 'finding'; readonly address: string; readonly request: RequestId }
  | { readonly kind: 'secret'; readonly found: Discovery; readonly server: ServerSettings; readonly way: Way; readonly error: MailError | null }
  | { readonly kind: 'server'; readonly found: Discovery; readonly error: MailError | null }
  | { readonly kind: 'not-yet'; readonly found: Discovery }
  | { readonly kind: 'connecting'; readonly back: 'secret' | 'server'; readonly found: Discovery; readonly server: ServerSettings; readonly request: RequestId }
  | { readonly kind: 'browser'; readonly found: Discovery; readonly server: ServerSettings; readonly request: RequestId }
  | { readonly kind: 'outgoing'; readonly account: AccountSummary; readonly error: MailError | null }
  | { readonly kind: 'saving-outgoing'; readonly account: AccountSummary; readonly request: RequestId };

/** For a provider that offers both: the browser, or its app password. */
type Way = 'browser' | 'password';
type OAuthSignIn = Extract<SignIn, { how: 'oauth' }>;

export interface SheetHost {
  readonly mail: MailApi;
  readonly signedIn: (account: AccountSummary) => void;
  /** The sheet was put aside: the page goes back to the draft. */
  readonly putAside: () => void;
  /** An error sentence appeared. */
  readonly failed: () => void;
  /** The sheet went on or off the page. */
  readonly rustle: () => void;
  /** The outgoing server was saved. */
  readonly outgoingSaved: () => void;
}

export interface Sheet {
  readonly state: () => SheetState;
  /** Shows the sheet at the address, or at the sign-in of an account that needs it again, with why. */
  readonly open: (again?: { found: Discovery; server: ServerSettings; error?: MailError }) => void;
  readonly close: () => void;
  /** Asks for the outgoing server of a signed-in account, with a suggestion filled in. */
  readonly openOutgoing: (account: AccountSummary, suggestion: OutgoingServer | null, error?: MailError) => void;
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
  const fine = el('p', { className: 'fine' }); // the small print of Google's testing mode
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
  const passwordLabel = passwordField.querySelector('span')!;
  const userField = field('User name', userInput);
  const serverFields = el('div', { className: 'server-fields' }, field('Server', hostInput), field('Port', portInput), security, userField);
  const fields = el('div', { className: 'fields' }, addressLine, serverFields, passwordField);

  const errorSentence = el('span');
  const errorDetail = el('small');
  const error = el('p', { className: 'error' }, icon('warn'), el('span', {}, errorSentence, errorDetail));
  error.setAttribute('role', 'alert');
  const actions = el('div', { className: 'actions' });
  const form = el('form', {}, fields, error, actions);
  form.noValidate = true;
  root.append(heading, say, note, fine, form);

  let state: SheetState = { kind: 'closed' };

  const button = (text: string, run: () => void, primary = false) => {
    const b = el('button', { type: primary ? 'submit' : 'button', className: primary ? 'go' : 'ink' });
    dress(b, text);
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

  const showNote = (signIn: Exclude<SignIn, OAuthSignIn> | null) => {
    note.replaceChildren();
    note.hidden = !signIn || signIn.how === 'password';
    if (!signIn || signIn.how === 'password') return;
    note.append(signIn.note);
    if (signIn.how === 'app-password') {
      const link = el('a', { href: signIn.helpUrl, className: 'ink' }, icon('link'), `Make an app password for ${signIn.provider}`);
      link.addEventListener('click', (e) => {
        e.preventDefault();
        void host.mail.openLink(link.href);
      });
      note.append(link);
    }
  };

  /** Show exactly the parts a state needs; each part keeps its contents. */
  const render = () => {
    const s = state;
    say.textContent = '';
    fine.textContent = '';
    fine.hidden = true;
    showNote(null);
    showError(null);
    addressLine.hidden = s.kind !== 'address';
    serverFields.hidden = s.kind !== 'server' && s.kind !== 'outgoing';
    userField.hidden = s.kind === 'outgoing'; // the account's own user name and password
    passwordField.hidden = !(s.kind === 'secret' && s.way === 'password') && s.kind !== 'server';
    passwordLabel.textContent = 'Password';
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
      case 'secret': {
        const { signIn: how } = s.found;
        if (s.error) showError(s.error.sentence, s.error.detail);
        if (how.how === 'oauth' && s.way === 'browser') {
          say.textContent = `${how.otherwise.provider} signs in through your browser.`;
          if (how.testing) small("Scriptorium is in Google's testing mode. Only the Google accounts on its test list can sign in, and Google asks again every 7 days.");
          submit = signInWithBrowser;
          actions.append(
            button(`Sign in with ${how.name}`, signInWithBrowser, true),
            button('Use an app password instead', () => go({ ...s, way: 'password', error: null })),
            button('Use another address', restart),
          );
          break;
        }
        if (how.how === 'oauth') showNote(how.otherwise);
        else if (how.how === 'app-password') showNote(how);
        else say.textContent = `Write the password for ${s.found.address}.`;
        if (how.how !== 'password') passwordLabel.textContent = `App password for ${s.found.address}`;
        password.dataset['autofocus'] = '';
        submit = signIn;
        actions.append(button('Sign in', signIn, true));
        if (how.how === 'oauth') actions.append(button(`Sign in with ${how.name} instead`, () => go({ ...s, way: 'browser', error: null })));
        actions.append(button('Use another address', restart));
        break;
      }
      case 'server':
        if (s.found.signIn.how === 'bridge') showNote(s.found.signIn);
        else say.textContent = `Scriptorium could not find the mail server for ${domainOf(s.found.address)}. Write its details.`;
        hostInput.dataset['autofocus'] = '';
        if (s.error) showError(s.error.sentence, s.error.detail);
        submit = signIn;
        actions.append(button('Sign in', signIn, true), button('Use another address', restart));
        break;
      case 'not-yet':
        if (s.found.signIn.how === 'not-yet') showNote(s.found.signIn);
        actions.append(button('Use another address', restart), button('Not now', putAside));
        break;
      case 'outgoing':
        say.textContent = `To send letters, Scriptorium needs the outgoing mail server of ${domainOf(s.account.address)}.`;
        hostInput.dataset['autofocus'] = '';
        if (s.error) showError(s.error.sentence, s.error.detail);
        submit = saveOutgoing;
        actions.append(button('Save', saveOutgoing, true), button('Not now', putAside));
        break;
      case 'saving-outgoing':
        say.textContent = `Signing in to ${hostInput.value.trim()}.`;
        actions.append(button('Stop', stop));
        break;
      case 'connecting':
        say.textContent = `Signing in to ${s.server.host}.`;
        actions.append(button('Stop', stop));
        break;
      case 'browser': {
        const how = s.found.signIn;
        say.textContent = 'Your browser has opened. Sign in with Google there, then come back to the desk.';
        if (how.how === 'oauth' && how.testing) {
          small(
            'Google will say that it has not verified this app. Choose Continue. If Google says that access is blocked, this Google account is not on the test list: choose Stop and use an app password.',
          );
        }
        const request = s.request;
        actions.append(button('Open the browser again', () => void host.mail.reopenBrowser(request)), button('Stop', stop));
        break;
      }
    }
  };

  function small(text: string) {
    fine.textContent = text;
    fine.hidden = false;
  }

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
    if (found.server && found.signIn.how !== 'bridge') {
      return { kind: 'secret', found, server: found.server, way: found.signIn.how === 'oauth' ? 'browser' : 'password', error };
    }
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
    const way = state.kind === 'secret' ? state.way : 'password';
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
      go(back === 'secret' ? { kind: 'secret', found, server, way, error: result.error } : { kind: 'server', found, error: result.error });
    });
  }

  /** The browser way: the sheet waits in `browser` until main has the sign-in and the folders. */
  function signInWithBrowser() {
    if (state.kind !== 'secret') return;
    const { found, server } = state;
    const request = newRequest();
    go({ kind: 'browser', found, server, request });
    void host.mail.signInWithBrowser({ address: found.address, server }, request).then((result) => {
      if (state.kind !== 'browser' || state.request !== request) return;
      if (result.ok) {
        state = { kind: 'closed' };
        render();
        host.signedIn(result.value);
        return;
      }
      if (result.error.kind === 'cancelled') return;
      host.failed();
      go({ kind: 'secret', found, server, way: 'browser', error: result.error });
    });
  }

  function saveOutgoing() {
    if (state.kind !== 'outgoing') return;
    const { account } = state;
    const server = readServer();
    if (typeof server === 'string') {
      showError(server);
      return;
    }
    const request = newRequest();
    go({ kind: 'saving-outgoing', account, request });
    void host.mail.saveOutgoing(account.id, { host: server.host, port: server.port, security: server.security }, request).then((result) => {
      if (state.kind !== 'saving-outgoing' || state.request !== request) return;
      if (result.ok) {
        state = { kind: 'closed' };
        render();
        host.putAside();
        host.outgoingSaved();
        return;
      }
      if (result.error.kind === 'cancelled') return;
      host.failed();
      go({ kind: 'outgoing', account, error: result.error }); // the fields keep what was typed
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
      go(back === 'secret' ? { kind: 'secret', found, server, way: 'password', error: null } : { kind: 'server', found, error: null });
    } else if (state.kind === 'browser') {
      void host.mail.cancel(state.request);
      go({ kind: 'secret', found: state.found, server: state.server, way: 'browser', error: null });
    } else if (state.kind === 'saving-outgoing') {
      void host.mail.cancel(state.request);
      go({ kind: 'outgoing', account: state.account, error: null });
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
    if (state.kind === 'browser') stop(); // Escape is the browser wait's "Stop"
    else putAside();
  });

  return {
    state: () => state,
    addressLine,
    open: (again) => {
      const wasClosed = state.kind === 'closed';
      go(again ? after({ ...again.found, server: again.server }, again.error ?? null) : { kind: 'address', error: null });
      if (again) fillServer(again.server, again.found.address);
      if (wasClosed) host.rustle();
    },
    openOutgoing: (account, suggestion, error) => {
      const wasClosed = state.kind === 'closed';
      hostInput.value = suggestion?.host ?? '';
      portInput.value = String(suggestion?.port ?? 465);
      (suggestion?.security === 'starttls' ? starttls : tls).checked = true;
      go({ kind: 'outgoing', account, error: error ?? null });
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
