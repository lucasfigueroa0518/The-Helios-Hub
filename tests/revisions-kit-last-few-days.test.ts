/**
 * Revisions that do anything: the Last Few Days kit on PGlite (CONTRACT §11 "Each kit"), with the hub schemas plus
 * db/revisions_kit_slides_a.sql. Offline: the renderer, the article read, the fact check, the news writer, the
 * caption writer, the photo rung, the AI cover, the design call and the story pool are stubs. One small post
 * (three stories).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildPost, composeCaption, creditsFor } from '@/lib/lfd/post';
import type { StoryCopy } from '@/lib/lfd/types';
import { readyFromSaved, type SavedStory } from '@/lib/memes/lfd-sim/post';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { Attachment, KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createLastFewDaysKit, LFD_GUIDE, type LfdKitDeps, type LfdRecipe } from '@/lib/revisions/kits/last-few-days';
import type { Query } from '@/lib/social/store/pg';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const SLUG = 'lfd-2026-12-10';
const OBJECTS = [1, 2, 3, 4, 5].map((i) => `lfd/${SLUG}/slide-0${i}.jpg`);

function stories(): SavedStory[] {
  const base = { lane: 'major' as const, origin: 'feed' as const, major: 90, net: null, lead: null };
  return [
    { ...base, key: 'k1', url: 'https://a.test/1', outlet: 'The Verge', setup: 'Big week:', headline: 'Anthropic ships Claude Haiku 5.5', highlight: 'Haiku 5.5', names: ['Anthropic'], body: 'It is faster and cheaper than before', photo: { src: 'https://img.test/one.jpg', credit: 'Anthropic', kind: 'scene', focus: { x: 0.5, y: 0.5 } }, photoSource: 'lead' },
    { ...base, key: 'k2', url: 'https://a.test/2', outlet: 'Wired', setup: '', headline: 'OpenAI opens a London office', highlight: '', names: ['OpenAI'], body: 'The office will hire 200 people', photo: { src: 'https://img.test/logo.png', credit: 'OpenAI', kind: 'logo' }, photoSource: 'finder' },
    { ...base, key: 'k3', url: 'https://a.test/3', outlet: 'Reuters', setup: '', headline: 'Nvidia posts record revenue', highlight: '', names: ['Nvidia'], body: 'Data center sales doubled', photo: { src: 'https://img.test/three.jpg', credit: 'Jane Doe / CC BY', kind: 'person' }, photoSource: 'finder' },
  ];
}

const slidesSql = () => readFileSync(path.join(process.cwd(), 'db', 'revisions_kit_slides_a.sql'), 'utf8');

async function seed(o: { status?: string; caption?: 'template' | 'model'; noLockColumn?: boolean } = {}) {
  const { pg, query } = await openHubTestDb();
  if (!o.noLockColumn) {
    await pg.exec(slidesSql());
    await pg.exec(slidesSql()); // idempotent
  }
  const q = query as unknown as Query;
  const st = stories();
  const ready = st.map(readyFromSaved);
  const render = buildPost(ready, new Date('2026-12-10T12:00:00Z'));
  const caption = o.caption === 'model'
    ? ['Swipe to catch up on the week', 'Haiku got faster. OpenAI is hiring in London.', creditsFor(ready)].join('\n\n')
    : composeCaption(ready, null).caption;
  render.caption = caption;
  const { rows } = await q(
    `INSERT INTO lfd.posts (slug, ny_date, status, idea_ids, stories, render, caption, slide_objects, fit_problems, short)
     VALUES ($1, '2026-12-10', $2, $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, '[]'::jsonb, true) RETURNING id::text AS id`,
    [SLUG, o.status ?? 'review', st.map((s) => s.key), JSON.stringify(st), JSON.stringify(render), caption, JSON.stringify(OBJECTS)],
  );
  await q(
    `INSERT INTO lfd.posts (slug, ny_date, status, idea_ids, stories, render, caption) VALUES ('lfd-2026-12-06', '2026-12-06', 'published', '{}', $1::jsonb, '{}'::jsonb, 'c')`,
    [JSON.stringify([{ headline: 'old', body: 'old', photo: { src: 'https://img.test/last-post.jpg', credit: 'x', kind: 'scene' } }])],
  );
  return { q, id: rows[0]!.id as string };
}

function stubs(o: { grounded?: boolean } = {}) {
  const calls = { rendered: [] as number[], keys: [] as string[], html: [] as string[], finds: [] as Array<{ exclude: string[]; hint?: string }>, rewrites: [] as Array<string | undefined>, checks: [] as string[], covers: [] as string[] };
  let ids = 0;
  const deps: LfdKitDeps = {
    async renderSlides({ slides }) {
      calls.rendered.push(...slides.map((s) => s.slide));
      calls.keys.push(...slides.map((s) => s.key));
      return slides.map((s) => ({ slide: s.slide, file: s.key, fitProblems: [], renderProblems: [], png: null }));
    },
    async renderHtml(_html, key) {
      calls.html.push(key);
      return { file: key, png: null, problems: [] };
    },
    imageUrl: async (key) => `https://signed.test/${key}`,
    sourceText: async () => 'The full article text. '.repeat(40),
    async factCheck(copy, _s, m) {
      m.spend(0.001);
      calls.checks.push(copy.key);
      return o.grounded === false ? { ok: false, why: '"a claim": not in the source' } : { ok: true, why: '' };
    },
    async rewrite(input, m) {
      m.spend(0.05);
      calls.rewrites.push(input.instruction);
      return { key: input.pick.key, setup: '', headline: 'Fresh words for the story', highlight: 'Fresh words', names: [], body: 'The new body says the same facts', photo: { kind: '', query: '', subjects: [], alts: [] } } as StoryCopy;
    },
    async findPhoto(input, m) {
      m.spend(0.02);
      calls.finds.push({ exclude: [...input.exclude], ...(input.hint ? { hint: input.hint } : {}) });
      return { photo: { src: 'https://img.test/new.jpg', credit: 'Reuters / CC BY 4.0', kind: 'scene' }, trace: ['finder: stub'] };
    },
    async captionLines(_i, m) {
      m.spend(0.02);
      return { lines: { recaps: [{ emoji: '⚡', recap: 'Haiku got faster' }, { emoji: '🇬🇧', recap: 'OpenAI hires in London' }, { emoji: '📈', recap: 'Nvidia had a record quarter' }] } };
    },
    async aiCover(input, m) {
      m.spend(0.12);
      calls.covers.push(input.objectPath);
      return { object: input.objectPath };
    },
    async design(input, m) {
      m.spend(0.04);
      return { html: `<div>${input.brief}</div>` };
    },
    pool: async () => [
      { key: 'k1', headline: 'Anthropic ships Claude Haiku 5.5', url: 'https://a.test/1', outlet: 'The Verge', body: 'x' },
      { key: 'p1', headline: 'Google opens Gemini to schools', url: 'https://g.test/1', outlet: 'CNBC', body: 'Google said...'.repeat(50) },
      { key: 'p2', headline: 'Meta buys a robotics startup', url: 'https://m.test/1', outlet: 'Bloomberg', body: 'Meta said...'.repeat(50) },
    ],
    readLink: async (url) => ({ key: 'link1', headline: 'A story from a link', outlet: 'link.test', body: 'Body text. '.repeat(80), url }),
    ledger: async () => ({ urls: new Set(['https://img.test/recent.jpg']) }) as never,
    unschedule: async () => ({ ok: true, note: 'unscheduled' }),
    newId: () => `id${++ids}`,
  };
  return { deps, calls };
}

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
  assert.match(rec.caption, /Reuters \/ CC BY 4\.0/);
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
  assert.ok(r.spentUsd > 0);
  for (const u of ['https://img.test/three.jpg', 'https://img.test/last-post.jpg', 'https://img.test/recent.jpg', 'https://pics.test/a.jpg']) assert.ok(calls.finds[0]!.exclude.includes(u), u);
  assert.equal(calls.finds[0]!.hint, 'a London street');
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
