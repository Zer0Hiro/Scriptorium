import { app, BrowserWindow, ipcMain, Menu, protocol, session } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEV_BLOCKED, DEV_FLAG, DEV_REMOTE_FETCHES } from '../shared/ipc.ts';
import { registerMailHandlers } from './handlers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The built renderer, served as app://bundle/. */
const ROOT = path.resolve(HERE, '../dist');
const DEV_URL = process.env['VITE_DEV_SERVER_URL'];
const PAGE_ORIGINS = ['app://bundle/', ...(DEV_URL ? [new URL(DEV_URL).origin + '/'] : [])];

// The Google client ID and secret, until Google has verified the app. A missing file is not an error.
try {
  process.loadEnvFile(path.join(app.getAppPath(), '.env.local'));
} catch {
  // no .env.local: Gmail offers the app password alone
}

const userData = process.env['SCRIPTORIUM_USER_DATA'];
if (userData) app.setPath('userData', userData);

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
  }

  const win = createWindow();
  // tools/dev.mjs asks for a reload when the preload is rebuilt
  process.on('message', (message) => {
    if (message === 'reload') win.webContents.reloadIgnoringCache();
  });
}
