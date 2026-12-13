/**
 * A person's "Run the idea cycle now" is not the night's run (Health tab audit 2026-12-08, root cause D).
 * The cycle is stamped trigger 'click' (db/idea_cycle_trigger_2026_12_08.sql); the Health tab reads only 'auto'
 * cycles and leaves out the renders requested while a 'click' cycle ran. Offline: PGlite, no model calls.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { cycleTrigger } from '@/lib/explainers/ideas/cycle';
import type { HubQuery } from '@/lib/social-hub/db';
import { readDays } from '@/lib/social-hub/health/day/read';
import { scratchExplainersDb } from './explainers-pglite';

test('a forced cycle is stamped click, the night auto', () => {
  assert.equal(cycleTrigger({ force: true }), 'click');
  assert.equal(cycleTrigger({}), 'auto');
  assert.equal(cycleTrigger({ force: false }), 'auto');
});

test("the Health tab leaves out a person's forced cycle and the render it requested", async () => {
  const { db } = await scratchExplainersDb();
  const q: HubQuery = (text, params) => db.query(text, params) as never;
  // The night (3 AM New York, 12-01) worked. The forced cycle that evening (7:39 PM) and its render failed.
  await db.query(`INSERT INTO explainers.idea_cycles (status, mode, ny_date, started_at, finished_at)
                  VALUES ('ok', 'production', '2026-12-03', '2026-12-01T08:00:00Z', '2026-12-01T08:05:00Z')`);
  await db.query(`INSERT INTO explainers.idea_cycles (status, mode, ny_date, started_at, finished_at, trigger, error)
                  VALUES ('failed', 'production', '2026-12-01', '2026-12-02T00:39:00Z', '2026-12-02T00:50:00Z', 'click', 'Session A failed')`);
  const { rows } = await db.query<{ id: string }>(`INSERT INTO explainers.topics (title, origin) VALUES ('T', 'generated') RETURNING id`);
  await db.query(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, requested_at, error)
     VALUES ($1, 'failed', 'auto', 'production', 1, 'm', 'm', '2026-12-02T00:45:00Z', 'render failed')`,
    [rows[0]!.id],
  );
  const read = await readDays(q, '2026-12-01', '2026-12-01', new Date('2026-12-03T12:00:00Z'));
  assert.ok(!read.unread.includes('Explainer idea cycles') && !read.unread.includes('Explainer renders'), read.unread.join(', '));
  const ours = read.events.filter((e) => e.vertical === 'explainers' && e.kind === 'run');
  assert.equal(ours.length, 1, JSON.stringify(ours));
  assert.equal(ours[0]!.outcome, 'ok');
});
