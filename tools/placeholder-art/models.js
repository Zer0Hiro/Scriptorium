// Placeholder 3D models, built procedurally with three.js and exported as GLB by build.html.
// Units are metres, Y is up, +Z points at the viewer. Each builder returns a Group whose
// origin is the pivot documented in CLAUDE.md. Everything is seeded: same output every run.
import * as THREE from 'three';

let seed = 1;
function rand() { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const R = (a, b) => a + rand() * (b - a);
const reseed = (name) => { seed = [...name].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) | 0; };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
function texture(c, { srgb = true, jpeg = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (jpeg) t.userData.mimeType = 'image/jpeg'; // GLTFExporter embeds PNG otherwise
  return t;
}
// Soft round brush dab: the basic "painterly" mark.
function dab(g, x, y, r, rgb, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}
function dabs(g, n, w, h, r0, r1, palette, a0, a1) {
  for (let i = 0; i < n; i++) dab(g, R(0, w), R(0, h), R(r0, r1), palette[(rand() * palette.length) | 0], R(a0, a1));
}
function mesh(name, geometry, material) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  return m;
}
function anchor(name, x, y, z, userData) {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  if (userData) o.userData = userData;
  return o;
}
const lathe = (profile, segments = 48) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

// ---------------------------------------------------------------- desk
// Five oak boards with real gaps between them. Origin: on the top surface, under the centre
// of the parchment. The top runs x -0.85..0.85, z -0.38..0.47.
export function desk() {
  reseed('desk');
  const W = 1.7, D = 0.85, T = 0.05, Z0 = -0.38, N = 5, GAP = 0.003;
  const TW = 2048, TH = 1024;
  const [ca, a] = canvas(TW, TH); // base colour
  const [ch, hgt] = canvas(TW, TH); // height, turned into the normal map below
  a.fillStyle = '#6b4020';
  a.fillRect(0, 0, TW, TH);
  hgt.fillStyle = '#808080';
  hgt.fillRect(0, 0, TW, TH);
  const bh = TH / N;
  for (let b = 0; b < N; b++) {
    a.fillStyle = `rgba(${rand() < 0.5 ? '30,12,4' : '160,96,44'},${R(0.04, 0.2)})`;
    a.fillRect(0, b * bh, TW, bh);
  }
  dabs(a, 420, TW, TH, 40, 200, ['40,18,6', '150,88,38', '96,48,18'], 0.03, 0.1);
  a.lineCap = hgt.lineCap = 'round';
  for (let b = 0; b < N; b++) {
    for (let i = 0; i < 520; i++) {
      const x = R(-200, TW), y = b * bh + R(3, bh - 3);
      const len = R(150, 900), amp = R(1, 6), freq = R(0.003, 0.012), ph = R(0, 6.3);
      const dark = rand() < 0.65, lw = R(0.6, 2.6);
      for (const g of [a, hgt]) {
        g.beginPath();
        g.moveTo(x, y);
        for (let d = 0; d < len; d += 20) g.lineTo(x + d, y + Math.sin(d * freq + ph) * amp);
        g.lineWidth = lw;
      }
      a.strokeStyle = dark ? `rgba(34,14,5,${R(0.08, 0.3)})` : `rgba(206,138,70,${R(0.04, 0.14)})`;
      a.stroke();
      hgt.strokeStyle = dark ? `rgba(0,0,0,${R(0.1, 0.4)})` : `rgba(255,255,255,${R(0.05, 0.2)})`;
      hgt.stroke();
    }
    if (rand() < 0.8) { // a knot
      const kx = R(100, TW - 100), ky = b * bh + bh * R(0.3, 0.7);
      for (let k = 6; k > 0; k--) {
        for (const g of [a, hgt]) {
          g.beginPath();
          g.ellipse(kx, ky, k * 8, k * 4, 0, 0, Math.PI * 2);
          g.lineWidth = 2;
        }
        a.strokeStyle = `rgba(28,11,4,${0.34 - k * 0.04})`;
        a.stroke();
        hgt.strokeStyle = 'rgba(0,0,0,0.25)';
        hgt.stroke();
      }
    }
  }
  // height -> tangent-space normal map (OpenGL convention, as glTF expects)
  const src = hgt.getImageData(0, 0, TW, TH).data;
  const [cn, n] = canvas(TW, TH);
  const out = n.createImageData(TW, TH);
  const H = (x, y) => src[(((y + TH) % TH) * TW + ((x + TW) % TW)) * 4] / 255;
  for (let y = 0; y < TH; y++) {
    for (let x = 0; x < TW; x++) {
      const nx = (H(x - 1, y) - H(x + 1, y)) * 2.2, ny = (H(x, y + 1) - H(x, y - 1)) * 2.2;
      const l = Math.hypot(nx, ny, 1), i = (y * TW + x) * 4;
      out.data[i] = (nx / l * 0.5 + 0.5) * 255;
      out.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  n.putImageData(out, 0, 0);

  const wood = new THREE.MeshStandardMaterial({
    name: 'desk_wood', map: texture(ca), normalMap: texture(cn, { srgb: false }), roughness: 0.62, metalness: 0,
  });
  const group = new THREE.Group();
  group.name = 'desk';
  const pd = D / N;
  for (let b = 0; b < N; b++) {
    const geo = new THREE.BoxGeometry(W, T, pd - GAP);
    // boards never sit perfectly level: the lamp's grazing light picks the steps out
    geo.translate(0, -T / 2 + R(-0.0007, 0.0007), Z0 + pd * (b + 0.5));
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) { // project the texture straight down onto the top
      uv.setXY(i, pos.getX(i) / W + 0.5, 1 - (pos.getZ(i) - Z0) / D);
    }
    group.add(mesh(`desk_board_${b + 1}`, geo, wood));
  }
  return group;
}

// ---------------------------------------------------------------- parchment
// A 0.34 x 0.44 sheet lying on the desk, top edge toward -Z. Origin: centre of the sheet, on
// the desk surface. The middle (the text area) is dead flat; the edges are worn and lift.
export const PAGE = { w: 0.34, h: 0.44, textW: 0.27, textH: 0.36, y: 0.0006 };
export function parchment() {
  reseed('parchment');
  const { w: W, h: H } = PAGE;
  const TW = 1024, TH = Math.round(TW * H / W);
  const [c, g] = canvas(TW, TH);
  g.fillStyle = '#f0dcaa';
  g.fillRect(0, 0, TW, TH);
  dabs(g, 380, TW, TH, 30, 190, ['200,158,92', '255,246,212', '180,132,70'], 0.025, 0.07);
  g.lineCap = 'round';
  for (let i = 0; i < 2600; i++) { // fibres
    const x = R(0, TW), y = R(0, TH), an = R(0, 6.3), l = R(2, 9);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(an) * l, y + Math.sin(an) * l);
    g.lineWidth = R(0.4, 1);
    g.strokeStyle = rand() < 0.5 ? `rgba(120,80,36,${R(0.04, 0.12)})` : `rgba(255,248,224,${R(0.05, 0.16)})`;
    g.stroke();
  }
  for (let i = 0; i < 5; i++) { // water stains near the edges
    const sx = rand() < 0.5 ? R(0, 120) : TW - R(0, 120), sy = R(0, TH), r = R(30, 80);
    dab(g, sx, sy, r * 1.6, '150,100,46', 0.13);
    dab(g, sx + R(-r, r) * 0.5, sy + R(-r, r) * 0.5, r, '150,100,46', 0.1);
  }
  g.fillStyle = 'rgba(120,78,34,0.10)'; // old fold
  g.fillRect(0, TH * 0.52, TW, 2);
  g.fillStyle = 'rgba(255,248,224,0.16)';
  g.fillRect(0, TH * 0.52 + 2, TW, 2);
  for (const [lw, blur, col] of [[70, 22, 'rgba(138,84,34,0.5)'], [14, 5, 'rgba(96,54,20,0.5)']]) { // browned edges
    g.filter = `blur(${blur}px)`;
    g.lineWidth = lw;
    g.strokeStyle = col;
    g.strokeRect(0, 0, TW, TH);
  }
  g.filter = 'none';

  const geo = new THREE.PlaneGeometry(W, H, 68, 88);
  geo.rotateX(-Math.PI / 2);
  const waves = Array.from({ length: 5 }, () => [R(12, 110), R(0, 6.3), R(0.0004, 0.0009)]);
  const wob = (d) => waves.reduce((s, [f, p, am]) => s + Math.sin(d * f + p) * am, 0);
  const pos = geo.attributes.position;
  const margin = (W - PAGE.textW) / 2; // everything inside this stays flat
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    const dx = W / 2 - Math.abs(x), dz = H / 2 - Math.abs(z);
    // worn outline: pull the rim in and out, fading over 2 cm; round the corners off
    const kx = Math.max(0, 1 - dx / 0.02), kz = Math.max(0, 1 - dz / 0.02);
    const corner = Math.max(0, 1 - Math.hypot(dx, dz) / 0.012) * 0.004;
    x -= Math.sign(x) * kx * (0.002 + wob(z) + corner);
    z -= Math.sign(z) * kz * (0.002 + wob(x + 7) + corner);
    // lift: rim rises a few mm, one far corner curls more
    const e = Math.max(0, 1 - Math.min(dx, dz) / margin);
    const curl = Math.max(0, 1 - Math.hypot(W / 2 - x, -H / 2 - z) / 0.075);
    const y = PAGE.y + e * e * (0.0022 + 2.5 * wob(x * 0.6 + z)) + curl * curl * 0.011;
    pos.setXYZ(i, x, Math.max(PAGE.y, y), z);
  }
  geo.computeVertexNormals();
  const group = new THREE.Group();
  group.name = 'parchment';
  group.add(mesh('parchment_sheet', geo, new THREE.MeshStandardMaterial({
    name: 'parchment_sheet', map: texture(c), roughness: 0.92, metalness: 0, side: THREE.DoubleSide,
  })));
  // The plane the editor sits on: local +X = reading right, +Y = top of the page, +Z = up.
  const text = anchor('text_area', 0, PAGE.y + 0.0002, 0, { width: PAGE.textW, height: PAGE.textH });
  text.rotation.x = -Math.PI / 2;
  group.add(text);
  return group;
}

// ---------------------------------------------------------------- oil lamp
// A bronze stand lamp: foot, stem, shallow oil cup, wick. Origin: centre of the foot, on the
// desk. The cup is kept small and low under the flame so its shadow stays off the parchment.
export const LAMP = { wickTip: 0.168, light: 0.19 };
export function lamp() {
  reseed('lamp');
  const bronze = new THREE.MeshStandardMaterial({ name: 'lamp_bronze', color: 0xb9813c, roughness: 0.36, metalness: 0.9 });
  const group = new THREE.Group();
  group.name = 'lamp';
  group.add(mesh('lamp_body', lathe([
    [0, 0], [0.056, 0], [0.058, 0.004], [0.05, 0.01], [0.03, 0.016], [0.014, 0.026], [0.01, 0.044],
    [0.017, 0.056], [0.018, 0.062], [0.01, 0.07], [0.008, 0.1], [0.009, 0.118], [0.012, 0.13], [0.02, 0.138],
    [0.0235, 0.148], [0.023, 0.15], [0.021, 0.15], [0.019, 0.144], [0, 0.14],
  ]), bronze));
  const ring = new THREE.TorusGeometry(0.014, 0.0028, 10, 28);
  ring.translate(0.03, 0.05, 0);
  group.add(mesh('lamp_handle', ring, bronze));
  const holder = new THREE.CylinderGeometry(0.0035, 0.0045, 0.02, 12);
  holder.translate(0, 0.152, 0);
  group.add(mesh('lamp_wick_holder', holder, bronze));
  const oil = new THREE.CircleGeometry(0.0205, 32);
  oil.rotateX(-Math.PI / 2);
  oil.translate(0, 0.147, 0);
  group.add(mesh('lamp_oil', oil, new THREE.MeshStandardMaterial({ name: 'lamp_oil', color: 0x6a3208, roughness: 0.12, metalness: 0 })));
  const wick = new THREE.CylinderGeometry(0.0013, 0.0016, 0.012, 8);
  wick.translate(0, LAMP.wickTip - 0.006, 0);
  group.add(mesh('lamp_wick', wick, new THREE.MeshStandardMaterial({ name: 'lamp_wick', color: 0x1a0d06, roughness: 0.9 })));

  // flame: unlit teardrop, pivot at its base on the wick tip, so it can be scaled to flicker
  const [c, g] = canvas(8, 64);
  const gr = g.createLinearGradient(0, 64, 0, 0); // v=0 (base) is the bottom row
  gr.addColorStop(0, '#8a3410');
  gr.addColorStop(0.16, '#ffb445');
  gr.addColorStop(0.45, '#fff0c0');
  gr.addColorStop(0.75, '#ffc55e');
  gr.addColorStop(1, '#ff8a22');
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 64);
  const flame = mesh('flame', lathe([
    [0, 0], [0.0035, 0.002], [0.0072, 0.01], [0.0074, 0.017], [0.0052, 0.028], [0.0024, 0.038], [0.0008, 0.044], [0, 0.047],
  ], 20), new THREE.MeshBasicMaterial({ name: 'lamp_flame', map: texture(c, { jpeg: false }) }));
  flame.position.y = LAMP.wickTip;
  group.add(flame);
  group.add(anchor('light', 0, LAMP.light, 0)); // put the point light here
  return group;
}

// ---------------------------------------------------------------- inkwell
// A squat glazed pot, hollow, with ink inside. Origin: centre of the base, on the desk.
export const INKWELL = { ink: 0.04 };
export function inkwell() {
  reseed('inkwell');
  const group = new THREE.Group();
  group.name = 'inkwell';
  group.add(mesh('inkwell_pot', lathe([
    [0, 0], [0.03, 0], [0.036, 0.004], [0.042, 0.018], [0.04, 0.034], [0.03, 0.046], [0.021, 0.052], [0.02, 0.058],
    [0.022, 0.062], [0.0195, 0.0635], [0.017, 0.062], [0.016, 0.054], [0.026, 0.044], [0.034, 0.03], [0.034, 0.012], [0, 0.008],
  ]), new THREE.MeshStandardMaterial({ name: 'inkwell_glaze', color: 0x5a3320, roughness: 0.28, metalness: 0, side: THREE.DoubleSide })));
  const ink = new THREE.CircleGeometry(0.029, 32);
  ink.rotateX(-Math.PI / 2);
  ink.translate(0, INKWELL.ink, 0);
  group.add(mesh('inkwell_ink', ink, new THREE.MeshStandardMaterial({ name: 'inkwell_ink', color: 0x050302, roughness: 0.06, metalness: 0 })));
  group.add(anchor('dip', 0, INKWELL.ink, 0)); // the nib goes here to take ink
  return group;
}

// ---------------------------------------------------------------- quill
// A goose feather, 0.30 long. Origin: the nib tip. The shaft runs up +Y; the vane lies in the
// XY plane (its faces look along +Z and -Z) with the broad side toward +X.
export function quill() {
  reseed('quill');
  const L = 0.3, NIB = 0.014, V0 = 0.1, V1 = 0.296;
  const bend = (y) => 0.006 * Math.sin((y / L) * Math.PI * 0.9);
  const group = new THREE.Group();
  group.name = 'quill';

  const shaft = new THREE.CylinderGeometry(0.0005, 0.0021, L - NIB, 8, 28);
  shaft.translate(0, NIB + (L - NIB) / 2, 0);
  const sp = shaft.attributes.position;
  for (let i = 0; i < sp.count; i++) sp.setX(i, sp.getX(i) + bend(sp.getY(i)));
  shaft.computeVertexNormals();
  group.add(mesh('quill_shaft', shaft, new THREE.MeshStandardMaterial({ name: 'quill_shaft', color: 0xf0e2bc, roughness: 0.45, metalness: 0 })));

  const nib = new THREE.CylinderGeometry(0.0021, 0.00015, NIB, 8);
  nib.translate(0, NIB / 2, 0);
  group.add(mesh('quill_nib', nib, new THREE.MeshStandardMaterial({ name: 'quill_nib', color: 0x1c0f07, roughness: 0.4, metalness: 0 })));

  // vane texture: pale, shaded toward the broad edge, brown at the tip, with barbs
  const [c, g] = canvas(256, 1024);
  let gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, '#f4e8ce');
  gr.addColorStop(0.5, '#efe0c0');
  gr.addColorStop(1, '#c9b089');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 1024);
  gr = g.createLinearGradient(0, 0, 0, 480);
  gr.addColorStop(0, 'rgba(96,58,28,0.85)');
  gr.addColorStop(0.45, 'rgba(124,80,40,0.35)');
  gr.addColorStop(1, 'rgba(124,80,40,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 1024);
  for (let i = 0; i < 900; i++) {
    const y = R(0, 1060), dir = rand() < 0.5 ? -1 : 1, len = R(60, 128);
    g.beginPath();
    g.moveTo(128, y);
    g.quadraticCurveTo(128 + dir * len * 0.5, y - 8, 128 + dir * len, y - 34);
    g.lineWidth = R(0.5, 1.6);
    g.strokeStyle = rand() < 0.6 ? `rgba(110,78,44,${R(0.08, 0.3)})` : `rgba(255,250,232,${R(0.1, 0.35)})`;
    g.stroke();
  }

  // vane mesh: rows up the shaft, columns across it
  const ROWS = 80, COLS = [-1, -0.5, 0, 0.5, 1];
  const prof = (u) => Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.93 + 0.04)), 0.55);
  const notches = [[0.3, 1], [0.62, -1], [0.78, 1], [0.47, -1]]; // splits, as on a handled feather
  const verts = [], uvs = [], idx = [];
  for (let r = 0; r <= ROWS; r++) {
    const u = r / ROWS, y = V0 + (V1 - V0) * u;
    for (const t of COLS) {
      const dir = Math.sign(t);
      let wd = (dir < 0 ? 0.016 : 0.027) * prof(u) * (0.96 + 0.04 * Math.sin(u * 13 + dir));
      for (const [nu, nd] of notches) if (nd === dir && Math.abs(u - nu) < 0.022) wd *= 0.35 + 28 * Math.abs(u - nu);
      const off = Math.abs(t) * wd;
      // barbs sweep upward from the shaft, and the vane cups slightly backward
      verts.push(bend(y) + dir * off, y + off * 0.35, -off * off * 9);
      uvs.push(0.5 + (t * wd) / 0.054, u);
    }
  }
  for (let r = 0; r < ROWS; r++) {
    for (let k = 0; k < COLS.length - 1; k++) {
      const i = r * COLS.length + k, j = i + COLS.length;
      idx.push(i, i + 1, j, i + 1, j + 1, j);
    }
  }
  const vane = new THREE.BufferGeometry();
  vane.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  vane.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  vane.setIndex(idx);
  vane.computeVertexNormals();
  group.add(mesh('quill_vane', vane, new THREE.MeshStandardMaterial({
    name: 'quill_vane', map: texture(c), roughness: 0.85, metalness: 0, side: THREE.DoubleSide,
  })));
  return group;
}

// ---------------------------------------------------------------- lamp glow texture
// Radial falloff for the additive billboard around the flame. Not a model: saved as a PNG.
export function glowCanvas() {
  const [c, g] = canvas(256, 256);
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,214,140,1)');
  gr.addColorStop(0.08, 'rgba(255,184,96,0.6)');
  gr.addColorStop(0.25, 'rgba(255,150,60,0.25)');
  gr.addColorStop(0.55, 'rgba(255,118,36,0.07)');
  gr.addColorStop(1, 'rgba(255,100,24,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  return c;
}
