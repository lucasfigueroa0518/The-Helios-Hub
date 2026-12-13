/**
 * Offline tests for Wild Card's tables (planning/Wild Card/hub-contract.md §A · Data): the store
 * round-trips a fixture TrendStore through a stub Q, settings defaults, the stock query, claims,
 * review state, the one-time store move and the backlog import. No database, no bucket, no model.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { recordCosts } from '@/lib/wild-card/db/costs';
import { applyRanking, cutArchivedIdea, insertIdeas, readIdeaMoves } from '@/lib/wild-card/db/ideas';
import { archivePassedMoments, insertPost, listStock, LIST_STOCK_SQL, setReviewState, updatePost } from '@/lib/wild-card/db/posts';
import { claimNextRun, insertRun, reapStaleWork, REAP_STALE_SQL } from '@/lib/wild-card/db/runs';
import { claimNextSeed, insertSeed } from '@/lib/wild-card/db/seeds';
import { readSettings, writeSetting } from '@/lib/wild-card/db/settings';
import {
  appendCardArchive,
  APPEND_ARCHIVE_SQL,
  loadTrendStore,
  LOAD_TREND_SQL,
  READ_ARCHIVE_SQL,
  readCardArchive,
  saveTrendStore,
  SAVE_TREND_SQL,
} from '@/lib/wild-card/db/store';
import { SETTING_DEFAULTS, type Q, type WildCardPostRow } from '@/lib/wild-card/db/types';
import type { ArchivedCard, PoolCard } from '@/lib/wild-card/ideator/types';
import type { TrendStore } from '@/lib/wild-card/trend/store';

import { backlogRow, importItem, readBacklogFolder } from '../scripts/wild_card_import_backlog';
import { applyMigration, migrationPlan } from '../scripts/wild_card_store_migrate';

// ---------- the stub Q ----------

interface Call {
  text: string;
  params: unknown[];
}

/** Records every call; `answer` returns canned rows for a call (default none). */
function stubQ(answer: (c: Call) => any[] = () => []): { q: Q; calls: Call[] } {
  const calls: Call[] = [];
  const q: Q = async (text, params = []) => {
    const c = { text, params };
    calls.push(c);
    return { rows: answer(c) };
  };
  return { q, calls };
}

/**
 * An in-memory wild_card store: keeps what SAVE_TREND_SQL / APPEND_ARCHIVE_SQL were given (as jsonb
 * would: JSON text in, parsed values out) and answers LOAD_TREND_SQL / READ_ARCHIVE_SQL from it.
 */
function memoryStore() {
  let state: Record<string, unknown> | null = null;
  const cards = new Map<string, { card: unknown; inPool: boolean; pos: number | null; leftAt: string | null }>();
  let log: unknown[] = [];
  return stubQ((c) => {
    if (c.text === SAVE_TREND_SQL) {
      const [pools, seen, followers, waiting, pool, ids, brief] = c.params as [string, string, string, string, string, string[], string];
      state = { pools: JSON.parse(pools), seen: JSON.parse(seen), followers: JSON.parse(followers), waiting: JSON.parse(waiting) };
      (JSON.parse(pool) as PoolCard[]).forEach((card, i) => cards.set(card.postId, { card, inPool: true, pos: i, leftAt: null }));
      for (const [id, row] of cards) if (row.inPool && !ids.includes(id)) Object.assign(row, { inPool: false, pos: null });
      log = JSON.parse(brief);
      return [{}];
    }
    if (c.text === APPEND_ARCHIVE_SQL) {
      for (const a of JSON.parse(c.params[0] as string) as ArchivedCard[]) {
        const prev = cards.get(a.postId);
        if (!prev || prev.leftAt === null || a.leftAt >= prev.leftAt) cards.set(a.postId, { card: a, inPool: false, pos: null, leftAt: a.leftAt });
      }
      return [];
    }
    if (c.text === LOAD_TREND_SQL) {
      const pool = [...cards.values()].filter((r) => r.inPool).sort((a, b) => a.pos! - b.pos!).map((r) => r.card);
      return [{ state, card_pool: pool, brief_log: log }];
    }
    if (c.text === READ_ARCHIVE_SQL) {
      return [...cards.values()].filter((r) => !r.inPool && r.leftAt).sort((a, b) => a.leftAt!.localeCompare(b.leftAt!)).map((r) => ({ card: r.card }));
    }
    if (/SELECT count\(\*\)::int AS n FROM wild_card\.trend_state/.test(c.text)) return [{ n: state ? 1 : 0 }];
    throw new Error(`memoryStore: unexpected SQL ${c.text.slice(0, 60)}`);
  });
}

// ---------- fixtures ----------

function card(postId: string, strength: number, extra: Partial<PoolCard> = {}): PoolCard {
  return {
    postId,
    input: { post: { id: postId, username: 'page_a', takenAt: '2026-12-01T10:00:00.000Z' }, facts: { format: 'carousel' } } as unknown as PoolCard['input'],
    runDir: `.wild-card/runs/2026-12-01/${postId}`,
    judgement: { postId, answers: { overall_useful: 4 } } as unknown as PoolCard['judgement'],
    questionSet: 'v3',
    card: { postId, why: 'a borrowed trick' } as unknown as PoolCard['card'],
    strength,
    addedAt: '2026-12-01T06:00:00.000Z',
    rescoredAt: '2026-12-09T06:00:00.000Z',
    thumb: null,
    note: null,
    ...extra,
  };
}

function archived(c: PoolCard, leftAt: string, reason: ArchivedCard['reason']): ArchivedCard {
  return { ...c, leftAt, reason, briefId: reason === 'used' ? 'brief-1' : null };
}

function fixtureStore(): TrendStore {
  return {
    version: 1,
    pools: {
      main: [{ id: 'p1', username: 'page_a', takenAt: '2026-12-01T10:00:00.000Z', likes: 1200, comments: 40, followers: null, lastSeen: '2026-12-09T06:00:00.000Z' }],
      search: [],
    },
    seen: { p1: '2026-12-08', p2: '2026-12-09' },
    followers: { page_a: { followers: 50_000, kind: 'professional', at: '2026-12-05T06:00:00.000Z' } },
    waiting: {},
    // Not strongest-first on purpose: the pool's order must come back as stored.
    cardPool: [card('c2', 0.4), card('c1', 0.9, { thumb: 'up', note: 'keep' }), card('c3', 0.6)],
    briefLog: [
      { id: 'b-2', night: '2026-12-09', title: 'Second', cardPostId: null },
      { id: 'b-1', night: '2026-12-08', title: 'First', cardPostId: 'c9' },
    ],
  };
}

// ---------- store ----------

test('store: a fixture TrendStore round-trips through Q unchanged', async () => {
  const { q, calls } = memoryStore();
  const s = fixtureStore();
  await saveTrendStore(q, s);
  assert.equal(calls.length, 1, 'one statement per save');
  assert.match(calls[0].text, /INSERT INTO wild_card\.trend_state/);
  assert.match(calls[0].text, /INSERT INTO wild_card\.cards/);
  assert.match(calls[0].text, /INSERT INTO wild_card\.brief_log/);
  assert.deepEqual(await loadTrendStore(q), s);
});

test('store: an empty database loads as an empty store', async () => {
  const { q } = stubQ(() => [{ state: null, card_pool: [], brief_log: [] }]);
  assert.deepEqual(await loadTrendStore(q), { version: 1, pools: {}, seen: {}, followers: {}, waiting: {}, cardPool: [], briefLog: [] });
});

test('store: a card that leaves stays as its newest archive record; the pool drops it', async () => {
  const { q } = memoryStore();
  const s = fixtureStore();
  await saveTrendStore(q, s);
  const c3 = s.cardPool[2];
  await appendCardArchive(q, [archived(c3, '2026-12-10T06:00:00.000Z', 'beaten'), archived(c3, '2026-12-10T06:05:00.000Z', 'thumbs-down')]);
  await saveTrendStore(q, { ...s, cardPool: s.cardPool.slice(0, 2) });
  const back = await loadTrendStore(q);
  assert.deepEqual(back.cardPool.map((c) => c.postId), ['c2', 'c1']);
  const arch = await readCardArchive(q);
  assert.equal(arch.length, 1);
  assert.equal(arch[0].reason, 'thumbs-down');
  // An older leave never overwrites a newer one.
  await appendCardArchive(q, [archived(c3, '2026-12-01T00:00:00.000Z', 'gated')]);
  assert.equal((await readCardArchive(q))[0].reason, 'thumbs-down');
});

test('store: appendCardArchive sends one row per post (no double update in one statement)', async () => {
  const { q, calls } = stubQ();
  const c = card('c1', 0.5);
  await appendCardArchive(q, [archived(c, '2026-12-10T06:00:00.000Z', 'beaten'), archived(c, '2026-12-10T06:00:00.000Z', 'used'), archived(card('c2', 0.1), '2026-12-09T00:00:00.000Z', 'gated')]);
  const sent = JSON.parse(calls[0].params[0] as string) as ArchivedCard[];
  assert.deepEqual(sent.map((a) => [a.postId, a.reason]), [['c1', 'used'], ['c2', 'gated']]);
  await appendCardArchive(q, []);
  assert.equal(calls.length, 1, 'nothing to write → no call');
});

test('store: a pool holding a post twice is refused before any write', async () => {
  const { q, calls } = stubQ();
  const s = fixtureStore();
  await assert.rejects(saveTrendStore(q, { ...s, cardPool: [card('c1', 1), card('c1', 2)] }), /twice/);
  assert.equal(calls.length, 0);
});

// ---------- settings ----------

test('settings: no rows reads as the contract defaults (all off)', async () => {
  const { q } = stubQ();
  assert.deepEqual(await readSettings(q), SETTING_DEFAULTS);
  assert.equal(SETTING_DEFAULTS.autoRun, false);
  assert.equal(SETTING_DEFAULTS.publishingLive, false);
});

test('settings: stored values win; malformed ones fall back; approval is always required', async () => {
  const { q } = stubQ(() => [
    { key: 'auto_run', value: true },
    { key: 'stock_target', value: 12 },
    { key: 'night_cap_usd', value: '6.5' },
    { key: 'max_per_night', value: 2.5 },
    { key: 'night_hour_ny', value: 30 },
    { key: 'require_approval', value: false },
    { key: 'pool_refill_cap_usd', value: 7 },
  ]);
  const s = await readSettings(q);
  assert.equal(s.autoRun, true);
  assert.equal(s.stockTarget, 12);
  assert.equal(s.nightCapUsd, 6.5);
  assert.equal(s.maxPerNight, SETTING_DEFAULTS.maxPerNight);
  assert.equal(s.nightHourNy, SETTING_DEFAULTS.nightHourNy);
  assert.equal(s.requireApproval, true);
});

test('settings: writeSetting takes table keys or field names and refuses bad values', async () => {
  const { q, calls } = stubQ();
  await writeSetting(q, 'auto_run', true);
  await writeSetting(q, 'seedCapUsd', 4);
  assert.deepEqual(calls.map((c) => c.params), [['auto_run', 'true'], ['seed_cap_usd', '4']]);
  await assert.rejects(writeSetting(q, 'nope', 1), /unknown key/);
  await assert.rejects(writeSetting(q, 'stock_target', -1), /cannot be/);
  await assert.rejects(writeSetting(q, 'auto_run', 'yes'), /cannot be/);
  await assert.rejects(writeSetting(q, 'require_approval', false), /always requires approval/);
  assert.equal(calls.length, 2);
});

// ---------- posts ----------

function postRow(over: Partial<WildCardPostRow> = {}): Omit<WildCardPostRow, 'id' | 'createdAt'> {
  return {
    ideaId: null, seedId: null, source: 'night', format: 'photo', brief: null, post: null, caption: 'hi',
    frames: [{ path: 'wild-card/posts/x/frame-1.jpg', width: 1080, height: 1350 }], goodUntil: null, reviewState: 'waiting',
    archiveReason: null, approvedAt: null, archivedAt: null, postedAt: null, contentItemId: null, costUsd: 1.2, ...over,
  };
}

test('posts: the stock query is the contract rule, by NY date', async () => {
  const { q, calls } = stubQ(() => [
    { id: 'a', idea_id: null, seed_id: null, source: 'night', format: 'photo', brief: null, post: null, caption: 'c', frames: [], good_until: null,
      review_state: 'waiting', archive_reason: null, approved_at: null, archived_at: null, posted_at: null, content_item_id: null, cost_usd: '1.25',
      created_at: new Date('2026-12-10T06:00:00Z') },
  ]);
  const rows = await listStock(q, '2026-12-10');
  assert.equal(calls[0].text, LIST_STOCK_SQL);
  assert.deepEqual(calls[0].params, ['2026-12-10']);
  const where = LIST_STOCK_SQL.replace(/\s+/g, ' ');
  assert.match(where, /review_state IN \('waiting', 'approved'\)/);
  assert.match(where, /posted_at IS NULL/);
  assert.match(where, /good_until IS NULL OR good_until >= \$1::date/);
  assert.equal(rows[0].costUsd, 1.25);
  assert.equal(rows[0].createdAt, '2026-12-10T06:00:00.000Z');
});

test('posts: insert sends jsonb as JSON text and an optional id', async () => {
  const { q, calls } = stubQ(() => [{ id: 'new-id' }]);
  assert.equal(await insertPost(q, postRow(), '11111111-1111-4111-8111-111111111111'), 'new-id');
  const p = calls[0].params;
  assert.equal(p.length, 17);
  assert.equal(p[7], JSON.stringify(postRow().frames));
  assert.equal(p[16], '11111111-1111-4111-8111-111111111111');
});

test('posts: review state changes log the action in the same statement; an unknown post throws', async () => {
  const { q, calls } = stubQ((c) => [{ n: c.params[0] === 'missing' ? 0 : 1 }]);
  await setReviewState(q, 'p1', 'archived', 'off-brand', 'lucas');
  assert.deepEqual(calls[0].params, ['p1', 'archived', 'off-brand', 'lucas', 'archive']);
  assert.match(calls[0].text, /INSERT INTO wild_card\.review_log/);
  await setReviewState(q, 'p1', 'waiting');
  assert.equal(calls[1].params[4], 'unarchive');
  await assert.rejects(setReviewState(q, 'missing', 'approved'), /no post/);
});

test('posts: patches update only the given columns; passed moments archive with the reason', async () => {
  const { q, calls } = stubQ(() => [{ id: 'p9' }]);
  await updatePost(q, 'p1', { caption: 'new', contentItemId: 'ci' });
  assert.match(calls[0].text, /SET caption = \$2, content_item_id = \$3::uuid, updated_at = now\(\) WHERE id = \$1::uuid/);
  assert.deepEqual(calls[0].params, ['p1', 'new', 'ci']);
  await updatePost(q, 'p1', {});
  assert.equal(calls.length, 1);
  assert.deepEqual(await archivePassedMoments(q, '2026-12-10'), ['p9']);
  assert.match(calls[1].text, /'moment passed'/);
});

test('posts: a passed moment on the spine is rejected there and its waiting slot cancelled, so the slot reopens', async () => {
  const { q, calls } = stubQ((c) => (/WITH p AS/.test(c.text) ? [{ id: 'p1', content_item_id: 'ci-1' }, { id: 'p2', content_item_id: null }] : []));
  assert.deepEqual(await archivePassedMoments(q, '2026-12-10'), ['p1', 'p2']);
  assert.match(calls[0].text, /RETURNING id, content_item_id/);
  const spine = calls.slice(1);
  assert.equal(spine.length, 2, 'one reject and one slot cancel, only for the post on the spine');
  assert.match(spine[0].text, /INSERT INTO social_hub\.approvals[\s\S]*'rejected'/);
  assert.deepEqual(spine[0].params, ['ci-1', 'night']);
  assert.match(spine[1].text, /UPDATE social_hub\.schedule SET status = 'cancelled'[\s\S]*status = 'scheduled'/);
  assert.equal(spine[1].params[0], 'ci-1');
  assert.match(String(spine[1].params[1]), /moment passed/);
});

test('worker reaper: running runs and seeds fail, stuck ideas with no queued run fail, waiting posts with no frames archive', async () => {
  const { q, calls } = stubQ(() => [{ runs: 1, seeds: 0, ideas: 2, posts: 1 }]);
  assert.deepEqual(await reapStaleWork(q), { runs: 1, seeds: 0, ideas: 2, posts: 1 });
  assert.equal(calls.length, 1, 'one statement');
  const sql = REAP_STALE_SQL.replace(/\s+/g, ' ');
  assert.match(sql, /UPDATE wild_card\.ideas SET state = 'failed'.* WHERE state IN \('making', 'make_requested'\)/);
  // The running run is failed in the same statement, so only a queued "Make it" still counts as a run to make it.
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM wild_card\.runs q WHERE q\.ref = wild_card\.ideas\.id AND q\.kind = 'make_now' AND q\.state = 'queued'\)/);
  assert.match(sql, /archive_reason = 'incomplete'.* WHERE review_state = 'waiting' AND posted_at IS NULL AND \(frames IS NULL OR jsonb_array_length\(frames\) = 0\)/);
  assert.match(sql, /INSERT INTO wild_card\.review_log .* 'archive', 'incomplete', 'worker'/);
});

test('ideas: the hub\'s archive and pins on Wild Card ideas, by uuid; archive cuts a waiting idea', async () => {
  const U1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const U2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const U3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const { q, calls } = stubQ(() => [
    { idea_id: `wild_card:idea:${U2}`, kind: 'pin' },
    { idea_id: `wild_card:idea:${U1}`, kind: 'archive' },
    { idea_id: `wild_card:idea:${U3}`, kind: 'promote' },
    { idea_id: `wild_card:idea:${U1}`, kind: 'pin' },
    { idea_id: 'reels:idea:x', kind: 'pin' },
  ]);
  assert.deepEqual(await readIdeaMoves(q), { archived: [U1], pinned: [U2, U3] });
  assert.match(calls[0].text, /vertical = 'wild_card' AND \(kind = 'archive' OR \(kind IN \('pin', 'promote'\) AND consumed_at IS NULL\)\)/);
  const broken: Q = async () => { throw new Error('no table'); };
  assert.deepEqual(await readIdeaMoves(broken), { archived: [], pinned: [] });

  const cut = stubQ();
  await cutArchivedIdea(cut.q, `wild_card:idea:${U1}`);
  assert.match(cut.calls[0].text, /SET state = 'cut'.*WHERE id = \$1::uuid AND state IN \('pooled', 'failed'\)/s);
  assert.deepEqual(cut.calls[0].params, [U1]);
  await cutArchivedIdea(cut.q, 'wild_card:idea:not-a-uuid');
  assert.equal(cut.calls.length, 1);
});

// ---------- ideas, seeds, runs, costs ----------

test('ideas: bulk insert and ranking are one statement each', async () => {
  const { q, calls } = stubQ(() => [{ id: 'i1' }, { id: 'i2' }]);
  const idea = { title: 'x' } as never;
  assert.deepEqual(await insertIdeas(q, [
    { idea, night: '2026-12-10', seedId: null, rank: 1, state: 'pooled', momentUntil: null },
    { idea, night: '2026-12-10', seedId: null, rank: 2, state: 'pooled', momentUntil: '2026-12-14' },
  ]), ['i1', 'i2']);
  await applyRanking(q, [{ id: 'i1', rank: 1, rankWhy: 'best', state: 'pooled' }, { id: 'i2', rank: null, rankWhy: '', state: 'cut' }]);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1].params[0] as string)[1], { id: 'i2', rank: null, rank_why: '', state: 'cut' });
});

test('runs and seeds: claims use FOR UPDATE SKIP LOCKED on the oldest queued row', async () => {
  const runRow = { id: 'r1', kind: 'make_now', ref: 'i1', state: 'running', stop_reason: null, made: 0, cost_usd: '0', payload: {}, started_at: new Date('2026-12-10T06:00:00Z'), finished_at: null, created_at: new Date('2026-12-10T05:59:00Z') };
  const { q, calls } = stubQ((c) => (/wild_card\.runs/.test(c.text) ? [runRow] : []));
  const run = await claimNextRun(q, ['make_now', 'revise']);
  assert.equal(run?.state, 'running');
  assert.equal(run?.startedAt, '2026-12-10T06:00:00.000Z');
  assert.match(calls[0].text, /FOR UPDATE SKIP LOCKED/);
  assert.match(calls[0].text, /state = 'queued' AND kind = ANY\(\$1::text\[\]\)/);
  assert.deepEqual(calls[0].params, [['make_now', 'revise']]);
  assert.equal(await claimNextRun(q, []), null);
  assert.equal(await claimNextSeed(q), null);
  assert.match(calls[1].text, /FOR UPDATE SKIP LOCKED/);
});

test('runs, seeds and costs: inserts carry their params', async () => {
  const { q, calls } = stubQ((c) => (/^INSERT INTO wild_card\.(runs|seeds)/.test(c.text) ? [{ id: 'x' }] : []));
  await insertRun(q, { kind: 'revise', ref: 'p1', payload: { part: 'frame-2' } });
  assert.deepEqual(calls[0].params, ['revise', 'p1', 'queued', '{"part":"frame-2"}']);
  await insertSeed(q, { topic: '  Real or AI  ', link: 'https://example.com', imagePaths: ['wild-card/seeds/s/1.jpg'] });
  assert.equal(calls[1].params[1], 'Real or AI');
  await assert.rejects(insertSeed(q, { topic: ' ' }), /needs a topic/);
  await recordCosts(q, [{ runId: 'r1', vendor: 'anthropic', stage: 'brief', usd: 0.4 }, { runId: 'r1', vendor: 'other', stage: 'x', usd: 0 }]);
  assert.equal(JSON.parse(calls[2].params[0] as string).length, 1);
});

// ---------- the one-time store move ----------

test('store move: the archive goes first, minus cards back in the pool; a second run is refused', async () => {
  const { q } = memoryStore();
  const s = fixtureStore();
  const archive = [archived(card('c1', 0.9), '2026-12-02T00:00:00.000Z', 'beaten'), archived(card('old', 0.2), '2026-12-03T00:00:00.000Z', 'used')];
  const plan = migrationPlan(s, archive);
  assert.equal(plan.skippedInPool, 1);
  await applyMigration(q, plan);
  assert.deepEqual(await loadTrendStore(q), s);
  assert.deepEqual((await readCardArchive(q)).map((a) => a.postId), ['old']);
  await assert.rejects(applyMigration(q, plan), /already holds a store/);
});

// ---------- the backlog import ----------

test('backlog: reads a post folder and imports it waiting, evergreen unless dated, once, on the spine', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-backlog-'));
  try {
    const folder = path.join(dir, 'post-a');
    await (await import('node:fs/promises')).mkdir(folder);
    await writeFile(path.join(folder, 'frame-1.png'), 'png');
    const post = { id: 'ch-1-post', caption: 'A caption', charter: { glance: { format: 'photo' } }, composed: { rendered: [{ n: 1, png: '/gone/frame-1.png' }] } };
    await writeFile(path.join(folder, 'post.json'), JSON.stringify(post));
    const item = await readBacklogFolder(folder);
    assert.equal(item.format, 'photo');
    assert.deepEqual(item.pngs, [path.join(folder, 'frame-1.png')]);

    const row = backlogRow(item, [], new Date('2026-12-10T12:00:00Z'));
    assert.equal(row.source, 'backlog');
    assert.equal(row.reviewState, 'waiting');
    assert.equal(row.approvedAt, null);
    assert.equal(row.goodUntil, null);
    assert.equal(backlogRow(item, [], new Date('2026-12-10T12:00:00Z'), '2026-12-31').goodUntil, '2026-12-31');

    let imported = false;
    const { q, calls } = stubQ((c) => (/^SELECT id::text AS id FROM wild_card\.posts WHERE source = 'backlog'/.test(c.text) ? (imported ? [{ id: 'p' }] : []) : [{ id: 'post-uuid' }]));
    const uploads: string[] = [];
    const spined: string[] = [];
    const deps = {
      storeFrames: async (id: string, pngs: string[]) => {
        uploads.push(id);
        return pngs.map((_, i) => ({ path: `wild-card/posts/${id}/frame-${i + 1}.jpg`, width: 1080, height: 1350 }));
      },
      now: () => new Date('2026-12-10T12:00:00Z'),
      newId: () => '22222222-2222-4222-8222-222222222222',
      ensureItem: async (postId: string) => { spined.push(postId); return 'item-1'; },
    };
    assert.equal(await importItem(q, item, deps), 'post-uuid');
    assert.deepEqual(uploads, ['22222222-2222-4222-8222-222222222222']);
    const insert = calls.find((c) => /INSERT INTO wild_card\.posts/.test(c.text))!;
    assert.equal(insert.params[2], 'backlog');
    assert.equal(insert.params[9], 'waiting');
    assert.deepEqual(spined, ['post-uuid']);
    assert.ok(calls.some((c) => /UPDATE wild_card\.posts/.test(c.text) && c.params.includes('item-1')), 'the spine item id is saved on the post');
    assert.equal(insert.params[16], '22222222-2222-4222-8222-222222222222');
    imported = true;
    assert.equal(await importItem(q, item, deps), null);
    assert.equal(uploads.length, 1, 'an imported post is never uploaded twice');
    imported = false;
    const before = calls.length;
    await importItem(q, item, { ...deps, newId: () => '33333333-3333-4333-8333-333333333333', spine: false });
    assert.deepEqual(spined, ['post-uuid'], '--no-spine puts nothing on the spine');
    assert.ok(!calls.slice(before).some((c) => /UPDATE wild_card\.posts/.test(c.text)), '--no-spine writes no content item id');

    await writeFile(path.join(folder, 'post.json'), JSON.stringify({ failed: true, error: 'charter' }));
    await assert.rejects(readBacklogFolder(folder), /failed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
