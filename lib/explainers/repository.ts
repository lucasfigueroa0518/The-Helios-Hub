import type { ExplainersDb, Queryable } from '@/lib/explainers/db';
import { syllabusRank } from '@/lib/explainers/ideas/curriculum';
import { jobDaySql, jobsHaveTargetDate, jobTargetSql } from '@/lib/explainers/lead';
import type { ExplainersSettings } from '@/lib/explainers/settings';
import { syncExplainerApproval } from '@/lib/explainers/publish/items';
import {
  FAILURE_TAGS,
  SCORE_KEYS,
  type ScoreKey,
  type ArtifactKind,
  type ArtifactRow,
  type CostEventInput,
  type FailureTag,
  type FeedbackRow,
  type JobRow,
  type JobTrigger,
  type LessonAltitude,
  type LintViolation,
  type TopicOrigin,
  type TopicRow,
  type TopicStatus,
  type Verdict,
} from '@/lib/explainers/types';

const NY_TZ = 'America/New_York';

// ── Pure helpers ────────────────────────────────────────────────────────────

/** Eastern-time calendar date, the day boundary for the E-17 daily caps. */
export function nyDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: NY_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** Paste-a-list seeding: one topic per line, blanks and repeats dropped. */
export function parseTopicList(text: string): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const title = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    titles.push(title);
  }
  return titles;
}

export function normalizeFailureTags(tags: readonly string[]): FailureTag[] {
  const unknown = tags.filter((tag) => !FAILURE_TAGS.includes(tag as FailureTag));
  if (unknown.length) throw new Error(`unknown failure tag: ${unknown.join(', ')}`);
  return FAILURE_TAGS.filter((tag) => tags.includes(tag));
}

/**
 * Pool ranking: the syllabus first (curriculum, 2026-11-21: fundamentals before depth; topics off the syllabus last),
 * then the weighted score and the E-15 tie-breaks (teachability, accuracy, audience, visual, hook), then the
 * deterministic system field. The older row wins an exact tie, which is E-16's "retain incumbent". Scores stay gates.
 */
export const POOL_ORDER_BY = `syllabus_rank ASC NULLS LAST,
  weighted_score DESC NULLS LAST,
  teachability_45s DESC NULLS LAST,
  accuracy_under_simplification DESC NULLS LAST,
  audience_fit DESC NULLS LAST,
  visual_potential DESC NULLS LAST,
  hook_strength DESC NULLS LAST,
  created_at ASC,
  id ASC`;

// ── Row normalization (pg returns numeric as string) ────────────────────────

function num(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

function numOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : num(value);
}

function toTopic(row: Record<string, unknown>): TopicRow {
  const topic = row as TopicRow;
  const scores = {} as Record<ScoreKey, number | null>;
  for (const key of SCORE_KEYS) scores[key] = numOrNull(row[key]);
  return { ...topic, ...scores, weighted_score: numOrNull(row.weighted_score) };
}

function toJob(row: Record<string, unknown>): JobRow {
  const job = row as JobRow;
  return { ...job, spend_usd: num(row.spend_usd), spend_cap_usd: num(row.spend_cap_usd) };
}

// ── Topics ──────────────────────────────────────────────────────────────────

export type NewTopic = {
  title: string;
  scope?: string | null;
  term?: string | null;
  sourceUrl?: string | null;
  sourceText?: string | null;
  origin: TopicOrigin;
  /** Coverage bucket and lesson frame (ideas coverage, 2026-11-03). */
  bucket?: string | null;
  lessonPayload?: string | null;
  lessonAltitude?: LessonAltitude | null;
  lessonMap?: string | null;
};

export async function addTopics(db: ExplainersDb, topics: NewTopic[]): Promise<TopicRow[]> {
  return db.transaction(async (tx) => {
    const added: TopicRow[] = [];
    for (const topic of topics) {
      const title = topic.title.trim();
      if (!title) throw new Error('topic title is empty');
      const { rows } = await tx.query<Record<string, unknown>>(
        `INSERT INTO explainers.topics
           (title, scope, term, source_url, source_text, origin, bucket, lesson_payload, lesson_altitude, lesson_map, syllabus_rank)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          title,
          topic.scope?.trim() || null,
          topic.term?.trim() || null,
          topic.sourceUrl?.trim() || null,
          topic.sourceText?.trim() || null,
          topic.origin,
          topic.bucket?.trim() || null,
          topic.lessonPayload?.trim() || null,
          topic.lessonAltitude ?? null,
          topic.lessonMap?.trim() || null,
          syllabusRank(topic.term),
        ],
      );
      added.push(toTopic(rows[0]));
    }
    return added;
  });
}

/** Every topic's term and status, for the curriculum's "taken" check (nextSyllabusTopics). */
export async function listTopicTerms(db: Queryable): Promise<{ term: string; status: string; duplicateOf: string | null; syllabusRank: number | null }[]> {
  const { rows } = await db.query<{ term: string; status: string; duplicate_of: string | null; syllabus_rank: number | null }>(
    `SELECT term, status, duplicate_of::text AS duplicate_of, syllabus_rank FROM explainers.topics WHERE term IS NOT NULL`,
  );
  return rows.map((r) => ({ term: r.term, status: r.status, duplicateOf: r.duplicate_of, syllabusRank: r.syllabus_rank }));
}

export async function getTopic(db: Queryable, id: string): Promise<TopicRow | null> {
  const { rows } = await db.query<Record<string, unknown>>(
    'SELECT * FROM explainers.topics WHERE id = $1',
    [id],
  );
  return rows[0] ? toTopic(rows[0]) : null;
}

export async function listTopics(
  db: Queryable,
  statuses?: readonly TopicStatus[],
): Promise<TopicRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    statuses
      ? 'SELECT * FROM explainers.topics WHERE status = ANY($1::text[]) ORDER BY created_at DESC, id'
      : 'SELECT * FROM explainers.topics ORDER BY created_at DESC, id',
    statuses ? [statuses] : [],
  );
  return rows.map(toTopic);
}

/** The candidate pool, best first. */
/**
 * Syllabus ideas a refill wrote but never scored (its cap stopped it): they still hold their topics, so the next
 * refill scores them before it writes anything new. Syllabus order.
 */
export async function listUnscoredSyllabusIdeas(db: Queryable): Promise<TopicRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT * FROM explainers.topics WHERE status = 'proposed' AND origin = 'generated' AND syllabus_rank IS NOT NULL ORDER BY syllabus_rank`,
  );
  return rows.map(toTopic);
}

export async function listPool(db: Queryable): Promise<TopicRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT * FROM explainers.topics WHERE status = 'pool' ORDER BY ${POOL_ORDER_BY}`,
  );
  return rows.map(toTopic);
}

/** Duplicate history (A-2): topics rendered inside the lookback window. */
export async function listRecentlyRendered(
  db: Queryable,
  lookbackDays: number,
  now: Date = new Date(),
): Promise<TopicRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT * FROM explainers.topics
      WHERE rendered_at IS NOT NULL AND status <> 'retired'
        AND rendered_at >= $1::timestamptz - make_interval(days => $2::int)
      ORDER BY rendered_at DESC`,
    [now.toISOString(), lookbackDays],
  );
  return rows.map(toTopic);
}

/** Every rendered topic, newest first: the coverage map's input (ideas coverage, 2026-11-03). */
export async function listRendered(db: Queryable): Promise<TopicRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT * FROM explainers.topics WHERE rendered_at IS NOT NULL AND status <> 'retired' ORDER BY rendered_at DESC`,
  );
  return rows.map(toTopic);
}

/** Writes a topic's bucket and lesson frame (generator, seeds, the payload rewrite and the one-time backfill). */
export async function saveLessonFrame(
  db: Queryable,
  topicId: string,
  frame: { bucket?: string | null; payload: string; altitude: LessonAltitude; map: string },
): Promise<void> {
  await db.query(
    `UPDATE explainers.topics
        SET bucket = COALESCE($2, bucket), lesson_payload = $3, lesson_altitude = $4, lesson_map = $5, updated_at = now()
      WHERE id = $1`,
    [topicId, frame.bucket ?? null, frame.payload, frame.altitude, frame.map],
  );
}

/** Lucas's Reject on a topic that has not been rendered or queued. */
export async function rejectTopic(db: Queryable, id: string, reason: string): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE explainers.topics
        SET status = 'rejected', reject_reason = $2, updated_at = now()
      WHERE id = $1 AND status IN ('proposed', 'pool', 'promoted')
      RETURNING id`,
    [id, reason],
  );
  return rows.length > 0;
}

// ── Spend ───────────────────────────────────────────────────────────────────

/**
 * Record one priced call. A job's running total moves in the same statement,
 * so the spend meter and the ledger cannot drift.
 */
export async function recordCost(db: Queryable, event: CostEventInput): Promise<void> {
  const usdKnown = event.usd !== null;
  const usd = event.usd ?? 0;
  if (!Number.isFinite(usd) || usd < 0) throw new Error(`invalid cost: ${event.usd}`);
  await db.query(
    `WITH ev AS (
       INSERT INTO explainers.cost_events
         (job_id, idea_cycle_id, mode, vendor, component, input_tokens, output_tokens,
          cache_read_tokens, cache_write_tokens, usd, usd_known)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING job_id, usd
     )
     UPDATE explainers.jobs j
        SET spend_usd = j.spend_usd + ev.usd
       FROM ev
      WHERE j.id = ev.job_id`,
    [
      event.jobId ?? null,
      event.ideaCycleId ?? null,
      event.mode,
      event.vendor,
      event.component,
      event.inputTokens ?? 0,
      event.outputTokens ?? 0,
      event.cacheReadTokens ?? 0,
      event.cacheWriteTokens ?? 0,
      usd,
      usdKnown,
    ],
  );
}

export type CostBreakdownRow = {
  jobId: string;
  component: string;
  model?: string | null;
  turns?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  usd: number;
  wallMs?: number;
  detail?: Record<string, unknown>;
};

/**
 * Session B telemetry rows (explainers.cost_breakdown): an attribution of spend that cost_events
 * already holds, so this never touches cost_events or jobs.spend_usd (no double counting).
 */
export async function recordCostBreakdown(db: Queryable, rows: readonly CostBreakdownRow[]): Promise<void> {
  for (const r of rows) {
    await db.query(
      `INSERT INTO explainers.cost_breakdown
         (job_id, component, model, turns, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, usd, wall_ms, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [r.jobId, r.component, r.model ?? null, r.turns ?? 0, r.inputTokens ?? 0, r.outputTokens ?? 0, r.cacheReadTokens ?? 0, r.cacheWriteTokens ?? 0, Number.isFinite(r.usd) ? r.usd : 0, Math.round(r.wallMs ?? 0), JSON.stringify(r.detail ?? {})],
    );
  }
}

/** A render's first-try log rows (explainers.first_try_log), as the injection ledger reads them. */
export type FirstTryContext = {
  label: string;
  role: string;
  look: string;
  frame: string | null;
  injected: string[];
  scores: Record<string, number>;
  misses: string[];
  firstTry: string[] | null;
  lessons?: string[];
};

/** Save one render's first-try log, replacing any rows the job already has (the repair pass). */
export async function saveFirstTryLog(db: ExplainersDb, render: { jobId: string; at: string; contexts: readonly FirstTryContext[] }): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(`DELETE FROM explainers.first_try_log WHERE job_id = $1`, [render.jobId]);
    for (const c of render.contexts) {
      await tx.query(
        `INSERT INTO explainers.first_try_log (job_id, render_at, label, role, look, frame, injected, scores, misses, lessons, first_try)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [render.jobId, render.at, c.label, c.role, c.look, c.frame, c.injected, JSON.stringify(c.scores ?? {}), c.misses, c.lessons ?? [], c.firstTry === null ? null : JSON.stringify(c.firstTry)],
      );
    }
  });
}

/** The last `limit` renders' first-try logs, oldest first (the ledger's history). */
export async function loadFirstTryLog(db: Queryable, limit = 20): Promise<{ jobId: string; at: string; contexts: FirstTryContext[] }[]> {
  const { rows } = await db.query<{ job_id: string; render_at: Date | string; label: string; role: string; look: string; frame: string | null; injected: string[]; scores: Record<string, number>; misses: string[]; lessons: string[]; first_try: string[] | null }>(
    `SELECT job_id, render_at, label, role, look, frame, injected, scores, misses, lessons, first_try
       FROM explainers.first_try_log
      WHERE job_id IN (SELECT job_id FROM explainers.first_try_log GROUP BY job_id ORDER BY max(render_at) DESC LIMIT $1)
      ORDER BY render_at, created_at`,
    [limit],
  );
  const renders = new Map<string, { jobId: string; at: string; contexts: FirstTryContext[] }>();
  for (const r of rows) {
    const at = r.render_at instanceof Date ? r.render_at.toISOString() : String(r.render_at);
    if (!renders.has(r.job_id)) renders.set(r.job_id, { jobId: r.job_id, at, contexts: [] });
    renders.get(r.job_id)!.contexts.push({ label: r.label, role: r.role, look: r.look, frame: r.frame, injected: r.injected ?? [], scores: r.scores ?? {}, misses: r.misses ?? [], lessons: r.lessons ?? [], firstTry: r.first_try });
  }
  return [...renders.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Replace one job's session B breakdown rows (component `session_b:%`) in one transaction: delete,
 * then insert. Used when the summary is rewritten after the repair pass, so nothing double counts.
 * Like recordCostBreakdown, it never touches cost_events or jobs.spend_usd.
 */
export async function replaceCostBreakdown(db: ExplainersDb, jobId: string, rows: readonly CostBreakdownRow[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(`DELETE FROM explainers.cost_breakdown WHERE job_id = $1 AND component LIKE 'session\\_b:%'`, [jobId]);
    await recordCostBreakdown(tx, rows.filter((r) => r.jobId === jobId));
  });
}

/**
 * Spend counted against one Eastern-time day, in every mode: renders plus the idea pipeline (A-4). The daily spend cap
 * applies in every mode (it once applied in production only; with Mode a developer label, an uncapped day was possible). Lead time (Bald-Eagle
 * D4, D8): a cost counts against the date its render was made FOR (`target_date`), or its idea cycle's date (the date
 * that cycle filled), else the day it was spent. So the night's spend for a date two days ahead is that date's, and the
 * cutover night may spend up to one cap per date it fills.
 */
export async function spendForDay(db: Queryable, day: string): Promise<number> {
  const { rows } = await db.query<{ usd: unknown }>(
    `SELECT COALESCE(SUM(e.usd), 0) AS usd
       FROM explainers.cost_events e
       LEFT JOIN explainers.jobs j ON j.id = e.job_id
       LEFT JOIN explainers.idea_cycles c ON c.id = e.idea_cycle_id
      WHERE COALESCE(${jobTargetSql('j')}, c.ny_date, (e.created_at AT TIME ZONE '${NY_TZ}')::date) = $1::date`,
    [day],
  );
  return num(rows[0].usd);
}

/** How many typed-in ideas (seeds) may wait in the pool at once; the 11th is refused with a plain message. */
export const MAX_OPEN_SEEDS = 10;

export async function openSeedCount(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM explainers.topics WHERE origin = 'manual' AND status = 'pool'`);
  return Number(rows[0]?.n ?? 0);
}

/** A topic with a post that went out is done: Generate is for what has not been published. */
async function topicPublished(db: Queryable, topicId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM social_hub.publish_attempts a JOIN social_hub.content_items ci ON ci.id = a.content_item_id
      WHERE ci.vertical = 'explainers' AND ci.idea_ref = $1 AND a.status = 'published' LIMIT 1`,
    [topicId],
  );
  return rows.length > 0;
}

/** Production renders counted against a day: made for it (the night's target date), or requested on it (a click). */
async function productionRendersForDay(db: Queryable, day: string): Promise<number> {
  const { rows } = await db.query<{ n: unknown }>(
    `SELECT count(*) AS n
       FROM explainers.jobs j
      WHERE j.mode = 'production'
        AND ${jobDaySql('j')} = $1::date`,
    [day],
  );
  return num(rows[0].n);
}

// ── Jobs ────────────────────────────────────────────────────────────────────

export type RenderRequest =
  | { ok: true; job: JobRow }
  | {
      ok: false;
      reason:
        | 'topic_not_found'
        | 'topic_not_renderable'
        | 'topic_published'
        | 'already_in_flight'
        | 'daily_render_cap'
        | 'daily_spend_cap';
    };

/**
 * What a render may start from. The night renders only a promoted topic. A person's click renders any
 * topic that is not archived (idea pool standard, 2026-10-21: every unpublished idea can always be
 * generated); a topic already posted is refused separately, in requestRender.
 */
const RENDERABLE: Record<JobTrigger, readonly TopicStatus[]> = {
  click: ['proposed', 'pool', 'rejected', 'displaced', 'promoted', 'queued', 'rendered'],
  auto: ['promoted'],
};

/** A render's typical cost for the "go over the cap?" question: the average of finished production renders, else the per-reel cap. */
export async function typicalRenderCostUsd(db: Queryable, settings: Pick<ExplainersSettings, 'per_reel_cap_usd'>): Promise<number> {
  const { rows } = await db.query<{ usd: string | null }>(
    `SELECT avg(spend_usd)::text AS usd FROM (SELECT spend_usd FROM explainers.jobs WHERE status = 'ok' AND mode = 'production' AND spend_usd > 0 ORDER BY requested_at DESC LIMIT 20) j`,
  );
  const avg = Number(rows[0]?.usd);
  return Number.isFinite(avg) && avg > 0 ? Math.round(avg * 100) / 100 : settings.per_reel_cap_usd;
}

/**
 * Queue a render. Click renders a pool candidate (A-5); auto renders the
 * promoted topic. In production the E-17/A-4 daily caps apply to both.
 */
export async function requestRender(
  db: ExplainersDb,
  input: {
    topicId: string;
    trigger: JobTrigger;
    settings: ExplainersSettings;
    now?: Date;
    overrideCaps?: boolean;
    /** The night's render: the date it is made FOR (Bald-Eagle D4), stamped on the job; the caps are that date's. Absent: today. */
    targetDate?: string | null;
    /**
     * A person's click confirmed for the pool's next slot (lib/content-type/pool-binding.ts): this one job is claimed
     * before any queued batch. The worker claims by requested_at, so the job is stamped just ahead of the oldest waiting
     * one, never before the start of its own New York day (its day caps stay its own). No worker change.
     */
    priority?: boolean;
  },
): Promise<RenderRequest> {
  const { topicId, trigger, settings } = input;
  return db.transaction(async (tx) => {
    const { rows: topics } = await tx.query<{ status: TopicStatus }>(
      'SELECT status FROM explainers.topics WHERE id = $1 FOR UPDATE',
      [topicId],
    );
    if (!topics[0]) return { ok: false, reason: 'topic_not_found' } as const;
    if (!RENDERABLE[trigger].includes(topics[0].status)) {
      return { ok: false, reason: 'topic_not_renderable' } as const;
    }

    if (trigger === 'click' && (await topicPublished(tx, topicId))) return { ok: false, reason: 'topic_published' } as const;

    // A person's confirmed click may go over the day's caps (it is one render, and the spend is recorded as any render's);
    // the night never does.
    if (!(trigger === 'click' && input.overrideCaps)) {
      const day = input.targetDate ?? nyDate(input.now);
      if (settings.mode === 'production' && (await productionRendersForDay(tx, day)) >= settings.daily_render_cap) {
        return { ok: false, reason: 'daily_render_cap' } as const;
      }
      // The daily spend cap applies in every mode.
      if ((await spendForDay(tx, day)) >= settings.daily_spend_cap_usd) {
        return { ok: false, reason: 'daily_spend_cap' } as const;
      }
    }

    const { rows } = await tx.query<Record<string, unknown>>(
      `INSERT INTO explainers.jobs
         (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model)
       VALUES ($1, 'requested', $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [
        topicId,
        trigger,
        settings.mode,
        settings.per_reel_cap_usd,
        settings.orchestrator_model,
        settings.frame_worker_model,
      ],
    );
    if (!rows[0]) return { ok: false, reason: 'already_in_flight' } as const;
    // The target date, where the column exists (db/bald_eagle_2026_11_12_leadtime.sql); without it the render counts as today's.
    if (input.targetDate && (await jobsHaveTargetDate(tx))) {
      await tx.query(`UPDATE explainers.jobs SET target_date = $2::date WHERE id = $1`, [rows[0].id, input.targetDate]);
    }
    if (trigger === 'click' && input.priority) {
      const { rows: ahead } = await tx.query<Record<string, unknown>>(
        `UPDATE explainers.jobs j
            SET requested_at = LEAST(j.requested_at, GREATEST(
                  (SELECT min(o.requested_at) FROM explainers.jobs o WHERE o.status = 'requested' AND o.id <> j.id) - interval '1 millisecond',
                  (date_trunc('day', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York')))
          WHERE j.id = $1
          RETURNING *`,
        [rows[0].id],
      );
      if (ahead[0]) rows[0] = ahead[0];
    }

    await tx.query(
      `UPDATE explainers.topics SET status = 'queued', updated_at = now() WHERE id = $1`,
      [topicId],
    );
    return { ok: true, job: toJob(rows[0]) } as const;
  });
}

/**
 * Oldest requested job, if nothing is running (one render at a time, E-02). `parallel` (local runs started from
 * Claude Code, Lucas 2026-11-03: "set the norm to having local renders … run in parallel") claims it regardless.
 */
export async function claimNextJob(db: Queryable, opts: { parallel?: boolean } = {}): Promise<JobRow | null> {
  const { rows } = await db.query<Record<string, unknown>>(
    `UPDATE explainers.jobs
        SET status = 'running', started_at = now(), stage = 'claimed'
      WHERE id = (
              SELECT id FROM explainers.jobs
               WHERE status = 'requested'
               ORDER BY requested_at, seq
               LIMIT 1
               FOR UPDATE SKIP LOCKED
            )
        AND ($1::boolean OR NOT EXISTS (SELECT 1 FROM explainers.jobs WHERE status = 'running'))
      RETURNING *`,
    [opts.parallel === true],
  );
  return rows[0] ? toJob(rows[0]) : null;
}

export async function getJob(db: Queryable, id: string): Promise<JobRow | null> {
  const { rows } = await db.query<Record<string, unknown>>(
    'SELECT * FROM explainers.jobs WHERE id = $1',
    [id],
  );
  return rows[0] ? toJob(rows[0]) : null;
}

export async function listJobs(db: Queryable, limit = 50): Promise<JobRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    'SELECT * FROM explainers.jobs ORDER BY requested_at DESC, seq DESC LIMIT $1',
    [limit],
  );
  return rows.map(toJob);
}

/**
 * The openers of the latest reels before job `exceptJobId`, newest first (EX3-102): every job
 * that drew one, except failed ones (they never became a video).
 */
export async function recentOpeners(db: Queryable, exceptJobId: string, limit: number): Promise<string[]> {
  const { rows } = await db.query<{ opener: string }>(
    `SELECT opener FROM explainers.jobs
      WHERE opener IS NOT NULL AND id <> $1 AND status <> 'failed'
      ORDER BY seq DESC
      LIMIT $2`,
    [exceptJobId, limit],
  );
  return rows.map((r) => r.opener);
}

/** The hand-offs of the latest reels before job `exceptJobId`, newest first (Explainers 4.3). */
export async function recentHandoffs(db: Queryable, exceptJobId: string, limit: number): Promise<string[]> {
  const { rows } = await db.query<{ handoff: string }>(
    `SELECT handoff FROM explainers.jobs
      WHERE handoff IS NOT NULL AND id <> $1 AND status <> 'failed'
      ORDER BY seq DESC
      LIMIT $2`,
    [exceptJobId, limit],
  );
  return rows.map((r) => r.handoff);
}

/** Record the hand-off template job `id` drew (Explainers 4.3). */
export async function setJobHandoff(db: Queryable, id: string, handoff: string): Promise<void> {
  await db.query('UPDATE explainers.jobs SET handoff = $2 WHERE id = $1', [id, handoff]);
}

/** Job `id`'s seq (the order jobs were queued in), or null. The close's line rotates on it (cta-bank.js pickCta). */
export async function jobSeq(db: Queryable, id: string): Promise<number | null> {
  const { rows } = await db.query<{ seq: string | number | null }>(`SELECT seq FROM explainers.jobs WHERE id = $1`, [id]);
  const n = rows[0]?.seq == null ? NaN : Number(rows[0].seq);
  return Number.isFinite(n) ? n : null;
}

/** The call to action job `id` drew, or null. */
export async function getJobCta(db: Queryable, id: string): Promise<string | null> {
  const { rows } = await db.query<{ cta: string | null }>('SELECT cta FROM explainers.jobs WHERE id = $1', [id]);
  return rows[0]?.cta ?? null;
}

/** Record the call to action job `id` drew. */
export async function setJobCta(db: Queryable, id: string, cta: string): Promise<void> {
  await db.query('UPDATE explainers.jobs SET cta = $2 WHERE id = $1', [id, cta]);
}

/** Record the opener job `id` drew. */
export async function setJobOpener(db: Queryable, id: string, opener: string): Promise<void> {
  await db.query('UPDATE explainers.jobs SET opener = $2 WHERE id = $1', [id, opener]);
}

export async function setJobStage(
  db: Queryable,
  id: string,
  stage: string,
  sessions?: { sessionAId?: string; sessionBId?: string },
): Promise<void> {
  await db.query(
    `UPDATE explainers.jobs
        SET stage = $2,
            session_a_id = COALESCE($3, session_a_id),
            session_b_id = COALESCE($4, session_b_id)
      WHERE id = $1 AND status = 'running'`,
    [id, stage, sessions?.sessionAId ?? null, sessions?.sessionBId ?? null],
  );
}

/**
 * Close a running job. Success marks the topic rendered, which starts its
 * 45-day duplicate window. Failure leaves the topic `queued` so Lucas can
 * retry; every artifact the job wrote is kept either way.
 */
export async function finishJob(
  db: ExplainersDb,
  id: string,
  outcome: { status: 'ok' } | { status: 'failed'; error: string; capped?: boolean },
): Promise<JobRow | null> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<Record<string, unknown>>(
      `UPDATE explainers.jobs
          SET status = $2, error = $3, capped = $4, finished_at = now()
        WHERE id = $1 AND status = 'running'
        RETURNING *`,
      [
        id,
        outcome.status,
        outcome.status === 'failed' ? outcome.error : null,
        outcome.status === 'failed' ? Boolean(outcome.capped) : false,
      ],
    );
    const job = rows[0] ? toJob(rows[0]) : null;
    if (job && outcome.status === 'ok') {
      await tx.query(
        `UPDATE explainers.topics
            SET status = 'rendered', rendered_at = now(), updated_at = now()
          WHERE id = $1`,
        [job.topic_id],
      );
    }
    return job;
  });
}

/**
 * Jobs left `running` by a worker that died. Only one worker renders at a time
 * (E-02), so at start-up any running job is orphaned. Returns how many failed.
 *
 * A finished render held by a Targeted Revisions scene redo (stage `revision:<id>`) is not a
 * render: it is left alone here. helios-explainers' start-up puts its folder back and releases it
 * first (lib/revisions/explainers-folder.ts recoverSceneRedos), and `--once` must not touch a hold a
 * live worker may own.
 */
export const REVISION_STAGE = 'revision';

/**
 * Resume a failed render under its own id (2026-11-24): back to 'requested' with its place in the queue (its
 * requested_at), its spend and its job folder kept. The worker resumes it from what is on disk (render/job.ts
 * resumePoint): a finished build is not rebuilt. False when the job is not failed.
 */
export async function resumeRenderJob(db: Queryable, id: string): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE explainers.jobs SET status = 'requested', error = NULL, finished_at = NULL, started_at = NULL, capped = false
      WHERE id = $1 AND status = 'failed' RETURNING id`,
    [id],
  );
  return rows.length > 0;
}

export async function failStaleRunningJobs(db: Queryable, reason: string): Promise<number> {
  const { rows } = await db.query(
    `UPDATE explainers.jobs
        SET status = 'failed', error = $1, finished_at = now()
      WHERE status = 'running' AND coalesce(stage, '') NOT LIKE $2
      RETURNING id`,
    [reason, `${REVISION_STAGE}:%`],
  );
  return rows.length;
}

// ── Artifacts and lint ──────────────────────────────────────────────────────

export async function addArtifact(
  db: Queryable,
  input: {
    jobId: string;
    kind: ArtifactKind;
    storagePath?: string | null;
    content?: string | null;
    bytes?: number | null;
    storageLocation?: 'local' | 'bucket';
  },
): Promise<ArtifactRow> {
  const { rows } = await db.query<ArtifactRow>(
    `INSERT INTO explainers.artifacts (job_id, kind, storage_path, content, bytes, storage_location)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [input.jobId, input.kind, input.storagePath ?? null, input.content ?? null, input.bytes ?? null, input.storageLocation ?? 'local'],
  );
  return { ...rows[0], bytes: rows[0].bytes === null ? null : num(rows[0].bytes) };
}

export async function listArtifacts(db: Queryable, jobId: string): Promise<ArtifactRow[]> {
  const { rows } = await db.query<ArtifactRow>(
    'SELECT * FROM explainers.artifacts WHERE job_id = $1 ORDER BY seq',
    [jobId],
  );
  return rows.map((row) => ({ ...row, bytes: row.bytes === null ? null : num(row.bytes) }));
}

export async function addLintViolations(
  db: ExplainersDb,
  jobId: string,
  violations: readonly LintViolation[],
): Promise<void> {
  if (violations.length === 0) return;
  await db.transaction(async (tx) => {
    for (const v of violations) {
      // A resumed job runs its checks again: the same finding is never written twice (resumeRenderJob).
      await tx.query(
        `INSERT INTO explainers.lint_violations (job_id, source, rule, frame, severity, detail)
         SELECT $1, $2, $3, $4, $5, $6
          WHERE NOT EXISTS (SELECT 1 FROM explainers.lint_violations
                             WHERE job_id = $1 AND source = $2 AND rule = $3 AND frame IS NOT DISTINCT FROM $4 AND severity = $5 AND detail = $6)`,
        [jobId, v.source, v.rule, v.frame, v.severity, v.detail],
      );
    }
  });
}

export async function listLintViolations(
  db: Queryable,
  jobId: string,
): Promise<(LintViolation & { id: string })[]> {
  const { rows } = await db.query<LintViolation & { id: string }>(
    `SELECT id, source, rule, frame, severity, detail
       FROM explainers.lint_violations
      WHERE job_id = $1
      ORDER BY frame NULLS FIRST, seq`,
    [jobId],
  );
  return rows;
}

// ── Review (E-08) ───────────────────────────────────────────────────────────

export async function saveFeedback(
  db: Queryable,
  input: {
    jobId: string;
    verdict: Verdict;
    tags: readonly string[];
    note?: string | null;
    createdBy?: string | null;
  },
): Promise<FeedbackRow> {
  const tags = normalizeFailureTags(input.tags);
  const { rows } = await db.query<FeedbackRow>(
    `INSERT INTO explainers.feedback (job_id, verdict, tags, note, created_by)
     VALUES ($1, $2, $3::text[], $4, $5)
     ON CONFLICT (job_id) DO UPDATE
       SET verdict = EXCLUDED.verdict,
           tags = EXCLUDED.tags,
           note = EXCLUDED.note,
           created_by = EXCLUDED.created_by,
           updated_at = now()
     RETURNING *`,
    [input.jobId, input.verdict, tags, input.note?.trim() || null, input.createdBy ?? null],
  );
  // The lifecycle spine reads approval from one place for every type (D36).
  await syncExplainerApproval(db, input.jobId);
  return rows[0];
}

/** Why a render the hub rejected lost its waiting slot. */
export const REJECTED_SLOT_NOTE = 'This reel was rejected, so it was not posted.';

/**
 * Set a render's verdict from outside the review page (Social Hub actions,
 * D47), keeping the tags and note a reviewer already left unless the hub
 * sends its own (D53: tags from the review page's vocabulary, FAILURE_TAGS).
 * The spine mirror follows (saveFeedback). A rejection always wins: whatever
 * approval the item had (a person's, a Hard publish's, a setting's) becomes
 * a rejection, and its waiting slot is cancelled with the reason, as
 * Carousels and Trial Reels do.
 */
export async function setVerdict(
  db: Queryable,
  jobId: string,
  verdict: Verdict,
  by: string | null,
  review: { tags?: readonly string[]; note?: string | null } = {},
): Promise<FeedbackRow> {
  const existing = await getFeedback(db, jobId);
  const row = await saveFeedback(db, {
    jobId,
    verdict,
    tags: review.tags ?? existing?.tags ?? [],
    note: review.note !== undefined ? review.note : existing?.note ?? null,
    createdBy: by,
  });
  if (verdict === 'rejected') {
    await db.query(
      `UPDATE social_hub.schedule SET status = 'cancelled', error = $2
        WHERE status = 'scheduled'
          AND content_item_id = (SELECT ci.id FROM social_hub.content_items ci JOIN explainers.jobs j ON ci.native_ref = j.id::text
                                  WHERE ci.vertical = 'explainers' AND j.id = $1::uuid)`,
      [jobId, REJECTED_SLOT_NOTE],
    );
  }
  return row;
}

export async function getFeedback(db: Queryable, jobId: string): Promise<FeedbackRow | null> {
  const { rows } = await db.query<FeedbackRow>(
    'SELECT * FROM explainers.feedback WHERE job_id = $1',
    [jobId],
  );
  return rows[0] ?? null;
}

/**
 * Hard regenerate (Social Hub, SH-15/SH-16/SH-54): render this topic again
 * now. A topic that already rendered goes back to `promoted` so
 * `requestRender` accepts it; the daily caps still apply. The new render
 * becomes the current version when it finishes; earlier ones stay as history.
 *
 * A regenerate is a whole new reel, analogy included (Lucas, 2026-11-08): the topic's analogy pick
 * moves to `jev_notes.analogies_retired`, so the render's first stage picks a fresh one (EX3-31) and
 * the picker refuses a retired name. A refused regenerate puts the pick back.
 */
export async function requestRerender(
  db: ExplainersDb,
  input: { topicId: string; settings: ExplainersSettings; now?: Date },
): Promise<RenderRequest> {
  const reopened = await db.query<{ id: string }>(
    `UPDATE explainers.topics SET status = 'promoted', updated_at = now() WHERE id = $1 AND status = 'rendered' RETURNING id`,
    [input.topicId],
  );
  const { rows: before } = await db.query<{ analogy: unknown }>(
    `SELECT jev_notes -> 'analogy' AS analogy FROM explainers.topics WHERE id = $1`,
    [input.topicId],
  );
  const pick = before[0]?.analogy ?? null;
  if (pick) {
    await db.query(
      `UPDATE explainers.topics
          SET jev_notes = (jev_notes - 'analogy')
                || jsonb_build_object('analogies_retired', COALESCE(jev_notes -> 'analogies_retired', '[]'::jsonb) || jsonb_build_array(jev_notes -> 'analogy')),
              updated_at = now()
        WHERE id = $1`,
      [input.topicId],
    );
  }
  const result = await requestRender(db, { topicId: input.topicId, trigger: 'click', settings: input.settings, now: input.now });
  // A cap refused it: the topic goes back to how it was, its analogy pick included.
  if (!result.ok) {
    if (reopened.rows[0]) {
      await db.query(`UPDATE explainers.topics SET status = 'rendered', updated_at = now() WHERE id = $1 AND status = 'promoted'`, [input.topicId]);
    }
    if (pick) {
      await db.query(
        `UPDATE explainers.topics
            SET jev_notes = jev_notes || jsonb_build_object('analogy', $2::jsonb,
                  'analogies_retired', (jev_notes -> 'analogies_retired') - (jsonb_array_length(jev_notes -> 'analogies_retired') - 1)),
                updated_at = now()
          WHERE id = $1`,
        [input.topicId, JSON.stringify(pick)],
      );
    }
  }
  return result;
}
