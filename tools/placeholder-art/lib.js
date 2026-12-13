// Shared helpers for the procedural art: seeded randomness, noise, canvas painting, geometry.
// Units are metres, Y is up, +Z points at the viewer. Everything is seeded: same output every run.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let seed = 1;
export function rand() { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const R = (a, b) => a + rand() * (b - a);
export const pick = (list) => list[(rand() * list.length) | 0];
export const reseed = (name) => { seed = [...name].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) | 0; };
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- noise
function hash2(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x, y, s = 0) { // value noise, 0..1
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s), c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm(x, y, octaves = 4, s = 0) { // 0..1
  let v = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    v += noise(x, y, s + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return v / norm;
}

// ---------------------------------------------------------------- canvas
export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
export function texture(c, { srgb = true, jpeg = true, mirror = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
  if (jpeg) t.userData.mimeType = 'image/jpeg'; // GLTFExporter embeds PNG otherwise
  return t;
}
export function resized(c, w, h) {
  const [o, g] = canvas(w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, w, h);
  return o;
}
export function blurred(c, px) {
  const [o, g] = canvas(c.width, c.height);
  g.filter = `blur(${px}px)`;
  g.drawImage(c, 0, 0);
  return o;
}
// Fill a canvas pixel by pixel: fn(x, y) returns [r, g, b] or [r, g, b, a], 0..255.
export function pixels(g, fn) {
  const { width: w, height: h } = g.canvas;
  const img = g.createImageData(w, h), d = img.data;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const p = fn(x, y);
      d[i] = p[0];
      d[i + 1] = p[1];
      d[i + 2] = p[2];
      d[i + 3] = p.length > 3 ? p[3] : 255;
    }
  }
  g.putImageData(img, 0, 0);
}
export const readPixels = (g) => g.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
// Soft round brush dab: the basic "painterly" mark.
export function dab(g, x, y, r, rgb, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}
export function dabs(g, n, w, h, r0, r1, palette, a0, a1) {
  for (let i = 0; i < n; i++) dab(g, R(0, w), R(0, h), R(r0, r1), pick(palette), R(a0, a1));
}
// Short flat brush strokes along `angle` (radians), jittered: breaks up anything that looks computed.
export function strokes(g, n, w, h, { len = [20, 80], width = [4, 12], angle = 0, spread = 0.3, palette, alpha = [0.03, 0.09] }) {
  g.save();
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = R(0, w), y = R(0, h), a = angle + R(-spread, spread), l = R(len[0], len[1]);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + R(-3, 3), y + Math.sin(a) * l * 0.5 + R(-3, 3), x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.lineWidth = R(width[0], width[1]);
    g.strokeStyle = `rgba(${pick(palette)},${R(alpha[0], alpha[1])})`;
    g.stroke();
  }
  g.restore();
}
// An irregular closed blob path around (x, y): ink blots, wax drips, stains, burn bites.
export function blob(g, x, y, r, { wobble = 0.3, points = 14, squash = 1 } = {}) {
  const ph = R(0, 6.3), ks = [R(1.5, 3.5), R(4, 7)], as = [R(0.4, 1), R(0.2, 0.6)];
  g.beginPath();
  for (let i = 0; i <= points * 4; i++) {
    const t = (i / (points * 4)) * Math.PI * 2;
    const rr = r * (1 + wobble * (as[0] * Math.sin(t * ks[0] + ph) + as[1] * Math.sin(t * ks[1] + ph * 2)) * 0.6);
    const px = x + Math.cos(t) * rr, py = y + Math.sin(t) * rr * squash;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath();
}
// Greyscale height canvas -> tangent-space normal map (OpenGL convention, as glTF expects).
export function normalMap(heightCanvas, strength = 2, wrap = false) {
  const w = heightCanvas.width, h = heightCanvas.height;
  const src = readPixels(heightCanvas.getContext('2d'));
  const [c, g] = canvas(w, h);
  const cl = (v, m) => (wrap ? (v + m) % m : Math.min(m - 1, Math.max(0, v)));
  const H = (x, y) => src[(cl(y, h) * w + cl(x, w)) * 4] / 255;
  pixels(g, (x, y) => {
    const nx = (H(x - 1, y) - H(x + 1, y)) * strength, ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    return [(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  });
  return c;
}
// A near-white hand-worked surface: blotches, warm and cool drifts, scratches, specks. Parts are
// coloured by vertex tint on top of it, so one texture serves every part of an object.
// `gloss` paints fixed highlights down a turned object: [u, half-width, alpha] each, u = 0 facing the viewer.
export function surface(size, { contrast = 0.2, scratches = 40, specks = 60, streak = 0, s = 0, grain = 0, gloss = [] } = {}) {
  const [c, g] = canvas(size, size);
  pixels(g, (x, y) => {
    const u = x / size * 6, v = y / size * 6;
    let n = fbm(u, v * (streak ? 0.25 : 1), 5, s) - 0.5;
    if (grain) n += (fbm(u * grain, v * 0.6, 3, s + 5) - 0.5) * 0.6;
    const warm = fbm(u * 0.5 + 9, v * 0.5, 2, s + 3) - 0.5;
    const b = 222 * (1 + n * contrast * 2);
    return [clamp(b * (1 + warm * 0.1), 0, 255), clamp(b * 0.985, 0, 255), clamp(b * (0.96 - warm * 0.14), 0, 255)];
  });
  strokes(g, 260, size, size, { len: [size * 0.05, size * 0.2], width: [size * 0.01, size * 0.04], angle: streak ? Math.PI / 2 : R(0, 3),
    spread: streak ? 0.15 : 1.6, palette: ['60,40,30', '255,250,240', '120,90,70'], alpha: [0.03, 0.08] });
  g.lineCap = 'round';
  for (let i = 0; i < scratches; i++) {
    const x = R(0, size), y = R(0, size), a = R(0, 6.3), l = R(size * 0.02, size * 0.15);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.lineWidth = R(0.5, 1.4);
    g.strokeStyle = rand() < 0.6 ? `rgba(255,252,244,${R(0.15, 0.45)})` : `rgba(40,26,18,${R(0.15, 0.4)})`;
    g.stroke();
  }
  for (let i = 0; i < specks; i++) dab(g, R(0, size), R(0, size), R(1, size * 0.012), '36,24,16', R(0.2, 0.6));
  for (const [u, hw, al] of gloss) {
    const dark = al < 0, gr = g.createLinearGradient((u - hw) * size, 0, (u + hw) * size, 0);
    const rgb = dark ? '30,16,10' : '255,246,222';
    gr.addColorStop(0, `rgba(${rgb},0)`);
    gr.addColorStop(0.5, `rgba(${rgb},${Math.abs(al)})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect((u - hw) * size, 0, hw * 2 * size, size);
  }
  return c;
}

// ---------------------------------------------------------------- geometry
export function mesh(name, geometry, material) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  return m;
}
export function group(name, ...children) {
  const g = new THREE.Group();
  g.name = name;
  for (const c of children) g.add(c);
  return g;
}
export function anchor(name, x, y, z, userData) {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  if (userData) o.userData = userData;
  return o;
}
const linear = (hex) => new THREE.Color(hex);
// Give a geometry a vertex colour: `hex` times any shade it already carries.
export function tint(geo, hex = 0xffffff) {
  const c = linear(hex), n = geo.attributes.position.count;
  const old = geo.attributes.color, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = old ? old.getX(i) : 1;
    arr[i * 3] = c.r * s;
    arr[i * 3 + 1] = c.g * s;
    arr[i * 3 + 2] = c.b * s;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
// Lathe from [radius, y, shade?] points. Shade (default 1) is baked into vertex colour: painted
// shadow in the grooves, worn light on the ridges.
export function lathe(profile, segments = 40, hex = 0xffffff) {
  const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const n = geo.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr[i * 3] = profile[i % profile.length][2] ?? 1;
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return tint(geo, hex);
}
// Move a geometry: rotate (XYZ order, radians), then translate.
export function at(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
}
// Merge parts into one mesh (one draw call). Every part needs position, normal, uv, colour, index.
export function merged(name, parts, material) {
  const geos = parts.map((p) => {
    let g = p.attributes.color ? p : tint(p);
    if (!g.index) g = g.toNonIndexed(), g.setIndex([...Array(g.attributes.position.count).keys()]);
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
    return g;
  });
  const geo = mergeGeometries(geos, false);
  if (!geo) throw new Error(`merge failed for ${name}`);
  return mesh(name, geo, material);
}
// A box whose faces can take their own rectangle of the texture: uv = { px, nx, py, ny, pz, nz, all }.
export function box(w, h, d, uv = {}, hex = 0xffffff) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const a = geo.attributes.uv;
  ['px', 'nx', 'py', 'ny', 'pz', 'nz'].forEach((face, f) => {
    const r = uv[face] || uv.all;
    if (!r) return;
    for (let i = f * 4; i < f * 4 + 4; i++) a.setXY(i, mix(r[0], r[2], a.getX(i)), mix(r[1], r[3], a.getY(i)));
  });
  return tint(geo, hex);
}
export const cyl = (r0, r1, h, seg = 16, hex = 0xffffff, open = false) => tint(new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), hex);
export const torus = (r, tube, hex = 0xffffff, seg = 24, tseg = 8, arc = Math.PI * 2) => tint(new THREE.TorusGeometry(r, tube, tseg, seg, arc), hex);
export const ball = (r, hex = 0xffffff, w = 12, h = 8) => tint(new THREE.SphereGeometry(r, w, h), hex);
// Grid surface from a function (u, v in 0..1) -> [x, y, z]; UVs are (u, v).
export function sheet(nu, nv, fn, hex = 0xffffff) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      pos.push(...fn(i / nu, j / nv));
      uv.push(i / nu, j / nv);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + nu + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return tint(geo, hex);
}
export const std = (name, opts) => new THREE.MeshStandardMaterial({ name, ...opts });
// Unlit teardrop flame, pivot at its base. `h` is its height.
export function flameMesh(name, materialName, h = 0.04) {
  const [c, g] = canvas(8, 64);
  const gr = g.createLinearGradient(0, 64, 0, 0); // v=0 (base) is the bottom row
  gr.addColorStop(0, '#5a2a18');
  gr.addColorStop(0.1, '#c8601c');
  gr.addColorStop(0.3, '#ffc35a');
  gr.addColorStop(0.55, '#fff3cc');
  gr.addColorStop(0.82, '#ffcf70');
  gr.addColorStop(1, '#ff9a30');
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 64);
  const k = h / 0.047;
  const geo = new THREE.LatheGeometry([
    [0, 0], [0.0032, 0.002], [0.0066, 0.01], [0.0068, 0.017], [0.0048, 0.028], [0.0022, 0.038], [0.0008, 0.044], [0, 0.047],
  ].map(([r, y]) => new THREE.Vector2(r * k, y * k)), 20);
  return mesh(name, geo, new THREE.MeshBasicMaterial({ name: materialName, map: texture(c, { jpeg: false }) }));
}

// ---------------------------------------------------------------- more surfaces and UV tools
// Near-white wood with the grain running along u, for parts coloured by vertex tint.
export function woodSurface(size, s = 0) {
  const [c, g] = canvas(size, size);
  pixels(g, (x, y) => {
    const gy = y + (fbm(x * 0.006, y * 0.01, 2, s) - 0.5) * 30;
    const n1 = fbm(x * 0.006, gy * 0.11, 4, s + 1), n2 = fbm(x * 0.03, gy * 0.6, 2, s + 2);
    const line = smooth(0.55, 1, Math.sin(gy * 0.5 + n1 * 8)) * (0.4 + n2);
    const t = 0.72 + 0.4 * n1 + 0.15 * (n2 - 0.5) - 0.3 * line;
    return [clamp(232 * t, 0, 255), clamp(216 * t, 0, 255), clamp(196 * t, 0, 255)];
  });
  strokes(g, 200, size, size, { len: [size * 0.08, size * 0.3], width: [size * 0.01, size * 0.03], spread: 0.06, palette: ['50,30,20', '255,240,220', '110,80,60'], alpha: [0.03, 0.08] });
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const x = R(0, size), y = R(0, size);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + R(size * 0.1, size * 0.4), y + R(-2, 2));
    g.lineWidth = R(0.8, 2);
    g.strokeStyle = `rgba(30,16,10,${R(0.3, 0.6)})`;
    g.stroke();
  }
  return c;
}
// Roughness and metalness in bands along v (0 at the bottom): [vEnd, roughness, metalness], for a
// lathe whose profile changes material partway up. Returns one texture to use as both maps.
export function bandsORM(bands) {
  const [c, g] = canvas(4, 128);
  let v0 = 0;
  for (const [v1, rough, metal] of bands) {
    g.fillStyle = `rgb(255,${Math.round(rough * 255)},${Math.round(metal * 255)})`;
    g.fillRect(0, Math.round((1 - v1) * 128), 4, Math.round((v1 - v0) * 128) + 1);
    v0 = v1;
  }
  const t = texture(c, { srgb: false, jpeg: false });
  t.magFilter = THREE.NearestFilter;
  return t;
}
export function uvRect(geo, [u0, v0, u1, v1]) {
  const a = geo.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, mix(u0, u1, a.getX(i)), mix(v0, v1, a.getY(i)));
  return geo;
}
// UVs from the XZ footprint: `size` metres map to the whole texture, centred.
export function planarUV(geo, size, cx = 0, cz = 0) {
  const a = geo.attributes.uv, p = geo.attributes.position;
  for (let i = 0; i < a.count; i++) a.setXY(i, (p.getX(i) - cx) / size + 0.5, 0.5 - (p.getZ(i) - cz) / size);
  return geo;
}
export function flatUV(geo, u, v) {
  const a = geo.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, u, v);
  return geo;
}
export function scaled(geo, x, y, z) { geo.scale(x, y, z); return geo; }
