import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Inbox, LetterBody, ServerSettings } from '../shared/ipc.ts';
import { startTestServer, USER } from '../../tools/mail-test/server.mjs';
import { createSession, readBody, readInbox, readPicture, type Session } from './imap.ts';
import { fetchRemote, sniff, toPicture, type Resolve } from './pictures.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = (name: string) => readFileSync(path.join(ROOT, 'tools/picture-samples/source', name));
const handMade = (name: string) => readFileSync(path.join(ROOT, 'tools/mail-test/fixtures/pictures', name));

describe('reading a picture header', () => {
  const sizes: [string, string, number, number][] = [
    ['landscape.jpg', 'image/jpeg', 1600, 1067],
    ['portrait.jpg', 'image/jpeg', 900, 1200],
    ['chart.png', 'image/png', 1200, 800],
    ['night.jpg', 'image/jpeg', 1600, 900],
    ['landscape-small.webp', 'image/webp', 800, 533],
    ['animated.gif', 'image/gif', 400, 267],
    ['icon-32.png', 'image/png', 32, 32],
  ];
  for (const [name, type, width, height] of sizes) {
    it(`gives ${type} ${width} x ${height} for ${name}`, () => {
      assert.deepEqual(sniff(source(name)), { type, width, height });
    });
  }

  it('gives nothing for HTML that says it is a JPEG, and for an SVG', () => {
    assert.equal(sniff(handMade('fake.jpg')), null);
    assert.equal(sniff(handMade('vector.svg')), null);
  });

  it('reads the size a bomb claims, and refuses it before decoding anything', () => {
    assert.deepEqual(sniff(handMade('bomb.png')), { type: 'image/png', width: 30000, height: 30000 });
    assert.throws(() => toPicture(handMade('bomb.png')), { kind: 'picture-too-large' });
    assert.throws(() => toPicture(handMade('fake.jpg')), { kind: 'not-a-picture' });
  });

  it('does not throw on short or cut bytes', () => {
    assert.equal(sniff(new Uint8Array(0)), null);
    // ten bytes hold a GIF's whole header; for the others they are too few
    for (const [name] of sizes) assert.equal(sniff(source(name).subarray(0, 10))?.type ?? null, name.endsWith('.gif') ? 'image/gif' : null, name);
    const jpeg = source('landscape.jpg');
    assert.equal(sniff(jpeg.subarray(0, 25)), null); // inside the JFIF segment, before any frame header
  });

  /** The portrait with an Exif segment after SOI, as a phone writes one, carrying this orientation. */
  const withOrientation = (orientation: number, order: 'II' | 'MM') => {
    const le = order === 'II';
    const tiff = Buffer.alloc(8 + 2 + 12 + 4);
    tiff.write(order, 0, 'latin1');
    le ? tiff.writeUInt16LE(42, 2) : tiff.writeUInt16BE(42, 2);
    le ? tiff.writeUInt32LE(8, 4) : tiff.writeUInt32BE(8, 4);
    le ? tiff.writeUInt16LE(1, 8) : tiff.writeUInt16BE(1, 8); // one entry in IFD0
    const entry = [0x0112, 3, 1] as const; // Orientation, SHORT, one value
    le ? (tiff.writeUInt16LE(entry[0], 10), tiff.writeUInt16LE(entry[1], 12), tiff.writeUInt32LE(entry[2], 14), tiff.writeUInt16LE(orientation, 18))
      : (tiff.writeUInt16BE(entry[0], 10), tiff.writeUInt16BE(entry[1], 12), tiff.writeUInt32BE(entry[2], 14), tiff.writeUInt16BE(orientation, 18));
    const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const segment = Buffer.alloc(4);
    segment.writeUInt16BE(0xffe1, 0);
    segment.writeUInt16BE(payload.length + 2, 2);
    const jpeg = source('portrait.jpg');
    return Buffer.concat([jpeg.subarray(0, 2), segment, payload, jpeg.subarray(2)]);
  };

  it('gives the size a phone photo is shown at, turned by its Exif orientation', () => {
    for (const order of ['II', 'MM'] as const) {
      for (const orientation of [1, 2, 3, 4]) assert.deepEqual(sniff(withOrientation(orientation, order)), { type: 'image/jpeg', width: 900, height: 1200 }, `${order} ${orientation}`);
      for (const orientation of [5, 6, 7, 8]) assert.deepEqual(sniff(withOrientation(orientation, order)), { type: 'image/jpeg', width: 1200, height: 900 }, `${order} ${orientation}`);
    }
  });

  it('reads past an Exif segment that is cut or makes no sense', () => {
    const turned = withOrientation(6, 'II');
    // the IFD offset points past the segment: the orientation is unknown, the frame size still read
    const lost = Buffer.from(turned);
    lost.writeUInt32LE(0xffff, 2 + 4 + 6 + 4);
    assert.deepEqual(sniff(lost), { type: 'image/jpeg', width: 900, height: 1200 });
    assert.equal(sniff(turned.subarray(0, 30)), null);
  });
});

describe('picture letters over IMAP', () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let session: Session;
  let inbox: Inbox;
  before(async () => {
    server = await startTestServer();
    const settings: ServerSettings = { host: server.host, port: server.port, security: 'tls', username: USER.username };
    session = createSession(settings, { kind: 'password', password: USER.password });
    inbox = await session.run(readInbox);
  });
  after(async () => {
    await session.close();
    await server.close();
  });
  const body = (subject: string): Promise<LetterBody> => {
    const letter = inbox.letters.find((l) => l.subject === subject);
    assert.ok(letter, subject);
    return session.run((c) => readBody(c, 'INBOX', letter));
  };
  const names = (b: LetterBody) => b.pictures.map((p) => p.name);

  it('pictures-attached: two pictures and the PDF', async () => {
    const b = await body('The valley and the chart');
    assert.notEqual(b.content.text, null);
    assert.deepEqual(names(b), ['landscape.jpg', 'chart.png']);
    assert.deepEqual(b.attachments.map((a) => a.name), ['report.pdf']);
  });

  it('pictures-plain-related: the plain words and the portrait', async () => {
    const b = await body('A portrait, said plainly');
    assert.match((b.content.text ?? ''), /PLAIN WORDS/);
    assert.deepEqual(b.pictures.map((p) => [p.name, p.cid]), [['portrait.jpg', 'plain-portrait@scriptorium.test']]);
  });

  it('pictures-inline-html: the HTML, three pictures by cid and one by nothing', async () => {
    const b = await body('Pictures between the words');
    assert.equal(b.content.text, null);
    assert.notEqual(b.content.html, null);
    assert.deepEqual(b.pictures.map((p) => [p.name, p.cid]), [
      ['portrait.jpg', 'portrait@scriptorium.test'],
      ['night.jpg', 'night@scriptorium.test'],
      ['icon-32.png', 'icon@scriptorium.test'],
      ['landscape-small.webp', null],
    ]);
  });

  it('pictures-remote: HTML with no parts', async () => {
    const b = await body('Our autumn catalogue');
    assert.equal(b.content.text, null);
    assert.notEqual(b.content.html, null);
    assert.deepEqual(b.pictures, []);
  });

  it('pictures-hostile: three claimed pictures, and the SVG and the 12 MB one as attachments', async () => {
    const b = await body('Pictures that are not what they say');
    assert.deepEqual(names(b), ['fake.jpg', 'bomb.png', 'animated.gif']);
    assert.deepEqual(b.attachments.map((a) => a.name), ['vector.svg', 'big.jpg']);
  });

  it('pictures-many: fourteen pictures', async () => {
    const b = await body('Fourteen pictures');
    assert.equal(b.pictures.length, 14);
    assert.deepEqual(b.attachments, []);
  });

  it('gives a part as the bytes of its file, with the sniffed type, and refuses the pretenders', async () => {
    const attachedLetter = inbox.letters.find((l) => l.subject === 'The valley and the chart')!;
    const attached = await body('The valley and the chart');
    const landscape = await session.run((c) => readPicture(c, 'INBOX', attachedLetter, attached.pictures[0]!.part));
    assert.equal(landscape.type, 'image/jpeg');
    assert.deepEqual(Buffer.from(landscape.data), source('landscape.jpg'));
    const chart = await session.run((c) => readPicture(c, 'INBOX', attachedLetter, attached.pictures[1]!.part));
    assert.deepEqual([chart.type, chart.width, chart.height], ['image/png', 1200, 800]);

    const hostileLetter = inbox.letters.find((l) => l.subject === 'Pictures that are not what they say')!;
    const hostile = await body('Pictures that are not what they say');
    const part = (name: string) => hostile.pictures.find((p) => p.name === name)!.part;
    await assert.rejects(session.run((c) => readPicture(c, 'INBOX', hostileLetter, part('fake.jpg'))), { kind: 'not-a-picture' });
    await assert.rejects(session.run((c) => readPicture(c, 'INBOX', hostileLetter, part('bomb.png'))), { kind: 'picture-too-large' });
  });
});

describe('fetching a remote picture', () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let origin: string;
  before(async () => {
    server = await startTestServer();
    origin = `http://${server.host}:${server.picturePort}`;
  });
  after(() => server.close());

  const resolving =
    (address: string, family = 4): Resolve =>
    async () => [{ address, family }];

  it('refuses, with no request made, every address it must not reach', async () => {
    let requests = 0;
    const onRequest = () => requests++;
    for (const url of [
      `${origin}/landscape.jpg`, // http, and not the test origin here
      'https://pictures.example:8443/landscape.jpg',
      'https://someone@pictures.example/landscape.jpg',
      'https://127.0.0.1/landscape.jpg',
      'https://[::1]/landscape.jpg',
    ]) {
      await assert.rejects(fetchRemote(url, { onRequest, resolve: resolving('93.184.215.14') }), { kind: 'picture-unreachable' }, url);
    }
    for (const [address, family] of [['127.0.0.1', 4], ['10.0.0.1', 4], ['169.254.169.254', 4], ['::1', 6], ['::ffff:192.168.1.1', 6]] as const) {
      await assert.rejects(fetchRemote('https://pictures.example/landscape.jpg', { onRequest, resolve: resolving(address, family) }), { kind: 'picture-unreachable' }, address);
    }
    assert.equal(requests, 0);
    assert.equal(server.pictureHits(), 0);
  });

  it('fetches from the test origin with only the four headers', async () => {
    const before = server.pictureHits();
    const picture = await fetchRemote(`${origin}/landscape.jpg`, { testOrigin: origin });
    assert.deepEqual(Buffer.from(picture.data), source('landscape.jpg'));
    assert.equal(picture.type, 'image/jpeg');
    const seen = server.pictureHeaders().slice(before);
    assert.equal(seen.length, 1);
    assert.deepEqual(Object.keys(seen[0]!.headers).sort(), ['accept', 'connection', 'host', 'user-agent']);
    assert.equal(seen[0]!.headers['user-agent'], 'Mozilla/5.0');
  });

  it('follows a redirect within the rules, and refuses one to the canary, a body over 5 MB, a 404 and a page', async () => {
    const opts = { testOrigin: origin };
    assert.equal((await fetchRemote(`${origin}/to-landscape`, opts)).width, 1600);
    for (const pathname of ['/to-canary', '/huge.jpg', '/huge-unsized.jpg', '/missing.jpg']) {
      await assert.rejects(fetchRemote(`${origin}${pathname}`, opts), { kind: 'picture-unreachable' }, pathname);
    }
    await assert.rejects(fetchRemote(`${origin}/page.html`, opts), { kind: 'not-a-picture' });
    assert.equal(server.canaryHits(), 0);
  });
});
