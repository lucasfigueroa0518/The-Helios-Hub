/**
 * Revisions that do anything: the Last Few Days kit on PGlite (CONTRACT §11 "Each kit"), with the hub schemas plus
 * db/revisions_kit_slides_a.sql. Offline: the renderer, the article read, the fact check, the news writer, the
 * caption writer, the photo rung, the AI cover, the design call and the story pool are stubs. One small post
 * (three stories).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { composeCaption, creditsFor } from '@/lib/lfd/post';
import { readyFromSaved } from '@/lib/memes/lfd-sim/post';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import { htmlRead, type Attachment, type KitCtx, type RevisionKit, type ToolResult } from '@/lib/revisions/kit';
import { createLastFewDaysKit, LFD_GUIDE, type LfdRecipe } from '@/lib/revisions/kits/last-few-days';
import type { Query } from '@/lib/social/store/pg';

import { OBJECTS, SLUG, seed, stories, stubs } from './fixtures/revisions/kits/last-few-days';

const refs = (id: string) => ({ lfdPostId: id });
async function ctxFor(kit: RevisionKit, q: Query, id: string, attachments: Attachment[] = []): Promise<KitCtx> {
  const post = await kit.load(q, refs(id));
  assert.ok(post);
  return { q, refs: refs(id), post, meter: createCostMeter(5), attachments, now: () => new Date('2026-12-10T12:00:00Z') };
}
const recipe = async (kit: RevisionKit, q: Query, id: string) => (await kit.load(q, refs(id)))!.recipe as LfdRecipe;
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : r.note);
  return r as Extract<ToolResult, { ok: true }>;
};

test('every Last Few Days leaf has a tool in the kit; the guide never says trial reels', () => {
  const kit = createLastFewDaysKit(stubs().deps);
  for (const leaf of TYPE_LEAVES.last_few_days) {
    const tools = LEAF_TOOLS[leaf] ?? [];
    assert.ok(tools.some((t) => kit.tools[t]), `leaf ${leaf} has none of ${tools.join(', ')}`);
  }
  for (const part of Object.values(LFD_GUIDE)) assert.doesNotMatch(part, /trial reels/i);
});

test('the view reaches every story field, the cover, the follow line, the caption and the lock', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const post = (await kit.load(q, refs(id)))!;
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  for (const p of ['stories/1/setup', 'stories/2/headline', 'stories/3/highlight', 'stories/1/names', 'stories/1/body', 'stories/2/outlet', 'stories/2/url', 'stories/1/photo/src', 'stories/1/photo/credit', 'stories/2/photo/kind', 'stories/1/photo/focus/x', 'stories/1/video', 'cover/mode', 'cover/hook/text', 'cover/image/url', 'cover/meme/url', 'cover/photos/1/focus/x', 'slides/2/canvas', 'post/canvas', 'follow/line', 'caption', 'caption/hashtags', 'caption/locked'])
    assert.ok(paths.includes(p), p);
  assert.equal((post.recipe as LfdRecipe).captionLocked, false);
});

test('set on a story changes its words, recolours names by code, and rebuilds a template caption', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const before = await recipe(kit, q, id);
  const r = ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'stories/2/headline', value: 'OpenAI opens a big London office with Google nearby' }));
  assert.ok(r.touched.some((t) => t.element === 'story-2'));
  const after = await recipe(kit, q, id);
  assert.equal(after.stories[1]!.headline, 'OpenAI opens a big London office with Google nearby');
  assert.ok(after.stories[1]!.names.includes('OpenAI'));
  assert.equal(after.render.slides[2]!.lfdStory!.headline, 'OpenAI opens a big London office with Google nearby');
  assert.deepEqual(after.stories[0], before.stories[0], 'other stories untouched');
  assert.deepEqual(after.stories[2], before.stories[2]);
  assert.equal(after.caption, composeCaption(after.stories.map(readyFromSaved), null).caption);
});

test('G2: a caption edit locks it; later story edits keep its words and follow only the credits', async () => {
  const { q, id } = await seed({ caption: 'model' });
  const kit = createLastFewDaysKit(stubs().deps);
  const mine = `My own caption about the week.\n\n${creditsFor(stories().map(readyFromSaved))}`;
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption', value: mine }));
  let rec = await recipe(kit, q, id);
  assert.equal(rec.captionLocked, true);
  // A words change would rebuild an unlocked model caption into the template; a locked one stays.
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'stories/1/body', value: 'It is much faster than before' }));
  rec = await recipe(kit, q, id);
  assert.equal(rec.caption, mine);
  // A photo change updates only the credits tail.
  ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'story-3' } }));
  rec = await recipe(kit, q, id);
  assert.match(rec.caption, /^My own caption about the week\./);
  assert.match(rec.caption, /A\. Person \/ Wikimedia Commons/);
  assert.doesNotMatch(rec.caption, /Jane Doe/);
  // Unlocking lets code rebuild it.
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption/locked', value: false }));
  rec = await recipe(kit, q, id);
  assert.equal(rec.captionLocked, false);
  assert.equal(rec.caption, composeCaption(rec.stories.map(readyFromSaved), null).caption);
});

test('G2 without the column: a caption edit is refused with a note, nothing written', async () => {
  const { q, id } = await seed({ noLockColumn: true });
  const kit = createLastFewDaysKit(stubs().deps);
  const before = await recipe(kit, q, id);
  assert.equal(before.captionLocked, null);
  const r = await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption', value: 'Mine' });
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.note, /revisions_kit_slides_a\.sql/);
  assert.deepEqual(await recipe(kit, q, id), before);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'post/canvas', value: 'green' }));
});

test('hashtags are allowed but noted (D16), and they lock the caption', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const r = ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption/hashtags', value: '#ai #news' }));
  assert.ok((r.setAside ?? []).some((s) => /hashtags/.test(s.rule)));
  const rec = await recipe(kit, q, id);
  assert.equal(rec.captionLocked, true);
  assert.ok(rec.caption.endsWith(creditsFor(rec.stories.map(readyFromSaved))), 'credits stay last');
  assert.match(rec.caption, /#ai #news/);
});

test('snapshot, change, restore gives the original exactly', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const snap = await kit.snapshot(q, refs(id));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption', value: 'Mine' }));
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'move', target: { element: 'story-3' }, to: 1 }));
  assert.notDeepEqual(await recipe(kit, q, id), snap.recipe);
  await kit.restore(q, refs(id), snap);
  assert.deepEqual(await recipe(kit, q, id), snap.recipe);
});

test('arrange moves stories with their slides, reorders the mosaic, and an added slot is hard until filled', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'move', target: { element: 'story-3' }, to: 1 }));
  let rec = await recipe(kit, q, id);
  assert.deepEqual(rec.stories.map((s) => s.key), ['k3', 'k1', 'k2']);
  assert.equal(rec.render.slides[1]!.lfdStory!.headline, 'Nvidia posts record revenue');
  assert.equal(rec.render.slides[0]!.lfdCover!.photos![0]!.url, 'https://img.test/three.jpg');
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'add', target: {}, to: 2 }));
  rec = await recipe(kit, q, id);
  assert.equal(rec.stories.length, 4);
  assert.equal(rec.render.slides.length, 6);
  let c = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(c.hard.some((h) => /Story 2 is an empty slot/.test(h)));
  ok(await kit.tools.swap_item!.run(await ctxFor(kit, q, id), { target: { element: 'story-2' } }));
  rec = await recipe(kit, q, id);
  assert.equal(rec.stories[1]!.key, 'p1');
  assert.equal(rec.stories[1]!.headline, 'Fresh words for the story');
  assert.equal(rec.stories[1]!.photo.src, 'https://img.test/new.jpg');
  c = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(!c.hard.some((h) => /empty slot/.test(h)));
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'remove', target: { element: 'story-1' } }));
  assert.deepEqual((await recipe(kit, q, id)).stories.map((s) => s.key), ['p1', 'k1', 'k2']);
});

test('find: a supplied link records credit and licence; the photo rung skips post, last-post and ledger photos', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createLastFewDaysKit(deps);
  await kit.ready(); // a lazy kit is priced only once built (item 9)
  assert.equal(kit.tools.find!.estimateUsd({ target: { element: 'story-1' }, url: 'https://pics.test/a.jpg' }, null as never), 0);
  ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'story-1' }, url: 'https://pics.test/a.jpg' }));
  let s = (await recipe(kit, q, id)).stories[0]!;
  assert.equal(s.photo.src, 'https://pics.test/a.jpg');
  assert.equal(s.photo.credit, 'SOURCE · PICS.TEST');
  assert.match(s.photoSupplied?.licence ?? '', /^supplied by the reviewer/);
  assert.equal(calls.finds.length, 0);
  const r = ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'story-2' }, query: 'a London street' }));
  assert.equal(r.spentUsd, 0, 'the photo route is free');
  assert.equal(calls.finds.length, 0, 'find calls the photo route, never the old rung');
  for (const u of ['https://img.test/three.jpg', 'https://img.test/last-post.jpg', 'https://img.test/recent.jpg', 'https://pics.test/a.jpg']) assert.ok(calls.routes[0]!.exclude.includes(u), u);
  assert.equal(calls.routes[0]!.query, 'a London street');
  s = (await recipe(kit, q, id)).stories[1]!;
  assert.equal(s.photo.src, 'https://img.test/new.jpg');
});

test('G3 render: touched story slides and the cover mosaic redraw to NEW versioned keys; nothing else', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createLastFewDaysKit(deps);
  const r = ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'story-2' } }));
  assert.ok(r.touched.some((t) => t.element === 'cover'), 'the mosaic tile changed');
  const out = await kit.render(await ctxFor(kit, q, id), r.touched);
  assert.deepEqual(calls.rendered.sort(), [1, 3]);
  assert.equal(out.files[1], OBJECTS[1]);
  assert.equal(out.files[3], OBJECTS[3]);
  for (const k of [0, 2]) {
    assert.notEqual(out.files[k], OBJECTS[k], `slide ${k + 1} has a new key`);
    assert.match(out.files[k]!, new RegExp(`^lfd/${SLUG}/slide-0${k + 1}\\.rev\\w+\\.jpg$`));
  }
  assert.equal(out.images.length, 2);
  assert.deepEqual((await recipe(kit, q, id)).slide_objects, out.files);
  const again = await kit.render(await ctxFor(kit, q, id), [{ element: 'story-2', what: 'words' }]);
  assert.notEqual(again.files[2], out.files[2]);
});

test('generate makes the AI cover under a new key; design draws through the HTML renderer', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createLastFewDaysKit(deps);
  const g = ok(await kit.tools.generate!.run(await ctxFor(kit, q, id), { target: { element: 'cover' }, kind: 'image', brief: 'a glowing chip' }));
  assert.ok(g.spentUsd > 0);
  assert.match(calls.covers[0]!, new RegExp(`^lfd/${SLUG}/cover-ai\\.rev\\w+\\.jpg$`));
  const rec = await recipe(kit, q, id);
  assert.equal(rec.render.slides[0]!.lfdCover!.image!.url, `storage:${calls.covers[0]}`);
  assert.ok(rec.render.slides[0]!.lfdCover!.hook);
  const bad = await kit.tools.generate!.run(await ctxFor(kit, q, id), { target: { element: 'story-1' }, kind: 'image', brief: 'x' });
  assert.equal(bad.ok, false);
  const v = await kit.tools.generate!.run(await ctxFor(kit, q, id), { target: { element: 'cover' }, kind: 'clip', brief: 'x' });
  assert.equal(v.ok === false && v.error, 'not_for_this_type');

  ok(await kit.tools.design!.run(await ctxFor(kit, q, id), { target: { element: 'follow' }, brief: 'a bold follow card' }));
  const out = await kit.render(await ctxFor(kit, q, id), [{ element: 'follow', what: 'look' }]);
  assert.deepEqual(calls.html, [out.files[4]]);
  assert.notEqual(out.files[4], OBJECTS[4]);
});

test('write rewrites one story with the request; caption write locks the caption', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createLastFewDaysKit(deps);
  const r = ok(await kit.tools.write!.run(await ctxFor(kit, q, id), { target: { path: 'stories/2/headline' }, brief: 'name the city' }));
  assert.equal(r.factsChanged, true);
  assert.match(calls.rewrites[0]!, /name the city/);
  let rec = await recipe(kit, q, id);
  assert.equal(rec.stories[1]!.headline, 'Fresh words for the story');
  assert.equal(rec.stories[1]!.body, 'The office will hire 200 people', 'only the headline was targeted');
  ok(await kit.tools.write!.run(await ctxFor(kit, q, id), { target: { element: 'caption' }, brief: 'warmer' }));
  rec = await recipe(kit, q, id);
  assert.equal(rec.captionLocked, true);
  assert.match(rec.caption, /Haiku got faster/);
});

test('facts: a story the check rejects is hard; untouched stories are not re-checked', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs({ grounded: false });
  const kit = createLastFewDaysKit(deps);
  const r = await kit.factCheck(await ctxFor(kit, q, id), [{ element: 'story-2' }]);
  assert.deepEqual(calls.checks, ['k2']);
  assert.ok(r.hard.some((h) => /^Story 2:/.test(h)));
  const good = await createLastFewDaysKit(stubs().deps).factCheck(await ctxFor(kit, q, id), [{ element: 'story-1' }]);
  assert.deepEqual(good.hard, []);
});

test('type checks: house rules soft, Instagram limits and missing credits hard', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'stories/2/setup', value: 'Another setup' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'stories/3/setup', value: 'A third setup' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'stories/1/photo/credit', value: '' }));
  let c = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(c.soft.some((s) => /At most 2 setups/.test(s.rule)));
  assert.ok(c.soft.some((s) => /5–6 stories/.test(s.rule)));
  assert.ok(c.hard.some((h) => /Story 1's photo has no credit/.test(h)));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'caption', value: 'y'.repeat(2300) }));
  c = await kit.typeChecks(await ctxFor(kit, q, id));
  assert.ok(c.hard.some((h) => /Instagram takes 2200/.test(h)));
});

test('writes are refused outside review; tools not for this type say so', async () => {
  const { q, id } = await seed({ status: 'published' });
  const kit = createLastFewDaysKit(stubs().deps);
  const ctx = await ctxFor(kit, q, id);
  assert.equal((await kit.tools.set!.run(ctx, { path: 'post/canvas', value: 'white' })).ok, false);
  const t = await kit.tools.voice!.run(ctx, { target: {}, op: 'redo' } as never);
  assert.equal(t.ok === false && t.error, 'not_for_this_type');
});

test('arrange cover with a story target and kind mosaic sets the mosaic (not that story\'s meme)', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  ok(await kit.tools.arrange!.run(await ctxFor(kit, q, id), { op: 'cover', target: { element: 'story-1' }, kind: 'mosaic' }));
  const cover = (await recipe(kit, q, id)).render.slides[0]!.lfdCover!;
  assert.equal(cover.meme, undefined);
  assert.equal(cover.image, undefined);
});

test('swap_item topic matches on most words: a natural topic finds its story; an unrelated one is refused', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  ok(await kit.tools.swap_item!.run(await ctxFor(kit, q, id), { target: { element: 'story-2' }, topic: 'Google Gemini schools news' }));
  assert.equal((await recipe(kit, q, id)).stories[1]!.key, 'p1');
  const none = await kit.tools.swap_item!.run(await ctxFor(kit, q, id), { target: { element: 'story-3' }, topic: 'Microsoft funding news' });
  assert.equal(none.ok, false);
  assert.equal((await recipe(kit, q, id)).stories[2]!.key, 'k3');
});

// ── edit_html on slides (agentic revision loop, Task 6) ──────────────────────────────────────────────────────────

const htmlKit = async (kit: RevisionKit) => {
  await kit.ready?.();
  assert.ok(kit.html, 'the kit has an HTML store');
  return kit.html!;
};

test('htmlOf returns the template slide\'s HTML, with the cover, stories and follow as elements', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const store = await htmlKit(kit);
  assert.deepEqual(store.elements((await kit.load(q, refs(id)))!), ['cover', 'story-1', 'story-2', 'story-3', 'follow']);
  const cur = htmlRead(await store.htmlOf(await ctxFor(kit, q, id), 'story-2'));
  assert.deepEqual(cur.placeholders, []);
  assert.match(cur.html, /^<div class="fit-frame" data-slide="3"/);
  assert.match(cur.html, /OpenAI opens a London office/);
});

test('edit_html saves under customDesign and render draws it with renderHtml', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createLastFewDaysKit(deps);
  await htmlKit(kit);
  const html = '<div>OpenAI opens a London office</div>';
  const r = ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'story-2' }, html }));
  assert.deepEqual(r.touched, [{ element: 'story-2', what: 'look' }]);
  const d = (await recipe(kit, q, id)).render.slides[2] as unknown as { customDesign: { html: string; brief: string; handEdited: boolean } };
  assert.deepEqual({ html: d.customDesign.html, brief: d.customDesign.brief, handEdited: d.customDesign.handEdited }, { html, brief: 'edit_html', handEdited: true });
  const out = await kit.render(await ctxFor(kit, q, id), [{ element: 'story-2', what: 'look' }]);
  assert.deepEqual(calls.html, [out.files[2]]);
  assert.deepEqual(calls.rendered, []);
});

test('a new story photo on a hand-edited slide swaps the URL in its HTML', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  await htmlKit(kit);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'story-1' }, html: '<div><img src="https://img.test/one.jpg"><p>Words</p></div>' }));
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'stories/1/photo/src', value: 'https://img.test/newer.jpg' }));
  const s = (await recipe(kit, q, id)).render.slides[1] as unknown as { photoUrl: string; customDesign: { html: string; handEdited: boolean } };
  assert.equal(s.photoUrl, 'https://img.test/newer.jpg');
  assert.equal(s.customDesign.html, '<div><img src="https://img.test/newer.jpg"><p>Words</p></div>');
  assert.equal(s.customDesign.handEdited, true);
});

test('headline set on hand-edited slide refused; photo and clearing stay open', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const store = await htmlKit(kit);
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'story-2' }, html: '<div>Hand made</div>' }));
  const post = (await kit.load(q, refs(id)))!;
  assert.deepEqual([...store.handEdited(post)], ['story-2']);
  assert.equal(store.elementOf(post, { path: 'stories/2/headline' }, 'set'), 'story-2');
  assert.equal(store.stillOpen('stories/2/headline', 'New'), false);
  assert.equal(store.stillOpen('stories/2/body', 'New'), false);
  assert.equal(store.stillOpen('stories/2/photo', undefined), true);
  assert.equal(store.stillOpen('stories/2/photo/src', 'https://x.test/a.jpg'), true);
  assert.equal(store.stillOpen('slides/3/customDesign', null), true);
  assert.equal(store.stillOpen('slides/3/customDesign', '{"html":"<p>x</p>"}'), false);
  ok(await kit.tools.set!.run(await ctxFor(kit, q, id), { path: 'slides/3/customDesign', value: null }));
  assert.deepEqual([...store.handEdited((await kit.load(q, refs(id)))!)], []);
});

test('undo gives back the template, with nothing hand-edited', async () => {
  const { q, id } = await seed();
  const kit = createLastFewDaysKit(stubs().deps);
  const store = await htmlKit(kit);
  const snap = await kit.snapshot(q, refs(id));
  ok(await kit.tools.edit_html!.run(await ctxFor(kit, q, id), { target: { element: 'follow' }, html: '<div>Hand made</div>' }));
  await kit.restore(q, refs(id), snap);
  assert.deepEqual([...store.handEdited((await kit.load(q, refs(id)))!)], []);
  assert.deepEqual(await recipe(kit, q, id), snap.recipe);
});
