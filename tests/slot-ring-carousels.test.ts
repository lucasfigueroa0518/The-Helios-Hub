/**
 * The slot ring on Carousels' 3 AM run (planning/Social Hub/2026-11-28-slotting, S2/S5/S12, P1/P2/P4/P5/P7), offline:
 * stub stages and PGlite (the real social and social_hub schema files), no feeds, no Claude, no Jev, no Meta.
 *
 * Carousels is time-sensitive (lead 0, FRESH_DAYS 2): a made post competes with tonight's unmade stories by the real story
 * score (never the run rank), only for the day it was made for; a made winner's stored post is reused (SH-60), an unmade
 * one is made; a post held in Made never rejoins; a booking that fails falls through to the next post.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { PGlite } from '@electric-sql/pglite';

import { REJOIN_SINCE } from '@/lib/content-type/unslot';
import { rejectItem, approveItem } from '@/lib/social-hub/spine';
import { carouselItemId } from '@/lib/social/overnight/items';
import { loadStoredScored } from '@/lib/social/overnight/pinned';
import { promotedStages, type CarouselNight } from '@/lib/social/overnight/promote';
import { requestRun } from '@/lib/social/overnight/runs';
import { scheduleRunPosts } from '@/lib/social/overnight/schedule';
import { createCostMeter } from '@/lib/social/pipeline/cost-meter';
import { runDay } from '@/lib/social/pipeline/orchestrator';
import { createInMemorySetAsideLog } from '@/lib/social/pipeline/set-aside-log';
import { STUB_ARTICLES, createStubStages, stubCandidates } from '@/lib/social/pipeline/stubs';
import type { ScoredCandidate } from '@/lib/social/pipeline/types';
import { madeCarousels, recordShipList, type Query } from '@/lib/social/store/pg';

const NIGHT = new Date('2026-10-08T07:30:00Z'); // 3:30 AM New York, 2026-10-08
const TODAY = '2026-10-08';
const YESTERDAY = '2026-10-07';

const fresh = stubCandidates(STUB_ARTICLES); // story-a, story-b, story-c (selection ranks 3, 2, 1)
const story = (n: string): ScoredCandidate => ({ ...stubCandidates([{ ...STUB_ARTICLES[0]!, sourceUrl: `https://example.com/${n}`, headline: n }])[0]!, score: 0 });

async function order(night: CarouselNight, probs: Record<string, number> = { 'story-a': 4, 'story-b': 3, 'story-c': 1 }, pins: ScoredCandidate[] = []) {
  const staged = promotedStages(createStubStages(), pins, new Set(), { probOf: (id) => probs[id], day: TODAY, ...night });
  const res = await staged.score(STUB_ARTICLES, NIGHT);
  return res.ok ? res.value.map((c) => c.id) : ['fail'];
}

const madeToday = (_id: string) => ({ madeFor: TODAY, held: false });

// ── Order: made vs unmade by the real score ─────────────────────────────────

test('a made post competes with the unmade stories by its real score, not the run rank (P2)', async () => {
  const m = story('story-m');
  const made = new Map([['story-m', madeToday('story-m')]]);
  assert.deepEqual(await order({ made, madeExtra: [{ candidate: m, key: 3.5 }] }), ['story-a', 'story-m', 'story-b', 'story-c']);
  assert.deepEqual(await order({ made, madeExtra: [{ candidate: m, key: 0.5 }] }), ['story-a', 'story-b', 'story-c', 'story-m'], 'being made never wins on its own (S2)');
  // Fresh stories keep the selection's own order (its company spread holds stories back, not out: rank.ts
  // spreadByCompany), so a plain re-sort by probSum must not undo it; made posts and seeds slot in by probSum.
  assert.deepEqual(await order({}, { 'story-a': 4, 'story-b': 3, 'story-c': 5 }), ['story-a', 'story-b', 'story-c']);
});

test('a tie goes to the made one', async () => {
  const m = story('story-m');
  assert.deepEqual(await order({ made: new Map([['story-m', madeToday('story-m')]]), madeExtra: [{ candidate: m, key: 3 }] }), ['story-a', 'story-m', 'story-b', 'story-c']);
  // A fresh story whose post is already made for tonight ties with an unmade one: the made one first.
  assert.deepEqual(await order({ made: new Map([['story-b', madeToday('story-b')]]) }, { 'story-a': 4, 'story-b': 4, 'story-c': 1 }), ['story-b', 'story-a', 'story-c']);
});

test('a made winner is reused (no stage runs); an unmade winner is made', async () => {
  const m = story('story-m');
  const stages = promotedStages(createStubStages(), [], new Set(), {
    probOf: (id) => ({ 'story-a': 4, 'story-b': 3, 'story-c': 1 } as Record<string, number>)[id],
    day: TODAY,
    made: new Map([['story-m', madeToday('story-m')]]),
    madeExtra: [{ candidate: m, key: 4.5 }],
  });
  const result = await runDay({
    articles: STUB_ARTICLES,
    stages,
    meter: createCostMeter({ capUsd: 5 }),
    log: createInMemorySetAsideLog(),
    now: NIGHT,
    targetPosts: 2,
    stored: async (id) => (id === 'story-m' ? 'post-m' : null),
  });
  assert.deepEqual(result.shipped, [{ storyId: 'story-m', reusedPostId: 'post-m' }, { storyId: 'story-a', reusedPostId: null }]);
  assert.deepEqual(result.posts.map((p) => p.storyId), ['story-a'], 'only the unmade winner went through the pipeline');
});

// ── Eligibility: time-sensitive ─────────────────────────────────────────────

test('a story whose made post is for another day competes as unmade (2026-11-29 R5); a pin or a drag keeps it (P7)', async () => {
  const stale = new Map([['story-b', { madeFor: YESTERDAY, held: false }]]);
  // Changed 2026-11-29 (slot ring R5, G6): it was dropped; now it competes as an unmade idea (made fresh if it wins).
  assert.deepEqual(await order({ made: stale }), ['story-a', 'story-b', 'story-c'], 'stale post: the story competes as unmade');
  assert.deepEqual(await order({ made: stale }, undefined, [fresh[1]!]), ['story-b', 'story-a', 'story-c'], 'pinned: exempt');
  assert.deepEqual(await order({ made: stale, placed: new Map([['story-b', 3.5]]) }), ['story-a', 'story-b', 'story-c'], 'dragged: exempt');
});

test('a seed competes only inside the 2-day window; a drag of it is exempt', async () => {
  const seed = { ...story('seed-x'), id: 'https://news.test/seed-x', url: 'https://news.test/seed-x', members: [] };
  assert.deepEqual(await order({ extra: [{ candidate: seed, key: 3.5, enteredAt: '2026-10-07T20:00:00Z' }] }), ['story-a', seed.id, 'story-b', 'story-c'], 'entered yesterday: in');
  assert.deepEqual(await order({ extra: [{ candidate: seed, key: 3.5, enteredAt: '2026-10-05T20:00:00Z' }] }), ['story-a', 'story-b', 'story-c'], 'entered three days ago: out');
  assert.deepEqual(
    await order({ placed: new Map([[seed.id, 3.5]]), extra: [{ candidate: seed, key: 3.5, enteredAt: null }] }),
    ['story-a', seed.id, 'story-b', 'story-c'],
  );
});

test('a story held in Made (D17/D18) is never in the run, pinned or not (S12: no rejoin)', async () => {
  const held = new Map([['story-b', { madeFor: TODAY, held: true }]]);
  assert.deepEqual(await order({ made: held }), ['story-a', 'story-c']);
  assert.deepEqual(await order({ made: held }, undefined, [fresh[1]!]), ['story-a', 'story-c']);
});

test('one entry per story: a made post also in tonight’s selection, or under a drifted id, appears once (P5)', async () => {
  const made = new Map([['story-b', madeToday('story-b')]]);
  assert.deepEqual(await order({ made, madeExtra: [{ candidate: fresh[1]!, key: 3 }] }), ['story-a', 'story-b', 'story-c']);
  const drifted = { ...fresh[1]!, id: 'story-b-old' };
  const ids = await order({ made: new Map([['story-b-old', madeToday('story-b-old')]]), madeExtra: [{ candidate: drifted, key: 3 }] });
  assert.deepEqual(ids, ['story-a', 'story-b-old', 'story-c'], 'the made story keeps its id, so its stored post is reused');
});

// ── The database: which posts are made, and booking ─────────────────────────

const schemaSql = (file: string) =>
  fs.readFileSync(path.join(process.cwd(), 'db', file), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('\\')).join('\n');

async function scratchDb(): Promise<{ query: Query; pg: PGlite }> {
  const pg = new PGlite();
  await pg.exec(schemaSql('social_schema.sql'));
  await pg.exec(schemaSql('social_hub_schema.sql'));
  await pg.exec(`INSERT INTO social.settings (key, value) VALUES ('auto_run', 'true'::jsonb), ('publishing_live', 'true'::jsonb)
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const query: Query = async (text, params) => ({ rows: (await pg.query(text, params)).rows as any[] });
  return { query, pg };
}

async function insertPost(query: Query, opts: { slug: string; storyId: string; runId?: string | null; createdAt?: string; status?: string }): Promise<string> {
  const { rows } = await query(
    `INSERT INTO social.posts (run_id, slug, story_id, title, status, render, origin, slide_objects, created_at)
     VALUES ($1, $2, $3, 't', $4, $5::jsonb, 'pipeline', $6::jsonb, coalesce($7::timestamptz, now())) RETURNING id`,
    [opts.runId ?? null, opts.slug, opts.storyId, opts.status ?? 'review', JSON.stringify({ caption: 'c', attributionBlock: null, slides: [] }), JSON.stringify([`posts/${opts.slug}/a.jpg`]), opts.createdAt ?? null],
  );
  return rows[0].id as string;
}

async function cancelledSlot(query: Query, postId: string, nyDate: string, error: string, createdAt: string) {
  const itemId = (await carouselItemId(query, postId))!;
  await query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, error, created_at)
     VALUES ($1, 'carousels', $2::date, 'morning', ($2 || 'T13:30:00Z')::timestamptz, 'cancelled', 'auto', $3, $4::timestamptz)`,
    [itemId, nyDate, error, createdAt],
  );
}

test('madeCarousels: approved or not, made posts off the calendar; rejected, tried, booked ones are not (S2)', async () => {
  const { query } = await scratchDb();
  const unapproved = await insertPost(query, { slug: 'u', storyId: 'story-u', createdAt: '2026-10-08T05:00:00Z' });
  const approved = await insertPost(query, { slug: 'ap', storyId: 'story-ap', createdAt: '2026-10-08T05:00:00Z' });
  await approveItem(query, (await carouselItemId(query, approved))!, 'user');
  const rejected = await insertPost(query, { slug: 'r', storyId: 'story-r' });
  await rejectItem(query, (await carouselItemId(query, rejected))!);
  const tried = await insertPost(query, { slug: 't', storyId: 'story-t' });
  await query(
    `INSERT INTO social_hub.publish_attempts (content_item_id, vertical, trigger, status, caption) VALUES ($1, 'carousels', 'auto', 'publishing', 'c')`,
    [(await carouselItemId(query, tried))!],
  );
  const booked = await insertPost(query, { slug: 'b', storyId: 'story-b' });
  await query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source) VALUES ($1, 'carousels', '2026-10-08', 'morning', '2026-10-08T13:30:00Z', 'scheduled', 'auto')`,
    [(await carouselItemId(query, booked))!],
  );
  const made = await madeCarousels(query);
  assert.deepEqual(made.map((m) => m.storyId).sort(), ['story-ap', 'story-u']);
  assert.ok(made.every((m) => m.madeFor === TODAY && m.held === false));
  assert.ok(made.some((m) => m.postId === unapproved), 'an unapproved made post competes');
});

test('madeCarousels: a post with no day is made for the NY day it was generated (P1); one with a slot, for that slot’s day', async () => {
  const { query } = await scratchDb();
  await insertPost(query, { slug: 'late', storyId: 'story-late', createdAt: '2026-10-08T02:00:00Z' }); // 10 PM New York, Oct 7
  const slotted = await insertPost(query, { slug: 's', storyId: 'story-s', createdAt: '2026-10-07T12:00:00Z' });
  await cancelledSlot(query, slotted, TODAY, 'Nobody approved this carousel before its slot, so it was not posted.', '2026-10-07T12:00:00Z');
  const byStory = new Map((await madeCarousels(query)).map((m) => [m.storyId, m]));
  assert.equal(byStory.get('story-late')?.madeFor, YESTERDAY);
  assert.equal(byStory.get('story-s')?.madeFor, TODAY);
});

test('madeCarousels: a passed slot holds a carousel in Made even after REJOIN_SINCE (time-sensitive: no rejoin, S12)', async () => {
  const { query } = await scratchDb();
  const passed = await insertPost(query, { slug: 'p', storyId: 'story-p' });
  const after = new Date(Date.parse(REJOIN_SINCE) + 3_600_000).toISOString();
  await cancelledSlot(query, passed, YESTERDAY, 'slot-passed', after);
  const paused = await insertPost(query, { slug: 'q', storyId: 'story-q' });
  await cancelledSlot(query, paused, YESTERDAY, 'paused', after);
  const byStory = new Map((await madeCarousels(query)).map((m) => [m.storyId, m]));
  assert.equal(byStory.get('story-p')?.held, true);
  assert.equal(byStory.get('story-q')?.held, true);
});

test('loadStoredScored: tonight’s made stories come back with their stored probSum; one in no shortlist is left out', async () => {
  const { query } = await scratchDb();
  const group = (id: string, probSum: number) => ({
    id, members: [{ url: id, title: id, outlet: 'Example', feedSlug: 'x', publishedAt: '2026-10-07T12:00:00.000Z' }], outlets: ['Example'], outletCount: 1,
    publishedAt: '2026-10-07T12:00:00.000Z', representative: { headline: id, sourceUrl: id }, articles: [], body: 'b', read: [], answers: {}, status: 'qualified', passes: 4, probSum,
  });
  await query(
    `INSERT INTO social.runs (kind, started_at, hook_pass, cap_usd, record, status) VALUES ('daily', '2026-10-07T07:00:00Z', true, 2, $1::jsonb, 'ok')`,
    [JSON.stringify({ selection: { shortlist: [group('https://x.test/m', 3.7)] } })],
  );
  const out = await loadStoredScored(query, ['https://x.test/m', 'https://x.test/gone']);
  assert.deepEqual(out.map((e) => [e.candidate.id, e.key]), [['https://x.test/m', 3.7]]);
});

test('a booking that fails falls through to the next post (P4); a post listed twice is booked once (P5)', async () => {
  const { query: base } = await scratchDb();
  const runId = (await requestRun(base, 'scheduled', { capUsd: 2, hookPass: true }))!;
  const bad = await insertPost(base, { slug: 'post-1', storyId: 'story-1', runId });
  const a = await insertPost(base, { slug: 'post-2', storyId: 'story-2', runId });
  const b = await insertPost(base, { slug: 'post-3', storyId: 'story-3', runId });
  await recordShipList(base, runId, [bad, a, a, b]);
  // The first post's item cannot be found when it is booked ("The post is gone."): the night goes on to the next one.
  const query: Query = async (text, params) =>
    /SELECT id::text AS id, story_id FROM social\.posts WHERE id = \$1/.test(text) && params?.[0] === bad ? { rows: [] } : base(text, params);
  const out = await scheduleRunPosts(query, runId, NIGHT, () => 0);
  assert.deepEqual(out.map((o) => o.scheduled), [false, true, true]);
  const rows = (await base(
    `SELECT ci.native_ref AS post_id, s.slot FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id WHERE s.status = 'scheduled' ORDER BY s.publish_at`,
  )).rows;
  assert.deepEqual(rows.map((r) => [r.post_id, r.slot]), [[a, 'morning'], [b, 'afternoon']]);
});
