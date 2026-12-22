// Writes build/THIRD-PARTY-LICENSES.txt: the name, version and licence text of every package the
// installed app carries. That is the main process's packages and what they need, which
// electron-builder packs into the archive, and the renderer's libraries and fonts, which Vite has
// put into dist/. Fails when a package has no licence file, so a new dependency cannot ship
// without one.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLED = ['three', 'dompurify', '@fontsource/caveat', '@fontsource/gveret-levin', '@fontsource/eb-garamond', '@fontsource/frank-ruhl-libre', '@fontsource/m-plus-rounded-1c'];
const LICENCE_FILE = /^(licen[cs]e|copying|ofl)([.-].*)?$/i;
const MIT = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
/**
 * Packages that state their licence in package.json and their README and ship no licence file.
 * Each one is listed by name and version after a person has read its package, so an update or a
 * new package without a file still fails.
 */
const STATED_ONLY = {
	'@nodable/entities@3.1.0': MIT('Amit Gupta'),
};

// The production tree, as npm resolves it: the same set electron-builder packs.
// On Windows npm is npm.cmd, which Node starts only through a shell. The command is fixed text.
const packed = execFileSync('npm ls --omit=dev --all --parseable', { cwd: ROOT, encoding: 'utf8', shell: true })
	.split('\n')
	.filter((dir) => dir && path.resolve(dir) !== ROOT);
const dirs = [...new Set([...packed, ...BUNDLED.map((name) => path.join(ROOT, 'node_modules', name))])];

const missing = [];
const entries = dirs
	.map((dir) => {
		const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
		const id = `${pkg.name}@${pkg.version}`;
		const files = readdirSync(dir).filter((f) => LICENCE_FILE.test(f)).sort();
		const texts = files.map((f) => readFileSync(path.join(dir, f), 'utf8').trim());
		if (texts.length === 0 && STATED_ONLY[id]) texts.push(STATED_ONLY[id]);
		if (texts.length === 0) missing.push(id);
		return { name: pkg.name, version: pkg.version, licence: pkg.license ?? 'unknown', texts };
	})
	.sort((a, b) => a.name.localeCompare(b.name));

if (missing.length > 0) {
	console.error(`No licence file in: ${missing.join(', ')}`);
	process.exit(1);
}

const rule = '='.repeat(72);
const body = entries.map((e) => `${rule}\n${e.name} ${e.version} (${e.licence})\n${rule}\n\n${e.texts.join('\n\n')}\n`).join('\n');
const head = 'Scriptorium includes the following third-party software.\nElectron and Chromium carry their own licence files beside the program.\n\n';
writeFileSync(path.join(ROOT, 'build/THIRD-PARTY-LICENSES.txt'), head + body);
console.log(`build/THIRD-PARTY-LICENSES.txt: ${entries.length} packages`);
