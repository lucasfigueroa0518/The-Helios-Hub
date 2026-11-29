/**
 * Slot ring, Text on Screen (planning/Social Hub/2026-11-28-slotting, S2/S4/S6/S13/S15/S16, P4/P5), offline: pure slot
 * order with a stub attempt, and PGlite with the real reels and hub schemas. No live model, web_search, Meta or DB.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type { PGlite } from '@electric-sql/pglite';

import { MANUAL_HOLD_REASONS, REJOIN_MAX_UNAPPROVED, REJOIN_SINCE } from '@/lib/content-type/unslot';
import { fillSlots, orderedForSlots, type SlotAttempt, type SlotIdea } from '@/lib/reels/copy/slots';
import type { CopyClient } from '@/lib/reels/copy/writer';
import { reusableVideos } from '@/lib/reels/pipeline/fill';
import { generatePassingReels } from '@/lib/reels/pipeline/slots';
import { reelIdeaUnslottedSql, scheduleSelectedSlate } from '@/lib/reels/publish/schedule';
import { makeReelForItsDay } from '@/lib/reels/visual/finish';
import { ringRule } from '@/lib/social-hub/ring';

import { reelsDb } from './fixtures/reels-seed';

delete process.env.ANTHROPIC_API_KEY; // nothing here may reach a live model

// ── order (pure) ────────────────────────────────────────────────────────────

const idea = (id: string, net: number, lane = false): SlotIdea =>
  ({ id, net, bucketScore: 1, psychologyScore: 1, lastJoinedMs: 0, confidence: 1, framework: lane ? 'identity' : 'arousal', bucket: lane ? 'ball_knowledge' : 'the_saga' });
const pass = (id: string): SlotAttempt => ({ passed: true, judged: true, lines: [{ ideaId: id, lineIndex: 0, plain: 4, stake: 4, loop: 2, care: 2, reward: 2, sameStory: 0.9, inRange: true }] });

test('ring: Text on Screen is evergreen; made and unmade compete by net − penalty, made never wins on its own', () => {
  assert.equal(ringRule('reels').freshness, 'evergreen');
  const ideas = [idea('made', 2), idea('fresh', 3), idea('low', 1)];
  assert.deepEqual(orderedForSlots(ideas, () => 0, undefined, new Set(['made'])).map((i) => i.id), ['fresh', 'made', 'low']);
  // A day penalty on the fresh idea drops it under the made one (same scale).
  assert.deepEqual(orderedForSlots(ideas, (id) => (id === 'fresh' ? 1.5 : 0), undefined, new Set(['made'])).map((i) => i.id), ['made', 'fresh', 'low']);
});

test('ring: a tie goes to the made idea; a pin still leads', () => {
  const ideas = [idea('unmade', 2), idea('made', 2)];
  assert.deepEqual(orderedForSlots(ideas, () => 0, undefined, new Set(['made'])).map((i) => i.id), ['made', 'unmade']);
  assert.deepEqual(orderedForSlots(ideas, () => 0, { promote: null, demoted: new Set(), pins: ['unmade'] }, new Set(['made'])).map((i) => i.id), ['unmade', 'made']);
});

test('fillSlots: a made winner takes its slot with its video (no attempt); a made loser is not used; lane still owns slot 1', async () => {
  const tried: string[] = [];
  const attempt = async (row: SlotIdea) => (tried.push(row.id), pass(row.id));
  const won = await fillSlots({
    ideas: [idea('lane', 1, true), idea('made', 3), idea('fresh', 2)], locks: [], count: 2, penalties: new Map(),
    attempt, onPenalty: () => undefined, onFallback: () => undefined, reusable: new Set(['made']),
  });
  assert.deepEqual(won.map((s) => [s.slot, s.postIdeaId, s.reused === true]), [[1, 'lane', false], [2, 'made', true]]);
  assert.deepEqual(tried, ['lane'], 'the made winner was never written');

  tried.length = 0;
  const lost = await fillSlots({
    ideas: [idea('lane', 1, true), idea('made', 2), idea('fresh', 3)], locks: [], count: 2, penalties: new Map(),
    attempt, onPenalty: () => undefined, onFallback: () => undefined, reusable: new Set(['made']),
  });
  assert.deepEqual(lost.map((s) => [s.postIdeaId, s.reused === true]), [['lane', false], ['fresh', false]]);
});

// ── made candidates (PGlite) ────────────────────────────────────────────────

const uuid = (n: number) => `c5c00000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-11-29T06:00:00Z'); // 1:00 AM New York, Nov 29
const TODAY = '2026-11-29';
const D2 = '2026-12-01';
const TONIGHT = uuid(900);

async function db(): Promise<PGlite> {
  const pg = await reelsDb({ withSlate: false });
  await pg.exec(readFileSync(path.join(process.cwd(), 'db', 'bald_eagle_2026_11_12_leadtime_reels.sql'), 'utf8'));
  await pg.exec(`
    INSERT INTO reels.runs (id, trigger, status) VALUES ('${uuid(901)}', 'scheduled', 'ok');
    INSERT INTO reels.score_slates (id, run_id, ny_date, scored_at, pass1_version, pass2_version) VALUES ('${TONIGHT}', '${uuid(901)}', '${D2}', '2026-11-29T06:00:00Z', 'p1', 'p2');
    INSERT INTO reels.settings (key, value) VALUES ('auto_run', 'true'::jsonb), ('publishing_live', 'true'::jsonb), ('require_approval', 'true'::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`);
  return pg;
}

/** A finished, postable reel for a new idea, picked on its own slate for `slateDay` (any age). */
async function made(pg: PGlite, n: number, slateDay: string, net: number, opts: { approved?: boolean } = {}) {
  const ids = { idea: uuid(100 + n), slate: uuid(200 + n), video: uuid(300 + n), item: uuid(500 + n) };
  await pg.exec(`
    INSERT INTO reels.runs (id, trigger, status) VALUES ('${uuid(400 + n)}', 'scheduled', 'ok');
    INSERT INTO reels.post_ideas (id) VALUES ('${ids.idea}');
    INSERT INTO reels.score_slates (id, run_id, ny_date, scored_at, pass1_version, pass2_version) VALUES ('${ids.slate}', '${uuid(400 + n)}', '${slateDay}', '${slateDay}T06:00:00Z', 'p1', 'p2');
    INSERT INTO reels.idea_scores (slate_id, post_idea_id, origin, net, rank, selected, chosen_bucket, chosen_framework, psychology, bucket_score, confidence, components)
    VALUES ('${ids.slate}', '${ids.idea}', 'timely', ${net}, 1, true, 'the_saga', 'arousal', 0.6, 0.6, 0.8, '{}'::jsonb);
    INSERT INTO reels.idea_copy (slate_id, post_idea_id, prompt_version, model, bucket, framework, status, caption, call_to_action, hashtags)
    VALUES ('${ids.slate}', '${ids.idea}', 'v1', 'm', 'the_saga', 'arousal', 'ok', 'A new model shipped.', 'Follow.', ARRAY['#ai']);
    INSERT INTO reels.video_jobs (id, post_idea_id, slate_id, status, finished_at, video_storage_path)
    VALUES ('${ids.video}', '${ids.idea}', '${ids.slate}', 'ok', '${slateDay}T08:00:00Z', 'videos/${n}.mp4');
    INSERT INTO reels.song_picks (video_job_id, post_idea_id, status, finished_at, picked_audio_id, picked_title, picked_artist)
    VALUES ('${ids.video}', '${ids.idea}', 'ok', '${slateDay}T08:05:00Z', 'aud-${n}', 'Song', 'Artist');
    INSERT INTO social_hub.content_items (id, vertical, format, native_ref, idea_ref) VALUES ('${ids.item}', 'reels', 'reel', '${ids.video}', '${ids.idea}');`);
  if (opts.approved) await pg.exec(`INSERT INTO social_hub.approvals (content_item_id, decision, via) VALUES ('${ids.item}', 'approved', 'user')`);
  return ids;
}

/** An unmade idea on tonight's slate. */
async function unmade(pg: PGlite, n: number, net: number) {
  const id = uuid(600 + n);
  await pg.exec(`
    INSERT INTO reels.post_ideas (id) VALUES ('${id}');
    INSERT INTO reels.idea_scores (slate_id, post_idea_id, origin, net, rank, selected, chosen_bucket, chosen_framework, psychology, bucket_score, confidence, components)
    VALUES ('${TONIGHT}', '${id}', 'timely', ${net}, ${n}, false, 'the_saga', 'arousal', 0.6, 0.6, 0.8, '{}'::jsonb);`);
  return id;
}

async function passed(pg: PGlite, ideaId: string, opts: { reason?: string; createdAt?: string; approved?: boolean } = {}) {
  await pg.query(
    `INSERT INTO social_hub.schedule (vertical, idea_ref, ny_date, slot, publish_at, status, source, error, created_at, approved_at)
     VALUES ('reels', $1, '2026-11-20', 't' || lpad((floor(random() * 9000) + 1000)::int::text, 4, '0'), '2026-11-20T15:00:00Z', 'cancelled', 'auto', $2, $3::timestamptz, $4::timestamptz)`,
    [ideaId, opts.reason ?? 'slot-passed', opts.createdAt ?? new Date(Date.parse(REJOIN_SINCE) + 3_600_000).toISOString(), opts.approved ? '2026-11-19T12:00:00Z' : null],
  );
}

const reuse = async (ids?: string[]) => [...(await reusableVideos(TONIGHT, ids ?? null, NOW)).keys()].sort();

test('made candidates: an approved made video competes at any age (S13: no two-slate limit); an unapproved one only within 7 days', async () => {
  const pg = await db();
  const oldUnapproved = await made(pg, 1, '2026-10-30', 1);
  const oldApproved = await made(pg, 2, '2026-10-30', 1, { approved: true });
  const recentUnapproved = await made(pg, 3, '2026-11-24', 1);
  const edge = await made(pg, 4, '2026-11-21', 1); // 8 days before NOW: past the 7-day limit
  assert.deepEqual(await reuse(), [oldApproved.idea, recentUnapproved.idea].sort());
  void oldUnapproved; void edge;
  // It need not be on tonight's slate or a carryover there.
  assert.equal((await pg.query(`SELECT 1 FROM reels.idea_scores WHERE slate_id = '${TONIGHT}'`)).rows.length, 0);
});

test('rejoin (S6/S16): a pass in Approval or Live rejoins; an old pass, a manual hold or an unapproved post past the cap stays in Made', async () => {
  const pg = await db();
  const once = await made(pg, 1, '2026-11-25', 1);
  await passed(pg, once.idea);
  const old = await made(pg, 2, '2026-11-25', 1);
  await passed(pg, old.idea, { createdAt: '2026-11-01T12:00:00Z' });
  const paused = await made(pg, 3, '2026-11-20', 1, { approved: true });
  await passed(pg, paused.idea, { reason: 'paused-passed' });
  const capped = await made(pg, 4, '2026-11-25', 1);
  for (let i = 0; i <= REJOIN_MAX_UNAPPROVED; i += 1) await passed(pg, capped.idea);
  const approvedLoop = await made(pg, 5, '2026-11-20', 1, { approved: true });
  for (let i = 0; i <= REJOIN_MAX_UNAPPROVED; i += 1) await passed(pg, approvedLoop.idea);
  assert.deepEqual(await reuse(), [once.idea, approvedLoop.idea].sort());

  // Without rejoin (the old rule), every slot-passed holds.
  const held = async (id: string, rejoin: boolean) => (await pg.query<{ u: boolean }>(`SELECT ${reelIdeaUnslottedSql('$1::uuid', { rejoin })} AS u`, [id])).rows[0]!.u;
  assert.equal(await held(once.idea, false), true);
  assert.equal(await held(once.idea, true), false);
});

test('rejoin SQL mirrors unslottedSql: manual reasons, REJOIN_SINCE and the unapproved cap', () => {
  const sql = reelIdeaUnslottedSql('x', { rejoin: true });
  for (const reason of MANUAL_HOLD_REASONS) assert.ok(sql.includes(`'${reason}'`), reason);
  assert.ok(sql.includes(REJOIN_SINCE));
  assert.ok(sql.includes(`> ${REJOIN_MAX_UNAPPROVED}`));
  assert.ok(!reelIdeaUnslottedSql('x').includes(REJOIN_SINCE), 'the plain rule is unchanged');
});

test('made candidates: booked, rejected, posted or picked for another day still ahead are out (P5)', async () => {
  const pg = await db();
  const booked = await made(pg, 1, '2026-11-25', 1);
  await pg.query(`INSERT INTO social_hub.schedule (vertical, idea_ref, ny_date, slot, publish_at, status, source) VALUES ('reels', $1, '2026-11-30', 't0900', '2026-11-30T14:00:00Z', 'scheduled', 'auto')`, [booked.idea]);
  const rejected = await made(pg, 2, '2026-11-25', 1);
  await pg.exec(`INSERT INTO social_hub.approvals (content_item_id, decision, via) VALUES ('${rejected.item}', 'rejected', 'user')`);
  const posted = await made(pg, 3, '2026-11-25', 1);
  await pg.exec(`INSERT INTO reels.published_status (post_idea_id, published) VALUES ('${posted.idea}', true)`);
  const forTomorrow = await made(pg, 4, '2026-11-30', 1); // picked on day+1's slate, unbooked: it belongs to day+1
  const free = await made(pg, 5, '2026-11-25', 1);
  assert.deepEqual(await reuse(), [free.idea]);
  void forTomorrow;
});

test('the night: an old approved made video with the best net wins a slot with its video; an unmade idea above it is made', async () => {
  const pg = await db();
  // Approved: an unapproved video this old would be out (UNAPPROVED_MADE_DAYS).
  const old = await made(pg, 1, '2026-10-30', 2.5, { approved: true });
  const lower = await made(pg, 2, '2026-11-10', 0.5);
  const top = await unmade(pg, 1, 3);
  const client = { calls: 0, messages: { create: async () => { client.calls += 1; throw new Error('no live call in tests'); } } };
  const out = await generatePassingReels({ runId: uuid(901), slateId: TONIGHT, count: 1, client: client as unknown as CopyClient, dailyFill: true });
  // One reel: slot 1 is the knowledge lane, none here, so the ring's top: the unmade idea (net 3) is tried and fails
  // (the stub writer refuses), then the made video takes the slot as it is.
  assert.deepEqual(out.filled.map((s) => [s.postIdeaId, s.reused === true]), [[old.idea, true]]);
  assert.deepEqual(out.reused, [{ postIdeaId: old.idea, videoJobId: old.video }]);
  const selected = (await pg.query<{ id: string; origin: string }>(`SELECT post_idea_id::text AS id, origin FROM reels.idea_scores WHERE slate_id = '${TONIGHT}' AND selected`)).rows;
  assert.deepEqual(selected, [{ id: old.idea, origin: 'carryover' }], 'the winner joined tonight’s slate, so it books by idea');
  assert.equal((await pg.query(`SELECT 1 FROM reels.idea_scores WHERE slate_id = '${TONIGHT}' AND post_idea_id = '${lower.idea}'`)).rows.length, 0, 'a loser is not written onto the slate');
  void top;
});

test('booking: a failed booking moves on to the next idea (P4); an idea keeps one live slot across dates (P5)', async () => {
  const pg = await db();
  const a = await unmade(pg, 1, 3);
  const b = await unmade(pg, 2, 2);
  await pg.exec(`UPDATE reels.idea_scores SET selected = true WHERE slate_id = '${TONIGHT}'`);
  const pool = (globalThis as { __outreachHubPool?: { query: (t: string, p?: unknown[]) => Promise<unknown> } }).__outreachHubPool!;
  const real = pool.query;
  pool.query = async (text, params) => {
    if (params?.[0] === a && /status IN \('scheduled', 'publishing'\)/.test(text)) throw new Error('stub: booking read failed');
    return real(text, params);
  };
  try {
    assert.deepEqual(await scheduleSelectedSlate(TONIGHT, NOW), { scheduled: 1 });
  } finally {
    pool.query = real;
  }
  const slots = async () => (await pg.query<{ idea_ref: string; d: string }>(`SELECT idea_ref, ny_date::text AS d FROM social_hub.schedule WHERE status = 'scheduled' ORDER BY idea_ref`)).rows;
  assert.deepEqual(await slots(), [{ idea_ref: b, d: D2 }]);
  // Booking again (or from another date's slate) keeps b's one slot.
  await scheduleSelectedSlate(TONIGHT, NOW);
  assert.deepEqual((await slots()).filter((s) => s.idea_ref === b), [{ idea_ref: b, d: D2 }]);
});

test('Make it (S15): an evergreen reel is made for today + 2 and booked there', async () => {
  const pg = await db();
  const old = await made(pg, 1, '2026-11-01', 1);
  // Its old video is not the point: Make it builds it fresh on day+2's slate.
  const out = await makeReelForItsDay(old.idea, NOW);
  assert.notEqual(out.status, 'failed', out.note);
  assert.equal(out.slateId, TONIGHT);
  assert.equal(out.bookedFor, D2);
  const row = (await pg.query<{ selected: boolean }>(`SELECT selected FROM reels.idea_scores WHERE slate_id = '${TONIGHT}' AND post_idea_id = '${old.idea}'`)).rows[0];
  assert.equal(row?.selected, true, 'picked on its day so the fill counts it once');
  assert.equal((await pg.query(`SELECT 1 FROM reels.finish_requests WHERE post_idea_id = '${old.idea}' AND slate_id = '${TONIGHT}' AND status = 'active'`)).rows.length, 1);
});
