/** lfd.* reads and writes, plus the shared used-photo read (CI-32: published in the last 20 days; spec §5, §7.1). */
import { readUsedLedger, USED_PHOTO_DAYS, type LedgerReadOptions, type UsedLedger } from '@/lib/photos/used';
import { RUN_HANG_BACKSTOP_INTERVAL } from '@/lib/content-runs/hang-guard';
import type { HubQuery } from '@/lib/social-hub/db';
import { itemGoneSql } from '@/lib/social-hub/reopen';

export type PreviousPost = { nyDate: string; ideaIds: string[]; stories: Array<{ headline: string; body: string }> };

/**
 * SQL: the lfd.posts row aliased `p` still counts as a made post. A rejected post doesn't, and neither does a post in
 * review deleted or archived on the spine (the hub's delete, the 2026-11-29 purge; lib/social-hub/reopen.ts): it never
 * went out, so its stories are not used. A published post stays used even if its spine item is deleted later.
 */
export const LFD_POST_LIVE_SQL = `p.status <> 'rejected' AND NOT (p.status = 'review' AND ${itemGoneSql('last_few_days', 'p.id::text')})`;

/**
 * The last n posts that weren't rejected (or deleted on the spine before going out), newest first. Their stories feed
 * the repeat check (spec §3.3). `beforeNyDate` (a replay in the meme lab's LFD simulation) keeps only posts dated before that day.
 */
export async function previousPosts(q: HubQuery, n: number, beforeNyDate?: string): Promise<PreviousPost[]> {
  const { rows } = await q<{ ny_date: string; idea_ids: string[]; stories: Array<{ headline: string; body: string }> }>(
    beforeNyDate
      ? `SELECT ny_date::text AS ny_date, idea_ids, stories FROM lfd.posts p WHERE ${LFD_POST_LIVE_SQL} AND ny_date < $2::date ORDER BY ny_date DESC, created_at DESC LIMIT $1`
      : `SELECT ny_date::text AS ny_date, idea_ids, stories FROM lfd.posts p WHERE ${LFD_POST_LIVE_SQL} ORDER BY ny_date DESC, created_at DESC LIMIT $1`,
    beforeNyDate ? [n, beforeNyDate] : [n],
  );
  return rows.map((r) => ({ nyDate: r.ny_date, ideaIds: r.idea_ids, stories: r.stories.map((s) => ({ headline: s.headline, body: s.body })) }));
}

export function usedIdeaIds(previous: PreviousPost[]): Set<string> {
  return new Set(previous.flatMap((p) => p.ideaIds));
}

/** The used-photo ledger (URLs and hashes of photos published in the last `days`). */
export function recentPhotoLedger(q: HubQuery, now: Date, days = USED_PHOTO_DAYS, opts: LedgerReadOptions = {}): Promise<UsedLedger> {
  return readUsedLedger((text, params) => q(text, params), now, days, opts);
}

export async function recentPhotoUrls(q: HubQuery, now: Date, days = USED_PHOTO_DAYS): Promise<Set<string>> {
  return new Set((await recentPhotoLedger(q, now, days)).urls);
}

/**
 * Hang guard only; long runs are normal (CI decision 2026-11-10). A run still 'running' after RUN_HANG_BACKSTOP_INTERVAL
 * is assumed dead. Runs left behind by a crash or restart are reaped sooner, at worker startup (reapRunsAtStartup).
 */
export const ABANDONED_AFTER = RUN_HANG_BACKSTOP_INTERVAL;

/**
 * Called once when helios-social boots, before it claims anything: this vertical's runs only run inside that one
 * process, so a run still 'running' at boot died with the previous process. Returns how many were failed.
 */
export async function reapRunsAtStartup(q: HubQuery): Promise<number> {
  const { rows } = await q<{ id: string }>(
    `UPDATE lfd.runs SET status = 'failed', finished_at = now(), stop_reason = 'abandoned'
      WHERE status = 'running' RETURNING id::text AS id`,
  );
  return rows.length;
}

/**
 * After a crash (the worker died mid-run and reapRunsAtStartup failed the run as 'abandoned'): queue the day's
 * scheduled run once more, when today's scheduled run was abandoned and no other scheduled run was queued today.
 * That allows one retry per day: if the retry dies too, today then has two scheduled runs and nothing is queued again.
 * The caller decides whether today's slot is still ahead (`slotAhead`); the run itself still checks the state and
 * the day's quota (carryOutLfdRun). Returns the new run's id, or null.
 */
export async function requeueCrashedRun(q: HubQuery, nyDate: string, slotAhead: () => Promise<boolean>): Promise<string | null> {
  const { rows } = await q<{ id: string; cap_usd: number }>(
    `SELECT r.id::text AS id, r.cap_usd::double precision AS cap_usd FROM lfd.runs r
      WHERE r.trigger = 'scheduled' AND r.status = 'failed' AND r.stop_reason = 'abandoned'
        AND (r.requested_at AT TIME ZONE 'America/New_York')::date = $1::date
        AND NOT EXISTS (SELECT 1 FROM lfd.runs o
                         WHERE o.trigger = 'scheduled' AND o.id <> r.id
                           AND (o.requested_at AT TIME ZONE 'America/New_York')::date = $1::date)
      ORDER BY r.requested_at DESC LIMIT 1`,
    [nyDate],
  );
  const crashed = rows[0];
  if (!crashed || !(await slotAhead())) return null;
  return requestRun(q, 'scheduled', crashed.cap_usd);
}

export async function startRun(q: HubQuery, trigger: 'scheduled' | 'manual', capUsd: number, nyDate: string): Promise<string> {
  await q(
    `UPDATE lfd.runs SET status = 'failed', finished_at = now(), stop_reason = 'abandoned'
      WHERE status = 'running' AND started_at < now() - interval '${ABANDONED_AFTER}'`,
  );
  try {
    const { rows } = await q<{ id: string }>(
      `INSERT INTO lfd.runs (trigger, status, started_at, cap_usd, ny_date) VALUES ($1, 'running', now(), $2, $3) RETURNING id`,
      [trigger, capUsd, nyDate],
    );
    return rows[0]!.id;
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === '23505' || /idx_lfd_runs_single_running|duplicate key/.test(e.message ?? '')) throw new Error('a Last Few Days run is already in progress');
    throw err;
  }
}

export async function finishRun(
  q: HubQuery,
  id: string,
  o: { status: 'ok' | 'partial' | 'failed' | 'skipped'; stopReason?: string; error?: string; claudeUsd: number; jevUsd: number; record: unknown },
): Promise<boolean> {
  // Only a running run: one the worker already failed (the 30-minute timeout) keeps its failed row.
  const { rows } = await q<{ id: string }>(
    `UPDATE lfd.runs SET status = $2, finished_at = now(), stop_reason = $3, error = $4, claude_usd = $5, jev_usd = $6, total_usd = $5::double precision + $6::double precision, record = $7::jsonb
      WHERE id = $1 AND status = 'running' RETURNING id`,
    [id, o.status, o.stopReason ?? null, o.error ?? null, o.claudeUsd, o.jevUsd, JSON.stringify(o.record)],
  );
  return rows.length > 0;
}

export async function insertPost(
  q: HubQuery,
  p: { runId: string | null; slug: string; nyDate: string; ideaIds: string[]; stories: unknown[]; render: unknown; caption: string; slideObjects: string[]; fitProblems: string[]; renderProblems?: string[]; short: boolean },
): Promise<string> {
  const { rows } = await q<{ id: string }>(
    `INSERT INTO lfd.posts (run_id, slug, ny_date, status, idea_ids, stories, render, caption, slide_objects, fit_problems, render_problems, short)
     VALUES ($1, $2, $3, 'review', $4, $5::jsonb, $6::jsonb, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11) RETURNING id`,
    [p.runId, p.slug, p.nyDate, p.ideaIds, JSON.stringify(p.stories), JSON.stringify(p.render), p.caption, JSON.stringify(p.slideObjects), JSON.stringify(p.fitProblems), JSON.stringify(p.renderProblems ?? []), p.short],
  );
  return rows[0]!.id;
}

export type ClaimedRun = { id: string; trigger: 'scheduled' | 'manual' };

/**
 * Queue a run: the 3:00 clock or the hub's "Make Last Few Days now" (docs/social-overnight.md
 * contract item 1). Null when one is already queued (the single-requested index). Only the worker runs it.
 */
export async function requestRun(q: HubQuery, trigger: 'scheduled' | 'manual', capUsd: number): Promise<string | null> {
  const { rows } = await q<{ id: string }>(
    `INSERT INTO lfd.runs (trigger, status, cap_usd) VALUES ($1, 'requested', $2) ON CONFLICT DO NOTHING RETURNING id::text AS id`,
    [trigger, capUsd],
  );
  return rows[0]?.id ?? null;
}

/** Claim the queued run when none is running. A run left running past ABANDONED_AFTER is failed first, as in startRun. */
export async function claimRun(q: HubQuery, now = new Date()): Promise<ClaimedRun | null> {
  await q(
    `UPDATE lfd.runs SET status = 'failed', finished_at = now(), stop_reason = 'abandoned'
      WHERE status = 'running' AND started_at < now() - interval '${ABANDONED_AFTER}'`,
  );
  try {
    const { rows } = await q<{ id: string; trigger: 'scheduled' | 'manual' }>(
      `UPDATE lfd.runs SET status = 'running', started_at = $1::timestamptz
        WHERE id = (
          SELECT id FROM lfd.runs
           WHERE status = 'requested'
             AND NOT EXISTS (SELECT 1 FROM lfd.runs r WHERE r.status = 'running')
           ORDER BY requested_at
           FOR UPDATE SKIP LOCKED
           LIMIT 1)
        RETURNING id::text AS id, trigger`,
      [now.toISOString()],
    );
    return rows[0] ? { id: rows[0].id, trigger: rows[0].trigger } : null;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return null;
    throw err;
  }
}

/** The claimed run becomes this run: its cap and day are set, nothing new is inserted (spec §7.1 queue). */
export async function adoptRun(q: HubQuery, id: string, capUsd: number, nyDate: string): Promise<string> {
  const { rows } = await q<{ id: string }>(
    `UPDATE lfd.runs SET cap_usd = $2, ny_date = $3::date WHERE id = $1 AND status = 'running' RETURNING id::text AS id`,
    [id, capUsd, nyDate],
  );
  if (!rows[0]) throw new Error(`Last Few Days run ${id} is not running: it was not claimed, or it already finished`);
  return rows[0].id;
}

/** The worker's last word on a claimed run that threw before the engine finished it. */
export async function failRun(q: HubQuery, id: string, error: string): Promise<void> {
  await q(
    `UPDATE lfd.runs SET status = 'failed', finished_at = now(), error = $2 WHERE id = $1 AND status = 'running'`,
    [id, error.slice(0, 2000)],
  );
}

/** The meme stage's spend and outcome on the run (lib/lfd/worker.ts): added to its total, kept in its record. */
export async function recordMemesSpend(q: HubQuery, runId: string, o: { placed: number; gated: number; costUsd: number; skipped?: string }): Promise<void> {
  await q(
    `UPDATE lfd.runs SET total_usd = total_usd + $2::double precision, claude_usd = claude_usd + $2::double precision,
            record = record || jsonb_build_object('memes', $3::jsonb) WHERE id = $1`,
    [runId, o.costUsd, JSON.stringify(o)],
  );
}
