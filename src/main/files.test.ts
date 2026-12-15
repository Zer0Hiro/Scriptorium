import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FileFailure, fileName, judge, saveStream, sweepParts } from './files.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sample = (name: string) => new Uint8Array(readFileSync(path.join(ROOT, 'tools/picture-samples/source', name)));

const folder = () => mkdtempSync(path.join(tmpdir(), 'files-'));
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const stream = (...chunks: Buffer[]) => Readable.from(chunks);
const never = () => new AbortController().signal;

test('fileName cleans every example the spec gives', () => {
  assert.equal(fileName('../../.bashrc'), 'bashrc');
  assert.equal(fileName('C:\\Users\\x\\evil.exe'), 'evil.exe');
  assert.equal(fileName('a\r\nBcc: evil@x.test\r\n.txt'), 'a Bcc_ evil@x.test .txt');
  assert.equal(fileName('..'), 'attachment');
  assert.equal(fileName(''), 'attachment');
  assert.equal(fileName(null, 'picture'), 'picture');
  assert.equal(fileName('invoice\u202efdp.exe'), 'invoicefdp.exe');
  assert.equal(fileName('.desktop'), 'desktop');
  assert.equal(fileName('חשבונית דצמבר.pdf'), 'חשבונית דצמבר.pdf');
  assert.equal(fileName('отчёт.docx'), 'отчёт.docx');
  assert.equal(fileName('CON.txt'), '_CON.txt');
  assert.equal(fileName('nul'), '_nul');
  assert.equal(fileName('a<b>c:d"e|f?g*h.txt'), 'a_b_c_d_e_f_g_h.txt');
  assert.equal(fileName('  spaced   out  .  '), 'spaced out');
  assert.equal(fileName('e\u0301.txt'), '\u00e9.txt', 'NFC');
  const long = fileName(`${'x'.repeat(240)}.pdf`);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('.pdf'));
  // a name of 244 characters, cut in the middle, keeps its ending
  const hebrew = fileName(`${'ש'.repeat(240)}.pdf`);
  assert.equal(Array.from(hebrew).length, 120);
  assert.ok(hebrew.endsWith('.pdf'));
});

test('judge opens a listed type only when its bytes agree', () => {
  const pdf = bytes('%PDF-1.4\n');
  assert.deepEqual(judge('report.pdf', pdf), { opens: true, program: false });
  assert.deepEqual(judge('report.PDF', pdf), { opens: true, program: false });
  assert.deepEqual(judge('report.pdf', bytes('<html>')), { opens: false, program: false });
  assert.deepEqual(judge('notes.txt', bytes('Dear friend,\n')), { opens: true, program: false });
  assert.deepEqual(judge('table.csv', bytes('a,b\n1,2\n')), { opens: true, program: false });
  assert.deepEqual(judge('notes.txt', bytes('#!/bin/sh\n')), { opens: false, program: true });
  assert.deepEqual(judge('notes.txt', new Uint8Array([0x41, 0x00, 0x42])), { opens: false, program: false });
  assert.deepEqual(judge('sheet.docx', bytes('PK\x03\x04rest')), { opens: true, program: false });
  assert.deepEqual(judge('sheet.docx', bytes('not a zip')), { opens: false, program: false });
  for (const ending of ['xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub']) assert.equal(judge(`f.${ending}`, bytes('PK\x03\x04')).opens, true, ending);
  assert.equal(judge('photo.jpg', bytes('<html><body>')).opens, false);
  assert.equal(judge('a.mp3', bytes('ID3\x04')).opens, true);
  assert.equal(judge('a.mp3', new Uint8Array([0xff, 0xfb, 0x90])).opens, true);
  assert.equal(judge('a.mp3', new Uint8Array([0xff, 0x1b])).opens, false);
  assert.equal(judge('a.ogg', bytes('OggS')).opens, true);
  assert.equal(judge('a.opus', bytes('OggS')).opens, true);
  assert.equal(judge('a.flac', bytes('fLaC')).opens, true);
  assert.equal(judge('a.wav', bytes('RIFF\0\0\0\0WAVE')).opens, true);
  assert.equal(judge('a.wav', bytes('RIFF\0\0\0\0WEBP')).opens, false);
  for (const ending of ['m4a', 'mp4', 'mov']) assert.equal(judge(`a.${ending}`, bytes('\0\0\0\x18ftypisom')).opens, true, ending);
  for (const ending of ['webm', 'mkv']) assert.equal(judge(`a.${ending}`, new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])).opens, true, ending);
});

test('judge opens a picture only when its header reads, matches its ending, and is within the limits', () => {
  for (const name of ['landscape.jpg', 'portrait.jpg', 'night.jpg', 'chart.png', 'icon-32.png', 'animated.gif', 'landscape-small.webp']) {
    assert.deepEqual(judge(name, sample(name)), { opens: true, program: false }, name);
  }
  assert.equal(judge('photo.jpeg', sample('landscape.jpg')).opens, true);
  assert.equal(judge('chart.jpg', sample('chart.png')).opens, false, 'a PNG named jpg');
  assert.equal(judge('a.png', sample('animated.gif')).opens, false, 'a GIF named png');
  const bomb = readFileSync(path.join(ROOT, 'tools/mail-test/fixtures/pictures/bomb.png'));
  assert.equal(judge('bomb.png', new Uint8Array(bomb)).opens, false, 'a PNG header that claims 30,000 by 30,000');
  // a JPEG cut before its frame header: the bytes up to the first SOFn marker
  const jpeg = sample('landscape.jpg');
  let sof = 2;
  while (!(jpeg[sof] === 0xff && jpeg[sof + 1]! >= 0xc0 && jpeg[sof + 1]! <= 0xc3)) sof++;
  assert.equal(judge('cut.jpg', jpeg.subarray(0, sof)).opens, false);
  assert.equal(judge('a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).opens, false, 'the magic bytes alone');
});

test('judge calls programs, scripts, web pages and macro documents programs, and opens none', () => {
  const endings =
    'exe msi bat cmd com scr pif cpl dll ps1 vbs vbe js jse wsf wsh hta lnk reg jar sh bash zsh fish py pl rb php desktop appimage run bin elf so deb rpm pkg dmg app apk html htm xhtml svg docm xlsm pptm';
  for (const ending of endings.split(' ')) assert.deepEqual(judge(`x.${ending}`, bytes('PK\x03\x04')), { opens: false, program: true }, ending);
  assert.deepEqual(judge('invoice.pdf', bytes('MZ\x90\0')), { opens: false, program: true });
  assert.deepEqual(judge('photo.png', bytes('\x7fELF\x02')), { opens: false, program: true });
  assert.deepEqual(judge('readme', bytes('[Desktop Entry]\n')), { opens: false, program: true });
  // neither: saved and shown in its folder
  assert.deepEqual(judge('archive.zip', bytes('PK\x03\x04')), { opens: false, program: false });
  assert.deepEqual(judge('old.doc', bytes('\xd0\xcf\x11\xe0')), { opens: false, program: false });
  assert.deepEqual(judge('letter.eml', bytes('From: a')), { opens: false, program: false });
  assert.deepEqual(judge('invite.ics', bytes('BEGIN:VCALENDAR')), { opens: false, program: false });
  assert.deepEqual(judge('noending', bytes('hello')), { opens: false, program: false });
  assert.deepEqual(judge('x.constructor', bytes('hello')), { opens: false, program: false });
});

test('saveStream writes a 0600 file under a free name and leaves no part file', async () => {
  const dir = folder();
  const first = await saveStream(dir, 'report.pdf', stream(Buffer.from('%PDF-1.4 '), Buffer.from('body')), 1000, never());
  assert.equal(first.name, 'report.pdf');
  assert.equal(first.bytes, 13);
  assert.deepEqual(Buffer.from(first.head).toString(), '%PDF-1.4 body');
  assert.equal(readFileSync(first.path, 'utf8'), '%PDF-1.4 body');
  assert.equal(statSync(first.path).mode & 0o777, 0o600);
  const second = await saveStream(dir, 'report.pdf', stream(Buffer.from('two')), 1000, never());
  assert.equal(second.name, 'report (2).pdf');
  assert.equal(readFileSync(first.path, 'utf8'), '%PDF-1.4 body', 'the first file is unchanged');
  const bare = await saveStream(dir, 'README', stream(Buffer.from('a')), 1000, never());
  const again = await saveStream(dir, 'README', stream(Buffer.from('b')), 1000, never());
  assert.deepEqual([bare.name, again.name], ['README', 'README (2)']);
  assert.deepEqual(readdirSync(dir).sort(), ['README', 'README (2)', 'report (2).pdf', 'report.pdf']);
});

test('saveStream makes the folder when it is not there', async () => {
  const dir = path.join(folder(), 'Downloads');
  const saved = await saveStream(dir, 'a.txt', stream(Buffer.from('a')), 10, never());
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(readFileSync(saved.path, 'utf8'), 'a');
});

test('a dangling symbolic link with the name is left as it was', async () => {
  const dir = folder();
  const elsewhere = path.join(folder(), 'target');
  symlinkSync(elsewhere, path.join(dir, 'notes.txt'));
  const saved = await saveStream(dir, 'notes.txt', stream(Buffer.from('words')), 100, never());
  assert.equal(saved.name, 'notes (2).txt');
  assert.equal(readlinkSync(path.join(dir, 'notes.txt')), elsewhere);
  assert.throws(() => statSync(elsewhere), /ENOENT/);
});

test('over the limit and on abort the folder gets no new file', async () => {
  const dir = folder();
  await assert.rejects(saveStream(dir, 'big.bin', stream(Buffer.alloc(6), Buffer.alloc(6)), 10, never()), (err) => err instanceof FileFailure && err.kind === 'file-too-large');
  assert.deepEqual(readdirSync(dir), []);
  const controller = new AbortController();
  const slow = new Readable({ read() {} });
  slow.push(Buffer.alloc(4));
  const saving = saveStream(dir, 'slow.bin', slow, 100, controller.signal);
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(saving, (err) => err instanceof FileFailure && err.kind === 'cancelled');
  assert.deepEqual(readdirSync(dir), []);
});

test('with 99 copies there the save fails and leaves nothing', async () => {
  const dir = folder();
  writeFileSync(path.join(dir, 'a.txt'), '');
  for (let n = 2; n <= 99; n++) writeFileSync(path.join(dir, `a (${n}).txt`), '');
  await assert.rejects(saveStream(dir, 'a.txt', stream(Buffer.from('x')), 10, never()), (err) => err instanceof FileFailure && err.kind === 'cannot-save' && err.reason === 'copies');
  assert.equal(readdirSync(dir).length, 99);
});

test('the launch sweep removes part files and nothing else', async () => {
  const dir = folder();
  writeFileSync(path.join(dir, '.scriptorium-abc.part'), 'x');
  writeFileSync(path.join(dir, 'keep.part'), 'x');
  mkdirSync(path.join(dir, 'sub'));
  await sweepParts(dir);
  assert.deepEqual(readdirSync(dir).sort(), ['keep.part', 'sub']);
  await sweepParts(path.join(dir, 'missing'));
});

test('saveStream keeps enough of the head across chunks for judge to read a picture', async () => {
  const jpeg = Buffer.from(sample('landscape.jpg'));
  const chunks = Array.from({ length: Math.ceil(jpeg.length / 1000) }, (_, i) => jpeg.subarray(i * 1000, (i + 1) * 1000));
  const saved = await saveStream(folder(), 'landscape.jpg', stream(...chunks), jpeg.length, never());
  assert.deepEqual(Buffer.from(saved.head), jpeg.subarray(0, 64 * 1024));
  assert.equal(judge(saved.name, saved.head).opens, true);
});
