import '@fontsource/caveat/500.css';
import '@fontsource/gveret-levin/400.css';
import './style.css';
import * as THREE from 'three';
import { loadStage } from './scene';
import { mountEditor } from './editor';
import { createQuill } from './quill';
import { createDeskObjects } from './objects';
import { createStatus, mountDesk } from './desk';
import { createSound } from './sound';
import { mountSoundbar } from './soundbar';
import { mountPage } from './page';
import { mountMail } from './mail';

const DIP_SOUND_MS = 6000;
const SCRATCH_PAN = 0.2;

/** The element with this id, or a boot failure naming it. */
function byId(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`index.html lacks #${id}`);
  return found;
}

async function boot(): Promise<void> {
  const el = byId('editor');
  const pageEl = byId('page');
  const group = byId('desk');
  const statusLine = byId('status');

  const sound = createSound(import.meta.env.BASE_URL);
  const stage = await loadStage();
  let dippedAt = -Infinity;
  const quill = createQuill(stage.quill, stage.dip, stage.camera, () => {
    const now = performance.now();
    if (now - dippedAt < DIP_SOUND_MS) return;
    dippedAt = now;
    sound.play('quill-dip', 0.35 * stage.dip.clone().project(stage.camera).x);
  });

  const say = createStatus(statusLine);
  const page = mountPage(el, byId('introduction'), byId('letter'));
  const screenX = (at: THREE.Vector3) => at.clone().project(stage.camera).x;
  const mail = mountMail({
    page,
    introduction: byId('introduction'),
    letterBox: byId('letter'),
    readingBar: byId('reading'),
    accountGroup: byId('account'),
    pictureDialog: byId('picture'),
    say,
    play: sound.play,
    pilePan: () => 0.35 * screenX(stage.letters.getWorldPosition(new THREE.Vector3())),
    setPile: stage.setPile,
  });
  const fields = mail.addressLine ? [el, mail.addressLine] : [el];
  const editor = mountEditor(pageEl, fields, stage.scene, stage.camera, stage.textArea, { stroke: quill.stroke });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const objects = createDeskObjects({
    stage,
    pageHasText: () => (el.textContent ?? '').trim() !== '',
    reducedMotion: () => reduced.matches,
    say,
    play: sound.play,
    pile: mail.pile,
  });
  const desk = mountDesk(stage, objects, pageEl, group, say, page.home);
  mountSoundbar(byId('sound'), sound, page.home, say);

  // Animations only read state. Nothing here is awaited by, or delays, the editor.
  el.addEventListener('keydown', (e) => {
    quill.key(performance.now());
    desk.skipAll();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      desk.activate('seal');
    }
  });
  // editing breaks the seal
  el.addEventListener('input', () => objects.seal.breakSeal(performance.now()));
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
    if (e.key === 'Escape') desk.skipAll();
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
        desk: {
          hot: desk.hot,
          activate: desk.activate,
          objects,
          lightCandle: (seconds: number) => objects.candle.light(seconds * 1000),
        },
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
