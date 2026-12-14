/**
 * Only real PNG, JPEG, GIF or WebP bytes reach the model, under the media type the bytes say (live 2026-12-13,
 * revision c1b53e9e-b8ed: a view handed the model the reel's .mp4 and the request failed with "The file format is
 * invalid or unsupported"). Offline: sharp makes the pictures; nothing leaves the process.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import sharp from 'sharp';

import { describeBytes, isPicture, isPictureFile, sniffImage, toApiImage } from '@/lib/revisions/image-bytes';
import { stillsOf } from '@/lib/revisions/stills';

const pic = (fmt: 'png' | 'jpeg' | 'gif' | 'webp' | 'avif' | 'tiff') => sharp({ create: { width: 40, height: 30, channels: 3, background: '#d2691e' } })[fmt]().toBuffer();
/** The first bytes of an MP4 (ISO-BMFF, brand isom) and of a WebM. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(200)]);
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200)]);
const OPTS = { longEdge: 1568 };

test('sniffImage reads the bytes, never the name', async () => {
  assert.deepEqual(sniffImage(await pic('png')), { kind: 'image', type: 'image/png' });
  assert.deepEqual(sniffImage(await pic('jpeg')), { kind: 'image', type: 'image/jpeg' });
  assert.deepEqual(sniffImage(await pic('gif')), { kind: 'image', type: 'image/gif' });
  assert.deepEqual(sniffImage(await pic('webp')), { kind: 'image', type: 'image/webp' });
  assert.equal(sniffImage(await pic('avif')).kind, 'other_image', 'AVIF is a picture the model does not take');
  assert.equal(sniffImage(await pic('tiff')).kind, 'other_image');
  assert.equal(sniffImage(MP4).kind, 'video');
  assert.equal(sniffImage(WEBM).kind, 'video');
  assert.equal(sniffImage(Buffer.alloc(0)).kind, 'unknown');
  assert.equal(sniffImage(Buffer.from('<html><body>403 Forbidden</body></html>')).kind, 'unknown');
  assert.equal(sniffImage(Buffer.from('{"statusCode":"404","error":"not_found"}')).kind, 'unknown');
  assert.equal(describeBytes(MP4), 'a video, not a picture');
  assert.equal(describeBytes(Buffer.alloc(0)), 'an empty file');
});

test('toApiImage: a video, an empty file or an error page is left out with a plain note, never sent', async () => {
  for (const [buf, why] of [
    [MP4, /a video, not a picture/],
    [WEBM, /a video, not a picture/],
    [Buffer.alloc(0), /an empty file/],
    [Buffer.from('<html>403</html>'), /not a picture/],
    [Buffer.alloc(1000), /not a picture/],
  ] as const) {
    const out = await toApiImage(buf, OPTS);
    assert.equal(out.ok, false);
    assert.match(out.ok ? '' : out.note, why);
  }
});

test('toApiImage: every real picture, AVIF and TIFF too, goes as a JPEG whose bytes match its media type', async () => {
  for (const fmt of ['png', 'jpeg', 'gif', 'webp', 'avif', 'tiff'] as const) {
    const out = await toApiImage(await pic(fmt), OPTS);
    assert.ok(out.ok, fmt);
    assert.equal(out.image.media_type, 'image/jpeg', fmt);
    assert.deepEqual(sniffImage(Buffer.from(out.image.data, 'base64')), { kind: 'image', type: 'image/jpeg' }, `${fmt}: the bytes are what the media type says`);
  }
});

test('toApiImage: a cut-off download is redrawn from what arrived, or left out; never sent broken', async () => {
  const big = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#336699' } }).jpeg().toBuffer();
  const cut = big.subarray(0, Math.floor(big.length / 2));
  const out = await toApiImage(cut, OPTS);
  if (out.ok) {
    assert.equal(out.image.media_type, 'image/jpeg');
    await sharp(Buffer.from(out.image.data, 'base64')).stats(); // decodes whole
  } else assert.match(out.note, /left out/);
  const header = (await pic('png')).subarray(0, 12);
  const h = await toApiImage(header, OPTS);
  assert.equal(h.ok, false, 'a PNG header with nothing after it is left out');
});

test('isPicture and isPictureFile', async () => {
  assert.equal(await isPicture(await pic('png')), true);
  assert.equal(await isPicture(await pic('avif')), true, 'sharp converts it');
  assert.equal(await isPicture(MP4), false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-bytes-'));
  const png = path.join(dir, 'a.png');
  fs.writeFileSync(png, await pic('png'));
  const empty = path.join(dir, 'empty.png');
  fs.writeFileSync(empty, '');
  const video = path.join(dir, 'still.png');
  fs.writeFileSync(video, MP4);
  assert.equal(isPictureFile(png), true);
  assert.equal(isPictureFile(empty), false, 'an empty still ffmpeg left behind');
  assert.equal(isPictureFile(video), false, 'a video under a picture’s name');
  assert.equal(isPictureFile(path.join(dir, 'gone.png')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('stillsOf (before stills, view stills): only real pictures come out; a video by its bytes gives stills; AVIF is redrawn as PNG', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-bytes-'));
  const write = (name: string, buf: Buffer | string) => (fs.writeFileSync(path.join(dir, name), buf), path.join(dir, name));
  const png = write('a.png', await pic('png'));
  const webpAsPng = write('b.png', await pic('webp'));
  const avif = write('c.avif', await pic('avif'));
  const emptyJpg = write('d.jpg', '');
  const errorPage = write('e.jpg', '<html>403 Forbidden</html>');
  const mp4AsJpg = write('f.jpg', MP4);
  const cutPng = write('g.png', (await pic('png')).subarray(0, 12));
  const grabbed: string[] = [];
  const realPng = await pic('png');
  const grab = (v: string, _ms: number, out: string) => (grabbed.push(path.basename(v)), fs.writeFileSync(out, realPng), true);
  const temps: string[] = [];
  const out = await stillsOf([png, webpAsPng, avif, emptyJpg, errorPage, mp4AsJpg, cutPng], [500], grab, undefined, temps);
  assert.deepEqual(grabbed, ['f.jpg'], 'the .jpg whose bytes are a video gives a still');
  assert.equal(out[0], png, 'a real PNG comes back as it is');
  assert.equal(out[1], webpAsPng, 'a WebP named .png comes back as it is (the agent re-encodes it as JPEG)');
  assert.equal(out.length, 4, 'png, webp, the redrawn AVIF and the video’s still; the empty file, the error page and the bare header are left out');
  for (const p of out) assert.equal(sniffImage(fs.readFileSync(p)).kind, 'image', `${p} is a picture by its bytes`);
  assert.ok(out[2]!.endsWith('.png') && temps.includes(out[2]!), 'the AVIF is redrawn as a temp PNG');

  // A grab that leaves an empty file behind gives no still (and the empty file is still cleaned up).
  const t2: string[] = [];
  const empty = await stillsOf([mp4AsJpg], [500], (_v, _ms, o) => (fs.writeFileSync(o, ''), true), undefined, t2);
  assert.deepEqual(empty, []);
  assert.equal(t2.length, 1);
  for (const t of [...temps, ...t2]) fs.rmSync(t, { force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});
