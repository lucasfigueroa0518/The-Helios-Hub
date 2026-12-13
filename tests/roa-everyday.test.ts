/**
 * Real or AI? `everyday` real trap (2026-12-13, realism lab), offline: stubbed fetch, no model calls.
 * - The wide Commons search (no Featured/Quality category filter) is used only for `everyday` rounds.
 * - A wide find must carry camera EXIF (make/model); one without it is refused.
 * - roa-write@6 names the everyday trap and its principle; the trap makes a real round.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import sharp from 'sharp';

import { findPhotos } from '@/lib/photos/find';
import { PHOTO_PROFILES } from '@/lib/photos/profiles';
import { COMMONS_CATEGORIES, commonsSearchUrl, searchCommons } from '@/lib/photos/sources/archives';
import { TRAP_TEXT } from '@/lib/stories/roa/map';
import { ROA_WRITE } from '@/lib/stories/roa/prompts';
import { COMMONS_API, findRealPhotos, MIN_HEIGHT, realNeed } from '@/lib/stories/roa/real';
import { TRAP_TRUTH, WRITER_TRAPS } from '@/lib/stories/roa/types';
import { validateSpecs } from '@/lib/stories/roa/validate';

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const jpeg = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 160, b: 90 } } }).jpeg().toBuffer();

const exif = [{ name: 'Make', value: 'Canon' }, { name: 'Model', value: 'Canon EOS 80D' }];
const page = (n: number, metadata: unknown) => ({
  title: `File:Park ${n}.jpg`,
  imageinfo: [{
    url: `https://upload.test/park${n}.jpg`, thumburl: `https://upload.test/thumb/park${n}.jpg`, descriptionurl: `https://commons.test/File:Park_${n}.jpg`,
    width: 1200, height: MIN_HEIGHT + 100, metadata,
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Jane Roe' }, ObjectName: { value: `Park ${n}` } },
  }],
});

/** Commons answers with one photo carrying EXIF (1) and one without (2); every search URL is recorded. */
function stub() {
  const searches: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith(COMMONS_API)) {
      searches.push(new URL(url).searchParams.get('gsrsearch') ?? '');
      return json({ query: { pages: [page(1, exif), page(2, [])] } });
    }
    if (url.startsWith('https://upload.test/')) return new Response(await jpeg(1200, MIN_HEIGHT + 100), { status: 200 });
    return json({ collection: { items: [] } }); // NASA: nothing
  }) as typeof fetch;
  return { fn, searches };
}

test('wide Commons search drops the category filter; the default keeps it', () => {
  const wide = new URL(commonsSearchUrl('park playground', { wide: true })).searchParams.get('gsrsearch')!;
  const strict = new URL(commonsSearchUrl('park playground')).searchParams.get('gsrsearch')!;
  assert.ok(!wide.includes('incategory:'), wide);
  assert.ok(wide.includes('filetype:bitmap'));
  assert.ok(strict.includes(`incategory:${COMMONS_CATEGORIES}`), strict);
});

test('a wide Commons find needs camera make/model; the default search does not', async () => {
  const s = stub();
  const wide = await searchCommons(s.fn, 'park', { minHeight: MIN_HEIGHT, wide: true });
  assert.deepEqual(wide.map((f) => f.title), ['Park 1']);
  assert.equal(wide[0]!.camera?.body?.includes('80D'), true);
  const strict = await searchCommons(s.fn, 'park', { minHeight: MIN_HEIGHT });
  assert.deepEqual(strict.map((f) => f.title), ['Park 1', 'Park 2']);
});

test('legacy finder: only a wide request searches all of Commons, and keeps only EXIF finds', async () => {
  const deps = (fn: typeof fetch) => ({ fetch: fn, avoidUrls: new Set<string>(), avoidKeys: new Set<string>(), finder: 'legacy' as const });
  const a = stub();
  const wide = await findRealPhotos(deps(a.fn), { subject: 'parks_gardens', words: 'park playground', wide: true }, 5);
  assert.ok(a.searches.length > 0 && a.searches.every((q) => !q.includes('incategory:')), a.searches.join(' | '));
  assert.deepEqual(wide.map((p) => p.provenance.url), ['https://commons.test/File:Park_1.jpg']);
  const b = stub();
  const strict = await findRealPhotos(deps(b.fn), { subject: 'parks_gardens', words: 'park playground' }, 5);
  assert.ok(b.searches.every((q) => q.includes('incategory:')));
  assert.equal(strict.length, 2);
});

test('shared finder: the wide need searches all of Commons and keeps only EXIF finds', async () => {
  const s = stub();
  const need = realNeed({ subject: 'parks_gardens', words: 'park playground', wide: true });
  assert.equal(need.wideCommons, true);
  assert.equal(realNeed({ subject: 'parks_gardens', words: 'park' }).wideCommons, undefined);
  const got = await findPhotos([need], PHOTO_PROFILES.roa, { now: () => new Date(), fetch: s.fn, bank: null }, { exclude: new Set(), budget: { usd: 0, capUsd: 0 }, limit: 4 });
  assert.ok(s.searches.length > 0 && s.searches.every((q) => !q.includes('incategory:')));
  assert.deepEqual((got.found?.[0] ?? []).map((f) => f.page), ['https://commons.test/File:Park_1.jpg']);
});

test('roa-write@6 plans the everyday real trap', () => {
  assert.equal(ROA_WRITE.id, 'roa-write@6');
  assert.equal(TRAP_TRUTH.everyday, 'real');
  assert.ok(WRITER_TRAPS.includes('everyday'));
  assert.ok(ROA_WRITE.system.includes(`- everyday (real): ${TRAP_TEXT.everyday}`));
  assert.match(ROA_WRITE.system, /Everyday real photos match that plain look/);
  assert.ok((ROA_WRITE.tool.input_schema.properties.specs as { items: { properties: { trap: { enum: string[] } } } }).items.properties.trap.enum.includes('everyday'));
  const { specs, rejected } = validateSpecs([{ subject: 'parks_gardens', trap: 'everyday', search_words: 'park playground swings', ai_prompt: '' }], { real: 1, ai: 0 });
  assert.equal(rejected.length, 0);
  assert.equal(specs[0]!.trap, 'everyday');
});
