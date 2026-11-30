/**
 * Slot ring, round 2 for Explainers and AI Drama (planning/Social Hub/2026-11-29-slotting/CONTRACT.md, R1 and R2).
 *  - R1: outside the night fill (scheduleApproved / scheduleApprovedDrama, every worker loop) a made post books only
 *    onto its own target day still ahead, when that day has a free slot. A post whose day passed (a rejoin) or that has
 *    no day is booked only by the night's ring.
 *  - R2: an unmade winner that cannot be made (render or spend cap, refused request) takes no seat; the fill goes on
 *    down the ring, where a made post can take the seat.
 * Offline: the real schemas on PGlite with stubbed queries where a step must fail; the idea and Jev models stubbed
 * (no live Claude, no web_search, no network).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { EntryType, Questions, SystemOneResult } from '@typesafe-ai/sdk';

import { REJOIN_SINCE } from '@/lib/content-type/unslot';
import type { ExplainersDb } from '@/lib/explainers/db';
import { runIdeaCycle } from '@/lib/explainers/ideas/cycle';
import type { IdeaModel } from '@/lib/explainers/ideas/generator';
import { explainerItemId } from '@/lib/explainers/publish/items';
import { scheduleApproved } from '@/lib/explainers/publish/schedule';
import { saveFeedback } from '@/lib/explainers/repository';
import { saveSetting } from '@/lib/explainers/settings';
import type { IdeaScoreKey } from '@/lib/explainers/types';
import { dramaItemId, runDramaNight, scheduleApprovedDrama, setDramaVerdict } from '@/lib/reel-ai-drama/hub';
import { fillDates } from '@/lib/social-hub/lead';
import type { JevTransport } from '@/lib/reels/jev/runner';

import { scratchExplainersDb } from './explainers-pglite';
import { fakeTotalLedger } from './helpers/refill-total-fake';
import { dramaHubDb, finishedJob, pitch, setDrama } from './reel-ai-drama-hub-fixture';

// ── Explainers ──────────────────────────────────────────────────────────────

const CYCLE_AT = new Date('2026-10-08T06:00:00Z'); // 2:00 AM New York
const NOON = new Date('2026-10-08T16:00:00Z'); // 12:00 PM New York, before both windows
const TODAY = '2026-10-08';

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

async function poolTopic(db: ExplainersDb, title: string, score: number): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status, weighted_score) VALUES ($1, 'manual', 'pool', $2) RETURNING id`,
    [title, score],
  );
  return rows[0]!.id;
}

async function renderedTopic(db: ExplainersDb, title: string, score: number, opts: { approved?: boolean; target?: string } = {}) {
  const { rows: t } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status, weighted_score, rendered_at) VALUES ($1, 'manual', 'rendered', $2, now()) RETURNING id`,
    [title, score],
  );
  const { rows: j } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at, spend_usd)
     VALUES ($1, 'ok', 'auto', 'development', 5, 'm', 'm', now() - interval '1 day', 3.2) RETURNING id`,
    [t[0]!.id],
  );
  if (opts.target) await db.query(`UPDATE explainers.jobs SET target_date = $2::date WHERE id = $1`, [j[0]!.id, opts.target]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', 'v.mp4', 1, 'bucket')`, [j[0]!.id]);
  if (opts.approved) await saveFeedback(db, { jobId: j[0]!.id, verdict: 'approved', tags: [] });
  return { topicId: t[0]!.id, jobId: j[0]!.id };
}

async function explainerPastSlot(db: ExplainersDb, jobId: string, day: string) {
  const itemId = (await explainerItemId(db, jobId))!;
  await db.query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, error, created_at)
     VALUES ($1, 'explainers', $2::date, 'afternoon', ($2::date + time '18:00') AT TIME ZONE 'UTC', 'cancelled', 'auto', 'slot-passed', $3::timestamptz)`,
    [itemId, day, new Date(Date.parse(REJOIN_SINCE) + 3_600_000).toISOString()],
  );
}

/** Explainers in Approval (or Live); the two dates ahead already filled, so a night fills today only. */
async function explainersOn(live = false): Promise<ExplainersDb> {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'auto_render', true);
  if (live) await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  await db.query(`INSERT INTO explainers.idea_cycles (status, mode, ny_date, finished_at) VALUES ('ok', 'development', '2026-10-09', now()), ('ok', 'development', '2026-10-10', now())`);
  return db;
}

const explainerDays = async (db: ExplainersDb, jobId: string) => {
  const itemId = (await explainerItemId(db, jobId))!;
  return (await db.query<{ d: string }>(
    `SELECT ny_date::text AS d FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'scheduled' ORDER BY publish_at`,
    [itemId],
  )).rows.map((r) => r.d);
};

test('R1 Explainers: scheduleApproved leaves a rejoined render (day passed) and a dayless one to the ring', async () => {
  const db = await explainersOn();
  const rejoined = await renderedTopic(db, 'Rejoined', 90, { approved: true, target: '2026-10-05' });
  await explainerPastSlot(db, rejoined.jobId, '2026-10-05');
  const dayless = await renderedTopic(db, 'Dayless', 80, { approved: true });
  assert.equal(await scheduleApproved(db, NOON, () => 0), 0, 'nothing booked by approval time');
  assert.deepEqual(await explainerDays(db, rejoined.jobId), []);
  assert.deepEqual(await explainerDays(db, dayless.jobId), []);
});

test('R1 Explainers: scheduleApproved books an approved render on its own free day ahead, that day only', async () => {
  const db = await explainersOn();
  const ahead = await renderedTopic(db, 'Ahead', 90, { approved: true, target: '2026-10-10' });
  assert.equal(await scheduleApproved(db, NOON, () => 0), 1);
  assert.deepEqual(await explainerDays(db, ahead.jobId), ['2026-10-10']);
});

test('R1 Explainers: an approved render whose own day is full is not pushed to a later day', async () => {
  const db = await explainersOn();
  // Two windows a day: two renders take 2026-10-10, the third made for it finds no window and waits for the ring.
  const a = await renderedTopic(db, 'A', 90, { approved: true, target: '2026-10-10' });
  const b = await renderedTopic(db, 'B', 85, { approved: true, target: '2026-10-10' });
  const c = await renderedTopic(db, 'C', 80, { approved: true, target: '2026-10-10' });
  assert.equal(await scheduleApproved(db, NOON, () => 0), 2);
  assert.deepEqual([...(await explainerDays(db, a.jobId)), ...(await explainerDays(db, b.jobId))], ['2026-10-10', '2026-10-10']);
  assert.deepEqual(await explainerDays(db, c.jobId), [], 'never the next free day by approval order');
});

test('R1 Explainers: the night ring books the rejoined render scheduleApproved left alone', async () => {
  const db = await explainersOn(true);
  const rejoined = await renderedTopic(db, 'Rejoined 95', 95, { approved: true, target: '2026-10-05' });
  await explainerPastSlot(db, rejoined.jobId, '2026-10-05');
  await poolTopic(db, 'Idea 50', 50);
  assert.equal(await scheduleApproved(db, CYCLE_AT, () => 0), 0);
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.allocated.map((a) => [a.jobId, a.scheduled?.scheduled]), [[rejoined.jobId, true]]);
  assert.deepEqual(await explainerDays(db, rejoined.jobId), [TODAY], 'booked by the ring on the day it fills');
});

test('R2 Explainers: over the render cap an unmade winner leaves its seat; a lower made render takes it', async () => {
  const db = await explainersOn(true);
  await saveSetting(db, 'daily_render_cap', 1);
  const first = await poolTopic(db, 'Idea 99', 99);
  const overCap = await poolTopic(db, 'Idea 98', 98);
  const made = await renderedTopic(db, 'Made 50', 50);
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.renders, [first]);
  assert.ok(!result.renders.includes(overCap));
  assert.deepEqual(result.allocated.map((a) => [a.jobId, a.scheduled?.scheduled]), [[made.jobId, true]], 'the open seat went to the made render');
});

test('R2 Explainers: a refused request takes no seat and the fill continues down the ring', async () => {
  const db = await explainersOn(true);
  const refused = await poolTopic(db, 'Refused 99', 99);
  const next = await poolTopic(db, 'Next 98', 98);
  const made = await renderedTopic(db, 'Made 50', 50);
  // The refused topic is never promoted, so requestRender refuses it (topic_not_renderable).
  const real = db.query.bind(db);
  const stub = Object.assign(Object.create(db), {
    query: (text: string, params?: unknown[]) =>
      /SET status = 'promoted'/.test(text) && Array.isArray(params) && params[0] === refused
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : real(text, params as never),
  }) as ExplainersDb;
  const events: string[] = [];
  const result = await runIdeaCycle({ db: stub, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q, event: (e) => events.push(e) });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.ok(events.includes('night_request_refused'));
  assert.deepEqual(result.renders, [next], 'the next topic is rendered');
  assert.deepEqual(result.allocated.map((a) => a.jobId), [made.jobId], 'and the made render fills the other seat');
  const status = (await db.query<{ status: string }>(`SELECT status FROM explainers.topics WHERE id = $1`, [refused])).rows[0]!.status;
  assert.equal(status, 'pool', 'the refused topic is back in the pool, not stranded as promoted');
});

// ── AI Drama ────────────────────────────────────────────────────────────────

const MONDAY = new Date('2026-11-09T15:00:00Z'); // Monday 10:00 New York
const DATES = fillDates('2026-11-09', 2);

async function dramaOn(db: ExplainersDb) {
  await setDrama(db, 'auto', true);
  await setDrama(db, 'publishing_live', true);
}

async function madeReel(db: ExplainersDb, title: string, rank: number, opts: { approved?: boolean; nightDate?: string } = {}) {
  const pitchId = await pitch(db, { title, status: 'made', rank });
  const { jobId } = await finishedJob(db, { pitchId, trigger: 'auto', ...(opts.nightDate ? { nightDate: opts.nightDate } : {}) });
  if (opts.approved) await setDramaVerdict(db, jobId, 'approved', 'lucas');
  return { pitchId, jobId };
}

async function dramaPastSlot(db: ExplainersDb, jobId: string, day: string) {
  const itemId = (await dramaItemId(db, jobId))!;
  await db.query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, error, created_at)
     VALUES ($1, 'reel_ai_drama', $2::date, 'evening', ($2::date + time '23:00') AT TIME ZONE 'UTC', 'cancelled', 'auto', 'slot-passed', $3::timestamptz)`,
    [itemId, day, new Date(Date.parse(REJOIN_SINCE) + 3_600_000).toISOString()],
  );
}

const dramaDays = async (db: ExplainersDb, jobId: string) =>
  (await db.query<{ d: string }>(
    `SELECT s.ny_date::text AS d FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id
      WHERE ci.native_ref = $1 AND s.status = 'scheduled' ORDER BY s.publish_at`,
    [jobId],
  )).rows.map((r) => r.d);

const nightJobs = async (db: ExplainersDb) =>
  (await db.query<{ pitch_id: string }>(`SELECT pitch_id::text AS pitch_id FROM reel_ai_drama.jobs WHERE trigger = 'auto' AND status <> 'ok' ORDER BY night_date`)).rows.map((r) => r.pitch_id);

test('R1 AI Drama: scheduleApprovedDrama leaves a rejoined reel and a dayless one to the ring; books one on its own day ahead', async () => {
  const db = await dramaHubDb();
  await dramaOn(db);
  const rejoined = await madeReel(db, 'Rejoined', 0.9, { approved: true, nightDate: '2026-11-05' });
  await dramaPastSlot(db, rejoined.jobId, '2026-11-05');
  const dayless = await madeReel(db, 'Dayless', 0.8, { approved: true });
  const ahead = await madeReel(db, 'Ahead', 0.7, { approved: true, nightDate: DATES[2] });
  assert.equal(await scheduleApprovedDrama(db, MONDAY, () => 0), 1);
  assert.deepEqual(await dramaDays(db, ahead.jobId), [DATES[2]]);
  assert.deepEqual(await dramaDays(db, rejoined.jobId), []);
  assert.deepEqual(await dramaDays(db, dayless.jobId), []);
});

test('R1 AI Drama: the night ring books the rejoined reel scheduleApprovedDrama left alone', async () => {
  const db = await dramaHubDb();
  await dramaOn(db);
  const rejoined = await madeReel(db, 'Rejoined', 0.99, { approved: true, nightDate: '2026-11-05' });
  await dramaPastSlot(db, rejoined.jobId, '2026-11-05');
  assert.equal(await scheduleApprovedDrama(db, MONDAY, () => 0), 0);
  const night = await runDramaNight({ db, now: MONDAY });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  assert.deepEqual(night.allocated.map((a) => a.jobId), [rejoined.jobId]);
  assert.deepEqual(await dramaDays(db, rejoined.jobId), [DATES[0]], 'booked by the ring on the first date it fills');
});

/**
 * The db with `answer` standing in for the queries it matches. `transaction` is cleared so requestDramaJob's
 * transaction runs through this query (BEGIN/COMMIT on the one connection) and the stub sees its reads.
 */
function stubbed(db: ExplainersDb, answer: (text: string, params?: unknown[]) => { rows: unknown[] } | null): ExplainersDb {
  const real = db.query.bind(db);
  return Object.assign(Object.create(db), {
    transaction: undefined,
    query: (text: string, params?: unknown[]) => {
      const hit = answer(text, params);
      return hit ? Promise.resolve({ ...hit, rowCount: hit.rows.length }) : real(text, params as never);
    },
  }) as ExplainersDb;
}

/** Requesting `pitchId` is refused: its locked pitch row reads as gone (`not_found`). */
const refusingRequest = (db: ExplainersDb, pitchId: string) =>
  stubbed(db, (text, params) => (/FROM reel_ai_drama\.pitches WHERE id = \$1 FOR UPDATE/.test(text) && params?.[0] === pitchId ? { rows: [] } : null));

/** Every request meets the day's render cap (the night's own pre-check reads spend only, so each date still runs). */
const refusingCap = (db: ExplainersDb) =>
  stubbed(db, (text) => (/SELECT count\(\*\) AS n FROM reel_ai_drama\.jobs j/.test(text) ? { rows: [{ n: 99 }] } : null));

test('R2 AI Drama: a refused request takes no seat; the next pitch is made and a made reel books the later date', async () => {
  const db = await dramaHubDb();
  await dramaOn(db);
  const refused = await pitch(db, { title: 'Refused', rank: 0.99 });
  const next = await pitch(db, { title: 'Next', rank: 0.9 });
  const made = await madeReel(db, 'Made', 0.5);
  const logs: string[] = [];
  const night = await runDramaNight({ db: refusingRequest(db, refused), now: MONDAY, log: (e) => logs.push(e) });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  assert.ok(logs.includes('night_request_refused'));
  const made1 = await nightJobs(db);
  assert.ok(!made1.includes(refused));
  assert.equal(made1[0], next, 'the refused pitch left the first seat to the next pitch');
  assert.ok(night.allocated.some((a) => a.jobId === made.jobId), 'the made reel still takes a seat');
});

test('R2 AI Drama: at the render cap an unmade winner leaves the seat; a lower made reel fills it', async () => {
  const db = await dramaHubDb();
  await dramaOn(db);
  await pitch(db, { title: 'Capped', rank: 0.99 });
  const made = await madeReel(db, 'Made', 0.1);
  const night = await runDramaNight({ db: refusingCap(db), now: MONDAY });
  assert.equal(night.status, 'ok');
  if (night.status !== 'ok') return;
  assert.deepEqual(night.requested, []);
  assert.deepEqual(night.allocated.map((a) => a.jobId), [made.jobId]);
  assert.deepEqual(await dramaDays(db, made.jobId), [DATES[0]], 'the seat on the first date went to the made reel');
});

test('R2 Explainers: a topic refused at the cap goes back to the pool and the made render takes the seat', async () => {
  const db = await explainersOn(true);
  const capped = await poolTopic(db, 'Capped 99', 99);
  const made = await renderedTopic(db, 'Made 50', 50);
  // The night's own pre-check reads spend once (0, under the cap); the request's check inside its transaction reads it at the cap.
  let spendReads = 0;
  const real = db.query.bind(db);
  const stub = Object.assign(Object.create(db), {
    transaction: async <R>(fn: (tx: ExplainersDb) => Promise<R>) => fn(stub),
    query: (text: string, params?: unknown[]) =>
      /explainers\.(cost_events|costs)/.test(text) && /sum\(/i.test(text) && ++spendReads > 1
        ? Promise.resolve({ rows: [{ usd: '99999', total: '99999', sum: '99999', spend: '99999' }], rowCount: 1 })
        : real(text, params as never),
  }) as ExplainersDb;
  const result = await runIdeaCycle({ db: stub, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.renders, []);
  assert.deepEqual(result.allocated.map((a) => a.jobId), [made.jobId]);
  const status = (await db.query<{ status: string }>(`SELECT status FROM explainers.topics WHERE id = $1`, [capped])).rows[0]!.status;
  assert.equal(status, 'pool');
});
