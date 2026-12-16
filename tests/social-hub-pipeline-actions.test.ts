/** Social Hub P2-M3: the pipeline-owned action functions, on PGlite with the real schemas. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { hardPublishJob } from '@/lib/explainers/publish/publish';
import { requestRerender } from '@/lib/explainers/repository';
import { DEFAULT_SETTINGS } from '@/lib/explainers/settings';
import { HARD_PUBLISH_NOTE, hardPublishPost } from '@/lib/social/overnight/schedule';

import { openHubTestDb } from './fixtures/social-hub/pglite';
import { IDS, seedHubFixture } from './fixtures/social-hub/seed';

async function db() {
  const { pg, query } = await openHubTestDb();
  await seedHubFixture(pg);
  // Carousels and Explainers Live (D16): Hard publish posts only then (each core function refuses otherwise).
  await pg.exec(`
    INSERT INTO social.settings (key, value) VALUES ('auto_run', 'true'::jsonb), ('publishing_live', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    INSERT INTO explainers.settings (key, value) VALUES ('auto_render', 'true'::jsonb), ('publishing_live', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`);
  const q = (text: string, params?: unknown[]) => query(text, params) as Promise<{ rows: any[] }>;
  const run = <T,>(text: string, params?: unknown[]) => query<T>(text, params);
  const explainers = {
    query: run,
    transaction: async <T,>(fn: (tx: { query: typeof run }) => Promise<T>) => {
      await pg.exec('BEGIN');
      try {
        const out = await fn({ query: run });
        await pg.exec('COMMIT');
        return out;
      } catch (error) {
        await pg.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { pg, q, explainers };
}

test('carousel hard publish: the waiting slot is approved and closed with the reason, then a force attempt is queued', async () => {
  const { pg, q } = await db();
  await pg.exec(`
    UPDATE social.posts SET slide_objects = '["a.jpg","b.jpg","c.jpg"]'::jsonb WHERE id = '${IDS.socPost2}';
    INSERT INTO social_hub.content_items (id, vertical, format, native_ref, idea_ref)
    VALUES ('30000000-0000-4000-8000-000000000042', 'carousels', 'feed', '${IDS.socPost2}', 'story-2');
    INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source)
    VALUES ('30000000-0000-4000-8000-000000000042', 'carousels', '2026-10-09', 'morning', '2026-10-09T13:20:00Z', 'scheduled', 'auto');`);
  const out = await hardPublishPost(q as never, IDS.socPost2);
  const slot = (await pg.query<{ status: string; error: string; approved_at: string | null }>(`
    SELECT s.status, s.error, a.decided_at AS approved_at
      FROM social_hub.schedule s LEFT JOIN social_hub.approvals a ON a.content_item_id = s.content_item_id AND a.decision = 'approved'
     WHERE s.content_item_id = '30000000-0000-4000-8000-000000000042'`)).rows[0]!;
  assert.equal(slot.status, 'cancelled');
  assert.equal(slot.error, HARD_PUBLISH_NOTE);
  assert.ok(slot.approved_at, 'the click is the approval (SH-17)');
  if (out.queued) {
    const attempt = (await pg.query<{ trigger: string }>(`SELECT trigger FROM social_hub.publish_attempts WHERE content_item_id = '30000000-0000-4000-8000-000000000042'`)).rows[0]!;
    assert.equal(attempt.trigger, 'force');
  } else {
    assert.ok(out.note, 'a refusal comes back with its reason');
  }
});

test('explainer hard publish: an unreviewed render is recorded approved (Approval or Live, D1); Paused refuses; a rejected one is refused', async () => {
  const { pg, explainers } = await db();
  // Paused (Generate off, Live off): refused before anything is recorded.
  await pg.exec(`UPDATE explainers.settings SET value = 'false'::jsonb WHERE key IN ('auto_render', 'publishing_live')`);
  assert.equal((await hardPublishJob(explainers as never, IDS.job2, 'tommy@helios.test')).queued, false);
  assert.equal((await pg.query(`SELECT 1 FROM explainers.feedback WHERE job_id = '${IDS.job2}'`)).rows.length, 0, 'nothing recorded while Paused');
  // Approval (Generate on, Live off): Hard publish works (D1).
  await pg.exec(`UPDATE explainers.settings SET value = 'true'::jsonb WHERE key = 'auto_render'`);
  const out = await hardPublishJob(explainers as never, IDS.job2, 'tommy@helios.test');
  const fb = (await pg.query<{ verdict: string; note: string; created_by: string }>(`SELECT verdict, note, created_by FROM explainers.feedback WHERE job_id = '${IDS.job2}'`)).rows[0]!;
  assert.deepEqual([fb.verdict, fb.created_by], ['approved', 'tommy@helios.test']);
  assert.match(fb.note, /Hard publish/);
  assert.equal(out.queued, false, 'the video is still local here, so the publisher refuses: never posted unready');
  await pg.exec(`UPDATE explainers.feedback SET verdict = 'rejected' WHERE job_id = '${IDS.job2}'`);
  const rejected = await hardPublishJob(explainers as never, IDS.job2, 'tommy@helios.test');
  assert.deepEqual([rejected.queued, (rejected as { note: string }).note], [false, 'This render was rejected in review.']);
});

test('explainer hard regenerate: a rendered topic can render again; a cap refusal restores the topic', async () => {
  const { pg, explainers } = await db();
  // A topic that went out is done (idea pool standard, 2026-10-21): the fixture's topic 1 was posted, so it is refused until that is undone here.
  assert.deepEqual(await requestRerender(explainers as never, { topicId: IDS.topic1, settings: DEFAULT_SETTINGS }), { ok: false, reason: 'topic_published' });
  await pg.exec(`UPDATE social_hub.publish_attempts SET status = 'failed' WHERE content_item_id IN (SELECT id FROM social_hub.content_items WHERE vertical = 'explainers' AND idea_ref = '${IDS.topic1}')`);
  const ok = await requestRerender(explainers as never, { topicId: IDS.topic1, settings: DEFAULT_SETTINGS });
  assert.equal(ok.ok, true);
  assert.equal((await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM explainers.jobs WHERE topic_id = '${IDS.topic1}' AND status = 'requested'`)).rows[0]!.n, 1);
  await pg.exec(`UPDATE explainers.jobs SET status = 'ok' WHERE status = 'requested'; UPDATE explainers.topics SET status = 'rendered' WHERE id = '${IDS.topic1}';`);
  const capped = await requestRerender(explainers as never, { topicId: IDS.topic1, settings: { ...DEFAULT_SETTINGS, mode: 'production', daily_render_cap: 0 } });
  assert.equal(capped.ok, false);
  assert.equal((await pg.query<{ status: string }>(`SELECT status FROM explainers.topics WHERE id = '${IDS.topic1}'`)).rows[0]!.status, 'rendered');
});
