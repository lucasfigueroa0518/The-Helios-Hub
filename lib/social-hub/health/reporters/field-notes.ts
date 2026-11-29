import type { HubQuery } from '@/lib/social-hub/db';
import { reasonFor } from '@/lib/social-hub/health/reasons';
import { emptyReport, funnelFrom, publishingFor, quotaDay, withPublishing, type Reporter } from '@/lib/social-hub/health/reporters/shared';
import { cycleBounds } from '@/lib/social-hub/health/time';
import type { FailureEvent } from '@/lib/social-hub/health/types';

type RunRow = { id: string; status: string; stop_reason: string | null; error: string | null; total_usd: number; cap_usd: number; at: string; ny_date: string | null };

/** Why a scheduled run skipped, as a Health reason: a person must act (photos, questions), or no tip was usable. */
function skipReason(stop: string | null): string {
  if (/^photos-short/.test(stop ?? '')) return 'photos_short';
  if (/^scoring-not-approved/.test(stop ?? '')) return 'scoring_not_approved';
  return 'no_tip';
}

/**
 * Field Notes' night (night N runs 08:00 on N−1 to 07:30 on N). Its 2:00 AM run on day N falls in
 * night N, so that night reports the scheduled builds; the run makes N+2's post (Bald-Eagle D4), so
 * quotaFor asks about day N+2 and the bookings read are N+2's. Its afternoon post falls in night N+1,
 * which reports the slot as "yesterday" (publishingFor reads N−1). A manual Generate or Rebuild post is a
 * person's, not the night's. A scheduled run skipped because a post already waits (a person
 * made it, or the cap on pending drafts) counts as made.
 *
 * The slot the night is judged on is the one its run actually filled: the run's `ny_date`, the earliest empty Field
 * Notes day in N..N+2 (lib/field-notes/clock.ts fieldNotesTarget). It is N+2 only in the steady state; after a missed
 * slot the next runs keep aiming at the missed one (Lucas, 2026-11-27: a slot the run could fill but that never got a
 * post in the review hub is a bad night). With no run that night it falls back to N+2. A run skipped because a
 * person has to act (photos short, questions not approved; BLOCKED_REASONS) leaves the night short, not failed.
 */
export const reportFieldNotes: Reporter = async (q: HubQuery, { night, posting }) => {
  const { start, end } = cycleBounds(night);
  const runs = (await q<RunRow>(
    `SELECT id::text, status, stop_reason, error, total_usd::float8 AS total_usd, cap_usd::float8 AS cap_usd,
            COALESCE(started_at, requested_at)::text AS at, ny_date::text AS ny_date
       FROM field_notes.runs
      WHERE trigger = 'scheduled' AND kind = 'build'
        AND COALESCE(started_at, requested_at) >= $1 AND COALESCE(started_at, requested_at) < $2
      ORDER BY requested_at`,
    [start.toISOString(), end.toISOString()],
  )).rows;
  const failures: FailureEvent[] = [];
  const postExists = (r: RunRow) => r.status === 'skipped' && /^(post-exists|draft-cap|pending)/.test(r.stop_reason ?? '');
  for (const run of runs) {
    const at = new Date(run.at).toISOString();
    if (run.status === 'failed') {
      failures.push({ vertical: 'field_notes', night, at, stage: 'run', reason: reasonFor('run', run.error ?? run.stop_reason), severity: 'failed', rawError: run.error ?? run.stop_reason ?? undefined, runId: run.id, spentUsd: run.total_usd });
    } else if (run.status === 'skipped' && !postExists(run)) {
      // No post: the made check judges the slot; the reason says whether a person has to act.
      failures.push({ vertical: 'field_notes', night, at, stage: 'run', reason: skipReason(run.stop_reason), severity: 'warning', rawError: run.stop_reason ?? undefined, runId: run.id, spentUsd: run.total_usd });
    } else if (run.status === 'partial') {
      failures.push({ vertical: 'field_notes', night, at, stage: 'run', reason: reasonFor('run', run.stop_reason), severity: 'warning', rawError: run.stop_reason ?? undefined, runId: run.id, spentUsd: run.total_usd });
    }
  }
  const made = runs.filter((r) => r.status === 'ok' || r.status === 'partial' || postExists(r)).length;
  const base = {
    ...emptyReport('field_notes', night),
    ran: runs.some((r) => ['ok', 'partial', 'failed', 'skipped'].includes(r.status)),
    made,
    funnel: funnelFrom(runs.length, [['run', runs.filter((r) => r.status === 'failed').length]]),
    failures,
    spendUsd: runs.reduce((n, r) => n + r.total_usd, 0),
    nearCap: runs.some((r) => r.cap_usd > 0 && r.total_usd >= 0.9 * r.cap_usd),
  };
  // The date the night's run filled (its ny_date), else the steady-state N+2.
  const slotDay = runs.map((r) => r.ny_date?.slice(0, 10)).find((d): d is string => !!d) ?? quotaDay(night, 'field_notes');
  return withPublishing(base, posting, await publishingFor(q, 'field_notes', night, slotDay), slotDay);
};
