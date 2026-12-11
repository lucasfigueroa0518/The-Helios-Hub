/**
 * Revisions that do anything: the Carousels kit on PGlite (CONTRACT §11 "Each kit"). Offline: the renderer, the
 * Editor, the captioner, the fact-checker, the photo chain, the design call, the idea pool and the run queue are stubs.
 * One small carousel (cover, text slide, stat slide, follow slide).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { Attachment, KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { CAROUSELS_GUIDE, createCarouselsKit, type CarouselRecipe, type CarouselsKitDeps, type FoundPhoto } from '@/lib/revisions/kits/carousels';
import type { Post as RenderPost, SlideCopy } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const SLUG = 'post-2026-12-10-1';
const OBJECTS = [1, 2, 3, 4].map((i) => `posts/${SLUG}/slide-0${i}.jpg`);
const BLOCK = 'Photos: WIKIMEDIA COMMONS · CC BY-SA 4.0; OPENVERSE · CC0';

function render(): RenderPost {
  const slides: SlideCopy[] = [
    { position: 0, layoutVariant: 'cover', headline: [{ text: 'Crusoe raises ', role: 'narrative' }, { text: '$3.9B', role: 'hook' }], altText: 'Crusoe raises $3.9B', photoUrl: 'https://img.test/cover.jpg', photoCredit: 'WIKIMEDIA COMMONS · CC BY-SA 4.0', photoKind: 'subject' },
    { position: 1, layoutVariant: 'text', headline: [{ text: 'The money goes to data centers', role: 'narrative' }], body: [{ text: 'Crusoe will build in ', role: 'narrative' }, { text: 'Texas', role: 'pivot' }, { text: ' first.', role: 'narrative' }], altText: 'The money goes to data centers', photoUrl: 'https://img.test/scene.jpg', photoCredit: 'OPENVERSE · CC0', photoKind: 'scene', photoPlacement: 'below' },
    { position: 2, layoutVariant: 'stat', title: [{ text: '$3.9B', role: 'hook' }], numberNote: 'raised', headline: [{ text: 'The biggest round this year', role: 'narrative' }], altText: 'The biggest round this year', canvas: 'green' },
    { position: 3, layoutVariant: 'follow', altText: 'Follow Helios', storySpecificLine: 'Follow Helios for more AI funding news like this.' },
  ];
  return { format: 'carousel', storyType: 'tech', source: 'TechCrunch', sourceUrl: 'https://example.com/a', publishedAt: '2026-12-10', issueNumber: 0, slides, caption: 'Crusoe raised $3.9B.', attributionBlock: BLOCK } as RenderPost;
}

const DRAFT = {
  cover_options: [{ text: 'Crusoe raises $3.9B', facts: ['F1'] }, { text: 'Crusoe lands a $3.9B round', facts: ['F1'] }],
  chosen_cover: 1,
  follow_topic: 'AI funding news',
  slides: [
    { type: 'story', headline: { text: 'The money goes to data centers', facts: ['F2'] }, body: { text: 'Crusoe will build in Texas first.', facts: ['F2'] } },
    { type: 'stat', headline: { text: 'The biggest round this year', facts: ['F1'] }, body: null },
  ],
};
const BRIEF = {
  the_news: { text: 'Crusoe raised $3.9B to build data centers, starting in Texas.' },
  numbers: [{ value: '$3.9B' }],
  quotes: [{ text: 'We are building the cleanest compute on earth' }],
  article_photos: [{ url: 'https://img.test/article-2.jpg', credit: 'Crusoe', caption: 'A Crusoe site in Texas' }],
};

async function seed(status = 'review') {
  const { query } = await openHubTestDb();
  const q = query as unknown as Query;
  const r = render();
  const { rows } = await q(
    `INSERT INTO social.posts (slug, story_id, title, status, brief, draft, render, caption, origin, slide_objects)
     VALUES ($1, 'story-1', 'Crusoe raises $3.9B', $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, 'pipeline', $7::jsonb) RETURNING id::text AS id`,
    [SLUG, status, JSON.stringify(BRIEF), JSON.stringify(DRAFT), JSON.stringify(r), r.caption, JSON.stringify(OBJECTS)],
  );
  return { q, id: rows[0]!.id as string };
}

type Calls = { rendered: Array<{ slide: number; key: string }>; html: string[]; finds: Array<{ slide: number; exclude: string[]; hint?: string }>; rewrites: Array<{ slide: number; instruction: string }>; runs: string[]; factChecks: unknown[] };

function stubs(o: { photo?: FoundPhoto | null; flags?: Array<{ part: 'cover' | 'slide' | 'caption'; number: number | null; quoted: string; why: string }>; renderProblems?: string[] } = {}) {
  const calls: Calls = { rendered: [], html: [], finds: [], rewrites: [], runs: [], factChecks: [] };
  const deps: CarouselsKitDeps = {
    async renderSlides({ slides }) {
      calls.rendered.push(...slides);
      return slides.map((s) => ({ slide: s.slide, file: s.key, fitProblems: [], renderProblems: o.renderProblems ?? [], png: null }));
    },
    async renderHtml(html, key) {
      calls.html.push(key);
      return { file: key, png: null, problems: [] };
    },
    imageUrl: async (key) => `https://signed.test/${key}`,
    async factCheck(input, m) {
      m.spend(0.01);
      calls.factChecks.push(input.draft);
      return { ok: true, flags: o.flags ?? [], mainClaimFalse: false };
    },
    async findPhoto(input, m) {
      m.spend(0.02);
      calls.finds.push({ slide: input.slide, exclude: [...input.exclude], ...(input.hint ? { hint: input.hint } : {}) });
      return o.photo === undefined ? { url: 'https://img.test/new.jpg', credit: 'OPENVERSE · CC0', source: 'stock', width: 1600, height: 1000, qid: null, subject: null } : o.photo;
    },
    async rewrite(input, m) {
      m.spend(0.03);
      calls.rewrites.push({ slide: input.slide, instruction: input.instruction });
      return { headline: 'Data centers get the money', body: 'Texas comes first.' };
    },
    async rewriteCaption(_i, m) {
      m.spend(0.03);
      return { caption: 'Crusoe raised $3.9B for data centers.\n\nSource: TechCrunch' };
    },
    async design(input, m) {
      m.spend(0.04);
      return { html: `<div class="slide">${input.brief}</div>` };
    },
    ideas: async () => [
      { storyId: 'story-1', title: 'Crusoe raises $3.9B', url: null, score: 9, posted: true },
      { storyId: 'story-2', title: 'Nvidia ships a new chip', url: 'https://n.test', score: 8, posted: false },
      { storyId: 'story-3', title: 'Meta opens a lab in Paris', url: 'https://m.test', score: 7, posted: false },
    ],
    addSeed: async (_q, url) => ({ storyId: 'seed-1', title: `Seed for ${url}` }),
    async startRun(_q, storyId) {
      calls.runs.push(storyId);
      return 'run-1';
    },
    ledger: async () => ['https://img.test/recent.jpg'],
    unschedule: async () => ({ ok: true, note: 'unscheduled' }),
    newId: (() => {
      let n = 0;
      return () => `id${++n}`;
    })(),
  };
  return { deps, calls };
}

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

test('find runs the photo chain, never reusing post or ledger photos', async () => {
  const { q, id } = await seed();
  const { deps, calls } = stubs();
  const kit = createCarouselsKit(deps);
  const r = ok(await kit.tools.find!.run(await ctxFor(kit, q, id), { target: { element: 'slide-2' }, query: 'a data center at night' }));
  assert.ok(r.spentUsd > 0);
  assert.equal(calls.finds[0]!.hint, 'a data center at night');
  for (const u of ['https://img.test/cover.jpg', 'https://img.test/scene.jpg', 'https://img.test/recent.jpg']) assert.ok(calls.finds[0]!.exclude.includes(u));
  assert.equal((await recipe(kit, q, id)).render.slides[1]!.photoUrl, 'https://img.test/new.jpg');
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
  assert.deepEqual(r.touched, []);
  assert.deepEqual(await recipe(kit, q, id), before);
  ok(await kit.tools.swap_item!.run(await ctxFor(kit, q, id), { target: { element: 'post' }, url: 'https://x.test/story' }));
  assert.deepEqual(calls.runs, ['story-3', 'seed-1']);
  const items = ok(await kit.tools.browse!.run(await ctxFor(kit, q, id), { pool: 'items' }));
  assert.equal((items.data as unknown[]).length, 2);
  const photos = ok(await kit.tools.browse!.run(await ctxFor(kit, q, id), { pool: 'photos' }));
  assert.deepEqual((photos.data as Array<{ url: string }>).map((p) => p.url), ['https://img.test/article-2.jpg']);
});

test('tools not for carousels say so; writes are refused outside review', async () => {
  const { q, id } = await seed('published');
  const kit = createCarouselsKit(stubs().deps);
  const ctx = await ctxFor(kit, q, id);
  const g = await kit.tools.generate!.run(ctx, { target: { element: 'slide-1' }, kind: 'image', brief: 'x' });
  assert.equal(g.ok === false && g.error, 'not_for_this_type');
  const s = await kit.tools.set!.run(ctx, { path: 'post/canvas', value: 'white' });
  assert.equal(s.ok, false);
});
