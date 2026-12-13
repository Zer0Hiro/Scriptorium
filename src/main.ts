import '@fontsource/caveat/500.css';
import '@fontsource/gveret-levin/400.css';
import './style.css';
import { loadStage } from './scene';
import { mountEditor } from './editor';
import { createQuill } from './quill';

async function boot(): Promise<void> {
  const el = document.getElementById('editor');
  if (!el) throw new Error('index.html has no #editor');

  const stage = await loadStage();
  const quill = createQuill(stage.quill, stage.dip, stage.camera);
  const editor = mountEditor(el, stage.scene, stage.camera, stage.textArea, { stroke: quill.stroke });

  // Animations only read state. Nothing here is awaited by, or delays, the editor.
  el.addEventListener('keydown', () => quill.key(performance.now()));
  addEventListener('keydown', () => stage.parallax.key(performance.now()));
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

  if (import.meta.env.DEV) {
    Object.assign(window, { scriptorium: { stage, quill, editor, frameTimes } });
  }
}

boot().catch((err: unknown) => {
  console.error(err);
  const msg = document.createElement('p');
  msg.className = 'boot-error';
  msg.textContent = `Scriptorium could not set up the desk.\n${err instanceof Error ? err.message : String(err)}`;
  document.body.append(msg);
});
