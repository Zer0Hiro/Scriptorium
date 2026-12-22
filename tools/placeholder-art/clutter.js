// Clutter: things that make the desk look used and do nothing. File names, node names and pivots are fixed.
import * as THREE from 'three';
import {
  reseed, smooth, mix, fbm, mesh, group, tint, at, cyl, torus, ball, scaled, uvRect, sheet, finish, lathe, flute, rbox, std, merge, flip,
  glass, LINE, HP,
} from './lib.js';
import { P } from './paint.js';
import * as painted from './paint.js';

export function books() {
  reseed('books');
  const parts = [];
  const book = (w, h, d, c, uvTop) => {
    const o = { gloss: 0.35, edge: 1.5, seg: 1 };
    const l = [
      at(rbox(w, 0.0065, d, 0.0028, 0xffffff, { ...o, uv: { top: uvTop, side: [0.01, 0.01, 0.03, 0.03] } }), 0, h - 0.0032, 0),
      at(rbox(w, 0.0065, d, 0.0028, c, { ...o, uv: { top: [0.01, 0.01, 0.03, 0.03], side: [0.01, 0.01, 0.03, 0.03] } }), 0, 0.0032, 0),
      at(
        rbox(w - 0.014, h - 0.011, d - 0.012, 0.002, 0xffffff, { gloss: 0.05, edge: 1, uv: { top: [0.55, 0.03, 0.95, 0.2], side: [0.55, 0.03, 0.95, 0.2] } }),
        0, h / 2, 0.001,
      ),
    ];
    tintSide(l[0], c);
    const sp = scaled(cyl(h / 2, h / 2, w, 14, c), 1, 1, 0.5);
    at(sp, 0, h / 2, -d / 2 + 0.002, 0, 0, HP);
    flat01(sp);
    l.push(finish(sp, 0.35, 0, 0));
    return l;
  };
  const brass = (w, h, d) => {
    const l = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const s = new THREE.Shape();
        s.moveTo(0, 0);
        s.lineTo(0.026, 0);
        s.quadraticCurveTo(0.016, 0.006, 0.014, 0.014);
        s.quadraticCurveTo(0.006, 0.016, 0, 0.026);
        s.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.0012, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1, curveSegments: 5 });
        tint(g, P.gold);
        flat01(g);
        g.rotateX(HP);
        g.rotateY(Math.atan2(0, 1));
        g.scale(-sx, 1, -sz);
        if (sx * sz < 0) flip(g);
        g.translate((sx * w) / 2, h + 0.0014, (sz * d) / 2);
        g.computeVertexNormals();
        l.push(finish(g, 0.8, 1, 0));
      }
    for (const sx of [-0.27, 0.27])
      l.push(
        flat01(at(rbox(0.015, 0.003, 0.034, 0.0012, P.gold, { gloss: 0.8, metal: 1 }), sx * w, h + 0.001, d / 2 - 0.016)),
        flat01(at(rbox(0.015, h * 0.72, 0.003, 0.0012, P.gold, { gloss: 0.8, metal: 1 }), sx * w, h * 0.65, d / 2 + 0.0012)),
      );
    return l;
  };
  parts.push(...book(0.24, 0.041, 0.17, P.book[0], [0.02, 0.24, 0.98, 0.6]), ...brass(0.24, 0.041, 0.17));
  for (const p of book(0.186, 0.031, 0.136, P.book[1], [0.02, 0.63, 0.98, 0.99])) parts.push(at(p, 0.02, 0.0405, 0.006, 0, 0.21));
  const rb = sheet(
    8, 1,
    (u, v) => [0.05 + (v - 0.5) * 0.008 + 0.006 * Math.sin(u * 4), 0.052 - 0.05 * u ** 0.8 + 0.004 * Math.sin(u * 7), 0.07 + 0.022 * Math.sin(u * 2.4)],
    P.seal,
  );
  flat01(rb);
  parts.push(finish(rb, 0.3, 0, 0));
  return group(
    'books',
    merge('books_stack', parts, std('books_leather', { map: painted.books(), metalnessMap: painted.booksGold(), metalness: 1, side: THREE.DoubleSide }), LINE),
  );
}

const flat01 = (g) => {
  const q = g.attributes.uv;
  for (let i = 0; i < q.count; i++) q.setXY(i, 0.02, 0.02);
  return g;
};

const tintSide = (g, hex) => {
  const c = new THREE.Color(hex),
    q = g.attributes.normal,
    k = g.attributes.color,
    u = g.attributes.uv;
  for (let i = 0; i < q.count; i++)
    if (q.getY(i) < 0.7) {
      const s = k.getX(i);
      k.setXYZ(i, c.r * s, c.g * s, c.b * s);
      u.setXY(i, 0.02, 0.02);
    }
};

export function scroll() {
  reseed('scroll');
  const L = 0.19,
    RB = P.ribbon;
  const roll = (r0, r1, t, len, hex) =>
    finish(
      sheet(
        24, 4,
        (u, v) => {
          const th = u * Math.PI * 2 * t + 0.9,
            r = mix(r0, r1, u) * (1 + 0.16 * Math.abs(v - 0.5) ** 1.5 * 2 + 0.03 * Math.sin(v * 7 + u * 3));
          return [(v - 0.5) * len + 0.005 * Math.sin(u * 5), 0.0195 + r * Math.sin(th), r * Math.cos(th)];
        },
        hex,
      ),
      0.1, 0, 0,
    );
  const parts = [roll(0.0145, 0.0185, 1.18, L, P.paper), roll(0.0095, 0.0135, 1.1, L - 0.004, P.paper2), roll(0.0045, 0.0085, 1.1, L - 0.008, P.paper3)];
  parts.push(finish(at(scaled(torus(0.0186, 0.0018, RB, 22, 5), 1, 1, 4.5), 0.024, 0.0195, 0, 0, HP, 0), 0.45, 0, 0));
  for (const s of [-1, 1]) parts.push(finish(at(scaled(torus(0.0085, 0.0022, RB, 16, 6), 1, 0.7, 1.6), 0.024 + s * 0.0095, 0.0405, 0.003, HP - 0.25, 0, 0.5 * s), 0.45, 0, 0));
  parts.push(finish(at(ball(0.0042, RB, 8, 6), 0.024, 0.041, 0.003), 0.45, 0, 0));
  for (const [dx, dz] of [[0.05, 0.034], [-0.022, 0.05]])
    parts.push(
      finish(
        sheet(
          9, 1,
          (u, v) => [
            0.024 + u * dx + (v - 0.5) * 0.004 + 0.003 * Math.sin(u * 7),
            0.038 * (1 - u) ** 2 + 0.0015 + 0.002 * Math.abs(Math.sin(u * 6)),
            0.004 + u * dz + (v - 0.5) * 0.009,
          ],
          RB,
        ),
        0.45, 0, 0,
      ),
    );
  return group('scroll', merge('scroll_roll', parts, std('scroll_paper', { side: THREE.DoubleSide }), LINE));
}

export function keys() {
  reseed('keys');
  const G = [0.75, 1, 0],
    flat = (g) => g.rotateX(HP);
  const key = (len, ang, teeth, c) => {
    const l = [at(cyl(0.0027, 0.0031, len, 9, c), 0.014 + len / 2, 0, 0, 0, 0, HP)];
    const h = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        [
          [0.013, 0, 0], [0.004, 0, 0.0095], [-0.007, 0, 0.0105], [-0.011, 0, 0.004], [-0.0065, 0, 0], [-0.011, 0, -0.004], [-0.007, 0, -0.0105],
          [0.004, 0, -0.0095],
        ].map((v) => new THREE.Vector3(...v)),
        true,
      ),
      22, 0.0022, 5, true,
    );
    tint(h, c);
    l.push(h); // a heart bow
    l.push(
      at(ball(0.0044, c, 8, 5), 0.0155, 0, 0),
      at(ball(0.0038, c, 8, 5), 0.013 + len * 0.6, 0, 0),
      at(rbox(0.013, 0.004, 0.012, 0.0009, c), 0.013 + len - 0.007, 0, 0.0075),
    );
    for (let t = 0; t < teeth; t++) l.push(at(rbox(0.0036, 0.004, 0.005, 0.0008, c), 0.013 + len - 0.0115 + t * 0.0052, 0, 0.0152));
    return l.map((p) => at(finish(p, ...G), 0, 0.0036, 0, 0, ang).translate(Math.cos(-ang) * 0.02, 0, Math.sin(-ang) * 0.02));
  };
  return group(
    'keys',
    merge(
      'keys_iron',
      [finish(at(flat(torus(0.0195, 0.002, P.iron2, 26, 5)), 0, 0.0028, 0), ...G), ...key(0.07, -0.35, 2, P.gold), ...key(0.052, 0.6, 1, P.iron2)],
      std('keys_iron'),
    ),
  );
}

export function mat() {
  reseed('mat');
  const geo = sheet(14, 18, (u, v) => {
    const e = Math.min(u, 1 - u);
    return [
      (u - 0.5) * 0.28 + 0.0025 * Math.sin(v * 9 + 1) * (e < 0.02 ? 1 : 0.4),
      0.0016 + 0.0032 * fbm(u * 3, v * 4, 2, 157) + 0.0012 * smooth(0, 0.03, e),
      (v - 0.5) * 0.36 + 0.002 * Math.sin(u * 8),
    ];
  });
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return group('mat', mesh('mat_weave', finish(geo, 0, 0, 0), std('mat_weave', { map: painted.mat(), alphaTest: 0.5, side: THREE.DoubleSide })));
}

export function papers() {
  const a = uvRect(
    sheet(8, 10, (u, v) => [(u - 0.5) * 0.2, 0.0008 + 0.002 * fbm(u * 2, v * 2, 2, 162), (0.5 - v) * 0.26]),
    [0, 0, 0.5, 1],
  );
  const b = uvRect(
    sheet(8, 8, (u, v) => [(u - 0.5) * 0.17, 0.003 + 0.0026 * fbm(u * 2 + 4, v * 2, 2, 163) + 0.014 * smooth(0.65, 1, 1 - u) * smooth(0.6, 1, v), (0.5 - v) * 0.17]),
    [0.5, 0, 1, 1],
  );
  return group(
    'papers',
    merge(
      'papers_leaves', [finish(a, 0.05, 0, 0), finish(at(b, -0.05, 0, -0.035, 0, 0.5), 0.05, 0, 0)],
      std('papers_leaves', { map: painted.papers(), alphaTest: 0.5, side: THREE.DoubleSide }),
    ),
  );
}

export function snuffer() {
  const c = flute(
    lathe(
      [
        [0.0145, 0, 0.5], [0.0155, 0.0015, 1.3], [0.0125, 0.0095, 1.1], [0.0068, 0.0235, 0.95], [0.003, 0.0315, 1.1], [0.0042, 0.034, 1.3],
        [0, 0.037, 1.1],
      ],
      24, P.gold, 0.75, 1,
    ),
    8, 0.12, 0, 0.026,
  );
  at(c, 0, 0.0152, 0, 0, 0, HP + 0.12);
  const t = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      [
        [-0.004, 0.0155, 0], [0.03, 0.0125, 0.003], [0.07, 0.008, 0.001], [0.095, 0.0045, 0.004], [0.108, 0.003, 0.014], [0.102, 0.003, 0.023],
        [0.092, 0.003, 0.019], [0.094, 0.003, 0.012],
      ].map((v) => new THREE.Vector3(...v)),
    ),
    32, 0.0018, 5,
  );
  tint(t, P.gold);
  return group('snuffer', merge('snuffer_brass', [c, finish(t, 0.75, 1, 0)], std('snuffer_brass', { side: THREE.DoubleSide }), LINE));
}

export function lens() {
  const h = lathe(
      [[0, 0.03, 1], [0.0042, 0.03, 1.2], [0.0046, 0.04, 1], [0.0036, 0.043, 0.7]],
      16, P.gold, 0.75, 1,
    ),
    h2 = flute(
      lathe(
        [[0.0038, 0.043, 0.7], [0.0066, 0.056, 1.1], [0.0072, 0.076, 1.1], [0.005, 0.094, 0.9]],
        24, P.handle, 0.7,
      ),
      6, 0.1, 0.045, 0.092,
    ),
    k = lathe(
      [[0.005, 0.093, 0.9], [0.0058, 0.0975, 1.2], [0.003, 0.103, 1], [0, 0.104, 1]],
      16, P.gold, 0.75, 1,
    );
  const parts = [h, h2, k].map((g) => at(g, 0, 0.0074, 0, 0, 0, -HP));
  parts.push(finish(at(torus(0.029, 0.0033, P.gold, 36, 6), 0, 0.0062, 0, HP), 0.75, 1, 0));
  return group('lens', merge('lens_frame', parts, std('lens_frame'), LINE), mesh('lens_glass', at(new THREE.CircleGeometry(0.0275, 28), 0, 0.0062, 0, -HP), glass('lens_glass')));
}
