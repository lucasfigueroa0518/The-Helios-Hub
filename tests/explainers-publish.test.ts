/**
 * Explainer Reels overnight (docs/social-overnight.md): only approved renders
 * whose video is in the bucket are scheduled and published; slots, attempts
 * and insights live on the lifecycle spine (social_hub, D36). Offline: the
 * real schemas on PGlite, a stubbed
 * Meta client, a stubbed bucket.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Queryable } from '@/lib/explainers/db';
import { pollExplainerInsights, type ExplainerInsightsClient } from '@/lib/explainers/publish/insights';
import { explainerItemId } from '@/lib/explainers/publish/items';
import { spendForDay, saveFeedback } from '@/lib/explainers/repository';
import type { ReelMetaClient } from '@/lib/explainers/publish/meta';
import { claimAndPublish, EXPLAINERS_NOT_LIVE_NOTE, hardPublishJob, publishReadiness, queuePublish } from '@/lib/explainers/publish/publish';
import { bookFinishedRender, publishingLive, releaseDueSchedules, scheduleApproved, scheduleJob } from '@/lib/explainers/publish/schedule';
import { bucketArtifactStore, localArtifactStore } from '@/lib/explainers/storage';

import { scratchExplainersDb } from './explainers-pglite';

async function renderedJob(db: Queryable, opts: { verdict?: 'approved' | 'rejected' | null; location?: 'local' | 'bucket'; caption?: string | null; title?: string; trigger?: 'click' | 'auto'; target?: string } = {}) {
  const { rows: t } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status) VALUES ($1, 'manual', 'rendered') RETURNING id`,
    [opts.title ?? 'What is an API?'],
  );
  const { rows: j } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at)
     VALUES ($1, 'ok', $2, 'development', 5, 'm', 'm', now()) RETURNING id`,
    [t[0]!.id, opts.trigger ?? 'click'],
  );
  const jobId = j[0]!.id;
  if (opts.target) await db.query(`UPDATE explainers.jobs SET target_date = $2::date WHERE id = $1`, [jobId, opts.target]);
  await db.query(
    `INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 5000000, $3)`,
    [jobId, `jobs/${jobId}/video.mp4`, opts.location ?? 'bucket'],
  );
  if (opts.caption !== null) {
    await db.query(`INSERT INTO explainers.artifacts (job_id, kind, content) VALUES ($1, 'post_caption', $2)`, [jobId, opts.caption ?? 'The door between two programs.']);
  }
  if (opts.verdict !== null) {
    // The review page's own write path: it mirrors the verdict onto the spine.
    await saveFeedback(db, { jobId, verdict: opts.verdict ?? 'approved', tags: [] });
  }
  return jobId;
}

function stubMeta(overrides: Partial<ReelMetaClient> = {}) {
  const calls: string[] = [];
  const meta: ReelMetaClient = {
    async createReel(input) { calls.push(`reel ${input.videoUrl} feed=${input.shareToFeed}`); calls.push(`caption ${input.caption}`); return 'container-1'; },
    async containerStatus() { calls.push('status'); return { statusCode: 'FINISHED', status: null }; },
    async publishContainer(id) { calls.push(`publish ${id}`); return 'media-9'; },
    async permalink() { return 'https://instagram.com/reel/xyz'; },
    async publishingLimit() { return { quotaUsage: 2, quotaTotal: 100 }; },
    ...overrides,
  };
  return { meta, calls };
}

const signVideo = async (key: string) => `https://signed/${key}`;

test('approval gate: unreviewed, rejected, local-only, or captionless renders never publish', async () => {
  const { db } = await scratchExplainersDb();
  const notes = async (jobId: string) => {
    const r = await publishReadiness(db, jobId);
    return r.ok ? 'ok' : r.note;
  };
  assert.match(await notes(await renderedJob(db, { verdict: null, title: 'a' })), /approved/);
  assert.match(await notes(await renderedJob(db, { verdict: 'rejected', title: 'b' })), /rejected/);
  assert.match(await notes(await renderedJob(db, { location: 'local', title: 'c' })), /not in Storage/);
  assert.match(await notes(await renderedJob(db, { caption: null, title: 'd' })), /caption/);
  assert.equal(await notes(await renderedJob(db, { title: 'e' })), 'ok');
});

test('a stored require_approval false is never read as false: unreviewed and rejected renders never go (D16)', async () => {
  const { db } = await scratchExplainersDb();
  await db.query(`UPDATE explainers.settings SET value = 'false'::jsonb WHERE key = 'require_approval'`);
  const unreviewed = await renderedJob(db, { verdict: null, title: 'u' });
  await renderedJob(db, { verdict: 'rejected', title: 'r' });
  const ready = await publishReadiness(db, unreviewed);
  assert.equal(ready.ok, false);
  assert.match((ready as { note: string }).note, /approved/);
  assert.equal(await scheduleApproved(db, new Date('2026-10-08T12:00:00Z'), () => 0), 0);
});

test('publishing_live is off by default; approved renders take two windows a day (1:00–2:30, 3:30–5:00 PM)', async () => {
  const { db } = await scratchExplainersDb();
  assert.equal(await publishingLive(db), false);
  // Slot ring R1 (2026-11-29): the worker books an approved render only on its own day still ahead.
  await renderedJob(db, { verdict: null, title: 'unreviewed', target: '2026-10-08' });
  const first = await renderedJob(db, { title: 'first', target: '2026-10-08' });
  const second = await renderedJob(db, { title: 'second', target: '2026-10-08' });
  const third = await renderedJob(db, { title: 'third', target: '2026-10-09' });
  const now = new Date('2026-10-08T12:00:00Z'); // 8:00 AM EDT
  assert.equal(await scheduleApproved(db, now, () => 0), 3);
  const { rows } = await db.query<{ job_id: string; d: string; slot: string; publish_at: Date }>(
    `SELECT ci.native_ref AS job_id, s.ny_date::text AS d, s.slot, s.publish_at
       FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id ORDER BY s.publish_at`,
  );
  assert.deepEqual(rows.map((r) => [r.job_id, r.d, r.slot]), [
    [first, '2026-10-08', 'afternoon'],
    [second, '2026-10-08', 'late'],
    [third, '2026-10-09', 'afternoon'],
  ]);
  assert.equal(new Date(rows[0]!.publish_at).toISOString(), '2026-10-08T17:00:00.000Z'); // 1:00 PM EDT
  assert.equal(new Date(rows[1]!.publish_at).toISOString(), '2026-10-08T19:30:00.000Z'); // 3:30 PM EDT
  assert.equal(await scheduleApproved(db, now, () => 0), 0, 'already on the clock');
});

test('posts_per_day 1 keeps one window; another type\'s feed post 30 minutes away pushes the minute', async () => {
  const { db } = await scratchExplainersDb();
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('posts_per_day', '1'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const a = await renderedJob(db, { title: 'a', target: '2026-10-08' });
  const b = await renderedJob(db, { title: 'b', target: '2026-10-08' });
  // Own feed post at 1:10 PM EDT on 10-08 (a manual slot): the draw must keep ≥ 30 minutes from it.
  await db.query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source) VALUES ($1, 'explainers', '2026-10-07', 'afternoon', '2026-10-08T17:10:00Z', 'scheduled', 'user')`,
    [await explainerItemId(db, b)],
  );
  assert.equal(await scheduleApproved(db, new Date('2026-10-08T12:00:00Z'), () => 0), 1);
  const row = (await db.query<{ d: string; publish_at: Date }>(
    `SELECT s.ny_date::text AS d, s.publish_at FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id WHERE ci.native_ref = $1`,
    [a],
  )).rows[0]!;
  assert.equal(row.d, '2026-10-08');
  assert.equal(new Date(row.publish_at).toISOString(), '2026-10-08T17:40:00.000Z', 'first minute 30 minutes clear of 1:10 PM');
});

test('end to end: a due slot is released, published as a feed reel, and marked; it cannot post twice', async () => {
  const { db } = await scratchExplainersDb();
  const jobId = await renderedJob(db, { target: '2026-10-08' });
  await scheduleApproved(db, new Date('2026-10-08T12:00:00Z'), () => 0);
  await db.query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute'`);
  assert.equal(await releaseDueSchedules(db), 1);
  const { meta, calls } = stubMeta();
  const out = await claimAndPublish({ db, meta, signVideo, sleep: async () => undefined });
  assert.equal(out?.status, 'published');
  assert.equal(calls[0], `reel https://signed/jobs/${jobId}/video.mp4 feed=true`);
  assert.equal(calls[1], 'caption The door between two programs.');
  const attempt = (await db.query<{ status: string; media_id: string; caption: string }>(`SELECT status, media_id, caption FROM social_hub.publish_attempts`)).rows[0]!;
  assert.deepEqual([attempt.status, attempt.media_id, attempt.caption], ['published', 'media-9', 'The door between two programs.']);
  assert.equal((await db.query<{ status: string }>(`SELECT status FROM social_hub.schedule`)).rows[0]!.status, 'published');
  const again = await queuePublish(db, jobId, 'force');
  assert.equal(again.queued, false);
  assert.equal(await scheduleApproved(db, new Date(), () => 0), 0);
});

test('captions post as written: no episode line, and an old baked-in one is dropped (caption voice)', async () => {
  const { db } = await scratchExplainersDb();
  const first = await renderedJob(db, { title: 'first', caption: 'First body.' });
  const second = await renderedJob(db, { title: 'second', caption: 'AI 101 Episode 4:\n\nSecond body.' });
  const captions: string[] = [];
  const meta = stubMeta({
    async createReel(input) {
      captions.push(input.caption);
      return 'container-1';
    },
  }).meta;
  await queuePublish(db, first, 'approve');
  assert.equal((await claimAndPublish({ db, meta, signVideo, sleep: async () => undefined }))?.status, 'published');
  await queuePublish(db, second, 'approve');
  assert.equal((await claimAndPublish({ db, meta, signVideo, sleep: async () => undefined }))?.status, 'published');
  assert.deepEqual(captions, ['First body.', 'Second body.']);
});

test('publish: an EXPIRED container and a near-full account quota both fail without posting', async () => {
  const { db } = await scratchExplainersDb();
  await queuePublish(db, await renderedJob(db, { title: 'x' }), 'approve');
  const expired = stubMeta({ async containerStatus() { return { statusCode: 'EXPIRED', status: null }; } });
  assert.equal((await claimAndPublish({ db, meta: expired.meta, signVideo, sleep: async () => undefined }))?.status, 'failed');
  assert.equal(expired.calls.filter((c) => c.startsWith('publish')).length, 0);

  await queuePublish(db, await renderedJob(db, { title: 'y' }), 'approve');
  const full = stubMeta({ async publishingLimit() { return { quotaUsage: 97, quotaTotal: 100 }; } });
  assert.equal((await claimAndPublish({ db, meta: full.meta, signVideo }))?.status, 'failed');
  assert.equal(full.calls.length, 0);
});

test('insights: reel metrics stored with skip rate as a fraction; blanks keep earlier numbers', async () => {
  const { db } = await scratchExplainersDb();
  const jobId = await renderedJob(db);
  await db.query(
    `INSERT INTO social_hub.publish_attempts (content_item_id, vertical, trigger, status, caption, payload, media_id, finished_at)
     VALUES ($1, 'explainers', 'auto', 'published', 'c', '{"video_object": "v"}', 'm1', '2026-10-08T12:00:00Z')`,
    [await explainerItemId(db, jobId)],
  );
  let views: number | null = 900;
  const client: ExplainerInsightsClient = {
    async insights() {
      return { views, reach: 700, likes: 30, comments: 2, saved: 5, shares: 3, total_interactions: 40, ig_reels_avg_watch_time: 12000, ig_reels_video_view_total_time: 9e6, reels_skip_rate: 42, raw: {} };
    },
  };
  assert.equal((await pollExplainerInsights(db, client, new Date('2026-10-08T13:00:00Z'))).written, 1);
  views = null;
  await pollExplainerInsights(db, client, new Date('2026-10-08T14:00:00Z'));
  const row = (await db.query<{ views: number; skip_rate: number; avg_watch_time_ms: number }>(`SELECT views, skip_rate, avg_watch_time_ms FROM social_hub.media_insights`)).rows[0]!;
  assert.deepEqual([row.views, row.skip_rate, row.avg_watch_time_ms], [900, 0.42, 12000]);
});

test('bucket store: keeps the local copy and uploads the same key with its content type', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'expl-store-'));
  const src = path.join(dir, 'video.mp4');
  fs.writeFileSync(src, 'mp4 bytes');
  const uploads: string[] = [];
  const store = bucketArtifactStore(localArtifactStore(path.join(dir, 'root')), {
    async upload(key, body, type) { uploads.push(`${key} ${type} ${body.length}`); },
    async sign(key) { return key; },
  });
  const out = await store.put('jobs/j1/video.mp4', src);
  assert.equal(out.location, 'bucket');
  assert.deepEqual(uploads, ['jobs/j1/video.mp4 video/mp4 9']);
  assert.ok(store.localPath('jobs/j1/video.mp4'));
});

test('a rejection in the review wins even when the spine still says approved (a failed mirror write, D41)', async () => {
  const { db } = await scratchExplainersDb();
  const jobId = await renderedJob(db, { title: 'mirror' });
  assert.equal((await publishReadiness(db, jobId)).ok, true);
  // The review page saved "rejected" but the spine sync never ran.
  await db.query(`UPDATE explainers.feedback SET verdict = 'rejected' WHERE job_id = $1`, [jobId]);
  const ready = await publishReadiness(db, jobId);
  assert.equal(ready.ok, false);
  assert.match((ready as { note: string }).note, /rejected/);
  assert.equal(await scheduleApproved(db, new Date('2026-10-08T12:00:00Z'), () => 0), 0);
});

/** The Live state (D16): Generate (auto_render) and publishing_live both on. */
const liveOn = (db: Queryable) =>
  db.query(`INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
const explainerSlots = async (db: Queryable) =>
  (await db.query<{ d: string; slot: string; source: string; status: string }>(`SELECT ny_date::text AS d, slot, source, status FROM social_hub.schedule WHERE vertical = 'explainers'`)).rows;
const FINISHED_3AM = new Date('2026-10-08T07:10:00Z'); // 3:10 AM New York

test('B2: a render the 2 AM run finished takes today’s next open window, unapproved; in Live it is released at its slot with no approval (D1)', async () => {
  const { db } = await scratchExplainersDb();
  await liveOn(db);
  const jobId = await renderedJob(db, { verdict: null, trigger: 'auto' });
  const out = await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0);
  assert.equal(out?.scheduled, true);
  assert.deepEqual((await explainerSlots(db)).map((s) => [s.d, s.slot, s.source, s.status]), [['2026-10-08', 'afternoon', 'auto', 'scheduled']]);
  assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n), 0, 'booking only');
  // Live needs no approval: at its time the unreviewed render is queued to post.
  await db.query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute'`);
  assert.equal(await releaseDueSchedules(db), 1);
  assert.notEqual((await explainerSlots(db))[0]!.status, 'cancelled');
  assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n), 1);
});

test('B2 in Approval: the same unapproved night render is cancelled at its slot, never posted (B3, D1)', async () => {
  const { db } = await scratchExplainersDb();
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', 'false'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const jobId = await renderedJob(db, { verdict: null, trigger: 'auto' });
  assert.equal((await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0))?.scheduled, true);
  await db.query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute'`);
  assert.equal(await releaseDueSchedules(db), 0);
  assert.equal((await explainerSlots(db))[0]!.status, 'cancelled');
  assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n), 0);
});

test('a rejected render never posts in Live or Approval: its due slot is cancelled (D1)', async () => {
  for (const live of [true, false]) {
    const { db } = await scratchExplainersDb();
    await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(live)]);
    const jobId = await renderedJob(db, { verdict: null, trigger: 'auto' });
    assert.equal((await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0))?.scheduled, true, String(live));
    await saveFeedback(db, { jobId, verdict: 'rejected', tags: [] });
    await db.query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute'`);
    assert.equal(await releaseDueSchedules(db), 0, String(live));
    assert.equal((await explainerSlots(db))[0]?.status ?? 'cancelled', 'cancelled', String(live));
    assert.equal((await publishReadiness(db, jobId)).ok, false, String(live));
    assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n), 0, String(live));
  }
});

test('B2: a person’s render (Regenerate, Make it) is not booked at finish; Approve books it (Review Focus 3)', async () => {
  const { db } = await scratchExplainersDb();
  await liveOn(db);
  const jobId = await renderedJob(db, { verdict: null, trigger: 'click' });
  assert.equal(await bookFinishedRender(db, { id: jobId, trigger: 'click' }, FINISHED_3AM, () => 0), null);
  assert.deepEqual(await explainerSlots(db), []);
});

test('B2: nothing is booked while Paused (or a mismatch), or once today’s windows are over (never tomorrow)', async () => {
  const { db } = await scratchExplainersDb();
  const jobId = await renderedJob(db, { verdict: null, trigger: 'auto' });
  assert.equal(await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0), null, 'Paused by default (auto_render and publishing_live off)');
  // Generate off with Live on reads as paused (contract §3): nothing is booked either.
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  assert.equal(await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0), null, 'paused: no booking');
  await liveOn(db);
  const late = await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, new Date('2026-10-08T21:30:00Z'), () => 0); // 5:30 PM New York
  assert.equal(late?.scheduled, false);
  assert.deepEqual(await explainerSlots(db), []);
});

// ── Lead time (Bald-Eagle D4, D8): made two days ahead ──────────────────────

test('lead time: a night render books on its target date when it finishes and when approved, never today’s leftover window', async () => {
  const { db } = await scratchExplainersDb();
  await liveOn(db);
  // Made Thursday night (Oct 8) for Saturday (Oct 10); Thursday's and Friday's windows are open, and it books Saturday.
  const jobId = await renderedJob(db, { verdict: null, trigger: 'auto', target: '2026-10-10' });
  const out = await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0);
  assert.equal(out?.scheduled, true);
  assert.deepEqual((await explainerSlots(db)).map((s) => [s.d, s.slot, s.source]), [['2026-10-10', 'afternoon', 'auto']]);
  // Approve (the hub passes today as the bound) keeps its slot.
  assert.deepEqual(await scheduleJob(db, jobId, 'auto', FINISHED_3AM, '2026-10-08', () => 0), out);

  // Unbooked: Approve books the target date only; both of Saturday's windows taken means nothing, not Thursday.
  const second = await renderedJob(db, { verdict: null, trigger: 'auto', target: '2026-10-10', title: 'Second' });
  assert.equal((await scheduleJob(db, second, 'auto', FINISHED_3AM, '2026-10-08', () => 0)).scheduled, true);
  const third = await renderedJob(db, { trigger: 'auto', target: '2026-10-10', title: 'Third' });
  const refused = await scheduleJob(db, third, 'auto', FINISHED_3AM, '2026-10-08', () => 0);
  assert.equal(refused.scheduled, false);
  if (!refused.scheduled) assert.match(refused.note, /2026-10-10/);
  // The worker's booking of approved renders (slot ring R1): the target date only, never a later one by approval order.
  assert.equal(await scheduleApproved(db, FINISHED_3AM, () => 0), 0);
  const slots = await db.query<{ d: string }>(
    `SELECT s.ny_date::text AS d FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id WHERE ci.native_ref = $1 AND s.status = 'scheduled'`, [third]);
  assert.deepEqual(slots.rows.map((r) => r.d), []);

  // A person's render (no target date) books today, as before.
  const mine = await renderedJob(db, { trigger: 'click', title: 'Mine' });
  assert.equal((await scheduleJob(db, mine, 'auto', FINISHED_3AM, '2026-10-08', () => 0)).scheduled, true);
  const own = await db.query<{ d: string }>(
    `SELECT s.ny_date::text AS d FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id WHERE ci.native_ref = $1`, [mine]);
  assert.deepEqual(own.rows.map((r) => r.d), ['2026-10-08']);
});

test('lead time: the daily spend cap counts a cost against its render’s target date (else its idea cycle’s date, else the day spent)', async () => {
  const { db } = await scratchExplainersDb();
  const night = await renderedJob(db, { trigger: 'auto', target: '2026-10-10' });
  const click = await renderedJob(db, { trigger: 'click', title: 'Click' });
  const { rows: [cycle] } = await db.query<{ id: string }>(`INSERT INTO explainers.idea_cycles (status, mode, ny_date) VALUES ('ok', 'production', '2026-10-09') RETURNING id`);
  const cost = (fields: { job?: string; cycle?: string }, usd: number) =>
    db.query(`INSERT INTO explainers.cost_events (job_id, idea_cycle_id, mode, vendor, component, usd, created_at) VALUES ($1, $2, 'production', 'anthropic', 'render', $3, '2026-10-08T12:00:00Z')`,
      [fields.job ?? null, fields.cycle ?? null, usd]);
  await cost({ job: night }, 4);
  await cost({ job: click }, 2);
  await cost({ cycle: cycle!.id }, 1);
  await cost({}, 0.5);
  assert.equal(await spendForDay(db, '2026-10-10'), 4);
  assert.equal(await spendForDay(db, '2026-10-09'), 1);
  assert.equal(await spendForDay(db, '2026-10-08'), 2.5);
});

test('B2 in Approval (Generate on, Live off): a night render books its window (contract §4.3); Hard publish works (D1); Paused refuses it', async () => {
  const { db } = await scratchExplainersDb();
  const paused = await renderedJob(db, { verdict: null, trigger: 'auto', title: 'paused' });
  assert.deepEqual(await hardPublishJob(db, paused, 'tommy'), { queued: false, note: EXPLAINERS_NOT_LIVE_NOTE, terminal: false }, 'Paused by default');
  assert.equal(EXPLAINERS_NOT_LIVE_NOTE, 'Explainers are Paused, so nothing posts to Instagram. Set them to Approval or Live in the Settings tab first.');
  assert.equal((await db.query(`SELECT 1 FROM social_hub.publish_attempts`)).rows.length, 0, 'Paused: nothing queued');
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', 'false'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const jobId = await renderedJob(db, { verdict: null, trigger: 'auto' });
  const booked = await bookFinishedRender(db, { id: jobId, trigger: 'auto' }, FINISHED_3AM, () => 0);
  assert.equal(booked?.scheduled, true);
  assert.equal((await explainerSlots(db)).length, 1);
  const out = await hardPublishJob(db, jobId, 'tommy');
  assert.equal(out.queued, true, (out as { note?: string }).note);
  assert.equal((await db.query(`SELECT 1 FROM social_hub.publish_attempts`)).rows.length, 1, 'queued in Approval');
});