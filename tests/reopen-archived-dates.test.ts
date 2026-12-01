/**
 * A date whose made post was archived or deleted is made again (lib/social-hub/reopen.ts; Lucas, 2026-11-30: "we will
 * archive a reel if it's bad. That doesn't mean we want to miss a day of posting"). Before this, the Explainers and
 * AI Drama night fills passed over any date with an `ok` run row, so the 11-29 purge left 11-30's Explainer and 12-01's
 * AI Drama slot empty for good; Stories counted a set deleted on the spine as the day's live set; Field Notes counted a
 * deleted post in review as its day's post. Offline: the real schemas on PGlite, the idea and Jev models stubbed (no
 * live Claude, no web_search, no network).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { EntryType, Questions, SystemOneResult } from '@typesafe-ai/sdk';

import type { ExplainersDb } from '@/lib/explainers/db';
import { runIdeaCycle } from '@/lib/explainers/ideas/cycle';
import type { IdeaModel } from '@/lib/explainers/ideas/generator';
import { explainerItemId } from '@/lib/explainers/publish/items';
import { saveSetting } from '@/lib/explainers/settings';
import type { IdeaScoreKey } from '@/lib/explainers/types';
import { fieldNotesFilledDates } from '@/lib/field-notes/store';
import { dramaItemId, runDramaNight } from '@/lib/reel-ai-drama/hub';
import type { JevTransport } from '@/lib/reels/jev/runner';
import { fillDates } from '@/lib/social-hub/lead';
import { madeIsGone } from '@/lib/social-hub/reopen';
import { deleteItem, rejectItem } from '@/lib/social-hub/spine';
import { rejectSetsGoneOnSpine } from '@/lib/stories/repository';
import { projectSet } from '@/lib/stories/spine';

import { scratchExplainersDb } from './explainers-pglite';
import { fakeTotalLedger } from './helpers/refill-total-fake';
import { dramaHubDb, finishedJob, pitch, setDrama } from './reel-ai-drama-hub-fixture';
import { harnessDb } from './stories-harness';

// ── The rule ────────────────────────────────────────────────────────────────

test('madeIsGone: reopens only when the night made something for the date and none of it can still post', () => {
  assert.equal(madeIsGone([]), false, 'a night that made nothing keeps its date closed (as before)');
  assert.equal(madeIsGone([{ jobStatus: 'ok', gone: true }]), true, 'its only render was archived');
  assert.equal(madeIsGone([{ jobStatus: 'failed', gone: false }]), true, 'its only render failed');
  assert.equal(madeIsGone([{ jobStatus: 'killed', gone: false }]), true);
  assert.equal(madeIsGone([{ jobStatus: 'ok', gone: false }]), false, 'a made render still waiting keeps the date');
  assert.equal(madeIsGone([{ jobStatus: 'running', gone: true }]), false, 'a render in flight keeps the date');
  assert.equal(madeIsGone([{ jobStatus: 'queued', gone: false }]), false);
  assert.equal(madeIsGone([{ jobStatus: 'ok', gone: true }, { jobStatus: 'ok', gone: false }]), false, 'one of two still alive');
  assert.equal(madeIsGone([{ jobStatus: null, gone: true }]), true, 'a placed post with no job row: the spine decides');
});

// ── Explainers ──────────────────────────────────────────────────────────────

const CYCLE_AT = new Date('2026-10-08T06:00:00Z'); // 2:00 AM New York
const [D0, D1, D2] = fillDates('2026-10-08', 2) as [string, string, string];

const BROAD: Record<IdeaScoreKey, number> = { audience_fit: 4, teachability_45s: 0, analogy_potential: 4, visual_potential: 4, accuracy_under_simplification: 1, hook_strength: 3, ai_focus: 2 };
function stubJev(): JevTransport {
  return {
    async systemOne<const Q extends Questions>(_state: EntryType, questions: Q) {
      const keys = Object.keys(questions);
      const answers: Record<string, unknown> = {};
      for (const key of keys) {
        answers[key] = keys[0] === 'duplicate_of_existing_topic' || key.startsWith('pair_')
          ? { type: 'noul', noul: 0.1 }
          : { type: 'score', score: BROAD[key as IdeaScoreKey], confidence: 1 };
      }
      return { model: 'jev-stub', answers, usage: { input_tokens: 10, output_tokens: 0 } } as unknown as SystemOneResult<Q>;
    },
  };
}
function stubIdeas(): IdeaModel {
  return {
    async writeScopes(request: { titles: string[] }) {
      return { scopes: request.titles.map((t) => `Explain ${t}.`), usage: { input_tokens: 1, output_tokens: 1 }, model: 'stub' };
    },
    async propose() {
      return { ideas: [1, 2, 3].map((n) => ({ topic_title: `Generated ${n} ${Math.random()}`, topic_scope: 'Scope.' })), usage: { input_tokens: 10, output_tokens: 10 }, model: 'stub' };
    },
  } as unknown as IdeaModel;
}

/** Explainers in Live; every date the night fills already has an `ok` cycle (an earlier night filled it). */
async function explainersFilled(): Promise<ExplainersDb> {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'auto_render', true);
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  for (const d of [D0, D1, D2]) await db.query(`INSERT INTO explainers.idea_cycles (status, mode, ny_date, finished_at) VALUES ('ok', 'development', $1::date, now())`, [d]);
  await db.query(`INSERT INTO explainers.topics (title, origin, status, weighted_score) VALUES ('Replacement topic', 'manual', 'pool', 90)`);
  return db;
}

/** The render an earlier night made for `day`, in the given job status. */
async function nightRender(db: ExplainersDb, day: string, status: 'ok' | 'running' = 'ok'): Promise<string> {
  const { rows: t } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status, weighted_score, rendered_at) VALUES ('Archived topic', 'manual', 'rendered', 10, now()) RETURNING id`,
  );
  const { rows: j } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at, spend_usd, target_date)
     VALUES ($1, $2, 'auto', 'development', 5, 'm', 'm', CASE WHEN $2 = 'ok' THEN now() END, 3.2, $3::date) RETURNING id`,
    [t[0]!.id, status, day],
  );
  if (status === 'ok') await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', 'v.mp4', 1, 'bucket')`, [j[0]!.id]);
  return j[0]!.id;
}

const cycleRows = async (db: ExplainersDb, day: string) =>
  (await db.query<{ status: string; superseded: boolean }>(
    `SELECT status, superseded_at IS NOT NULL AS superseded FROM explainers.idea_cycles WHERE ny_date = $1::date ORDER BY superseded_at NULLS LAST`,
    [day],
  )).rows.map((r) => `${r.status}${r.superseded ? '/superseded' : ''}`);

const run = (db: ExplainersDb, events: string[] = []) =>
  runIdeaCycle({ db, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q, event: (e) => events.push(e) });

test('Explainers: a date whose night render was deleted on the spine is made again by the next night', async () => {
  const db = await explainersFilled();
  const archived = await nightRender(db, D2);
  assert.ok(await deleteItem((t, p) => db.query(t, p) as never, (await explainerItemId(db, archived))!, 'lucas'));
  const events: string[] = [];
  const result = await run(db, events);
  const d2 = result.dates?.find((d) => d.nyDate === D2);
  assert.equal(d2?.status, 'ok', `the date is made again (${JSON.stringify(result.dates)})`);
  assert.ok(events.includes('date_reopened'));
  assert.deepEqual(await cycleRows(db, D2), ['ok/superseded', 'ok'], 'the old row keeps its status (health history), a new one takes the date');
  const auto = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM explainers.jobs WHERE trigger = 'auto' AND target_date = $1::date AND id <> $2`, [D2, archived])).rows[0]!.n;
  assert.equal(auto, 1, 'a replacement render is requested for that date');
  for (const d of [D0, D1]) assert.equal(result.dates?.find((x) => x.nyDate === d)?.status, 'skipped', `${d}: nothing made there, so it stays closed`);
});

test('Explainers: a render archived through its reject (spine rejection) reopens the date the same way', async () => {
  const db = await explainersFilled();
  const archived = await nightRender(db, D2);
  await rejectItem((t, p) => db.query(t, p) as never, (await explainerItemId(db, archived))!, 'lucas');
  const result = await run(db);
  assert.equal(result.dates?.find((d) => d.nyDate === D2)?.status, 'ok');
});

test('Explainers: a render still alive (made, not archived) or still rendering keeps its date closed', async () => {
  for (const status of ['ok', 'running'] as const) {
    const db = await explainersFilled();
    await nightRender(db, D2, status);
    const result = await run(db);
    const d2 = result.dates?.find((d) => d.nyDate === D2);
    assert.equal(d2?.status, 'skipped', status);
    assert.deepEqual(await cycleRows(db, D2), ['ok'], `${status}: nothing superseded`);
  }
});

test('Explainers: a second night after the remake does not make the date a third time', async () => {
  const db = await explainersFilled();
  const archived = await nightRender(db, D2);
  await deleteItem((t, p) => db.query(t, p) as never, (await explainerItemId(db, archived))!, 'lucas');
  await run(db);
  const again = await run(db);
  assert.equal(again.dates?.find((d) => d.nyDate === D2)?.status, 'skipped', 'the replacement is in flight, so the date is closed');
  assert.deepEqual(await cycleRows(db, D2), ['ok/superseded', 'ok']);
});

// ── AI Drama ────────────────────────────────────────────────────────────────

const MONDAY = new Date('2026-11-09T05:00:00Z'); // Monday 12:00 AM New York
const DD = fillDates('2026-11-09', 2) as [string, string, string];

async function dramaFilled(): Promise<{ db: ExplainersDb; archivedJob: string }> {
  const db = await dramaHubDb();
  await setDrama(db, 'auto', true);
  await setDrama(db, 'publishing_live', true);
  const { jobId } = await finishedJob(db, { trigger: 'auto', nightDate: DD[2] });
  for (const d of [DD[0], DD[1]]) await db.query(`INSERT INTO reel_ai_drama.nights (ny_date, status, quota) VALUES ($1::date, 'ok', 1)`, [d]);
  await db.query(
    `INSERT INTO reel_ai_drama.nights (ny_date, status, quota, placed, allocated) VALUES ($1::date, 'ok', 1, 1, $2::jsonb)`,
    [DD[2], JSON.stringify([{ pitchId: 'x', jobId }])],
  );
  await pitch(db, { title: 'Replacement pitch', status: 'pooled', rank: 0.9 });
  return { db, archivedJob: jobId };
}

const nightRows = async (db: ExplainersDb, day: string) =>
  (await db.query<{ status: string; superseded: boolean }>(
    `SELECT status, superseded_at IS NOT NULL AS superseded FROM reel_ai_drama.nights WHERE ny_date = $1::date ORDER BY superseded_at NULLS LAST`,
    [day],
  )).rows.map((r) => `${r.status}${r.superseded ? '/superseded' : ''}`);

test('AI Drama: a date whose night reel was deleted on the spine is made again; the deleted reel is not offered', async () => {
  const { db, archivedJob } = await dramaFilled();
  assert.ok(await deleteItem((t, p) => db.query(t, p) as never, (await dramaItemId(db, archivedJob))!, 'lucas'));
  const night = await runDramaNight({ db, now: MONDAY });
  assert.equal(night.status, 'ok', JSON.stringify(night));
  if (night.status !== 'ok') return;
  const d2 = night.dates.find((d) => d.nyDate === DD[2]);
  assert.equal(d2?.status, 'ok', JSON.stringify(night.dates));
  if (d2?.status !== 'ok') return;
  assert.equal(d2.requested.length + d2.allocated.length, 1, 'one reel for the reopened date');
  assert.ok(!d2.allocated.some((a) => a.jobId === archivedJob), 'never the deleted reel');
  assert.deepEqual(await nightRows(db, DD[2]), ['ok/superseded', 'ok']);
  for (const d of [DD[0], DD[1]]) assert.equal(night.dates.find((x) => x.nyDate === d)?.status, 'skipped');
});

test('AI Drama: a night reel still alive keeps its date closed', async () => {
  const { db } = await dramaFilled();
  const night = await runDramaNight({ db, now: MONDAY });
  const d2 = night.status === 'ok' || night.status === 'skipped' ? (night as { dates?: Array<{ nyDate: string; status: string }> }).dates?.find((d) => d.nyDate === DD[2]) : undefined;
  assert.equal(d2?.status ?? 'skipped', 'skipped');
  assert.deepEqual(await nightRows(db, DD[2]), ['ok']);
});

// ── Stories ─────────────────────────────────────────────────────────────────

test('Stories: a set deleted on the spine is rejected in stories.sets, so the day opens and it can never post', async () => {
  const { db } = await harnessDb();
  const ids = ['70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002'];
  for (const [i, id] of ids.entries()) {
    await db.query(
      `INSERT INTO stories.sets (id, series, ny_date, status, trigger, style) VALUES ($1, 'guess_the_number', $2::date, 'ready', 'auto', 'polished')`,
      [id, `2026-10-0${8 + i}`],
    );
    await projectSet(db, id);
  }
  const item = (await db.query<{ id: string }>(`SELECT id::text AS id FROM social_hub.content_items WHERE native_ref = $1`, [ids[0]])).rows[0]!.id;
  assert.ok(await deleteItem((t, p) => db.query(t, p) as never, item, 'purge'));
  assert.deepEqual(await rejectSetsGoneOnSpine(db), [ids[0]]);
  const status = async (id: string) => (await db.query<{ status: string }>(`SELECT status FROM stories.sets WHERE id = $1`, [id])).rows[0]!.status;
  assert.equal(await status(ids[0]!), 'rejected');
  assert.equal(await status(ids[1]!), 'ready', 'a set nobody deleted is untouched');
  assert.deepEqual(await rejectSetsGoneOnSpine(db), [], 'idempotent');
});

// ── Field Notes ─────────────────────────────────────────────────────────────

test('Field Notes: a post in review deleted or archived on the spine no longer fills its day', async () => {
  const seen: string[] = [];
  const q = (async (text: string) => (seen.push(text), { rows: [] })) as never;
  await fieldNotesFilledDates(q, ['2026-12-01']);
  assert.match(seen[0]!, /NOT \(p\.status = 'review' AND EXISTS \(\s*SELECT 1 FROM social_hub\.content_items ci\s+WHERE ci\.vertical IN \('field_notes'\) AND ci\.native_ref = p\.id::text/);
  assert.match(seen[0]!, /ci\.deleted_at IS NOT NULL/);
  assert.match(seen[0]!, /a\.decision = 'rejected'/);
});

test('Explainers: a date whose slots are all behind is not reopened (a daytime restart must not remake a passed day)', async () => {
  const db = await explainersFilled();
  // Today's render archived, but the run is at 9:38 PM: today's slot is gone, so nothing is made for today.
  const archived = await nightRender(db, D0);
  await deleteItem((t, p) => db.query(t, p) as never, (await explainerItemId(db, archived))!, 'lucas');
  const evening = new Date('2026-10-09T01:38:00Z'); // 9:38 PM New York, still 2026-10-08
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas(), jevTransport: stubJev(), now: evening, totalQuery: fakeTotalLedger().q });
  assert.equal(result.dates?.find((d) => d.nyDate === D0)?.status, 'skipped');
  const rows = await cycleRows(db, D0);
  assert.deepEqual(rows.filter((r) => r.startsWith('ok')), ['ok'], 'the old cycle stays the date\'s, nothing superseded');
  const remade = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM explainers.jobs WHERE target_date = $1::date AND id <> $2`, [D0, archived])).rows[0]!.n;
  assert.equal(remade, 0, 'no render for a passed day');
});
