/**
 * Slot ring, round 2 (planning/Social Hub/2026-11-29-slotting/CONTRACT.md, Builder C), offline: pure helpers, stub
 * queries and PGlite (the real schema files). No model, no web_search, no network, no live database.
 *
 *  - R3 Field Notes (G5): unbooked made posts compete with the post the night would make (groupScore over tip scores,
 *    a tie to the made one); approved, or unapproved inside UNAPPROVED_MADE_DAYS with at most REJOIN_MAX_UNAPPROVED
 *    missed slots, made for a day that has passed (a post for a day still ahead holds that day); a made winner is booked
 *    onto the night's day and nothing is made; a booking failure goes on; only a person's pin makes the new post lead.
 *  - R5 Carousels (G6): a fresh story whose made post is for another day competes as an unmade idea (and is made fresh
 *    when it wins; the older post can no longer be approved); the ring and made state load on every run path with a
 *    Postgres store.
 *  - R6 Last Few Days (G7): a dragged story the shortlist cut survives, at its drag's key.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after, before } from 'node:test';

import { REJOIN_MAX_UNAPPROVED, UNAPPROVED_MADE_DAYS, unslottedSql } from '@/lib/content-type/unslot';
import { FIELD_NOTES_SLOT } from '@/lib/field-notes/config';
import { fieldNotesItemId } from '@/lib/field-notes/items';
import { bookFirstMade, listMadeFieldNotesPosts, MADE_POSTS_SQL, madeRing, type MadeFieldNotesPost } from '@/lib/field-notes/made';
import type { TipCandidate } from '@/lib/field-notes/sources/candidate';
import { FIELD_NOTES_SCORE } from '@/lib/field-notes/sources/questions';
import { runFieldNotes } from '@/lib/field-notes/run';
import { claimRun, fieldNotesFilledDates, insertPost, requestRun, saveCandidateTip, saveSeededLink, setTipContent } from '@/lib/field-notes/store';
import type { Want } from '@/lib/field-notes/types';
import { carryOutFieldNotesRun, type CarryOutDeps } from '@/lib/field-notes/worker';
import { applyLfdQueue, survivingDrags } from '@/lib/lfd/pick';
import type { LfdCandidate } from '@/lib/lfd/types';
import type { HubQuery } from '@/lib/social-hub/db';
import { nightQueue } from '@/lib/social-hub/queue';
import { approveItem, rejectItem } from '@/lib/social-hub/spine';
import { promotedStages, reusesStoredPost, type CarouselNight } from '@/lib/social/overnight/promote';
import { approvePost, CAROUSEL_SUPERSEDED_NOTE, type ScheduleOutcome } from '@/lib/social/overnight/schedule';
import { createCostMeter } from '@/lib/social/pipeline/cost-meter';
import { runDay } from '@/lib/social/pipeline/orchestrator';
import { createInMemorySetAsideLog } from '@/lib/social/pipeline/set-aside-log';
import { STUB_ARTICLES, createStubStages, stubCandidates } from '@/lib/social/pipeline/stubs';
import type { ScoredCandidate } from '@/lib/social/pipeline/types';

import { addPool, freshDb, NOW, stubEngine } from './fixtures/field-notes/run/seed';

const realFetch = globalThis.fetch;
let fetchCalls = 0;
before(() => {
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('network is off in tests');
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
  assert.equal(fetchCalls, 0, 'no test reached the network');
});

// ── R3 Field Notes: the ring (pure) ─────────────────────────────────────────

const made = (postId: string, tipScores: Array<number | null>, nyDate = '2026-11-20'): MadeFieldNotesPost => ({ postId, nyDate, approved: false, tipScores });
const ids = (xs: MadeFieldNotesPost[]) => xs.map((m) => m.postId);

test('R3 ring: a made post scores as the mean of its tips and competes with the post the night would make', () => {
  const ring = madeRing([made('low', [0.4, 0.5, 0.6]), made('high', [0.9, 0.8, 0.7]), made('mid', [0.7, 0.6, 0.65])], { tipScores: [0.7, 0.6, 0.5], handPicked: false }, '2026-11-30');
  assert.equal(ring.nextScore, 0.6);
  assert.deepEqual(ids(ring.ahead), ['high', 'mid'], 'better made posts are ahead, best first');
  assert.deepEqual(ids(ring.behind), ['low']);
  // Evergreen: a made post whose own day passed long ago still competes (no age rule on an approved or rejoined post).
  assert.deepEqual(ids(madeRing([made('old', [0.9, 0.9, 0.9], '2026-09-01')], { tipScores: [0.5, 0.5, 0.5], handPicked: false }, '2026-11-30').ahead), ['old']);
});

test('R3 ring: a tie goes to the made one; unknown scores tie too', () => {
  assert.deepEqual(ids(madeRing([made('tie', [0.6, 0.6, 0.6])], { tipScores: [0.5, 0.7, 0.6], handPicked: false }, '2026-11-30').ahead), ['tie']);
  assert.deepEqual(ids(madeRing([made('blank', [null, null, null])], { tipScores: [null, null, null], handPicked: false }, '2026-11-30').ahead), ['blank']);
  // A known score beats an unknown one either way.
  assert.deepEqual(ids(madeRing([made('blank', [null])], { tipScores: [0.1, 0.1, 0.1], handPicked: false }, '2026-11-30').ahead), []);
});

test('R3 ring: a new post holding a person’s pin leads', () => {
  const ring = madeRing([made('high', [0.99, 0.99, 0.99])], { tipScores: [0.1, 0.1, 0.1], handPicked: true }, '2026-11-30');
  assert.deepEqual(ids(ring.ahead), []);
  assert.deepEqual(ids(ring.behind), ['high']);
});

test('R3 booking: a failed or throwing booking goes on to the next made post; none booked is null', async () => {
  const tried: string[] = [];
  const book = async (postId: string, day: string): Promise<ScheduleOutcome> => {
    tried.push(`${postId}@${day}`);
    if (postId === 'a') return { scheduled: false, note: 'That window was just taken.' };
    if (postId === 'b') throw new Error('slot read failed');
    return { scheduled: true, id: 's-c', publishAt: '2026-11-30T19:30:00.000Z' };
  };
  const res = await bookFirstMade([made('a', [1]), made('b', [1]), made('c', [1]), made('d', [1])], '2026-11-30', book);
  assert.equal(res.booked?.postId, 'c');
  assert.deepEqual(tried, ['a@2026-11-30', 'b@2026-11-30', 'c@2026-11-30'], 'booked onto the night’s day; d never tried');
  assert.deepEqual(res.failures.map((f) => f.postId), ['a', 'b']);
  const none = await bookFirstMade([made('a', [1])], '2026-11-30', book);
  assert.equal(none.booked, null);
});

// ── R3 Field Notes: who competes (SQL) ──────────────────────────────────────

test('R3 eligibility SQL: review, not rejected, unbooked, unapproved inside 7 days with at most 2 misses, rejoin holds', async () => {
  assert.match(MADE_POSTS_SQL, /p\.status = 'review'/);
  assert.match(MADE_POSTS_SQL, /ap\.decision IS DISTINCT FROM 'rejected'/);
  assert.ok(MADE_POSTS_SQL.includes(`<= ${REJOIN_MAX_UNAPPROVED}`), 'the unapproved miss cap');
  assert.match(MADE_POSTS_SQL, /p\.ny_date < \$2::date/, 'only a post whose own day passed');
  assert.ok(MADE_POSTS_SQL.includes(`interval '${UNAPPROVED_MADE_DAYS} days'`), 'the 7-day unapproved window');
  assert.ok(MADE_POSTS_SQL.includes(`AND NOT ${unslottedSql('ci.id', { rejoin: true })}`), 'evergreen: unslottedSql with rejoin');
  assert.match(MADE_POSTS_SQL, /s\.status IN \('scheduled', 'publishing', 'published'\)/, 'a booked post is not a candidate');
  const seen: Array<{ text: string; params?: unknown[] }> = [];
  const q = (async (text: string, params?: unknown[]) => {
    seen.push({ text, params });
    return { rows: [{ post_id: 'p1', ny_date: '2026-11-20', approved: true, scores: ['0.8', null, 0.6] }] };
  }) as unknown as HubQuery;
  const rows = await listMadeFieldNotesPosts(q, new Date('2026-11-29T07:00:00Z'));
  assert.deepEqual(rows, [{ postId: 'p1', nyDate: '2026-11-20', approved: true, tipScores: [0.8, null, 0.6] }]);
  assert.deepEqual(seen[0]!.params, ['2026-11-29T07:00:00.000Z', '2026-11-29'], 'now, and today in New York');
});

test('R3 a made post in review still holds its own day; the clock makes no second post for it', async () => {
  const seen: string[] = [];
  const q = (async (text: string) => (seen.push(text), { rows: [] })) as never;
  await fieldNotesFilledDates(q, ['2026-11-30']);
  assert.match(seen[0]!, /field_notes\.posts p WHERE ny_date = ANY\(\$1::date\[\]\) AND status IN \('review', 'published'\)/);
});

/** A found tip, scored with the current question set (selectable). */
const candidate = (url: string, label: string): TipCandidate => ({ sourceUrl: url, sourceKind: 'docs', sourceLabel: label, publishedAt: '2026-11-01T00:00:00Z', item: {} as TipCandidate['item'], untrustedContent: `${label}\n\nOpen the settings and switch it on. Type /review after a run.` });
const WANTS: Want[] = ['faster', 'better', 'newly_possible', 'cheaper'];
async function scoredTip(q: HubQuery, url: string, label: string, score: number, i: number): Promise<string> {
  const id = await saveCandidateTip(q, candidate(url, label), score, { leaf: i === 0 ? 'coding_agent_feature' : 'skill', want: WANTS[i % WANTS.length]!, tier: null, purposes: [], fresh: false, questionSetVersion: FIELD_NOTES_SCORE.version } as never);
  return id!;
}
async function madePost(q: HubQuery, tag: string, scores: number[], o: { nyDate?: string; createdAt?: string } = {}): Promise<string> {
  const tipIds: string[] = [];
  for (const [i, s] of scores.entries()) tipIds.push(await scoredTip(q, `https://made.example.com/${tag}-${i}`, `Made ${tag} ${i}`, s, i));
  const saved = await insertPost(q, `field-notes-${tag}`, { runId: null, tipIds, nyDate: o.nyDate ?? '2026-11-03', slides: [], photoIds: [], caption: 'c', slideObjects: ['a'], fitProblems: [], renderProblems: [], softNotes: [] });
  await q(`UPDATE field_notes.tips SET status = 'drafted' WHERE id = ANY($1::uuid[])`, [tipIds]);
  if (o.createdAt) await q(`UPDATE field_notes.posts SET created_at = $2::timestamptz WHERE id = $1`, [saved.id, o.createdAt]);
  return saved.id;
}
const cancelled = (q: HubQuery, itemId: string, error: string, day: string) =>
  q(`INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, error) VALUES ($1, 'field_notes', $2::date, $3, ($2 || 'T19:30:00Z')::timestamptz, 'cancelled', 'auto', $4)`, [itemId, day, FIELD_NOTES_SLOT, error]);

test('R3 eligibility on the real schema: approved at any age; unapproved only inside 7 days and 2 misses; never rejected or booked', async () => {
  const { query } = await freshDb();
  const at = new Date('2026-11-29T07:00:00Z');
  const fresh = await madePost(query, 'fresh', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z' });
  const stale = await madePost(query, 'stale', [0.5, 0.5, 0.5], { createdAt: '2026-11-20T07:00:00Z' });
  const oldApproved = await madePost(query, 'old-ok', [0.5, 0.5, 0.5], { createdAt: '2026-10-01T07:00:00Z' });
  await approveItem(query, (await fieldNotesItemId(query, oldApproved))!, 'user');
  const twoMisses = await madePost(query, 'two', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z' });
  const threeMisses = await madePost(query, 'three', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z' });
  for (const [id, n] of [[twoMisses, 2], [threeMisses, 3]] as const) {
    const item = (await fieldNotesItemId(query, id))!;
    for (let i = 0; i < n; i++) await cancelled(query, item, 'slot-passed', `2026-11-2${i}`);
  }
  const rejected = await madePost(query, 'rejected', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z' });
  await rejectItem(query, (await fieldNotesItemId(query, rejected))!);
  const booked = await madePost(query, 'booked', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z' });
  await query(`INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source) VALUES ($1, 'field_notes', '2026-12-01', $2, '2026-12-01T19:30:00Z', 'scheduled', 'auto')`, [(await fieldNotesItemId(query, booked))!, FIELD_NOTES_SLOT]);
  const ahead = await madePost(query, 'ahead', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z', nyDate: '2026-12-01' });
  const today = await madePost(query, 'today', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z', nyDate: '2026-11-29' });
  const paused = await madePost(query, 'paused', [0.5, 0.5, 0.5], { createdAt: '2026-11-27T07:00:00Z' });
  await cancelled(query, (await fieldNotesItemId(query, paused))!, 'paused', '2026-11-28');

  const listed = new Set((await listMadeFieldNotesPosts(query, at)).map((m) => m.postId));
  assert.ok(listed.has(fresh), 'unapproved, made 2 days ago');
  assert.ok(!listed.has(stale), `unapproved and older than ${UNAPPROVED_MADE_DAYS} days`);
  assert.ok(listed.has(oldApproved), 'approved: any age');
  assert.ok(listed.has(twoMisses), `${REJOIN_MAX_UNAPPROVED} missed slots: still in`);
  assert.ok(!listed.has(threeMisses), `more than ${REJOIN_MAX_UNAPPROVED} missed slots: out until approved`);
  assert.ok(!listed.has(rejected));
  assert.ok(!listed.has(booked));
  assert.ok(!listed.has(paused), 'a person’s Pause holds it in Made');
  assert.ok(!listed.has(ahead), 'made for a day still ahead: it holds that day, never pulled earlier');
  assert.ok(!listed.has(today), 'made for today: its own day, not passed');
  const one = (await listMadeFieldNotesPosts(query, at)).find((m) => m.postId === fresh)!;
  assert.deepEqual(one.tipScores, [0.5, 0.5, 0.5]);
});

// ── R3 Field Notes: the night's run ─────────────────────────────────────────

function worker(query: HubQuery, engine: Awaited<ReturnType<typeof stubEngine>>): CarryOutDeps {
  return { query, now: () => NOW, log: () => undefined, engine: async () => engine };
}
async function newTips(q: HubQuery, score: number) {
  for (const [i, l] of ['Alpha docs', 'Beta docs', 'Gamma docs', 'Delta docs'].entries()) await scoredTip(q, `https://docs.example.com/${i}`, l, score, i);
}
async function scheduledRun(q: HubQuery, nyDate: string) {
  await requestRun(q, 'scheduled', 0.5, { nyDate });
  return (await claimRun(q, NOW))!;
}

test('R3 run: a made post that outranks tonight’s post is booked onto the night’s day; nothing is written or claimed', async () => {
  const { query } = await freshDb();
  await addPool(query, 6);
  const winner = await madePost(query, 'win', [0.95, 0.9, 0.92]);
  await newTips(query, 0.5);
  const booked: string[] = [];
  const engine = stubEngine(query, { config: { questionsApproved: true }, bookMade: async (postId, day) => (booked.push(`${postId}@${day}`), { scheduled: true, id: 's1', publishAt: '2026-11-06T19:30:00.000Z' }) });
  const r = await carryOutFieldNotesRun(worker(query, engine), await scheduledRun(query, '2026-11-06'));
  assert.equal(r.status, 'skipped', r.note);
  assert.deepEqual(booked, [`${winner}@2026-11-06`]);
  assert.deepEqual(engine.claudeStub.tipIds, [], 'the Writer was never paid');
  const posts = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM field_notes.posts`)).rows[0]!.n;
  assert.equal(posts, 1, 'never made again');
  const waiting = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM field_notes.tips WHERE status = 'candidate'`)).rows[0]!.n;
  assert.equal(waiting, 4, 'tonight’s tips stay in the pool');
  const run = (await query<{ stop_reason: string; record: Record<string, any> }>(`SELECT stop_reason, record FROM field_notes.runs WHERE id = $1`, [r.runId])).rows[0]!;
  assert.match(run.stop_reason, /^made-booked:/);
  assert.equal(run.record.madeRing.booked, winner);
});

test('R3 run: when every made post ahead fails to book, the night makes its own post (booking failure continues)', async () => {
  const { query } = await freshDb();
  await addPool(query, 6);
  await madePost(query, 'a', [0.95, 0.95, 0.95]);
  await madePost(query, 'b', [0.9, 0.9, 0.9]);
  await newTips(query, 0.5);
  let tries = 0;
  const engine = stubEngine(query, { config: { questionsApproved: true }, bookMade: async () => (tries++, { scheduled: false, note: 'No Field Notes window is open.' }) });
  const r = await carryOutFieldNotesRun(worker(query, engine), await scheduledRun(query, '2026-11-06'));
  assert.equal(r.status, 'ok', r.note);
  assert.equal(tries, 3, 'both made posts were tried, then the new post tried its day (2026-12-11 fill)');
  const run = (await query<{ record: Record<string, any> }>(`SELECT record FROM field_notes.runs WHERE id = $1`, [r.runId])).rows[0]!;
  assert.equal(run.record.madeRing.bookingFailures.length, 2);
  assert.equal(run.record.booked.day, '2026-11-06');
  assert.ok(run.record.booked.failed, 'a failed booking of the new post is recorded, the run still ok');
});

test('R3 run: unused seeds the run takes on its own do not beat a better made post; a pin does', async () => {
  const { query } = await freshDb();
  await addPool(query, 6);
  const winner = await madePost(query, 'win', [0.95, 0.95, 0.95]);
  await newTips(query, 0.5);
  const seedId = (await saveSeededLink(query, { sourceUrl: 'https://docs.example.com/seed-1', sourceLabel: 'docs.example.com', subject: 'Seed subject', leaf: 'coding_agent_feature', want: 'faster', useWithResult: '', seededBy: 'tommy' }) as { tipId: string }).tipId;
  await setTipContent(query, seedId, 'Open the settings page and switch it on. Type /review after a run.');
  const booked: string[] = [];
  const engine = stubEngine(query, { config: { questionsApproved: true }, bookMade: async (postId) => (booked.push(postId), { scheduled: true, id: 's', publishAt: '2026-11-06T19:30:00.000Z' }) });
  const r = await carryOutFieldNotesRun(worker(query, engine), await scheduledRun(query, '2026-11-06'));
  assert.equal(r.status, 'skipped', r.note);
  assert.deepEqual(booked, [winner], 'an auto-taken seed is not a person’s pick: the made post wins, nothing is paid twice');

  const { query: q2 } = await freshDb();
  await addPool(q2, 6);
  await madePost(q2, 'win', [0.95, 0.95, 0.95]);
  await newTips(q2, 0.5);
  const pinned = (await q2<{ id: string }>(`SELECT id::text AS id FROM field_notes.tips WHERE status = 'candidate' ORDER BY source_url LIMIT 1`)).rows[0]!.id;
  let tries = 0;
  const e2 = stubEngine(q2, { config: { questionsApproved: true }, bookMade: async () => (tries++, { scheduled: true, id: 's', publishAt: 'x' }) });
  const claimed = await scheduledRun(q2, '2026-11-06');
  const res = await runFieldNotes({ ...e2, now: NOW }, {
    runId: claimed.id, kind: 'build', seedTipId: null, capUsd: 0.5, nyDate: '2026-11-06', trigger: 'scheduled',
    queue: nightQueue([{ ideaId: pinned, kind: 'pin' }]),
    settings: { photoRestPosts: 8, maxPendingDrafts: 3, tipExpiryDays: 30, darkenCap: 0.45 },
  });
  assert.equal(res.ok && res.outcome, 'saved', JSON.stringify(res.ok ? res.outcome : res.error));
  assert.equal(tries, 1, 'a pinned tip makes the new post lead; only the new post is booked onto its day');
});

test('R3 run: a better new post is made; a person’s Generate never consults the ring', async () => {
  const { query } = await freshDb();
  await addPool(query, 6);
  await madePost(query, 'weak', [0.2, 0.2, 0.2]);
  await newTips(query, 0.5);
  let tries = 0;
  const engine = stubEngine(query, { config: { questionsApproved: true }, bookMade: async () => (tries++, { scheduled: true, id: 'x', publishAt: 'x' }) });
  const r = await carryOutFieldNotesRun(worker(query, engine), await scheduledRun(query, '2026-11-06'));
  assert.equal(r.status, 'ok', r.note);
  assert.equal(tries, 1, 'the new post outranks the made one and is booked onto its day, unapproved (2026-12-11)');

  const { query: q2 } = await freshDb();
  await addPool(q2, 6);
  await madePost(q2, 'strong', [0.99, 0.99, 0.99]);
  await newTips(q2, 0.5);
  let tries2 = 0;
  const e2 = stubEngine(q2, { config: { questionsApproved: true }, bookMade: async () => (tries2++, { scheduled: true, id: 'x', publishAt: 'x' }) });
  await requestRun(q2, 'manual', 0.5, { requestedBy: 'tommy' });
  const r2 = await carryOutFieldNotesRun(worker(q2, e2), (await claimRun(q2, NOW))!);
  assert.equal(r2.status, 'ok', r2.note);
  assert.equal(tries2, 0, 'Make it / Generate makes (S3)');
});

// ── R5 Carousels ────────────────────────────────────────────────────────────

const NIGHT = new Date('2026-10-08T07:30:00Z');
const TODAY = '2026-10-08';
const YESTERDAY = '2026-10-07';

async function order(night: CarouselNight, probs: Record<string, number> = { 'story-a': 4, 'story-b': 3, 'story-c': 1 }, pins: ScoredCandidate[] = []) {
  const staged = promotedStages(createStubStages(), pins, new Set(), { probOf: (id) => probs[id], day: TODAY, ...night });
  const res = await staged.score(STUB_ARTICLES, NIGHT);
  return res.ok ? res.value.map((c) => c.id) : ['fail'];
}

test('R5: a fresh story whose made post is for another day competes as an unmade idea (not dropped)', async () => {
  const stale = new Map([['story-b', { madeFor: YESTERDAY, held: false }]]);
  assert.deepEqual(await order({ made: stale }), ['story-a', 'story-b', 'story-c']);
  // As unmade it loses the made tie-break: a story made for tonight with the same score goes first.
  const both = new Map([['story-b', { madeFor: YESTERDAY, held: false }], ['story-c', { madeFor: TODAY, held: false }]]);
  assert.deepEqual(await order({ made: both }, { 'story-a': 4, 'story-b': 3, 'story-c': 3 }), ['story-a', 'story-c', 'story-b']);
  // Held in Made is still never in the run.
  assert.deepEqual(await order({ made: new Map([['story-b', { madeFor: YESTERDAY, held: true }]]) }), ['story-a', 'story-c']);
});

test('R5: a seed with a made post for another day competes as unmade, inside its window only', async () => {
  const seed = { ...stubCandidates([{ ...STUB_ARTICLES[0]!, sourceUrl: 'https://news.test/seed-x', headline: 'seed-x' }])[0]!, id: 'https://news.test/seed-x', url: 'https://news.test/seed-x', members: [], score: 0 };
  const made = new Map([[seed.id, { madeFor: '2026-10-01', held: false }]]);
  assert.deepEqual(await order({ made, extra: [{ candidate: seed, key: 3.5, enteredAt: '2026-10-07T20:00:00Z' }] }), ['story-a', seed.id, 'story-b', 'story-c']);
  assert.deepEqual(await order({ made, extra: [{ candidate: seed, key: 3.5, enteredAt: '2026-10-04T20:00:00Z' }] }), ['story-a', 'story-b', 'story-c'], 'entered outside the window: out');
});

test('R5: an other-day winner is made fresh, its stale post not reused; a made-for-tonight or pinned one is reused', async () => {
  const made = new Map([['story-a', { madeFor: YESTERDAY, held: false }], ['story-b', { madeFor: TODAY, held: false }]]);
  assert.equal(reusesStoredPost('story-a', made, TODAY, new Set()), false);
  assert.equal(reusesStoredPost('story-a', made, TODAY, new Set(['story-a'])), true, 'a pin keeps its stale post (P7)');
  assert.equal(reusesStoredPost('story-b', made, TODAY, new Set()), true);
  assert.equal(reusesStoredPost('story-z', made, TODAY, new Set()), true, 'no made state: the store decides');
  const stages = promotedStages(createStubStages(), [], new Set(), { probOf: (id) => ({ 'story-a': 4, 'story-b': 3, 'story-c': 1 } as Record<string, number>)[id], day: TODAY, made });
  const result = await runDay({
    articles: STUB_ARTICLES,
    stages,
    meter: createCostMeter({ capUsd: 5 }),
    log: createInMemorySetAsideLog(),
    now: NIGHT,
    targetPosts: 2,
    stored: async (id) => (reusesStoredPost(id, made, TODAY, new Set()) ? { 'story-a': 'post-a-old', 'story-b': 'post-b' }[id] ?? null : null),
  });
  assert.deepEqual(result.shipped, [{ storyId: 'story-a', reusedPostId: null }, { storyId: 'story-b', reusedPostId: 'post-b' }]);
});

test('R5: an older post of a story that was made fresh since cannot be approved (no double post)', async () => {
  const seen: Array<{ text: string; params?: unknown[] }> = [];
  const q = (async (text: string, params?: unknown[]) => (seen.push({ text, params }), { rows: [{ newer: true }] })) as never;
  const out = await approvePost(q, 'old-post');
  assert.deepEqual(out, { scheduled: false, note: CAROUSEL_SUPERSEDED_NOTE });
  assert.equal(seen.length, 1, 'refused before anything is approved or booked');
  assert.match(seen[0]!.text, /n\.story_id = p\.story_id AND n\.id <> p\.id AND n\.origin = p\.origin/);
  assert.match(seen[0]!.text, /n\.created_at > p\.created_at AND n\.status IN \('review', 'published'\)/, 'a rejected newer post does not count');
  assert.deepEqual(seen[0]!.params, ['old-post']);
});

test('R5: social_daily loads the ring and the made state on every run with the Postgres store (not only --run-id)', () => {
  const src = readFileSync('scripts/social_daily.ts', 'utf8');
  assert.match(src, /const ringRun = !!store\.query && !rerunPostArg && !pinnedIds\.length;/);
  assert.match(src, /placedKeys\.size \|\| ringRun \? await import\('@\/lib\/social\/overnight\/promote'\)/);
  assert.equal((src.match(/if \(promoteLib && ringRun\) \{/g) ?? []).length, 2, 'seeds and made state');
  assert.doesNotMatch(src, /if \(promoteLib && runIdArg && !rerunPostArg && !pinnedIds\.length\)/);
});

// ── R6 Last Few Days ────────────────────────────────────────────────────────

const lfd = (key: string, refs: string[] = []): LfdCandidate => ({ key, refs, headline: key, body: `${key} body` }) as unknown as LfdCandidate;

test('R6: a dragged story the shortlist cut survives, and joins the rank order at its drag’s key', () => {
  const rundown = ['a', 'b', 'c', 'd', 'e'].map((k) => lfd(k));
  const queue = nightQueue([{ ideaId: 'e', kind: 'place', sortKey: -0.5 }, { ideaId: 'b', kind: 'place', sortKey: -3 }]);
  const judged = new Set(['a', 'b', 'c']);
  const survivors = survivingDrags(rundown, judged, queue);
  assert.deepEqual(survivors.map((c) => c.key), ['e'], 'only the drag outside the shortlist; one inside it takes the normal path');
  const kept = [lfd('a'), lfd('c')];
  const order = applyLfdQueue([], [...kept, ...survivors], queue).rundown.map((c) => c.key);
  assert.deepEqual(order, ['a', 'e', 'c'], 'positions 0, -1: a drag to -0.5 sorts between them');
  // Named by a source id, as the hub may name it.
  assert.deepEqual(survivingDrags([lfd('k1', ['src-9'])], new Set(), nightQueue([{ ideaId: 'src-9', kind: 'place', sortKey: 1 }])).map((c) => c.key), ['k1']);
  assert.deepEqual(survivingDrags(rundown, new Set(), undefined), [], 'no queue: nothing added');
});
