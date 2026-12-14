/**
 * Revisions that do anything: the Field Notes kit on PGlite with the real schema files plus
 * db/revisions_kit_slides_b.sql. Offline: the planner, the renderer, storage, photo bytes, the Writer, the fact
 * checker and the designer are stubs (canned tool answers). One small post: cover, three tips, follow.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { PGlite } from '@electric-sql/pglite';

import { FACT_CHECK_TOOL_NAME, WRITER_TOOL_NAME } from '@/lib/field-notes/write/prompts';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import { htmlRead, type KitCtx, type RevisionKit, type ToolResult } from '@/lib/revisions/kit';
import type { FnRecipe } from '@/lib/revisions/kits/field-notes/recipe';
import type { Query } from '@/lib/social/store/pg';

import { openFieldNotesDb, photo, POST, REFS, seedInto, setup, tipId } from './fixtures/revisions/kits/field-notes';

// One database for the file (opening PGlite with every schema is slow); each test starts from the same rows.
let shared: PGlite | null = null;

async function seed() {
  shared ??= await openFieldNotesDb();
  return seedInto(shared);
}

async function ctxFor(kit: RevisionKit, q: Query, attachments: KitCtx['attachments'] = []): Promise<KitCtx> {
  const post = (await kit.load(q, REFS))!;
  return { q, refs: REFS, post, meter: createCostMeter(100), attachments, now: () => new Date() };
}
const recipe = async (kit: RevisionKit, q: Query) => (await kit.load(q, REFS))!.recipe as FnRecipe;
const okRes = (r: ToolResult) => {
  assert.ok(r.ok, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const statusOf = async (q: Query, id: string) => String((await q(`SELECT status FROM field_notes.tips WHERE id = $1`, [id])).rows[0]?.status);
const headline = (r: FnRecipe, id: string) => r.slides.find((s) => s.revId === id)!.blocks.find((b) => b.role === 'headline')?.text;

test('every Field Notes leaf has a tool in the kit', () => {
  const { kit } = setup();
  for (const leaf of TYPE_LEAVES.field_notes) assert.ok(LEAF_TOOLS[leaf]!.some((t) => t in kit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf]!.join(', ')}`);
  assert.equal(kit.vertical, 'field_notes');
});

test('load: stable ids, each tip slide\'s tip, name and tryIt read back from the caption, every field in the view', async () => {
  const q = await seed();
  const { kit } = setup();
  const post = (await kit.load(q, REFS))!;
  const r = post.recipe as FnRecipe;
  assert.deepEqual(r.slides.map((s) => s.revId), ['s1', 's2', 's3', 's4', 's5']);
  assert.equal(r.slides[2]!.tipId, tipId(2));
  assert.equal(r.slides[2]!.name, 'tool-2');
  assert.equal(r.slides[2]!.tryIt, 'npm i tool-2');
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  for (const p of ['slides/s1/headline', 'slides/s2/body', 'slides/s2/try_it', 'slides/s2/photo', 'slides/s2/frame_zoom', 'slides/s2/darken', 'slides/s5/handle', 'caption/text', 'caption/locked']) assert.ok(paths.includes(p), p);
});

test('set changes only the addressed field; a how-to-try field rebuilds the unlocked caption', async () => {
  const q = await seed();
  const { kit } = setup();
  const before = await recipe(kit, q);
  const r = okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s3/headline', value: 'Clear your inbox in seconds' }));
  assert.deepEqual(r.touched, [{ element: 's3', what: 'words' }]);
  let after = await recipe(kit, q);
  for (const [i, s] of after.slides.entries()) if (s.revId !== 's3') assert.deepEqual(s, before.slides[i]);
  assert.equal(headline(after, 's3'), 'Clear your inbox in seconds');
  assert.deepEqual(after.slides[2]!.blocks.filter((b) => b.role !== 'headline'), before.slides[2]!.blocks.filter((b) => b.role !== 'headline'));
  assert.equal(after.caption, before.caption);
  const r2 = okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s3/try_it', value: 'npx tool-2' }));
  assert.ok(r2.touched.some((t) => t.element === 'caption'));
  after = await recipe(kit, q);
  assert.match(after.caption, /2\. tool-2: npx tool-2/);
  assert.deepEqual(after.slideObjects, before.slideObjects);
});

test('G2: a hand-edited caption is locked; later slide edits and a render keep it', async () => {
  const q = await seed();
  const { kit } = setup();
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/text', value: 'Our words.' }));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/name', value: 'tool one' }));
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'words' }]);
  let r = await recipe(kit, q);
  assert.equal(r.caption, 'Our words.');
  assert.equal(r.captionLocked, true);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/locked', value: false }));
  r = await recipe(kit, q);
  assert.equal(r.captionLocked, false);
  assert.match(r.caption, /1\. tool one: npm i tool-1/);
});

test('snapshot, change, restore gives the same recipe, files and tip statuses', async () => {
  const q = await seed();
  const { kit } = setup();
  const snap = await kit.snapshot(q, REFS);
  okRes(await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: 's3' } }));
  okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'move', target: { element: 's4' }, to: 2 }));
  await kit.render(await ctxFor(kit, q), [{ element: 's3', what: 'words' }]);
  assert.equal(await statusOf(q, tipId(2)), 'candidate');
  assert.equal(await statusOf(q, tipId(4)), 'drafted');
  await kit.restore(q, REFS, snap);
  const back = await kit.snapshot(q, REFS);
  assert.deepEqual(back.recipe, snap.recipe);
  assert.deepEqual(back.files, snap.files);
  assert.equal(await statusOf(q, tipId(2)), 'drafted');
  assert.equal(await statusOf(q, tipId(4)), 'candidate');
});

test('G4 render: redraws only the touched slide into a new versioned folder; the rest keep their files', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const before = await recipe(kit, q);
  // A value the field already has is refused (bad_args) by the shared set, so the edit names new words.
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s4/body', value: 'Tool 3 sorts your whole inbox.' }));
  const out = await kit.render(await ctxFor(kit, q), [{ element: 's4', what: 'words' }]);
  assert.equal(calls.draw.length, 1);
  assert.match(out.files[3]!, /^field-notes\/fn-7\/r\d+\/slide-04\.jpg$/);
  assert.notEqual(out.files[3], before.slideObjects[3]);
  for (const i of [0, 1, 2, 4]) assert.equal(out.files[i], before.slideObjects[i]);
  assert.deepEqual(calls.uploads, [out.files[3]]);
  assert.deepEqual(out.images, [`https://signed.test/${out.files[3]}`]);
  // A second render of the same slide gets yet another file name.
  const again = await kit.render(await ctxFor(kit, q), [{ element: 's4', what: 'words' }]);
  assert.notEqual(again.files[3], out.files[3]);
  // A move touches the structure: every slide is drawn again.
  okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'move', target: { element: 's4' }, to: 2 }));
  calls.draw.length = 0;
  await kit.render(await ctxFor(kit, q), (await recipe(kit, q)).slides.map((s) => ({ element: s.revId!, what: 'structure' as const })));
  assert.equal(calls.draw.length, 5);
});

test('find calls the photo route, never the pool, and sets the pool rules aside', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const res = okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 's3' }, query: 'a server room' }));
  const s = (await recipe(kit, q)).slides[2]!;
  assert.equal(s.photoUrl, 'https://found.test/new.jpg');
  // The archive credit stays on the slide and in the unlocked caption (ahead of the hashtags).
  assert.equal(s.photoCredit, 'A. Person / Wikimedia Commons');
  assert.match((await recipe(kit, q)).caption, /\n\nPhotos: A\. Person \/ Wikimedia Commons\n\n#/);
  assert.equal(calls.routes[0]!.query, 'a server room');
  // The caption follows: its Photos line carries the new credit.
  assert.deepEqual(res.touched, [{ element: 's3', what: 'media' }, { element: 'caption', what: 'words' }]);
  assert.ok(res.setAside?.some((x) => /photo pool/.test(x.rule)));
  // The cover: the face rule is set aside (soft).
  const cov = okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 's1' }, query: 'scenery' }));
  assert.ok(cov.setAside?.some((x) => /faces/.test(x.rule)));
  const tc = await kit.typeChecks(await ctxFor(kit, q));
  assert.deepEqual(tc.hard, []);
  // A miss says what was searched.
  const { kit: k2 } = setup({ route: null });
  const miss = await k2.tools.find!.run(await ctxFor(k2, q), { target: { element: 's3' }, query: 'zzz' });
  assert.equal(miss.ok, false);
  assert.match(miss.ok ? '' : miss.note, /No photo found for "zzz"/);
});

test('generate makes an image on request and sets aside the no-AI and pool rules', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const res = okRes(await kit.tools.generate!.run(await ctxFor(kit, q), { target: { element: 's2' }, kind: 'image', brief: 'a quiet desk at dawn' }));
  assert.deepEqual(calls.made, ['a quiet desk at dawn']);
  assert.ok(res.setAside?.some((x) => x.rule === 'Makes no AI images'));
  assert.equal((await recipe(kit, q)).slides[1]!.photoUrl, 'https://signed.test/made.png');
  assert.equal((await recipe(kit, q)).slides[1]!.photoCredit, 'AI-generated image');
  assert.match((await recipe(kit, q)).caption, /\n\nPhotos: AI-generated image\n\n#/);
});

test('G1: find takes a person-supplied photo link; render draws from it', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 's2' }, url: 'https://up.test/team.jpg' }));
  const s = (await recipe(kit, q)).slides[1]!;
  assert.equal(s.photoUrl, 'https://up.test/team.jpg');
  // Fetched once when set (the same fetch the render uses, so a bad link is refused up front), once by the render.
  assert.deepEqual(calls.fetched, ['https://up.test/team.jpg']);
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'media' }]);
  assert.deepEqual(calls.fetched, ['https://up.test/team.jpg', 'https://up.test/team.jpg']);
});

test('G1: an http photo link is refused up front with a plain reason (the render fetches https only); nothing placed', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const before = await recipe(kit, q);
  const viaFind = await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 's2' }, url: 'http://up.test/team.jpg' });
  assert.equal(viaFind.ok, false);
  assert.match(viaFind.ok ? '' : viaFind.note, /https/);
  const viaSet = await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/photo_url', value: 'http://up.test/team.jpg' });
  assert.equal(viaSet.ok, false);
  assert.match(viaSet.ok ? '' : viaSet.note, /https/);
  assert.deepEqual(await recipe(kit, q), before);
  assert.deepEqual(calls.fetched, []);
});

test('swap_item brings a waiting tip through the Writer (metered), rebuilds the caption and moves tip statuses', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const res = okRes(await kit.tools.swap_item!.run(ctx, { target: { element: 's3' }, topic: 'vector search' }));
  assert.deepEqual(calls.claude, [WRITER_TOOL_NAME]);
  assert.equal(res.spentUsd, 0.02);
  const r = await recipe(kit, q);
  assert.equal(r.slides[2]!.tipId, tipId(5));
  assert.equal(headline(r, 's3'), 'Find any note fast');
  assert.ok(r.tipIds.includes(tipId(5)) && !r.tipIds.includes(tipId(2)));
  assert.match(r.caption, /Vector search helper: steps at https:\/\/github\.test\/tool-5/);
  assert.equal(await statusOf(q, tipId(5)), 'drafted');
  assert.equal(await statusOf(q, tipId(2)), 'candidate');
  const bad = await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: 's1' } });
  assert.equal(bad.ok, false);
});

test('write: the Writer\'s free fact gate refuses a number the source does not hold; nothing changes', async () => {
  const q = await seed();
  const { kit } = setup({ writer: () => ({ slides: [{ tipId: 'tip-1', headline: 'Sort 9000 mails a minute', body: 'Tool 2 sorts your inbox.', name: 'tool-2', tryIt: 'npm i tool-2' }] }) });
  const before = await recipe(kit, q);
  const r = await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 's3' }, brief: 'punchier' });
  assert.equal(r.ok, false);
  assert.equal(r.spentUsd, 0.02);
  assert.deepEqual(await recipe(kit, q), before);
  // The cover headline is the type's own code ($0).
  const c = okRes(await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 's1' }, brief: 'new hook' }));
  assert.equal(c.spentUsd, 0);
});

test('fact check: a number not in the tip\'s source is hard; the model check runs only when the free one passes', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/headline', value: 'Sort 9000 mails a minute' }));
  let fc = await kit.factCheck(await ctxFor(kit, q), [{ element: 's2' }]);
  assert.ok(fc.hard.some((h) => /9000/.test(h)));
  assert.deepEqual(calls.claude, []);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/headline', value: 'Sort 300 mails a minute' }));
  fc = await kit.factCheck(await ctxFor(kit, q), [{ element: 's2' }]);
  assert.deepEqual(fc.hard, []);
  assert.deepEqual(calls.claude, [FACT_CHECK_TOOL_NAME]);
  const strict = setup({ unsupported: true });
  fc = await strict.kit.factCheck(await ctxFor(strict.kit, q), [{ element: 's2' }]);
  assert.ok(fc.hard.some((h) => /unsupported/.test(h)));
});

test('type checks: house rules are soft (text colour, darkening over the cap, reframe zoom); slide count is hard', async () => {
  const q = await seed();
  const { kit } = setup();
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/text_color', value: 'off_black' }));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s3/darken', value: 0.8 }));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s4/frame_zoom', value: 1.5 }));
  const tc = await kit.typeChecks(await ctxFor(kit, q));
  for (const re of [/white/, /cap/, /1\.15/]) assert.ok(tc.soft.some((x) => re.test(x.rule)), String(re));
  assert.deepEqual(tc.hard, []);
  for (let i = 0; i < 6; i++) okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'duplicate', target: { element: 's2' } }));
  assert.ok((await kit.typeChecks(await ctxFor(kit, q))).hard.some((h) => /at most 10/.test(h)));
});

test('design: one metered call stores a custom slide; render draws its HTML; unsafe designs are refused', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const res = okRes(await kit.tools.design!.run(ctx, { target: { element: 's2' }, brief: 'huge headline, photo as a strip' }));
  assert.equal(res.spentUsd, 0.02);
  assert.match((await recipe(kit, q)).slides[1]!.customHtml!, /\{\{photo\}\}/);
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'look' }]);
  assert.equal(calls.html, 1);
  assert.equal(calls.draw.length, 0);
  const bad = setup({ design: { html: '<div onclick="x()"></div>', css: '' } });
  const before = await recipe(bad.kit, q);
  assert.equal((await bad.kit.tools.design!.run(await ctxFor(bad.kit, q), { target: { element: 's2' }, brief: 'x' })).ok, false);
  assert.deepEqual(await recipe(bad.kit, q), before);
});

test('tools the type has no use for say so; a post out of review is not changed', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  // Each tool the type lacks answers in the type's own words (and is not counted as coverage).
  const time = await kit.tools.time!.run(ctx, { op: 'place', what: 'x', at_ms: 0 });
  assert.equal(!time.ok && time.note, 'Field Notes slides are stills; there is no timeline.');
  for (const t of ['time', 'voice', 'score'] as const) assert.ok(kit.tools[t]!.notForThisType, t);
  const split = await kit.tools.arrange!.run(ctx, { op: 'split', target: { element: 's2' } });
  assert.equal(!split.ok && split.error, 'not_for_this_type');
  await q(`UPDATE field_notes.posts SET status = 'published' WHERE id = $1`, [POST]);
  assert.equal((await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/headline', value: 'x' })).ok, false);
});

test('S3: a refused save leaves the caption lock as it was (the lock is in the same guarded update)', async () => {
  const q = await seed();
  const { kit } = setup();
  // The slides update refuses (as when a rebuild bumped render_version under it); every other statement runs.
  const refusing: Query = async (text, params) => (/SET slides = \$2::jsonb/.test(text) ? { rows: [] } : q(text, params));
  const before = await recipe(kit, q);
  assert.equal(before.captionLocked, false);
  const r = await kit.tools.set!.run(await ctxFor(kit, refusing), { path: 'caption/text', value: 'Our own words.' });
  assert.equal(r.ok, false, 'the save was refused');
  const { rows } = await q(`SELECT caption_locked FROM field_notes.posts WHERE id = $1`, [POST]);
  assert.equal((rows[0] as { caption_locked: boolean }).caption_locked, false, 'the lock did not flip on a refused save');
  assert.deepEqual(await recipe(kit, q), before);
});

// ── edit_html on slides (agentic revision loop, Task 7) ──────────────────────────────────────────────────────────

test('htmlOf has the photo placeholder', async () => {
  const q = await seed();
  const { kit } = setup();
  const store = kit.html!;
  assert.deepEqual(store.elements((await kit.load(q, REFS))!), ['s1', 's2', 's3', 's4', 's5']);
  const cur = htmlRead(await store.htmlOf(await ctxFor(kit, q), 's2'));
  assert.equal(cur.language, 'html');
  assert.deepEqual(cur.placeholders, ['{{photo}}', '{{logo}}']);
  assert.match(cur.html, /Sort your inbox with tool 1/);
  assert.ok(!/base64/.test(cur.html), 'no photo, logo or font data in the HTML the agent reads');
  assert.ok(!/@font-face/.test(cur.html));
});

test('edit_html then render draws the custom HTML', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const html = '<div class="s"><img src="{{photo}}"><h1>Sort your inbox with tool 1</h1><img src="{{logo}}"></div>';
  const r = okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 's2' }, html }));
  assert.deepEqual(r.touched, [{ element: 's2', what: 'look' }]);
  const slide = (await recipe(kit, q)).slides[1]!;
  assert.equal(slide.customHtml, html);
  assert.equal(slide.handEdited, true);
  assert.deepEqual([...kit.html!.handEdited((await kit.load(q, REFS))!)], ['s2']);
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'look' }]);
  assert.equal(calls.html, 1);
  assert.deepEqual(calls.draw, []);
});

test('custom text is fact-checked', async () => {
  const q = await seed();
  const { kit } = setup();
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 's2' }, html: '<div><img src="{{photo}}"><h1>Saves 90 hours a week</h1><img src="{{logo}}"></div>' }));
  const bad = await kit.factCheck(await ctxFor(kit, q), [{ element: 's2' }]);
  assert.ok(bad.hard.some((h) => /90/.test(h)), bad.hard.join(' | '));
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 's2' }, html: '<div><img src="{{photo}}"><h1>Sorts your inbox in seconds</h1><img src="{{logo}}"></div>' }));
  assert.deepEqual((await kit.factCheck(await ctxFor(kit, q), [{ element: 's2' }])).hard.filter((h) => /90/.test(h)), []);
});

test('clearing custom_html clears hand-edited; the photo stays open', async () => {
  const q = await seed();
  const { kit } = setup();
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 's2' }, html: '<div><img src="{{photo}}"><img src="{{logo}}"></div>' }));
  const store = kit.html!;
  assert.equal(store.stillOpen('slides/s2/headline', 'x'), false);
  assert.equal(store.stillOpen('slides/s2/photo', photo(7)), true);
  assert.equal(store.stillOpen('slides/s2/photo_url', 'https://x.test/p.jpg'), true);
  assert.equal(store.stillOpen('slides/s2/custom_html', ''), true);
  assert.equal(store.stillOpen('slides/s2/custom_html', null), true);
  assert.equal(store.stillOpen('slides/s2/custom_html', '<div>x</div>'), false, 'new HTML goes through edit_html');
  assert.equal(store.stillOpen('caption/text', 'x'), true);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/custom_html', value: '' }));
  const slide = (await recipe(kit, q)).slides[1]!;
  assert.equal(slide.customHtml, undefined);
  assert.equal(slide.handEdited, undefined);
  assert.deepEqual([...store.handEdited((await kit.load(q, REFS))!)], []);
});

test('undo gives back the template, with nothing hand-edited', async () => {
  const q = await seed();
  const { kit } = setup();
  const snap = await kit.snapshot(q, REFS);
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 's2' }, html: '<div><img src="{{photo}}"><img src="{{logo}}"></div>' }));
  await kit.restore(q, REFS, snap);
  assert.deepEqual([...kit.html!.handEdited((await kit.load(q, REFS))!)], []);
});

test('a fresh brief gives the designer the slide\'s words', async () => {
  const q = await seed();
  const { kit, calls } = setup({ design: { html: '<div><img src="{{photo}}"><img src="{{logo}}"></div>', css: '', note: '' } });
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 's2' }, brief: 'bolder look', fresh: true }));
  assert.ok(calls.prompts.at(-1)!.includes('Sort your inbox with tool 1'), 'the slide\'s own words reach the designer');
});
