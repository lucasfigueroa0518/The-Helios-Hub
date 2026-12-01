/**
 * Real or AI? real-photo supply fixes (2026-11-30 audit), offline: stubbed fetch, no model calls.
 * - NASA: the image is taken from the item's asset manifest (no guessed `~large` that 403s), with the user agent.
 * - A NASA photo too small for a Story is skipped after download; a failing source falls through to the next.
 * - A 7-word search phrase from the writer is cut to the limit, not a dropped spec.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import sharp from 'sharp';

import { COMMONS_API, findRealPhotos, MIN_HEIGHT, NASA_API, nasaAssetUrl, USER_AGENT, type RealDeps } from '@/lib/stories/roa/real';
import { normalizeSearchWords, SEARCH_WORDS, validateSpecs } from '@/lib/stories/roa/validate';

const jpeg = (width: number, height: number, seed = 1) =>
  sharp({ create: { width, height, channels: 3, background: { r: (seed * 53) % 256, g: (seed * 97) % 256, b: (seed * 31) % 256 } } }).jpeg().toBuffer();
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const forbidden = () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403, headers: { 'content-type': 'application/xml' } });

type Call = { url: string; headers: Record<string, string> };

/**
 * NASA (one item, PIA00001, whose manifest lists only `~orig` and `~thumb`, like JPL's PIA photos) and Commons (one
 * portrait picture). The asset store answers any file it does not hold with 403, as the real one does.
 */
function stub(opts: { origSize?: [number, number]; nasaSearch403?: boolean; manifest?: 'ok' | 'down' } = {}) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])) });
    if (url.startsWith(`${NASA_API}/search`)) {
      if (opts.nasaSearch403) return forbidden();
      return json({ collection: { items: [{ data: [{ nasa_id: 'PIA00001', title: 'Saturn rings', date_created: '2009-01-01T00:00:00Z', center: 'JPL', media_type: 'image' }] }] } });
    }
    if (url === nasaAssetUrl('PIA00001')) {
      if (opts.manifest === 'down') return new Response('busy', { status: 503 });
      return json({ collection: { items: [
        { href: 'http://images-assets.nasa.gov/image/PIA00001/PIA00001~orig.jpg' },
        { href: 'http://images-assets.nasa.gov/image/PIA00001/PIA00001~thumb.jpg' },
        { href: 'http://images-assets.nasa.gov/image/PIA00001/metadata.json' },
      ] } });
    }
    if (url.startsWith(`${NASA_API}/metadata/`)) return new Response('none', { status: 404 });
    if (url === 'https://images-assets.nasa.gov/image/PIA00001/PIA00001~orig.jpg') {
      const [w, h] = opts.origSize ?? [1000, 1800];
      return new Response(new Uint8Array(await jpeg(w, h, 2)), { status: 200 });
    }
    if (url.startsWith('https://images-assets.nasa.gov/')) return forbidden();
    if (url.startsWith(COMMONS_API)) {
      return json({ query: { pages: [{ title: 'File:Lake.jpg', imageinfo: [{
        url: 'https://upload.test/orig/lake.jpg', thumburl: 'https://upload.test/thumb/lake.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Lake.jpg',
        width: 1600, height: 2400, extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Jane Doe' } },
      }] }] } });
    }
    if (url.startsWith('https://upload.test/')) return new Response(new Uint8Array(await jpeg(1600, 2400, 3)), { status: 200 });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return Object.assign(fn, { calls });
}

const deps = (http: typeof fetch): RealDeps & { notes: string[] } => {
  const notes: string[] = [];
  return { fetch: http, avoidUrls: new Set(), avoidKeys: new Set(), log: (m) => notes.push(m), notes, finder: 'legacy' };
};

test('NASA: the photo comes from the asset manifest (https, our user agent), never a guessed ~large that 403s', async () => {
  const http = stub();
  const d = deps(http);
  const photos = await findRealPhotos(d, { subject: 'space', words: 'saturn rings' }, 1);
  assert.equal(photos.length, 1);
  assert.equal(photos[0]!.provenance.kind, 'nasa');
  assert.equal(photos[0]!.provenance.src, 'https://images-assets.nasa.gov/image/PIA00001/PIA00001~orig.jpg');
  assert.ok(!http.calls.some((c) => c.url.includes('~large')), 'no request for a rendition the manifest does not list');
  for (const c of http.calls.filter((c) => c.url.startsWith(NASA_API) || c.url.startsWith('https://images-assets.nasa.gov/'))) {
    assert.equal(c.headers['user-agent'], USER_AGENT, c.url);
  }
  assert.ok(http.calls.some((c) => c.url === `${NASA_API}/asset/PIA00001`));
  assert.ok(!d.notes.some((n) => /HTTP 403/.test(n)), d.notes.join('\n'));
});

test('NASA: manifest unreadable → the usual guessed files; a 403 on ~large falls through to ~orig', async () => {
  const http = stub({ manifest: 'down' });
  const d = deps(http);
  const photos = await findRealPhotos(d, { subject: 'space', words: 'saturn rings' }, 1);
  assert.equal(photos[0]?.provenance.src, 'https://images-assets.nasa.gov/image/PIA00001/PIA00001~orig.jpg');
  assert.ok(d.notes.some((n) => /asset list: HTTP 503/.test(n)), d.notes.join('\n'));
});

test(`NASA: a downloaded photo under ${MIN_HEIGHT} px tall is skipped, and the cell falls through to Commons`, async () => {
  const http = stub({ origSize: [600, 400] });
  const d = deps(http);
  const photos = await findRealPhotos(d, { subject: 'space', words: 'saturn rings' }, 1);
  assert.deepEqual(photos.map((p) => p.provenance.kind), ['commons']);
  assert.ok(d.notes.some((n) => /400 px tall \(min 1200\), skipped/.test(n)), d.notes.join('\n'));
});

test('a 403 from the NASA search falls through to Commons (space asks NASA first)', async () => {
  const http = stub({ nasaSearch403: true });
  const d = deps(http);
  const photos = await findRealPhotos(d, { subject: 'space', words: 'saturn rings' }, 1);
  assert.deepEqual(photos.map((p) => p.provenance.kind), ['commons']);
  assert.ok(d.notes.some((n) => /real nasa .*HTTP 403/.test(n)), d.notes.join('\n'));
});

test('search words: a 7-word phrase is cut to the limit (stopwords first), and the spec stays', () => {
  const seven = 'vintage red sports car on coastal road';
  assert.equal(normalizeSearchWords(seven), 'vintage red sports car coastal road');
  assert.equal(normalizeSearchWords('one two three four five six seven eight'), 'one two three four five six');
  assert.equal(normalizeSearchWords('  mirror   lake mountains '), 'mirror lake mountains', 'within the limit: kept as written');

  const { specs, rejected } = validateSpecs([
    { subject: 'vehicles', trap: 'too_perfect', search_words: seven, ai_prompt: '' },
    { subject: 'food', trap: 'impossible', search_words: 'square watermelon grown in mold', ai_prompt: '' },
  ], 5);
  assert.deepEqual(rejected, []);
  assert.deepEqual(specs.map((s) => s.searchWords), ['vintage red sports car coastal road', 'square watermelon grown in mold']);
  for (const s of specs) assert.ok(s.searchWords.split(' ').length <= SEARCH_WORDS.max);

  const empty = validateSpecs([{ subject: 'vehicles', trap: 'too_perfect', search_words: '', ai_prompt: '' }], 5);
  assert.match(empty.rejected[0]!.problems.join(), /search_words: 0 words/, 'an empty phrase is still refused');
});
