// The interactive objects: seal, coffer, brazier, candle, cup, letters. File names, node names, pivots and anchors are
// fixed: CLAUDE.md has the tables.
import * as THREE from 'three';
import {
  R, reseed, smooth, mix, mesh, group, anchor, tint, at, cyl, torus, ball, scaled, sheet, finish, plain, lathe, wonk, flute, rbox, std,
  merge, LINE, HP,
} from './lib.js';
import { P } from './paint.js';
import * as painted from './paint.js';

export function seal() {
  reseed('seal');
  const stamp = merge(
    'seal_stamp',
    [
      lathe(
        [
          [0, 0, 0.6], [0.0128, 0, 0.6], [0.0142, 0.002, 1.1], [0.0142, 0.0055, 1.3], [0.0105, 0.0085, 0.8], [0.0068, 0.0115, 0.8],
          [0.0066, 0.0145, 1], [0.0092, 0.017, 1.3], [0.0066, 0.0195, 0.8],
        ],
        26, P.gold, 0.75, 1,
      ),
      flute(
        lathe(
          [
            [0.0066, 0.0195, 0.7], [0.0072, 0.023, 0.85], [0.0118, 0.032, 1], [0.0152, 0.0435, 1.12], [0.0148, 0.0535, 1.12], [0.0105, 0.0625, 0.95],
            [0.006, 0.0665, 0.7],
          ],
          48, P.handle, 0.7,
        ),
        8, 0.09, 0.022, 0.064,
      ),
      lathe(
        [[0.006, 0.066, 0.8], [0.0072, 0.0685, 1.2], [0.0062, 0.072, 1.2], [0.0028, 0.0745, 1.2], [0, 0.075, 1.1]],
        20, P.gold, 0.75, 1,
      ),
    ],
    std('seal_stamp'), LINE,
  );
  stamp.position.set(-0.026, 0, 0.004);
  const parts = [at(rbox(0.074, 0.013, 0.034, 0.003, P.wood, { gloss: 0.15, edge: 1.5 }), 0.021, 0.0065, 0, 0, 0.12)];
  const stick = (len, x, y, z, ry, rx = 0) => {
    const s = rbox(len, 0.0092, 0.0092, 0.0022, P.seal, { gloss: 0.6, edge: 1.3, glow: 0.3 });
    return [
      at(s, x, y, z, rx, ry),
      finish(
        at(scaled(ball(0.0054, P.seal, 9, 7), 1.1, 0.95, 1), -len / 2, 0, 0)
          .rotateY(ry)
          .translate(x, y, z),
        0.8, 0, 0.3,
      ),
    ];
  };
  parts.push(...stick(0.078, 0.024, 0.0172, -0.005, 0.2), ...stick(0.052, 0.032, 0.0048, 0.031, -0.32));
  for (const [x, y, z, r] of [
    [-0.004, 0.0133, 0.0065, 0.0048], [0.052, 0.001, 0.0235, 0.0055], [-0.015, 0.0008, 0.024, 0.0062], [-0.004, 0.0006, 0.031, 0.003],
  ])
    parts.push(finish(at(scaled(ball(r, P.seal, 9, 5), 1, 0.42, 0.9), x, y, z), 0.45, 0, 0.3));
  return group('seal', stamp, merge('seal_rest', parts, std('seal_rest'), LINE));
}

export function coffer() {
  reseed('coffer');
  const W = 0.15,
    D = 0.095,
    H = 0.06,
    W2 = 0.146;
  const wood = { gloss: 0.18, edge: 1.5 },
    br = { gloss: 0.72, metal: 1, edge: 1.3 };
  const body = [];
  for (const [y, h, c] of [
    [0.0175, 0.022, P.chest[0]],
    [0.0405, 0.0225, P.chest[1]],
  ])
    for (const s of [-1, 1]) {
      body.push(at(rbox(W2, h, 0.008, 0.0022, c, wood), 0, y, s * (D / 2 - 0.004)), at(rbox(0.008, h, D - 0.012, 0.0022, c, wood), s * (W2 / 2 - 0.004), y, 0));
    }
  body.push(at(rbox(W + 0.005, 0.009, D + 0.006, 0.0025, P.chest[2], wood), 0, 0.0052, 0));
  for (const s of [-1, 1]) // the rim
    body.push(at(rbox(W + 0.002, 0.009, 0.0095, 0.0025, P.chest[2], wood), 0, 0.0555, s * (D / 2 - 0.0033)), at(rbox(0.0095, 0.009, D - 0.014, 0.0025, P.chest[2], wood), s * (W / 2 - 0.0038), 0.0555, 0));
  // inside: dark cloth, and two kept letters, one tied with a ribbon. A letter that is kept comes to lie on them
  const inside = (hex, w, d, x, y, z, turn = 0) => body.push(plain(finish(at(sheet(1, 1, (u, v) => [(u - 0.5) * w, 0, (v - 0.5) * d], hex), x, y, z, 0, turn), 0.1)));
  inside(0x3a2036, W - 0.012, D - 0.012, 0, 0.012, 0);
  inside(0xb99c70, 0.11, 0.07, 0.002, 0.022, 0.001, 0.09);
  inside(P.paper, 0.108, 0.068, -0.002, 0.0265, -0.001, -0.06);
  inside(P.ribbon, 0.1085, 0.007, -0.002, 0.0268, -0.001, -0.06);
  // the straps and the feet, on the front alone: the camera never sees the back
  for (const sx of [-0.052, 0.052]) {
    body.push(at(rbox(0.014, 0.055, 0.003, 0.0012, P.gold, br), sx, 0.0295, D / 2 + 0.0008));
    for (const y of [0.014, 0.043]) body.push(plain(finish(at(scaled(ball(0.0038, P.gold, 9, 5), 1, 1, 0.6), sx, y, D / 2 + 0.0025), 0.9, 1, 0)));
  }
  for (const sx of [-1, 1]) body.push(plain(finish(at(ball(0.0066, P.gold, 10, 6), sx * (W / 2 - 0.004), 0.003, D / 2 - 0.004), 0.8, 1, 0)));
  // the lock: a crescent moon round the keyhole
  const moon = new THREE.Shape();
  moon.absarc(0, 0, 0.0135, 0.6, 5.68, false);
  moon.absarc(0.0075, 0, 0.0085, 5.35, 0.93, true);
  const mg = new THREE.ExtrudeGeometry(moon, { depth: 0.002, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0008, bevelSegments: 1, curveSegments: 9 });
  tint(mg, P.gold);
  finish(mg, 0.85, 1, 0);
  body.push(at(mg, -0.002, 0.036, D / 2 + 0.001));
  const rise = 0.034,
    rad = ((D * D) / 4 + rise * rise) / (2 * rise),
    yc = rise - rad,
    half = Math.asin(D / 2 / rad),
    lid = [];
  const arc = (u, r) => {
      const th = mix(-half, half, u);
      return [D / 2 + r * Math.sin(th), yc + 0.002 + r * Math.cos(th)];
    },
    N = 6;
  for (let k = 0; k < N; k++)
    lid.push(
      finish(
        sheet(
          3, 1,
          (u, v) => {
            const [z, y] = arc((k + u) / N, rad + 0.0022 * Math.sin(u * Math.PI) ** 0.45);
            return [(v - 0.5) * (W + 0.002), y, z];
          },
          P.chest[k % 2],
        ),
        0.18, 0, 0,
      ),
    );
  for (const sx of [-1, 1])
    lid.push(
      finish(
        sheet(
          12, 1,
          (u, v) => {
            const [z, y] = arc(u, rad + 0.001);
            return [sx * (W / 2 + 0.0008), y * (1 - v), z];
          },
          P.chest[2],
        ),
        0.15, 0, 0,
      ),
    );
  for (const sx of [-0.052, 0.052]) {
    lid.push(
      finish(
        sheet(
          12, 2,
          (u, v) => {
            const [z, y] = arc(u, rad + 0.0032 + 0.0014 * Math.sin(v * Math.PI) ** 0.5);
            return [sx + (v - 0.5) * 0.0145, y, z];
          },
          P.gold,
        ),
        0.72, 1, 0,
      ),
    );
    for (const u of [0.1, 0.5, 0.9]) {
      const [z, y] = arc(u, rad + 0.005);
      lid.push(plain(finish(at(scaled(ball(0.0038, P.gold, 9, 5), 1, 0.7, 1), sx, y, z), 0.9, 1, 0)));
    }
  }
  lid.push(at(rbox(0.016, 0.02, 0.003, 0.0012, P.gold, br), 0, -0.004, D + 0.0028));
  const lm = merge('coffer_lid', lid, std('coffer_lid', { side: THREE.DoubleSide }), LINE);
  lm.position.set(0, H, -D / 2);
  return group('coffer', merge('coffer_body', body, std('coffer_oak'), LINE), lm);
}

export function brazier() {
  reseed('brazier');
  const g = 0.45,
    m = 0.35;
  const parts = [
    flute(
      lathe(
        [
          [0.02, 0.011, 0.5], [0.036, 0.016, 0.8], [0.0475, 0.0265, 1], [0.051, 0.036, 1.1], [0.0485, 0.0425, 0.85],
          [0.0495, 0.0455, 1], [0.0555, 0.0475, 1.4], [0.056, 0.0505, 1.5], [0.0525, 0.0522, 1.25], [0.0475, 0.0475, 0.4], [0.04, 0.036, 0.25],
          [0, 0.028, 0.2],
        ],
        48, P.iron, g, m,
      ),
      12, 0.05, 0.012, 0.04,
    ),
  ];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * 6.283;
    parts.push(plain(finish(at(ball(0.0022, P.gold, 5, 4), Math.cos(a) * 0.0512, 0.0415, Math.sin(a) * 0.0512), 0.8, 1, 0)));
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.5,
      leg = scaled(ball(0.0095, P.iron, 8, 5), 0.9, 1.1, 0.9);
    parts.push(
      finish(at(leg, Math.cos(a) * 0.036, 0.0125, Math.sin(a) * 0.036), g, m, 0),
      finish(at(scaled(ball(0.008, P.iron, 8, 4), 1.2, 0.6, 1.2), Math.cos(a) * 0.043, 0.0042, Math.sin(a) * 0.043), g, m, 0),
    );
  }
  for (const s of [-1, 1]) parts.push(finish(at(torus(0.0105, 0.0026, P.gold, 16, 6), s * 0.0605, 0.0385, 0, 0.3 * s, HP, 0).rotateY(0.5), 0.8, 1, 0));
  const coals = [finish(at(new THREE.CircleGeometry(0.046, 24), 0, 0.033, 0, -HP), 0, 0, 1)];
  tint(coals[0], P.coal);
  const lump = (x, z, y, r) => {
    const q = new THREE.IcosahedronGeometry(r, 1),
      ph = R(0, 9),
      p = q.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i),
        Y = p.getY(i),
        Z = p.getZ(i),
        k = 1 + 0.22 * Math.sin(X * 420 + ph) * Math.sin(Z * 390 + ph) + 0.12 * Math.sin(Y * 600 + ph * 2);
      p.setXYZ(i, X * k, Y * k * 0.8, Z * k);
    }
    q.computeVertexNormals();
    tint(q, P.coal);
    return finish(at(q, x, y, z, 0, ph), 0.05, 0, 1);
  };
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * 6.283 + R(-0.1, 0.1);
    coals.push(lump(Math.cos(a) * 0.0385, Math.sin(a) * 0.0385, 0.0365, R(0.0085, 0.0105)));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.283 + 0.3;
    coals.push(lump(Math.cos(a) * 0.022, Math.sin(a) * 0.022, 0.0405, R(0.0085, 0.0115)));
  }
  coals.push(lump(0.004, 0.002, 0.0435, 0.0115), lump(-0.01, 0.006, 0.0425, 0.009));
  return group(
    'brazier',
    merge('brazier_bowl', parts, std('brazier_iron'), LINE),
    merge('brazier_embers', coals, std('brazier_embers', { emissive: 0xffffff, emissiveIntensity: 1 })),
    anchor('embers', 0, 0.05, 0),
  );
}

export function candle() {
  reseed('candle');
  const Hh = 0.088,
    soc = 0.012;
  const parts = [
    flute(
      lathe(
        [
          [0.03, 0, 0.5], [0.041, 0.002, 0.85], [0.0465, 0.0075, 1.1], [0.0485, 0.0125, 1.4], [0.0462, 0.0135, 1.2],
          [0.042, 0.0085, 0.75], [0.031, 0.0058, 0.75], [0.017, 0.0055, 0.6],
        ],
        72, P.gold, 0.72, 1,
      ),
      12, 0.075, 0.0015, 0.03,
    ),
    lathe(
      [
        [0.017, 0.005, 0.6], [0.0165, 0.009, 1], [0.0175, 0.017, 1.1], [0.0205, 0.0215, 1.3], [0.0205, 0.025, 1.4], [0.0165, 0.026, 1],
        [0.0135, 0.022, 0.4], [0.0135, soc, 0.3], [0, soc, 0.3],
      ],
      26, P.gold, 0.75, 1,
    ),
  ];
  const h = torus(0.0125, 0.003, P.gold, 18, 6);
  parts.push(finish(at(h, 0.0585, 0.015, 0).rotateY(3.9), 0.75, 1, 0));
  const W = [
    finish(
      lathe(
        [
          [0, 0, 0.7], [0.0128, 0, 0.75], [0.0128, Hh * 0.35, 0.92], [0.0122, Hh * 0.75, 1], [0.0132, Hh - 0.007, 1.05], [0.014, Hh - 0.0025, 1.15],
          [0.0125, Hh, 1.3], [0.0095, Hh - 0.0012, 1.2], [0.004, Hh - 0.0042, 0.95], [0, Hh - 0.0045, 0.9],
        ],
        22, P.wax,
      ),
      0.45, 0, 0.6,
    ),
  ];
  for (const [a, y0, len, r] of [
    [0.9, Hh - 0.001, 0.036, 0.0036], [2.0, Hh - 0.001, 0.055, 0.0042], [2.65, Hh - 0.002, 0.024, 0.0034], [4.2, Hh - 0.001, 0.03, 0.0038],
    [5.5, Hh, 0.044, 0.0036],
  ]) {
    // runs of wax with fat drops at their ends
    const d = lathe(
      [
        [0, 0, 0.9], [r * 1.05, r * 0.6, 1.1], [r * 1.15, r * 1.6, 1.15], [r * 0.75, r * 3.4, 1.05], [r * 0.6, len * 0.8, 1], [r * 0.7, len, 1.1],
        [0, len + 0.001, 1.1],
      ],
      7, P.wax,
    );
    W.push(finish(at(d, Math.cos(a) * 0.0125, y0 - len, Math.sin(a) * 0.0125), 0.45, 0, 0.6));
  }
  W.push(finish(at(cyl(0.0009, 0.0011, 0.01, 6, 0x1a0e12), 0, Hh, 0, 0.2), 0.1, 0, 0));
  const wm = merge('candle_wax', W.map((g) => wonk(g, 0.0006, 45, 2)), std('candle_wax'), LINE);
  wm.position.y = soc;
  wm.userData = { height: Hh };
  const fl = new THREE.LatheGeometry(
    [
      [0, 0], [0.003, 0.001], [0.0055, 0.0055], [0.0062, 0.011], [0.005, 0.018], [0.0026, 0.026], [0.0009, 0.0325], [0, 0.035],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    18,
  );
  const f = mesh('candle_flame', fl, new THREE.MeshBasicMaterial({ name: 'candle_flame' }));
  f.position.y = 0.006;
  const top = group('candle_top', f, anchor('light', 0, 0.019, 0));
  top.position.y = soc + Hh - 0.003;
  return group('candle', merge('candle_holder', parts, std('candle_brass'), LINE), wm, top);
}

export function cup() {
  reseed('cup');
  const B = 0.0318;
  const prof = [
    [0, 0, 0.5], [0.0225, 0, 0.5], [0.0255, 0.002, 0.8], [0.0255, 0.006, 1.1], [0.0232, 0.009, 0.7], [0.0265, 0.013, 0.9], [0.0315, 0.022, 1],
    [0.033, 0.032, 1.05], [0.0322, 0.042, 1], [0.03, 0.05, 0.92], [0.0298, 0.055, 1.05], [0.0318, 0.0585, 1.3], [0.031, 0.061, 1.4],
    [0.0285, 0.0605, 1.05], [0.0272, 0.05, 0.6], [0.0275, 0.03, 0.4], [0.024, 0.012, 0.32], [0, 0.009, 0.3],
  ];
  const body = lathe(prof, 32, 0xffffff, 0.85);
  const col = body.attributes.color,
    n = prof.length,
    cs = [P.clay, 0xffffff, P.cupIn].map((h) => new THREE.Color(h));
  for (let i = 0; i < col.count; i++) {
    const j = i % n,
      c = cs[j < 5 ? 0 : j < 13 ? 1 : 2],
      s = col.getX(i);
    col.setXYZ(i, c.r * s, c.g * s, c.b * s);
  }
  wonk(body, 0.0005, 70, 1);
  const tea = lathe(
    [[0.0274, 0.05, 1.7], [0.022, 0.05, 1.05], [0.012, 0.05, 0.85], [0, 0.05, 0.8]],
    26, P.tea, 1,
  );
  const leaf = sheet(
    4, 2,
    (u, v) => {
      const w = Math.sin(u * Math.PI) ** 0.8 * 0.0042;
      return [-0.009 + u * 0.017, 0.0508 + 0.0006 * Math.sin(u * 6), 0.002 + (v - 0.5) * 2 * w + u * u * 0.004];
    },
    P.leaf,
  );
  finish(leaf, 0.3, 0, 0);
  const leaf2 = at(leaf.clone(), 0.004, 0.0004, -0.009, 0, 2.1, 0);
  const bm = merge('cup_body', [body], std('cup_glaze', { map: painted.cup(), side: THREE.DoubleSide }), LINE),
    tm = merge('cup_tea', [tea, leaf, leaf2], std('cup_tea', { side: THREE.DoubleSide }));
  const v = group('cup_vessel', bm, tm, anchor('steam', 0, 0.05, -B));
  bm.position.z = tm.position.z = -B;
  v.position.z = B;
  return group('cup', v, anchor('spill', 0, 0, B + 0.0605));
}

// The disc of wax the stamp leaves on the letter: a quill in a ring. Origin: centre of its underside.
export function sealImpression() {
  reseed('impression');
  const disc = lathe(
    [
      [0.0152, 0, 0.6], [0.0154, 0.0011, 0.85], [0.0142, 0.0024, 1.15], [0.0122, 0.003, 1.3], [0.0104, 0.0026, 0.85], [0.0096, 0.0017, 0.75],
      [0.005, 0.0018, 0.95], [0, 0.0018, 1],
    ],
    48, P.seal, 0.85, 0, 0.3,
  );
  const p = disc.attributes.position, turn = R(0, 6);
  for (let i = 0; i < p.count; i++) { // squeezed out unevenly under the stamp
    const x = p.getX(i), z = p.getZ(i), th = Math.atan2(z, x);
    const k = 1 + smooth(0.008, 0.015, Math.hypot(x, z)) * (0.08 * Math.sin(th * 3 + turn) + 0.05 * Math.sin(th * 7 + turn * 2));
    p.setX(i, x * k);
    p.setZ(i, z * k);
  }
  disc.computeVertexNormals();
  // a quill, lying across the disc: the vane in two halves with the wax showing between them, and the nib
  const half = (side) => {
    const v = new THREE.Shape();
    v.moveTo(-0.0024, side * 0.0003);
    v.quadraticCurveTo(-0.0018, side * 0.0027, 0.0014, side * 0.0026);
    v.lineTo(0.001, side * 0.0015); // a split in the barbs
    v.lineTo(0.0026, side * 0.0024);
    v.quadraticCurveTo(0.0056, side * 0.0016, 0.0072, side * 0.0003);
    return v;
  };
  const nib = new THREE.Shape([[-0.0074, 0], [-0.0052, -0.0008], [-0.0022, -0.0004], [-0.0022, 0.0004], [-0.0052, 0.0008]].map(([x, y]) => new THREE.Vector2(x, y)));
  const device = [half(1), half(-1), nib].map((shape) => finish(tint(at(new THREE.ShapeGeometry(shape, 5).rotateZ(0.8), 0, 0.0022, 0, -HP), P.sealHi), 0.9, 0, 0.3));
  // whichever way a half is wound, it is seen from above
  for (const g of device) for (let i = 0; i < g.attributes.normal.count; i++) g.attributes.normal.setXYZ(i, 0, 1, 0);
  return group('seal_impression', merge('seal_impression_wax', [disc, ...device], std('seal_impression_wax', { side: THREE.DoubleSide })));
}
function starGeometry(r, waist) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) s[i ? 'lineTo' : 'moveTo'](Math.sin((i * Math.PI) / 5) * (i % 2 ? waist : r), Math.cos((i * Math.PI) / 5) * (i % 2 ? waist : r));
  return new THREE.ShapeGeometry(s);
}

// ---------------------------------------------------------------- the mail
// Each lies flat with its origin at the centre of its underside, so any of them takes any place in the pile. None has
// an outline: five of them lie on one another, and the paper's own dark edge draws them.
const TINTED = [0.004, 0.996]; // the white corner of the paper's texture, for parts coloured by tint alone
const EDGE = [0.03, 0.5]; // and where the paper's cut edge takes its colour

/** A folded sheet: a pillow of paper `h` thick at its rim and `h + puff` in the middle, with its rim. It has no back: nobody sees one. */
function packet(w, d, h, puff, nu, nv) {
  const flat = (geo, [u, v]) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
    return finish(geo, 0.1);
  };
  const top = sheet(nu, nv, (u, v) => [(u - 0.5) * w, h + puff * (Math.sin(u * Math.PI) * Math.sin(v * Math.PI)) ** 0.5, (v - 0.5) * d]);
  const uv = top.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2]];
  const rim = sheet(4, 1, (u, v) => { const [x, z] = corners[Math.round(u * 4)]; return [x, v ? 0 : h, z]; }, 0xb9a07c);
  return [finish(top, 0.1), flat(rim, EDGE)];
}
const tinted = (geo) => {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...TINTED);
  return geo;
};
/** The wax that holds a letter shut, with a star pressed in it. */
function waxSeal(x, y, z) {
  const wax = lathe([[0.0118, 0, 0.6], [0.0116, 0.0012, 1], [0.0096, 0.0024, 1.3], [0.0074, 0.0017, 0.85], [0, 0.0019, 1]], 26, P.seal, 0.85, 0, 0.3);
  const p = wax.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const th = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.1 * Math.sin(th * 3 + 1) + 0.07 * Math.sin(th * 5);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  const star = finish(tint(at(starGeometry(0.0052, 0.0022), 0, 0.0021, 0, -HP), P.sealHi), 0.9, 0, 0.3);
  return [wax, star].map((g) => at(tinted(g), x, y, z));
}
const LETTER = { w: 0.115, d: 0.078, h: 0.0022, puff: 0.0018 };
const HELD = [0.0025, 0.0075]; // where the flap ends and the wax sits: x, z
const letterPaper = () => packet(LETTER.w, LETTER.d, LETTER.h, LETTER.puff, 10, 8);

// One folded and sealed letter. The app clones it for each letter in the pile.
export function letter() {
  reseed('letter');
  return group('letter', merge('letter_paper', [...letterPaper(), ...waxSeal(HELD[0], 0.0036, HELD[1])],
    std('letter_paper', { map: painted.letter(), side: THREE.DoubleSide })));
}

// The same letter tied crosswise with a silk ribbon under its wax: an important sender's, brought by a messenger.
export function letterRibboned() {
  reseed('letter');
  const { w, d, h, puff } = LETTER, HALF = 0.0042;
  const over = (x, z) => h + puff * (Math.max(0, Math.cos((x / w) * Math.PI)) * Math.max(0, Math.cos((z / d) * Math.PI))) ** 0.5 + 0.0004;
  const silk = (geo) => finish(tinted(geo), 0.5, 0, 0);
  const band = (len, place) => silk(sheet(12, 2, (u, v) => {
    const [x, z] = place((u - 0.5) * len, (v - 0.5) * 2 * HALF);
    return [x, over(x, z) + 0.0003 * (1 - Math.abs(v - 0.5) * 2), z];
  }, P.ribbon));
  // two loose ends from under the wax, cut to a swallow's tail
  const end = (turn, len) => silk(sheet(6, 2, (u, v) => {
    const l = 0.006 + u * len - (u === 1 && v === 0.5 ? 0.004 : 0), side = (v - 0.5) * 2 * HALF * 0.9, bend = turn + u * 0.35;
    const x = HELD[0] + Math.cos(bend) * l - Math.sin(bend) * side, z = HELD[1] + Math.sin(bend) * l + Math.cos(bend) * side;
    return [x, over(x, z) + 0.0006 + 0.0007 * Math.sin(u * 7), z];
  }, P.ribbonHi));
  return group('letter_ribboned', merge('letter_ribboned_paper', [
    ...letterPaper(), band(d, (l, s) => [HELD[0] - s, l]), band(w, (l, s) => [l, HELD[1] + s]), end(0.55, 0.027), end(2.2, 0.024),
    ...waxSeal(HELD[0], 0.0041, HELD[1]),
  ], std('letter_ribboned_paper', { map: painted.letter(), side: THREE.DoubleSide })));
}

// A printed handbill as it comes under the door: no seal, one fold across the middle. Top of the print toward -Z.
export function leaflet() {
  reseed('leaflet');
  const [top, ...rest] = packet(0.075, 0.11, 0.0016, 0.0014, 6, 12), p = top.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - 0.0004 * smooth(0.012, 0, Math.abs(p.getZ(i)))); // the crease
  top.computeVertexNormals();
  return group('leaflet', merge('leaflet_sheet', [top, ...rest], std('leaflet_sheet', { map: painted.leaflet(), side: THREE.DoubleSide })));
}
