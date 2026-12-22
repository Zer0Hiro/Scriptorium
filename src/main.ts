import '@fontsource/caveat/500.css';
import '@fontsource/gveret-levin/400.css';
// the type of a printed letter: EB Garamond for Latin and Cyrillic, Frank Ruhl Libre for Hebrew
import '@fontsource/eb-garamond/500.css';
import '@fontsource/eb-garamond/700.css';
import '@fontsource/eb-garamond/500-italic.css';
import '@fontsource/frank-ruhl-libre/500.css';
import '@fontsource/frank-ruhl-libre/700.css';
import './style.css';
import './page.css';
import './controls.css';
import * as THREE from 'three';
import { loadStage } from './scene';
import { mountEditor } from './editor';
import { createQuill } from './quill';
import { createDeskObjects } from './objects';
import { createCeremony } from './delivery';
import { createCarry } from './carry';
import { createMotes } from './motes';
import { createParticles } from './particles';
import { mountAround } from './around';
import { mountFoot } from './foot';
import { mountDesk } from './desk';
import { createSound } from './sound';
import { mountSoundbar } from './soundbar';
import { mountPage } from './page';
import { mountMail } from './mail';
import { mountHeading } from './heading';
import { holdCustoms } from './customs';
import { mountSettings } from './settings';
import { mountSuggestions } from './suggestions';
import { mountSlips } from './slips';
import { mountSpilling } from './spilling';

const DIP_SOUND_MS = 6000;
const SCRATCH_PAN = 0.2;

/** The element with this id, or a boot failure naming it. */
function byId(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`index.html lacks #${id}`);
  return found;
}

async function boot(): Promise<void> {
  const pageEl = byId('page');
  const draft = byId('draft');
  const group = byId('desk');
  const statusLine = byId('status');

  const sound = createSound(import.meta.env.BASE_URL);
  const customs = holdCustoms(localStorage);
  const stage = await loadStage();
  let dippedAt = -Infinity;
  const quill = createQuill(stage.quill, stage.dip, stage.camera, () => {
    const now = performance.now();
    if (now - dippedAt < DIP_SOUND_MS) return;
    dippedAt = now;
    sound.play('quill-dip', 0.35 * stage.dip.clone().project(stage.camera).x);
  });

  const slips = mountSlips(statusLine, () => page.home());
  const { say } = slips;
  const heading = mountHeading();
  const el = heading.body;
  const contacts = mountSuggestions([byId('to'), byId('cc')], byId('suggestions'));
  const page = mountPage(draft, el, byId('introduction'), byId('letter'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const screenX = (at: THREE.Vector3) => at.clone().project(stage.camera).x;
  const pilePan = () => 0.35 * screenX(stage.letters.getWorldPosition(new THREE.Vector3()));
  const ceremony = createCeremony({ stage, play: sound.play, pilePan, reducedMotion: () => reduced.matches });
  const objectPan = (object: THREE.Object3D) => 0.35 * Math.max(-1, Math.min(1, screenX(new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()))));
  const textAt = stage.textArea.getWorldPosition(new THREE.Vector3());
  const { width: textWidth, height: textHeight } = stage.textArea.userData as { width: number; height: number };
  const particles = createParticles(stage.renderer, stage.scene, new THREE.Vector4(textAt.x, textAt.z, textWidth / 2, textHeight / 2));
  const carry = createCarry({
    stage,
    particles,
    reducedMotion: () => reduced.matches,
    play: (name, where) => sound.play(name, where === 'pile' ? pilePan() : objectPan(where === 'coffer' ? stage.model.coffer : stage.model.brazier)),
  });
  const mail = mountMail({
    page,
    introduction: byId('introduction'),
    letterBox: byId('letter'),
    readingBar: byId('reading'),
    accountGroup: byId('account'),
    pictureDialog: byId('picture'),
    say,
    slips,
    play: sound.play,
    pilePan,
    setPile: stage.setPile,
    pileKinds: () => stage.letters.children.map((l) => l.userData['kind']),
    customs,
    ceremony,
    candle: () => objects.candle.pressed?.() ?? false,
    heading,
    contacts,
    unsentGroup: byId('unsent'),
    breakSeal: () => objects.seal.breakSeal(performance.now()),
    reducedMotion: () => reduced.matches,
    carry,
  });
  // the body first: an empty body finds its caret by its own first line
  const fields = [el, ...heading.fields.filter((f) => f !== el), ...(mail.addressLine ? [mail.addressLine] : [])];
  const editor = mountEditor(pageEl, fields, stage.scene, stage.camera, stage.textArea, { stroke: quill.stroke });

  const spilling = mountSpilling({
    draft: mail.spillable,
    say,
    slips,
    settle: () => objects.cup.settle(performance.now()),
    home: page.home,
  });
  const objects = createDeskObjects({
    stage,
    cup: spilling,
    sealer: mail.sealer,
    reducedMotion: () => reduced.matches,
    say,
    play: sound.play,
    pile: mail.pile,
    boxes: mail.boxes,
    carry,
    ceremony,
    candleMinutes: () => customs.get().candleMinutes,
    quietEnded: mail.arrivals.quietEnded,
  });
  const covers = [pageEl, ...['reading', 'picture', 'corner', 'recipients', 'slips'].map(byId)];
  const desk = mountDesk(stage, objects, covers, group, say, page.home);
  const around = mountAround(stage, { page: pageEl, tabs: byId('reading'), card: byId('recipients'), field: heading.addressField, slips, status: statusLine, corner: byId('corner') });
  const trimFoot = mountFoot(byId('letter'));
  const motes = createMotes({ stage, particles, reducedMotion: () => reduced.matches, candleLit: () => objects.candle.pressed?.() ?? false, cupFull: objects.cup.full });
  const settings = mountSettings(byId('settings'), { customs, home: page.home, courier: mail.courier });
  mail.arrivals.onChange(settings.refresh);
  mountSoundbar(byId('sound'), sound, page.home, say);

  // Animations only read state. Nothing here is awaited by, or delays, the editor.
  draft.addEventListener('keydown', (e) => {
    quill.key(performance.now());
    desk.skipAll();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      desk.activate('seal');
    }
  });
  // editing breaks the seal, and is saved a second later
  draft.addEventListener('input', () => {
    if (mail.papers) mail.papers.edited();
    else objects.seal.breakSeal(performance.now());
  });
  // the quill scratches for each character written, in the draft or on the address line
  let heldKey = false;
  pageEl.addEventListener('keydown', (e) => {
    heldKey = e.repeat;
  });
  pageEl.addEventListener('input', (e) => {
    const type = (e as InputEvent).inputType;
    if (!fields.some((f) => e.target instanceof Node && f.contains(e.target))) return;
    if ((type === 'insertText' || type === 'insertCompositionText') && !heldKey) {
      sound.play('quill-scratch', editor.caret.point ? SCRATCH_PAN * screenX(editor.caret.point) : 0);
    }
  });
  addEventListener('keydown', (e) => {
    stage.parallax.key(performance.now());
    if (e.key !== 'Escape') return;
    desk.skipAll();
    // while the wax is warm, Escape in the draft, on the seal, on its slip or on nothing takes the letter back
    const at = e.target instanceof HTMLElement ? e.target : null;
    const object = at?.dataset['object'];
    const wait = at?.closest<HTMLElement>('[data-wait]')?.dataset['wait'];
    if (at === document.body || object === 'seal' || object === 'cup' || wait === 'seal' || wait === 'cup' || heading.has(at)) {
      // a warm seal first: it is the later of the two
      if (mail.papers?.escape() || spilling.takeBack()) e.preventDefault();
    }
  });
  // Z takes a letter back from under the tea, where Z is not a letter to write: outside every field, or as
  // Ctrl+Z in the draft, whose own undo has nothing to undo on a fresh sheet
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyZ' || e.altKey || e.shiftKey || !spilling.waiting()) return;
    const at = e.target instanceof HTMLElement ? e.target : null;
    const typing = at !== null && (at.isContentEditable || at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement);
    const undo = (e.ctrlKey || e.metaKey) && heading.has(at) && mail.spillable.state() === 'blank';
    if ((typing || e.ctrlKey || e.metaKey) && !undo) return;
    if (spilling.takeBack()) e.preventDefault();
  });
  addEventListener('resize', () => {
    stage.resize();
    editor.refreshAfterRender();
  });

  const frameTimes: number[] = []; // dev only, read by the headless checks

  let frame = 0;
  let last = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    stage.flicker(dt, now);
    stage.parallax.update(dt, now);
    quill.update(dt, now, editor.caret);
    desk.update(dt, now);
    around.update();
    trimFoot();
    motes.update(dt, now, desk.hot());
    particles.update(now);
    stage.render();
    editor.afterRender(now);
    if (import.meta.env.DEV) {
      frameTimes.push(now);
      if (frameTimes.length > 240) frameTimes.shift();
    }
  };
  const start = () => {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(frame);
    if (!document.hidden) start();
  });

  // first frame before focus, so the caret maps through the text layer's real transform
  stage.render();
  editor.refreshAfterRender();
  el.focus();
  start();
  requestAnimationFrame(() => sound.preload()); // after the first frame is drawn

  if (import.meta.env.DEV) {
    Object.assign(window, {
      scriptorium: {
        stage,
        quill,
        editor,
        frameTimes,
        sound: {
          get state() {
            return sound.state();
          },
          played: sound.played,
          settings: sound.settings,
          play: sound.play,
        },
        mail: mail.dev,
        files: mail.filesDev,
        carry,
        particles,
        courier: Object.assign(mail.arrivals.dev, {
          hide: (seconds: number) => window.scriptoriumDev?.hide(seconds),
        }),
        papers: mail.papers && Object.defineProperty(mail.papers.dev, 'contacts', { get: () => contacts.size(), enumerable: true }),
        desk: {
          hot: desk.hot,
          activate: desk.activate,
          objects,
          lightCandle: (seconds: number) => objects.candle.light(seconds * 1000),
        },
        cup: spilling.dev,
      },
    });
  }
}

boot().catch((err: unknown) => {
  console.error(err);
  const msg = document.createElement('p');
  msg.className = 'boot-error';
  msg.textContent = `Scriptorium could not set up the desk.\n${err instanceof Error ? err.message : String(err)}`;
  document.body.append(msg);
});
