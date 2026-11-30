/**
 * Slot ring for Explainers (planning/Social Hub/2026-11-28-slotting/CONTRACT.md, S1–S16, P4/P5). Explainers are
 * evergreen (lead 2): made renders, approved or not, compete with pool topics on score (tie: made first), behind the
 * syllabus (S14); a render whose slot passed rejoins (S6) up to the unapproved cap (S16); a made winner is booked,
 * never rendered again; a failed booking moves on (P4); no render is placed twice in one run (P5).
 * Offline: the real schemas on PGlite, the idea and Jev models stubbed (no live Claude, no web_search).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { EntryType, Questions, SystemOneResult } from '@typesafe-ai/sdk';

import { REJOIN_MAX_UNAPPROVED, REJOIN_SINCE } from '@/lib/content-type/unslot';
import type { ExplainersDb } from '@/lib/explainers/db';
import { runIdeaCycle } from '@/lib/explainers/ideas/cycle';
import type { IdeaModel } from '@/lib/explainers/ideas/generator';
import { explainerItemId } from '@/lib/explainers/publish/items';
import { bookFinishedRender, fillCandidates, NOT_APPROVED_NOTE, scheduleApproved, UNSCHEDULED_NOTE } from '@/lib/explainers/publish/schedule';
import { saveFeedback } from '@/lib/explainers/repository';
import { saveSetting } from '@/lib/explainers/settings';
import type { IdeaScoreKey } from '@/lib/explainers/types';
import type { JevTransport } from '@/lib/reels/jev/runner';

import { scratchExplainersDb } from './explainers-pglite';
import { fakeTotalLedger } from './helpers/refill-total-fake';

const CYCLE_AT = new Date('2026-10-08T06:00:00Z'); // 2:00 AM New York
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

async function poolTopic(db: ExplainersDb, title: string, score: number, syllabusRank: number | null = null): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status, weighted_score) VALUES ($1, 'manual', 'pool', $2) RETURNING id`,
    [title, score],
  );
  if (syllabusRank != null) await db.query(`UPDATE explainers.topics SET syllabus_rank = $2 WHERE id = $1`, [rows[0]!.id, syllabusRank]);
  return rows[0]!.id;
}

async function renderedTopic(db: ExplainersDb, title: string, score: number, verdict: 'approved' | 'rejected' | null = 'approved', opts: { trigger?: 'auto' | 'click'; target?: string } = {}) {
  const { rows: t } = await db.query<{ id: string }>(
    `INSERT INTO explainers.topics (title, origin, status, weighted_score, rendered_at) VALUES ($1, 'manual', 'rendered', $2, now()) RETURNING id`,
    [title, score],
  );
  const { rows: j } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, finished_at, spend_usd)
     VALUES ($1, 'ok', $2, 'development', 5, 'm', 'm', now() - interval '1 day', 3.2) RETURNING id`,
    [t[0]!.id, opts.trigger ?? 'auto'],
  );
  if (opts.target) await db.query(`UPDATE explainers.jobs SET target_date = $2::date WHERE id = $1`, [j[0]!.id, opts.target]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', 'v.mp4', 1, 'bucket')`, [j[0]!.id]);
  if (verdict) await saveFeedback(db, { jobId: j[0]!.id, verdict, tags: [] });
  return { topicId: t[0]!.id, jobId: j[0]!.id };
}

/** A past slot of the render, cancelled with `error` (created after REJOIN_SINCE unless `old`). */
async function pastSlot(db: ExplainersDb, jobId: string, error: string, day: string, old = false) {
  const itemId = (await explainerItemId(db, jobId))!;
  await db.query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, error, created_at)
     VALUES ($1, 'explainers', $2::date, 'afternoon', ($2::date + time '18:00') AT TIME ZONE 'UTC', 'cancelled', 'auto', $3, $4::timestamptz)`,
    [itemId, day, error, old ? '2026-11-01T00:00:00Z' : new Date(Date.parse(REJOIN_SINCE) + 3_600_000).toISOString()],
  );
}

async function explainersOn(opts: { live?: boolean; fillDays?: 'today' | 'all' } = {}): Promise<ExplainersDb> {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'auto_render', true);
  if (opts.live) await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  if (opts.fillDays !== 'all') {
    await db.query(`INSERT INTO explainers.idea_cycles (status, mode, ny_date, finished_at) VALUES ('ok', 'development', '2026-10-09', now()), ('ok', 'development', '2026-10-10', now())`);
  }
  return db;
}

const titles = async (db: ExplainersDb) => (await fillCandidates(db, true)).map((c) => [c.title, c.jobId ? 'made' : 'idea']);

test('ring: made and unmade by score; a tie goes to the made one; an unapproved made render competes; rejected never', async () => {
  const db = await explainersOn();
  await poolTopic(db, 'Idea 90', 90);
  await renderedTopic(db, 'Made 80', 80);
  await renderedTopic(db, 'Unapproved 95', 95, null);
  await renderedTopic(db, 'Rejected 99', 99, 'rejected');
  await poolTopic(db, 'Idea 70 tie', 70);
  await renderedTopic(db, 'Made 70 tie', 70, null);
  assert.deepEqual(await titles(db), [
    ['Unapproved 95', 'made'],
    ['Idea 90', 'idea'],
    ['Made 80', 'made'],
    ['Made 70 tie', 'made'],
    ['Idea 70 tie', 'idea'],
  ]);
});

test('ring: the syllabus leads (S14), then score with made and unmade together', async () => {
  const db = await explainersOn();
  await renderedTopic(db, 'Made 99', 99, null);
  await poolTopic(db, 'Syllabus 2', 10, 2);
  await poolTopic(db, 'Syllabus 1', 20, 1);
  await poolTopic(db, 'Idea 50', 50);
  assert.deepEqual((await titles(db)).map((t) => t[0]), ['Syllabus 1', 'Syllabus 2', 'Made 99', 'Idea 50']);
});

test('evergreen rejoin (S6/S16): a passed slot rejoins; Live misses count; the cap, an Unschedule and a person’s hold keep it in Made', async () => {
  const db = await explainersOn();
  const rejoin = await renderedTopic(db, 'Passed once', 90, null);
  await pastSlot(db, rejoin.jobId, 'slot-passed', '2026-10-05');
  const capped = await renderedTopic(db, 'Missed thrice', 80, null);
  await pastSlot(db, capped.jobId, 'slot-passed', '2026-10-01');
  await pastSlot(db, capped.jobId, NOT_APPROVED_NOTE, '2026-10-03');
  await pastSlot(db, capped.jobId, NOT_APPROVED_NOTE, '2026-10-05');
  const approved = await renderedTopic(db, 'Approved, missed thrice', 75);
  for (const d of ['2026-10-01', '2026-10-03', '2026-10-05']) await pastSlot(db, approved.jobId, 'slot-passed', d);
  const unscheduled = await renderedTopic(db, 'Unscheduled', 70, null);
  await pastSlot(db, unscheduled.jobId, UNSCHEDULED_NOTE, '2026-10-06');
  const paused = await renderedTopic(db, 'Paused hold', 60);
  await pastSlot(db, paused.jobId, 'paused', '2026-10-06');
  const old = await renderedTopic(db, 'Passed before the rule', 55);
  await pastSlot(db, old.jobId, 'slot-passed', '2026-10-06', true);
  assert.ok(REJOIN_MAX_UNAPPROVED === 2);
  assert.deepEqual((await titles(db)).map((t) => t[0]), ['Passed once', 'Approved, missed thrice']);
});

test('the night: a made winner is booked on the date filled, never re-rendered; a rejoined render whose day passed books too (P4)', async () => {
  const db = await explainersOn({ live: true });
  const made = await renderedTopic(db, 'Made 95', 95, null, { target: '2026-10-05' });
  await pastSlot(db, made.jobId, 'slot-passed', '2026-10-05');
  const idea = await poolTopic(db, 'Idea 90', 90);
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.allocated.map((a) => [a.jobId, a.scheduled?.scheduled]), [[made.jobId, true]]);
  assert.deepEqual(result.renders, [idea]);
  const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM explainers.jobs WHERE topic_id = $1`, [made.topicId]);
  assert.equal(rows[0]!.n, 1, 'not rendered again');
  const itemId = (await explainerItemId(db, made.jobId))!;
  const live = (await db.query<{ d: string }>(`SELECT ny_date::text AS d FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'scheduled'`, [itemId])).rows;
  assert.deepEqual(live.map((r) => r.d), [TODAY], 'its old day passed: it books the day filled (today), never the past');
});

test('the night over several dates places a made render once (P5)', async () => {
  const db = await explainersOn({ live: true, fillDays: 'all' });
  const made = await renderedTopic(db, 'Made 99', 99, null);
  await poolTopic(db, 'Idea 50', 50);
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.allocated.map((a) => a.jobId), [made.jobId], 'one placement across the dates');
  const itemId = (await explainerItemId(db, made.jobId))!;
  const n = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'scheduled'`, [itemId])).rows[0]!.n;
  assert.equal(n, 1, 'one live slot for the item');
});

/** The db, except that `jobId`'s render reads as gone, so booking it fails ("The render is gone."). */
function failingBooking(db: ExplainersDb, jobId: string): ExplainersDb {
  const real = db.query.bind(db);
  return Object.assign(Object.create(db), {
    query: (text: string, params?: unknown[]) =>
      /FROM explainers\.jobs WHERE id = \$1/.test(text) && Array.isArray(params) && params[0] === jobId
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : real(text, params as never),
  }) as ExplainersDb;
}

test('the night: a made winner whose booking fails takes no seat; the next candidate gets it (P4)', async () => {
  const db = await explainersOn({ live: true });
  const fails = await renderedTopic(db, 'Fails 99', 99, null);
  const books = await renderedTopic(db, 'Books 95', 95, null);
  const idea = await poolTopic(db, 'Idea 50', 50);
  const events: string[] = [];
  const result = await runIdeaCycle({ db: failingBooking(db, fails.jobId), ideaModel: stubIdeas(), jevTransport: stubJev(), now: CYCLE_AT, totalQuery: fakeTotalLedger().q, event: (e) => events.push(e) });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.ok(events.includes('night_booking_failed'));
  assert.deepEqual(result.allocated.map((a) => [a.jobId, a.scheduled?.scheduled]), [[books.jobId, true]]);
  assert.deepEqual(result.renders, [idea], 'the failed render left its seat to the next candidate');
});

test('scheduleApproved: a render whose booking fails is passed over and the next one tried (P4)', async () => {
  const db = await explainersOn();
  // Both made for a day ahead: scheduleApproved books only a render's own day (slot ring R1, 2026-11-29).
  const a = await renderedTopic(db, 'A', 90, 'approved', { target: '2026-10-10' });
  const b = await renderedTopic(db, 'B', 80, 'approved', { target: '2026-10-10' });
  assert.equal(await scheduleApproved(failingBooking(db, a.jobId), new Date('2026-10-08T12:00:00Z'), () => 0), 1, 'B is booked after A fails');
  const bItem = (await explainerItemId(db, b.jobId))!;
  assert.equal((await db.query(`SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'scheduled'`, [bItem])).rows.length, 1);
});

test('Make it (S15): a person’s render made for a day ahead books that day on finish; one with no day ahead waits for Approve', async () => {
  const db = await explainersOn();
  const ahead = await renderedTopic(db, 'Ahead', 90, null, { trigger: 'click', target: '2026-10-10' });
  const booked = await bookFinishedRender(db, { id: ahead.jobId, trigger: 'click' }, CYCLE_AT, () => 0);
  assert.equal(booked?.scheduled, true);
  const itemId = (await explainerItemId(db, ahead.jobId))!;
  const d = (await db.query<{ d: string }>(`SELECT ny_date::text AS d FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'scheduled'`, [itemId])).rows[0]!.d;
  assert.ok(d >= '2026-10-10', `on its day or later: ${d}`);
  const plain = await renderedTopic(db, 'Regenerate', 80, null, { trigger: 'click' });
  assert.equal(await bookFinishedRender(db, { id: plain.jobId, trigger: 'click' }, CYCLE_AT, () => 0), null);
});
