// The writing set: desk, parchment and its weights, lamp, inkwell, quill. Fat bellies, rolled lips and scallops, as in a
// storybook. File names, node names, pivots and anchors are fixed: CLAUDE.md has the tables.
import * as THREE from 'three';
import {
  R, reseed, smooth, mix, mesh, group, anchor, tint, at, cyl, torus, ball, finish, plain, lathe, flute, std, merge, flip, glass, LINE, HP,
} from './lib.js';
import { P, BOARDS } from './paint.js';
import * as painted from './paint.js';
import { DESK, dx, snail, dy } from './marks.js';

const WEIGHTS = [[-0.142, -0.196], [-0.143, 0.197], [0.142, 0.196]]; // on the page, in its own space

export function desk() {
  reseed('desk');
  const parts = [];
  let z = DESK.z;
  for (const wd of BOARDS) {
    const r = 0.0045,
      dy = R(-0.0012, 0.0004),
      a = z + 0.0012,
      b = z + wd - 0.0012,
      sec = [
        [a, -0.05], [a, -r], [a + r * 0.3, -r * 0.3], [a + r, 0], [(a + b) / 2, 0.0002], [b - r, 0], [b - r * 0.3, -r * 0.3], [b, -r], [b, -0.05],
      ];
    parts.push(sheetN(sec, dy, (x, zz) => [x / DESK.w + 0.5, 1 - (zz - DESK.z) / DESK.d]));
    z += wd;
  }
  return group('desk', merge('desk_top', parts, std('desk_wood', { map: painted.desk() })));
}

function sheetN(sec, dy, uvf) {
  const pos = [],
    uv = [],
    idx = [],
    xs = [-0.85, -0.4, 0, 0.4, 0.85];
  for (const [z, y] of sec)
    for (const x of xs) {
      pos.push(x, y + dy, z);
      uv.push(...uvf(x, z));
    }
  const n = xs.length;
  for (let j = 0; j < sec.length - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i,
        b = a + n;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return finish(tint(g), 0.12, 0, 0);
}

export function parchment() {
  reseed('parchment');
  const W = 0.34,
    H = 0.44,
    geo = new THREE.PlaneGeometry(W, H, 34, 44);
  geo.rotateX(-HP);
  const pos = geo.attributes.position;
  const waves = Array.from({ length: 5 }, () => [R(12, 70), R(0, 6.3), R(0.0006, 0.0013)]),
    wob = (d) => waves.reduce((s, [f, p, a]) => s + Math.sin(d * f + p) * a, 0),
    pins = [...WEIGHTS.map((p) => [...p, 0.034]), [0.066, 0.199, 0.022]],
    margin = 0.035;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i),
      z = pos.getZ(i);
    const dx = W / 2 - Math.abs(x),
      dz = H / 2 - Math.abs(z),
      e = Math.max(0, 1 - Math.min(dx, dz) / margin),
      held = pins.reduce((s, [a, b, r]) => Math.max(s, Math.exp(-((x - a) ** 2 + (z - b) ** 2) / (2 * r * r))), 0);
    const curl = Math.max(0, 1 - Math.hypot(W / 2 - x, -H / 2 - z) / 0.1) ** 2;
    const y = 0.0006 + e * e * (0.004 + 3 * Math.abs(wob(x * 0.6 + z))) * (1 - held) + curl * 0.026;
    x -= curl * 0.02;
    z += curl * 0.02;
    pos.setXYZ(i, x, Math.max(0.0006, y), z);
  }
  geo.computeVertexNormals();
  tint(geo);
  finish(geo, 0.05, 0, 0);
  const s = mesh('parchment_sheet', geo, std('parchment_sheet', { map: painted.page(), alphaTest: 0.5, side: THREE.DoubleSide })),
    t = anchor('text_area', 0, 0.0008, 0, { width: 0.27, height: 0.36 });
  t.rotation.x = -HP;
  return group('parchment', s, t, anchor('seal_spot', 0.066, 0.0008, 0.199));
}

export function paperweights() {
  // three brass weights: a crescent on a drum, a snail out of a margin, an acorn
  const G = [0.8, 1, 0],
    y = 0.0006,
    l = [];
  const put = (g, i, ry = 0) => l.push(at(g, WEIGHTS[i][0], y, WEIGHTS[i][1], 0, ry));
  put(
    flute(
      lathe(
        [
          [0, 0], [0.0145, 0, 0.6], [0.0158, 0.002, 1.1], [0.0155, 0.008, 1.2], [0.012, 0.0105, 0.9], [0.006, 0.0115, 0.8], [0.0045, 0.014, 0.9],
          [0.0068, 0.0175, 1.2], [0.006, 0.0215, 1.25], [0, 0.0235, 1.2],
        ],
        24, P.gold, ...G,
      ),
      8, 0.12, 0.001, 0.0098,
    ),
    0,
  );
  const sp = [];
  for (let i = 0; i <= 30; i++) {
    const u = i / 30,
      th = u * 14.5,
      r = mix(0.0008, 0.0085, u);
    sp.push(new THREE.Vector3(Math.cos(th) * r, 0.0125 + Math.sin(th) * r, (1 - u) * 0.0035));
  }
  const shell = tubeTaper(sp, (u) => mix(0.0014, 0.0052, u), P.gold),
    shell2 = shell.clone().scale(1, 1, -1);
  flip(shell2);
  shell2.computeVertexNormals();
  const body = tubeTaper(
    [
      [-0.0165, 0.0018, 0], [-0.009, 0.0035, 0], [0.002, 0.004, 0], [0.0095, 0.0045, 0], [0.0135, 0.009, 0], [0.0155, 0.0145, 0], [0.0172, 0.016, 0],
    ].map((v) => new THREE.Vector3(...v)),
    (u) => 0.001 + 0.0042 * Math.sin(Math.min(1, u * 1.5 + 0.12) * Math.PI * 0.5) * (u > 0.75 ? 1 - (u - 0.75) * 1.6 : 1),
    P.gold,
  );
  const snail = [shell, shell2, body];
  for (const s of [-1, 1])
    snail.push(
      tubeTaper(
        [[0.016, 0.0155, s * 0.001], [0.0178, 0.019, s * 0.002], [0.0188, 0.0215, s * 0.003]].map((v) => new THREE.Vector3(...v)),
        () => 0.0007,
        P.gold,
      ),
      plain(at(ball(0.0013, P.gold, 7, 5), 0.019, 0.0222, s * 0.0032)),
    );
  for (const s of snail) put(finish(s, ...G), 1, 0.35);
  put(
    flute(
      lathe(
        [
          [0, 0], [0.0125, 0, 0.6], [0.0148, 0.003, 1.1], [0.0155, 0.0075, 1.15], [0.0135, 0.0125, 1.05], [0.008, 0.0165, 0.9], [0.0045, 0.0178, 0.8],
        ],
        26, P.gold, ...G,
      ),
      6, 0.08, 0.001, 0.016,
    ),
    2,
  );
  put(
    lathe(
      [[0.004, 0.0172, 0.8], [0.0058, 0.0195, 1.2], [0.005, 0.0228, 1.25], [0, 0.0245, 1.2]],
      18, P.gold, ...G,
    ),
    2,
  );
  return group('paperweights', merge('paperweights_brass', l, std('paperweights_brass'), LINE));
}

function tubeTaper(pts, r, hex) {
  const c = new THREE.CatmullRomCurve3(pts),
    n = Math.min(26, pts.length * 3),
    g = new THREE.TubeGeometry(c, n, 1, 6),
    p = g.attributes.position;
  for (let i = 0; i <= n; i++) {
    const o = c.getPointAt(i / n);
    for (let j = 0; j <= 6; j++) {
      const k = i * 7 + j,
        rr = r(i / n);
      p.setXYZ(k, o.x + (p.getX(k) - o.x) * rr, o.y + (p.getY(k) - o.y) * rr, o.z + (p.getZ(k) - o.z) * rr);
    }
  }
  g.computeVertexNormals();
  return finish(tint(g, hex), 0.8, 1, 0);
}

export function lamp() {
  reseed('lamp');
  const G = 0.75;
  const foot = flute(
    lathe(
      [
        [0.044, 0, 0.5], [0.0475, 0.003, 0.9], [0.047, 0.007, 1.25], [0.041, 0.0105, 0.85], [0.034, 0.0135, 1], [0.022, 0.0165, 0.8],
        [0.0135, 0.024, 0.7], [0.0105, 0.034, 0.9],
      ],
      72, P.gold, G, 1,
    ),
    12, 0.075, 0.001, 0.022,
  );
  const knop = lathe(
    [
      [0.0105, 0.034, 0.9], [0.017, 0.038, 1.2], [0.0185, 0.043, 1.3], [0.0165, 0.048, 1], [0.0105, 0.052, 0.6], [0.0125, 0.057, 0.8],
    ],
    22, P.gold, G, 1,
  );
  const pot = flute(
    lathe(
      [
        [0.0125, 0.057, 0.7], [0.024, 0.0605, 0.8], [0.0335, 0.069, 0.95], [0.038, 0.081, 1.08], [0.0385, 0.092, 1.1], [0.035, 0.104, 1.05],
        [0.027, 0.1135, 0.95], [0.0175, 0.12, 0.8],
      ],
      60, P.lamp, 0.85,
    ),
    10, 0.05, 0.06, 0.116,
  );
  const belt = at(torus(0.0385, 0.0016, P.gold, 36, 5), 0, 0.0865, 0, HP);
  finish(belt, G, 1, 0);
  const neck = lathe(
    [
      [0.0175, 0.119, 0.8], [0.0195, 0.121, 1.25], [0.0195, 0.125, 1], [0.0165, 0.1275, 0.7], [0.0165, 0.132, 1], [0.0185, 0.134, 1.3],
      [0.0185, 0.138, 1], [0.0158, 0.1405, 0.6], [0.0158, 0.1455, 0.9], [0.009, 0.1455, 0.7], [0.006, 0.15, 0.8], [0.0042, 0.158, 1], [0, 0.158, 0.6],
    ],
    26, P.gold, G, 1,
  );
  const parts = [foot, knop, pot, belt, neck, finish(at(cyl(0.0014, 0.0016, 0.012, 8, 0x1c0f12), 0, 0.162, 0), 0.1, 0, 0)];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.2832;
    parts.push(finish(at(new THREE.ConeGeometry(0.0034, 0.0095, 5), Math.cos(a) * 0.0172, 0.1485, Math.sin(a) * 0.0172).toNonIndexed(), G, 1, 0));
    tint(parts.at(-1), P.gold);
  }
  const K = 0.75,
    turn = (g) => {
      g.rotateY(-K);
      return g;
    };
  parts.push(
    turn(finish(at(cyl(0.0014, 0.0014, 0.02, 6, P.gold), 0.026, 0.136, 0, 0, 0, HP), G, 1, 0)),
    turn(
      flute(finish(at(cyl(0.0075, 0.0075, 0.003, 20, P.gold), 0, 0, 0), G, 1, 0), 6, 0.2)
        .rotateZ(HP)
        .translate(0.0365, 0.136, 0),
    ),
  );
  const h = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      [
        [0.036, 0.1, 0], [0.054, 0.108, 0], [0.066, 0.094, 0], [0.06, 0.075, 0], [0.046, 0.068, 0], [0.041, 0.078, 0],
      ].map((v) => new THREE.Vector3(...v)),
    ),
    20, 0.0031, 6,
  );
  tint(h, P.gold);
  finish(h, G, 1, 0);
  h.rotateY(Math.PI - 0.5);
  parts.push(h);
  const m = merge('lamp_metal', parts, std('lamp_metal'), LINE);
  const fl = new THREE.LatheGeometry(
    [
      [0, 0], [0.004, 0.0012], [0.0082, 0.007], [0.0096, 0.0145], [0.0082, 0.023], [0.0052, 0.032], [0.0024, 0.041], [0.0008, 0.048], [0, 0.052],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    24,
  );
  const flame = mesh('flame', fl, new THREE.MeshBasicMaterial({ name: 'lamp_flame' }));
  flame.position.y = 0.168; // on the tip of the wick
  return group('lamp', m, flame, anchor('light', 0, 0.19, 0));
}

export function lampChimney() {
  const g = lathe(
    [
      [0.0165, 0.146], [0.019, 0.1515], [0.0275, 0.163], [0.0325, 0.177], [0.0325, 0.19], [0.0275, 0.205], [0.0205, 0.218], [0.0175, 0.23],
      [0.0178, 0.242], [0.0215, 0.2515], [0.0235, 0.256],
    ],
    40, 0xffffff,
  );
  return group('lamp_chimney', mesh('lamp_chimney_glass', flute(g, 10, 0.16, 0.236, 0.4), glass('lamp_chimney_glass')));
}

export function inkwell() {
  reseed('inkwell');
  const pot = flute(
    lathe(
      [
        [0.041, 0, 0.5], [0.0455, 0.004, 0.85], [0.0465, 0.012, 1.1], [0.0445, 0.022, 1], [0.0375, 0.034, 0.95], [0.028, 0.0435, 0.85],
        [0.0215, 0.05, 0.7],
      ],
      34, P.ink, 0.95,
    ),
    8, 0.1, 0.002, 0.047, 0.7,
  );
  const lip = lathe(
    [
      [0.0212, 0.049, 0.6], [0.0235, 0.052, 1.1], [0.0245, 0.0555, 1.3], [0.0265, 0.059, 1.2], [0.0262, 0.0625, 1.4], [0.0225, 0.064, 1.2],
      [0.0185, 0.0625, 0.8], [0.0165, 0.056, 0.35],
    ],
    24, P.gold, 0.75, 1,
  );
  const inside = lathe(
    [[0.0165, 0.056, 0.3], [0.022, 0.046, 0.2], [0.031, 0.03, 0.15], [0.032, 0.012, 0.15], [0, 0.008, 0.15]],
    24, P.ink, 0.3,
  );
  const parts = [pot, lip, inside];
  const ink = at(new THREE.CircleGeometry(0.026, 32), 0, 0.04, 0, -HP);
  tint(ink, 0x0b0916);
  finish(ink, 1, 0, 0);
  return group(
    'inkwell',
    merge('inkwell_pot', parts, std('inkwell_glaze', { side: THREE.DoubleSide }), LINE),
    mesh('inkwell_ink', ink, std('inkwell_ink')),
    anchor('dip', 0, 0.04, 0),
  );
}

export function quill() {
  reseed('quill');
  const L = 0.3,
    V0 = 0.1,
    V1 = 0.3,
    WL = 0.018,
    WR = 0.031,
    bend = (y) => 0.012 * Math.sin((y / L) * Math.PI * 0.95);
  const c = new THREE.CatmullRomCurve3(
      Array.from({ length: 12 }, (_, i) => {
        const y = (i / 11) * L;
        return new THREE.Vector3(bend(y), y, 0);
      }),
    ),
    sh = new THREE.TubeGeometry(c, 34, 1, 8),
    p = sh.attributes.position,
    col = new Float32Array(p.count * 3),
    a = new THREE.Color(0x140d14),
    b = new THREE.Color(P.shaft[0]),
    d = new THREE.Color(P.shaft[1]),
    t = new THREE.Color();
  for (let i = 0; i <= 34; i++) {
    const u = i / 34,
      o = c.getPointAt(u),
      r = u < 0.07 ? mix(0.0003, 0.0026, u / 0.07) : mix(0.0026, 0.0005, (u - 0.07) / 0.93);
    for (let j = 0; j <= 8; j++) {
      const k = i * 9 + j;
      p.setXYZ(k, o.x + (p.getX(k) - o.x) * r, o.y + (p.getY(k) - o.y) * r, p.getZ(k) * r);
      u < 0.09 ? t.copy(a).lerp(b, smooth(0.04, 0.09, u)) : t.copy(b).lerp(d, smooth(0.1, 0.4, u));
      t.toArray(col, k * 3);
    }
  }
  sh.computeVertexNormals();
  sh.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ROWS = 40,
    COLS = [-1, -0.6, -0.25, 0, 0.25, 0.5, 0.75, 1],
    v = [],
    uv = [],
    idx = [];
  const CX = WL / (WL + WR);
  for (let r = 0; r <= ROWS; r++) {
    const u = r / ROWS,
      y = V0 + (V1 - V0) * u;
    for (const q of COLS) {
      const off = Math.abs(q) * (q < 0 ? WL : WR);
      v.push(bend(y) + Math.sign(q) * off, y + off * 0.45, -off * off * 12 + 0.005 * Math.sin(u * 5) * Math.abs(q));
      uv.push(CX + q * (q < 0 ? CX : 1 - CX), u);
    }
  }
  for (let r = 0; r < ROWS; r++)
    for (let k = 0; k < 7; k++) {
      const i = r * 8 + k,
        j = i + 8;
      idx.push(i, i + 1, j, i + 1, j + 1, j);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  tint(g);
  finish(g, 0.1, 0, 0.35);
  return group(
    'quill',
    merge('quill_shaft', [finish(sh, 0.5, 0, 0)], std('quill_shaft')),
    mesh('quill_vane', g, std('quill_vane', { map: painted.quill(CX), alphaTest: 0.5, side: THREE.DoubleSide })),
  );
}
