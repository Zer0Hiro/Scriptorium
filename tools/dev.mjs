// Runs Scriptorium in Electron with hot reload: the Vite dev server for the renderer, and watched
// builds of the main process and the preload. `node tools/dev.mjs build` builds those two once.
import { spawn } from 'node:child_process';
import electronPath from 'electron';
import { build, createServer } from 'vite';

const once = process.argv[2] === 'build';

/** Build options for one Node entry: main as an ES module, the preload as one CommonJS file. */
const entry = (ssr, format, entryFileNames, onEnd) => ({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    ssr,
    outDir: 'dist-electron',
    emptyOutDir: false,
    watch: once ? null : {},
    rolldownOptions: { output: { format, entryFileNames } },
  },
  plugins: onEnd ? [{ name: 'on-build-end', closeBundle: onEnd }] : [],
});

if (once) {
  await build(entry('src/main/index.ts', 'es', 'main.js'));
  await build(entry('src/preload/index.ts', 'cjs', 'preload.cjs'));
} else {
  const server = await createServer();
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('The Vite dev server has no local address');

  let child = null;
  let built = { main: false, preload: false };
  let stopping = false;

  const launch = () => {
    child = spawn(electronPath, ['.'], {
      env: { ...process.env, VITE_DEV_SERVER_URL: url },
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    });
    child.on('exit', (code) => {
      child = null;
      if (!stopping) shutdown(code ?? 0); // the user closed the window
    });
  };

  const restart = () => {
    if (!child) return launch();
    const old = child;
    stopping = true;
    old.once('exit', () => {
      stopping = false;
      launch();
    });
    old.kill();
  };

  const shutdown = async (code) => {
    stopping = true;
    child?.kill();
    await Promise.all(watchers.map((w) => w.close()));
    await server.close();
    process.exit(code);
  };

  const ready = () => built.main && built.preload;
  const watchers = await Promise.all([
    build(
      entry('src/main/index.ts', 'es', 'main.js', () => {
        const first = !ready();
        built.main = true;
        if (ready()) (first && !child ? launch : restart)();
      }),
    ),
    build(
      entry('src/preload/index.ts', 'cjs', 'preload.cjs', () => {
        const first = !ready();
        built.preload = true;
        if (first && ready()) launch();
        else if (child) child.send('reload');
      }),
    ),
  ]);

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}
