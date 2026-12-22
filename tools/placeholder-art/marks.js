// Drawing shared by the painters: contact shade, vines, small creatures, stars, torn edges, weaving.
import { rand, R, pick, smooth, mix, noise, fbm, texture, pixels, at, sheet, flip } from './lib.js';
import { LAYOUT } from './layout.js';

/** What the desk's texture covers: its width across x, and its near-to-far depth from z on. Metres. */
export const DESK = { w: 1.36, z: -0.38, d: 0.85 };
/** A place on the desk in the texture's own pixels. */
export const dx = (m, W = 2048) => (m / DESK.w + 0.5) * W, dy = (z, H = 1280) => ((z - DESK.z) / DESK.d) * H;
// where each thing covers the desk: width, depth, darkness, and 1 for a round foot
const FOOT = {
  parchment: [0.325, 0.425, 0.6],
  lamp: [0.096, 0.096, 1, 1],
  inkwell: [0.092, 0.092, 1, 1],
  coffer: [0.155, 0.1, 1],
  brazier: [0.1, 0.1, 0.8, 1],
  candle: [0.096, 0.096, 1, 1],
  cup: [0.052, 0.052, 0.95, 1],
  seal: [0.09, 0.045, 0.9],
  mat: [0.27, 0.33, 0.6],
  books: [0.24, 0.17, 1],
  scroll: [0.19, 0.034, 0.85],
  papers: [0.19, 0.25, 0.5],
};
/** Painted contact shade: where a thing stands the desk is dark, with a soft brushy rim. */
export function contact(g, rgb, alpha = 0.75, blur = 16, grow = 0.004) {
  const TW = g.canvas.width,
    TH = g.canvas.height,
    m = TW / DESK.w,
    mz = TH / DESK.d;
  g.save();
  g.filter = `blur(${blur}px)`;
  for (const { name, pos, rotY = 0 } of LAYOUT) {
    const f = FOOT[name];
    if (!f) continue;
    g.save();
    g.translate(dx(pos[0], TW), dy(pos[2], TH));
    g.scale(1, mz / m);
    g.rotate((-rotY * Math.PI) / 180);
    g.fillStyle = `rgba(${rgb},${alpha * f[2]})`;
    g.beginPath();
    const w = (f[0] / 2 + grow) * m,
      h = (f[1] / 2 + grow) * m;
    if (f[3]) g.ellipse(0, 0, w, h, 0, 0, 7);
    else g.rect(-w, -h, w * 2, h * 2);
    g.fill();
    g.restore();
  }
  g.restore();
}
export function star(g, x, y, r, n = 5, k = 0.42, a = 0) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const q = i % 2 ? r * k : r,
      t = a + (i * Math.PI) / n - Math.PI / 2;
    g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q);
  }
  g.closePath();
}
export function crescent(g, x, y, r, a = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.beginPath();
  g.arc(0, 0, r, 0.75, 5.53);
  g.arc(r * 0.5, 0, r * 0.76, 5.05, 1.23, true);
  g.closePath();
  g.restore();
}
/** A leaf of a manuscript vine: `kind` ivy (three lobes), leaf, bud. */
export function leaf(g, x, y, s, a, kind, fill, vein) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.fillStyle = fill;
  g.beginPath();
  if (kind === 'ivy') {
    g.moveTo(0, 0);
    g.bezierCurveTo(s * 0.1, -s * 0.9, s * 0.7, -s * 0.95, s * 0.75, -s * 0.45);
    g.quadraticCurveTo(s * 1.1, -s * 0.5, s * 1.55, 0);
    g.quadraticCurveTo(s * 1.1, s * 0.5, s * 0.75, s * 0.45);
    g.bezierCurveTo(s * 0.7, s * 0.95, s * 0.1, s * 0.9, 0, 0);
  } else {
    g.moveTo(0, 0);
    g.bezierCurveTo(s * 0.4, -s * 0.7, s * 1.2, -s * 0.5, s * 1.7, 0);
    g.bezierCurveTo(s * 1.2, s * 0.45, s * 0.4, s * 0.5, 0, 0);
  }
  g.fill();
  if (vein) {
    g.strokeStyle = vein;
    g.lineWidth = Math.max(0.8, s * 0.09);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(s * 0.7, -s * 0.08, s * 1.35, 0);
    g.stroke();
  }
  g.restore();
}
/** A stem through `pts` that throws spirals to either side, each ending in a leaf or a berry. */
export function vine(
  g, pts,
  { every = 70, size = 26, stem = '#444', lw = 2.4, leaves = ['#355'], berry = ['#a33'], dots = null, vein = null, turns = 1.35, onGold = null } = {},
) {
  const P = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < 24; k++) {
      const t = k / 24,
        f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
      P.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  P.push(pts.at(-1));
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = stem;
  g.lineWidth = lw;
  g.beginPath();
  P.forEach(([x, y]) => g.lineTo(x, y));
  g.stroke();
  let d = every * 0.5,
    side = 1;
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1],
      [bx, by] = P[i];
    d += Math.hypot(bx - ax, by - ay);
    if (d < every) continue;
    d = 0;
    side = -side;
    const dir = Math.atan2(by - ay, bx - ax),
      s = size * R(0.8, 1.15);
    let x = bx,
      y = by,
      a = dir + side * 0.5;
    const n = 26,
      tot = turns * 6.283;
    g.strokeStyle = stem;
    g.lineWidth = lw * 0.72;
    g.beginPath();
    g.moveTo(x, y);
    const out = [];
    for (let k = 0; k < n; k++) {
      const u = k / n,
        step = s * 0.34 * (1 - u * 0.72);
      a += ((side * tot) / n) * (0.55 + u * 0.9);
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      g.lineTo(x, y);
      out.push([x, y, a]);
    }
    g.stroke();
    const b = out[5],
      e = out[13];
    leaf(g, b[0], b[1], s * 0.34, b[2] - side * 1.1, 'leaf', pick(leaves), vein);
    leaf(g, e[0], e[1], s * 0.3, e[2] - side * 1.2, pick(['ivy', 'leaf']), pick(leaves), vein);
    if (rand() < 0.55) {
      g.fillStyle = pick(berry);
      g.beginPath();
      g.arc(x, y, s * 0.2, 0, 7);
      g.fill();
      if (onGold) onGold(x, y, s * 0.2);
    } else leaf(g, x, y, s * 0.36, a, 'ivy', pick(leaves), vein);
    if (dots)
      for (let q = 0; q < 3; q++) {
        const w = R(0, 6.3),
          rr = s * R(1.1, 1.7),
          X = bx + Math.cos(w) * rr,
          Y = by + Math.sin(w) * rr;
        g.fillStyle = dots;
        g.beginPath();
        g.arc(X, Y, s * 0.075, 0, 7);
        g.fill();
        if (onGold) onGold(X, Y, s * 0.075);
      }
  }
}
/** Marginalia: a hare reading, a snail, a moth. Line drawings filled flat. `s` is about half its height in px. */
export function hare(g, x, y, s, { ink, fur, coat, flip = 1 }) {
  g.save();
  g.translate(x, y);
  g.scale((s * flip) / 50, s / 50);
  g.lineWidth = 2.6;
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = ink;
  const f = (c) => {
    g.fillStyle = c;
    g.fill();
    g.stroke();
  };
  for (const [a, l] of [[-0.32, 46], [0.02, 50]]) {
    g.save();
    g.translate(2, -26);
    g.rotate(a);
    g.beginPath();
    g.moveTo(-5, 0);
    g.quadraticCurveTo(-11, -l * 0.6, -1, -l);
    g.quadraticCurveTo(10, -l * 0.55, 5, 0);
    g.closePath();
    f(fur);
    g.restore();
  }
  g.beginPath();
  g.moveTo(-20, 44);
  g.quadraticCurveTo(-30, 6, -8, -6);
  g.quadraticCurveTo(14, -10, 18, 14);
  g.quadraticCurveTo(24, 34, 20, 44);
  g.closePath();
  f(coat);
  g.beginPath();
  g.ellipse(6, -20, 17, 14, 0.15, 0, 7);
  f(fur);
  g.beginPath();
  g.arc(11, -23, 2.2, 0, 7);
  g.fillStyle = ink;
  g.fill();
  g.beginPath();
  g.moveTo(22, -17);
  g.lineTo(18, -14);
  g.stroke();
  g.beginPath();
  g.moveTo(8, 6);
  g.quadraticCurveTo(22, 12, 30, 6);
  g.stroke();
  g.beginPath();
  g.moveTo(24, -4);
  g.lineTo(42, -10);
  g.lineTo(46, 8);
  g.lineTo(29, 14);
  g.closePath();
  f('#f6e8c8');
  g.beginPath();
  g.moveTo(29, 2);
  g.lineTo(39, -1);
  g.moveTo(31, 7);
  g.lineTo(41, 4);
  g.stroke();
  g.beginPath();
  g.ellipse(-24, 34, 8, 7, 0, 0, 7);
  f('#f3e6cf');
  g.beginPath();
  g.ellipse(10, 45, 14, 5, 0, 0, 7);
  f(fur);
  g.restore();
}
export function snail(g, x, y, s, { ink, shell, body, flip = 1 }) {
  g.save();
  g.translate(x, y);
  g.scale((s * flip) / 50, s / 50);
  g.lineWidth = 2.6;
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = ink;
  g.beginPath();
  g.moveTo(-48, 30);
  g.quadraticCurveTo(-20, 18, 10, 22);
  g.quadraticCurveTo(28, 22, 30, 0);
  g.quadraticCurveTo(32, -14, 42, -12);
  g.quadraticCurveTo(52, -8, 46, 6);
  g.quadraticCurveTo(44, 30, 26, 32);
  g.closePath();
  g.fillStyle = body;
  g.fill();
  g.stroke();
  for (const q of [0, 7]) {
    g.beginPath();
    g.moveTo(40 + q, -12);
    g.lineTo(43 + q * 1.6, -28);
    g.stroke();
    g.beginPath();
    g.arc(43 + q * 1.6, -29, 2.2, 0, 7);
    g.fillStyle = ink;
    g.fill();
  }
  g.beginPath();
  g.arc(-2, -2, 27, 0, 7);
  g.fillStyle = shell;
  g.fill();
  g.stroke();
  g.beginPath();
  for (let i = 0; i < 70; i++) {
    const t = (i / 70) * 13,
      r = 25 * (1 - i / 74);
    g.lineTo(-2 + Math.cos(t + 1.6) * r, -2 + Math.sin(t + 1.6) * r);
  }
  g.stroke();
  g.restore();
}
/** The sheet's outline: a deckle with a few tears, cut as alpha. Fills white. */
export function deckle(g, W, H, { tear = 5, seed = 3, depth = 1, whole = -1 } = {}) {
  // `whole` is a place along the edge, 0 to 1 clockwise from the top left, where no tear may be: it moves on
  const tears = Array.from({ length: tear }, () => [R(0, 1), R(12, 30), R(0.004, 0.009)]).map(([a, ...rest]) => [Math.abs(a - whole) < 0.03 ? a + 0.06 : a, ...rest]),
    per = 2 * (W + H),
    N = 1600;
  g.beginPath();
  for (let i = 0; i < N; i++) {
    const t = i / N,
      s = t * per;
    let d = (5 + 9 * fbm(t * 9, 0, 3, seed) + 7 * fbm(t * 70, 0, 2, seed + 1) + 3 * noise(t * 420, 0, seed + 2)) * depth;
    for (const [a, b, c] of tears) d += b * Math.max(0, 1 - Math.abs(t - a) / c);
    let x, y;
    const cl = (v, m) => Math.max(d, Math.min(m - d, v));
    if (s < W) {
      x = cl(s, W);
      y = d;
    } else if (s < W + H) {
      x = W - d;
      y = cl(s - W, H);
    } else if (s < 2 * W + H) {
      x = cl(W - (s - W - H), W);
      y = H - d;
    } else {
      x = d;
      y = cl(H - (s - 2 * W - H), H);
    }
    g.lineTo(x, y);
  }
  g.closePath();
  g.fillStyle = '#fff';
  g.fill();
}
/** Cloth: weaves the flat design in `src` into threads with a wandering edge, and a tasselled fringe at both ends. */
export function weave(g, src, FR, tassel, { rib = 0.16, light = 1, worn = 0.2, wornRGB = [150, 140, 130] } = {}) {
  const { width: W, height: H } = g.canvas,
    im = g.createImageData(W, H),
    d = im.data,
    T = 16;
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i += 4) {
      if (y < FR || y >= H - FR) {
        const e = y < FR ? FR - y : y - (H - FR - 1),
          k = Math.floor(x / T),
          cx = (k + 0.5) * T + (noise(k * 3.1, y < FR ? 0 : 9, 5) - 0.5) * 8 * (e / FR),
          len = FR * (0.78 + 0.2 * noise(k * 0.9, y < FR ? 2 : 7, 6)),
          w = e < 7 ? 4 : e < 12 ? 6 : 5 + (e / FR) * 2.5,
          on = Math.abs(x - cx) < w && e < len,
          t = (e > 7 && e < 12 ? 0.7 : 0.95) * (0.78 + 0.35 * noise(x * 0.9, y * 0.12, 8)),
          c = tassel;
        d[i] = c[0] * t;
        d[i + 1] = c[1] * t;
        d[i + 2] = c[2] * t;
        d[i + 3] = on ? 255 : 0;
        continue;
      }
      const wx = Math.max(0, Math.min(W - 1, Math.round(x + (noise(x * 0.06, y * 0.06, 153) - 0.5) * 5))),
        wy = Math.max(FR, Math.min(H - FR - 1, Math.round(y + (noise(x * 0.05, y * 0.07, 157) - 0.5) * 5))),
        j = (wy * W + wx) * 4;
      const st = Math.sin(((x + (Math.floor(y / 4) % 2) * 4) * Math.PI) / 4),
        r = 1 - rib + rib * (0.5 * st + 0.5 * Math.sin((y * Math.PI) / 2 + 0.5)),
        t = r * light * (0.86 + 0.26 * fbm(x * 0.02, y * 0.02, 3, 156)),
        w = smooth(0.5, 0.78, fbm(x * 0.009, y * 0.009, 3, 155)) * worn;
      d[i] = mix(src[j] * t, wornRGB[0], w);
      d[i + 1] = mix(src[j + 1] * t, wornRGB[1], w);
      d[i + 2] = mix(src[j + 2] * t, wornRGB[2], w);
      d[i + 3] = 255;
    }
  g.putImageData(im, 0, 0);
}
