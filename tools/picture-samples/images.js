// Four test pictures drawn by script, so the sample sheet and the mail fixtures need no borrowed
// photograph: a landscape (smooth gradients), a portrait (skin tones, a face), a chart (flat
// colours, thin lines, small text) and a night street (almost all of it dark).

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** Sensor-like noise, so the pictures are not perfectly clean gradients. */
function noise(ctx, w, h, amount, seed) {
  const img = ctx.getImageData(0, 0, w, h);
  const r = rng(seed);
  for (let p = 0; p < img.data.length; p += 4) {
    const n = (r() - 0.5) * amount;
    img.data[p] += n;
    img.data[p + 1] += n;
    img.data[p + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function landscape() {
  const w = 1600, h = 1067;
  const [c, x] = canvas(w, h);
  const r = rng(11);
  const sky = x.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#2f5f9e');
  sky.addColorStop(0.55, '#8fb8dc');
  sky.addColorStop(1, '#f6d9a8');
  x.fillStyle = sky;
  x.fillRect(0, 0, w, h);
  const sun = x.createRadialGradient(w * 0.7, h * 0.5, 0, w * 0.7, h * 0.5, 420);
  sun.addColorStop(0, 'rgba(255,250,225,1)');
  sun.addColorStop(0.12, 'rgba(255,238,180,0.9)');
  sun.addColorStop(1, 'rgba(255,220,150,0)');
  x.fillStyle = sun;
  x.fillRect(0, 0, w, h);
  // clouds
  for (let i = 0; i < 26; i++) {
    const cx = r() * w, cy = 80 + r() * 330, rad = 60 + r() * 150;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.beginPath();
    x.ellipse(cx, cy, rad * 1.8, rad * 0.6, 0, 0, 7);
    x.fill();
  }
  // four ranges of hills, far to near
  const ranges = [['#7f97b4', 0.56, 60], ['#5b7d86', 0.62, 85], ['#3f6a4c', 0.7, 110], ['#27492c', 0.8, 70]];
  for (const [colour, base, amp] of ranges) {
    const p1 = r() * 9, p2 = r() * 9;
    x.fillStyle = colour;
    x.beginPath();
    x.moveTo(0, h);
    for (let px = 0; px <= w; px += 8) {
      const y = h * base - amp * (Math.sin(px / 190 + p1) * 0.6 + Math.sin(px / 67 + p2) * 0.25 + Math.sin(px / 23 + p1) * 0.08);
      x.lineTo(px, y);
    }
    x.lineTo(w, h);
    x.fill();
  }
  // a lake that mirrors the sky, and a near bank with trees
  const lake = x.createLinearGradient(0, h * 0.8, 0, h);
  lake.addColorStop(0, '#d9c59a');
  lake.addColorStop(1, '#3d6591');
  x.fillStyle = lake;
  x.fillRect(0, h * 0.82, w, h * 0.18);
  x.fillStyle = 'rgba(255,245,210,0.5)';
  for (let i = 0; i < 70; i++) x.fillRect(w * 0.7 - 200 + r() * 400, h * 0.83 + r() * h * 0.16, 30 + r() * 90, 2);
  x.fillStyle = '#16301c';
  for (let i = 0; i < 16; i++) {
    const tx = r() * w * 0.42, th = 120 + r() * 200, ty = h * 0.86 + r() * 30;
    x.beginPath();
    x.moveTo(tx - th * 0.2, ty);
    x.lineTo(tx, ty - th);
    x.lineTo(tx + th * 0.2, ty);
    x.fill();
  }
  x.fillRect(0, h * 0.86, w * 0.47, h);
  noise(x, w, h, 14, 5);
  return c;
}

function portrait() {
  const w = 900, h = 1200;
  const [c, x] = canvas(w, h);
  const bg = x.createRadialGradient(w * 0.4, h * 0.35, 50, w / 2, h / 2, 900);
  bg.addColorStop(0, '#6f8fa8');
  bg.addColorStop(1, '#1f3040');
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  // shoulders and a dark red coat
  x.fillStyle = '#6b1f24';
  x.beginPath();
  x.ellipse(w / 2, h * 1.02, 400, 300, 0, 0, 7);
  x.fill();
  x.fillStyle = '#e9e2d4';
  x.beginPath();
  x.moveTo(w / 2 - 90, h * 0.8);
  x.lineTo(w / 2, h * 0.93);
  x.lineTo(w / 2 + 90, h * 0.8);
  x.fill();
  // neck
  x.fillStyle = '#b9805e';
  x.fillRect(w / 2 - 75, h * 0.62, 150, 240);
  // hair behind the head
  x.fillStyle = '#2a1a12';
  x.beginPath();
  x.ellipse(w / 2, h * 0.4, 265, 320, 0, 0, 7);
  x.fill();
  // the face, lit from the left
  const skin = x.createRadialGradient(w * 0.42, h * 0.36, 30, w / 2, h * 0.44, 330);
  skin.addColorStop(0, '#f3c9a5');
  skin.addColorStop(0.6, '#d79c77');
  skin.addColorStop(1, '#8d5a40');
  x.fillStyle = skin;
  x.beginPath();
  x.ellipse(w / 2, h * 0.45, 205, 270, 0, 0, 7);
  x.fill();
  // fringe
  x.fillStyle = '#2a1a12';
  x.beginPath();
  x.ellipse(w / 2 - 30, h * 0.25, 220, 105, -0.15, 0, 7);
  x.fill();
  // eyes, brows, nose, mouth
  for (const side of [-1, 1]) {
    const ex = w / 2 + side * 85, ey = h * 0.42;
    x.fillStyle = '#f4f0ea';
    x.beginPath();
    x.ellipse(ex, ey, 38, 17, 0, 0, 7);
    x.fill();
    x.fillStyle = '#3d5a36';
    x.beginPath();
    x.arc(ex + 3, ey, 15, 0, 7);
    x.fill();
    x.fillStyle = '#0c0908';
    x.beginPath();
    x.arc(ex + 3, ey, 7, 0, 7);
    x.fill();
    x.fillStyle = '#fff';
    x.beginPath();
    x.arc(ex - 2, ey - 5, 3, 0, 7);
    x.fill();
    x.strokeStyle = '#2a1a12';
    x.lineWidth = 11;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(ex - 45, ey - 38);
    x.quadraticCurveTo(ex, ey - 58, ex + 45, ey - 40);
    x.stroke();
  }
  const nose = x.createLinearGradient(w / 2 - 30, 0, w / 2 + 30, 0);
  nose.addColorStop(0, 'rgba(120,70,45,0)');
  nose.addColorStop(1, 'rgba(120,70,45,0.55)');
  x.fillStyle = nose;
  x.beginPath();
  x.moveTo(w / 2 - 4, h * 0.43);
  x.lineTo(w / 2 + 34, h * 0.545);
  x.lineTo(w / 2 - 22, h * 0.55);
  x.fill();
  x.fillStyle = '#a2463f';
  x.beginPath();
  x.ellipse(w / 2, h * 0.6, 68, 17, 0, 0, 7);
  x.fill();
  x.strokeStyle = '#5e211f';
  x.lineWidth = 4;
  x.beginPath();
  x.moveTo(w / 2 - 66, h * 0.598);
  x.quadraticCurveTo(w / 2, h * 0.612, w / 2 + 66, h * 0.598);
  x.stroke();
  // shadow on the far side of the face
  const shade = x.createLinearGradient(w / 2, 0, w / 2 + 220, 0);
  shade.addColorStop(0, 'rgba(40,20,10,0)');
  shade.addColorStop(1, 'rgba(40,20,10,0.5)');
  x.fillStyle = shade;
  x.beginPath();
  x.ellipse(w / 2, h * 0.45, 205, 270, 0, 0, 7);
  x.fill();
  noise(x, w, h, 12, 7);
  return c;
}

function chart() {
  const w = 1200, h = 800;
  const [c, x] = canvas(w, h);
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, w, h);
  x.fillStyle = '#1a1a1a';
  x.font = '600 40px sans-serif';
  x.fillText('Letters received per month', 80, 78);
  x.font = '22px sans-serif';
  x.fillStyle = '#555';
  x.fillText('Thousands, 2026. Source: the post office.', 80, 116);
  const left = 130, right = 1130, top = 170, bottom = 660;
  x.strokeStyle = '#d0d0d0';
  x.lineWidth = 1;
  x.font = '20px sans-serif';
  for (let i = 0; i <= 5; i++) {
    const y = bottom - ((bottom - top) * i) / 5;
    x.beginPath();
    x.moveTo(left, y + 0.5);
    x.lineTo(right, y + 0.5);
    x.stroke();
    x.fillStyle = '#555';
    x.textAlign = 'right';
    x.fillText(String(i * 20), left - 14, y + 7);
  }
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const a = [34, 41, 38, 52, 60, 57, 49, 45, 63, 71, 78, 92];
  const b = [22, 25, 31, 30, 36, 44, 40, 38, 47, 52, 50, 61];
  const step = (right - left) / 12;
  x.textAlign = 'center';
  months.forEach((m, i) => {
    const bx = left + step * i + 12;
    x.fillStyle = '#2f6fb5';
    x.fillRect(bx, bottom - (a[i] / 100) * (bottom - top), 28, (a[i] / 100) * (bottom - top));
    x.fillStyle = '#e8902a';
    x.fillRect(bx + 32, bottom - (b[i] / 100) * (bottom - top), 28, (b[i] / 100) * (bottom - top));
    x.fillStyle = '#333';
    x.fillText(m, bx + 30, bottom + 30);
  });
  // a thin trend line with points, in a light colour that is easy to lose
  x.strokeStyle = '#7fc97f';
  x.lineWidth = 3;
  x.beginPath();
  a.forEach((v, i) => {
    const px = left + step * i + 42, py = bottom - ((v + b[i]) / 2 / 100) * (bottom - top);
    if (i) x.lineTo(px, py);
    else x.moveTo(px, py);
  });
  x.stroke();
  x.strokeStyle = '#1a1a1a';
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(left, top);
  x.lineTo(left, bottom);
  x.lineTo(right, bottom);
  x.stroke();
  // legend
  x.textAlign = 'left';
  x.font = '22px sans-serif';
  [['#2f6fb5', 'By courier'], ['#e8902a', 'Under the door'], ['#7fc97f', 'Average']].forEach(([colour, label], i) => {
    x.fillStyle = colour;
    x.fillRect(150 + i * 250, 730, 26, 26);
    x.fillStyle = '#1a1a1a';
    x.fillText(label, 186 + i * 250, 751);
  });
  x.font = '15px sans-serif';
  x.fillStyle = '#777';
  x.fillText('Small print: figures for December are provisional and may be revised.', 150, 785);
  return c;
}

function night() {
  const w = 1600, h = 900;
  const [c, x] = canvas(w, h);
  const r = rng(23);
  const sky = x.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#05070f');
  sky.addColorStop(0.6, '#0e1424');
  sky.addColorStop(1, '#14121a');
  x.fillStyle = sky;
  x.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    x.fillStyle = `rgba(220,225,255,${0.15 + r() * 0.5})`;
    x.fillRect(r() * w, r() * h * 0.45, 1.6, 1.6);
  }
  // houses: detail that lives in the darkest tenth of the range
  let px = 0;
  while (px < w) {
    const bw = 110 + r() * 170, bh = 240 + r() * 330;
    const shade = 14 + Math.floor(r() * 16);
    x.fillStyle = `rgb(${shade},${shade + 2},${shade + 8})`;
    x.fillRect(px, h - 150 - bh, bw, bh);
    x.fillStyle = `rgb(${shade - 6},${shade - 5},${shade})`;
    x.beginPath();
    x.moveTo(px - 8, h - 150 - bh);
    x.lineTo(px + bw / 2, h - 150 - bh - 60 - r() * 50);
    x.lineTo(px + bw + 8, h - 150 - bh);
    x.fill();
    for (let wy = h - 150 - bh + 40; wy < h - 220; wy += 70) {
      for (let wx = px + 22; wx < px + bw - 40; wx += 52) {
        const lit = r() < 0.16;
        x.fillStyle = lit ? `rgb(${230 + r() * 25},${170 + r() * 40},${80 + r() * 40})` : `rgb(${shade + 9},${shade + 11},${shade + 18})`;
        x.fillRect(wx, wy, 26, 38);
      }
    }
    px += bw + 6;
  }
  // wet street with one lamp
  const street = x.createLinearGradient(0, h - 150, 0, h);
  street.addColorStop(0, '#0d0d12');
  street.addColorStop(1, '#1c1a20');
  x.fillStyle = street;
  x.fillRect(0, h - 150, w, 150);
  const lamp = x.createRadialGradient(w * 0.32, h - 330, 0, w * 0.32, h - 330, 300);
  lamp.addColorStop(0, 'rgba(255,214,140,0.95)');
  lamp.addColorStop(0.06, 'rgba(255,190,110,0.5)');
  lamp.addColorStop(1, 'rgba(255,170,90,0)');
  x.fillStyle = lamp;
  x.fillRect(0, 0, w, h);
  x.fillStyle = '#08080a';
  x.fillRect(w * 0.32 - 4, h - 330, 8, 190);
  x.fillStyle = 'rgba(255,200,120,0.16)';
  x.beginPath();
  x.ellipse(w * 0.32, h - 70, 260, 34, 0, 0, 7);
  x.fill();
  // a figure under the lamp, a shade above black
  x.fillStyle = '#1d1a1c';
  x.beginPath();
  x.arc(w * 0.39, h - 262, 20, 0, 7);
  x.fill();
  x.fillRect(w * 0.39 - 24, h - 245, 48, 120);
  noise(x, w, h, 10, 9);
  return c;
}

export const PICTURES = [
  { name: 'landscape', type: 'image/jpeg', draw: landscape },
  { name: 'portrait', type: 'image/jpeg', draw: portrait },
  { name: 'chart', type: 'image/png', draw: chart },
  { name: 'night', type: 'image/jpeg', draw: night },
];
