// Renders the sample sheet for pictures in letters, and writes the test pictures the mail fixtures use.
//   node tools/picture-samples/generate.mjs
// Writes source/*.{jpg,png,webp,gif} (the test pictures) and out/*.png (what to look at).
// Needs `chromium` on PATH (or CHROMIUM=/path) and, for the animated GIF, `magick` (ImageMagick).
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
mkdirSync(path.join(HERE, 'source'), { recursive: true });
mkdirSync(path.join(HERE, 'out'), { recursive: true });

let held = null; // samples.html's <img src="/hold">: keeps the load event, and so the screenshot, waiting
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/hold') return void (held = res);
  if (url.pathname === '/done') {
    held?.writeHead(204).end();
    held = null;
    return res.writeHead(204).end();
  }
  if (req.method === 'POST' && url.pathname.startsWith('/save/')) {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      writeFileSync(path.join(HERE, 'source', path.basename(url.pathname)), Buffer.concat(chunks));
      res.writeHead(204).end();
    });
    return;
  }
  const file = path.resolve(ROOT, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT + path.sep) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tools/picture-samples/samples.html`;

/** Runs headless Chromium on one view. Returns what the page logged. */
function chromium(query, shot, size = '1920,1080') {
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--enable-logging=stderr',
    `--window-size=${size}`, `--screenshot=${shot ? path.join(HERE, 'out', shot) : path.join(tmpdir(), 'scriptorium-picture-samples.png')}`, `${base}?${query}`];
  return new Promise((resolve) => {
    const child = spawn(process.env.CHROMIUM || 'chromium', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    child.stderr.on('data', (d) => (log += d));
    child.on('exit', () => resolve(log));
  });
}
const logged = (log, tag) => log.match(new RegExp(`"${tag} ([^"]*)"`))?.[1] ?? '';

const saved = await chromium("view=save");
if (!saved.includes("SAVED")) console.warn("the save view did not finish:", saved.split("\n").filter((l) => l.includes("CONSOLE")).join("\n"));
// two frames of the landscape, the second mirrored: an animated GIF for the fixtures
const src = (n) => path.join(HERE, 'source', n);
const gif = spawnSync('magick', [src('landscape.jpg'), '-resize', '400x', '(', '+clone', '-flop', ')', '-set', 'delay', '50', '-loop', '0', src('animated.gif')]);
if (gif.status !== 0) console.warn('magick did not write animated.gif:', String(gif.stderr));

const probe = await chromium('view=sheet');
const size = logged(probe, 'SIZE').replace('x', ',');
console.log('print times:', logged(probe, 'TIMES'));
await chromium('view=sheet', 'sheet.png', size);
const shots = [
  ['desk-plate.png', 'view=desk&t=plate'],
  ['desk-plate-chart-night.png', 'view=desk&t=plate&pics=chart,night&scroll=330'],
  ['desk-halftone.png', 'view=desk&t=halftone'],
  ['desk-duotone.png', 'view=desk&t=duotone'],
  ['desk-css-filter.png', 'view=desk&t=css'],
  ['desk-original-view.png', 'view=original&pics=portrait,landscape'],
];
for (const [file, query] of shots) await chromium(query, file);
server.close();
console.log('wrote', path.join(HERE, 'out'));
