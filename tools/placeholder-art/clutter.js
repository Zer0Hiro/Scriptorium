// Things on the desk that do nothing: books, scroll, keys, mat, loose papers, candle snuffer,
// reading lens. One draw call each (the lens has two). Original designs.
import * as THREE from 'three';
import {
  rand, R, pick, reseed, clamp, smooth, mix, noise, fbm, canvas, texture, pixels, readPixels, dab, strokes, blob, surface, bandsORM,
  mesh, group, lathe, at, merged, box, cyl, torus, ball, sheet, std, uvRect, scaled,
} from './lib.js';

// ---------------------------------------------------------------- books
// Two closed books, the smaller lying askew on the larger. Spines toward -Z, long side along X.
// Origin: centre of the lower book's footprint, on the desk. BOOKS.top is where things rest on the stack.
export const BOOKS = { top: 0.07 };
export function books() {
  reseed('books');
  const S = 512, CW = S, CH = Math.round(S * 0.6); // cover on the top 60%, plain leather and page edges below
  const [c, g] = canvas(S, S);
  pixels(g, (x, y) => {
    if (x > S / 2 && y > CH + 6) { // page edges
      const t = 0.86 + 0.1 * fbm(x * 0.02, y * 0.6, 2, 121) + (y % 3 === 0 ? -0.1 : 0.03);
      return [236 * t, 220 * t, 182 * t];
    }
    const t = 0.72 + 0.4 * fbm(x * 0.014, y * 0.014, 5, 122) + 0.1 * (fbm(x * 0.2, y * 0.2, 2, 123) - 0.5); // leather
    return [clamp(236 * t, 0, 255), clamp(222 * t, 0, 255), clamp(206 * t, 0, 255)];
  });
  strokes(g, 260, S, S, { len: [20, 90], width: [6, 20], spread: 1.6, palette: ['40,24,16', '255,244,226', '90,60,44'], alpha: [0.03, 0.08] });
  const tool = (draw) => { // blind tooling: a pressed line, dark with a lit lower lip
    for (const [o, st] of [[1.2, 'rgba(255,246,230,0.4)'], [0, 'rgba(34,18,10,0.6)']]) { g.save(); g.translate(o, o); g.strokeStyle = st; draw(); g.restore(); }
  };
  g.lineWidth = 2.4;
  tool(() => g.strokeRect(22, 20, CW - 44, CH - 40));
  tool(() => g.strokeRect(30, 28, CW - 60, CH - 56));
  g.lineWidth = 1.6;
  tool(() => g.strokeRect(54, 50, CW - 108, CH - 100));
  const mx = CW / 2, my = CH / 2;
  tool(() => { // centrepiece: four leaves around a small knot
    for (let k = 0; k < 4; k++) {
      g.save(); g.translate(mx, my); g.rotate(k * Math.PI / 2);
      g.beginPath(); g.moveTo(0, -12); g.quadraticCurveTo(22, -40, 0, -78); g.quadraticCurveTo(-22, -40, 0, -12); g.moveTo(0, -18); g.lineTo(0, -70); g.stroke();
      g.restore();
    }
    g.beginPath(); g.arc(mx, my, 9, 0, 6.3); g.stroke();
  });
  for (const [cx, cy] of [[54, 50], [CW - 54, 50], [54, CH - 50], [CW - 54, CH - 50]]) tool(() => { g.beginPath(); g.arc(cx, cy, 9, 0, 6.3); g.stroke(); });
  for (let i = 0; i < 40; i++) dab(g, R(0, CW), R(0, CH), R(6, 26), '30,16,10', R(0.06, 0.16)); // handling
  g.lineWidth = 14; g.strokeStyle = 'rgba(255,236,206,0.22)'; g.strokeRect(2, 2, CW - 4, CH - 4); // wear along the cover's edges

  const COVER = [0.01, 0.41, 0.99, 0.99], LEATHER = [0.04, 0.04, 0.46, 0.36], PAGES = [0.54, 0.04, 0.96, 0.36];
  const book = (w, h, d, leather, brassy) => {
    const cover = { all: LEATHER, py: COVER, ny: COVER }, B = 0xb48a42;
    const parts = [
      at(box(w, 0.0045, d, cover, leather), 0, h - 0.00225, 0), at(box(w, 0.0045, d, cover, leather), 0, 0.00225, 0),
      at(box(w, h, 0.005, { all: LEATHER }, leather), 0, h / 2, -d / 2 + 0.0025), // spine
      at(box(w - 0.012, h - 0.009, d - 0.011, { all: PAGES }), 0, h / 2, 0.0015),
    ];
    for (const sx of [-0.36, -0.12, 0.12, 0.36]) parts.push(at(box(0.007, h + 0.0016, 0.007, { all: LEATHER }, leather), sx * w, h / 2, -d / 2 + 0.002)); // raised bands
    if (brassy) {
      for (const sx of [-0.28, 0.28]) { // clasps over the fore-edge
        parts.push(at(box(0.014, 0.0016, 0.04, { all: LEATHER }, B), sx * w, h + 0.0008, d / 2 - 0.02), at(box(0.014, h * 0.7, 0.0016, { all: LEATHER }, B), sx * w, h * 0.65, d / 2 + 0.0008));
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(at(scaled(ball(0.0055, B, 10, 6), 1, 0.5, 1), sx * (w / 2 - 0.014), h, sz * (d / 2 - 0.014)));
    }
    return parts;
  };
  const lower = book(0.24, 0.04, 0.17, 0x6a2a1c, true);
  const upper = book(0.19, 0.03, 0.14, 0x3a4630, false).map((p) => at(p, 0.02, 0.04, 0.006, 0, 0.21));
  return group('books', merged('books_stack', [...lower, ...upper], std('books_leather', { map: texture(c), vertexColors: true, roughness: 0.6, metalness: 0 })));
}

// ---------------------------------------------------------------- scroll
// A rolled sheet tied with a faded ribbon, lying along X. Origin: centre, on the desk.
export function scroll() {
  reseed('scroll');
  const L = 0.19, PAPER = 0xe4d6b4, RIB = 0x4a5a70;
  const roll = (r0, r1, turns, len, hex) => sheet(22, 6, (u, v) => {
    const th = u * Math.PI * 2 * turns + 0.9, r = mix(r0, r1, u) * (1 + 0.07 * (v - 0.5) + 0.02 * Math.sin(v * 9 + u * 3));
    return [(v - 0.5) * len + 0.004 * Math.sin(u * 5), 0.0178 + r * Math.sin(th), r * Math.cos(th)];
  }, hex);
  const parts = [roll(0.0135, 0.0175, 1.18, L, PAPER), roll(0.0085, 0.0125, 1.1, L - 0.006, 0xcdb682), roll(0.004, 0.0075, 1.1, L - 0.012, 0xb89e6a)];
  parts.push(at(scaled(torus(0.0172, 0.0016, RIB, 22, 6), 1, 1, 3.2), 0.024, 0.0178, 0, 0, Math.PI / 2, 0)); // band round the roll
  parts.push(at(scaled(ball(0.0042, RIB, 8, 6), 1, 0.7, 1), 0.024, 0.036, 0.002));
  parts.push(sheet(6, 1, (u, v) => [0.024 + u * 0.05 + (v - 0.5) * 0.002, 0.035 * (1 - u) ** 2 + 0.0008, 0.004 + u * 0.03 + (v - 0.5) * 0.008], RIB)); // tails
  parts.push(sheet(6, 1, (u, v) => [0.024 - u * 0.02 + (v - 0.5) * 0.002, 0.035 * (1 - u) ** 2 + 0.0008, 0.004 + u * 0.05 + (v - 0.5) * 0.008], 0x40506a));
  return group('scroll', merged('scroll_roll', parts, std('scroll_paper', { map: texture(surface(256, { contrast: 0.2, scratches: 10, specks: 50, s: 131 })), vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide })));
}

// ---------------------------------------------------------------- keys
// Two iron keys on a ring, lying flat. Their bows are trefoils. Origin: centre of the ring, on the desk.
export function keys() {
  reseed('keys');
  const IRON = 0x6a6058;
  const flat = (geo) => geo.rotateX(Math.PI / 2);
  const key = (len, angle, bitTeeth) => {
    const parts = [at(cyl(0.0021, 0.0024, len, 8, IRON), 0.012 + len / 2, 0, 0, 0, 0, Math.PI / 2)];
    for (const [x, z] of [[0, 0], [-0.0085, 0.005], [-0.0085, -0.005]]) parts.push(at(flat(torus(0.0048, 0.0016, IRON, 14, 6)), 0.006 + x, 0, z)); // trefoil bow
    parts.push(at(ball(0.0034, IRON, 8, 6), 0.0125, 0, 0), at(ball(0.003, IRON, 8, 6), 0.012 + len * 0.62, 0, 0));
    parts.push(at(box(0.011, 0.003, 0.011, {}, IRON), 0.012 + len - 0.007, 0, 0.0065));
    for (let t = 0; t < bitTeeth; t++) parts.push(at(box(0.003, 0.003, 0.004, {}, IRON), 0.012 + len - 0.011 + t * 0.0045, 0, 0.0135));
    return parts.map((p) => at(p, 0, 0.003, 0, 0, angle).translate(Math.cos(-angle) * 0.019, 0, Math.sin(-angle) * 0.019));
  };
  const parts = [at(flat(torus(0.019, 0.0015, IRON, 30, 6)), 0, 0.0022, 0), ...key(0.074, -0.35, 2), ...key(0.056, 0.55, 1)];
  return group('keys', merged('keys_iron', parts, std('keys_iron', { map: texture(surface(256, { contrast: 0.45, scratches: 30, specks: 260, s: 141 })), vertexColors: true, roughness: 0.5, metalness: 0.75 })));
}

// ---------------------------------------------------------------- mat
// A worn woven mat, 0.28 x 0.36, fringed at the short ends. Origin: centre, on the desk.
export function mat() {
  reseed('mat');
  const TW = 512, TH = 658, FR = 34; // fringe rows at each end
  const [c, g] = canvas(TW, TH);
  const MADDER = '#632a20', INDIGO = '#27344e', OCHRE = '#a07a3a', CREAM = '#b9a67e', UMBER = '#2a1810';
  g.fillStyle = MADDER;
  g.fillRect(0, FR, TW, TH - FR * 2);
  const band = (y, h, col) => { g.fillStyle = col; g.fillRect(0, y, TW, h); g.fillRect(0, TH - y - h, TW, h); };
  band(FR, 10, UMBER); band(FR + 10, 22, INDIGO); band(FR + 32, 5, CREAM); band(FR + 37, 14, OCHRE); band(FR + 51, 5, UMBER);
  for (let x = 0; x < TW; x += 22) { // a running row of small arrowheads in the indigo band
    for (const y of [FR + 21, TH - FR - 21]) { g.fillStyle = CREAM; g.beginPath(); g.moveTo(x + 4, y + 6); g.lineTo(x + 11, y - 6); g.lineTo(x + 18, y + 6); g.fill(); }
  }
  g.fillStyle = UMBER; g.fillRect(0, FR, 12, TH - FR * 2); g.fillRect(TW - 12, FR, 12, TH - FR * 2);
  g.fillStyle = OCHRE; g.fillRect(12, FR + 56, 6, TH - FR * 2 - 112); g.fillRect(TW - 18, FR + 56, 6, TH - FR * 2 - 112);
  const stepped = (cx, cy, n, s, col) => { g.fillStyle = col; for (let k = 0; k < n; k++) g.fillRect(cx - (n - k) * s, cy - (k + 1) * s, (n - k) * 2 * s, (2 * k + 2) * s); };
  for (let row = 0; row < 3; row++) { // field: stepped lozenges, nested
    for (let colI = 0; colI < 2; colI++) {
      const cx = TW * (0.28 + 0.44 * colI), cy = TH * (0.25 + 0.25 * row), odd = (row + colI) % 2;
      stepped(cx, cy, 7, 9, odd ? INDIGO : UMBER);
      stepped(cx, cy, 5, 9, odd ? OCHRE : CREAM);
      stepped(cx, cy, 3, 9, odd ? MADDER : INDIGO);
      stepped(cx, cy, 1, 7, odd ? CREAM : OCHRE);
    }
  }
  for (let row = 0; row < 4; row++) { // small crosses between them
    const cy = TH * (0.125 + 0.25 * row);
    for (const cx of [TW * 0.5, TW * 0.08, TW * 0.92]) { g.fillStyle = OCHRE; g.fillRect(cx - 12, cy - 4, 24, 8); g.fillRect(cx - 4, cy - 12, 8, 24); }
  }
  const src = readPixels(g);
  pixels(g, (x, y) => {
    const i = (y * TW + x) * 4;
    if (y < FR || y >= TH - FR) { // fringe: knotted tassels of uneven length
      const tassel = Math.floor(x / 9), len = FR * (0.7 + 0.3 * noise(tassel * 0.6, y < FR ? 0 : 5, 151)), d = y < FR ? FR - y : y - (TH - FR - 1);
      const on = x % 9 < 6 && d < len, t = 0.75 + 0.3 * noise(x * 0.9, y * 0.2, 152);
      return [150 * t, 132 * t, 98 * t, on ? 255 : 0];
    }
    const wx = x + (noise(x * 0.05, y * 0.05, 153) - 0.5) * 3; // threads wander: no edge is ruler-straight
    const j = (y * TW + clamp(Math.round(wx), 0, TW - 1)) * 4;
    const rib = 0.86 + 0.14 * Math.sin(y * Math.PI / 1.5) + 0.08 * (noise(x * 0.5, y * 0.5, 154) - 0.5);
    const worn = smooth(0.42, 0.75, fbm(x * 0.008, y * 0.008, 3, 155)) * 0.6, t = rib * (0.82 + 0.3 * fbm(x * 0.02, y * 0.02, 3, 156));
    return [mix(src[j] * t, 120, worn), mix(src[j + 1] * t, 104, worn), mix(src[j + 2] * t, 84, worn), 255];
  });
  const geo = sheet(14, 18, (u, v) => [(u - 0.5) * 0.28, 0.0012 + 0.0022 * fbm(u * 3, v * 4, 2, 157) + (v < 0.06 || v > 0.94 ? 0.001 : 0), (v - 0.5) * 0.36]);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return group('mat', mesh('mat_weave', geo, std('mat_weave', { map: texture(c, { jpeg: false }), alphaTest: 0.5, roughness: 1, metalness: 0, side: THREE.DoubleSide })));
}

// ---------------------------------------------------------------- papers
// Two loose leaves, one across the other: a page of notes and a geometer's sketch. Illegible on
// purpose. Origin: centre of the lower leaf, on the desk.
export function papers() {
  reseed('papers');
  const S = 512;
  const [c, g] = canvas(S * 2, S);
  const leaf = (ox, s) => {
    const [cm, m] = canvas(S, S);
    m.beginPath();
    for (let i = 0; i < 400; i++) {
      const t = i / 400, d = 6 + 10 * fbm(t * 14, 0, 3, s) + 5 * noise(t * 120, 0, s + 1), q = t * 4;
      const [x, y] = q < 1 ? [q * S, d] : q < 2 ? [S - d, (q - 1) * S] : q < 3 ? [S - (q - 2) * S, S - d] : [d, S - (q - 3) * S];
      if (i) m.lineTo(x, y); else m.moveTo(x, y);
    }
    m.fill();
    const mk = readPixels(m);
    const [cl, lg] = canvas(S, S);
    pixels(lg, (x, y) => {
      const t = 0.88 + 0.16 * fbm(x * 0.008, y * 0.008, 4, s + 2), e = smooth(40, 0, Math.min(x, y, S - x, S - y)) * 0.35;
      return [232 * t * (1 - e), 214 * t * (1 - e * 1.2), 172 * t * (1 - e * 1.7), mk[(y * S + x) * 4 + 3]];
    });
    g.drawImage(cl, ox, 0);
  };
  leaf(0, 161);
  leaf(S, 171);
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(52,30,14,0.75)';
  for (let row = 0; row < 13; row++) { // notes: word-shaped scribble, no letters
    let x = 70 + R(0, 20);
    const y = 70 + row * 29, end = row === 12 ? 250 : 440;
    while (x < end) {
      const wlen = R(18, 58);
      g.beginPath();
      g.moveTo(x, y);
      for (let d = 0; d < wlen; d += 3) g.lineTo(x + d, y + Math.sin(d * R(0.9, 1.3)) * R(1.5, 4.5) - (rand() < 0.1 ? 7 : 0));
      g.lineWidth = R(1, 1.7);
      g.stroke();
      x += wlen + R(8, 14);
    }
  }
  g.lineWidth = 1.5; // sketch: a circle, the square in it, and the sight-lines of some instrument
  const cx = S + 250, cy = 240;
  g.beginPath(); g.arc(cx, cy, 130, 0, 6.3); g.stroke();
  g.beginPath(); g.arc(cx, cy, 88, 0.3, 5.1); g.stroke();
  g.beginPath(); for (let k = 0; k <= 4; k++) { const an = k * Math.PI / 2 + 0.4; g.lineTo(cx + Math.cos(an) * 130, cy + Math.sin(an) * 130); } g.stroke();
  for (const an of [0.9, 2.2, 3.9, 5.3]) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(an) * 170, cy + Math.sin(an) * 170); g.stroke(); }
  for (let k = 0; k < 24; k++) { const an = k * 0.2618; g.beginPath(); g.moveTo(cx + Math.cos(an) * 130, cy + Math.sin(an) * 130); g.lineTo(cx + Math.cos(an) * 138, cy + Math.sin(an) * 138); g.stroke(); }
  for (let i = 0; i < 12; i++) dab(g, R(0, S * 2), R(0, S), R(10, 40), '130,90,40', R(0.05, 0.14));
  dab(g, S + 400, 420, 16, '14,8,6', 0.8);

  const a = uvRect(sheet(8, 10, (u, v) => [(u - 0.5) * 0.2, 0.0008 + 0.0016 * fbm(u * 2, v * 2, 2, 162), (0.5 - v) * 0.26]), [0, 0, 0.5, 1]);
  const b = uvRect(sheet(8, 8, (u, v) => [(u - 0.5) * 0.16, 0.0026 + 0.0022 * fbm(u * 2 + 4, v * 2, 2, 163) + 0.008 * smooth(0.7, 1, u) * smooth(0.7, 1, v), (0.5 - v) * 0.16]), [0.5, 0, 1, 1]);
  at(b, -0.05, 0, -0.035, 0, 0.5);
  return group('papers', merged('papers_leaves', [a, b], std('papers_leaves', { map: texture(c, { jpeg: false }), alphaTest: 0.5, roughness: 0.9, metalness: 0, side: THREE.DoubleSide })));
}

// ---------------------------------------------------------------- snuffer
// A brass candle snuffer lying on its side: a cone on a long stem with a curled end.
// Origin: under the cone, on the desk. The stem runs toward +X.
export function snuffer() {
  reseed('snuffer');
  const B = 0xcda050;
  const cone = lathe([[0.0125, 0, 0.5], [0.0132, 0.001, 1.3], [0.011, 0.008, 1.1], [0.006, 0.022, 0.95], [0.0022, 0.031, 1.1], [0.0026, 0.033, 1.3], [0, 0.0345, 1.1]], 24, B);
  at(cone, 0, 0.0132, 0, 0, 0, Math.PI / 2 + 0.12);
  const stem = at(cyl(0.0014, 0.0017, 0.105, 8, B), 0.046, 0.0085, 0.004, 0, 0, Math.PI / 2 - 0.1);
  const curl = at(torus(0.0075, 0.0014, B, 18, 6, Math.PI * 1.55), 0.099, 0.003, 0.0105, Math.PI / 2, 0, 0);
  return group('snuffer', merged('snuffer_brass', [cone, stem, curl], std('snuffer_brass', { map: texture(surface(128, { contrast: 0.24, scratches: 20, specks: 20, s: 181 })), vertexColors: true, roughness: 0.38, metalness: 0.85, side: THREE.DoubleSide })));
}

// ---------------------------------------------------------------- reading lens
// A lens in a brass rim with a turned handle, lying flat. Origin: under the centre of the glass.
// The handle runs toward +X.
export function lens() {
  reseed('lens');
  const B = 0xcda050, WOOD = 0x5c3018;
  const profile = [[0, 0.03, 1], [0.0034, 0.03, 1.2], [0.0036, 0.04, 1], [0.0048, 0.043, 0.7], [0.0062, 0.06, 1.1], [0.0058, 0.085, 1], [0.0036, 0.098, 0.85], [0.0044, 0.101, 1.2], [0, 0.103, 1]];
  const handle = lathe(profile, 14, 0xffffff);
  const col = handle.attributes.color, cb = new THREE.Color(B), cw = new THREE.Color(WOOD);
  for (let i = 0; i < col.count; i++) { const cc = i % profile.length < 3 ? cb : cw, s = col.getX(i); col.setXYZ(i, cc.r * s, cc.g * s, cc.b * s); }
  at(handle, 0, 0.005, 0, 0, 0, -Math.PI / 2);
  const rim = at(torus(0.0285, 0.0026, B, 36, 8), 0, 0.005, 0, Math.PI / 2);
  const orm = bandsORM([[1, 0.4, 0.6]]);
  const frame = merged('lens_frame', [rim, handle], std('lens_frame', { map: texture(surface(128, { contrast: 0.24, scratches: 20, specks: 20, s: 191 })), vertexColors: true, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 }));
  const [c, g] = canvas(128, 128);
  g.fillStyle = 'rgba(190,214,204,0.12)';
  g.fillRect(0, 0, 128, 128);
  const gr = g.createRadialGradient(64, 64, 30, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(214,236,226,0.3)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,246,226,0.55)';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath(); g.arc(64, 64, 44, 3.5, 4.5); g.stroke();
  const disc = new THREE.CircleGeometry(0.0275, 28);
  at(disc, 0, 0.0052, 0, -Math.PI / 2);
  const glass = mesh('lens_glass', disc, std('lens_glass', { map: texture(c, { jpeg: false }), transparent: true, depthWrite: false, roughness: 0.06, metalness: 0 }));
  return group('lens', frame, glass);
}
