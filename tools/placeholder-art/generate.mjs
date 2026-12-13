// Regenerates the placeholder art: npm run art
// 1. build.html (headless Chromium) builds the models in models.js and posts back
//    public/models/*.glb and public/textures/lamp-glow.png.
// 2. preview.html loads those files back and is screenshotted to preview.png.
// Needs `chromium` on PATH, or CHROMIUM=/path/to/binary.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const inRoot = (p) => { const f = resolve(root, normalize('./' + p)); return f.startsWith(root + '/') ? f : null; };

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
  const file = inRoot(decodeURIComponent(url.pathname));
  if (!file || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tools/placeholder-art`;

const profile = mkdtempSync(join(tmpdir(), 'scriptorium-art-'));
const chromium = (...args) => spawn(process.env.CHROMIUM || 'chromium',
  ['--headless', `--user-data-dir=${profile}`, '--hide-scrollbars', '--enable-unsafe-swiftshader', ...args], { stdio: 'ignore' });
try {
  const builder = chromium(`${base}/build.html`);
  await built.finally(() => builder.kill());
  const preview = join(here, 'preview.png');
  const shot = chromium(`--screenshot=${preview}`, '--window-size=1920,1080', `${base}/preview.html${process.argv[2] || ""}`); // optional arg: ?ltr
  await new Promise((r) => shot.on('exit', r));
  console.log(preview);
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
