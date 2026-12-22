// Regenerates the placeholder art: npm run art
// 1. build.html (headless Chromium) builds the models and posts back public/models/*.glb and
//    public/textures/*.png.
// 2. preview.html loads those files into the app's own scene and is screenshotted: preview.png (the desk at rest) and
//    preview-active.png (every interactive object in its active state), and preview-knock.png (a letter
//    on its way in under the door light), preview-sorts.png (letters, leaflets and a ribboned letter in the
//    pile), preview-keep.png (a letter in the open coffer and one leaning on the brazier) and preview-spill.png (the
//    cup on its side and the tea run over the page).
// Options: --only=a,b rebuilds a subset; --no-build skips step 1; --shot=name:query:WxH adds or
// replaces a screenshot (preview-name.png); --gpu uses the real GPU, e.g. --gpu --shot=bench:bench=200. Needs `chromium` on PATH, or CHROMIUM=/path/to/binary.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './app-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const inRoot = (p) => { const f = resolve(root, normalize('./' + p)); return f.startsWith(root + '/') ? f : null; };

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const only = opt('only');
// --gpu renders on the machine's real GPU (for ?bench timings); the default is software GL, which runs anywhere
const gpuFlags = args.includes('--gpu') ? (process.env.GPU_FLAGS || '--use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist').split(' ') : ['--enable-unsafe-swiftshader'];
let shots = [['', '', '1920x1080'], ['active', 'state=active', '1920x1080'], ['knock', 'bare&door=2.4&arrive=0.45', '1920x1080'],
  ['sorts', 'bare&pile=lflfr', '1920x1080'], ['keep', 'bare&keep&burn&pile=ll', '1920x1080'], ['spill', 'bare&spill', '1920x1080']];
const custom = args.filter((a) => a.startsWith('--shot=')).map((a) => a.slice(7).split(':'));
if (custom.length) shots = custom.map(([name, query = '', size = '1920x1080']) => [name, query, size]);

let held; // preview.html's <img src="/hold">: keeps its load event, and so the screenshot, waiting
let finished; // resolves when build.html reports back
const built = new Promise((ok, fail) => { finished = (err) => (err ? fail(new Error(err)) : ok()); });

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (url.pathname === '/done') finished(body.toString());
      else if (url.pathname === '/ready') { if (body.length) console.log(body.toString()); held?.writeHead(204).end(); }
      else {
        const file = inRoot(url.searchParams.get('path'));
        if (!file || !/^public\/(models|textures)\//.test(url.searchParams.get('path'))) return res.writeHead(400).end();
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, body);
        console.log(`${file}  ${(body.length / 1024).toFixed(0)} kB`);
      }
      res.writeHead(204).end();
    });
    return;
  }
  if (url.pathname === '/hold') return void (held = res);
  const module = appSource(root, url);
  if (module !== null) return res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(module);
  const file = inRoot(decodeURIComponent(url.pathname));
  if (!file || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tools/placeholder-art`;

const profile = mkdtempSync(join(tmpdir(), 'scriptorium-art-'));
const chromium = (...a) => spawn(process.env.CHROMIUM || 'chromium',
  ['--headless', `--user-data-dir=${profile}`, '--hide-scrollbars', ...gpuFlags, ...a], { stdio: 'ignore' });
try {
  if (!args.includes('--no-build')) {
    const builder = chromium(`${base}/build.html${only ? `?only=${only}` : ''}`);
    await built.finally(() => builder.kill());
  }
  for (const [name, query, size] of shots) {
    const [w, h] = size.split('x');
    const file = join(here, name ? `preview-${name}.png` : 'preview.png');
    const shot = chromium(`--screenshot=${file}`, `--window-size=${w},${h}`, `${base}/preview.html?w=${w}&h=${h}&${query}`);
    await new Promise((r) => shot.on('exit', r));
    console.log(file);
  }
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
