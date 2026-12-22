// Renders the sample sheet for HTML letters ("Step 8 spec"), and measures what the spec calls measured.
//   node tools/html-samples/generate.mjs            the sheets and the desk pictures, into out/
//   node tools/html-samples/generate.mjs --probe    the sanitiser facts, under the app's content security policy
//   node tools/html-samples/generate.mjs --pace     frame pace with a printed letter on the real desk (real GPU)
// Needs `chromium` on PATH (or CHROMIUM=/path). Nothing here opens a window: Chromium runs headless.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from '../placeholder-art/app-source.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.glb': 'model/gltf-binary' };
// the policy src/main/index.ts sends with index.html
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self'; connect-src 'self' blob:; base-uri 'none'; form-action 'none'";
const args = process.argv.slice(2);
mkdirSync(path.join(HERE, 'out'), { recursive: true });

let held = null; // the page's <img src="/hold">: keeps the load event, and so the screenshot, waiting
let reported = null;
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
    req.on('end', () => { mkdirSync(path.join(HERE, 'source'), { recursive: true }); writeFileSync(path.join(HERE, 'source', path.basename(url.pathname)), Buffer.concat(chunks)); res.writeHead(204).end(); });
    return;
  }
  if (req.method === 'POST' && (url.pathname === '/report' || url.pathname === '/ready')) { // /ready: tools/placeholder-art/preview.html's own word
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { reported?.(Buffer.concat(chunks).toString()); res.writeHead(204).end(); if (url.pathname === '/ready') { held?.writeHead(204).end(); held = null; } });
    return;
  }
  const module = appSource(ROOT, url);
  if (module !== null) return res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' }).end(module);
  const file = path.resolve(ROOT, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT + path.sep) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' };
  if (url.searchParams.has('csp') || path.basename(file) === 'probe.html') headers['content-security-policy'] = CSP;
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

// a second origin that only counts: nothing a letter carries may ever reach it
let canaryHits = [];
const canary = createServer((req, res) => { canaryHits.push(req.url); res.writeHead(204).end(); });
await new Promise((r) => canary.listen(0, '127.0.0.1', r));
const canaryOrigin = `http://127.0.0.1:${canary.address().port}`;

const profile = mkdtempSync(path.join(tmpdir(), 'scriptorium-html-'));
const GPU = (process.env.GPU_FLAGS || '--use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist').split(' ');
/** Runs headless Chromium on one address until the page reports or asks for /done. Returns what it reported. */
function chromium(address, { shot = null, size = '1920,1080', gpu = false, flags = [], limit = 60_000 } = {}) {
  const a = ['--headless=new', `--user-data-dir=${profile}`, '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run',
    ...(gpu ? GPU : ['--enable-unsafe-swiftshader']), ...flags, `--window-size=${size}`,
    ...(shot ? [`--screenshot=${path.join(HERE, 'out', shot)}`] : ['--remote-debugging-port=0']), address];
  return new Promise((resolve) => {
    const child = spawn(process.env.CHROMIUM || 'chromium', process.env.DEBUG ? [...a, '--enable-logging=stderr'] : a, { stdio: process.env.DEBUG ? 'inherit' : 'ignore' });
    let report = null;
    const timer = setTimeout(() => child.kill(), limit);
    reported = (text) => { report = text; if (!shot) setTimeout(() => child.kill(), 300); };
    child.on('exit', () => { clearTimeout(timer); resolve(report); });
  });
}

try {
  if (args.includes('--probe')) {
    const report = await chromium(`${origin}/tools/html-samples/probe.html?canary=${encodeURIComponent(canaryOrigin)}`);
    console.log(JSON.stringify({ ...JSON.parse(report ?? '{}'), canaryHits }, null, 1));
  }
  const debug = args.find((a) => a.startsWith('--debug='))?.slice(8);
  if (debug) { console.log(JSON.parse(await chromium(`${origin}/tools/html-samples/samples.html?view=desk&debug&mail=${debug}`)).html); process.exit(0); }
  if (args.includes('--pace')) {
    // Displayed-frame pace on the real GPU, with the frame-rate cap off so that a cost shows as a longer frame.
    // `still`: no WebGL frame is drawn, only the letter scrolls, so the text layer's own cost is not hidden behind the scene's.
    const real = `${origin}/tools/placeholder-art/preview.html?w=1920&h=1080&bare&pace=300`;
    const uncapped = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];
    const rows = [];
    let gpuName, last;
    // Headless Chromium paces every page at 33.3 ms with the cap on, an empty one too, so only the uncapped pace says anything.
    for (const [label, query] of [['newsletter, ink with alpha, no blend', 'letter=newsletter&blend=none'], ['newsletter, multiply on the layer', 'letter=newsletter&blend=layer'],
      ['newsletter, multiply and a CSS filter', 'letter=newsletter&blend=layer&filter'], ['long (82 plates), no blend', 'letter=long&blend=none'], ['long (82 plates), multiply on the layer', 'letter=long&blend=layer']]) {
      for (const [mode, extra, flags] of [['whole frame', '', uncapped], ['text layer alone', '&still', uncapped]]) {
        const runs = [];
        for (let i = 0; i < 3; i++) { const r = JSON.parse((await chromium(`${real}&${query}${extra}`, { gpu: true, flags })) ?? '{}'); runs.push(r.pace); last = r; gpuName ??= r.gpu; }
        rows.push({ letter: label, mode, medianMs: runs.map((r) => r?.medianMs).join(' / '), p95Ms: runs.map((r) => r?.p95Ms).join(' / '), over20Ms: runs.map((r) => r?.over20Ms).join(' / '), printMs: runs[0] && JSON.stringify(last?.letter?.printMs), elements: last?.letter?.elements });
      }
    }
    console.log('GPU:', gpuName);
    console.table(rows);
  }
  const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
  if (!args.some((a) => /^--(probe|pace)$/.test(a))) {
    const page = `${origin}/tools/html-samples/samples.html`;
    const stats = [];
    await chromium(`${page}?view=save`, { shot: 'sheet-newsletter.png', size: '400,300' }); // the shot is overwritten below
    for (const mail of ['newsletter', 'receipt', 'notification', 'dark', 'rtl', 'personal', 'hostile', 'long']) {
      if (only && !only.includes(mail)) continue;
      const address = `${page}?view=sheet&mail=${mail}&canary=${encodeURIComponent(canaryOrigin)}`;
      const probe = JSON.parse((await chromium(address)) ?? '{}');
      if (mail !== 'long') await chromium(address, { shot: `sheet-${mail}.png`, size: probe.size });
      stats.push(probe.stats);
    }
    console.table(stats.map(({ left, properties, tags, ...s }) => ({ ...s, ...left })));
    console.log('properties written, all letters:', [...new Set(stats.flatMap((s) => s.properties))].sort().join(' '));
    console.log('tags left in the hostile letter:', stats.find((s) => s.name === 'hostile')?.tags);
    const shots = [
      ['desk-newsletter.png', 'mail=newsletter'], ['desk-newsletter-before.png', 'mail=newsletter&fetched=0'], ['desk-newsletter-lower.png', 'mail=newsletter&scroll=1500'],
      ['desk-receipt.png', 'mail=receipt'], ['desk-notification.png', 'mail=notification'], ['desk-dark.png', 'mail=dark'], ['desk-rtl.png', 'mail=rtl'],
      ['desk-personal.png', 'mail=personal'], ['desk-receipt-hand.png', 'mail=receipt&face=hand'], ['desk-newsletter-alpha.png', 'mail=newsletter&blend=alpha'],
    ];
    for (const [file, query] of shots) if (!only || only.some((m) => query.includes(m))) await chromium(`${page}?view=desk&csp&${query}`, { shot: file });
    // the same letters on the real scene: the WebGL desk, CSS3DRenderer, and the blend on the whole text layer
    const real = `${origin}/tools/placeholder-art/preview.html?w=1920&h=1080&bare`;
    for (const [file, query] of [['real-newsletter.png', 'letter=newsletter'], ['real-receipt.png', 'letter=receipt'], ['real-blend-on-element.png', 'letter=newsletter&blend=element'], ['real-no-blend.png', 'letter=newsletter&blend=none']]) {
      if (!only || only.some((m) => query.includes(m))) await chromium(`${real}&${query}`, { shot: file });
    }
    console.log('wrote', path.join(HERE, 'out'), '· canary hits:', canaryHits.length);
  }
} finally {
  server.close();
  canary.close();
  rmSync(profile, { recursive: true, force: true });
}
