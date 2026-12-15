// Draws the app icon: npm run icon
// icon.html paints it on a canvas (seeded, original) and headless Chromium screenshots it with a
// transparent ground, once for each size a desktop asks for: build/icons/16x16.png to 1024x1024.png.
// electron-builder installs the files as they are and makes no size of its own. preview.png shows
// the sizes up to 256 px on a dark and a light ground, to judge the small ones.
// Needs `chromium` on PATH, or CHROMIUM=/path/to/binary.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../build/icons');
const page = pathToFileURL(join(here, 'icon.html')).href;
const SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];

const shoot = (url, file, w, h) =>
  new Promise((done, fail) => {
    const child = spawn(process.env.CHROMIUM || 'chromium', ['--headless', '--no-sandbox', '--hide-scrollbars', '--default-background-color=00000000',
      `--screenshot=${file}`, `--window-size=${w},${h}`, '--force-device-scale-factor=1', url], { stdio: 'ignore' });
    child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`chromium exited with ${code}`))));
    child.on('error', fail);
  });

mkdirSync(out, { recursive: true });
const file = (size) => join(out, `${size}x${size}.png`);
for (const size of SIZES) await shoot(`${page}?size=${size}`, file(size), size, size);

const shown = SIZES.filter((s) => s <= 256).reverse();
const row = (ground) => `<div style="background:${ground};padding:24px;display:flex;gap:24px;align-items:flex-end">${shown.map((s) => `<img src="${pathToFileURL(file(s)).href}" width="${s}" height="${s}">`).join('')}</div>`;
const temp = mkdtempSync(join(tmpdir(), 'scriptorium-icon-'));
const sheet = join(temp, 'preview.html');
writeFileSync(sheet, `<!doctype html><body style="margin:0">${row('#1e1e2e')}${row('#e8e8e8')}</body>`);
await shoot(pathToFileURL(sheet).href, join(here, 'preview.png'), 760, 608);
rmSync(temp, { recursive: true });
console.log(`build/icons: ${SIZES.map((s) => `${s}x${s}.png`).join(', ')}. tools/icon/preview.png`);
