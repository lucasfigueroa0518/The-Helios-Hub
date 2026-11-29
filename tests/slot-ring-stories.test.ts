/**
 * The slot ring on the Stories engine night (planning/Social Hub/2026-11-28-slotting, CONTRACT.md Acceptance), offline:
 * PGlite with the real stories and social_hub schemas, stub queries, no model, no web_search.
 *
 *  - inQueueOrder puts every series' list in the ring's order, AI Trivia's questions and Real or AI?'s images included
 *    (they used to skip pins and drags); Real or AI? then keeps that order (difficulty is its pool score).
 *  - Stories pool rows are never made content (a made set is a stories.sets row), so `made` is false: ties keep the
 *    pool's own order.
 *  - unslottedSetIds: evergreen series read unslottedSql with rejoin, Morning Download without.
 *  - Step 3: an evergreen set whose day passed rejoins from today on, two rejoined sets never share a day, a failed
 *    booking moves on to the next set; a Morning Download set whose day passed stays out (stale).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { REJOIN_MAX_UNAPPROVED, REJOIN_SINCE } from '@/lib/content-type/unslot';
import { inQueueOrder } from '@/lib/stories/build';
import { chooseRounds } from '@/lib/stories/build/real-or-ai';
import type { OpenPool } from '@/lib/stories/pool';
import type { RoaPoolPayload } from '@/lib/stories/roa/types';
import { requestSet } from '@/lib/stories/repository';
import { DEFAULT_SETTINGS, saveSeriesSetting } from '@/lib/stories/settings';
import type { TriviaPoolPayload } from '@/lib/stories/trivia/types';
import { EVERGREEN_SERIES, rejoinDay, unslottedSetIds } from '@/lib/stories/unslot';
import { tick } from '@/lib/stories/worker';
import type { Series } from '@/lib/stories/render/types';

import { harnessDb } from './stories-harness';

type Db = Awaited<ReturnType<typeof harnessDb>>['db'];

const move = (db: Db, series: string, key: string, kind: string, extra: { key?: number; at?: string } = {}) =>
  db.query(`INSERT INTO social_hub.idea_adjustments (vertical, idea_id, ny_date, kind, sort_key, created_at) VALUES ($1, $2, '2026-10-09', $3, $4, $5)`, [
    series === 'morning_download' ? 'stories' : series, `stories:pool:${series}:${key}`, kind, extra.key ?? null, extra.at ?? '2026-10-09T10:00:00Z',
  ]);

// Hand-built pools: only the keys and scores matter to the order.
const trivia = (key: string) => ({ kind: 'trivia', key }) as unknown as TriviaPoolPayload;
const triviaPool = (entries: Array<[string, number | null]>): OpenPool => ({
  stories: [], leads: [], trivia: entries.map(([k]) => trivia(k)),
  meta: { stories: [], leads: [], trivia: entries.map(([key, score]) => ({ key, score })) },
});
const keysOf = (list: unknown[] | undefined) => (list ?? []).map((x) => (x as { key: string }).key).join(',');

test('AI Trivia: questions come in the ring order: pins, a drag at its key, then score (they used to skip the queue)', async () => {
  const { db } = await harnessDb();
  const pool = triviaPool([['a', 0.9], ['b', 0.8], ['c', 0.7], ['d', 0.6]]);
  assert.equal(keysOf((await inQueueOrder(db, 'ai_trivia', pool, '2026-10-09')).trivia), 'a,b,c,d', 'no moves: by score');
  await move(db, 'ai_trivia', 'd', 'pin');
  await move(db, 'ai_trivia', 'c', 'place', { key: 0.85 });
  await move(db, 'ai_trivia', 'a', 'archive');
  assert.equal(keysOf((await inQueueOrder(db, 'ai_trivia', pool, '2026-10-09')).trivia), 'd,c,b');
});

test('Stories pool rows are never made: equal scores keep the pool order; a null score sinks', async () => {
  const { db } = await harnessDb();
  const pool = triviaPool([['x', null], ['p', 0.5], ['q', 0.5]]);
  assert.equal(keysOf((await inQueueOrder(db, 'ai_trivia', pool, '2026-10-09')).trivia), 'p,q,x');
});

const roa = (imageKey: string, difficulty: number, truth: 'real' | 'ai', subject: string): RoaPoolPayload =>
  ({ kind: 'roa', c: { imageKey, truth, subject, twinOf: null }, screen: { difficulty } }) as unknown as RoaPoolPayload;

test('Real or AI?: a pinned image is offered first; without the ring order the rows sort hardest first', async () => {
  const { db } = await harnessDb();
  const rows = [roa('h1', 0.9, 'real', 's1'), roa('h2', 0.8, 'ai', 's2'), roa('e1', 0.2, 'real', 's3')];
  const pool: OpenPool = { stories: [], leads: [], roa: rows, meta: { stories: [], leads: [], roa: rows.map((r) => ({ key: `roa:${r.c.imageKey}`, score: r.screen.difficulty })) } };
  await move(db, 'real_or_ai', 'roa:e1', 'pin');
  const ringed = (await inQueueOrder(db, 'real_or_ai', pool, '2026-10-09')).roa!;
  assert.deepEqual(ringed.map((r) => r.c.imageKey), ['e1', 'h1', 'h2']);
  const realFirst = () => 0.1; // both rounds draw 'real'… the second falls back to 'ai' when no real row is left
  assert.equal(chooseRounds(ringed, realFirst, () => [], 2, true).picks[0]!.c.imageKey, 'e1', 'the pin beats the harder image');
  assert.equal(chooseRounds(ringed, realFirst, () => [], 2).picks[0]!.c.imageKey, 'h1', 'a hand-built pool still sorts by difficulty');
});

test('unslottedSetIds: evergreen series rejoin (with the REJOIN_SINCE and unapproved-cap guards), Morning Download does not', async () => {
  assert.deepEqual([...EVERGREEN_SERIES], ['ai_trivia', 'real_or_ai']);
  const seen: Array<{ text: string; params: unknown[] }> = [];
  const db = { query: async (text: string, params: unknown[] = []) => (seen.push({ text, params }), { rows: [] }) };
  await unslottedSetIds(db as never, ['s1']);
  const { text, params } = seen[0]!;
  assert.deepEqual(params[1], ['ai_trivia', 'real_or_ai']);
  assert.match(text, /ss\.series = ANY\(\$2::text\[\]\) AND/);
  assert.ok(text.includes(`u.created_at < '${REJOIN_SINCE}'::timestamptz`), 'old passes still hold');
  assert.ok(text.includes(`> ${REJOIN_MAX_UNAPPROVED}`), 'the unapproved rejoin cap');
  assert.match(text, /NOT \(ss\.series = ANY\(\$2::text\[\]\)\) AND \(EXISTS .*'slot-passed'/s, 'Morning Download: a slot-passed row holds');
});

test('rejoinDay: the first day from today its slot is free and has a minute; a held day is skipped', async () => {
  const db = { query: async () => ({ rows: [{ d: '2026-10-08' }, { d: '2026-10-09' }] }) };
  const set = { id: 's', series: 'ai_trivia' as Series, slot_minute: 600 };
  const at = (day: string) => async (d: string) => (d === day || d > day ? new Date(`${d}T14:00:00Z`) : null);
  assert.deepEqual(await rejoinDay(db as never, set, '2026-10-08', at('2026-10-08')), { day: '2026-10-10', at: new Date('2026-10-10T14:00:00Z') });
  assert.equal(await rejoinDay(db as never, set, '2026-10-08', async () => null, 3), null, 'no minute in the horizon: no booking');
});

function storiesDeps(db: { query: Db['query']; transaction: Db['transaction'] }, now: Date) {
  const lines: string[] = [];
  return {
    lines,
    deps: {
      db,
      sourceDb: db,
      now: () => now,
      log: (l: string) => lines.push(l),
      poolReads: () => ({ morning: async () => ({ reels: [], carousel: [] }), leads: async () => [] }),
      triviaDaily: async () => ({ ran: false, capped: false }),
      roaDaily: async () => ({ ran: false, capped: false }),
      builder: async () => { throw new Error('nothing is built here'); },
      meta: () => { throw new Error('nothing posts'); },
      storage: () => { throw new Error('not used'); },
      insights: () => { throw new Error('not used'); },
    },
  };
}

async function approvedSet(db: Db, series: Series, nyDate: string): Promise<string> {
  const { set } = await requestSet(db, { series, nyDate, trigger: 'click', style: DEFAULT_SETTINGS.series[series].style });
  await db.query(`UPDATE stories.sets SET status = 'approved' WHERE id = $1`, [set.id]);
  return set.id;
}
const dayOf = async (db: Db, id: string) => (await db.query<{ status: string; d: string }>(`SELECT status, ny_date::text AS d FROM stories.sets WHERE id = $1`, [id])).rows[0]!;

// 2:00 AM New York on 2026-10-08: before the 3:00 AM auto requests, every window of the day still ahead.
const NOW = new Date('2026-10-08T06:00:00Z');

test('step 3: two evergreen sets whose days passed rejoin from today on, never on the same day (P4, P5)', async () => {
  const { db } = await harnessDb();
  await saveSeriesSetting(db, 'ai_trivia', { auto: true }); // Approval
  const a = await approvedSet(db, 'ai_trivia', '2026-10-05');
  const b = await approvedSet(db, 'ai_trivia', '2026-10-06');
  const { deps } = storiesDeps(db, NOW);
  assert.equal((await tick(deps as never)).scheduled, 2);
  const [ra, rb] = [await dayOf(db, a), await dayOf(db, b)];
  assert.deepEqual([ra.status, rb.status], ['scheduled', 'scheduled']);
  assert.ok(ra.d >= '2026-10-08' && rb.d >= '2026-10-08', 'from today on');
  assert.notEqual(ra.d, rb.d, 'one set per series day');
});

test('step 3: a failed booking moves on to the next set (P4)', async () => {
  const { db } = await harnessDb();
  await saveSeriesSetting(db, 'ai_trivia', { auto: true });
  const a = await approvedSet(db, 'ai_trivia', '2026-10-05');
  const b = await approvedSet(db, 'ai_trivia', '2026-10-06');
  const failing = {
    query: (async (text: string, params?: unknown[]) => {
      if (text.startsWith('UPDATE stories.sets SET status') && params?.[0] === a && params?.[1] === 'scheduled') throw new Error('booking refused');
      return db.query(text, params);
    }) as Db['query'],
    transaction: db.transaction.bind(db),
  };
  const { deps, lines } = storiesDeps(failing, NOW);
  assert.equal((await tick(deps as never)).scheduled, 1);
  assert.equal((await dayOf(db, a)).status, 'approved');
  assert.equal((await dayOf(db, b)).status, 'scheduled');
  assert.ok(lines.some((l) => l.includes('booking refused') && l.includes('next set')));
});

test('step 3: a Morning Download set whose day passed is stale and never rejoins (S5, S12)', async () => {
  const { db } = await harnessDb();
  await saveSeriesSetting(db, 'morning_download', { auto: true });
  const id = await approvedSet(db, 'morning_download', '2026-10-06');
  const { deps } = storiesDeps(db, NOW);
  assert.equal((await tick(deps as never)).scheduled, 0);
  assert.deepEqual(await dayOf(db, id), { status: 'approved', d: '2026-10-06' });
});
