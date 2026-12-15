// The probes of probe.html. A file of its own: the policy lets no inline script run.
import createDOMPurify from '/node_modules/dompurify/dist/purify.es.mjs';
const q = new URLSearchParams(location.search);
const canary = q.get('canary');
const out = {};
let violations = 0;
document.addEventListener('securitypolicyviolation', () => violations++);
const colourOf = (el) => getComputedStyle(el).color;
const RED = 'rgb(255, 0, 0)';

// 1. a style attribute, three ways into the live page
{
  const a = document.createElement('p'); a.setAttribute('style', 'color: red'); document.body.append(a);
  const b = document.createElement('p'); b.style.color = 'red'; document.body.append(b);
  const c = document.createElement('p'); c.style.cssText = 'color: red'; document.body.append(c);
  const d = document.createElement('div'); d.innerHTML = '<p style="color: red">x</p>'; document.body.append(d);
  out.live = { setAttribute: colourOf(a) === RED, cssomProperty: colourOf(b) === RED, cssText: colourOf(c) === RED, innerHTML: colourOf(d.firstChild) === RED };
}
// 2. what a DOMPurify hook can read of a style attribute on its inert document
{
  const purify = createDOMPurify(window);
  const seen = [], names = [];
  purify.addHook('uponSanitizeElement', (node) => { if (node.nodeName) names.push(node.nodeName); });
  purify.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName !== 'style') return;
    seen.push({ tag: node.nodeName, length: node.style.length, color: node.style.color, backgroundColor: node.style.backgroundColor,
      backgroundImage: node.style.backgroundImage, width: node.style.width, position: node.style.position, raw: data.attrValue.length });
    data.keepAttr = false;
  });
  const html = `<html dir="rtl"><head><style>p{color:blue}</style></head><body bgcolor="#121212" style="margin:0;background:#101010">
    <center><table width="600" bgcolor="#ffffff" style="background: #fafafa url(${canary}/bg.png); width: 600px"><tr><td style="COLOR: #ABCDEF; position: fixed; expression(alert(1)); padding: 4px 8px">
    <font color="#cc0000" size="5">x</font><table><tr><td>in</td></tr></table></td></tr></table></center></body></html>`;
  const fragment = purify.sanitize(html, { RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS: ['table', 'tbody', 'tr', 'td', 'center', 'font', 'p'], ALLOWED_ATTR: ['width', 'bgcolor', 'color', 'size', 'dir'], ADD_URI_SAFE_ATTR: ['width', 'bgcolor', 'color', 'size', 'dir'] });
  const box = document.createElement('div'); box.append(fragment);
  out.hook = { seen, sawBody: names.includes('BODY'), sawHtml: names.includes('HTML'), kept: box.innerHTML.replace(/\s+/g, ' ').slice(0, 400) };
  // the same attribute read without DOMPurify: a parser of our own, and a detached element
  const doc = new DOMParser().parseFromString(html, 'text/html');
  out.domParser = { bodyBg: doc.body.style.backgroundColor, bodyBgcolor: doc.body.getAttribute('bgcolor'), htmlDir: doc.documentElement.getAttribute('dir'), tdColor: doc.querySelector('td').style.color };
  const probe = document.createElement('span'); probe.style.cssText = 'background: #fafafa url(x.png); color: #ABCDEF';
  out.detached = { backgroundColor: probe.style.backgroundColor, color: probe.style.color };
}
// 3. a remote address reached through the CSSOM: does the policy stop it?
{
  const e = document.createElement('div'); e.style.cssText = 'width:10px;height:10px'; e.style.backgroundImage = `url(${canary}/cssom.png)`; document.body.append(e);
}
// 4. a constructed stylesheet (what a letter's <style> block would need)
{
  try {
    const sheet = new CSSStyleSheet(); sheet.replaceSync(`.probe4 { color: red; background: url(${canary}/sheet.png) }`);
    document.adoptedStyleSheets = [sheet];
    const p = document.createElement('p'); p.className = 'probe4'; p.textContent = 'x'; document.body.append(p);
    out.constructedSheet = { applies: colourOf(p) === RED };
  } catch (e) { out.constructedSheet = { error: String(e) }; }
}
// 5. a letter in an iframe with srcdoc
{
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.srcdoc = `<body><p id="p" style="color: red">x</p><img src="${canary}/frame.png"></body>`;
  const loaded = new Promise((r) => { frame.onload = () => r(true); setTimeout(() => r(false), 1500); });
  document.body.append(frame);
  const ok = await loaded;
  let styled = null;
  try { const p = frame.contentDocument?.getElementById('p'); styled = p ? frame.contentWindow.getComputedStyle(p).color === RED : null; } catch (e) { styled = String(e); }
  out.srcdoc = { loaded: ok, paragraphFound: styled !== null, inlineStyleApplies: styled };
}
await new Promise((r) => setTimeout(r, 600));
out.violations = violations;
await fetch('/report', { method: 'POST', body: JSON.stringify(out) });
await fetch('/done');
