import { app, BrowserWindow, ipcMain, Menu, net, powerMonitor, protocol, session } from 'electron';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEV_BLOCKED, DEV_DROP, DEV_FLAG, DEV_HIDE, DEV_PICK, DEV_REMOTE_FETCHES } from '../shared/ipc.ts';
import { registerMailHandlers, type MailHandlers } from './handlers.ts';
import { kicksFor, type Reading } from './tick.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The built renderer, served as app://bundle/. */
const ROOT = path.resolve(HERE, '../dist');
// An installed app never runs in dev mode, whatever its environment says: the dev hooks, F12 and
// the mock sign-in rows exist only for runs from the source.
const DEV_URL = app.isPackaged ? undefined : process.env['VITE_DEV_SERVER_URL'];
const PAGE_ORIGINS = ['app://bundle/', ...(DEV_URL ? [new URL(DEV_URL).origin + '/'] : [])];

const userData = process.env['SCRIPTORIUM_USER_DATA'];
if (userData) app.setPath('userData', userData);
// A run from the source never opens the installed app's profile: a dev build with a new file
// format must not touch the owner's real accounts and papers.
else if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Scriptorium-dev'));
// where saved attachments go; the checks point it at a folder of their own
const downloads = process.env['SCRIPTORIUM_DOWNLOADS'];
if (downloads) app.setPath('downloads', downloads);

// The Google client ID and secret, until Google has verified the app. A missing file is not an error.
// From the source they are in .env.local; an installed app reads them from its profile, since the
// archive holds no .env file.
try {
  process.loadEnvFile(
    app.isPackaged
      ? path.join(app.getPath('userData'), 'google-client.env')
      : path.join(app.getAppPath(), '.env.local'),
  );
} catch {
  // no file: Gmail offers the app password alone
}

// Chromium picks the keyring from the desktop's name and does not know Hyprland and its kin,
// so it falls back to a hard-coded key. Ask for the Secret Service unless the user chose a store.
const KNOWN_DESKTOPS = /GNOME|KDE|Unity|XFCE|Cinnamon|Deepin|Pantheon|UKUI/i;
if (
  process.platform === 'linux' &&
  !app.commandLine.hasSwitch('password-store') &&
  !KNOWN_DESKTOPS.test(process.env['XDG_CURRENT_DESKTOP'] ?? '')
) {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
}

app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start, (err: unknown) => {
    console.error(err);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
}

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self'",
  "connect-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ogg': 'audio/ogg',
  '.svg': 'image/svg+xml',
};

function headersFor(file: string): Record<string, string> {
  const ext = path.extname(file).toLowerCase();
  const headers: Record<string, string> = { 'content-type': TYPES[ext] ?? 'application/octet-stream' };
  if (ext === '.html') headers['content-security-policy'] = CSP;
  return headers;
}

function serveBundle(): void {
  protocol.handle('app', async (request) => {
    const { host, pathname } = new URL(request.url);
    if (host !== 'bundle') return new Response('bad host', { status: 404 });
    let rel: string;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return new Response('bad path', { status: 400 });
    }
    const file = path.resolve(ROOT, '.' + rel);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('forbidden', { status: 403 });
    try {
      return new Response(await readFile(file), { headers: headersFor(file) });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

/**
 * Nothing leaves the app but IMAP, discovery, and the remote pictures the user asked for in the open
 * letter, which all run in main and never pass through here.
 */
function filterRequests(): () => number {
  const allowed = ['app://bundle/', 'devtools://'];
  if (DEV_URL) {
    const dev = new URL(DEV_URL);
    allowed.push(`${dev.protocol}//${dev.host}/`, `ws://${dev.host}/`);
  }
  let blocked = 0;
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const ok = allowed.some((prefix) => details.url.startsWith(prefix));
    if (!ok) {
      blocked++;
      console.warn(`blocked a request to ${originOf(details.url)}`);
    }
    callback({ cancel: !ok });
  });
  return () => blocked;
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'an unreadable address';
  }
}

/** True when the IPC call comes from our own page. */
export function fromOurPage(frameUrl: string | undefined): boolean {
  return frameUrl !== undefined && PAGE_ORIGINS.some((origin) => frameUrl.startsWith(origin));
}

function lockDown(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (e) => e.preventDefault());
    contents.on('will-redirect', (e) => e.preventDefault());
    contents.on('will-attach-webview', (e) => e.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#050302',
    show: false,
    title: 'Scriptorium',
    webPreferences: {
      preload: path.join(HERE, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
      additionalArguments: DEV_URL ? [DEV_FLAG] : [],
    },
  });
  win.once('ready-to-show', () => win.show());
  if (DEV_URL) {
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
    });
    void win.loadURL(DEV_URL);
  } else {
    void win.loadURL('app://bundle/index.html');
  }
  return win;
}

function start(): void {
  Menu.setApplicationMenu(null);
  serveBundle();
  lockDown();
  const blocked = filterRequests();
  session.defaultSession.setSpellCheckerLanguages(['en-US', 'he', 'ru']);
  const mail = registerMailHandlers({ fromOurPage, dev: DEV_URL !== undefined });
  if (DEV_URL) {
    ipcMain.handle(DEV_BLOCKED, (e) => (fromOurPage(e.senderFrame?.url) ? blocked() : 0));
    ipcMain.handle(DEV_REMOTE_FETCHES, (e) => (fromOurPage(e.senderFrame?.url) ? mail.remoteFetches() : 0));
    ipcMain.handle(DEV_PICK, (e, paths: unknown) => {
      if (fromOurPage(e.senderFrame?.url) && Array.isArray(paths) && paths.every((p) => typeof p === 'string')) mail.pick(paths as string[]);
    });
  }

  const win = createWindow();
  watchTheMachine(mail);
  if (DEV_URL) {
    // Hyprland has no minimise: the checks hide the window this way
    ipcMain.handle(DEV_HIDE, (e, seconds: unknown) => {
      if (!fromOurPage(e.senderFrame?.url) || typeof seconds !== 'number' || !(seconds > 0 && seconds <= 3600)) return;
      win.hide();
      setTimeout(() => win.show(), seconds * 1000);
    });
    // the checks cannot drag from a file manager: the debugger drops the files on the middle of the window
    ipcMain.handle(DEV_DROP, async (e, paths: unknown) => {
      if (!fromOurPage(e.senderFrame?.url) || !Array.isArray(paths) || !paths.every((p) => typeof p === 'string')) return;
      const debug = win.webContents.debugger;
      debug.attach('1.3');
      try {
        const [width, height] = win.getContentSize();
        const at = { x: Math.round(width! / 2), y: Math.round(height! / 2), data: { items: [], files: paths, dragOperationsMask: 1 }, modifiers: 0 };
        for (const type of ['dragEnter', 'dragOver', 'drop']) await debug.sendCommand('Input.dispatchDragEvent', { type, ...at });
      } finally {
        debug.detach();
      }
    });
  }
  // tools/dev.mjs asks for a reload when the preload is rebuilt
  process.on('message', (message) => {
    if (message === 'reload') win.webContents.reloadIgnoringCache();
  });
}

const TICK_MS = 15_000;
/** powerMonitor's resume comes before the network is back: give it a moment. */
const RESUME_DELAY_MS = 2_000;

/** The addresses of the network interfaces that are not the loopback, in a fixed order. */
function addresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => !a.internal)
    .map((a) => a.address)
    .sort();
}

/**
 * Tells the watches about a sleep, a wake and the network. powerMonitor may stay silent on some
 * desktops, so a 15 s tick also looks for a jump of the clock, the network coming back and a change of
 * addresses. Both roads end in the same catch-up.
 */
function watchTheMachine(mail: MailHandlers): void {
  powerMonitor.on('suspend', () => {
    console.log('power: suspend');
    mail.sleep();
  });
  powerMonitor.on('resume', () => {
    console.log('power: resume');
    setTimeout(() => mail.kick('resume'), RESUME_DELAY_MS);
  });
  const read = (): Reading => ({ wall: Date.now(), online: net.isOnline(), addresses: addresses() });
  let last = read();
  setInterval(() => {
    const now = read();
    if (now.online) mail.wakeOffline();
    for (const kick of kicksFor(last, now)) {
      console.log(`tick: ${kick}`);
      mail.kick(kick);
      if (kick === 'online') mail.wakeUnwatched();
    }
    last = now;
  }, TICK_MS).unref();
}
