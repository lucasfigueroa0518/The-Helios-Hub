/**
 * Revisions that do anything: the AI Events kit on PGlite with the real schema files plus
 * db/revisions_kit_slides_b.sql. Offline: the renderer, storage, the listing reads, the pool and the design model
 * are stubs. One small ranked Miami post (four picks).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildAiEventsCityPost } from '@/lib/ai-events/post';
import type { CityPicks, PickedEvent } from '@/lib/ai-events/types';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createAiEventsKit, type AiEventsKitDeps } from '@/lib/revisions/kits/ai-events';
import type { AeRecipe } from '@/lib/revisions/kits/ai-events/recipe';
import { STALE_NOTE } from '@/lib/revisions/toolbox';
import type { Query } from '@/lib/social/store/pg';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const POST = '72000000-0000-4000-8000-000000000001';
const REFS = { aiEventsPostId: POST };
const WEEK = '2026-W50'; // Dec 7–13, 2026

const ev = (n: number, o: Partial<PickedEvent> = {}): PickedEvent => ({
  id: `ev-${n}`,
  title: `Miami AI Builders Night ${n}`,
  start: `2026-12-${String(8 + (n % 4)).padStart(2, '0')}T23:30:00.000Z`,
  end: null,
  timezone: null,
  metro: 'miami',
  organizer: `Founders Club ${n}`,
  venue: `Venue ${n}`,
  city: 'Miami',
  price: { free: true, minCents: null, maxCents: null, currency: null },
  access: 'open',
  soldOut: false,
  waitlist: false,
  going: null,
  rsvpUrl: `https://lu.ma/ev-${n}`,
  image: `https://images.test/poster-${n}.jpg`,
  ...o,
});
const PICKS = [1, 2, 3, 4].map((n) => ev(n));
const POOL = [5, 6, 7].map((n) => ev(n, { title: n === 6 ? 'Vector Database Hack Night' : `Miami AI Builders Night ${n}` }));
const ALL = new Map([...PICKS, ...POOL].map((e) => [e.id, e]));
const listingText = (e: PickedEvent) => [e.title, `A night for builders.`, e.organizer, e.venue, e.city].join('\n');

// One migrated database for the file (opening PGlite with every schema is slow); each test starts from the same row.
let shared: Awaited<ReturnType<typeof openHubTestDb>>['pg'] | null = null;

async function seed(o: { migrate?: boolean } = {}) {
  let pg: Awaited<ReturnType<typeof openHubTestDb>>['pg'];
  if (o.migrate === false) pg = (await openHubTestDb()).pg;
  else {
    if (!shared) {
      shared = (await openHubTestDb()).pg;
      await shared.exec(readFileSync(path.join(process.cwd(), 'db', 'revisions_kit_slides_b.sql'), 'utf8'));
    }
    pg = shared;
    await pg.exec(`DELETE FROM ai_events.posts;`);
  }
  const render = buildAiEventsCityPost({ weekKey: WEEK, weekStart: '2026-12-07', weekEnd: '2026-12-13', metro: 'miami', picks: PICKS, totalCount: 9, look: 'spotlight' });
  const cities: CityPicks[] = [{ metro: 'miami', picks: PICKS, remainingCount: 5 }];
  const objects = render.slides.map((_, i) => `ai-events/miami-w50/slide-${String(i + 1).padStart(2, '0')}.jpg`);
  await pg.query(
    `INSERT INTO ai_events.posts (id, week_key, slug, ny_date, hook, look, event_ids, cities, render, caption, slide_objects, metro)
     VALUES ($1, $2, 'miami-w50', '2026-12-07', 'ranked', 'spotlight', $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, 'miami')`,
    [POST, WEEK, PICKS.map((p) => p.id), JSON.stringify(cities), JSON.stringify(render), render.caption, JSON.stringify(objects)],
  );
  const q: Query = async (text, params) => ({ rows: (await pg.query(text, params as unknown[])).rows as never[] });
  return q;
}

function setup(o: { design?: unknown } = {}) {
  const calls = { renders: [] as string[], custom: [] as string[], claude: 0 };
  const deps: AiEventsKitDeps = {
    renderSlide: async (slug) => (calls.renders.push(slug), [`ai-events/${slug}/slide-01.jpg`]),
    renderCustom: async (slug) => (calls.custom.push(slug), `ai-events/${slug}/slide-01.jpg`),
    imageCandidates: async (_q, id) => [`https://images.test/${id}-a.jpg`, `https://images.test/${id}-b.jpg`],
    poolEvents: async () => POOL.map((event, i) => ({ event, rank: 5 + i })),
    listingEvent: async (_q, id) => {
      const e = ALL.get(id);
      return e ? { event: e, text: listingText(e) } : null;
    },
    recentLooks: async () => ['glass', 'orb'],
    claude: async () => async () => {
      calls.claude += 1;
      return {
        id: 'm',
        type: 'message',
        role: 'assistant',
        model: 'stub',
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
        content: [{ type: 'tool_use', id: 't', name: 'submit_slide_design', input: o.design ?? { html: '<div class="p"><img src="{{poster}}" style="object-fit:contain"></div>', css: '.p{color:#fff}', note: 'poster left' } }],
      } as never;
    },
    price: () => 0.03,
    sign: async (p) => `https://signed.test/${p}`,
    unschedule: async () => ({ ok: true, note: 'unscheduled' }),
  };
  return { kit: createAiEventsKit(deps), calls };
}

async function ctxFor(kit: RevisionKit, q: Query, attachments: KitCtx['attachments'] = []): Promise<KitCtx> {
  const post = (await kit.load(q, REFS))!;
  return { q, refs: REFS, post, meter: createCostMeter(100), attachments, now: () => new Date() };
}
const recipe = async (kit: RevisionKit, q: Query) => (await kit.load(q, REFS))!.recipe as AeRecipe;
const okRes = (r: ToolResult) => {
  assert.ok(r.ok, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const rankId = (r: AeRecipe, rank: number) => r.render.slides.find((s) => s.aiEvents?.role === 'rank' && s.aiEvents.rank === rank)!.revId!;

test('every AI Events leaf has a tool in the kit', () => {
  const { kit } = setup();
  for (const leaf of TYPE_LEAVES.ai_events) assert.ok(LEAF_TOOLS[leaf]!.some((t) => t in kit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf]!.join(', ')}`);
  assert.equal(kit.vertical, 'ai_events');
});

test('load gives a full recipe view with stable slide ids, caption fields and the look', async () => {
  const q = await seed();
  const { kit } = setup();
  const post = (await kit.load(q, REFS))!;
  assert.equal(post.status, 'review');
  const ids = post.view.elements.map((e) => e.id);
  assert.deepEqual(ids.slice(0, 3), ['post', 's1', 's2']);
  assert.ok(ids.includes('caption'));
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  for (const p of ['post/look', 'slides/s2/title', 'slides/s2/when', 'slides/s2/image', 'slides/s2/layout', 'slides/s1/lead', 'caption/text', 'caption/locked']) assert.ok(paths.includes(p), p);
});

test('set changes only the addressed field', async () => {
  const q = await seed();
  const { kit } = setup();
  const before = await recipe(kit, q);
  const id = rankId(before, 2);
  // A value the field already has is refused (bad_args) by the shared set, so the edit names a new place.
  const r = okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${id}/place`, value: 'Venue 2 Hall' }));
  assert.deepEqual(r.touched, [{ element: id, what: 'words' }]);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${id}/title`, value: 'Miami AI Builders Night' }));
  const after = await recipe(kit, q);
  const i = after.render.slides.findIndex((s) => s.revId === id);
  for (const [j, s] of after.render.slides.entries()) if (j !== i) assert.deepEqual(s, before.render.slides[j]);
  const a = after.render.slides[i]!.aiEvents as { pick: { title: string; when: string } };
  const b = before.render.slides[i]!.aiEvents as { pick: { title: string; when: string } };
  assert.equal(a.pick.title, 'Miami AI Builders Night');
  assert.equal(a.pick.when, b.pick.when);
  assert.equal(after.caption, before.caption);
  assert.deepEqual(after.eventIds, before.eventIds);
  assert.deepEqual(after.slideObjects, before.slideObjects);
});

test('bad paths and values are refused without a change', async () => {
  const q = await seed();
  const { kit } = setup();
  const before = await recipe(kit, q);
  const r1 = await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s99/title', value: 'x' });
  assert.equal(r1.ok, false);
  const r2 = await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${rankId(before, 2)}/icon`, value: 'rocket' });
  assert.equal(!r2.ok && r2.error, 'bad_args');
  const r3 = await kit.tools.set!.run(await ctxFor(kit, q), { path: 'post/look', value: 'neon' });
  assert.equal(r3.ok, false);
  assert.deepEqual(await recipe(kit, q), before);
});

test('G2: a hand-edited caption is locked and a render keeps it; unlocking rebuilds it from the picks', async () => {
  const q = await seed();
  const { kit } = setup();
  const before = await recipe(kit, q);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/text', value: 'Our own words.\n\n#AI #Miami #Events #Tech' }));
  let r = await recipe(kit, q);
  assert.equal(r.captionLocked, true);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${rankId(r, 2)}/place`, value: 'Venue 2 Hall' }));
  await kit.render(await ctxFor(kit, q), [{ element: rankId(r, 2), what: 'words' }]);
  r = await recipe(kit, q);
  assert.equal(r.caption, 'Our own words.\n\n#AI #Miami #Events #Tech');
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/locked', value: false }));
  r = await recipe(kit, q);
  assert.equal(r.captionLocked, false);
  assert.equal(r.caption, before.caption);
});

test('without the migration the caption lock fails clearly and changes nothing', async () => {
  const q = await seed({ migrate: false });
  const { kit } = setup();
  const before = await recipe(kit, q);
  assert.equal(before.captionLocked, false);
  const r = await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/text', value: 'Hand words.' });
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.note : '', /revisions_kit_slides_b\.sql/);
  assert.deepEqual(await recipe(kit, q), before);
});

test('snapshot, change, restore gives the same recipe and files', async () => {
  const q = await seed();
  const { kit } = setup();
  const snap = await kit.snapshot(q, REFS);
  const ctx = await ctxFor(kit, q);
  const r0 = await recipe(kit, q);
  okRes(await kit.tools.set!.run(ctx, { path: 'post/look', value: 'glass' }));
  okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'remove', target: { element: rankId(r0, 3) } }));
  okRes(await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: rankId(r0, 2) } }));
  await kit.render(await ctxFor(kit, q), [{ element: 'post', what: 'look' }]);
  assert.notDeepEqual(await recipe(kit, q), snap.recipe);
  await kit.restore(q, REFS, snap);
  const back = await kit.snapshot(q, REFS);
  assert.deepEqual(back.recipe, snap.recipe);
  assert.deepEqual(back.files, snap.files);
});

test('render redraws only the touched slide, to a new versioned file; old files stay as they are', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const before = await recipe(kit, q);
  const id = rankId(before, 3);
  okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: id } }));
  const out = await kit.render(await ctxFor(kit, q), [{ element: id, what: 'media' }]);
  assert.equal(calls.renders.length, 1);
  const i = before.render.slides.findIndex((s) => s.revId === id);
  assert.match(calls.renders[0]!, new RegExp(`^miami-w50/s${String(i + 1).padStart(2, '0')}-v\\d+$`));
  assert.notEqual(out.files[i], before.slideObjects[i]);
  for (const [j, f] of out.files.entries()) if (j !== i) assert.equal(f, before.slideObjects[j]);
  assert.deepEqual(out.images, [`https://signed.test/${out.files[i]}`]);
  // A look change touches the whole post: every slide is drawn again.
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'post/look', value: 'orb' }));
  calls.renders.length = 0;
  const all = await kit.render(await ctxFor(kit, q), (await recipe(kit, q)).render.slides.map((s) => ({ element: s.revId!, what: 'look' as const })));
  assert.equal(calls.renders.length, before.render.slides.length);
  for (const f of all.files) assert.ok(!out.files.includes(f));
  for (const f of all.files) assert.ok(!before.slideObjects.includes(f));
});

test('fact check: event facts come only from the listing (hard); house rules are soft', async () => {
  const q = await seed();
  const { kit } = setup();
  const r = await recipe(kit, q);
  const id = rankId(r, 2);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${id}/title`, value: 'Miami AI Builders Night 2 with 500 guests' }));
  let fc = await kit.factCheck(await ctxFor(kit, q), [{ element: id }]);
  assert.ok(fc.hard.some((h) => /not in the event listing/.test(h)), fc.hard.join(' | '));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${id}/when`, value: 'FRI · 9 PM' }));
  fc = await kit.factCheck(await ctxFor(kit, q), [{ element: id }]);
  assert.ok(fc.hard.some((h) => /day and time/.test(h)));
  // write puts the listing's own words back (code, $0).
  const w = okRes(await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: id }, brief: 'fix it' }));
  assert.equal(w.spentUsd, 0);
  fc = await kit.factCheck(await ctxFor(kit, q), [{ element: id }]);
  assert.deepEqual(fc.hard, []);
  // An exclamation mark is a house rule: soft, set aside, never hard.
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: `slides/${id}/place`, value: 'Venue 2!' }));
  const tc = await kit.typeChecks(await ctxFor(kit, q));
  assert.ok(tc.soft.some((s) => /exclamation/.test(s.rule)));
  assert.deepEqual(tc.hard, []);
});

test('swap_item brings the next event from the week\'s pool and keeps event ids and picks in step', async () => {
  const q = await seed();
  const { kit } = setup();
  const r = await recipe(kit, q);
  const id = rankId(r, 3);
  const res = okRes(await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: id }, topic: 'vector database' }));
  assert.equal(res.factsChanged, true);
  const after = await recipe(kit, q);
  assert.equal(after.eventIds[2], 'ev-6');
  assert.equal(after.cities[0]!.picks[2]!.id, 'ev-6');
  const slide = after.render.slides.find((s) => s.revId === id)!;
  assert.equal((slide.aiEvents as { pick: { title: string } }).pick.title, 'Vector Database Hack Night');
  assert.equal((await kit.factCheck(await ctxFor(kit, q), [{ element: id }])).hard.length, 0);
  const bad = await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: r.render.slides[0]!.revId! } });
  assert.equal(bad.ok, false);
});

test('G1: find takes a given image by attachment and notes the set-aside rule', async () => {
  const q = await seed();
  const { kit } = setup();
  const r = await recipe(kit, q);
  const id = rankId(r, 2);
  const res = okRes(await kit.tools.find!.run(await ctxFor(kit, q, [{ id: 'a1', kind: 'image', url: 'https://up.test/mine.jpg' }]), { target: { element: id }, attachment_id: 'a1' }));
  assert.ok(res.setAside?.length);
  const slide = (await recipe(kit, q)).render.slides.find((s) => s.revId === id)!;
  assert.equal((slide.aiEvents as { pick: { image: string } }).pick.image, 'https://up.test/mine.jpg');
});

test('arrange moves, adds and removes slides; ids stay with their slides', async () => {
  const q = await seed();
  const { kit } = setup();
  const r = await recipe(kit, q);
  const id = rankId(r, 4);
  okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'move', target: { element: id }, to: 2 }));
  let after = await recipe(kit, q);
  assert.equal(after.render.slides[1]!.revId, id);
  assert.equal(after.render.slides[1]!.position, 1);
  const add = okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'add', target: {}, kind: 'rank' }));
  after = await recipe(kit, q);
  assert.equal(after.render.slides.length, r.render.slides.length + 1);
  assert.ok(after.eventIds.includes('ev-5'));
  assert.ok(add.touched.length > 0);
  const split = await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'split', target: { element: id } });
  assert.equal(!split.ok && split.error, 'not_for_this_type');
});

test('design: one metered call stores a custom slide; render draws it from HTML; unsafe designs are refused', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const r = await recipe(kit, q);
  const id = rankId(r, 2);
  const ctx = await ctxFor(kit, q);
  const res = okRes(await kit.tools.design!.run(ctx, { target: { element: id }, brief: 'poster on the left, text on the right' }));
  assert.equal(calls.claude, 1);
  assert.equal(res.spentUsd, 0.03);
  assert.equal(ctx.meter.spent, 0.03);
  const slide = (await recipe(kit, q)).render.slides.find((s) => s.revId === id)!;
  assert.match(slide.customHtml!, /\{\{poster\}\}/);
  await kit.render(await ctxFor(kit, q), [{ element: id, what: 'look' }]);
  assert.equal(calls.custom.length, 1);
  assert.equal(calls.renders.length, 0);

  const bad = setup({ design: { html: '<img src="https://evil.test/x.png"><script>1</script>', css: '' } });
  const before = await recipe(bad.kit, q);
  const r2 = await bad.kit.tools.design!.run(await ctxFor(bad.kit, q), { target: { element: id }, brief: 'x' });
  assert.equal(r2.ok, false);
  assert.equal(r2.spentUsd, 0.03);
  assert.deepEqual(await recipe(bad.kit, q), before);
});

test('tools the type has no use for say so, in its own words', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  const runs = {
    generate: () => kit.tools.generate!.run(ctx, { target: { element: 'cover' }, kind: 'image', brief: 'x' }),
    time: () => kit.tools.time!.run(ctx, { op: 'place', what: 'x', at_ms: 0 }),
    voice: () => kit.tools.voice!.run(ctx, { target: {} }),
    score: () => kit.tools.score!.run(ctx, { op: 'music' }),
  };
  for (const [t, run] of Object.entries(runs)) {
    const r = await run();
    assert.ok(!r.ok && r.error === 'not_for_this_type' && /AI Events/.test(r.note), `${t}: ${JSON.stringify(r)}`);
    assert.ok(kit.tools[t as keyof typeof runs]!.notForThisType, `${t} is not counted as coverage`);
  }
  assert.equal(kit.tools.generate!.notForThisType, "AI Events shows the organizers' own posters; it makes no AI images. Use find or design.");
  const b = await kit.tools.browse!.run(ctx, { pool: 'music' });
  assert.ok(!b.ok && b.error === 'not_for_this_type' && /stills with no music/.test(b.note));
});

test('only a post in review is changed', async () => {
  const q = await seed();
  const { kit } = setup();
  await q(`UPDATE ai_events.posts SET status = 'published' WHERE id = $1`, [POST]);
  const r = await kit.tools.set!.run(await ctxFor(kit, q), { path: 'post/look', value: 'glass' });
  assert.equal(r.ok, false);
});

test('stale write: a post changed after the agent read it is not overwritten (item 8)', async () => {
  const q = await seed();
  const { kit } = setup();
  const mine = await ctxFor(kit, q);
  const theirs = await ctxFor(kit, q);
  const id = rankId(await recipe(kit, q), 2);
  okRes(await kit.tools.set!.run(theirs, { path: `slides/${id}/place`, value: 'Venue 2 Hall' }));
  const before = await recipe(kit, q);
  const r = await kit.tools.set!.run(mine, { path: `slides/${id}/title`, value: 'From an old read' });
  assert.ok(!r.ok && r.error === 'failed' && r.note === STALE_NOTE, JSON.stringify(r));
  assert.deepEqual(await recipe(kit, q), before, 'nothing was saved');
});

test('S3: a refused save leaves the caption lock as it was (the lock is in the same guarded update)', async () => {
  const q = await seed();
  const { kit } = setup();
  // The post's own update refuses (as when a rebuild or the status moved under it); every other statement runs.
  const refusing: Query = async (text, params) => (/SET run_id = \$2/.test(text) ? { rows: [] } : q(text, params));
  const before = await recipe(kit, q);
  assert.equal(before.captionLocked, false);
  const r = await kit.tools.set!.run(await ctxFor(kit, refusing), { path: 'caption/text', value: 'Hand words.\n\n#AI #Miami #Events #Tech' });
  assert.equal(r.ok, false, 'the save was refused');
  const { rows } = await q(`SELECT caption_locked FROM ai_events.posts WHERE id = $1`, [POST]);
  assert.equal((rows[0] as { caption_locked: boolean }).caption_locked, false, 'the lock did not flip on a refused save');
  assert.deepEqual(await recipe(kit, q), before);
});
