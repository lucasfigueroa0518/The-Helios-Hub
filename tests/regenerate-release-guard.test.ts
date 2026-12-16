/**
 * D6 (2026-12-15): a post never posts mid-regenerate. A due slot whose post is being regenerated waits (stays
 * scheduled, no attempt), and the next pass after the regenerate ends releases it. Offline: the real schema files on
 * PGlite, no Meta, no model.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { PGlite } from '@electric-sql/pglite';

import type { Queryable } from '@/lib/explainers/db';
import { releaseDueSchedules as releaseExplainers, scheduleApproved } from '@/lib/explainers/publish/schedule';
import { saveFeedback } from '@/lib/explainers/repository';
import { REGENERATING_REFS_SQL, regeneratingRefs, waitsForRegenerate } from '@/lib/publishing/regenerating';
import { releaseDueSchedules as releaseReels, schedulePostIdea } from '@/lib/reels/publish/schedule';
import { approveItem } from '@/lib/social-hub/spine';
import { carouselItemId } from '@/lib/social/overnight/items';
import { releaseDueSchedules as releaseCarousels, schedulePost } from '@/lib/social/overnight/schedule';
import type { Query } from '@/lib/social/store/pg';

import { scratchExplainersDb } from './explainers-pglite';
import { openHubTestDb } from './fixtures/social-hub/pglite';

const NOW = new Date('2026-10-08T07:30:00Z');

test('the rule: only a ref in the regenerating set waits; a type with no Regenerate, or an unreadable schema, reads as none', async () => {
  assert.equal(waitsForRegenerate('a', new Set(['a'])), true);
  assert.equal(waitsForRegenerate('b', new Set(['a'])), false);
  assert.equal(waitsForRegenerate(null, new Set(['a'])), false);
  for (const v of ['stories', 'last_few_days', 'field_notes', 'wild_card'] as const) {
    assert.equal(REGENERATING_REFS_SQL[v], undefined, v);
    assert.equal((await regeneratingRefs(async () => { throw new Error('must not be read'); }, v)).size, 0);
  }
  assert.equal((await regeneratingRefs(async () => { throw new Error('no such schema'); }, 'carousels')).size, 0);
});

// ── Carousels (releaseDueFor: also AI Events, Field Notes, Last Few Days, Wild Card) ──

const schemaSql = (file: string) =>
  fs.readFileSync(path.join(process.cwd(), 'db', file), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('\\')).join('\n');

async function carouselDb(): Promise<Query> {
  const pg = new PGlite();
  await pg.exec(schemaSql('social_schema.sql'));
  await pg.exec(schemaSql('social_hub_schema.sql'));
  return async (text, params) => ({ rows: (await pg.query(text, params)).rows as any[] });
}

test('carousels: an approved due slot waits while its one-story rerun is open, then is released', async () => {
  const query = await carouselDb();
  const { rows } = await query(
    `INSERT INTO social.posts (slug, story_id, title, status, render, slide_objects)
     VALUES ('regen-1', 'story-regen-1', 't', 'review', $1::jsonb, $2::jsonb) RETURNING id`,
    [JSON.stringify({ caption: 'A caption.', attributionBlock: 'Photo: Someone', slides: [] }), JSON.stringify(['a.jpg', 'b.jpg', 'c.jpg'].map((f) => `posts/regen-1/${f}`))],
  );
  const postId = rows[0].id as string;
  assert.equal((await schedulePost(query, postId, 'auto', NOW, undefined, () => 0)).scheduled, true);
  await approveItem(query, (await carouselItemId(query, postId))!, 'user');
  await query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute' WHERE status = 'scheduled'`);
  await query(`INSERT INTO social.rerun_requests (post_id, story_id, status) VALUES ($1, 'story-regen-1', 'running')`, [postId]);

  assert.deepEqual([...(await regeneratingRefs(query, 'carousels'))], [postId]);
  assert.equal(await releaseCarousels(query, { requireApproval: true }), 0);
  const held = (await query(`SELECT status, error FROM social_hub.schedule WHERE vertical = 'carousels'`)).rows[0];
  assert.deepEqual([held.status, held.error], ['scheduled', null], 'kept waiting, untouched');
  assert.equal(Number((await query(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0].n), 0);

  // The rerun ended: the slot is no longer held, so the usual rules release it.
  await query(`UPDATE social.rerun_requests SET status = 'ok', finished_at = now()`);
  await releaseCarousels(query, { requireApproval: true });
  const after = (await query(`SELECT status FROM social_hub.schedule WHERE vertical = 'carousels'`)).rows[0];
  assert.notEqual(after.status, 'scheduled');
});

// ── Explainers ──

async function approvedRender(db: Queryable): Promise<{ topicId: string; jobId: string }> {
  const { rows: t } = await db.query<{ id: string }>(`INSERT INTO explainers.topics (title, origin, status) VALUES ('What is an API?', 'manual', 'rendered') RETURNING id`);
  const { rows: j } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at, requested_at)
     VALUES ($1, 'ok', 'click', 'development', 5, 'm', 'm', now(), now() - interval '1 hour') RETURNING id`,
    [t[0]!.id],
  );
  const jobId = j[0]!.id;
  await db.query(`UPDATE explainers.jobs SET target_date = '2026-10-08'::date WHERE id = $1`, [jobId]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 5000000, 'bucket')`, [jobId, `jobs/${jobId}/video.mp4`]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, content) VALUES ($1, 'post_caption', 'The door between two programs.')`, [jobId]);
  await saveFeedback(db, { jobId, verdict: 'approved', tags: [] });
  return { topicId: t[0]!.id, jobId };
}

test('explainers: a due slot waits while a newer render of its topic is queued, then is released', async () => {
  const { db } = await scratchExplainersDb();
  const { topicId, jobId } = await approvedRender(db);
  await scheduleApproved(db, new Date('2026-10-08T12:00:00Z'), () => 0);
  await db.query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute'`);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model)
     VALUES ($1, 'requested', 'click', 'development', 5, 'm', 'm') RETURNING id`,
    [topicId],
  );
  assert.deepEqual([...(await regeneratingRefs((t, p) => db.query(t, p), 'explainers'))], [jobId]);
  assert.equal(await releaseExplainers(db), 0);
  const slot = async () => (await db.query<{ status: string }>(`SELECT status FROM social_hub.schedule WHERE vertical = 'explainers'`)).rows[0]!.status;
  assert.equal(await slot(), 'scheduled');
  assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n), 0);

  // The new render stopped (failed): nothing is regenerating any more, and the slot goes out as before.
  await db.query(`UPDATE explainers.jobs SET status = 'failed' WHERE id = $1`, [rows[0]!.id]);
  assert.equal(await releaseExplainers(db), 1);
});

// ── Text on Screen ──

const IDEA = '61000000-0000-4000-8000-000000000001';
const SLATE = '61000000-0000-4000-8000-000000000002';
const VIDEO = '61000000-0000-4000-8000-000000000003';
const RUN = '61000000-0000-4000-8000-000000000004';

test('text on screen: a due slot waits while its idea’s reel is being rebuilt (finish request active)', async () => {
  const { pg } = await openHubTestDb();
  (globalThis as { __outreachHubPool?: unknown }).__outreachHubPool = {
    query: (text: string, params?: unknown[]) => pg.query(text, params as unknown[]),
  };
  await pg.exec(`
    INSERT INTO reels.runs (id, trigger, status) VALUES ('${RUN}', 'scheduled', 'ok');
    INSERT INTO reels.post_ideas (id) VALUES ('${IDEA}');
    INSERT INTO reels.score_slates (id, run_id, ny_date, scored_at, pass1_version, pass2_version) VALUES ('${SLATE}', '${RUN}', '2026-10-08', now(), 'p1', 'p2');
    INSERT INTO reels.idea_copy (slate_id, post_idea_id, prompt_version, model, bucket, framework, status, caption, call_to_action, hashtags)
    VALUES ('${SLATE}', '${IDEA}', 'v1', 'm', 'b', 'f', 'ok', 'A new model shipped today.', 'Follow for more.', ARRAY['#ai']);
    INSERT INTO reels.video_jobs (id, post_idea_id, slate_id, status, finished_at, video_storage_path)
    VALUES ('${VIDEO}', '${IDEA}', '${SLATE}', 'ok', now(), 'videos/x.mp4');
    INSERT INTO reels.song_picks (video_job_id, post_idea_id, status, finished_at, picked_audio_id, picked_title, picked_artist)
    VALUES ('${VIDEO}', '${IDEA}', 'ok', now(), 'aud-7', 'Song', 'Artist');
    INSERT INTO reels.settings (key, value) VALUES ('require_approval', 'false'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    INSERT INTO reels.finish_requests (post_idea_id, slate_id, status) VALUES ('${IDEA}', '${SLATE}', 'active');`);
  assert.equal((await schedulePostIdea(IDEA, 'auto', null, NOW)).scheduled, true);
  await pg.exec(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute' WHERE status = 'scheduled'`);
  assert.equal(await releaseReels(), 0);
  const row = (await pg.query<{ status: string }>(`SELECT status FROM social_hub.schedule`)).rows[0]!;
  assert.equal(row.status, 'scheduled', 'kept waiting');
  assert.equal((await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n, 0);
});

// ── Review M3: a superseded version never posts, in any state ──

test('explainers (Live, M3): after Regenerate, the old render re-booked by the ring is cancelled at its slot, never posted; the new one posts', async () => {
  const { scheduleJob } = await import('@/lib/explainers/publish/schedule');
  const { SUPERSEDED_NOTE, supersededRefs } = await import('@/lib/publishing/regenerating');
  const { db } = await scratchExplainersDb();
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const { topicId, jobId: oldId } = await approvedRender(db);
  // Regenerate took the old one out of approval; the new render of the same topic finished.
  await db.query(`DELETE FROM social_hub.approvals`);
  await db.query(`DELETE FROM explainers.feedback`);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at, requested_at, target_date)
     VALUES ($1, 'ok', 'click', 'development', 5, 'm', 'm', now(), now(), '2026-10-08') RETURNING id`,
    [topicId],
  );
  const newId = rows[0]!.id;
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 5000000, 'bucket')`, [newId, `jobs/${newId}/video.mp4`]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, content) VALUES ($1, 'post_caption', 'The new version.')`, [newId]);
  assert.deepEqual([...(await supersededRefs((t, p) => db.query(t, p), 'explainers', [oldId, newId]))], [oldId]);

  // Live books unreviewed renders: only the new one (the old one is superseded).
  const at = new Date('2026-10-08T12:00:00Z');
  assert.equal(await scheduleApproved(db, at, () => 0), 1);
  const booked = await db.query<{ ref: string }>(`SELECT ci.native_ref AS ref FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id WHERE s.vertical = 'explainers' AND s.status = 'scheduled'`);
  assert.deepEqual(booked.rows.map((r) => r.ref), [newId]);
  // The night ring (or a hand) books the old version again anyway.
  assert.equal((await scheduleJob(db, oldId, 'auto', at, '2026-10-08', () => 0)).scheduled, true);
  await db.query(`UPDATE social_hub.schedule SET publish_at = now() - interval '1 minute' WHERE status = 'scheduled'`);
  assert.equal(await releaseExplainers(db), 1, 'only the new version is released');
  const slots = (await db.query<{ ref: string; status: string; error: string | null }>(
    `SELECT ci.native_ref AS ref, s.status, s.error FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id WHERE s.vertical = 'explainers'`,
  )).rows;
  assert.deepEqual(slots.find((s) => s.ref === oldId), { ref: oldId, status: 'cancelled', error: SUPERSEDED_NOTE });
  assert.notEqual(slots.find((s) => s.ref === newId)!.status, 'cancelled');
  const attempts = await db.query<{ ref: string }>(`SELECT ci.native_ref AS ref FROM social_hub.publish_attempts p JOIN social_hub.content_items ci ON ci.id = p.content_item_id`);
  assert.deepEqual(attempts.rows.map((r) => r.ref), [newId], 'the old version never posts');
});

test('stale regenerate (S1): a request older than REGENERATE_STALE_HOURS holds nothing; a failed read is logged and reads as none', async () => {
  const { REGENERATE_STALE_HOURS, supersededRefs } = await import('@/lib/publishing/regenerating');
  assert.equal(REGENERATE_STALE_HOURS, 6);
  const query = await carouselDb();
  const { rows } = await query(`INSERT INTO social.posts (slug, story_id, title, status, render) VALUES ('stale-1', 'story-stale', 't', 'review', '{}'::jsonb) RETURNING id`);
  await query(`INSERT INTO social.rerun_requests (post_id, story_id, status, requested_at) VALUES ($1, 'story-stale', 'running', now() - interval '7 hours')`, [rows[0].id]);
  assert.equal((await regeneratingRefs(query, 'carousels')).size, 0, 'a 7-hour-old rerun no longer holds the slot');
  await query(`UPDATE social.rerun_requests SET requested_at = now() - interval '5 hours'`);
  assert.equal((await regeneratingRefs(query, 'carousels')).size, 1);
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (m: string) => warned.push(String(m));
  try {
    assert.equal((await regeneratingRefs(async () => { throw new Error('no such schema'); }, 'explainers')).size, 0);
    assert.equal((await supersededRefs(async () => { throw new Error('no such schema'); }, 'explainers', ['x'])).size, 0);
  } finally {
    console.warn = warn;
  }
  assert.equal(warned.length, 2);
  assert.match(warned[0]!, /regenerating.*explainers.*no such schema/);
});

test('hard publish (S2): refused with 409 while the post regenerates; nothing recorded; allowed once the new render ends', async () => {
  const { hardPublishJob } = await import('@/lib/explainers/publish/publish');
  const { REGENERATING_PUBLISH_NOTE } = await import('@/lib/publishing/regenerating');
  const { db } = await scratchExplainersDb();
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const { topicId, jobId } = await approvedRender(db);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model)
     VALUES ($1, 'running', 'click', 'development', 5, 'm', 'm') RETURNING id`,
    [topicId],
  );
  const out = await hardPublishJob(db, jobId, 'tommy');
  assert.deepEqual(out, { queued: false, note: REGENERATING_PUBLISH_NOTE, terminal: false, status: 409 });
  assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0]!.n), 0);
  await db.query(`UPDATE explainers.jobs SET status = 'failed' WHERE id = $1`, [rows[0]!.id]);
  assert.equal((await hardPublishJob(db, jobId, 'tommy')).queued, true);
});
