// Shared helpers for the procedural art: seeded randomness, noise, brushwork, forms and their outlines.
// Units are metres, Y is up, +Z points at the viewer. Everything is seeded: same output every run.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
// Soft round brush dab: the basic "painterly" mark.
export function dab(g, x, y, r, rgb, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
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
/** One opaque stroke with a taper, bent by `bow`, its tail left ragged by the bristles (`dry`). */
export function stroke(g, x, y, len, wid, ang, style, { dry = 0.3, bow = 0 } = {}) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.fillStyle = style;
  const n = 7,
    top = [],
    bot = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n,
      t = Math.min(1, Math.min(u * 6, (1 - u) * 3) + 0.25),
      w = wid * 0.5 * t,
      b = bow * Math.sin(u * Math.PI);
    top.push([(u - 0.5) * len, b - w * R(0.8, 1.1)]);
    bot.push([(u - 0.5) * len, b + w * R(0.8, 1.1)]);
  }
  g.beginPath();
  for (const [a, b] of [...top, ...bot.reverse()]) g.lineTo(a, b);
  g.closePath();
  g.fill();
  if (dry > 0) {
    // bristles leave the stroke's tail ragged
    for (let i = 0; i < wid * 0.35; i++) {
      const yy = R(-0.5, 0.5) * wid + bow * 0.6;
      g.fillRect(len * R(0.3, 0.45), yy, len * R(0.05, 0.28) * dry * 2, R(0.6, 1.5));
    }
  }
  g.restore();
}
/** public/textures/brush.png, the marks src/look.glsl paints with. r: one value a stroke, g: bristles, b: broad strokes. It tiles. */
export function brushCanvas() {
  reseed('brush');
  const S = 512,
    layer = (n, l0, l1, w0, w1, spread) => {
      const [c, g] = canvas(S, S);
      g.fillStyle = '#808080';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < n; i++) {
        const x = R(0, S),
          y = R(0, S),
          l = R(l0, l1),
          w = R(w0, w1),
          a = R(-spread, spread) + 0.35,
          v = R(20, 235) | 0,
          s = R(0, 1e6) | 0;
        for (const ox of [-S, 0, S])
          for (const oy of [-S, 0, S]) {
            if (x + ox < -l || x + ox > S + l || y + oy < -l || y + oy > S + l) continue;
            reseed('b' + s);
            stroke(g, x + ox, y + oy, l, w, a, `rgb(${v},${v},${v})`, { dry: 0.8 });
          }
        reseed('n' + i);
      }
      return g.getImageData(0, 0, S, S).data;
    };
  const a = layer(1500, 40, 100, 10, 24, 0.7),
    b = layer(2600, 24, 90, 1.5, 4, 0.35),
    d = layer(260, 120, 240, 34, 70, 0.8);
  const [c, g] = canvas(S, S),
    im = g.createImageData(S, S);
  for (let i = 0; i < a.length; i += 4) {
    im.data[i] = a[i];
    im.data[i + 1] = b[i];
    im.data[i + 2] = d[i];
    im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}

// ---------------------------------------------------------------- forms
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
// Give a geometry a vertex colour: `hex` times any shade it already carries.
export function tint(geo, hex = 0xffffff) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count;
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
// Move a geometry: rotate (XYZ order, radians), then translate.
export function at(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
}
export const cyl = (r0, r1, h, seg = 16, hex = 0xffffff, open = false) => tint(new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), hex);
export const torus = (r, tube, hex = 0xffffff, seg = 24, tseg = 8, arc = Math.PI * 2) => tint(new THREE.TorusGeometry(r, tube, tseg, seg, arc), hex);
export const ball = (r, hex = 0xffffff, w = 12, h = 8) => tint(new THREE.SphereGeometry(r, w, h), hex);
export function scaled(geo, x, y, z) { geo.scale(x, y, z); return geo; }
export function uvRect(geo, [u0, v0, u1, v1]) {
  const a = geo.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, mix(u0, u1, a.getX(i)), mix(v0, v1, a.getY(i)));
  return geo;
}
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
/** How a part is painted, as `_mat` in src/look.glsl: gloss, metal, glow. One mesh can so hold glaze, brass and wax. */
export function finish(geo, gloss = 0.2, metal = 0, glow = 0) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([gloss, metal, glow], i * 3);
  geo.setAttribute('_mat', new THREE.BufferAttribute(a, 3));
  return geo;
}
/** A part too small or too hidden to be worth an outline of its own. */
export const plain = (geo) => { geo.userData.plain = true; return geo; };
// Lathe from [radius, y, shade?] points. Shade (default 1) is baked into the vertex colour: painted
// shadow in the grooves, worn light on the ridges.
export function lathe(profile, segments, hex = 0xffffff, gloss = 0.2, metal = 0, glow = 0) {
  const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const n = geo.attributes.position.count, shade = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) shade[i * 3] = profile[i % profile.length][2] ?? 1;
  geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  return finish(tint(geo, hex), gloss, metal, glow);
}
/** Hand-made: a slow three-dimensional wobble, the same for vertices that share a place. */
export function wonk(geo, amp = 0.001, f = 60, s = 0) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    p.setXYZ(
      i,
      x + amp * (Math.sin(y * f + s) + 0.6 * Math.sin(z * f * 1.7 + s * 2.1)),
      y + amp * 0.5 * (Math.sin(x * f * 0.9 + s * 1.3) + Math.sin(z * f * 1.1 + s)),
      z + amp * (Math.sin(y * f * 1.1 + s * 1.7) + 0.6 * Math.sin(x * f * 1.5 + s)),
    );
  }
  return geo;
}
/**
 * Flutes a turned form between heights y0 and y1: `n` full round lobes with a crease between each two. Give the
 * lathe a multiple of 2n segments, six to a lobe or more, so that the creases fall on its columns and the lobes stay round.
 */
export function flute(geo, n, amp, y0 = -1, y1 = 9, sharp = 1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      k = smooth(y0, y0 + 0.004, y) * smooth(y1, y1 - 0.004, y);
    const w = Math.abs(Math.cos((Math.atan2(z, x) * n) / 2)) ** sharp,
      m = 1 + amp * k * (w - 0.5);
    p.setX(i, x * m);
    p.setZ(i, z * m);
  }
  geo.computeVertexNormals();
  return closeSeams(geo);
}
/** A box with worn, paler edges. */
export function rbox(w, h, d, r, hex, { gloss = 0.15, metal = 0, glow = 0, seg = 1, edge = 1.35, uv } = {}) {
  const geo = new RoundedBoxGeometry(w, h, d, seg, r),
    p = geo.attributes.position,
    n = p.count,
    sh = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const near = (Math.abs(p.getX(i)) > w / 2 - r * 0.9 ? 1 : 0) + (Math.abs(p.getY(i)) > h / 2 - r * 0.9 ? 1 : 0) + (Math.abs(p.getZ(i)) > d / 2 - r * 0.9 ? 1 : 0);
    sh[i * 3] = near > 1 ? edge : 1;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(sh, 3));
  tint(geo, hex);
  if (uv) {
    const a = geo.attributes.uv,
      q = geo.attributes.normal;
    for (let i = 0; i < n; i++) {
      const top = Math.abs(q.getY(i)) > 0.7,
        r4 = top ? uv.top : uv.side;
      const u = p.getX(i) / w + 0.5,
        v = top ? 0.5 - p.getZ(i) / d : p.getY(i) / h + 0.5;
      a.setXY(i, mix(r4[0], r4[2], u), mix(r4[1], r4[3], v));
    }
  }
  return finish(geo, gloss, metal, glow);
}
export const std = (name, opts) => new THREE.MeshStandardMaterial({ name, roughness: 0.8, metalness: 0, ...opts });
/**
 * Merges parts into one mesh, one draw call. With `line` above 0 it draws its own outline in the same call: the parts
 * again, turned inside out, which the vertex shader swells by `_hull`.
 */
export function merge(name, parts, material, line = 0) {
  const shells = line ? parts.filter((g) => !g.userData.plain) : [];
  for (const g of parts) {
    if (!g.attributes.color) tint(g);
    if (!g.attributes._mat) finish(g);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  }
  const all = [...parts, ...shells], total = all.reduce((n, g) => n + g.attributes.position.count, 0);
  const geo = new THREE.BufferGeometry();
  for (const key of ['position', 'normal', 'uv', 'color', '_mat']) {
    const size = key === 'uv' ? 2 : 3, a = new Float32Array(total * size);
    let at = 0;
    for (const g of all) {
      a.set(g.attributes[key].array.subarray(0, g.attributes.position.count * size), at);
      at += g.attributes.position.count * size;
    }
    geo.setAttribute(key, new THREE.BufferAttribute(a, size));
  }
  const index = [];
  let base = 0;
  all.forEach((g, k) => {
    for (let i = 0; i < g.index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => g.index.getX(i + j) + base);
      index.push(a, ...(k < parts.length ? [b, c] : [c, b]));
    }
    base += g.attributes.position.count;
  });
  geo.setIndex(index);
  if (shells.length) {
    const first = total - shells.reduce((n, g) => n + g.attributes.position.count, 0), hull = new Float32Array(total);
    hull.fill(line, first);
    geo.setAttribute('_hull', new THREE.BufferAttribute(hull, 1));
    closeSeams(geo, first);
  }
  return mesh(name, geo, material);
}
/** One normal for all vertices that share a place, from vertex `first` on: a shell that swells must not tear at an edge. */
function closeSeams(geo, first = 0) {
  const p = geo.attributes.position, normal = geo.attributes.normal, places = new Map();
  for (let i = first; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 2e4)).join();
    const place = places.get(key) ?? places.set(key, { sum: new THREE.Vector3(), at: [] }).get(key);
    place.sum.add(new THREE.Vector3().fromBufferAttribute(normal, i));
    place.at.push(i);
  }
  for (const { sum, at } of places.values()) {
    if (at.length < 2) continue;
    sum.normalize();
    for (const i of at) normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
  return geo;
}
/** Turns a geometry inside out. */
export const flip = (g) => {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  const a = g.index;
  for (let i = 0; i < a.count; i += 3) {
    const t = a.getX(i + 1);
    a.setX(i + 1, a.getX(i + 2));
    a.setX(i + 2, t);
  }
};
/** Blended, so that the app gives it src/glass.ts and no shadow. */
export const glass = (name) => new THREE.MeshStandardMaterial({ name, transparent: true, opacity: 0.3, side: THREE.DoubleSide });
/** The width of an outline, against src/look.ts's own. */
export const LINE = 0.62;
export const HP = Math.PI / 2;
