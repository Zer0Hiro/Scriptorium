// A printed letter on the real desk: tools/placeholder-art/preview.html?bare&letter=newsletter loads this.
//   &blend=layer    mix-blend-mode: multiply on the whole CSS3D layer (chosen)
//   &blend=element  on the letter's own element: it cannot reach the canvas, kept to show that
//   &blend=none     no blend, ink with alpha
//   &filter         a CSS filter chain over the letter as well (the rejected way to make sepia), for its cost
//   &scroll=N       page pixels scrolled   &fetched=0  before "Fetch the pictures"
//   &pace=N         time N displayed frames while the letter scrolls: see preview.html
import { layLetter } from './lay.js';

const sheet = (href) => new Promise((done) => {
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href, onload: done, onerror: done });
  document.head.append(link);
});

export async function lay(textEl, layer, q) {
  await Promise.all([sheet('/tools/html-samples/print.css'), sheet('/tools/html-samples/samples.css')]);
  const blend = q.get('blend') || 'layer';
  textEl.contentEditable = 'false';
  textEl.className = 'page';
  textEl.style.cssText = 'overflow: hidden scroll; scrollbar-width: none; font-size: 56px; line-height: 1.4;';
  const inner = document.createElement('div');
  textEl.append(inner);
  const stats = await layLetter(inner, q.get('letter'), { blend: blend === 'none' ? 'alpha' : 'multiply', face: q.get('face') || 'print', fetched: q.get('fetched') !== '0' });
  if (blend === 'layer') layer.style.mixBlendMode = 'multiply';
  if (blend === 'element') textEl.style.mixBlendMode = 'multiply';
  if (q.has('filter')) inner.style.filter = 'grayscale(1) sepia(0.85) contrast(0.95)';
  textEl.scrollTop = +q.get('scroll') || 0;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return {
    stats,
    /** Times `n` displayed frames. Each one scrolls the letter 12 px and runs `draw`. */
    async pace(n, draw) {
      const stamps = [], span = Math.max(1, textEl.scrollHeight - textEl.clientHeight);
      await new Promise((done) => {
        let i = 0;
        const step = (t) => {
          stamps.push(t);
          if (++i > n) return done();
          textEl.scrollTop = Math.abs(((i * 12) % (2 * span)) - span);
          draw(i);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      const gaps = stamps.slice(1).map((t, k) => t - stamps[k]).slice(10).sort((a, b) => a - b); // the first ten warm up
      const r = (v) => Math.round(v * 100) / 100;
      return { frames: gaps.length, medianMs: r(gaps[gaps.length >> 1]), p95Ms: r(gaps[Math.floor(gaps.length * 0.95)]), over20Ms: gaps.filter((g) => g > 20).length, scrolled: span };
    },
  };
}
