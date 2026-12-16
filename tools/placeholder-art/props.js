// The desk objects that replace menus: seal (send), seal impression, coffer (archive), brazier
// (delete), candle (focus timer), cup (spill the draft), letter (inbox), with the ribboned letter and
// the leaflet that share the pile. Each has named moving parts for the app.
import * as THREE from 'three';
import {
  rand, R, pick, reseed, clamp, smooth, mix, noise, fbm, canvas, texture, pixels, dab, strokes, blob, surface, woodSurface, bandsORM,
  mesh, group, anchor, tint, lathe, at, merged, box, cyl, torus, ball, sheet, std, flameMesh, planarUV, flatUV, scaled,
} from './lib.js';

// ---------------------------------------------------------------- seal (send)
// A seal matrix on a turned pearwood handle, standing beside a rest block with sticks of red wax.
// Origin: centre of the group's footprint, on the desk. `seal_stamp` is the part that moves; its
// own origin is the centre of the brass face.
export function seal() {
  reseed('seal');
  const BRASS = 0xe0b25c, PEAR = 0x7a3a1c, OAK = 0x8a6238, WAX = 0xb02a20;
  const profile = [
    [0, 0, 0.6], [0.0125, 0, 0.6], [0.0132, 0.002, 1.15], [0.0125, 0.006, 1], [0.008, 0.009, 0.7], [0.006, 0.013, 1], [0.0076, 0.015, 1.3], [0.006, 0.017, 0.8],
    [0.0056, 0.018, 0.6], [0.006, 0.022, 0.85], [0.0095, 0.032, 1.05], [0.0122, 0.045, 1.2], [0.0116, 0.056, 1.1], [0.008, 0.064, 0.95],
    [0.0045, 0.068, 0.8], [0.0052, 0.071, 1.25], [0.003, 0.074, 1.1], [0, 0.075, 1],
  ];
  const stampGeo = lathe(profile, 32, 0xffffff);
  const col = stampGeo.attributes.color, a = new THREE.Color(BRASS), b = new THREE.Color(PEAR);
  for (let i = 0; i < col.count; i++) { const j = i % profile.length, c = j < 8 ? a : b, s = col.getX(i); col.setXYZ(i, c.r * s, c.g * s, c.b * s); }
  const orm = bandsORM([[7.5 / (profile.length - 1), 0.36, 0.85], [1, 0.5, 0]]);
  const stamp = mesh('seal_stamp', stampGeo, std('seal_stamp', {
    map: texture(surface(256, { contrast: 0.22, scratches: 40, specks: 30, s: 81, gloss: [[0.82, 0.07, 0.7], [0.3, 0.2, -0.3]] })), vertexColors: true, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1,
  }));
  stamp.position.set(-0.026, 0, 0.004);

  const block = at(box(0.07, 0.012, 0.03, {}, OAK), 0.02, 0.006, 0, 0, 0.12);
  const stick1 = at(box(0.078, 0.0062, 0.0062, {}, WAX), 0.022, 0.0152, -0.002, 0.5, 0.2, 0);
  const stick2 = at(box(0.05, 0.0062, 0.0062, {}, 0x7c1712), 0.03, 0.0032, 0.03, 0.3, -0.35, 0);
  const drops = [[0.0, 0.0128, 0.006, 0.0042], [-0.008, 0.0126, -0.004, 0.003], [0.052, 0.0008, 0.022, 0.005], [-0.012, 0.0006, 0.02, 0.0035]]
    .map(([x, y, z, r]) => at(scaled(ball(r, WAX), 1, 0.4, 1), x, y, z));
  const rest = merged('seal_rest', [block, stick1, stick2, ...drops],
    std('seal_rest', { map: texture(woodSurface(256, 82)), vertexColors: true, roughness: 0.5, metalness: 0 }));
  return group('seal', stamp, rest);
}

// The disc of wax the stamp leaves on the letter. Origin: centre of its underside.
export function sealImpression() {
  reseed('impression');
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#9a221a';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) dab(g, R(0, 256), R(0, 256), R(8, 40), pick(['70,10,8', '190,60,40', '120,20,16']), R(0.08, 0.2));
  const emboss = (draw) => { // dark below-right, light above-left: reads as relief
    for (const [dx, dy, style] of [[1.6, 1.6, 'rgba(50,6,5,0.8)'], [-1.4, -1.4, 'rgba(255,150,120,0.55)'], [0, 0, 'rgba(160,36,26,1)']]) {
      g.save();
      g.translate(dx, dy);
      g.strokeStyle = g.fillStyle = style;
      draw();
      g.restore();
    }
  };
  g.lineWidth = 5;
  g.lineCap = 'round';
  emboss(() => { g.beginPath(); g.arc(128, 128, 66, 0, 6.3); g.stroke(); });
  emboss(() => { // the device: a quill crossing a flame
    g.beginPath(); g.moveTo(92, 168); g.quadraticCurveTo(118, 120, 166, 86); g.stroke();
    g.beginPath(); g.moveTo(166, 86); g.quadraticCurveTo(150, 124, 118, 138); g.quadraticCurveTo(128, 110, 166, 86); g.fill();
    g.beginPath(); g.moveTo(150, 168); g.quadraticCurveTo(170, 150, 152, 128); g.quadraticCurveTo(134, 150, 150, 168); g.fill();
  });
  dab(g, 96, 90, 40, '255,200,170', 0.25);
  const geo = lathe([[0.0152, 0, 0.55], [0.0148, 0.0012, 0.8], [0.0136, 0.0024, 1.05], [0.0116, 0.003, 1.2], [0.0098, 0.0027, 1.15], [0.0086, 0.0019, 0.95], [0.006, 0.0021, 1], [0, 0.0022, 1]], 36);
  const p = geo.attributes.position, ph = R(0, 6);
  for (let i = 0; i < p.count; i++) { // squeezed out unevenly under the stamp
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), th = Math.atan2(z, x);
    const k = 1 + smooth(0.008, 0.015, r) * (0.09 * Math.sin(th * 3 + ph) + 0.05 * Math.sin(th * 7 + ph * 2));
    p.setXYZ(i, x * k, p.getY(i), z * k);
  }
  geo.computeVertexNormals();
  planarUV(geo, 0.034);
  return group('seal_impression', mesh('seal_impression_wax', geo, std('seal_impression_wax', { map: texture(c), vertexColors: true, roughness: 0.3, metalness: 0 })));
}

// ---------------------------------------------------------------- coffer (archive)
// A letter coffer: oak, iron-strapped, with a low arched lid. The desk-scale stand-in for the
// chest. Origin: centre of its base, on the desk; the front faces +Z. `coffer_lid` turns about
// its own origin, the hinge line along X at the back: rotation.x = -angle opens it.
export const COFFER = { w: 0.15, d: 0.095, h: 0.06, rise: 0.028 };
export function coffer() {
  reseed('coffer');
  const { w: W, d: D, h: H, rise } = COFFER, T = 0.006;
  const OAK = 0x705438, DARK = 0x3a2416, IRON = 0x4a4540, BRASS = 0xc9a050, PAPER = 0xe0d4b4;
  const mat = std('coffer_oak', { map: texture(woodSurface(512, 90)), vertexColors: true, roughness: 0.68, metalness: 0, side: THREE.DoubleSide });
  const body = [
    at(box(W, H, T, {}, OAK), 0, H / 2, D / 2 - T / 2), at(box(W, H, T, {}, OAK), 0, H / 2, -D / 2 + T / 2),
    at(box(T, H, D - 2 * T, {}, OAK), W / 2 - T / 2, H / 2, 0), at(box(T, H, D - 2 * T, {}, OAK), -W / 2 + T / 2, H / 2, 0),
    at(box(W - 2 * T, T, D - 2 * T, {}, DARK), 0, T / 2, 0),
    at(box(W + 0.004, 0.006, D + 0.004, {}, 0x5a3520), 0, 0.003, 0), // plinth
    at(box(0.024, 0.026, 0.002, {}, BRASS), 0, H - 0.017, D / 2 + 0.001), // lock plate
    at(box(0.003, 0.008, 0.0006, {}, 0x0c0806), 0, H - 0.02, D / 2 + 0.0022), // keyhole
    // letters already put away
    at(box(0.1, 0.003, 0.066, {}, PAPER), 0.006, 0.022, 0.002, 0.05, 0.2), at(box(0.094, 0.003, 0.06, {}, 0xd8c493), -0.008, 0.027, -0.004, -0.04, -0.15),
    at(box(0.09, 0.003, 0.06, {}, PAPER), 0.004, 0.032, 0.004, 0.03, 0.07),
  ];
  for (const sx of [-0.047, 0.047]) {
    for (const sz of [-1, 1]) {
      body.push(at(box(0.013, H - 0.004, 0.0016, {}, IRON), sx, H / 2 + 0.002, sz * (D / 2 + 0.0008)));
      for (const y of [0.012, 0.03, 0.05]) body.push(at(scaled(ball(0.0026, 0x4a443e, 8, 6), 1, 1, 0.6), sx, y, sz * (D / 2 + 0.0018)));
    }
  }
  for (const sx of [-1, 1]) body.push(at(torus(0.011, 0.0018, IRON, 18, 6), sx * (W / 2 + 0.0022), 0.03, 0, 0, Math.PI / 2, 0)); // drop handles

  // lid, in its own space: hinge at the origin, front edge at z = D
  const rad = (D * D / 4 + rise * rise) / (2 * rise), yc = rise - rad, half = Math.asin(D / 2 / rad);
  const arc = (u, r = rad) => { const th = mix(-half, half, u); return [D / 2 + r * Math.sin(th), yc + r * Math.cos(th)]; };
  const lid = [
    sheet(14, 1, (u, v) => { const [z, y] = arc(u); return [(v - 0.5) * W, y, z]; }, OAK),
    at(box(W, 0.005, 0.005, {}, 0x5a3520), 0, 0.0025, D - 0.0025), at(box(W, 0.005, 0.005, {}, 0x5a3520), 0, 0.0025, 0.0025),
    at(box(0.013, 0.024, 0.0018, {}, IRON), 0, -0.007, D + 0.0026), // hasp
  ];
  for (const sx of [-1, 1]) lid.push(sheet(14, 1, (u, v) => { const [z, y] = arc(u); return [sx * W / 2, y * (1 - v), z]; }, 0x6a4024)); // gable ends
  for (const sx of [-0.047, 0.047]) {
    lid.push(sheet(14, 1, (u, v) => { const [z, y] = arc(u, rad + 0.0012); return [sx + (v - 0.5) * 0.013, y, z]; }, IRON));
    for (const u of [0.12, 0.5, 0.88]) { const [z, y] = arc(u, rad + 0.002); lid.push(at(scaled(ball(0.0026, 0x4a443e, 8, 6), 1, 0.6, 1), sx, y, z)); }
  }
  const lidMesh = merged('coffer_lid', lid, mat);
  lidMesh.position.set(0, H, -D / 2);
  return group('coffer', merged('coffer_body', body, mat), lidMesh);
}

// ---------------------------------------------------------------- brazier (delete)
// A small iron fire-pan on three feet, of the kind kept on a desk to soften sealing wax: the
// desk-scale stand-in for the fireplace. Origin: centre, on the desk. `brazier_embers` glows by
// its emissive map; the app raises emissiveIntensity to flare it. Anchor `embers` is the top of
// the coals.
export function brazier() {
  reseed('brazier');
  const IRON = 0x5a4634;
  const parts = [lathe([
    [0, 0.014, 0.4], [0.02, 0.014, 0.5], [0.034, 0.02, 0.75], [0.046, 0.032, 0.95], [0.052, 0.044, 1.1], [0.0555, 0.049, 1.5], [0.0535, 0.0515, 1.35],
    [0.049, 0.048, 0.5], [0.044, 0.04, 0.3], [0.03, 0.03, 0.25], [0, 0.028, 0.25],
  ], 40, IRON)];
  for (let i = 0; i < 3; i++) {
    const an = i * 2.094 + 0.5;
    parts.push(at(cyl(0.0075, 0.004, 0.02, 8, IRON), Math.cos(an) * 0.03, 0.01, Math.sin(an) * 0.03));
  }
  for (const s of [-1, 1]) parts.push(at(torus(0.0105, 0.002, IRON, 18, 6), s * 0.061, 0.04, 0, 0.25 * s, Math.PI / 2, 0).rotateY(0.5));
  const bowl = merged('brazier_bowl', parts,
    std('brazier_iron', { map: texture(surface(256, { contrast: 0.4, scratches: 20, specks: 200, s: 95, gloss: [[0.95, 0.04, 0.5], [0.45, 0.2, -0.3]] })), vertexColors: true, roughness: 0.55, metalness: 0.7 }));

  // coals: dark lumps with ash on top, fire in the gaps
  const S = 256, seeds = Array.from({ length: 34 }, () => [R(0, S), R(0, S), R(0.3, 1)]);
  const [cc, cg] = canvas(S, S), [ce, eg] = canvas(S, S);
  const cell = new Float32Array(S * S), heat = new Float32Array(S * S), lump = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let d1 = 1e9, d2 = 1e9, s1 = 0;
      for (let k = 0; k < seeds.length; k++) { const d = Math.hypot(x - seeds[k][0], y - seeds[k][1]); if (d < d1) { d2 = d1; d1 = d; s1 = k; } else if (d < d2) d2 = d; }
      const i = y * S + x;
      cell[i] = d2 - d1;
      heat[i] = seeds[s1][2];
      lump[i] = d1;
    }
  }
  const middle = (x, y) => smooth(S * 0.52, S * 0.2, Math.hypot(x - S / 2, y - S / 2)); // hottest in the heart
  pixels(cg, (x, y) => {
    const i = y * S + x, ash = smooth(0.45, 0.7, fbm(x * 0.06, y * 0.06, 3, 96)) * smooth(2, 9, cell[i]);
    const t = 0.5 + 0.5 * fbm(x * 0.1, y * 0.1, 2, 97);
    return [mix(34 * t, 150, ash * 0.7), mix(24 * t, 140, ash * 0.7), mix(20 * t, 130, ash * 0.7)];
  });
  pixels(eg, (x, y) => {
    const i = y * S + x, m = middle(x, y), n = fbm(x * 0.05, y * 0.05, 2, 98);
    const crack = smooth(7, 0, cell[i]) * (0.35 + 0.65 * m) * (0.6 + 0.6 * n); // fire between the lumps
    const face = smooth(0.55, 1, heat[i]) * m * smooth(26, 4, lump[i]) * 0.55; // a few lumps glow through
    const e = clamp(crack + face);
    return [clamp(255 * e * 1.5, 0, 255), clamp(255 * e * e * 0.75, 0, 255), clamp(255 * e ** 4 * 0.3, 0, 255)];
  });
  const bed = sheet(18, 6, (u, v) => {
    const an = u * Math.PI * 2, r = v * 0.0475, x = Math.cos(an) * r, z = Math.sin(an) * r;
    const y = 0.037 + (1 - v * v) * 0.009 + (v > 0 && v < 1 ? (noise(x * 260 + 5, z * 260, 99) - 0.5) * 0.008 : 0);
    return [x, v === 1 ? 0.04 : y, z];
  });
  planarUV(bed, 0.1);
  const embers = mesh('brazier_embers', bed, std('brazier_embers', {
    map: texture(cc), emissiveMap: texture(ce), emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.95, metalness: 0, side: THREE.DoubleSide,
  }));
  return group('brazier', bowl, embers, anchor('embers', 0, 0.05, 0));
}

// ---------------------------------------------------------------- candle (focus timer)
// A tallow candle in a brass chamberstick. Origin: centre of the pan, on the desk.
// `candle_wax` has its origin at its own base: the app scales it in Y as the candle burns and
// sets `candle_top` (wick, flame, light anchor) to the new height. userData.height on
// `candle_wax` is the full height.
export const CANDLE = { socket: 0.012, height: 0.088 };
export function candle() {
  reseed('candle');
  const BRASS = 0xd2a654, TALLOW = 0xeadcae;
  const holder = merged('candle_holder', [
    lathe([
      [0, 0, 0.5], [0.03, 0, 0.5], [0.04, 0.002, 0.8], [0.044, 0.006, 1.1], [0.0465, 0.011, 1.4], [0.0445, 0.0116, 1.2], [0.04, 0.007, 0.65], [0.03, 0.005, 0.55],
      [0.0145, 0.005, 0.5], [0.0145, 0.008, 0.9], [0.0158, 0.02, 1.1], [0.0175, 0.024, 1.35], [0.0152, 0.0252, 1.1], [0.0125, 0.022, 0.4], [0.0125, CANDLE.socket, 0.3], [0, CANDLE.socket, 0.3],
    ], 40, BRASS),
    at(torus(0.0115, 0.0023, BRASS, 22, 8), 0.056, 0.0125, 0).rotateY(3.9), // thumb ring, toward the writer
  ], std('candle_brass', { map: texture(surface(256, { contrast: 0.24, scratches: 60, specks: 60, s: 101, gloss: [[0.8, 0.06, 0.7], [0.3, 0.2, -0.3]] })), vertexColors: true, roughness: 0.38, metalness: 0.85 }));

  const Hh = CANDLE.height, wax = [lathe([
    [0, 0, 0.8], [0.0112, 0, 0.75], [0.0114, Hh * 0.45, 0.95], [0.0112, Hh - 0.004, 1.05], [0.0106, Hh, 1.25], [0.008, Hh - 0.0016, 1.1], [0.003, Hh - 0.003, 0.9], [0, Hh - 0.003, 0.85],
  ], 24, TALLOW)];
  for (const [an, y, len] of [[0.6, Hh - 0.02, 0.016], [2.4, Hh - 0.034, 0.026], [4.3, Hh - 0.012, 0.01], [5.4, Hh - 0.05, 0.02]]) { // runs of wax
    wax.push(at(scaled(ball(0.0028, TALLOW, 8, 8), 1, len / 0.0056, 1), Math.cos(an) * 0.0118, y, Math.sin(an) * 0.0118));
  }
  wax.push(at(cyl(0.0007, 0.0008, 0.009, 6, 0x120a06), 0, Hh - 0.0015, 0)); // the wick: part of the wax mesh, to save a draw call
  const waxMesh = merged('candle_wax', wax, std('candle_wax', { vertexColors: true, roughness: 0.48, metalness: 0 }));
  waxMesh.position.y = CANDLE.socket;
  waxMesh.userData = { height: Hh };

  const flame = flameMesh('candle_flame', 'candle_flame', 0.028);
  flame.position.y = 0.005;
  const top = group('candle_top', flame, anchor('light', 0, 0.019, 0));
  top.position.y = CANDLE.socket + Hh - 0.003;
  return group('candle', holder, waxMesh, top);
}

// ---------------------------------------------------------------- cup (spill the draft)
// A handleless stoneware beaker of herb tea: honey glaze over buff clay, bare at the foot. Origin: centre
// of the foot, on the desk; it tips toward +Z. `cup_vessel` is the part that tips: its own origin is on
// the desk under the near side of the belly, so rotation.x = angle tips it toward +Z and 90 degrees lays
// it on its side. `cup_tea` is the surface of the tea, hidden once it has run out. Anchor `steam` is the
// middle of that surface; anchor `spill` is where the mouth meets the desk when the cup lies.
export const CUP = { belly: 0.0318, height: 0.0605, tea: 0.05 };
export function cup() {
  reseed('cup');
  const [c, g] = canvas(256, 256); // u around, v up the profile
  pixels(g, (x, y) => {
    const n = fbm(x * 0.02, y * 0.02, 4, 131), sp = fbm(x * 0.5, y * 0.5, 2, 132);
    const run = fbm(x * 0.09, y * 0.012, 3, 133); // glaze that ran down the wall
    let t = 0.74 + 0.42 * n + 0.3 * (run - 0.5);
    if (sp > 0.72) t *= 0.72; // iron speckle
    return [clamp(t * 236, 0, 255), clamp(t * 222, 0, 255), clamp(t * 196, 0, 255)];
  });
  strokes(g, 120, 256, 256, { len: [16, 60], width: [4, 11], angle: Math.PI / 2, spread: 0.25, palette: ['255,236,190', '40,22,10', '150,96,40'], alpha: [0.04, 0.1] });
  const GLAZE = 0xb97a30, CLAY = 0xa88c68, INSIDE = 0x7a5226, TEA = 0x6a3a10;
  const profile = [
    [0, 0, 0.5], [0.022, 0, 0.5], [0.0245, 0.002, 0.8], [0.0245, 0.006, 1], [0.027, 0.012, 0.85], [0.031, 0.026, 1.05], [CUP.belly, 0.036, 1.12],
    [0.0305, 0.046, 1], [0.0296, 0.052, 0.8], [0.0302, 0.054, 1.15], [0.0298, 0.0585, 1.3], [0.0288, CUP.height, 1.45],
    [0.027, 0.0595, 1], [0.0268, 0.05, 0.55], [0.0275, 0.03, 0.4], [0.024, 0.012, 0.32], [0, 0.009, 0.3],
  ];
  const body = lathe(profile, 40, 0xffffff);
  const col = body.attributes.color, hues = [CLAY, GLAZE, INSIDE].map((h) => new THREE.Color(h));
  for (let i = 0; i < col.count; i++) { // bare clay at the foot, glaze above it, a darker glaze inside
    const j = i % profile.length, hue = hues[j < 5 ? 0 : j < 12 ? 1 : 2], s = col.getX(i);
    col.setXYZ(i, hue.r * s, hue.g * s, hue.b * s);
  }
  const tea = lathe([[0.0267, CUP.tea, 1.5], [0.021, CUP.tea, 0.95], [0.012, CUP.tea, 0.8], [0, CUP.tea, 0.72]], 32, TEA); // lighter at the wall, where it is thin
  const bodyMesh = mesh('cup_body', body, std('cup_glaze', { map: texture(c), vertexColors: true, roughness: 0.34, metalness: 0, side: THREE.DoubleSide }));
  const teaMesh = mesh('cup_tea', tea, std('cup_tea', { vertexColors: true, roughness: 0.06, metalness: 0 }));
  const vessel = group('cup_vessel', bodyMesh, teaMesh, anchor('steam', 0, CUP.tea, -CUP.belly));
  bodyMesh.position.z = teaMesh.position.z = -CUP.belly;
  vessel.position.z = CUP.belly;
  return group('cup', vessel, anchor('spill', 0, 0, CUP.belly + CUP.height));
}

// ---------------------------------------------------------------- letter (inbox)
// One folded and sealed letter, 0.115 x 0.078. The app clones it for each letter in the pile.
// Origin: centre of its underside.
export const letter = () => packet('letter', false);

// ---------------------------------------------------------------- letter-ribboned (a messenger's letter)
// The same packet tied crosswise with a blue-green silk ribbon under its seal: the letter an important
// sender's messenger brings. Same size and origin as the letter, so it takes a letter's place in the pile.
export const letterRibboned = () => packet('letter_ribboned', true);

function packet(name, ribbon) {
  reseed(name);
  const TW = 512, TH = 348;
  const [c, g] = canvas(TW, TH);
  pixels(g, (x, y) => {
    const t = 0.9 + 0.14 * fbm(x * 0.012, y * 0.012, 4, 111) + 0.03 * (fbm(x * 0.2, y * 0.2, 2, 112) - 0.5);
    const e = Math.min(x, y, TW - x, TH - y), ed = smooth(22, 0, e) * 0.3;
    return [clamp(200 * t * (1 - ed), 0, 255), clamp(192 * t * (1 - ed * 1.2), 0, 255), clamp(172 * t * (1 - ed * 1.6), 0, 255)];
  });
  // a folded packet: side folds tucked under, and one long flap coming down to a blunt point
  const fx = TW * 0.52, fy = TH * 0.6, f0 = TH * 0.3;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(TW, 0); g.lineTo(TW, f0); g.lineTo(fx + 30, fy); g.lineTo(fx - 30, fy); g.lineTo(0, f0 + 8); g.closePath();
  g.fillStyle = 'rgba(255,252,240,0.16)'; // the flap lies on top and catches more light
  g.fill();
  g.lineJoin = 'round';
  for (const [o, lw, st] of [[5, 9, 'rgba(96,66,30,0.16)'], [2, 2.5, 'rgba(96,66,30,0.5)'], [-1, 1.5, 'rgba(255,252,238,0.7)']]) { // its edge and the shadow under it
    g.beginPath(); g.moveTo(0, f0 + 8 + o); g.lineTo(fx - 30, fy + o); g.lineTo(fx + 30, fy + o); g.lineTo(TW, f0 + o);
    g.lineWidth = lw; g.strokeStyle = st; g.stroke();
  }
  for (const x of [TW * 0.07, TW * 0.935]) { g.fillStyle = 'rgba(110,76,36,0.2)'; g.fillRect(x, 0, 2, TH); g.fillStyle = 'rgba(255,250,232,0.35)'; g.fillRect(x + 2, 0, 2, TH); }
  dab(g, fx, fy, 60, '120,84,40', 0.12);
  if (ribbon) {
    // two bands that cross where the wax holds them: a shadow under each, the silk, a sheen along it
    for (const [x, y, w, h] of [[fx - 15, 0, 30, TH], [0, fy - 15, TW, 30]]) {
      g.fillStyle = 'rgba(60,40,18,0.35)'; g.fillRect(x + 3, y + 3, w, h);
      g.fillStyle = 'rgb(24,98,112)'; g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(150,226,232,0.4)'; if (w < h) g.fillRect(x + 6, y, 6, h); else g.fillRect(x, y + 6, w, 6);
      g.fillStyle = 'rgba(6,34,42,0.45)'; if (w < h) g.fillRect(x + w - 6, y, 6, h); else g.fillRect(x, y + h - 6, w, 6);
    }
  }
  g.fillStyle = '#fff'; // blank patch the wax samples, so only its tint colours it
  g.fillRect(0, 0, 10, 10);
  const paper = box(0.115, 0.0036, 0.078, { nx: [0.1, 0.1, 0.2, 0.12], px: [0.1, 0.1, 0.2, 0.12], pz: [0.1, 0.1, 0.2, 0.12], nz: [0.1, 0.1, 0.2, 0.12], ny: [0.1, 0.2, 0.3, 0.4] });
  paper.translate(0, 0.0018, 0);
  const waxGeo = lathe([[0.0098, 0, 0.6], [0.0094, 0.0012, 0.95], [0.0078, 0.0021, 1.25], [0.0058, 0.0016, 0.9], [0, 0.0017, 1]], 18, 0x93201a);
  const p = waxGeo.attributes.position;
  for (let i = 0; i < p.count; i++) { const th = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.1 * Math.sin(th * 3 + 1) + 0.06 * Math.sin(th * 5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  flatUV(waxGeo, 0.01, 0.99);
  at(waxGeo, (fx / TW - 0.5) * 0.115, 0.0036, (fy / TH - 0.5) * 0.078);
  return group(name, merged(`${name}_paper`, [paper, waxGeo], std(`${name}_paper`, { map: texture(c), vertexColors: true, roughness: 0.7, metalness: 0 })));
}

// ---------------------------------------------------------------- leaflet (a newsletter)
// A printed handbill, 0.075 x 0.11, as it comes under the door: unsealed, one fold across the middle,
// a heading, a small woodcut and columns of print nobody can read. Greyer and thinner than a letter.
// Origin: centre of its underside. Top of the print toward -Z.
export function leaflet() {
  reseed('leaflet');
  const TW = 300, TH = 440;
  const [c, g] = canvas(TW, TH);
  pixels(g, (x, y) => {
    const t = 0.9 + 0.12 * fbm(x * 0.015, y * 0.015, 4, 211) + 0.04 * (fbm(x * 0.25, y * 0.25, 2, 212) - 0.5);
    const e = Math.min(x, y, TW - x, TH - y), ed = smooth(16, 0, e) * 0.35;
    const fold = 1 - 0.14 * smooth(7, 0, Math.abs(y - TH * 0.5)); // the crease it was carried by
    return [clamp(188 * t * fold * (1 - ed), 0, 255), clamp(180 * t * fold * (1 - ed * 1.1), 0, 255), clamp(160 * t * fold * (1 - ed * 1.4), 0, 255)];
  });
  const ink = (a) => `rgba(34,24,16,${a})`;
  // the heading: one line of heavy black letter, as upright strokes of uneven width
  for (let x = 34; x < TW - 34;) { const w = R(5, 12); g.fillStyle = ink(R(0.7, 0.9)); g.fillRect(x, 30 + R(-2, 2), w, 34 + R(-3, 3)); x += w + R(2, 7); }
  g.fillStyle = ink(0.6); g.fillRect(30, 76, TW - 60, 3);
  // the woodcut: a dark block cut with a few pale lines
  g.fillStyle = ink(0.8); g.fillRect(34, 94, 96, 96);
  g.strokeStyle = 'rgba(206,198,176,0.75)'; g.lineWidth = 3;
  for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(40 + R(0, 84), 100 + R(0, 84)); g.lineTo(40 + R(0, 84), 100 + R(0, 84)); g.stroke(); }
  // the print: lines of short words, beside the woodcut and then in two columns under it
  const line = (x0, x1, y) => { for (let x = x0; x < x1;) { const w = Math.min(R(8, 26), x1 - x); g.fillStyle = ink(R(0.4, 0.62)); g.fillRect(x, y, w, 4); x += w + 5; } };
  for (let y = 96; y < 190; y += 11) line(142, TW - 32, y);
  for (let y = 206; y < TH - 34; y += 11) { if (Math.abs(y - TH * 0.5) < 8) continue; line(34, 142, y); line(158, TW - 32, y); }
  const paper = box(0.075, 0.002, 0.11, { nx: [0.02, 0.02, 0.06, 0.06], px: [0.02, 0.02, 0.06, 0.06], pz: [0.02, 0.02, 0.06, 0.06], nz: [0.02, 0.02, 0.06, 0.06], ny: [0.02, 0.02, 0.06, 0.06] });
  paper.translate(0, 0.001, 0); // 2 mm: a letter's wax must not show through the leaflet that lies on it
  return group('leaflet', merged('leaflet_sheet', [paper], std('leaflet_sheet', { map: texture(c), vertexColors: true, roughness: 0.85, metalness: 0 })));
}
