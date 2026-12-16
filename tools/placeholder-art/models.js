// The writing set: desk, parchment, paperweights, oil lamp and its chimney, inkwell, quill, and the
// two loose textures. Built procedurally with three.js and exported as GLB by build.html.
// Each builder returns a Group whose origin is the pivot documented in CLAUDE.md.
import * as THREE from 'three';
import {
  rand, R, pick, reseed, clamp, smooth, mix, noise, fbm, canvas, texture, resized, blurred, pixels, readPixels, dab, dabs, strokes,
  blob, normalMap, surface, mesh, group, anchor, tint, lathe, at, merged, cyl, torus, ball, std, flameMesh, uvRect,
} from './lib.js';
import { LAYOUT } from './layout.js';

// ---------------------------------------------------------------- desk
// Six worn oak boards with real gaps between them. Origin: on the top surface, under the centre
// of the parchment. The top runs x -0.85..0.85, z -0.38..0.47. The texture covers x -0.68..0.68
// and mirrors beyond that, which only an ultrawide window ever shows.
// What each thing covers of the desk, for the contact shadows painted into the desk: [width along its own X,
// depth along its own Z, how dark, round]. Metres. Things that move or barely touch the desk have none.
const FOOTPRINTS = {
  parchment: [0.32, 0.42, 0.55], lamp: [0.096, 0.096, 0.9, true], inkwell: [0.09, 0.09, 0.9, true], coffer: [0.15, 0.095, 0.9],
  brazier: [0.1, 0.1, 0.75, true], candle: [0.094, 0.094, 0.9, true], cup: [0.05, 0.05, 0.85, true], seal: [0.11, 0.06, 0.8],
  mat: [0.27, 0.33, 0.5], books: [0.24, 0.17, 0.9], scroll: [0.19, 0.034, 0.75], papers: [0.19, 0.25, 0.45],
};
export function desk() {
  reseed('desk');
  const D = 0.85, T = 0.05, Z0 = -0.38, GAP = 0.003, TEXW = 1.36;
  const TW = 2048, TH = 1024;
  const widths = [0.128, 0.152, 0.118, 0.166, 0.142, 0.144];
  const joints = [[-0.3], [0.47], [-0.5], [0.38], [-0.25], [0.2]]; // butt joints, staggered (metres)
  const PX = (m) => (m / TEXW + 0.5) * TW, PY = (z) => ((z - Z0) / D) * TH;
  const tones = [[96, 68, 46], [108, 79, 55], [86, 60, 40], [118, 90, 64], [100, 73, 52], [90, 66, 48]];

  const boards = [];
  let z = Z0;
  widths.forEach((wd, b) => {
    const y0 = PY(z), y1 = PY(z + wd), cuts = [-1e9, ...joints[b].map(PX), 1e9];
    const segs = [];
    for (let s = 0; s < cuts.length - 1; s++) {
      const knots = [];
      if (rand() < 0.6) knots.push({ x: R(Math.max(cuts[s], 0) + 120, Math.min(cuts[s + 1], TW) - 120), y: mix(y0, y1, R(0.3, 0.7)), r: R(7, 15) });
      segs.push({ x0: cuts[s], x1: cuts[s + 1], tone: tones[(b * 2 + s * 3 + 1) % tones.length], seed: b * 10 + s, wave: R(18, 46), ringF: R(0.2, 0.42), knots });
    }
    boards.push({ z0: z, z1: z + wd, y0, y1, segs });
    z += wd;
  });
  const rowBoard = new Uint8Array(TH);
  for (let y = 0; y < TH; y++) rowBoard[y] = Math.max(0, boards.findIndex((bd) => y < bd.y1));

  const [ca, a] = canvas(TW, TH); // base colour
  const [ch, hg] = canvas(TW, TH); // height, turned into the normal map
  const [cr, rg] = canvas(TW, TH); // roughness as grey, packed into the ORM map
  const height = new Uint8ClampedArray(TW * TH), rough = new Uint8ClampedArray(TW * TH);
  pixels(a, (x, y) => {
    const bd = boards[rowBoard[y]];
    const sg = bd.segs.find((s) => x < s.x1);
    let gy = y + (fbm(x * 0.0016, y * 0.006, 2, sg.seed) - 0.5) * sg.wave, core = 0;
    for (const k of sg.knots) { // grain bends around a knot
      const dx = x - k.x, dy = y - k.y;
      gy += Math.sign(dy) * k.r * 1.5 * Math.exp(-(dx * dx) / (2 * (k.r * 4) ** 2) - (dy * dy) / (2 * (k.r * 2.2) ** 2));
      core = Math.max(core, Math.exp(-(dx * dx + dy * dy * 2.2) / (k.r * k.r)));
    }
    const n1 = fbm(x * 0.0035, gy * 0.08, 4, sg.seed + 1); // long streaks
    const n2 = fbm(x * 0.012, gy * 0.45, 3, sg.seed + 2); // fibres
    const line = smooth(0.5, 1, Math.sin(gy * sg.ringF + n1 * 7)) * (0.4 + n2); // growth rings
    const e = Math.min(y - bd.y0, bd.y1 - y, x - sg.x0, sg.x1 - x); // px to the nearest board edge
    const grime = smooth(12, 0, e) * (0.5 + fbm(x * 0.01, y * 0.03, 2, 91));
    const wear = smooth(0.5, 0.72, fbm(x * 0.0017, y * 0.0026, 3, 55)); // rubbed pale by sleeves
    const stain = smooth(0.52, 0.78, fbm(x * 0.0023 + 40, y * 0.003, 3, 77)); // old spills
    let t = 0.66 + 0.56 * n1 + 0.26 * (n2 - 0.5) - 0.36 * line;
    t *= (1 - 0.5 * grime) * (1 - 0.32 * stain) * (1 - 0.62 * core);
    let r = sg.tone[0] * t, g = sg.tone[1] * t, b = sg.tone[2] * t;
    const w = wear * 0.42 * (1 - stain);
    r = mix(r, 160 * (0.8 + 0.3 * n1), w);
    g = mix(g, 134 * (0.8 + 0.3 * n1), w);
    b = mix(b, 104 * (0.8 + 0.3 * n1), w);
    const i = y * TW + x;
    height[i] = 128 + (n2 - 0.5) * 70 - line * 46 - grime * 110 + wear * 10 - core * 40;
    rough[i] = 255 * (0.8 - 0.26 * wear + 0.12 * grime + 0.08 * stain - 0.1 * core);
    return [r, g, b];
  });
  pixels(hg, (x, y) => { const v = height[y * TW + x]; return [v, v, v]; });
  pixels(rg, (x, y) => { const v = rough[y * TW + x]; return [v, v, v]; });

  // one mark, three canvases: colour, height and roughness stay in register
  const mark = (path, { col, hgt, rgh, lw }) => {
    for (const [g, style] of [[a, col], [hg, hgt], [rg, rgh]]) {
      if (!style) continue;
      path(g);
      if (lw) { g.lineWidth = lw; g.strokeStyle = style; g.stroke(); } else { g.fillStyle = style; g.fill(); }
    }
  };
  for (const g of [a, hg, rg]) g.lineCap = 'round';
  // painterly pass: flat strokes along the grain in neighbouring hues
  strokes(a, 1500, TW, TH, { len: [30, 170], width: [5, 16], spread: 0.05,
    palette: ['92,58,34', '58,34,20', '132,94,60', '74,54,50', '112,82,42', '40,24,16'], alpha: [0.03, 0.085] });
  for (let i = 0; i < 2600; i++) { // pores and hairline checks
    const x = R(0, TW), y = R(0, TH), l = R(6, 44), dy = R(-1.5, 1.5), dark = rand() < 0.75;
    mark((g) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + dy); },
      { lw: R(0.6, 1.5), col: dark ? `rgba(26,13,6,${R(0.12, 0.4)})` : `rgba(220,176,124,${R(0.05, 0.16)})`, hgt: dark ? `rgba(0,0,0,${R(0.15, 0.4)})` : null });
  }
  for (const bd of boards) {
    for (let i = 0; i < 5; i++) { // cracks, mostly running in from a board end or a joint
      const sg = pick(bd.segs), fromEnd = rand() < 0.6 && sg.x0 > 0;
      const x = fromEnd ? sg.x0 + 2 : R(0, TW), y = mix(bd.y0, bd.y1, R(0.15, 0.85)), l = R(120, 520), ph = R(0, 6), amp = R(1, 5);
      mark((g) => { g.beginPath(); g.moveTo(x, y); for (let d = 12; d < l; d += 12) g.lineTo(x + d, y + Math.sin(d * 0.01 + ph) * amp - Math.sin(ph) * amp); },
        { lw: R(1, 2.6), col: `rgba(18,9,4,${R(0.45, 0.8)})`, hgt: 'rgba(0,0,0,0.7)', rgh: 'rgba(255,255,255,0.3)' });
    }
    for (const sg of bd.segs) {
      for (const k of sg.knots) {
        for (let q = 5; q > 0; q--) {
          mark((g) => { g.beginPath(); g.ellipse(k.x, k.y, k.r * q * 0.42, k.r * q * 0.26, 0, 0, Math.PI * 2); },
            { lw: 1.6, col: `rgba(24,11,5,${0.5 - q * 0.07})`, hgt: 'rgba(0,0,0,0.22)' });
        }
      }
      if (sg.x1 > TW) continue;
      mark((g) => { g.beginPath(); g.moveTo(sg.x1, bd.y0 + 2); g.lineTo(sg.x1 + R(-1, 1), bd.y1 - 2); }, // the joint itself
        { lw: 2.4, col: 'rgba(12,6,3,0.85)', hgt: 'rgba(0,0,0,0.9)' });
      for (const side of [-1, 1]) { // two hand-forged nails each side of the joint
        for (const v of [0.24, 0.77]) {
          const nx = sg.x1 + side * R(20, 26), ny = mix(bd.y0, bd.y1, v + R(-0.04, 0.04)), nr = R(4, 5.5);
          dab(a, nx + R(-3, 3), ny + 6, 20, '84,36,14', 0.3); // rust bleeding into the wood
          mark((g) => blob(g, nx, ny, nr, { wobble: 0.25 }), { col: 'rgba(22,16,13,0.95)', hgt: 'rgba(255,255,255,0.5)', rgh: 'rgba(110,110,110,1)' });
          dab(a, nx - 1.2, ny - 1.4, nr * 0.7, '150,128,104', 0.5);
        }
      }
    }
  }
  // ink: spilt around the inkwell's place, a ring where a wet pot once stood, a few strays
  const ink = (x, y, r, alpha = 0.92) => mark((g) => blob(g, x, y, r, { wobble: 0.45, squash: R(0.7, 1) }),
    { col: `rgba(12,7,6,${alpha})`, hgt: 'rgba(160,160,160,0.6)', rgh: 'rgba(60,60,60,0.95)' });
  const splatter = (mx, mz, n, spread, r0, r1) => {
    for (let i = 0; i < n; i++) {
      const an = R(0, 6.3), d = spread * rand() ** 1.6;
      ink(PX(mx) + Math.cos(an) * d, PY(mz) + Math.sin(an) * d * 0.8, R(r0, r1) * (1 - d / spread * 0.7));
    }
  };
  dab(a, PX(0.27), PY(-0.13), 120, '14,8,6', 0.22);
  splatter(0.245, -0.135, 5, 30, 7, 15);
  splatter(0.26, -0.13, 26, 120, 1.2, 4.5);
  splatter(-0.2, 0.31, 3, 18, 5, 10);
  splatter(-0.2, 0.31, 12, 70, 1, 3.5);
  splatter(0.22, 0.12, 9, 60, 1.2, 5);
  splatter(-0.5, -0.12, 7, 50, 1.5, 6);
  mark((g) => { g.beginPath(); g.ellipse(PX(0.215), PY(-0.255), 50, 40, 0.3, 0.4, 5.6); }, { lw: 4, col: 'rgba(14,8,6,0.4)', rgh: 'rgba(90,90,90,0.5)' });
  mark((g) => { g.beginPath(); g.ellipse(PX(0.217), PY(-0.254), 46, 37, 0.3, 1.2, 4.1); }, { lw: 2, col: 'rgba(14,8,6,0.3)' });
  // wax: red by the seal's place, tallow by the candle's
  const wax = (mx, mz, rgb, n) => {
    for (let i = 0; i < n; i++) {
      const x = PX(mx) + R(-70, 70), y = PY(mz) + R(-50, 50), r = R(2.5, 8);
      dab(a, x + 2, y + 3, r * 1.9, '10,5,3', 0.35);
      mark((g) => blob(g, x, y, r, { wobble: 0.2 }), { col: `rgba(${rgb},0.96)`, hgt: 'rgba(255,255,255,0.8)', rgh: 'rgba(70,70,70,1)' });
      dab(a, x - r * 0.3, y - r * 0.35, r * 0.55, '255,226,200', 0.5);
    }
  };
  wax(0.3, 0.215, '150,30,22', 7);
  wax(0.385, 0.11, '214,192,150', 5);
  // pale scratches across the grain
  for (let i = 0; i < 46; i++) {
    const x = R(0, TW), y = R(0, TH), an = R(-1.2, 1.2), l = R(20, 150);
    mark((g) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(an) * l, y + Math.sin(an) * l); },
      { lw: R(0.6, 1.4), col: `rgba(214,176,130,${R(0.1, 0.3)})`, hgt: 'rgba(0,0,0,0.25)' });
  }

  // Contact shadows: where a thing stands, the desk sees less of the room. Painted as occlusion for this layout,
  // so it darkens only the fill and the room's light, never the lamp's own. It costs no draw call and no texture.
  const OW = 1024, OH = 512, OX = (m) => (m / TEXW + 0.5) * OW, OY = (zz) => ((zz - Z0) / D) * OH, OM = OW / TEXW;
  const [cs, sg] = canvas(OW, OH);
  sg.fillStyle = '#fff';
  sg.fillRect(0, 0, OW, OH);
  for (const { name, pos, rotY = 0 } of LAYOUT) {
    const foot = FOOTPRINTS[name];
    if (!foot) continue;
    const [fw, fd, dark, round] = foot, grow = 0.006;
    sg.save();
    sg.translate(OX(pos[0]), OY(pos[2]));
    sg.rotate(-rotY * Math.PI / 180);
    sg.fillStyle = `rgba(0,0,0,${dark})`;
    sg.beginPath();
    if (round) sg.ellipse(0, 0, (fw / 2 + grow) * OM, (fd / 2 + grow) * OM, 0, 0, Math.PI * 2);
    else sg.rect(-(fw / 2 + grow) * OM, -(fd / 2 + grow) * OM, (fw + grow * 2) * OM, (fd + grow * 2) * OM);
    sg.fill();
    sg.restore();
  }
  const occl = readPixels(blurred(cs, 0.011 * OM).getContext('2d'));
  // ORM: occlusion in red, roughness in green, metalness (none) in blue
  const [co, og] = canvas(OW, OH);
  const rsrc = readPixels(resized(cr, OW, OH).getContext('2d'));
  pixels(og, (x, y) => [occl[(y * OW + x) * 4], rsrc[(y * OW + x) * 4], 0]);
  const orm = texture(co, { srgb: false, mirror: true });
  const wood = std('desk_wood', {
    map: texture(ca, { mirror: true }), normalMap: texture(normalMap(ch, 3.4), { srgb: false, mirror: true }),
    roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1, normalScale: new THREE.Vector2(1, 1),
  });

  // boards: a chamfered section pushed along X, the texture projected straight down
  const X0 = -0.85, X1 = 0.85, C = 0.0015, parts = [];
  for (const bd of boards) {
    const dy = R(-0.0007, 0.0007), za = bd.z0 + GAP / 2, zb = bd.z1 - GAP / 2;
    const sec = [[za, -T], [za, -C], [za + C, 0], [zb - C, 0], [zb, -C], [zb, -T]];
    const pos = [], uv = [];
    for (let i = 0; i < sec.length - 1; i++) {
      const [z0, y0] = sec[i], [z1, y1] = sec[i + 1];
      for (const [x, zz, yy] of [[X0, z0, y0], [X0, z1, y1], [X1, z0, y0], [X1, z0, y0], [X0, z1, y1], [X1, z1, y1]]) {
        pos.push(x, yy + dy, zz);
        uv.push(x / TEXW + 0.5, 1 - (zz - Z0) / D);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    parts.push(geo);
  }
  return group('desk', merged('desk_top', parts, wood));
}

// ---------------------------------------------------------------- parchment
// A 0.34 x 0.44 sheet lying on the desk, top edge toward -Z. Origin: centre of the sheet, on
// the desk surface. The middle (the text area) is dead flat and the least marked; the edge is
// torn and scorched (cut by the texture's alpha), and lifts where no weight holds it.
export const PAGE = { w: 0.34, h: 0.44, textW: 0.27, textH: 0.36, y: 0.0006 };
export const WEIGHTS = [[-0.142, -0.196], [-0.143, 0.197], [0.142, 0.196]]; // on the page, in its own space
export const SEAL_SPOT = [0.066, 0.199];
export function parchment() {
  reseed('parchment');
  const { w: W, h: H } = PAGE;
  const TW = 1024, TH = Math.round(TW * H / W), PPM = TW / W;

  // outline: walk the rim, pulling it in by a ragged amount; then bite out the burns
  const [cm, m] = canvas(TW, TH);
  const tears = Array.from({ length: 6 }, () => [R(0, 1), R(14, 40), R(0.004, 0.009)]);
  const inset = (t) => {
    let d = 5 + 9 * fbm(t * 9, 0, 3, 3) + 7 * fbm(t * 60, 0, 2, 4) + 3 * noise(t * 400, 0, 5);
    for (const [t0, depth, wd] of tears) d += depth * Math.max(0, 1 - Math.abs(t - t0) / wd);
    return d;
  };
  m.beginPath();
  const per = 2 * (TW + TH), N = 1400;
  for (let i = 0; i < N; i++) {
    const t = i / N, s = t * per, d = inset(t);
    let x, y;
    if (s < TW) { x = s; y = d; } else if (s < TW + TH) { x = TW - d; y = s - TW; } else if (s < 2 * TW + TH) { x = TW - (s - TW - TH); y = TH - d; } else { x = d; y = TH - (s - 2 * TW - TH); }
    const cx = Math.min(x, TW - x), cy = Math.min(y, TH - y); // round the corners off
    if (cx < 40 && cy < 40) { const k = (1 - Math.hypot(40 - cx, 40 - cy) / 40) * 0.5; x += (TW / 2 - x) * Math.max(0, -k) * 0.2; y += (TH / 2 - y) * Math.max(0, -k) * 0.2; }
    if (i) m.lineTo(x, y); else m.moveTo(x, y);
  }
  m.closePath();
  m.fillStyle = '#fff';
  m.fill();
  const [cb, bg] = canvas(TW, TH); // where fire reached
  const burns = [[TW, TH * 0.36, 44], [TW * 0.3, TH, 34], [0, TH * 0.63, 24], [TW * 0.33, 0, 26], [TW * 0.86, TH, 18]];
  m.globalCompositeOperation = 'destination-out';
  for (const [x, y, r] of burns) {
    blob(m, x, y, r, { wobble: 0.5 });
    m.fill();
    for (let i = 0; i < 4; i++) { blob(m, x + R(-r, r) * 1.2, y + R(-r, r) * 1.2, r * R(0.2, 0.45), { wobble: 0.5 }); m.fill(); }
    dab(bg, x, y, r * 3.2, '255,255,255', 1);
    dab(bg, x, y, r * 2, '255,255,255', 1);
  }
  const mask = readPixels(m), near = readPixels(blurred(cm, 7).getContext('2d')), far = readPixels(blurred(cm, 34).getContext('2d'));
  const burn = readPixels(bg);

  // crumple: Voronoi facets, each tilted its own way, creased where two meet. Half resolution.
  const FW = TW / 2, FH = Math.round(TH / 2);
  const facets = (n, mag) => Array.from({ length: n }, () => { const an = R(0, 6.3), mg = R(0.35, 1) * mag; return [R(-30, FW + 30), R(-30, FH + 30), Math.cos(an) * mg, Math.sin(an) * mg]; });
  const layers = [[facets(13, 1), 70, 16], [facets(44, 0.55), 30, 8]]; // [seeds, warp px, crease softness px]
  const fnx = new Float32Array(FW * FH), fny = new Float32Array(FW * FH), crease = new Float32Array(FW * FH);
  const calm = (xm, zm) => { // 0.3 inside the text area, 1 in the margins
    const d = Math.max(Math.abs(xm) - PAGE.textW / 2, Math.abs(zm) - PAGE.textH / 2);
    return mix(0.4, 1, smooth(-0.02, 0.012, d));
  };
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const i = y * FW + x, k = calm((x / FW - 0.5) * W, (y / FH - 0.5) * H);
      layers.forEach(([seeds, warp, soft], li) => {
        let d1 = 1e9, d2 = 1e9, s1 = 0, s2 = 0;
        const wx = x + (fbm(x * 0.012, y * 0.012, 3, 21 + li) - 0.5) * warp, wy = y + (fbm(x * 0.012 + 9, y * 0.012, 3, 23 + li) - 0.5) * warp;
        for (let q = 0; q < seeds.length; q++) {
          const d = Math.hypot(wx - seeds[q][0], wy - seeds[q][1]);
          if (d < d1) { d2 = d1; s2 = s1; d1 = d; s1 = q; } else if (d < d2) { d2 = d; s2 = q; }
        }
        const edge = d2 - d1, w = smooth(0, soft, edge) * 0.5 + 0.5;
        fnx[i] += mix(seeds[s2][2], seeds[s1][2], w) * k;
        fny[i] += mix(seeds[s2][3], seeds[s1][3], w) * k;
        crease[i] += smooth(1.6, 0, edge) * k * (li ? 0.25 : 0.5);
      });
    }
  }
  const [cn, ng] = canvas(FW, FH);
  pixels(ng, (x, y) => {
    const i = y * FW + x, f = (fbm(x * 0.3, y * 0.3, 2, 31) - 0.5) * 0.05;
    const nx = fnx[i] * 0.13 + f, ny = -fny[i] * 0.13 + f, l = Math.hypot(nx, ny, 1);
    return [(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  });

  const [c, g] = canvas(TW, TH);
  pixels(g, (x, y) => {
    const i = (y * TW + x) * 4, fi = Math.min(FH - 1, y >> 1) * FW + Math.min(FW - 1, x >> 1);
    const mott = fbm(x * 0.005, y * 0.005, 4, 1), warm = fbm(x * 0.0022 + 7, y * 0.0022, 2, 2), fine = fbm(x * 0.09, y * 0.09, 2, 3);
    // lit from the upper left, as the lamp will light it: facets facing it are paler
    let t = (0.94 + 0.1 * mott + 0.03 * (fine - 0.5)) * (1 + (-fnx[fi] - fny[fi]) * 0.055) * (1 - crease[fi] * 0.08);
    let r = 240 * t, gg = 234 * t, b = 214 * t * (0.93 + 0.12 * warm);
    const rag = 0.55 + 0.9 * fbm(x * 0.018, y * 0.018, 3, 9);
    const t2 = smooth(0.02, 0.5, 1 - far[i + 3] / 255) * rag, t1 = smooth(0.04, 0.5, 1 - near[i + 3] / 255) * rag;
    const brown = Math.min(1, t2 ** 1.4 * 0.62), dark = Math.min(1, t1 * t1 * 0.85);
    r = mix(mix(r, 190, brown), 104, dark);
    gg = mix(mix(gg, 142, brown), 62, dark);
    b = mix(mix(b, 84, brown), 28, dark);
    const char = smooth(0.25, 0.85, (burn[i + 3] / 255) * (0.35 + t2 * 1.3) * (0.7 + 0.6 * fine));
    r = mix(r, 30, char);
    gg = mix(gg, 17, char);
    b = mix(b, 10, char);
    return [r, gg, b, mask[i + 3]];
  });
  g.globalCompositeOperation = 'source-atop'; // paint on the sheet only, never on the cut-away part
  g.lineCap = 'round';
  strokes(g, 500, TW, TH, { len: [30, 140], width: [10, 34], angle: 0.5, spread: 1.6, palette: ['255,250,228', '214,180,122', '236,214,170'], alpha: [0.03, 0.07] });
  for (let i = 0; i < 3200; i++) { // fibres
    const x = R(0, TW), y = R(0, TH), an = R(0, 6.3), l = R(2, 10);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(an) * l, y + Math.sin(an) * l);
    g.lineWidth = R(0.4, 1);
    g.strokeStyle = rand() < 0.5 ? `rgba(120,80,36,${R(0.04, 0.12)})` : `rgba(255,250,230,${R(0.05, 0.16)})`;
    g.stroke();
  }
  const offText = () => { // a spot in the margins: nothing may muddy the text area
    for (;;) {
      const x = R(0, TW), y = R(0, TH);
      if (Math.abs(x / TW - 0.5) * W > PAGE.textW / 2 - 0.01 || Math.abs(y / TH - 0.5) * H > PAGE.textH / 2 - 0.01) return [x, y];
    }
  };
  for (let i = 0; i < 9; i++) { // tide marks: a stain with a darker rim
    const [x, y] = offText(), r = R(18, 60);
    dab(g, x, y, r * 1.3, '168,118,58', 0.1);
    blob(g, x, y, r, { wobble: 0.4 });
    g.lineWidth = R(1.5, 3);
    g.strokeStyle = `rgba(150,100,48,${R(0.1, 0.22)})`;
    g.stroke();
  }
  for (let i = 0; i < 70; i++) { const [x, y] = offText(); dab(g, x, y, R(1.5, 5), '132,84,40', R(0.12, 0.3)); } // foxing
  for (let i = 0; i < 14; i++) dab(g, R(0, TW), R(0, TH), R(1, 2.4), '132,84,40', R(0.08, 0.16));
  g.globalCompositeOperation = 'source-over';

  const geo = new THREE.PlaneGeometry(W, H, 68, 88);
  geo.rotateX(-Math.PI / 2);
  const waves = Array.from({ length: 5 }, () => [R(12, 90), R(0, 6.3), R(0.0005, 0.0011)]);
  const wob = (d) => waves.reduce((s, [f, p, am]) => s + Math.sin(d * f + p) * am, 0);
  const pos = geo.attributes.position;
  const margin = (W - PAGE.textW) / 2; // everything inside this stays flat
  const pins = [...WEIGHTS.map((p) => [...p, 0.034]), [...SEAL_SPOT, 0.022]];
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), zz = pos.getZ(i);
    const dx = W / 2 - Math.abs(x), dz = H / 2 - Math.abs(zz);
    const e = Math.max(0, 1 - Math.min(dx, dz) / margin);
    const held = pins.reduce((s, [px, pz, pr]) => Math.max(s, Math.exp(-((x - px) ** 2 + (zz - pz) ** 2) / (2 * pr * pr))), 0);
    const curl = Math.max(0, 1 - Math.hypot(W / 2 - x, -H / 2 - zz) / 0.09) ** 2; // the free corner rolls up and in
    const y = PAGE.y + e * e * (0.003 + 2.6 * Math.abs(wob(x * 0.6 + zz))) * (1 - held) + curl * 0.02;
    x -= curl * 0.016;
    zz += curl * 0.016;
    pos.setXYZ(i, x, Math.max(PAGE.y, y), zz);
  }
  geo.computeVertexNormals();
  const sheet = mesh('parchment_sheet', geo, std('parchment_sheet', {
    map: texture(c, { jpeg: false }), normalMap: texture(cn, { srgb: false }), alphaTest: 0.5, roughness: 0.9, metalness: 0, side: THREE.DoubleSide,
  }));
  // The plane the editor sits on: local +X = reading right, +Y = top of the page, +Z = up.
  const text = anchor('text_area', 0, PAGE.y + 0.0002, 0, { width: PAGE.textW, height: PAGE.textH });
  text.rotation.x = -Math.PI / 2;
  return group('parchment', sheet, text, anchor('seal_spot', SEAL_SPOT[0], PAGE.y + 0.0002, SEAL_SPOT[1]));
}

// ---------------------------------------------------------------- paperweights
// Three small brass weights of different make, holding three corners of the sheet. Origin: the
// parchment's origin, so the set is placed where the parchment is.
export function paperweights() {
  reseed('paperweights');
  const BR = 0xe2b866;
  const hex = lathe([[0, 0], [0.0135, 0, 0.55], [0.014, 0.002, 0.95], [0.014, 0.011, 1.05], [0.012, 0.013, 1.25], [0.0075, 0.0135, 0.8],
    [0.006, 0.016, 0.95], [0.0065, 0.02, 1.25], [0.004, 0.023, 1.1], [0, 0.0235, 1.2]], 6, BR).toNonIndexed();
  hex.computeVertexNormals();
  const bell = lathe([[0, 0], [0.013, 0, 0.55], [0.0135, 0.002, 1], [0.012, 0.006, 1.2], [0.009, 0.012, 0.9], [0.007, 0.018, 1.05],
    [0.0045, 0.022, 1.25], [0, 0.0235, 1.1]], 28, BR);
  const loop = at(torus(0.0048, 0.0012, BR, 18, 6), 0, 0.0265, 0, 0, 0.6);
  const cushion = lathe([[0, 0], [0.015, 0, 0.55], [0.0165, 0.003, 1], [0.016, 0.006, 1.2], [0.012, 0.009, 1], [0.005, 0.0095, 0.7],
    [0.004, 0.012, 1], [0.0048, 0.0145, 1.3], [0.0025, 0.0165, 1.1], [0, 0.017, 1.2]], 28, BR);
  const place = (geo, i, ry = 0) => at(geo, WEIGHTS[i][0], PAGE.y, WEIGHTS[i][1], 0, ry);
  const brass = std('paperweights_brass', { map: texture(surface(256, { contrast: 0.22, scratches: 70, specks: 50, s: 40, gloss: [[0.84, 0.07, 0.75], [0.3, 0.2, -0.35]] })), vertexColors: true, roughness: 0.4, metalness: 0.65 });
  return group('paperweights', merged('paperweights_brass', [place(hex, 0, 0.4), place(bell, 1), place(loop, 1), place(cushion, 2)], brass));
}

// ---------------------------------------------------------------- oil lamp
// A bronze pedestal lamp: spread foot, knopped stem, onion-shaped font, brass burner with a wick
// knob, ring handle. Origin: centre of the foot, on the desk. The font is kept narrow and the
// burner tight under the flame so their shadows stay off the parchment.
export const LAMP = { wickTip: 0.168, light: 0.19, seat: 0.1455 };
export function lamp() {
  reseed('lamp');
  const BRASS = 0xe0b866;
  const profile = [
    [0, 0, 0.3], [0.046, 0, 0.35], [0.048, 0.003, 0.8], [0.0455, 0.006, 1.15], [0.041, 0.008, 0.7], [0.036, 0.0125, 1], [0.027, 0.015, 0.6], [0.018, 0.021, 0.55],
    [0.012, 0.03, 0.75], [0.011, 0.04, 0.85], [0.0165, 0.046, 1.2], [0.011, 0.052, 0.5], [0.012, 0.06, 0.5],
    [0.024, 0.068, 0.7], [0.033, 0.08, 0.9], [0.0355, 0.092, 1.1], [0.033, 0.106, 1.05], [0.024, 0.116, 0.9], [0.016, 0.122, 0.55],
    [0.0155, 0.127, 1.1], [0.0175, 0.129, 1.2], [0.0175, 0.132, 0.8], [0, 0.132, 0.7],
  ];
  // The burner's shadow falls on the lamp's own body, which would leave the hero of the scene a
  // dark lump. So the body is painted the way a painter does bronze, light and all: a dark ground,
  // one hot highlight toward the viewer, warm light thrown back from the page, verdigris in the
  // grooves. The same painting is its emissive map, so it holds up in its own shadow.
  // Left three quarters of the texture: the body (u around it, v up the profile). Right quarter:
  // plain metal for the burner, knob, handle and wick, which carry vertex tints.
  const TW = 512, TH = 512, BW = TW * 0.75;
  const [cmap, mg] = canvas(TW, TH), [cem, eg] = canvas(TW, TH);
  const plain = surface(128, { contrast: 0.3, scratches: 30, specks: 40, s: 11, gloss: [[0.9, 0.08, 0.6]] });
  const ramp = [[0, 34, 16, 8], [0.4, 120, 66, 26], [0.7, 206, 138, 58], [0.9, 246, 200, 118], [1, 255, 238, 190]];
  const paint = (x, y) => {
    const u = x / BW, v = 1 - y / TH, f = v * (profile.length - 1), j = Math.min(profile.length - 2, Math.floor(f));
    const sh = mix(profile[j][2], profile[j + 1][2], f - j);
    const du = (c0) => { const d = Math.abs(u - c0); return Math.min(d, 1 - d); };
    // the seam (u = 0) is turned to the back, so the viewer faces u = 0.5
    const hot = Math.exp(-((du(0.43) / 0.028) ** 2)), bounce = Math.exp(-((du(0.7) / 0.1) ** 2)), round = 0.5 + 0.5 * Math.cos((u - 0.47) * Math.PI * 2);
    const ring = u * Math.PI * 2, n = fbm(Math.cos(ring) * 4 + 10, Math.sin(ring) * 4 + 10 + v * 40, 4, 12) - 0.5;
    let t = clamp(sh * (0.24 + 0.3 * round) + hot * sh * 0.6 + bounce * 0.22 * sh + n * 0.16);
    let k = 0;
    while (k < ramp.length - 2 && t > ramp[k + 1][0]) k++;
    const w = (t - ramp[k][0]) / (ramp[k + 1][0] - ramp[k][0]);
    const c = [1, 2, 3].map((q) => mix(ramp[k][q], ramp[k + 1][q], w));
    const verd = smooth(0.75, 0.5, sh) * smooth(0.5, 0.7, fbm(Math.cos(ring) * 6 + 20, Math.sin(ring) * 6 + 20 + v * 60, 3, 13)) * 0.5; // verdigris gathers where a cloth never reaches
    return [mix(c[0], 70, verd), mix(c[1], 104, verd), mix(c[2], 84, verd)];
  };
  pixels(mg, (x, y) => (x < BW ? paint(x, y) : [0, 0, 0]));
  mg.drawImage(plain, BW, 0, TW - BW, TH);
  strokes(mg, 220, BW - 40, TH, { len: [14, 60], width: [4, 12], spread: 0.25, palette: ['255,220,150', '40,20,8', '150,90,40'], alpha: [0.04, 0.1] });
  eg.drawImage(cmap, 0, 0);
  eg.fillStyle = 'rgb(70,40,16)';
  eg.fillRect(BW, 0, TW - BW, TH);

  const body = uvRect(lathe(profile.map(([r, y]) => [r, y]), 44), [0, 0, 0.75, 1]).rotateY(Math.PI);
  const side = [0.76, 0, 1, 1];
  const burner = uvRect(lathe([
    [0.015, 0.132, 0.7], [0.0162, 0.139, 1], [0.0172, LAMP.seat, 1.3], [0.0156, LAMP.seat, 0.9], [0.0148, 0.142, 0.5],
    [0.009, 0.142, 0.45], [0.0055, 0.147, 0.7], [0.0038, 0.158, 0.9], [0.0026, 0.158, 0.6], [0, 0.158, 0.5],
  ], 36, BRASS), side);
  const wick = uvRect(at(cyl(0.0013, 0.0016, 0.012, 8, 0x1a0d06), 0, LAMP.wickTip - 0.006, 0), side);
  const KNOB = -0.7; // which way the wick knob points, radians about Y
  const stem = uvRect(at(cyl(0.0012, 0.0012, 0.016, 6, BRASS), 0.022, 0.137, 0, 0, 0, Math.PI / 2), side);
  const knob = uvRect(at(cyl(0.0058, 0.0058, 0.0022, 16, BRASS), 0.031, 0.137, 0, 0, 0, Math.PI / 2), side);
  for (const part of [stem, knob]) part.rotateY(KNOB);
  const handle = uvRect(at(torus(0.0135, 0.0027, 0xc89044, 26, 8), 0.0455, 0.088, 0), side).rotateY(KNOB + Math.PI * 0.85);
  const metal = std('lamp_bronze', { map: texture(cmap), vertexColors: true, roughness: 0.42, metalness: 0.35,
    emissive: 0xffffff, emissiveIntensity: 0.3, emissiveMap: texture(cem) });
  const flame = flameMesh('flame', 'lamp_flame', 0.046);
  flame.position.y = LAMP.wickTip;
  return group('lamp', merged('lamp_metal', [body, burner, wick, stem, knob, handle], metal), flame, anchor('light', 0, LAMP.light, 0));
}

// The lamp's glass chimney, as its own file: it must not cast a shadow (the light is inside it)
// and it blends, so the app treats it differently from every other mesh. Origin: the lamp's origin.
export function lampChimney() {
  reseed('chimney');
  const [c, g] = canvas(256, 256); // u runs around, v up: canvas bottom is the seat
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(52,34,18,0.16)';
  g.fillRect(0, 0, 256, 256);
  const soot = g.createLinearGradient(0, 0, 0, 256);
  soot.addColorStop(0, 'rgba(20,12,8,0.5)');
  soot.addColorStop(0.3, 'rgba(24,14,8,0.12)');
  soot.addColorStop(0.8, 'rgba(24,14,8,0)');
  soot.addColorStop(1, 'rgba(24,14,8,0.3)');
  g.fillStyle = soot;
  g.fillRect(0, 0, 256, 256);
  for (const [x, wd, al] of [[218, 14, 0.75], [236, 4, 0.9], [40, 6, 0.5], [120, 3, 0.3]]) { // painted reflections
    const gr = g.createLinearGradient(x - wd, 0, x + wd, 0);
    gr.addColorStop(0, 'rgba(255,236,200,0)');
    gr.addColorStop(0.5, `rgba(255,236,200,${al})`);
    gr.addColorStop(1, 'rgba(255,236,200,0)');
    g.fillStyle = gr;
    g.fillRect(x - wd, 30, wd * 2, 196);
  }
  for (let i = 0; i < 40; i++) dab(g, R(0, 256), R(0, 256), R(2, 9), '70,50,30', R(0.05, 0.14));
  g.fillStyle = 'rgba(255,232,196,0.75)'; // the lip
  g.fillRect(0, 0, 256, 9);
  const glassMat = std('lamp_chimney_glass', { map: texture(c, { jpeg: false }), transparent: true, depthWrite: false, roughness: 0.08, metalness: 0, side: THREE.DoubleSide });
  const glass = lathe([[0.0158, LAMP.seat], [0.0168, 0.152], [0.0235, 0.166], [0.0262, 0.18], [0.0245, 0.194], [0.019, 0.21], [0.0152, 0.224],
    [0.0142, 0.238], [0.0147, 0.25], [0.016, 0.2545], [0.0166, 0.2558], [0.016, 0.257]], 40);
  return group('lamp_chimney', mesh('lamp_chimney_glass', glass, glassMat));
}

// ---------------------------------------------------------------- inkwell
// A capstan pot in dark olive glaze: wide foot, sloping shoulders, a rolled lip worn to the clay.
// Hollow, with ink inside. Origin: centre of the base, on the desk.
export const INKWELL = { ink: 0.04 };
export function inkwell() {
  reseed('inkwell');
  const [c, g] = canvas(512, 512); // u around, v up the profile
  pixels(g, (x, y) => {
    const n = fbm(x * 0.012, y * 0.012, 4, 61), sp = fbm(x * 0.3, y * 0.3, 2, 62);
    const run = fbm(x * 0.05, y * 0.006, 3, 63); // glaze that ran down the wall
    let t = 0.7 + 0.5 * n + 0.35 * (run - 0.5);
    if (sp > 0.7) t *= 0.7; // iron speckle
    if (y > 60) t *= 1 + 0.9 * Math.exp(-(((x - 440) / 26) ** 2)) + 0.3 * Math.exp(-(((x - 398) / 8) ** 2)); // the lamp, mirrored in the glaze
    return [clamp(t * 226, 0, 255), clamp(t * 214, 0, 255), clamp(t * 180, 0, 255)];
  });
  strokes(g, 200, 512, 512, { len: [30, 110], width: [6, 18], angle: Math.PI / 2, spread: 0.25, palette: ['255,240,200', '30,26,14', '120,110,60'], alpha: [0.04, 0.1] });
  const G = 0x6e6a40, CLAY = 0xc4955e;
  const pot = lathe([
    [0, 0], [0.043, 0, 0.5], [0.045, 0.003, 0.85], [0.044, 0.008, 1.1], [0.04, 0.02, 1], [0.033, 0.036, 0.95], [0.026, 0.048, 0.85], [0.022, 0.054, 0.7],
    [0.0215, 0.058, 1.2], [0.0228, 0.061, 1.5], [0.0205, 0.0635, 1.4], [0.0175, 0.0625, 0.8], [0.016, 0.056, 0.3], [0.022, 0.046, 0.2],
    [0.03, 0.03, 0.18], [0.032, 0.012, 0.18], [0, 0.008, 0.18],
  ], 48, G);
  const col = pot.attributes.color, clay = new THREE.Color(CLAY), py = pot.attributes.position;
  for (let i = 0; i < col.count; i++) { // the lip, where the glaze has worn through
    const y = py.getY(i), r = Math.hypot(py.getX(i), py.getZ(i));
    if (y > 0.06 && r > 0.019) col.setXYZ(i, clay.r, clay.g, clay.b);
  }
  const ink = new THREE.CircleGeometry(0.026, 32);
  at(ink, 0, INKWELL.ink, 0, -Math.PI / 2);
  return group('inkwell',
    mesh('inkwell_pot', pot, std('inkwell_glaze', { map: texture(c), vertexColors: true, roughness: 0.3, metalness: 0, side: THREE.DoubleSide })),
    mesh('inkwell_ink', ink, std('inkwell_ink', { color: 0x050302, roughness: 0.05, metalness: 0 })),
    anchor('dip', 0, INKWELL.ink, 0)); // the nib goes here to take ink
}

// ---------------------------------------------------------------- quill
// A barred goose quill, 0.30 long. Origin: the nib tip. The shaft runs up +Y; the vane lies in
// the XY plane (its faces look along +Z and -Z) with the broad side toward +X. The lower third
// is stripped bare, as a scribe would trim it.
export function quill() {
  reseed('quill');
  const L = 0.3, NIB = 0.016, V0 = 0.105, V1 = 0.298, WL = 0.015, WR = 0.027;
  const bend = (y) => 0.007 * Math.sin((y / L) * Math.PI * 0.9);

  const shaft = new THREE.CylinderGeometry(0.0004, 0.0022, L - NIB, 8, 30);
  shaft.translate(0, NIB + (L - NIB) / 2, 0);
  const nib = new THREE.CylinderGeometry(0.0022, 0.00015, NIB, 8, 3);
  nib.translate(0, NIB / 2, 0);
  const inkC = new THREE.Color(0x120a06), horn = new THREE.Color(0xd9bb7c), bone = new THREE.Color(0xf3e8cc), tmp = new THREE.Color();
  for (const geo of [shaft, nib]) {
    const p = geo.attributes.position, arr = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 0.03) tmp.copy(inkC).lerp(horn, smooth(0.006, 0.03, y)); // ink has crept up the nib
      else tmp.copy(horn).lerp(bone, smooth(0.03, 0.14, y));
      tmp.toArray(arr, i * 3);
      p.setX(i, p.getX(i) + bend(y));
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    geo.computeVertexNormals();
  }

  // vane texture, with the outline and the splits between barbs cut by alpha
  const TW = 256, TH = 1024, CX = TW * WL / (WL + WR);
  const [c, g] = canvas(TW, TH);
  const prof = (u) => Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.035)), 0.5);
  g.beginPath();
  for (let i = 0; i <= 200; i++) { const u = i / 200; g.lineTo(CX - (CX - 3) * prof(u) * (0.93 + 0.07 * noise(u * 40, 0, 71)), TH * (1 - u)); }
  for (let i = 200; i >= 0; i--) { const u = i / 200; g.lineTo(CX + (TW - CX - 3) * prof(u) * (0.93 + 0.07 * noise(u * 40, 3, 72)), TH * (1 - u)); }
  g.closePath();
  g.fillStyle = '#bfb296';
  g.fill();
  g.globalCompositeOperation = 'source-atop';
  let gr = g.createLinearGradient(0, 0, TW, 0);
  gr.addColorStop(0, 'rgba(160,128,88,0.5)');
  gr.addColorStop(CX / TW, 'rgba(255,250,236,0.3)');
  gr.addColorStop(1, 'rgba(150,118,80,0.55)');
  g.fillStyle = gr;
  g.fillRect(0, 0, TW, TH);
  for (let i = 0; i < 7; i++) { // bars, closer and darker toward the tip
    const y = TH * (0.04 + 0.085 * i + 0.012 * i * i * 0.3), h = R(26, 44);
    gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(70,46,28,0)');
    gr.addColorStop(0.5, `rgba(52,34,22,${0.9 - i * 0.08})`);
    gr.addColorStop(1, 'rgba(70,46,28,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, y + 22); g.lineTo(CX, y); g.lineTo(TW, y + 30); g.lineTo(TW, y + 30 + h); g.lineTo(CX, y + h); g.lineTo(0, y + 22 + h);
    g.fill();
  }
  for (let i = 0; i < 1500; i++) { // barbs
    const y = R(0, TH), dir = rand() < 0.4 ? -1 : 1, len = dir < 0 ? CX : TW - CX;
    g.beginPath();
    g.moveTo(CX, y);
    g.quadraticCurveTo(CX + dir * len * 0.5, y - 3, CX + dir * len, y + 5);
    g.lineWidth = R(0.5, 1.5);
    g.strokeStyle = rand() < 0.55 ? `rgba(96,66,38,${R(0.08, 0.3)})` : `rgba(255,252,238,${R(0.1, 0.4)})`;
    g.stroke();
  }
  g.globalCompositeOperation = 'destination-out'; // splits, as on a feather that has been handled
  for (let i = 0; i < 26; i++) {
    const y = R(30, TH - 60), dir = rand() < 0.35 ? -1 : 1, len = (dir < 0 ? CX : TW - CX), deep = R(0.3, 0.85), open = R(2, 9);
    g.beginPath();
    g.moveTo(CX + dir * len * (1 - deep), y);
    g.lineTo(CX + dir * (len + 4), y - open);
    g.lineTo(CX + dir * (len + 4), y + open * 0.4);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  // vane mesh: a plain strip, rows up the shaft and columns across it; the texture gives the outline
  const ROWS = 60, COLS = [-1, -0.6, -0.25, 0, 0.25, 0.5, 0.75, 1];
  const verts = [], uvs = [], idx = [];
  for (let r = 0; r <= ROWS; r++) {
    const u = r / ROWS, y = V0 + (V1 - V0) * u;
    for (const t of COLS) {
      const off = Math.abs(t) * (t < 0 ? WL : WR);
      // barbs sweep upward from the shaft, and the vane cups slightly backward
      verts.push(bend(y) + Math.sign(t) * off, y + off * 0.3, -off * off * 11 + 0.004 * Math.sin(u * 5) * Math.abs(t));
      uvs.push((CX + t * (t < 0 ? CX : TW - CX)) / TW, u);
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
  return group('quill',
    merged('quill_shaft', [shaft, nib], std('quill_shaft', { vertexColors: true, roughness: 0.42, metalness: 0 })),
    mesh('quill_vane', vane, std('quill_vane', { map: texture(c, { jpeg: false }), alphaTest: 0.5, roughness: 0.85, metalness: 0, side: THREE.DoubleSide })));
}

// ---------------------------------------------------------------- loose textures
// Radial falloff for the additive billboards around flames and embers. Saved as a PNG.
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
// The room the brass reflects, as an equirectangular painting: dark beams overhead, the hearth
// low behind the writer's left shoulder, a cold window far off to the right. 512 x 256.
// u = 0.5 looks along -Z (away from the viewer); the top row is straight up.
export function roomCanvas() {
  reseed('room');
  const [c, g] = canvas(512, 256);
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#2c1c12');
  sky.addColorStop(0.45, '#3a2416');
  sky.addColorStop(0.55, '#24150c');
  sky.addColorStop(1, '#0c0705');
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 256);
  dabs(g, 160, 512, 256, 14, 60, ['70,44,24', '20,12,8', '96,60,30'], 0.05, 0.16);
  for (let i = 0; i < 9; i++) { g.fillStyle = 'rgba(10,6,4,0.5)'; g.fillRect(i * 60 + R(-8, 8), 0, R(10, 18), 70); } // beams
  for (const x of [40, 40 + 512, 40 - 512]) { // hearth: wraps round the seam
    dab(g, x, 150, 150, '255,120,40', 0.55);
    dab(g, x, 152, 70, '255,170,80', 0.9);
    dab(g, x, 156, 30, '255,226,160', 1);
  }
  dab(g, 150, 60, 90, '255,190,120', 0.35); // the lamp's own light on the ceiling above the desk
  g.fillStyle = 'rgba(120,150,190,0.85)'; // window
  g.fillRect(366, 84, 26, 44);
  dab(g, 379, 106, 70, '110,140,190', 0.3);
  return c;
}
