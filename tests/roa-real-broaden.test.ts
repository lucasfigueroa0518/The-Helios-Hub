/**
 * Real or AI? real-round fixes from the 2026-12-13 two-day sim, offline: stubbed fetch, stubbed screen, no model calls.
 * - roa-write@6 asks for 2-4 common search words; everyday rounds aim away from signs; the search broadens on its own.
 * - The legacy finder widens down the query ladder while it is short of usable photos.
 * - NASA is searched only for space (legacy and shared need).
 * - A wide (everyday) Commons search excludes sign/logo/shopfront files.
 * - A real cell screens further batches while none passes, up to REAL_MAX_SCREENED.
 * - everyday is never everyday_interiors; old_photos is never AI (trap or twin).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import sharp from 'sharp';

import { commonsSearchUrl, WIDE_EXCLUDE } from '@/lib/photos/sources/archives';
import { ROA_WRITE } from '@/lib/stories/roa/prompts';
import { COMMONS_API, findRealPhotos, findScreenedReal, MIN_HEIGHT, REAL_CANDIDATES, REAL_MAX_SCREENED, realNeed } from '@/lib/stories/roa/real';
import { NO_AI_SUBJECTS } from '@/lib/stories/roa/types';
import { SEARCH_WORDS_ASK, validateSpecs } from '@/lib/stories/roa/validate';

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const img = new Map<number, Promise<Buffer>>();
const jpeg = (n: number) => {
  if (!img.has(n)) img.set(n, sharp({ create: { width: 1200, height: MIN_HEIGHT + 100, channels: 3, background: { r: (n * 37) % 255, g: (n * 91) % 255, b: (n * 13) % 255 } } }).jpeg().toBuffer());
  return img.get(n)!;
};
const page = (n: number) => ({
  title: `File:P ${n}.jpg`,
  imageinfo: [{
    url: `https://upload.test/p${n}.jpg`, thumburl: `https://upload.test/p${n}.jpg`, descriptionurl: `https://commons.test/File:P_${n}.jpg`,
    width: 1200, height: MIN_HEIGHT + 100, metadata: [{ name: 'Make', value: 'Canon' }, { name: 'Model', value: 'Canon EOS 80D' }],
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Jane Roe' }, ObjectName: { value: `P ${n}` } },
  }],
});

/** Commons answers `byQuery(words)` page numbers; NASA calls are counted. */
function stub(byQuery: (q: string) => number[]) {
  const commons: string[] = [];
  let nasa = 0;
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith(COMMONS_API)) {
      const q = new URL(url).searchParams.get('gsrsearch') ?? '';
      commons.push(q);
      return json({ query: { pages: byQuery(q).map(page) } });
    }
    const m = /upload\.test\/p(\d+)\.jpg/.exec(url);
    if (m) return new Response(new Uint8Array(await jpeg(Number(m[1]))), { status: 200 });
    nasa++;
    return json({ collection: { items: [] } });
  }) as typeof fetch;
  return { fn, commons, nasaCalls: () => nasa };
}
const deps = (fn: typeof fetch) => ({ fetch: fn, avoidUrls: new Set<string>(), avoidKeys: new Set<string>(), finder: 'legacy' as const });

test('roa-write@6 asks for 2-4 plain, common words and keeps everyday away from signs', () => {
  assert.equal(ROA_WRITE.id, 'roa-write@6');
  assert.deepEqual(SEARCH_WORDS_ASK, { min: 2, max: 4 });
  assert.ok(ROA_WRITE.system.includes('search_words: 2 to 4 plain, common words'));
  assert.ok(ROA_WRITE.system.includes('away from signs, shopfronts and logos'));
  assert.ok(ROA_WRITE.system.includes('The everyday trap is for outdoor scenes only'));
});

test('legacy finder: a too-specific phrase widens down the ladder instead of finding nothing', async () => {
  const s = stub((q) => (q.startsWith('sun halo ice') ? [] : [1, 2]));
  const got = await findRealPhotos(deps(s.fn), { subject: 'nature_weather', words: 'sun halo ice crystals sky' }, 2);
  assert.equal(got.length, 2);
  assert.ok(s.commons.some((q) => q.startsWith('sun halo incategory')), s.commons.join(' | '));
});

test('legacy finder: keeps widening while short of photos, stops once it has enough', async () => {
  const s = stub((q) => (q.startsWith('quiet park bench') ? [1] : [1, 2, 3]));
  const got = await findRealPhotos(deps(s.fn), { subject: 'parks_gardens', words: 'quiet park bench' }, 3);
  assert.equal(got.length, 3);
  assert.equal(s.commons.length, 2); // the full phrase, then "quiet park"
});

test('NASA is searched only for space', async () => {
  const a = stub(() => []);
  await findRealPhotos(deps(a.fn), { subject: 'nature_weather', words: 'sun halo' }, 2);
  assert.equal(a.nasaCalls(), 0);
  const b = stub(() => []);
  await findRealPhotos(deps(b.fn), { subject: 'space', words: 'moon surface' }, 2);
  assert.ok(b.nasaCalls() > 0);
  assert.equal(realNeed({ subject: 'nature_weather', words: 'sky' }).nasaOnlyForSpace, true);
});

test('a wide (everyday) Commons search excludes signs, logos and shopfronts; the default does not', () => {
  const wide = new URL(commonsSearchUrl('quiet street', { wide: true })).searchParams.get('gsrsearch')!;
  const strict = new URL(commonsSearchUrl('quiet street')).searchParams.get('gsrsearch')!;
  assert.ok(wide.includes(WIDE_EXCLUDE) && wide.includes('-logo') && wide.includes('-shopfront'), wide);
  assert.ok(!strict.includes('-logo'), strict);
});

test('findScreenedReal: screens a further batch while none passes, capped at REAL_MAX_SCREENED', async () => {
  const s = stub(() => Array.from({ length: 30 }, (_, i) => i + 1));
  let screened = 0;
  const passOn = REAL_CANDIDATES + 2; // the 8th photo passes
  const got = await findScreenedReal(deps(s.fn), { subject: 'animals', words: 'deer field' }, async () => ({ pass: ++screened === passOn, difficulty: 0.5 }));
  assert.equal(screened, REAL_CANDIDATES * 2);
  assert.equal(got[0]!.screened.pass, true);
  assert.equal(new Set(got.map((x) => x.photo.provenance.url)).size, got.length, 'no photo screened twice');

  let all = 0;
  const none = await findScreenedReal(deps(stub(() => Array.from({ length: 30 }, (_, i) => i + 1)).fn), { subject: 'animals', words: 'deer' }, async () => (all++, { pass: false, difficulty: 0.1 }));
  assert.equal(all, REAL_MAX_SCREENED);
  assert.equal(none.length, REAL_MAX_SCREENED);

  let first = 0;
  await findScreenedReal(deps(stub(() => [1, 2, 3, 4, 5, 6, 7, 8]).fn), { subject: 'animals', words: 'deer' }, async () => (first++, { pass: true, difficulty: 0.9 }));
  assert.equal(first, REAL_CANDIDATES, 'a passing first batch stops the search');
});

test('everyday is never everyday_interiors; old_photos is never an AI trap or twin', () => {
  assert.ok(NO_AI_SUBJECTS.includes('old_photos'));
  const r = validateSpecs(
    [
      { subject: 'everyday_interiors', trap: 'everyday', search_words: 'living room', ai_prompt: '' },
      { subject: 'old_photos', trap: 'amateur', search_words: '', ai_prompt: 'A 1970s family picnic in a park, photographed on a sunny afternoon' },
      { subject: 'vehicles', trap: 'twin', search_words: 'old train', ai_prompt: 'A steam train crossing a stone bridge on a clear day' },
      { subject: 'old_photos', trap: 'too_perfect', search_words: 'vintage street', ai_prompt: '' },
      { subject: 'parks_gardens', trap: 'everyday', search_words: 'park path', ai_prompt: '' },
    ],
    { real: 5, ai: 5 },
  );
  assert.deepEqual(r.rejected.map((x) => x.cell), ['everyday_interiors.everyday', 'old_photos.amateur']);
  assert.deepEqual(r.specs.map((x) => `${x.subject}.${x.trap}`), ['vehicles.twin', 'old_photos.too_perfect', 'parks_gardens.everyday']);
});
