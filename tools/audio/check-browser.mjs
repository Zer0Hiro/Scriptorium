// Decodes every file in public/audio/ in headless Chromium, the engine the app runs on: npm run audio:check
// Prints each file's decoded length at 48 kHz, and for the music plays the loop through an OfflineAudioContext
// across its seam and compares the step there with the steps around it.
// Needs `chromium` on PATH (or CHROMIUM=/path/to/binary).
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const audio = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/audio');
const files = ['sfx', 'music'].flatMap((d) => readdirSync(join(audio, d)).filter((f) => f.endsWith('.ogg')).map((f) => `${d}/${f}`));

const page = `<!doctype html><script type="module">
const files = ${JSON.stringify(files)};
const out = [];
try {
  const ctx = new OfflineAudioContext(2, 48000, 48000);
  for (const f of files) {
    const b = await ctx.decodeAudioData(await (await fetch('/audio/' + f)).arrayBuffer());
    out.push(f.padEnd(28) + ' ' + b.length + ' samples, ' + b.numberOfChannels + ' ch, ' + b.sampleRate + ' Hz');
    if (!f.startsWith('music/')) continue;
    // one second either side of the loop point, as the app will play it
    const off = new OfflineAudioContext(2, 96000, 48000);
    const src = off.createBufferSource();
    src.buffer = b; src.loop = true; src.connect(off.destination);
    src.start(0, b.duration - 1);
    const x = (await off.startRendering()).getChannelData(0);
    let around = 0;
    for (let i = 47000; i < 49000; i++) if (i !== 48000) around = Math.max(around, Math.abs(x[i] - x[i - 1]));
    out.push('  looped: step at the seam ' + Math.abs(x[48000] - x[47999]).toExponential(2) + ', largest step within 20 ms of it ' + around.toExponential(2)
      + ', seam sample equals the file\\'s first: ' + (x[48000] === b.getChannelData(0)[0]));
  }
} catch (e) { out.push('FAILED: ' + e); }
await fetch('/done', { method: 'POST', body: out.join('\\n') });
</script>`;

let finished;
const done = new Promise((r) => { finished = r; });
const server = createServer((req, res) => {
  if (req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { res.writeHead(204).end(); finished(Buffer.concat(chunks).toString()); });
    return;
  }
  if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page);
  const file = resolve(audio, '.' + decodeURIComponent(req.url).replace(/^\/audio/, ''));
  if (!file.startsWith(audio + '/') || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'audio/ogg' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const profile = mkdtempSync(join(tmpdir(), 'scriptorium-audio-'));
const chromium = spawn(process.env.CHROMIUM || 'chromium', ['--headless', `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
const timeout = setTimeout(() => finished('FAILED: no answer from Chromium in 60 s'), 60000);
const report = await done;
clearTimeout(timeout);
chromium.kill();
server.close();
rmSync(profile, { recursive: true, force: true });
console.log(report);
process.exit(report.includes('FAILED') ? 1 : 0);
