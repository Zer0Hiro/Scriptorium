// Lays one sample letter in a box the way the app's #letter would: the header in the hand, the body printed.
// Used by samples.html (the sheets and the desk mock) and by tools/placeholder-art/preview.html?letter=...
import createDOMPurify from '/node_modules/dompurify/dist/purify.es.mjs';
import { PICTURES } from '/tools/picture-samples/images.js';
import { TREATMENTS, printPlate } from '/tools/picture-samples/plate.js';
import { PRINT, cutOut, printCutOut, printLetter } from './print.js';

export const MAILS = {
  newsletter: { from: 'Northwind Coffee', address: 'news@northwind.example', subject: 'The winter roast is here' },
  receipt: { from: 'Papermill & Sons', address: 'orders@papermill.example', subject: 'Your receipt 2026-118-4471' },
  notification: { from: 'Harbor', address: 'no-reply@harbor.example', subject: 'A new sign-in to your account' },
  dark: { from: 'Волна', address: 'hello@volna.example', subject: 'Ваш вечерний плейлист готов' },
  rtl: { from: 'עיריית חיפה', address: 'water@haifa.example', subject: 'חשבון המים שלך מוכן' },
  personal: { from: 'Miriam Halevi', address: 'miriam@example.org', subject: 'Re: Thursday' },
  hostile: { from: 'Scriptorium Security', address: 'security@evil.example', subject: 'Act now' },
  long: { from: 'Northwind Coffee', address: 'news@northwind.example', subject: 'Everything in the shop this winter' },
};

const drawn = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c; };
const photos = Object.fromEntries(PICTURES.map((p) => [p.name, p.draw]));
/** The pictures the sample letters point at. A white logo on nothing is the hard case: it needs a reversed plate. */
export const SOURCES = [
  [/logo-white/, () => drawn(540, 120, (x) => { x.fillStyle = '#fff'; x.font = 'bold 64px Georgia, serif'; x.textBaseline = 'middle'; x.fillText('NORTHWIND', 8, 54); x.font = '26px Georgia, serif'; x.fillText('C O F F E E   R O A S T E R S', 12, 100); })],
  [/landscape/, () => photos.landscape()],
  [/portrait/, () => photos.portrait()],
  [/night/, () => photos.night()],
  [/shield/, () => drawn(224, 224, (x) => { x.fillStyle = '#1a73e8'; x.beginPath(); x.moveTo(112, 8); x.lineTo(204, 44); x.lineTo(204, 116); x.quadraticCurveTo(204, 186, 112, 216); x.quadraticCurveTo(20, 186, 20, 116); x.lineTo(20, 44); x.closePath(); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 18; x.lineCap = 'round'; x.beginPath(); x.moveTo(72, 112); x.lineTo(102, 142); x.lineTo(154, 82); x.stroke(); })],
  [/volna.*logo/, () => drawn(360, 96, (x) => { x.fillStyle = '#1db954'; x.beginPath(); x.arc(48, 48, 40, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = 'bold 60px Arial, sans-serif'; x.textBaseline = 'middle'; x.fillText('Волна', 104, 52); })],
];

function scaled(source, w, h) {
  let from = source;
  while (from.width > w * 2) { const half = drawn(Math.round(from.width / 2), Math.round(from.height / 2), (x) => { x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, Math.round(from.width / 2), Math.round(from.height / 2)); }); from = half; }
  return drawn(w, h, (x) => { x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, w, h); });
}

/**
 * `face`: 'print' or 'hand'. `blend`: 'multiply' or 'alpha'. `fetched`: whether the remote pictures were asked for.
 * `as`: 'printed', or 'original' (the sender's own markup and colours, for the sheet's first column).
 */
export async function layLetter(box, name, { face = 'print', blend = 'multiply', fetched = true, header = true } = {}) {
  const mail = MAILS[name];
  let html = await (await fetch(`/tools/html-samples/emails/${name === 'long' ? 'newsletter' : name}.html`)).text();
  html = html.replaceAll('{{CANARY}}', new URLSearchParams(location.search).get('canary') ?? 'https://canary.invalid');
  // `long`: the newsletter with its two-column row 40 times over, the size of a real shop's mail
  if (name === 'long') html = html.replace(/<!--row-->[^]*<!--\/row-->/, (row) => row.repeat(40));
  const times = [];
  let printed;
  for (let i = 0; i < 7; i++) { const t0 = performance.now(); printed = printLetter(html, createDOMPurify, { blend }); times.push(performance.now() - t0); }
  const firstMs = +times[0].toFixed(1);
  times.sort((a, b) => a - b);
  const add = (cls, text) => { const p = document.createElement('p'); p.className = cls; p.textContent = text; box.append(p); return p; };
  if (header) {
    add('sender', mail.from); add('meta', `${mail.address}, Monday, 14 December 2026 at 09:14`); add('subject', mail.subject);
  }
  const remote = printed.pictures.filter((p) => p.source.kind === 'remote');
  if (remote.length && !fetched) {
    const hosts = [...new Set(remote.map((p) => new URL(p.source.url).host))];
    add('aside', `This letter has ${remote.length} pictures kept on other servers: ${hosts.slice(0, 3).join(', ')}. Fetching them tells those servers that you opened this letter, when, and from which internet address.`);
    add('aside link', 'Fetch the pictures');
  }
  const body = document.createElement('div');
  body.className = `body ${printed.laidOut ? 'printed' : 'written'}${face === 'hand' ? ' hand' : ''}`;
  if (printed.dir) body.dir = printed.dir;
  body.append(printed.fragment);
  box.append(body);
  await document.fonts.ready;
  // plates, at the size each has in the layout
  let plates = 0;
  for (const p of printed.pictures) {
    if (p.source.kind === 'remote' && !fetched) continue;
    const slot = body.querySelector(`[data-picture="${p.slot}"]`);
    const make = SOURCES.find(([re]) => re.test(p.source.url ?? p.source.cid))?.[1];
    if (!slot || !make) continue;
    const source = make();
    slot.textContent = '';
    slot.classList.add('filled');
    const room = Math.max(40, Math.min(1060, slot.parentElement.clientWidth || 1060));
    const want = p.width ? Math.min(room, p.width * PRINT.scale) : Math.min(room, source.width * PRINT.scale);
    const w = Math.round(want), h = Math.round((want * source.height) / source.width);
    const c = scaled(source, w, h), x = c.getContext('2d'), img = x.getImageData(0, 0, w, h);
    if (slot.dataset.ground === 'dark' && blend === 'multiply' && cutOut(img.data, w, h)) printCutOut(img.data, w, h, !printed.negative); else printPlate(img.data, w, h, TREATMENTS.plate);
    x.putImageData(img, 0, 0);
    slot.style.width = w + 'px';
    slot.style.aspectRatio = '';
    slot.append(c);
    plates++;
  }
  return { name, bytes: html.length, elements: printed.elements, laidOut: printed.laidOut, negative: printed.negative, pictures: printed.pictures.length, remote: remote.length, plates,
    printMs: +times[3].toFixed(2), firstMs, stagesMs: printed.ms.join(' '), height: body.offsetHeight,
    properties: [...new Set([...body.querySelectorAll('[style]')].flatMap((e) => [...e.style]))].sort(),
    urls: [...body.querySelectorAll('*')].filter((e) => /url\(|expression|javascript:|var\(/i.test(e.getAttribute('style') ?? '') || /^(javascript|data):/i.test(e.getAttribute('href') ?? '')).length,
    tags: [...new Set([...body.querySelectorAll('*')].map((e) => e.tagName.toLowerCase()))].sort().join(' '),
    left: { style: body.querySelectorAll('[style]').length, styleAttrWritten: [...body.querySelectorAll('*')].filter((e) => /url\(|expression|position|font-family/i.test(e.getAttribute('style') ?? '')).length,
      img: body.querySelectorAll('img').length, bgcolor: body.querySelectorAll('[bgcolor],[background],[class],[id]').length } };
}
