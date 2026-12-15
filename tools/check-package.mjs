// Checks what `npm run dist` made in release/, and fails with one line per fault.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE = path.join(ROOT, 'release');
const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const asar = createRequire(import.meta.url)('@electron/asar');
const faults = [];
const fault = (line) => faults.push(line);

// The archive: Scriptorium's built app and the main process's packages, and nothing else of ours.
const archive = path.join(RELEASE, 'linux-unpacked/resources/app.asar');
const files = asar.listPackage(archive, { isPack: false }).map((f) => f.replaceAll('\\', '/'));
for (const f of files) {
	const ours = !f.startsWith('/node_modules/');
	if (/(^|\/)\.env[^/]*$/.test(f)) fault(`app.asar holds an env file: ${f}`);
	if (ours && f.endsWith('.ts')) fault(`app.asar holds a TypeScript file: ${f}`);
	if (/^\/(src|tools|reference)(\/|$)/.test(f)) fault(`app.asar holds ${f}`);
}
for (const need of ['/dist/index.html', '/dist-electron/main.js', '/dist-electron/preload.cjs', '/node_modules/imapflow', '/node_modules/nodemailer']) {
	if (!files.includes(need)) fault(`app.asar lacks ${need}`);
}
if (files.some((f) => f === '/node_modules/three' || f.startsWith('/node_modules/three/'))) fault('app.asar holds node_modules/three');
if (!existsSync(path.join(RELEASE, 'linux-unpacked/resources/THIRD-PARTY-LICENSES.txt'))) fault('resources/THIRD-PARTY-LICENSES.txt is missing');

// The pacman package: its icons, its desktop entry, and depends that this system's pacman knows.
const pkg = path.join(RELEASE, `scriptorium-${version}.pacman`);
if (!existsSync(pkg)) fault(`${path.basename(pkg)} is missing`);
else {
	const list = execFileSync('bsdtar', ['-tf', pkg], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n');
	for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) {
		if (!list.includes(`usr/share/icons/hicolor/${size}x${size}/apps/scriptorium.png`)) fault(`the pacman package lacks the ${size} px icon`);
	}
	if (!list.includes('usr/share/applications/scriptorium.desktop')) fault('the pacman package lacks its desktop entry');
	const info = execFileSync('bsdtar', ['-xOf', pkg, '.PKGINFO'], { encoding: 'utf8' });
	const depends = [...info.matchAll(/^depend = (.+)$/gm)].map((m) => m[1]);
	if (spawnSync('pacman', ['--version']).status === 0) {
		for (const dep of depends) {
			if (spawnSync('pacman', ['-Si', dep], { stdio: 'ignore' }).status !== 0) fault(`pacman does not know the dependency ${dep}`);
		}
	}
}
for (const name of [`Scriptorium-${version}.AppImage`, `scriptorium_${version}_amd64.deb`]) {
	if (!existsSync(path.join(RELEASE, name))) fault(`${name} is missing`);
}

if (faults.length > 0) {
	for (const line of faults) console.error(line);
	process.exit(1);
}
console.log(`check-package: ${files.length} entries in app.asar, three packages in release/, all as expected`);
