/**
 * Revisions that do anything: the Carousels kit on PGlite (CONTRACT §11 "Each kit"). Offline: the renderer, the
 * Editor, the captioner, the fact-checker, the photo chain, the design call, the idea pool and the run queue are stubs.
 * One small carousel (cover, text slide, stat slide, follow slide).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import { htmlRead, type Attachment, type KitCtx, type RevisionKit, type ToolResult } from '@/lib/revisions/kit';
import { CAROUSELS_GUIDE, createCarouselsKit, type CarouselRecipe } from '@/lib/revisions/kits/carousels';
import type { SlideCopy } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import { OBJECTS, SLUG, seed, stubs } from './fixtures/revisions/kits/carousels';

async function ctxFor(kit: RevisionKit, q: Query, id: string, attachments: Attachment[] = []): Promise<KitCtx> {
  const post = await kit.load(q, { postId: id });
  assert.ok(post);
  return { q, refs: { postId: id }, post, meter: createCostMeter(5), attachments, now: () => new Date('2026-12-10T12:00:00Z') };
}

const recipe = async (kit: RevisionKit, q: Query, id: string) => (await kit.load(q, { postId: id }))!.recipe as CarouselRecipe;
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : r.note);
  return r as Extract<ToolResult, { ok: true }>;
};

test('every carousel leaf has a tool in the kit, and the guide states principles only', () => {
  const kit = createCarouselsKit(stubs().deps);
  for (const leaf of TYPE_LEAVES.carousels) {
    const tools = LEAF_TOOLS[leaf] ?? [];
    assert.ok(tools.some((t) => kit.tools[t]), `leaf ${leaf} has none of ${tools.join(', ')}`);
  }
  for (const part of Object.values(CAROUSELS_GUIDE)) assert.doesNotMatch(part, /trial reels/i);
});

test('the view shows every slide field, cover options, caption and post fields', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const post = (await kit.load(q, { postId: id }))!;
  assert.equal(post.status, 'review');
  assert.deepEqual(post.files, OBJECTS);
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  for (const p of ['slides/1/headline', 'slides/2/body', 'slides/3/title', 'slides/3/numberNote', 'slides/2/photoUrl', 'slides/2/photoCredit', 'slides/1/coverMode', 'slides/2/layoutVariant', 'slides/2/template', 'slides/3/canvas', 'slides/2/sides', 'slides/2/artifact', 'slides/2/chartData', 'slides/2/quoteText', 'slides/2/note', 'draft/cover_options/2/text', 'draft/chosen_cover', 'caption', 'caption/hashtags', 'attributionBlock', 'post/canvas', 'draft/follow_topic'])
    assert.ok(paths.includes(p), p);
});

test('each field path is listed once in the view, also on a slide with artifact, chartData and photoFocus', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const rec = await recipe(kit, q, id);
  const s2 = rec.render.slides[1]! as SlideCopy & Record<string, unknown>;
  s2.photoFocus = { x: 0.3, y: 0.6 };
  s2.artifact = { kind: 'headline', text: 'Crusoe raises $1.4B' };
  s2.chartData = { kind: 'bar_comparison', points: [{ label: 'Crusoe', value: 1.4 }] };
  await q(`UPDATE social.posts SET render = $2::jsonb WHERE id = $1::uuid`, [id, JSON.stringify(rec.render)]);
  const post = (await kit.load(q, { postId: id }))!;
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  const dup = paths.filter((p, i) => paths.indexOf(p) !== i);
  assert.deepEqual(dup, [], `duplicate field paths: ${dup.join(', ')}`);
  for (const p of ['slides/2/photoFocus/x', 'slides/2/photoFocus/y', 'slides/2/artifact', 'slides/2/chartData']) assert.ok(paths.includes(p), p);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/photoFocus/x', value: 0.5 }));
  assert.equal(((await recipe(kit, q, id)).render.slides[1] as unknown as { photoFocus: { x: number } }).photoFocus.x, 0.5);
});

test('set changes only the addressed field, keeps colour roles and mirrors the draft', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const before = await recipe(kit, q, id);
  const r = ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/body', value: 'Crusoe will build in Texas and Norway.' }));
  assert.deepEqual(r.touched, [{ element: 'slide-2', what: 'words' }]);
  assert.equal(r.factsChanged, true);
  const after = await recipe(kit, q, id);
  assert.deepEqual(after.render.slides[1]!.body!.find((s) => s.text.includes('Texas')), { text: 'Texas', role: 'pivot' });
  assert.equal(after.draft!.slides[0]!.body!.text, 'Crusoe will build in Texas and Norway.');
  // Nothing else moved.
  const strip = (x: CarouselRecipe) => ({ ...x, render: { ...x.render, slides: x.render.slides.filter((_, i) => i !== 1) }, draft: { ...x.draft!, slides: x.draft!.slides.slice(1) } });
  assert.deepEqual(strip(after), strip(before));

  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/photoFocus/x', value: 0.2 }));
  assert.deepEqual((await recipe(kit, q, id)).render.slides[1]!.photoFocus, { x: 0.2 });
  const bad = await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/canvas', value: 'purple' });
  assert.equal(bad.ok, false);
});

test('a hashtag edit is allowed but noted (D16 soft rule)', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const r = ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption/hashtags', value: '#ai #chips' }));
  assert.ok((r.setAside ?? []).some((s) => /hashtags/.test(s.rule)));
  const rec = await recipe(kit, q, id);
  assert.match(rec.caption, /#ai #chips$/);
  const checks = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.deepEqual(checks.hard, []);
  assert.ok(checks.soft.some((s) => /hashtags/.test(s.rule)));
});

test('cover options: choosing another option rewrites the cover headline', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'draft/chosen_cover', value: 2 }));
  const rec = await recipe(kit, q, id);
  assert.equal(rec.draft!.chosen_cover, 2);
  assert.equal(rec.render.slides[0]!.headline!.map((s) => s.text).join(''), 'Crusoe lands a $3.9B round');
});

test('snapshot, change, restore gives the original exactly', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const snap = await kit.snapshot(q, { postId: id });
  const ctx = await ctxFor(kit, q, id);
  ok(await kit.tools.set!.run(ctx, { path: 'post/canvas', value: 'orange' }));
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'move', target: { element: 'slide-3' }, to: 2 }));
  assert.notDeepEqual(await recipe(kit, q, id), snap.recipe);
  await kit.restore(q, { postId: id }, snap);
  assert.deepEqual(await recipe(kit, q, id), snap.recipe);
});

test('arrange moves, removes and keeps the draft aligned; a spread moves as a pair', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'move', target: { element: 'slide-3' }, to: 2 }));
  let rec = await recipe(kit, q, id);
  assert.deepEqual(rec.render.slides.map((s) => s.layoutVariant), ['cover', 'stat', 'text', 'follow']);
  assert.deepEqual(rec.draft!.slides.map((s) => s.type), ['stat', 'story']);
  assert.deepEqual(rec.render.slides.map((s) => s.position), [0, 1, 2, 3]);

  // Make slides 2 and 3 a spread, then move it: both halves travel.
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/panoramaSide', value: 'left' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/3/panoramaSide', value: 'right' }));
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'add', target: {}, kind: 'landing', to: 2 }));
  rec = await recipe(kit, q, id);
  assert.deepEqual(rec.render.slides.map((s) => s.layoutVariant), ['cover', 'landing', 'stat', 'text', 'follow']);
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'move', target: { element: 'slide-4' }, to: 2 }));
  rec = await recipe(kit, q, id);
  assert.deepEqual(rec.render.slides.map((s) => s.layoutVariant), ['cover', 'stat', 'text', 'landing', 'follow']);
  assert.equal(rec.draft!.slides.length, 3);

  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'remove', target: { element: 'slide-2' } }));
  rec = await recipe(kit, q, id);
  assert.deepEqual(rec.render.slides.map((s) => s.layoutVariant), ['cover', 'landing', 'follow']);
  const checks = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(checks.hard.some((h) => /Slide 2 has no words/.test(h)), 'an empty added slide is a hard failure until filled');
});

test('find with a supplied attachment records credit and licence, and costs nothing (G1)', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  await kit.ready(); // a lazy kit is priced only once built (item 9)
  assert.equal(kit.tools.find!.estimateUsd({ target: { element: 'slide-2' }, attachment_id: 'a1' }, null as never), 0);
  const r = ok(await kit.tools.find!.run(await ctxFor(kit, q, id, [{ id: 'a1', kind: 'image', url: 'https://up.test/me.jpg', name: 'team photo' }]), { target: { element: 'slide-2' }, attachment_id: 'a1' }));
  assert.equal(calls.finds.length, 0);
  assert.deepEqual(r.touched, [{ element: 'slide-2', what: 'media' }]);
  const s = (await recipe(kit, q, id)).render.slides[1]! as SlideCopy & { photoSource?: { licence: string } };
  assert.equal(s.photoUrl, 'https://up.test/me.jpg');
  assert.equal(s.photoCredit, 'SUPPLIED · TEAM PHOTO');
  assert.match(s.photoSource?.licence ?? '', /^supplied by the reviewer/);
});

test('find calls the photo route (never the old chain) and never reuses post or ledger photos', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  const r = ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, query: 'a data center at night' }));
  assert.equal(r.spentUsd, 0, 'the route is free');
  assert.equal(calls.finds.length, 0, 'the old chain is not called');
  assert.equal(calls.routes[0]!.query, 'a data center at night');
  assert.match(calls.routes[0]!.what, /data centers/);
  for (const u of ['https://img.test/cover.jpg', 'https://img.test/scene.jpg', 'https://img.test/recent.jpg']) assert.ok(calls.routes[0]!.exclude.includes(u));
  assert.equal((await recipe(kit, q, id)).render.slides[1]!.photoUrl, 'https://img.test/new.jpg');
});

test('find keeps the photo as a scene with its size, and searches the draft\'s own words when none are given', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' } }));
  const draftQuery = ((await recipe(kit, q, id)).draft!.slides[0] as { visual?: { query?: string } }).visual?.query;
  const words = calls.routes[0]!.query!;
  if (draftQuery) assert.equal(words, draftQuery);
  else assert.ok(words.split(' ').length <= 8 && words.length < 80, 'the headline\'s first words, not headline plus body');
  const s = (await recipe(kit, q, id)).render.slides[1]!;
  assert.equal(s.photoKind, 'scene');
  assert.deepEqual(s.photoSize, { w: 1600, h: 1000 });
});

test('find that misses tells the agent the words it used', async () => {
  const { q, id } = await seed();
  const { deps } = stubs({ photo: null });
  const kit = createCarouselsKit(deps);
  const r = await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, query: 'zzz nothing' });
  assert.equal(r.ok, false);
  assert.match((r as { note: string }).note, /No photo found for "zzz nothing"/);
});

test('generate makes an image on request and sets aside the no-AI rule', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  const r = ok(await kit.tools.generate!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, kind: 'image', brief: 'a glowing data center' }));
  assert.deepEqual(calls.made, ['a glowing data center']);
  assert.ok((r.setAside ?? []).some((x) => x.rule === 'Makes no AI images' && x.where === 'slide 2'));
  assert.equal((await recipe(kit, q, id)).render.slides[1]!.photoUrl, 'https://signed.test/made.png');
  const clip = await kit.tools.generate!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, kind: 'clip', brief: 'x' });
  assert.equal(clip.ok, false);
});

test('render redraws only touched slides to NEW versioned keys and rebuilds the credits (G3)', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' } }));
  const out = await kit.render(await ctxFor(kit, q, id), [{ element: 'slide-2', what: 'media' }]);
  assert.deepEqual(calls.rendered.map((r) => r.slide), [2]);
  assert.equal(out.files.length, 4);
  assert.equal(out.files[0], OBJECTS[0]);
  assert.notEqual(out.files[1], OBJECTS[1], 'a re-rendered slide gets a new key');
  assert.match(out.files[1]!, new RegExp(`^posts/${SLUG}/slide-02\\.rev\\w+\\.jpg$`));
  assert.deepEqual(out.images, [`https://signed.test/${out.files[1]}`]);
  const rec = await recipe(kit, q, id);
  assert.deepEqual(rec.slide_objects, out.files);
  assert.equal(rec.render.attributionBlock, 'Photos: WIKIMEDIA COMMONS · CC BY-SA 4.0; OPENVERSE · CC0');

  // A second render of the same slide gets yet another key.
  const again = await kit.render(await ctxFor(kit, q, id), [{ element: 'slide-2', what: 'look' }]);
  assert.notEqual(again.files[1], out.files[1]);
});

test('a structure change redraws every slide; a custom design draws through the HTML renderer', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  const d = ok(await kit.tools.design!.run(await ctxFor(kit, q, id), { target: { element: 'slide-3' }, brief: 'a big bar chart of the round' }));
  assert.ok((d.setAside ?? []).length > 0);
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'duplicate', target: { element: 'slide-2' } }));
  const out = await kit.render(await ctxFor(kit, q, id), [{ element: 'post', what: 'structure' }]);
  assert.equal(out.files.length, 5);
  assert.deepEqual(calls.rendered.map((r) => r.slide).sort(), [1, 2, 3, 5]);
  assert.deepEqual(calls.html, [out.files[3]]);
  for (const [k, f] of out.files.entries()) assert.ok(!OBJECTS.includes(f), `slide ${k + 1} has a new key`);
});

test('write runs the writer with the request and keeps only the targeted line', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  const r = ok(await kit.tools.write!.run(await ctxFor(kit, q, id), { target: { path: 'slides/2/headline' }, brief: 'punchier' }));
  assert.equal(r.factsChanged, true);
  assert.match(calls.rewrites[0]!.instruction, /punchier/);
  const rec = await recipe(kit, q, id);
  assert.equal(rec.render.slides[1]!.headline!.map((s) => s.text).join(''), 'Data centers get the money');
  assert.equal(rec.draft!.slides[0]!.body!.text, 'Crusoe will build in Texas first.', 'the body was not targeted');
  const cap = ok(await kit.tools.write!.run(await ctxFor(kit, q, id), { target: { element: 'caption' }, brief: 'shorter' }));
  assert.deepEqual(cap.touched, [{ element: 'caption', what: 'words' }]);
  assert.match((await recipe(kit, q, id)).caption, /Source: TechCrunch/);
});

test('facts: quotation marks and numbers not in the brief are hard; fact-checker flags map to slides', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs({ flags: [{ part: 'slide', number: 2, quoted: 'Texas', why: '"Texas" is not what the brief says' }] }).deps);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/3/title', value: '$4.2B' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/headline', value: 'They call it "the biggest bet ever"' }));
  const r = await kit.factCheck(await ctxFor(kit, q, id), [{ element: 'slide-2' }, { element: 'slide-3' }]);
  assert.ok(r.hard.some((h) => /4\.2/.test(h)));
  assert.ok(r.hard.some((h) => /quotation marks/.test(h)));
  assert.ok(r.hard.some((h) => /Slide 2: "Texas"/.test(h)));
  const clean = await createCarouselsKit(stubs().deps).factCheck(await ctxFor(kit, q, id), [{ element: 'caption' }]);
  assert.deepEqual(clean.hard, []);
});

test('type checks: house rules are soft, Instagram limits and broken renders are hard', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs({ renderProblems: ['image failed to load: https://img.test/x.jpg'] }).deps);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/headline', value: 'A headline that runs well past the forty-five character house limit' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/photoCredit', value: null }));
  let c = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(c.soft.some((s) => /Headline 15–45/.test(s.rule)));
  assert.ok(c.hard.some((h) => /photo has no credit/.test(h)));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption', value: 'x'.repeat(2200) }));
  await kit.render(await ctxFor(kit, q, id), [{ element: 'slide-2', what: 'words' }]);
  c = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(c.hard.some((h) => /Instagram takes 2200/.test(h)));
  assert.ok(c.hard.some((h) => /Render: .*failed to load/.test(h)));
});

test('swap_item starts a pinned run for another story; the post is unchanged', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  const before = await recipe(kit, q, id);
  const r = ok(await kit.tools.swap_item!.run(await ctxFor(kit, q, id), { target: { element: 'post' }, topic: 'meta paris' }));
  assert.deepEqual(calls.runs, ['story-3']);
  // The post's fields are unchanged, but the whole post counts as touched so render redraws it and look/report can pass.
  assert.deepEqual(r.touched, [{ element: 'post', what: 'structure' }]);
  assert.deepEqual(await recipe(kit, q, id), before);
  ok(await kit.tools.swap_item!.run(await ctxFor(kit, q, id), { target: { element: 'post' }, url: 'https://x.test/story' }));
  assert.deepEqual(calls.runs, ['story-3', 'seed-1']);
  const items = ok(await kit.tools.browse!.run(await ctxFor(kit, q, id), { pool: 'items' }));
  assert.equal((items.data as unknown[]).length, 2);
  const photos = ok(await kit.tools.browse!.run(await ctxFor(kit, q, id), { pool: 'photos' }));
  assert.deepEqual((photos.data as Array<{ url: string }>).map((p) => p.url), ['https://img.test/article-2.jpg']);
});

test('generate and writes are refused outside review', async () => {
  const { q, id } = await seed('published');
  const kit = createCarouselsKit(stubs().deps);
  const ctx = await ctxFor(kit, q, id);
  const g = await kit.tools.generate!.run(ctx, { target: { element: 'slide-1' }, kind: 'image', brief: 'x' });
  assert.equal(g.ok, false, 'a made image is refused on a post out of review');
  const s = await kit.tools.set!.run(ctx, { path: 'post/canvas', value: 'white' });
  assert.equal(s.ok, false);
});

// ── edit_html on slides (agentic revision loop, Task 6) ──────────────────────────────────────────────────────────

const htmlKit = async (kit: RevisionKit) => {
  await kit.ready?.();
  assert.ok(kit.html, 'the kit has an HTML store');
  return kit.html!;
};

test('htmlOf returns the template slide\'s HTML', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const store = await htmlKit(kit);
  assert.deepEqual(store.elements((await kit.load(q, { postId: id }))!), ['slide-1', 'slide-2', 'slide-3', 'slide-4']);
  const cur = htmlRead(await store.htmlOf(await ctxFor(kit, q, id), 'slide-2'));
  assert.equal(cur.language, 'html');
  assert.deepEqual(cur.placeholders, []);
  assert.match(cur.html, /^<div class="fit-frame" data-slide="2"/);
  assert.match(cur.html, /The money goes to data centers/);
  assert.match(cur.html, /https:\/\/img\.test\/scene\.jpg/, 'photos stay inline');
});

test('edit_html saves under customDesign and render draws it with renderHtml', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  await htmlKit(kit);
  const html = '<div class="x">The money goes to data centers</div>';
  const r = ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, html }));
  assert.deepEqual(r.touched, [{ element: 'slide-2', what: 'look' }]);
  const rec = await recipe(kit, q, id);
  const d = (rec.render.slides[1] as unknown as { customDesign: { html: string; brief: string; handEdited: boolean } }).customDesign;
  assert.equal(d.html, html);
  assert.equal(d.brief, 'edit_html');
  assert.equal(d.handEdited, true);
  // The stored HTML is what comes back next time.
  assert.equal((htmlRead(await kit.html!.htmlOf(await ctxFor(kit, q, id), 'slide-2'))).html, html);
  const out = await kit.render(await ctxFor(kit, q, id), [{ element: 'slide-2', what: 'look' }]);
  assert.deepEqual(calls.html, [out.files[1]]);
  assert.deepEqual(calls.rendered, []);
});

test('a brief goes to the kit\'s design call with the current HTML', async () => {
  const { q, id } = await seed();
  const { deps } = stubs();
  const seen: Array<{ brief: string; slide: unknown }> = [];
  const kit = createCarouselsKit({ ...deps, design: async (input, m) => (seen.push({ brief: input.brief, slide: input.slide }), m.spend(0.04), { html: '<div>Crusoe will build in Texas first.</div>' }) });
  await htmlKit(kit);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, brief: 'bigger text' }));
  assert.match(seen[0]!.brief, /bigger text/);
  assert.match((seen[0]!.slide as { currentHtml: string }).currentHtml, /The money goes to data centers/);
});

test('a fresh brief gets the slide\'s own fields and its neighbours', async () => {
  const { q, id } = await seed();
  const { deps } = stubs();
  const seen: Array<{ slide: Record<string, unknown>; neighbours: unknown[] }> = [];
  const kit = createCarouselsKit({ ...deps, design: async (input, m) => (seen.push({ slide: input.slide as Record<string, unknown>, neighbours: input.neighbours }), m.spend(0.04), { html: '<div>New</div>' }) });
  await htmlKit(kit);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, brief: 'redo it', fresh: true }));
  assert.ok(!('currentHtml' in seen[0]!.slide));
  assert.equal(seen[0]!.slide.photoUrl, (await recipe(kit, q, id)).render.slides[1]!.photoUrl);
  assert.ok(Object.keys(seen[0]!.slide).length > 1, 'the slide\'s fields are given');
  assert.equal(seen[0]!.neighbours.length, 2);
});

test('a new photo credit replaces the old one inside a hand-edited slide', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  await htmlKit(kit);
  const was = ((await recipe(kit, q, id)).render.slides[1] as unknown as { photoCredit?: string }).photoCredit ?? 'OLD CREDIT';
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, html: `<div><img src="https://img.test/scene.jpg"><small>${was}</small></div>` }));
  ok(await kit.tools.find!.run(await ctxFor(kit, q, id, [{ id: 'a1', kind: 'image', url: 'https://up.test/me.jpg', name: 'team photo' }]), { target: { element: 'slide-2' }, attachment_id: 'a1' }));
  const s = (await recipe(kit, q, id)).render.slides[1] as unknown as { photoCredit: string; customDesign: { html: string } };
  assert.equal(s.photoCredit, 'SUPPLIED · TEAM PHOTO');
  assert.notEqual(s.photoCredit, was);
  assert.ok(s.customDesign.html.includes(s.photoCredit), s.customDesign.html);
  assert.ok(!s.customDesign.html.includes(was), 'the old credit is gone');
});

test('find on a hand-edited slide swaps the URL in its HTML', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  await htmlKit(kit);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, html: '<div><img src="https://img.test/scene.jpg"><p>Words</p></div>' }));
  ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' } }));
  const s = (await recipe(kit, q, id)).render.slides[1] as unknown as { photoUrl: string; customDesign: { html: string; handEdited: boolean } };
  assert.equal(s.photoUrl, 'https://img.test/new.jpg');
  assert.equal(s.customDesign.html, '<div><img src="https://img.test/new.jpg"><p>Words</p></div>');
  assert.equal(s.customDesign.handEdited, true);
});

test('headline set on hand-edited slide refused', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const store = await htmlKit(kit);
  assert.deepEqual([...store.handEdited((await kit.load(q, { postId: id }))!)], []);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, html: '<div>Hand made</div>' }));
  assert.deepEqual([...store.handEdited((await kit.load(q, { postId: id }))!)], ['slide-2']);
  // What the agent asks the store before running set, write or design.
  assert.equal(store.stillOpen('slides/2/headline', 'New headline'), false);
  assert.equal(store.stillOpen('slides/2/body', 'New body'), false);
  assert.equal(store.stillOpen('slides/2/customDesign', JSON.stringify({ html: '<div>x</div>' })), false);
  assert.equal(store.stillOpen('slides/2/customDesign', null), true);
  assert.equal(store.stillOpen('slides/2/photo', undefined), true);
  assert.equal(store.stillOpen('slides/2/altText', 'x'), true);
  assert.equal(store.stillOpen('caption', 'x'), true);
  assert.equal(store.elementOf((await kit.load(q, { postId: id }))!, { path: 'slides/2/headline' }, 'set'), 'slide-2');
});

test('clearing customDesign hands the slide back to the template; undo restores the template', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const store = await htmlKit(kit);
  const snap = await kit.snapshot(q, { postId: id });
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, html: '<div>Hand made</div>' }));
  await kit.restore(q, { postId: id }, snap);
  assert.deepEqual([...store.handEdited((await kit.load(q, { postId: id }))!)], []);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, html: '<div>Hand made</div>' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/2/customDesign', value: null }));
  assert.deepEqual([...store.handEdited((await kit.load(q, { postId: id }))!)], []);
});

test('a canvas change declares the template styling for that canvas as a follow-on on each slide it changed', async () => {
  const { q, id } = await seed();
  const kit = createCarouselsKit(stubs().deps);
  const before = await recipe(kit, q, id);
  const r = ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'post/canvas', value: 'orange' }));
  const changed = before.render.slides.map((s, i) => ((s.canvas ?? 'black') === 'orange' ? null : `slide-${i + 1}`)).filter(Boolean);
  const theme = (r.follows ?? []).filter((f) => /canvas/.test(f.why));
  assert.ok(changed.length > 0);
  assert.deepEqual(theme.map((f) => f.element), changed);
  assert.ok(theme.every((f) => f.what === 'look' && f.why.startsWith("the template's styling for the orange canvas (")));
});
