/**
 * The web game's image copy (lib/stories/roa/game-image.ts; the website's HUB-HANDOFF §2.3, §6): 1080×1350 JPEG, no
 * EXIF, XMP, ICC or C2PA, the same byte length for every image (≤ 250 KB), a random path with nothing about the image
 * in it, and the public bucket's requests. Offline: sharp on the fixture photos, stub fetch.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import sharp from 'sharp';

import {
  createRoaGameStore, GAME_H, GAME_IMAGE_BYTES, GAME_W, gameCopy, gameImageId, gameObjectPath, jpegSegments, metadataProblems, publicGameUrl, ROA_GAME_BUCKET,
} from '@/lib/stories/roa/game-image';

const PHOTOS = 'lib/stories/render/fixtures/photos';

/** A JPEG carrying everything the game copy must strip: EXIF (camera, software), XMP, an ICC profile and a C2PA/JUMBF box. */
async function loaded(file: string): Promise<Buffer> {
  const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="gpt-image-2"/></rdf:RDF></x:xmpmeta>';
  const withMeta = await sharp(readFileSync(`${PHOTOS}/${file}`))
    .withExif({ IFD0: { Make: 'Canon', Model: 'EOS R5', Software: 'Adobe Firefly' } })
    .withXmp(xmp)
    .withIccProfile('p3')
    .jpeg({ quality: 90 })
    .toBuffer();
  const jumbf = Buffer.concat([Buffer.from('JP'), Buffer.from([0, 1, 0, 0, 0, 1]), Buffer.from('\0\0\0\x20jumb\0\0\0\x18jumdc2pa\0\x11\0\x10')]);
  const app11 = Buffer.concat([Buffer.from([0xff, 0xeb]), Buffer.from([(jumbf.length + 2) >> 8, (jumbf.length + 2) & 0xff]), jumbf]);
  return Buffer.concat([withMeta.subarray(0, 2), app11, withMeta.subarray(2)]);
}

test('the input carries EXIF, XMP, ICC and C2PA; the game copy carries none of them', async () => {
  const src = await loaded('capitol.jpg');
  const before = metadataProblems(src);
  for (const kind of ['EXIF', 'XMP or other APP1', 'ICC (APP2)', 'C2PA/JUMBF (APP11)']) assert.ok(before.includes(kind), `fixture has ${kind}: ${before.join(', ')}`);
  const copy = await gameCopy(src, { x: 0.4, y: 0.3, w: 0.2, h: 0.3 });
  assert.deepEqual(metadataProblems(copy.jpeg), []);
  // No application segment but, at most, a JFIF header before the image data.
  assert.deepEqual(jpegSegments(copy.jpeg).filter((s) => s.marker >= 0xe0 && s.marker <= 0xef && !(s.marker === 0xe0 && s.tag.startsWith('JFIF'))), []);
  const text = copy.jpeg.toString('latin1');
  for (const needle of ['Exif', 'Canon', 'Firefly', 'gpt-image', 'xmpmeta', 'jumb', 'c2pa', 'ICC_PROFILE']) assert.ok(!text.includes(needle), `no ${needle}`);
  const meta = await sharp(copy.jpeg).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, GAME_W);
  assert.equal(meta.height, GAME_H);
  assert.equal(meta.exif, undefined);
  assert.equal(meta.icc, undefined);
  assert.equal(meta.xmp, undefined);
  assert.equal(meta.orientation, undefined);
});

test('every copy is 1080×1350 and exactly the same byte length, at most 250 KB, and decodes', async () => {
  const lengths = new Set<number>();
  for (const f of ['capitol.jpg', 'datacenter.jpg', 'openai_hq.jpg', 'newsom.jpg']) {
    const copy = await gameCopy(readFileSync(`${PHOTOS}/${f}`), null);
    assert.equal(copy.width, 1080);
    assert.equal(copy.height, 1350);
    assert.ok(copy.jpeg.length <= 250 * 1024, `${f}: ${copy.jpeg.length} bytes`);
    assert.ok(copy.encodedBytes <= GAME_IMAGE_BYTES && copy.quality >= 50 && copy.quality <= 82, `${f}: q${copy.quality}`);
    lengths.add(copy.jpeg.length);
    // The padding sits after the end marker: the image decodes whole.
    const { info } = await sharp(copy.jpeg).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [1080, 1350]);
    assert.ok(copy.focus.x >= 0 && copy.focus.x <= 1 && copy.focus.y >= 0 && copy.focus.y <= 1);
  }
  assert.deepEqual([...lengths], [GAME_IMAGE_BYTES], 'one byte length for every image');
});

test('the crop keeps the subject in frame; the focus is where its centre lands', async () => {
  // A wide 2400×1601 photo: the 4:5 crop takes a slice across; a subject at the far left pulls the crop left.
  const src = readFileSync(`${PHOTOS}/capitol.jpg`);
  const left = await gameCopy(src, { x: 0.02, y: 0.4, w: 0.1, h: 0.2 });
  assert.ok(left.focus.x < 0.3, `subject on the left: ${left.focus.x}`);
  const centre = await gameCopy(src, { x: 0.45, y: 0.4, w: 0.1, h: 0.2 });
  assert.equal(centre.focus.x, 0.5);
  assert.equal(centre.focus.y, 0.5);
});

test('names: a random object path and a random id, nothing about the image in either', () => {
  const paths = new Set(Array.from({ length: 50 }, gameObjectPath));
  assert.equal(paths.size, 50);
  for (const p of paths) assert.match(p, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/);
  const ids = new Set(Array.from({ length: 50 }, gameImageId));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^g_[0-9a-f]{16}$/);
  assert.equal(publicGameUrl('https://abc.supabase.co', 'x.jpg'), `https://abc.supabase.co/storage/v1/object/public/${ROA_GAME_BUCKET}/x.jpg`);
});

test('the store: a public bucket upload that never overwrites, and a clear error when the bucket is missing', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const store = createRoaGameStore({
    baseUrl: 'https://abc.supabase.co',
    serviceRole: 'service-role',
    sleep: async () => {},
    fetch: (async (url: URL, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response('{}', { status: 200 });
    }) as never,
  });
  await store.upload('11111111-1111-4111-8111-111111111111.jpg', Buffer.from('jpeg'));
  assert.equal(calls[0]!.url, 'https://abc.supabase.co/storage/v1/object/roa-game/11111111-1111-4111-8111-111111111111.jpg');
  const h = calls[0]!.init.headers as Record<string, string>;
  assert.equal(h['content-type'], 'image/jpeg');
  assert.equal(h['x-upsert'], 'false');
  assert.equal(h['cache-control'], 'max-age=31536000');
  assert.equal(store.url('a.jpg'), 'https://abc.supabase.co/storage/v1/object/public/roa-game/a.jpg');
  const missing = createRoaGameStore({ baseUrl: 'https://abc.supabase.co', serviceRole: 'k', sleep: async () => {}, fetch: (async () => new Response('Bucket not found', { status: 404 })) as never });
  await assert.rejects(missing.upload('b.jpg', Buffer.from('x')), /roa-game bucket does not exist.*roa_game\.ts bucket/);
});

test('the copy carries the vision box mapped into it (focus at its centre); a pixel guess carries none', async () => {
  const src = readFileSync(`${PHOTOS}/capitol.jpg`);
  const boxed = await gameCopy(src, { x: 0.45, y: 0.4, w: 0.1, h: 0.2 });
  const s = boxed.subject!;
  assert.ok(s && s.x >= 0 && s.y >= 0 && s.x + s.w <= 1 && s.y + s.h <= 1, JSON.stringify(s));
  assert.deepEqual(boxed.focus, { x: Number((s.x + s.w / 2).toFixed(4)), y: Number((s.y + s.h / 2).toFixed(4)) });
  // The 4:5 slice of a wide photo: the box is wider within the copy than within the source.
  assert.ok(s.w > 0.1);
  assert.equal((await gameCopy(src, null)).subject, undefined);
});
