// The painters: every texture on the desk, in gouache. Each paints a canvas from a seed and returns its texture.
import { rand, R, pick, reseed, smooth, mix, noise, fbm, canvas, texture, pixels, blob, stroke, flip } from './lib.js';
import { dx, contact, star, crescent, leaf, vine, hare, snail, deckle, weave, dy } from './marks.js';

/** The palette. Parts are tinted with it by vertex colour. */
export const P = {
  gold: 0xe2a33c,
  lamp: 0x1f6f78,
  ink: 0x2c4a9c,
  clay: 0xc99a72,
  cupIn: 0x8a5a3a,
  tea: 0xb4561c,
  leaf: 0x7f9a3c,
  chest: [0x3f7a6c, 0x4a8a78, 0x6a3a34],
  iron: 0x4a4358,
  iron2: 0x8f8ba6,
  coal: 0x2a1c26,
  wax: 0xf6e3b8,
  handle: 0x8c2f3e,
  wood: 0x9a5e3a,
  seal: 0xc42b3c,
  sealHi: 0xffa08c,
  book: [0x7a2540, 0x24606e],
  ribbon: 0x2f7f8c,
  ribbonHi: 0x4aa3ac,
  paper: 0xf0dcb0,
  paper2: 0xdcc08c,
  paper3: 0xc6a470,
  shaft: [0xe8c98c, 0xfff2d6],
};
/** The depths of the desk's boards, far to near. */
export const BOARDS = [0.158, 0.186, 0.142, 0.196, 0.168];
export function desk() {
  reseed('deskA');
  const TW = 2048,
    TH = 1280,
    [c, g] = canvas(TW, TH);
  const hues = [
    ['#6e4a42', '#7d5449', '#5c3e42', '#8a6050', '#664650'], ['#5f4144', '#6e4a4a', '#503840', '#7b5450', '#604252'],
    ['#75503f', '#845b46', '#644440', '#946a50', '#6c4a4a'], ['#634344', '#724c48', '#543a42', '#80584c', '#5e4252'],
    ['#6f4b41', '#7e5648', '#5f4142', '#8c6450', '#68484e'],
  ];
  let z = 0;
  g.lineCap = 'round';
  BOARDS.forEach((w, b) => {
    const y0 = (z / 0.85) * TH,
      y1 = ((z + w) / 0.85) * TH,
      H = y1 - y0;
    z += w;
    g.save();
    g.beginPath();
    g.rect(0, y0, TW, H);
    g.clip();
    const cut = [0, ...[[620], [1410], [420], [1560], [820]][b], TW];
    for (let s = 0; s < cut.length - 1; s++) {
      const x0 = cut[s],
        x1 = cut[s + 1],
        pal = hues[(b + s * 2) % 5];
      g.save();
      g.beginPath();
      g.rect(x0, y0, x1 - x0, H);
      g.clip();
      g.fillStyle = pal[0];
      g.fillRect(x0, y0, x1 - x0, H);
      const wave = (x, v) => y0 + v * H + Math.sin(x * 0.0042 + b * 2 + s) * 9 + Math.sin(x * 0.011 + b) * 3;
      for (let i = 0; i < 210; i++) {
        const x = R(x0 - 60, x1 + 60),
          v = R(-0.05, 1.05),
          l = R(110, 420);
        g.globalAlpha = R(0.35, 0.8);
        stroke(g, x, wave(x, v), l, R(7, 24), Math.cos(x * 0.0042 + b * 2 + s) * 0.038, pick(pal), { dry: 0.9, bow: R(-4, 4) });
      }
      g.globalAlpha = 1;
      // the grain is drawn, a few long inked lines that swell and thin and part round a knot
      const kx = R(x0 + 160, x1 - 160),
        kv = R(0.32, 0.68),
        kr = R(15, 25),
        ky = wave(kx, kv);
      for (let i = 0; i < 11; i++) {
        const v = (i + R(0.2, 0.8)) / 11,
          up = [];
        let xs = x0 + (rand() < 0.4 ? R(0, (x1 - x0) * 0.5) : -10),
          xe = x1 - (rand() < 0.4 ? R(0, (x1 - x0) * 0.4) : -10);
        const ph = R(0, 6);
        for (let x = xs; x < xe; x += 14) {
          const yy = wave(x, v),
            dd = yy - ky,
            push = Math.sign(dd || 1) * kr * 1.5 * Math.exp(-(((x - kx) / (kr * 4.4)) ** 2)) * Math.exp(-((dd / (H * 0.3)) ** 2));
          up.push([x, yy + push, 1.1 + 1.5 * (0.5 + 0.5 * Math.sin(x * 0.012 + ph)) * Math.min(1, (x - xs) / 80, (xe - x) / 80)]);
        }
        g.fillStyle = `rgba(58,24,38,${R(0.45, 0.75)})`;
        g.beginPath();
        up.forEach(([x, y, w]) => g.lineTo(x, y - w * 0.6));
        up.reverse().forEach(([x, y, w]) => g.lineTo(x, y + w * 0.6));
        g.fill();
        if (i % 3 === 0) {
          g.fillStyle = 'rgba(226,150,94,0.28)';
          g.beginPath();
          up.forEach(([x, y, w]) => g.lineTo(x, y + 2 + w));
          up.reverse().forEach(([x, y, w]) => g.lineTo(x, y + 4 + w * 1.6));
          g.fill();
        }
      }
      blob(g, kx, ky, kr, { wobble: 0.22, squash: 0.6 });
      g.fillStyle = '#4a2c38';
      g.fill();
      g.strokeStyle = pal[3];
      g.lineWidth = 2.4;
      g.beginPath();
      for (let q = 0; q < 46; q++) {
        const t = q * 0.24,
          r = kr * 0.82 * (q / 46);
        g.lineTo(kx + Math.cos(t) * r, ky + Math.sin(t) * r * 0.6);
      }
      g.stroke();
      g.restore();
      if (x0 > 0) {
        g.fillStyle = '#2c1222';
        g.fillRect(x0 - 3, y0, 6, H);
        g.fillStyle = 'rgba(236,166,104,0.5)';
        g.fillRect(x0 + 3, y0, 3, H);
        for (const sx of [-26, 26])
          for (const v of [0.24, 0.76]) {
            const X = x0 + sx,
              Y = y0 + v * H;
            g.fillStyle = '#331626';
            g.beginPath();
            g.arc(X, Y, 7.5, 0, 7);
            g.fill();
            g.fillStyle = '#c98a5c';
            g.beginPath();
            g.arc(X - 1.6, Y - 1.8, 3.6, 0, 7);
            g.fill();
          }
      }
    }
    // the worn, paler arris of each board, laid on dry
    for (let x = 0; x < TW; x += R(50, 130)) {
      g.globalAlpha = R(0.35, 0.8);
      stroke(g, x, y0 + 7 + R(-1, 2), R(80, 190), R(4, 8), 0, pick(['#c98a58', '#b87650', '#d49a62']), { dry: 1 });
      g.globalAlpha = R(0.3, 0.6);
      stroke(g, x, y1 - 7, R(60, 180), R(4, 9), 0, '#46202e', { dry: 1 });
    }
    g.globalAlpha = 1;
    g.restore();
    g.fillStyle = '#200c1c';
    g.fillRect(0, y1 - 3.5, TW, 7);
  });
  // a scribe has cut things into the wood while waiting for words
  const carve = (draw) => {
    for (const [o, st, lw] of [[2.2, 'rgba(240,176,116,0.55)', 3], [0, 'rgba(48,18,34,0.9)', 4]]) {
      g.save();
      g.translate(o * 0.6, o);
      g.strokeStyle = st;
      g.lineWidth = lw;
      g.lineJoin = 'round';
      draw();
      g.restore();
    }
  };
  carve(() => {
    crescent(g, dx(-0.19), dy(0.375), 26, -0.5);
    g.stroke();
    star(g, dx(-0.165), dy(0.36), 9, 5);
    g.stroke();
  });
  for (let i = 0; i < 9; i++)
    carve(() => {
      g.beginPath();
      const x = dx(0.205) + i * 13 + (i > 4 ? 10 : 0),
        y = dy(0.02);
      if (i === 4) {
        g.moveTo(x - 52, y + 24);
        g.lineTo(x + 4, y - 22);
      } else {
        g.moveTo(x, y - 18 + (i % 3));
        g.lineTo(x + 2, y + 18);
      }
      g.stroke();
    });
  const spl = (mx, mz, n, sp, r0, r1, col) => {
    for (let i = 0; i < n; i++) {
      const a = R(0, 6.3),
        d = sp * rand() ** 1.5;
      blob(g, dx(mx) + Math.cos(a) * d, dy(mz) + Math.sin(a) * d, R(r0, r1) * (1 - (d / sp) * 0.7), { wobble: 0.35 });
      g.fillStyle = col;
      g.fill();
    }
  };
  spl(0.235, -0.13, 22, 110, 2, 13, '#1a1636');
  spl(-0.2, 0.3, 8, 60, 2, 9, '#1a1636');
  spl(0.21, 0.24, 9, 60, 2, 9, '#a82436');
  spl(0.4, 0.13, 7, 50, 3, 9, '#ecd3a0');
  contact(g, '30,8,34', 0.8, 15, 0.005);
  const t = texture(c, { mirror: true });
  return t;
}
export function page() {
  reseed('pageA');
  const TW = 1024,
    TH = 1325,
    [cm, m] = canvas(TW, TH);
  deckle(m, TW, TH, { tear: 6, whole: 0.567 }); // whole where the wax is pressed
  const [c, g] = canvas(TW, TH);
  pixels(g, (x, y) => {
    const n = fbm(x * 0.004, y * 0.004, 3, 1),
      f = fbm(x * 0.07, y * 0.07, 2, 3) - 0.5,
      e = Math.min(x, y, TW - x, TH - y),
      k = smooth(70, 0, e + 40 * (fbm(x * 0.015, y * 0.015, 3, 8) - 0.5)),
      t = 0.965 + 0.05 * n + 0.02 * f;
    return [mix(253 * t, 226, k * 0.75), mix(241 * t, 178, k * 0.75), mix(212 * t, 112, k * 0.75)];
  });
  for (let i = 0; i < 420; i++) {
    g.globalAlpha = R(0.05, 0.14);
    stroke(g, R(0, TW), R(0, TH), R(90, 260), R(14, 44), 0.5 + R(-0.5, 0.5), pick(['#fff8e2', '#f0d9a4', '#f8e8c0']), { dry: 1 });
  }
  g.globalAlpha = 1;
  // a painted margin: a vine up the left and along the foot, a hare who reads, a snail
  g.globalAlpha = 0.86;
  const V = {
    every: 74,
    size: 21,
    stem: '#5c7a5a',
    lw: 3,
    leaves: ['#4f8a80', '#7f9a4a', '#3f7484', '#9aa84e'],
    berry: ['#c8485a', '#dd8a3c'],
    dots: '#d9a13e',
    vein: 'rgba(255,244,214,0.7)',
  };
  vine(
    g,
    [[56, 300], [48, 450], [58, 610], [46, 770], [58, 930], [50, 1090]],
    { ...V, size: 17 },
  );
  vine(
    g,
    [[210, 1262], [340, 1272], [480, 1258], [610, 1270]],
    V,
  );
  vine(
    g,
    [[972, 470], [964, 620], [976, 770], [966, 930]],
    { ...V, size: 17 },
  );
  hare(g, 958, 1040, 38, { ink: '#5a3a36', fur: '#d9a878', coat: '#3f7484', flip: -1 });
  snail(g, 700, 60, 26, { ink: '#5a3a36', shell: '#dd9a52', body: '#e8cfa0' });
  for (let i = 0; i < 5; i++) {
    g.fillStyle = '#d9a13e';
    star(g, 130 + i * 34, 52 + (i % 2) * 14, 7 + (i % 3) * 2, 5);
    g.fill();
  }
  g.fillStyle = '#3f7484';
  crescent(g, 330, 56, 18, -0.5);
  g.fill();
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(cm, 0, 0);
  return texture(c, { jpeg: false });
}
export function mat() {
  reseed('rugA');
  const W = 640,
    H = 823,
    FR = 46,
    [c, g] = canvas(W, H),
    N = '#23406e',
    T = '#2f7f88',
    C = '#efd9a8',
    G = '#dd9a3a',
    Rr = '#b23a48',
    D = '#182a50';
  g.fillStyle = N;
  g.fillRect(0, 0, W, H);
  const fr = (i, w, col) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.strokeRect(i + w / 2, FR + i + w / 2, W - 2 * i - w, H - 2 * FR - 2 * i - w);
  };
  fr(0, 12, D);
  fr(12, 46, T);
  fr(58, 6, C);
  fr(64, 12, Rr);
  fr(76, 5, C);
  const L = (x, y, a) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    leaf(g, -14, 0, 15, 0, 'leaf', C);
    g.fillStyle = G;
    g.beginPath();
    g.arc(20, 0, 5, 0, 7);
    g.fill();
    g.restore();
  };
  for (let x = 60; x < W - 40; x += 52) {
    L(x, FR + 35, 0);
    L(x, H - FR - 35, Math.PI);
  }
  for (let y = FR + 90; y < H - FR - 60; y += 52) {
    L(35, y, -1.57);
    L(W - 35, y, 1.57);
  }
  g.fillStyle = D;
  g.beginPath();
  g.arc(W / 2, H / 2, 178, 0, 7);
  g.fill();
  g.strokeStyle = G;
  g.lineWidth = 7;
  g.stroke();
  g.strokeStyle = C;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(W / 2, H / 2, 160, 0, 7);
  g.stroke();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(a);
    g.fillStyle = i % 2 ? G : C;
    g.beginPath();
    g.moveTo(-10, -92);
    g.lineTo(0, i % 2 ? -132 : -148);
    g.lineTo(10, -92);
    g.fill();
    g.restore();
  }
  g.fillStyle = G;
  g.beginPath();
  g.arc(W / 2, H / 2, 84, 0, 7);
  g.fill();
  g.fillStyle = C;
  crescent(g, W / 2 - 4, H / 2, 58, 0);
  g.fill();
  for (const [x, y] of [[150, 170], [W - 150, 170], [150, H - 170], [W - 150, H - 170], [W / 2, 160], [W / 2, H - 160]]) {
    g.fillStyle = C;
    star(g, x, y, 24, 8, 0.45);
    g.fill();
    g.fillStyle = Rr;
    g.beginPath();
    g.arc(x, y, 6, 0, 7);
    g.fill();
  }
  for (let i = 0; i < 40; i++) {
    const x = R(100, W - 100),
      y = R(FR + 100, H - FR - 100);
    if (Math.hypot(x - W / 2, y - H / 2) < 195) continue;
    g.fillStyle = pick([C, G, T]);
    star(g, x, y, R(5, 9), 4, 0.4);
    g.fill();
  }
  weave(g, g.getImageData(0, 0, W, H).data, FR, [236, 206, 150], { worn: 0.16 });
  return texture(c, { jpeg: false });
}
function gilded(S, draw) {
  const [c, g] = canvas(S, S);
  draw(g);
  return c;
}
const bookGold = (g, S, st) => {
  g.strokeStyle = g.fillStyle = st;
  g.lineWidth = 4;
  const box = (y0, y1) => {
    const x0 = S * 0.02,
      x1 = S * 0.98;
    g.lineWidth = 4;
    g.strokeRect(x0 + 16, y0 + 14, x1 - x0 - 32, y1 - y0 - 28);
    g.lineWidth = 2;
    g.strokeRect(x0 + 25, y0 + 23, x1 - x0 - 50, y1 - y0 - 46);
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  };
  {
    const [x, y] = box(S * 0.01, S * 0.37);
    crescent(g, x - 90, y, 46, -0.3);
    g.fill();
    star(g, x - 40, y - 26, 15, 5);
    g.fill();
    star(g, x + 6, y + 34, 9, 5);
    g.fill();
    star(g, x + 62, y - 34, 10, 5);
    g.fill();
    star(g, x + 120, y + 6, 26, 8, 0.4);
    g.fill();
    g.lineWidth = 2.5;
    vine(
      g,
      [[x - 200, y + 70], [x - 80, y + 82], [x + 60, y + 70], [x + 200, y + 84]],
      { every: 58, size: 15, stem: st, lw: 2.5, leaves: [st], berry: [st] },
    );
  }
  {
    const [x, y] = box(S * 0.4, S * 0.76);
    star(g, x, y, 60, 8, 0.42);
    g.stroke();
    vine(
      g,
      [[x - 220, y], [x - 110, y + 20], [x - 60, y]],
      { every: 40, size: 16, stem: st, lw: 2.5, leaves: [st], berry: [st] },
    );
    vine(
      g,
      [[x + 220, y], [x + 110, y - 20], [x + 60, y]],
      { every: 40, size: 16, stem: st, lw: 2.5, leaves: [st], berry: [st] },
    );
  }
};
export function books() {
  reseed('booksTex');
  const S = 768,
    [c, g] = canvas(S, S);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, S, S);
  const fillB = (y0, y1, pal) => {
    g.save();
    g.beginPath();
    g.rect(0, y0, S, y1 - y0);
    g.clip();
    g.fillStyle = pal[0];
    g.fillRect(0, y0, S, y1 - y0);
    for (let i = 0; i < 120; i++) {
      g.globalAlpha = R(0.2, 0.5);
      stroke(g, R(0, S), R(y0, y1), R(60, 180), R(10, 26), R(-0.4, 0.4), pick(pal), { dry: 1 });
    }
    g.restore();
  };
  fillB(0, S * 0.385, ['#24606e', '#2f7280', '#1c4c5c', '#3a8088']);
  fillB(S * 0.385, S * 0.775, ['#7a2540', '#8c3048', '#641c38', '#9a3c4c']);
  for (let y = S * 0.79; y < S * 0.985; y += 3) {
    g.fillStyle = pick(['#f2dfb2', '#dcc08a', '#c9a870', '#fbeecb']);
    g.fillRect(S * 0.53, y, S * 0.45, 2.4);
  }
  reseed('gild');
  bookGold(g, S, '#f0b84e');
  return texture(c);
}
export const booksGold = () => {
  const S = 768;
  reseed('gild');
  return texture(
    gilded(S, (g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, S, S);
      bookGold(g, S, 'rgb(0,0,255)');
    }),
    { srgb: false },
  );
};
export function cup() {
  reseed('cupTex');
  const W = 768,
    H = 256,
    [c, g] = canvas(W, H);
  g.fillStyle = '#e07a3c';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    g.globalAlpha = R(0.3, 0.6);
    stroke(g, R(0, W), R(0, H), R(40, 120), R(8, 20), R(-0.2, 0.2), pick(['#e8894a', '#d2683a', '#ee9c58', '#c85c40']), { dry: 1 });
  }
  g.globalAlpha = 1;
  const Y = (j) => H * (1 - j / 17);
  g.fillStyle = '#fbeac4';
  g.fillRect(0, Y(9.6), W, Y(6.4) - Y(9.6));
  g.fillStyle = '#24606e';
  for (const j of [9.75, 6.45]) g.fillRect(0, Y(j) - 2, W, 4);
  for (let i = 0; i < 12; i++) {
    const x = ((i + 0.5) * W) / 12,
      y = Y(8);
    leaf(g, x - 14, y + 5, 13, -0.4, 'leaf', '#2f7f88');
    leaf(g, x + 8, y + 3, 10, 0.5, 'leaf', '#7f9a4a');
    g.fillStyle = '#c42b3c';
    g.beginPath();
    g.arc(x + 26, y - 2, 4.5, 0, 7);
    g.fill();
  }
  for (let i = 0; i < 28; i++) {
    g.fillStyle = '#fbeac4';
    g.beginPath();
    g.arc(((i + 0.5) * W) / 28, Y(10.6), 3.6, 0, 7);
    g.fill();
  }
  return texture(c);
}
export function letter() {
  reseed('letTex');
  const W = 512,
    H = 348,
    [c, g] = canvas(W, H);
  g.fillStyle = '#e2c898';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 150; i++) {
    g.globalAlpha = R(0.15, 0.4);
    stroke(g, R(0, W), R(0, H), R(60, 160), R(10, 30), 0.3 + R(-0.4, 0.4), pick(['#ecd6aa', '#d6b680', '#e2c794', '#ceac76']), { dry: 1 });
  }
  g.globalAlpha = 1;
  const X = W * 0.52,
    Y = H * 0.6;
  g.fillStyle = 'rgba(120,64,60,0.35)';
  g.beginPath();
  g.moveTo(0, 18);
  g.lineTo(X, Y + 12);
  g.lineTo(W, 18);
  g.lineTo(W, 0);
  g.lineTo(0, 0);
  g.fill();
  g.fillStyle = '#ecd8ae';
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(X * 0.7, Y * 0.72, X, Y);
  g.quadraticCurveTo(X * 1.3, Y * 0.72, W, 0);
  g.fill();
  for (let i = 0; i < 40; i++) {
    g.save();
    g.clip();
    g.globalAlpha = 0.3;
    stroke(g, R(0, W), R(0, H * 0.6), R(60, 160), R(8, 20), 0.6, pick(['#f2e2bc', '#e2c794']), { dry: 1 });
    g.restore();
  }
  g.strokeStyle = '#8a4e48';
  g.lineWidth = 3;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(2, 4);
  g.quadraticCurveTo(X * 0.7, Y * 0.72, X, Y);
  g.quadraticCurveTo(X * 1.3, Y * 0.72, W - 2, 4);
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(4, H - 6);
  g.lineTo(X - 60, Y - 22);
  g.moveTo(W - 4, H - 6);
  g.lineTo(X + 62, Y - 24);
  g.stroke();
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 7, 7);
  g.fillStyle = '#d8b884';
  g.fillRect(8, H * 0.4, 14, 60);
  return texture(c);
}
/** A handbill in two inks: a heading, a woodcut of a hare under the moon, print nobody can read. */
export function leaflet() {
  reseed('leaflet');
  const W = 352, H = 512, INK = '#3a2430', RED = '#a83a40';
  const [c, g] = canvas(W, H);
  g.fillStyle = '#d9cdb4';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 110; i++) {
    g.globalAlpha = R(0.15, 0.4);
    stroke(g, R(0, W), R(0, H), R(50, 140), R(10, 26), 0.2 + R(-0.4, 0.4), pick(['#e4dac2', '#cbbd9f', '#ded2ba', '#c3b594']), { dry: 1 });
  }
  g.globalAlpha = 1;
  // the frame and the heading, in upright strokes of uneven width
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(17, 17, W - 34, H - 34);
  g.lineWidth = 1.5;
  g.strokeRect(23, 23, W - 46, H - 46);
  for (let x = 42; x < W - 46; ) {
    const w = R(6, 13);
    stroke(g, x + w / 2, 52, 38 + R(-4, 4), w, Math.PI / 2 + R(-0.05, 0.05), x < 74 ? RED : INK, { dry: 0 });
    x += w + R(3, 7);
  }
  // the woodcut
  g.fillStyle = INK;
  g.fillRect(38, 86, 136, 128);
  g.fillStyle = '#d9cdb4';
  crescent(g, 142, 116, 16, -0.4);
  g.fill();
  for (const [x, y, r] of [[60, 106, 5], [92, 122, 4], [112, 101, 4], [62, 146, 3.5]]) {
    star(g, x, y, r, 5);
    g.fill();
  }
  for (let i = 0; i < 9; i++) stroke(g, 106 + R(-52, 52), 200 + R(-7, 7), R(24, 60), 2.4, R(-0.1, 0.1), '#d9cdb4', { dry: 0 });
  hare(g, 104, 176, 24, { ink: '#241620', fur: '#d9cdb4', coat: '#b8a888' });
  // the print, beside the woodcut and then in two columns under it
  const line = (x0, x1, y) => {
    for (let x = x0; x < x1 - 4; ) {
      const w = Math.min(R(9, 28), x1 - x);
      stroke(g, x + w / 2, y, w, 4.6, R(-0.02, 0.02), INK, { dry: 0 });
      x += w + 6;
    }
  };
  g.globalAlpha = 0.78;
  for (let y = 94; y < 214; y += 13) line(188, W - 40, y);
  for (let y = 236; y < H - 40; y += 13) if (Math.abs(y - H / 2) > 9) for (const x of [40, 186]) line(x, x + 128, y);
  g.globalAlpha = 1;
  g.fillStyle = RED;
  star(g, W / 2, H - 42, 9, 5);
  g.fill();
  g.fillStyle = 'rgba(90,60,70,0.28)'; // the crease
  g.fillRect(0, H / 2 - 2, W, 3);
  g.fillStyle = '#b3a588'; // where the cut edge takes its colour
  g.fillRect(6, H * 0.45, 10, 50);
  return texture(c);
}
export function papers() {
  reseed('papTex');
  const S = 512,
    [c, g] = canvas(S * 2, S);
  for (const [ox, sd, base] of [[0, 11, '#ecd6a6'], [S, 21, '#2a4a72']]) {
    const [m, mg] = canvas(S, S);
    deckle(mg, S, S, { tear: 3, seed: sd, depth: 0.7 });
    mg.globalCompositeOperation = 'source-in';
    mg.fillStyle = base;
    mg.fillRect(0, 0, S, S);
    g.drawImage(m, ox, 0);
  }
  g.globalCompositeOperation = 'source-atop';
  g.save();
  for (let i = 0; i < 120; i++) {
    g.globalAlpha = 0.25;
    const l = rand() < 0.5;
    stroke(g, l ? R(0, S) : R(S, 2 * S), R(0, S), R(80, 200), R(12, 34), 0.3, l ? pick(['#f6e6be', '#dcc08c']) : pick(['#335a84', '#223c62']), { dry: 1 });
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#6a3e44';
  g.lineCap = 'round';
  for (let r = 0; r < 12; r++) {
    let x = 60;
    const y = 80 + r * 30,
      end = r === 11 ? 240 : 440;
    while (x < end) {
      const w = R(18, 58);
      g.beginPath();
      g.moveTo(x, y);
      for (let d = 0; d < w; d += 3) g.lineTo(x + d, y + Math.sin(d * R(0.9, 1.3)) * R(1.5, 5));
      g.lineWidth = R(1.6, 2.6);
      g.stroke();
      x += w + R(8, 14);
    }
  }
  // the other leaf is a chart of the night: moons in their order round a gilt sun
  const X = S + 256,
    Y = 256;
  g.strokeStyle = g.fillStyle = '#f0c566';
  g.lineWidth = 3;
  for (const r of [205, 150, 62]) {
    g.beginPath();
    g.arc(X, Y, r, 0, 7);
    g.stroke();
  }
  star(g, X, Y, 50, 12, 0.55);
  g.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const px = X + Math.cos(a) * 178,
      py = Y + Math.sin(a) * 178;
    g.fillStyle = '#f8e8c0';
    g.beginPath();
    g.arc(px, py, 19, 0, 7);
    g.fill();
    g.fillStyle = '#223c62';
    g.beginPath();
    g.arc(px + 38 * (i / 8) - 2, py, 19, 0, 7);
    if (i) {
      g.save();
      g.beginPath();
      g.arc(px, py, 19.5, 0, 7);
      g.clip();
      g.beginPath();
      g.arc(px + (i - 4) * 9.5, py, 18, 0, 7);
      g.fill();
      g.restore();
    }
  }
  g.fillStyle = '#f8e8c0';
  for (let i = 0; i < 60; i++) {
    const a = R(0, 6.3),
      r = R(75, 140);
    star(g, X + Math.cos(a) * r, Y + Math.sin(a) * r, R(2, 6), 4, 0.35);
    g.fill();
  }
  g.restore();
  return texture(c, { jpeg: false });
}
export function quill(CX) {
  reseed('quillTex');
  const W = 320,
    H = 1024,
    X = W * CX,
    [c, g] = canvas(W, H);
  const prof = (u) => Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.05)), 0.55);
  g.beginPath();
  for (let i = 0; i <= 200; i++) {
    const u = i / 200;
    g.lineTo(X - (X - 3) * prof(u) * (0.9 + 0.1 * noise(u * 26, 0, 71)), H * (1 - u));
  }
  for (let i = 200; i >= 0; i--) {
    const u = i / 200;
    g.lineTo(X + (W - X - 3) * prof(u) * (0.9 + 0.1 * noise(u * 26, 3, 72)), H * (1 - u));
  }
  g.fillStyle = '#fbeccb';
  g.fill();
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 900; i++) {
    const u = rand(),
      y = H * (1 - u),
      s = rand() < 0.4 ? -1 : 1,
      l = s < 0 ? X : W - X,
      blue = smooth(0.45, 0.95, u + R(-0.18, 0.18));
    g.strokeStyle = rand() < blue ? pick(['#2f7f88', '#24506e', '#3f94a0', '#7fc0bc']) : pick(['#fff8e6', '#f0d6a4', '#fdf0d2', '#e6c48c']);
    g.globalAlpha = R(0.4, 0.85);
    g.lineWidth = R(2, 7);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(X, y);
    g.quadraticCurveTo(X + s * l * 0.5, y - 14, X + s * l * R(0.6, 1.1), y - 6 + 16);
    g.stroke();
  }
  g.globalAlpha = 1;
  for (let i = 0; i < 8; i++) {
    const y = 70 + i * 62,
      r = 1 - i / 11;
    g.strokeStyle = `rgba(28,36,78,${0.75 * r})`;
    g.lineWidth = 13 * r;
    g.beginPath();
    g.moveTo(0, y + 26);
    g.quadraticCurveTo(X * 0.6, y - 4, X, y);
    g.quadraticCurveTo(X + (W - X) * 0.5, y - 8, W, y + 24);
    g.stroke();
  }
  g.globalCompositeOperation = 'destination-out';
  for (const [y, s, d] of [[250, 1, 0.6], [560, 1, 0.75], [700, -1, 0.7], [410, -1, 0.5], [820, 1, 0.5]]) {
    const l = s < 0 ? X : W - X;
    g.beginPath();
    g.moveTo(X + s * l * (1 - d), y);
    g.lineTo(X + s * (l + 4), y - 6);
    g.lineTo(X + s * (l + 4), y + 22);
    g.fill();
  }
  return texture(c, { jpeg: false });
}

/** The falloff of every glow: a tight heart and a long thin skirt. White: src/glows.ts colours it. */
export function glowCanvas() {
  const S = 256, [c, g] = canvas(S, S);
  pixels(g, (x, y) => {
    const r = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2);
    const a = Math.max(1 - r, 0) ** 2.6 * 0.75 + 0.5 * Math.exp(-r * r * 60);
    return [255, 255, 255, 255 * Math.min(a, 1)];
  });
  return c;
}
