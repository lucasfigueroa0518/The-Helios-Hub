/**
 * wild_card.runs: one row per night, seed, "Make it" or revise (hub-contract.md §Tables). The hub
 * queues make_now / revise rows; the worker claims them (FOR UPDATE SKIP LOCKED) and records nights.
 */
import { iso, isoNow, json, num, setList, strOrNull, type Col } from './sql';
import type { Q, RunKind, RunState, WildCardRunRow } from './types';

export type { WildCardRunRow } from './types';
export type RunRow = WildCardRunRow;

export const RUN_COLUMNS = `id::text AS id, kind, ref::text AS ref, state, stop_reason, made, cost_usd, payload, started_at, finished_at, created_at`;

export function toRunRow(r: Record<string, unknown>): WildCardRunRow {
  return {
    id: String(r.id),
    kind: r.kind as RunKind,
    ref: strOrNull(r.ref),
    state: r.state as RunState,
    stopReason: strOrNull(r.stop_reason),
    made: num(r.made),
    costUsd: num(r.cost_usd),
    payload: (r.payload ?? {}) as Record<string, unknown>,
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
    createdAt: isoNow(r.created_at),
  };
}

export interface NewRun {
  kind: RunKind;
  ref?: string | null;
  /** 'queued' (default) for the worker to claim; 'running' for a run the worker starts itself (a night). */
  state?: Extract<RunState, 'queued' | 'running'>;
  payload?: Record<string, unknown>;
}

export const INSERT_RUN_SQL = `INSERT INTO wild_card.runs (kind, ref, state, payload, started_at)
VALUES ($1, $2::uuid, $3, $4::jsonb, CASE WHEN $3 = 'running' THEN now() END)
RETURNING id::text AS id`;

export async function insertRun(q: Q, r: NewRun): Promise<string> {
  const { rows } = await q(INSERT_RUN_SQL, [r.kind, r.ref ?? null, r.state ?? 'queued', JSON.stringify(r.payload ?? {})]);
  return String(rows[0].id);
}

export async function getRun(q: Q, id: string): Promise<WildCardRunRow | null> {
  const { rows } = await q(`SELECT ${RUN_COLUMNS} FROM wild_card.runs WHERE id = $1::uuid`, [id]);
  return rows[0] ? toRunRow(rows[0]) : null;
}

export async function listRuns(q: Q, o: { kinds?: RunKind[]; states?: RunState[]; ref?: string; limit?: number } = {}): Promise<WildCardRunRow[]> {
  const { rows } = await q(
    `SELECT ${RUN_COLUMNS} FROM wild_card.runs
      WHERE ($1::text[] IS NULL OR kind = ANY($1::text[])) AND ($2::text[] IS NULL OR state = ANY($2::text[])) AND ($3::uuid IS NULL OR ref = $3::uuid)
      ORDER BY created_at DESC, id LIMIT $4`,
    [o.kinds ?? null, o.states ?? null, o.ref ?? null, o.limit ?? 100],
  );
  return rows.map(toRunRow);
}

/** The newest night run created on this New York date (any state), or null. */
export async function findNightRun(q: Q, nyDate: string): Promise<WildCardRunRow | null> {
  const { rows } = await q(
    `SELECT ${RUN_COLUMNS} FROM wild_card.runs
      WHERE kind = 'night' AND (created_at AT TIME ZONE 'America/New_York')::date = $1::date
      ORDER BY created_at DESC, id LIMIT 1`,
    [nyDate],
  );
  return rows[0] ? toRunRow(rows[0]) : null;
}

export type RunPatch = Partial<Pick<WildCardRunRow, 'state' | 'stopReason' | 'made' | 'costUsd' | 'payload' | 'startedAt' | 'finishedAt'>>;

const RUN_PATCH_COLS: Record<keyof RunPatch, Col> = {
  state: { col: 'state' },
  stopReason: { col: 'stop_reason' },
  made: { col: 'made', cast: 'int' },
  costUsd: { col: 'cost_usd', cast: 'numeric' },
  payload: { col: 'payload', cast: 'jsonb', to: json },
  startedAt: { col: 'started_at', cast: 'timestamptz' },
  finishedAt: { col: 'finished_at', cast: 'timestamptz' },
};

export async function updateRun(q: Q, id: string, patch: RunPatch): Promise<void> {
  const set = setList(patch, RUN_PATCH_COLS, 2);
  if (!set.params.length) return;
  await q(`UPDATE wild_card.runs SET ${set.sql} WHERE id = $1::uuid`, [id, ...set.params]);
}

/** Ends a run: its final state and numbers, finished_at = now(); payload keys merge into the stored payload. */
export async function finishRun(
  q: Q,
  id: string,
  r: { state: Extract<RunState, 'done' | 'failed' | 'skipped'>; stopReason?: string | null; made?: number; costUsd?: number; payload?: Record<string, unknown> },
): Promise<void> {
  await q(
    `UPDATE wild_card.runs SET state = $2, stop_reason = $3, made = coalesce($4::int, made), cost_usd = coalesce($5::numeric, cost_usd),
            payload = payload || $6::jsonb, finished_at = now()
      WHERE id = $1::uuid`,
    [id, r.state, r.stopReason ?? null, r.made ?? null, r.costUsd ?? null, JSON.stringify(r.payload ?? {})],
  );
}

/** The oldest queued run of these kinds, now running; null when none. Two workers never get the same run. */
export const CLAIM_RUN_SQL = `UPDATE wild_card.runs SET state = 'running', started_at = now()
 WHERE id = (SELECT id FROM wild_card.runs WHERE state = 'queued' AND kind = ANY($1::text[])
              ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING ${RUN_COLUMNS}`;

export async function claimNextRun(q: Q, kinds: RunKind[]): Promise<WildCardRunRow | null> {
  if (!kinds.length) return null;
  const { rows } = await q(CLAIM_RUN_SQL, [kinds]);
  return rows[0] ? toRunRow(rows[0]) : null;
}

/**
 * The worker's startup reaper (one worker per database: anything running at boot died with the previous process):
 * running runs and seeds fail; ideas left `making` or `make_requested` with no queued run to make them fail (a run that
 * was running is failed by this same statement, so only a queued one still counts); a waiting post with no frames (a
 * make that died between its row and its upload, before the row was written last) is archived as 'incomplete', logged.
 * A night row stays and still holds its date, so a killed night is never run again that date.
 */
export const REAP_STALE_SQL = `WITH r AS (
  UPDATE wild_card.runs SET state = 'failed', stop_reason = 'Worker restarted while this run was running.', finished_at = now()
   WHERE state = 'running' RETURNING 1
), s AS (
  UPDATE wild_card.seeds SET state = 'failed', error = 'Worker restarted while this seed was running.', updated_at = now()
   WHERE state = 'running' RETURNING 1
), i AS (
  UPDATE wild_card.ideas SET state = 'failed', rank = NULL,
         rank_why = left(concat_ws(' · ', nullif(rank_why, ''), 'the worker stopped before it was made'), 1000), updated_at = now()
   WHERE state IN ('making', 'make_requested')
     AND NOT EXISTS (SELECT 1 FROM wild_card.runs q WHERE q.ref = wild_card.ideas.id AND q.kind = 'make_now' AND q.state = 'queued')
  RETURNING 1
), p AS (
  UPDATE wild_card.posts SET review_state = 'archived', archived_at = now(), archive_reason = 'incomplete', updated_at = now()
   WHERE review_state = 'waiting' AND posted_at IS NULL AND (frames IS NULL OR jsonb_array_length(frames) = 0)
  RETURNING id
), l AS (
  INSERT INTO wild_card.review_log (post_id, action, reason, "by") SELECT id, 'archive', 'incomplete', 'worker' FROM p RETURNING 1
)
SELECT (SELECT count(*) FROM r)::int AS runs, (SELECT count(*) FROM s)::int AS seeds,
       (SELECT count(*) FROM i)::int AS ideas, (SELECT count(*) FROM p)::int AS posts`;

export async function reapStaleWork(q: Q): Promise<{ runs: number; seeds: number; ideas: number; posts: number }> {
  const { rows } = await q(REAP_STALE_SQL);
  const r = rows[0] ?? {};
  return { runs: num(r.runs), seeds: num(r.seeds), ideas: num(r.ideas), posts: num(r.posts) };
}
