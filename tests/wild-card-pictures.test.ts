/**
 * The picture routes (build-2-contract.md §3, §6): generated, blended, verified, archive, news photo,
 * screenshot and recognized pictures through stub PictureDeps, the per-post picture budget, and the
 * recognized bank (hit, dropped file, miss to the wanted list, strike). Offline: nothing leaves the process.
 *
 * Run: npx tsx --test tests/wild-card-pictures.test.ts
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { CAPABILITIES } from '@/lib/capabilities';
import { makeAssets } from '@/lib/wild-card/generator/assets';
import { newsPhoto, pageScreenshot, PICTURE_H, PICTURE_W, PictureSpend, stubPictureDeps, stubPng, type PictureCtx, type PictureDeps } from '@/lib/wild-card/generator/images';
import { MAX_IMAGE_USD_PER_POST, type RecognizedEntry } from '@/lib/wild-card/generator/post-types';
import {
  dropPathFor,
  findRecognized,
  readRecognizedBank,
  readWanted,
  RECOGNIZED_DIR,
  recognizedSlug,
  strikeRecognized,
} from '@/lib/wild-card/generator/recognized';
import type { AssetRow, Charter, Element } from '@/lib/wild-card/generator/types';
import type { WorkingFactor } from '@/lib/wild-card/ideator/types';

const TMP = mkdtempSync(path.join(tmpdir(), 'wc-pictures-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

let n = 0;
/** A fresh root (its own recognized bank) and post folder per test. */
const fresh = () => {
  const dir = path.join(TMP, `t${++n}`);
  mkdirSync(dir, { recursive: true });
  return { root: path.join(dir, 'root'), outDir: path.join(dir, 'post') };
};

const row = (element: string, tool: string, how: string, inputs: string[] = []): AssetRow => ({ element, tool, how, inputs, fallback: 'draw it plainly', usableWhen: 'always', okToShow: 'ours' });
const picture = (name: string, what = `the ${name}`): Element => ({ name, kind: 'picture', tags: ['message'], what, text: null, says: null, room: null });
const factor = (recognized: string, slide: number): WorkingFactor => ({ what: 'a meme', effect: 'recognition', slide, treatment: 'keep', whyLeave: '', recognized });

function charterOf(rows: AssetRow[], factors: WorkingFactor[] = []): Charter {
  return {
    id: 'test-charter',
    briefId: 'test',
    cardPostId: null,
    createdAt: '2026-12-06T00:00:00.000Z',
    model: 'stub',
    glance: {
      title: 'Test post',
      idea: 'An idea.',
      hook: 'A hook.',
      borrowedTrick: 'A trick.',
      format: 'photo',
      cta: 'Comment below.',
      facts: [],
      factors,
      useOfPost: ['Uses it.'],
      borrowed: ['A thing.'],
      ours: ['Our thing.'],
      carry: [],
      captionCarries: [],
      forTheMaker: '',
      ourClaim: '',
      proof: 0,
      cover: '',
    },
    frames: { usesPost: 'Same skeleton.', frames: [{ n: 1, job: 'Hook.', seconds: null, elements: rows.map((r) => picture(r.element)) }] },
    direction: { usesPost: 'Our look.', looks: ['helios-design-system'], color: [], space: [], text: [], durableAssets: [], readingOrder: [] },
    limits: { usesPost: 'Limits.', lines: [] },
    assets: { usesPost: 'Assets.', rows },
    checks: { usesPost: 'Checks.', weakSpots: [], facts: [], landing: [] },
  };
}

const run = (rows: AssetRow[], o: { pictures?: PictureDeps; factors?: WorkingFactor[]; originalSlides?: string[]; at?: ReturnType<typeof fresh> } = {}) => {
  const at = o.at ?? fresh();
  return makeAssets({ charter: charterOf(rows, o.factors), outDir: at.outDir, root: at.root, postId: 'post-1', originalSlides: o.originalSlides ?? [], pictures: o.pictures ?? stubPictureDeps() });
};

/** One maker's context, for calling a route directly. */
const ctxOf = (rows: AssetRow[], pictures: PictureDeps, o: { at?: ReturnType<typeof fresh>; spend?: PictureSpend } = {}): PictureCtx => {
  const at = o.at ?? fresh();
  return { root: at.root, outDir: at.outDir, charter: charterOf(rows), postId: 'post-1', originalSlides: [], pictures, spend: o.spend ?? new PictureSpend(), made: new Map() };
};

const AI = 'AI image generation';
const VERIFIED = 'Verified people, company and product photos';
const ARCHIVE = 'Photo bank and shared photo finder';
const RECOGNIZED = 'Recognized images';
const NEWS = 'News photo finder';
const SCREENSHOT = 'Page and post screenshots';

/** A bank entry and its file under root, as an earlier post would have left them. */
async function seedBank(root: string, name: string): Promise<RecognizedEntry> {
  const slug = recognizedSlug(name);
  const file = path.join(root, RECOGNIZED_DIR, 'files', `${slug}.png`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, await stubPng(600, 500, [10, 20, 30]));
  const entry: RecognizedEntry = { name, slug, file, sourceUrl: 'https://example.com/meme.png', fromPost: 'old-post', addedAt: '2026-12-01T00:00:00.000Z', width: 600, height: 500 };
  writeFileSync(path.join(root, RECOGNIZED_DIR, 'bank.json'), JSON.stringify([entry]));
  return entry;
}

test('pictures: generated, verified and archive routes make files in the post folder; costs add up', async () => {
  const at = fresh();
  const r = await run(
    [
      row('scene', AI, 'A quiet desk at dawn, a laptop open.'),
      row('ceo', VERIFIED, 'Sam Altman'),
      row('crowd', ARCHIVE, 'a crowd at a 1950s computer fair'),
    ],
    { pictures: stubPictureDeps({ usdPerCall: 0.1 }), at },
  );
  assert.equal(r.assets.length, 3);
  for (const a of r.assets) {
    assert.equal(a.status, 'ready', `${a.element}: ${a.note}`);
    assert.ok(a.file && existsSync(a.file) && a.file.startsWith(path.join(at.outDir, 'assets')), a.file ?? '');
    assert.equal(a.frame, null);
  }
  const [scene, ceo, crowd] = r.assets;
  assert.deepEqual([scene!.width, scene!.height], [PICTURE_W, PICTURE_H]);
  assert.match(scene!.note, /generated by stub-image/);
  assert.equal(scene!.costUsd, 0.1);
  assert.match(ceo!.source ?? '', /^stub:\/\/verified\//);
  assert.match(ceo!.note, /credit "Stub credit"/);
  assert.match(crowd!.note, /picked by vision from 3/);
  assert.equal(crowd!.costUsd, 0.1);
  assert.ok(Math.abs(r.costUsd - 0.2) < 1e-9);
});

test('pictures: a blend runs after the rows it names and reads their files, a path and a URL', async () => {
  const at = fresh();
  const local = path.join(TMP, 'input.png');
  writeFileSync(local, await stubPng(400, 400, [255, 255, 255]));
  const r = await run(
    [
      row('blend', AI, 'The CEO standing in the scene.', ['ceo', 'scene', local, 'https://example.com/a.png']),
      row('scene', AI, 'A quiet desk at dawn.'),
      row('ceo', VERIFIED, 'Sam Altman'),
    ],
    {
      at,
      // The stub reads only stub:// URLs; this one serves the https input too.
      pictures: { ...stubPictureDeps(), download: async (url) => (url.startsWith('stub://') || url.startsWith('https://example.com/') ? stubPng(500, 500, [1, 2, 3]) : null) },
    },
  );
  assert.deepEqual(r.assets.map((a) => a.element), ['blend', 'scene', 'ceo'], 'the output keeps row order');
  const blend = r.assets[0]!;
  assert.equal(blend.status, 'ready', blend.note);
  assert.match(blend.note, /blended by stub-edit from ceo, scene/);
  assert.match(blend.source ?? '', /blend of ceo\.\w+, scene\.png, input\.png, input-4\.png/);
});

test('pictures: a blend input nothing resolves takes the fallback', async () => {
  const r = await run([row('blend', AI, 'Two things together.', ['no-such-element'])]);
  assert.equal(r.assets[0]!.status, 'fallback');
  assert.match(r.assets[0]!.note, /"no-such-element" could not be found/);
});

test('pictures: past the post budget a row takes its fallback, with the note', async () => {
  // $0.70 a picture: two fit under $1.50, the third would pass it.
  assert.equal(MAX_IMAGE_USD_PER_POST, 1.5);
  const r = await run([row('a', AI, 'one'), row('b', AI, 'two'), row('c', AI, 'three')], { pictures: stubPictureDeps({ usdPerCall: 0.7 }) });
  assert.deepEqual(r.assets.map((a) => a.status), ['ready', 'ready', 'fallback']);
  assert.match(r.assets[2]!.note, /picture budget \(\$1\.50\) would be passed \(\$1\.40 spent\)/);
  assert.ok(Math.abs(r.costUsd - 1.4) < 1e-9);
});

test('pictures: no candidates or no vision pick falls back; unwired tools say so', async () => {
  const none = await run([row('ceo', VERIFIED, 'Nobody'), row('crowd', ARCHIVE, 'nothing')], { pictures: stubPictureDeps({ findNothing: true }) });
  assert.deepEqual(none.assets.map((a) => a.status), ['fallback', 'fallback']);
  assert.match(none.assets[0]!.note, /found no photo for "Nobody"/);
  const unpicked = await run([row('crowd', ARCHIVE, 'a crowd')], { pictures: stubPictureDeps({ visionPicks: false }) });
  assert.equal(unpicked.assets[0]!.status, 'fallback');
  assert.match(unpicked.assets[0]!.note, /none of the 3 photos shows/);
  const unwired = await run([row('map', 'Hand-drawn maps', 'a map of the bay')]);
  assert.match(unwired.assets[0]!.note, /not wired yet/);
});

test('news photo: the link and headline come from how; saved once, paid once, licence noted; a retry reuses it', async () => {
  const at = fresh();
  const stub = stubPictureDeps({ usdPerCall: 0.01 });
  const asked: { headline: string; url: string }[] = [];
  const pictures: PictureDeps = { ...stub, findNews: async (o) => (asked.push(o), stub.findNews(o)) };
  const r = row('photo', NEWS, 'OpenAI ships GPT-6 to everyone (https://example.com/news/gpt-6).');
  const ctx = ctxOf([r], pictures, { at });
  const a = await newsPhoto(ctx, r);
  assert.equal(a.status, 'ready', a.note);
  assert.deepEqual(asked, [{ headline: 'OpenAI ships GPT-6 to everyone', url: 'https://example.com/news/gpt-6' }]);
  assert.ok(a.file && existsSync(a.file) && a.file.startsWith(path.join(at.outDir, 'assets')), a.file ?? '');
  assert.deepEqual([a.width, a.height], [1200, 800]);
  assert.equal(a.note, 'news photo finder: Stub credit; licence unknown, used once, never banked');
  assert.match(a.source ?? '', /^stub:\/\/news\//);
  assert.equal(a.costUsd, 0.01);
  assert.equal(ctx.spend.usd, 0.01);
  const again = await newsPhoto(ctx, r);
  assert.equal(again.status, 'ready');
  assert.match(again.note, /earlier attempt \(not paid again\)/);
  assert.equal(again.costUsd, 0);
  assert.equal(asked.length, 1, 'the finder is not asked twice');
});

test('news photo: a miss falls back with the finder\'s reason and still counts what it spent', async () => {
  const r = row('photo', NEWS, 'A quiet story nobody photographed https://example.com/quiet');
  const ctx = ctxOf([r], stubPictureDeps({ findNothing: true, usdPerCall: 0.01 }));
  const a = await newsPhoto(ctx, r);
  assert.equal(a.status, 'fallback');
  assert.equal(a.note, 'the news photo finder found no photo for "A quiet story nobody photographed" (tier none; the stub finds nothing)');
  assert.equal(a.costUsd, 0.01);
  assert.equal(ctx.spend.usd, 0.01);
});

test('news photo: no link in how, or a full picture budget, falls back before any paid call', async () => {
  let calls = 0;
  const counted = (deps: PictureDeps): PictureDeps => ({ ...deps, findNews: async (o) => (calls++, deps.findNews(o)) });
  const noLink = row('photo', NEWS, 'OpenAI ships GPT-6 to everyone');
  const a = await newsPhoto(ctxOf([noLink], counted(stubPictureDeps())), noLink);
  assert.equal(a.status, 'fallback');
  assert.equal(a.note, "a news photo row needs the story's link in how");
  const spend = new PictureSpend();
  spend.add(1.45);
  const r = row('photo', NEWS, 'OpenAI ships GPT-6 https://example.com/news/gpt-6');
  const b = await newsPhoto(ctxOf([r], counted(stubPictureDeps({ usdPerCall: 0.1 })), { spend }), r);
  assert.equal(b.status, 'fallback');
  assert.match(b.note, /picture budget \(\$1\.50\) would be passed \(\$1\.45 spent\)/);
  assert.equal(spend.usd, 1.45);
  assert.equal(calls, 0);
});

test('screenshot: the link in how is captured to the post folder; "headline" in the words (not the link) crops', async () => {
  const at = fresh();
  const stub = stubPictureDeps();
  const asked: Parameters<PictureDeps['screenshot']>[0][] = [];
  const pictures: PictureDeps = { ...stub, screenshot: async (o) => (asked.push(o), stub.screenshot(o)) };
  const shot = row('shot', SCREENSHOT, 'Crop to the Headline: https://example.com/news/story');
  const page = row('page', SCREENSHOT, 'The whole page at https://example.com/headline-news/today');
  const ctx = ctxOf([shot, page], pictures, { at });
  const a = await pageScreenshot(ctx, shot);
  const b = await pageScreenshot(ctx, page);
  assert.deepEqual(asked, [
    { url: 'https://example.com/news/story', crop: 'headline', out: path.join(at.outDir, 'assets', 'shot.png') },
    { url: 'https://example.com/headline-news/today', crop: null, out: path.join(at.outDir, 'assets', 'page.png') },
  ]);
  assert.equal(a.status, 'ready', a.note);
  assert.ok(a.file && existsSync(a.file));
  assert.deepEqual([a.width, a.height, b.width, b.height], [1080, 480, 1080, 1920]);
  assert.match(a.note, /^screenshot of Stub page: https:\/\/example\.com\/news\/story, captured \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(a.source, 'https://example.com/news/story');
  assert.equal(a.costUsd, 0);
});

test('screenshot: a problem page or a failed capture falls back, and the bad file is not kept', async () => {
  const at = fresh();
  const r = row('shot', SCREENSHOT, 'https://example.com/gone');
  const a = await pageScreenshot(ctxOf([r], stubPictureDeps({ pageProblem: 'HTTP 404' }), { at }), r);
  assert.equal(a.status, 'fallback');
  assert.equal(a.note, 'the screenshot of https://example.com/gone is not the page (HTTP 404)');
  assert.equal(existsSync(path.join(at.outDir, 'assets', 'shot.png')), false);
  const failing: PictureDeps = { ...stubPictureDeps(), screenshot: async () => { throw new Error('net::ERR_NAME_NOT_RESOLVED at https://example.com/gone\n    at Page.goto'); } };
  const b = await pageScreenshot(ctxOf([r], failing), r);
  assert.equal(b.status, 'fallback');
  assert.equal(b.note, 'the screenshot of https://example.com/gone failed (net::ERR_NAME_NOT_RESOLVED at https://example.com/gone)');
});

test('screenshot: no link in how falls back without a capture', async () => {
  let calls = 0;
  const stub = stubPictureDeps();
  const r = row('shot', SCREENSHOT, 'the headline of the story');
  const a = await pageScreenshot(ctxOf([r], { ...stub, screenshot: async (o) => (calls++, stub.screenshot(o)) }), r);
  assert.equal(a.status, 'fallback');
  assert.equal(a.note, "a screenshot row needs the page's link in how");
  assert.equal(calls, 0);
});

test('recognized: a bank hit is copied into the post, free, and adds nothing', async () => {
  const at = fresh();
  const entry = await seedBank(at.root, 'Distracted Boyfriend');
  const r = await run([row('meme', RECOGNIZED, 'Distracted boyfriend')], { at, pictures: stubPictureDeps({ usdPerCall: 1 }) });
  const a = r.assets[0]!;
  assert.equal(a.status, 'ready', a.note);
  assert.ok(a.file && existsSync(a.file) && a.file.startsWith(path.join(at.outDir, 'assets')));
  assert.notEqual(a.file, entry.file);
  assert.deepEqual([a.width, a.height], [600, 500]);
  assert.equal(a.source, entry.sourceUrl);
  assert.equal(a.costUsd, 0);
  assert.deepEqual(r.recognized, { added: [], wanted: [] });
});

test('recognized: a dropped file is adopted into the bank and leaves the wanted list', async () => {
  const at = fresh();
  // An earlier miss put the name on the wanted list.
  const miss = await run([row('meme', RECOGNIZED, 'This Is Fine')], { at, pictures: stubPictureDeps({ findNothing: true }) });
  assert.equal(miss.assets[0]!.status, 'fallback');
  assert.deepEqual(miss.recognized.wanted, ['This Is Fine']);
  assert.deepEqual(await readWanted(at.root), ['This Is Fine']);
  assert.ok(miss.assets[0]!.note.includes(`drop a file at ${dropPathFor('This Is Fine', at.root)}`), miss.assets[0]!.note);
  // Lucas drops the file where the note said.
  writeFileSync(dropPathFor('This Is Fine', at.root), await stubPng(700, 450, [200, 100, 0]));
  const r = await run([row('meme', RECOGNIZED, 'This Is Fine')], { at, pictures: stubPictureDeps({ findNothing: true }) });
  assert.equal(r.assets[0]!.status, 'ready', r.assets[0]!.note);
  assert.equal(r.assets[0]!.source, 'recognized bank: this-is-fine (dropped)');
  assert.equal(r.recognized.added[0]?.sourceUrl, 'dropped');
  assert.deepEqual(await readWanted(at.root), []);
  assert.deepEqual((await readRecognizedBank(at.root)).map((e) => [e.slug, e.width, e.height]), [['this-is-fine', 700, 450]]);
});

test('recognized: a search hit is checked against the original slide, banked and reused', async () => {
  const at = fresh();
  const slide = path.join(TMP, 'original-slide-2.png');
  writeFileSync(slide, await stubPng(500, 500, [9, 9, 9]));
  let seen: Buffer | null | undefined;
  const base = stubPictureDeps({ usdPerCall: 0.05 });
  const pictures: PictureDeps = { ...base, checkRecognized: async (o) => ((seen = o.original), base.checkRecognized(o)) };
  const r = await run([row('meme', RECOGNIZED, 'Drake Hotline Bling')], { at, pictures, factors: [factor('Drake Hotline Bling', 2)], originalSlides: ['/nowhere/1.png', slide] });
  const a = r.assets[0]!;
  assert.equal(a.status, 'ready', a.note);
  assert.ok(seen, 'the vision check got the original slide');
  assert.match(a.source ?? '', /^stub:\/\/search\//);
  assert.equal(a.costUsd, 0.05);
  assert.equal(r.recognized.added[0]?.fromPost, 'post-1');
  const bank = await readRecognizedBank(at.root);
  assert.equal(bank.length, 1);
  assert.ok(existsSync(bank[0]!.file));
  // The next post finds it in the bank, free.
  const again = await run([row('meme', RECOGNIZED, 'drake hotline bling')], { at, pictures });
  assert.equal(again.assets[0]!.costUsd, 0);
  assert.deepEqual(again.recognized.added, []);
});

test('recognized: a failed vision check misses; strike removes an entry and its file', async () => {
  const at = fresh();
  const r = await run([row('meme', RECOGNIZED, 'Galaxy Brain')], { at, pictures: stubPictureDeps({ visionPicks: false }) });
  assert.equal(r.assets[0]!.status, 'fallback');
  assert.match(r.assets[0]!.note, /none of 3 copies is the same clean image/);
  assert.deepEqual(r.recognized.wanted, ['Galaxy Brain']);
  assert.deepEqual(await readRecognizedBank(at.root), []);

  const entry = await seedBank(at.root, 'Galaxy Brain');
  assert.equal(await strikeRecognized(entry.slug, at.root), true);
  assert.deepEqual(await readRecognizedBank(at.root), []);
  assert.equal(existsSync(entry.file), false);
  assert.equal(await strikeRecognized(entry.slug, at.root), false);
});

test('recognized: concurrent lookups of one name write the bank once', async () => {
  const at = fresh();
  const pictures = stubPictureDeps();
  const look = () => findRecognized({ name: 'Woman Yelling at Cat', root: at.root, postId: 'p', original: null, pictures, spend: new PictureSpend() });
  const [a, b] = await Promise.all([look(), look()]);
  assert.equal(a.entry?.slug, 'woman-yelling-at-cat');
  assert.ok(b.entry);
  assert.deepEqual([a.entry && 'from' in a ? a.from : null, b.entry && 'from' in b ? b.from : null], ['search', 'bank']);
  const raw = JSON.parse(await readFile(path.join(at.root, RECOGNIZED_DIR, 'bank.json'), 'utf8')) as RecognizedEntry[];
  assert.equal(raw.length, 1);
});

const named = (id: string) => CAPABILITIES.find((c) => c.id === id)!.name;

test('makeAssets routes news photo and screenshot rows to their makers', async () => {
  const r = await run([
    row('story-photo', named('news-photo-finder'), 'https://example.com/story OpenAI ships a new model'),
    row('page', named('page-screenshots'), 'https://example.com/post headline'),
  ]);
  assert.deepEqual(
    r.assets.map((a) => a.status),
    ['ready', 'ready'],
    r.assets.map((a) => a.note).join(' | '),
  );
});

test('makeAssets: a missed row tries its fallback makes in order; the first that makes a file stands in, flagged (G32)', async () => {
  const verified = named('verified-photo-finder');
  const generate = named('ai-images');
  // The row and its first fallback make both find nothing; the generated stand-in is made.
  const stood = await run(
    [{ ...row('ceo', verified, 'Sam Altman'), fallbackMakes: [{ tool: verified, how: 'OpenAI' }, { tool: generate, how: 'A founder on a stage, warm light, no words' }] }],
    { pictures: stubPictureDeps({ findNothing: true, usdPerCall: 0.01 }) },
  );
  const [a] = stood.assets;
  assert.equal(a!.status, 'ready', a!.note);
  assert.equal(a!.tool, generate);
  assert.match(a!.note, /^stands in for /);
  assert.match(a!.standIn ?? '', /found nothing .* so .* made it/);
  assert.ok(a!.file && existsSync(a!.file));

  // Every make misses: the row's own fallback stays, with what each make said.
  const missed = await run([{ ...row('ceo', verified, 'Sam Altman'), fallbackMakes: [{ tool: verified, how: 'OpenAI' }] }], { pictures: stubPictureDeps({ findNothing: true }) });
  assert.equal(missed.assets[0]!.status, 'fallback');
  assert.match(missed.assets[0]!.note, /; then .*: /);
  assert.equal(missed.assets[0]!.standIn, undefined);

  // The row's own make works: no fallback make runs (a generate would cost).
  const own = await run([{ ...row('ceo', verified, 'Sam Altman'), fallbackMakes: [{ tool: generate, how: 'A founder on a stage' }] }], { pictures: stubPictureDeps({ usdPerCall: 0.01 }) });
  assert.equal(own.assets[0]!.status, 'ready');
  assert.equal(own.assets[0]!.tool, verified);
  assert.equal(own.assets[0]!.standIn, undefined);
  assert.equal(own.costUsd, 0);
});
