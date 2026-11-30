/**
 * Slot ring for AI Drama (planning/Social Hub/2026-11-28-slotting/CONTRACT.md, S1–S16, P4/P5). AI Drama is evergreen
 * (lead 2): made reels, approved or not, compete with pooled pitches on rank_score (tie: made first); a reel whose slot
 * passed rejoins (S6) up to the unapproved cap (S16); a made winner is booked, never made again; a failed booking moves
 * on (P4); a reel is placed once per run (P5). Offline: PGlite, no model, no Meta, no network.
 */
import { REJOIN_SINCE } from '@/lib/content-type/unslot';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ExplainersDb } from '@/lib/explainers/db';
import { dramaItemId, runDramaNight, scheduleApprovedDrama, setDramaVerdict } from '@/lib/reel-ai-drama/hub';
import { bookFinishedDrama, DRAMA_NOT_APPROVED_NOTE, DRAMA_UNSCHEDULED_NOTE } from '@/lib/reel-ai-drama/publish/schedule';
import { fillDates } from '@/lib/social-hub/lead';

import { dramaHubDb, finishedJob, pitch, setDrama } from './reel-ai-drama-hub-fixture';

const MONDAY = new Date('2026-11-09T15:00:00Z'); // Monday 10:00 New York
const DATES = fillDates('2026-11-09', 2);

async function on(db: ExplainersDb) {
  await setDrama(db, 'auto', true);
  await setDrama(db, 'publishing_live', true);
}

async function madeReel(db: ExplainersDb, title: string, rank: number, opts: { approved?: boolean; player?: string; trigger?: 'click' | 'auto'; nightDate?: string } = {}) {
  const pitchId = await pitch(db, { title, status: 'made', rank, player: opts.player ?? null });
  const { jobId } = await finishedJob(db, { pitchId, trigger: opts.trigger ?? 'click', ...(opts.nightDate ? { nightDate: opts.nightDate } : {}) });
  if (opts.approved) await setDramaVerdict(db, jobId, 'approved', 'lucas');
  return { pitchId, jobId };
}

async function pastSlot(db: ExplainersDb, jobId: string, error: string, day: string, old = false) {
  const itemId = (await dramaItemId(db, jobId))!;
  await db.query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, error, created_at)
     VALUES ($1, 'reel_ai_drama', $2::date, 'evening', ($2::date + time '23:00') AT TIME ZONE 'UTC', 'cancelled', 'auto', $3, $4::timestamptz)`,
    [itemId, day, error, old ? '2026-11-01T00:00:00Z' : new Date(Date.parse(REJOIN_SINCE) + 3_600_000).toISOString()],
  );
}

const liveDays = async (db: ExplainersDb, jobId: string) =>
  (await db.query<{ d: string }>(
    `SELECT s.ny_date::text AS d FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id
      WHERE ci.native_ref = $1 AND s.status = 'scheduled' ORDER BY s.publish_at`,
    [jobId],
  )).rows.map((r) => r.d);

const madeJobs = async (db: ExplainersDb) =>
  (await db.query<{ pitch_id: string }>(`SELECT pitch_id::text AS pitch_id FROM reel_ai_drama.jobs WHERE trigger = 'auto' ORDER BY night_date`)).rows.map((r) => r.pitch_id);

test('ring: an unapproved made reel beats a lower pitch, a higher pitch beats it, and a tie goes to the made one', async () => {
  const db = await dramaHubDb();
  await on(db);
  const high = await pitch(db, { title: 'High pitch', rank: 0.9 });
  const made = await madeReel(db, 'Made unapproved', 0.8);
  const tieMade = await madeReel(db, 'Tie made', 0.5);
  const tiePitch = await pitch(db, { title: 'Tie pitch', rank: 0.5 });
  await pitch(db, { title: 'Low pitch', rank: 0.1 });
  const night = await runDramaNight({ db, now: MONDAY });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  // One a day over three dates: high (made for day 0), the made reel booked (day 1), the tie's made reel (day 2).
  assert.deepEqual(await madeJobs(db), [high]);
  assert.deepEqual(night.allocated.map((a) => a.jobId), [made.jobId, tieMade.jobId]);
  assert.deepEqual(await liveDays(db, made.jobId), [DATES[1]]);
  assert.deepEqual(await liveDays(db, tieMade.jobId), [DATES[2]]);
  assert.ok(!(await madeJobs(db)).includes(tiePitch), 'the tie went to the made one');
});

test('a made reel is placed once across the dates a night fills (P5) and never made again', async () => {
  const db = await dramaHubDb();
  await on(db);
  const made = await madeReel(db, 'Made', 0.99, { approved: true });
  const night = await runDramaNight({ db, now: MONDAY });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  assert.deepEqual(night.allocated.map((a) => a.jobId), [made.jobId]);
  assert.deepEqual(await liveDays(db, made.jobId), [DATES[0]]);
  const n = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM reel_ai_drama.jobs WHERE pitch_id = $1`, [made.pitchId])).rows[0]!.n;
  assert.equal(n, 1);
});

test('evergreen rejoin (S6/S16): a passed reel books from the date filled; the cap, an Unschedule and a person’s hold keep reels in Made', async () => {
  const db = await dramaHubDb();
  await on(db);
  const rejoin = await madeReel(db, 'Passed once', 0.9, { nightDate: '2026-11-05' });
  await pastSlot(db, rejoin.jobId, 'slot-passed', '2026-11-05');
  const capped = await madeReel(db, 'Missed thrice', 0.95);
  await pastSlot(db, capped.jobId, 'slot-passed', '2026-11-01');
  await pastSlot(db, capped.jobId, DRAMA_NOT_APPROVED_NOTE, '2026-11-03');
  await pastSlot(db, capped.jobId, DRAMA_NOT_APPROVED_NOTE, '2026-11-05');
  const unscheduled = await madeReel(db, 'Unscheduled', 0.94);
  await pastSlot(db, unscheduled.jobId, DRAMA_UNSCHEDULED_NOTE, '2026-11-06');
  const held = await madeReel(db, 'Paused hold', 0.93, { approved: true });
  await pastSlot(db, held.jobId, 'paused', '2026-11-06');
  const old = await madeReel(db, 'Passed before the rule', 0.92, { approved: true });
  await pastSlot(db, old.jobId, 'slot-passed', '2026-11-06', true);
  const night = await runDramaNight({ db, now: MONDAY });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  assert.deepEqual(night.allocated.map((a) => a.jobId), [rejoin.jobId], 'only the rejoined reel competes');
  assert.deepEqual(await liveDays(db, rejoin.jobId), [DATES[0]], 'its day passed: booked on the date filled, never the past (P4)');
});

test('the night: a made winner that finds no slot takes no seat; the next candidate gets it (P4)', async () => {
  const db = await dramaHubDb();
  await on(db);
  const local = await pitch(db, { title: 'Local video', status: 'made', rank: 0.99 });
  const { jobId: localJob } = await finishedJob(db, { pitchId: local });
  // Its newest video moves off Storage after the candidate read: booking refuses it (not in Storage).
  const real = db.query.bind(db);
  const stub = Object.assign(Object.create(db), {
    query: (text: string, params?: unknown[]) =>
      /SELECT storage_location AS location FROM reel_ai_drama\.artifacts/.test(text) && Array.isArray(params) && params[0] === localJob
        ? Promise.resolve({ rows: [{ location: 'local' }], rowCount: 1 })
        : real(text, params as never),
  }) as ExplainersDb;
  const logs: string[] = [];
  const next = await pitch(db, { title: 'Next pitch', rank: 0.5 });
  const night = await runDramaNight({ db: stub, now: MONDAY, log: (e) => logs.push(e) });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  assert.ok(logs.includes('night_booking_failed'));
  assert.deepEqual(night.allocated, [], 'the failed booking is not a placement');
  assert.equal((await madeJobs(db))[0], next, 'the seat went to the next candidate on the first date');
});

test('scheduleApprovedDrama: a reel whose booking fails is passed over and the next one tried (P4)', async () => {
  const db = await dramaHubDb();
  await on(db);
  // Both made for the run day: scheduleApprovedDrama books only a reel's own day (slot ring R1, 2026-11-29).
  const first = await madeReel(db, 'First', 0.5, { approved: true, nightDate: DATES[0] });
  const second = await madeReel(db, 'Second', 0.4, { approved: true, nightDate: DATES[0] });
  const real = db.query.bind(db);
  const stub = Object.assign(Object.create(db), {
    query: (text: string, params?: unknown[]) =>
      /SELECT storage_location AS location FROM reel_ai_drama\.artifacts/.test(text) && Array.isArray(params) && params[0] === first.jobId
        ? Promise.resolve({ rows: [{ location: 'local' }], rowCount: 1 })
        : real(text, params as never),
  }) as ExplainersDb;
  assert.equal(await scheduleApprovedDrama(stub, MONDAY, () => 0), 1);
  assert.equal((await liveDays(db, second.jobId)).length, 1);
  assert.deepEqual(await liveDays(db, first.jobId), []);
});

test('Make it (S15): a person’s reel made for a day ahead books that day or later on finish; one with no day waits for Approve', async () => {
  const db = await dramaHubDb();
  await on(db);
  const ahead = await madeReel(db, 'Ahead', 0.5, { trigger: 'click', nightDate: DATES[2] });
  const booked = await bookFinishedDrama(db, { id: ahead.jobId, trigger: 'click' }, MONDAY, () => 0);
  assert.equal(booked?.scheduled, true);
  const days = await liveDays(db, ahead.jobId);
  assert.ok(days[0]! >= DATES[2]!, days.join());
  const plain = await madeReel(db, 'Plain', 0.5, { trigger: 'click' });
  assert.equal(await bookFinishedDrama(db, { id: plain.jobId, trigger: 'click' }, MONDAY, () => 0), null);
});
