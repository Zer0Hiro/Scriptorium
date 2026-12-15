import { layLetter } from './lay.js';

const q = new URLSearchParams(location.search);
const view = q.get('view') || 'sheet', name = q.get('mail') || 'newsletter';
const report = { view, name };

/** The CSS matrix that puts the 1080 x 1440 page on the parchment's text area, as CSS3DRenderer does. */
function pageMatrix(W, H) {
  const eye = [0, 0.745, 0.43];
  const norm = (v) => { const l = Math.hypot(...v); return v.map((n) => n / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = norm(eye.map((n) => -n)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const tan = Math.tan((34 / 2) * Math.PI / 180), aspect = W / H;
  const project = (p) => {
    const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], z = dot(d, f);
    return [(dot(d, r) / (z * tan * aspect) + 1) / 2 * W, (1 - dot(d, u) / (z * tan)) / 2 * H];
  };
  const y = 0.0008;
  const to = [project([-0.135, y, -0.18]), project([0.135, y, -0.18]), project([0.135, y, 0.18]), project([-0.135, y, 0.18])];
  const from = [[0, 0], [1080, 0], [1080, 1440], [0, 1440]];
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, yy] = from[i], [X, Y] = to[i];
    A.push([x, yy, 1, 0, 0, 0, -x * X, -yy * X, X]);
    A.push([0, 0, 0, x, yy, 1, -x * Y, -yy * Y, Y]);
  }
  for (let c = 0; c < 8; c++) {
    let best = c;
    for (let rr = c + 1; rr < 8; rr++) if (Math.abs(A[rr][c]) > Math.abs(A[best][c])) best = rr;
    [A[c], A[best]] = [A[best], A[c]];
    for (let rr = 0; rr < 8; rr++) {
      if (rr === c) continue;
      const k = A[rr][c] / A[c][c];
      for (let cc = c; cc < 9; cc++) A[rr][cc] -= k * A[c][cc];
    }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return `matrix3d(${h[0]},${h[3]},0,${h[6]}, ${h[1]},${h[4]},0,${h[7]}, 0,0,1,0, ${h[2]},${h[5]},0,1)`;
}

const page = (blend) => { const p = document.createElement('div'); p.className = 'page' + (blend === 'multiply' ? ' multiply' : ''); return p; };

if (view === 'save') {
  // the three drawn pictures the sample letters point at, as files for the mail fixtures
  const { SOURCES } = await import('./lay.js');
  for (const [file, re] of [['logo-white.png', 'logo-white'], ['shield.png', 'shield'], ['volna-logo.png', 'volna.example/logo']]) {
    const blob = await new Promise((r) => SOURCES.find(([s]) => s.test(re))[1]().toBlob(r, 'image/png'));
    await fetch(`/save/${file}`, { method: 'POST', body: blob });
  }
} else if (view === 'sheet') {
  const sheet = document.createElement('div');
  sheet.id = 'sheet';
  for (const t of ['as the sender made it (600 px, colours, their type)', 'printed: multiplied onto the parchment (chosen)', 'printed: ink with alpha, no blend (rejected)', 'printed in the handwriting face (rejected)']) {
    const h = document.createElement('div'); h.className = 'head'; h.textContent = t; sheet.append(h);
  }
  // the original, with its pictures pointed at blank boxes: nothing remote is asked for
  const html = await (await fetch(`emails/${name}.html`)).text();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  // the hostile letter is never shown as its sender made it: that column would run its loads. The sheet has no policy,
  // so that the canary proves the sanitiser alone, and the desk views have the app's policy on top.
  frame.srcdoc = name === 'hostile' ? '<p>not shown: see emails/hostile.html</p>' : html.replace(/src="[^"]*"/g, 'src="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27/%3E" style="background:#9aa;"');
  sheet.append(frame);
  document.body.append(sheet);
  await new Promise((r) => (frame.onload = r));
  frame.style.height = frame.contentDocument.documentElement.scrollHeight + 'px';
  for (const [blend, face] of [['multiply', 'print'], ['alpha', 'print'], ['multiply', 'hand']]) {
    const paper = document.createElement('div'); paper.className = 'paper';
    const p = page(blend); paper.append(p); sheet.append(paper);
    const stats = await layLetter(p, name, { blend, face, header: false });
    if (blend === 'multiply' && face === 'print') report.stats = stats;
  }
  report.size = `${sheet.offsetWidth},${sheet.offsetHeight}`;
} else {
  const stage = document.createElement('div');
  stage.id = 'stage';
  const blend = q.get('blend') || 'multiply';
  const p = page(blend);
  p.style.transform = pageMatrix(1920, 1080);
  const inner = document.createElement('div');
  inner.style.marginTop = -(+q.get('scroll') || 0) + 'px';
  p.append(inner);
  stage.append(p);
  document.body.append(stage);
  report.stats = await layLetter(inner, name, { blend, face: q.get('face') || 'print', fetched: q.get('fetched') !== '0' });
  report.size = '1920,1080';
  if (q.has('debug')) report.html = inner.querySelector('.body').innerHTML;
}
await document.fonts.ready;
await fetch('/report', { method: 'POST', body: JSON.stringify(report) });
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
await fetch('/done');
