import type { HubQuery } from '@/lib/social-hub/db';
import { reasonFor } from '@/lib/social-hub/health/reasons';
import { emptyReport, funnelFrom, publishingFor, withPublishing, type Reporter } from '@/lib/social-hub/health/reporters/shared';
import { cycleBounds } from '@/lib/social-hub/health/time';
import type { FailureEvent } from '@/lib/social-hub/health/types';

type RunRow = { id: string; kind: string; state: string; stop_reason: string | null; error: string | null; made: number; cost_usd: number; at: string };

/**
 * Wild Card's night (planning/Wild Card/hub-contract.md §Rules). The 1:00 AM night does not fill a day: it tops the
 * stock back up to the target, and approved posts fill the slots in pool order. So the night is judged on its own run
 * (failed, or stopped at the cap) and the slot it owes (lead 2) on whether an approved post is waiting to fill it. A
 * person's seed, Make it or revise that failed in the night's window is a warning; it is not the night's work.
 */
export const reportWildCard: Reporter = async (q: HubQuery, { night, posting }) => {
  const { start, end } = cycleBounds(night);
  const runs = (await q<RunRow>(
    `SELECT id::text, kind, state, stop_reason, payload->>'error' AS error, made, cost_usd::float8 AS cost_usd,
            COALESCE(started_at, created_at)::text AS at
       FROM wild_card.runs
      WHERE COALESCE(started_at, created_at) >= $1 AND COALESCE(started_at, created_at) < $2
      ORDER BY created_at`,
    [start.toISOString(), end.toISOString()],
  )).rows;
  const nights = runs.filter((r) => r.kind === 'night');
  const failures: FailureEvent[] = [];
  for (const run of runs) {
    const at = new Date(run.at).toISOString();
    const raw = run.error ?? run.stop_reason ?? undefined;
    if (run.state === 'failed') {
      failures.push({ vertical: 'wild_card', night, at, stage: 'run', reason: reasonFor('run', raw ?? null), severity: run.kind === 'night' ? 'failed' : 'warning', rawError: raw, runId: run.id, spentUsd: run.cost_usd });
    } else if (run.kind === 'night' && /cap/i.test(run.stop_reason ?? '')) {
      failures.push({ vertical: 'wild_card', night, at, stage: 'run', reason: 'cap_hit', severity: 'warning', rawError: raw, runId: run.id, spentUsd: run.cost_usd });
    }
  }
  // Approved, unposted posts still good on the night's date: what can fill the slot the night owes.
  const approved = (await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM wild_card.posts
      WHERE review_state = 'approved' AND posted_at IS NULL AND (good_until IS NULL OR good_until >= $1::date)`,
    [night],
  ).catch(() => ({ rows: [{ n: 0 }] }))).rows[0]?.n ?? 0;
  const made = nights.reduce((n, r) => n + (r.state === 'done' ? r.made : 0), 0);
  const base = {
    ...emptyReport('wild_card', night),
    ran: nights.some((r) => ['done', 'failed', 'skipped'].includes(r.state)),
    made,
    funnel: funnelFrom(nights.length, [['run', nights.filter((r) => r.state === 'failed').length]]),
    failures,
    spendUsd: runs.reduce((n, r) => n + r.cost_usd, 0),
    nearCap: nights.some((r) => /cap/i.test(r.stop_reason ?? '')),
  };
  return withPublishing(base, posting, await publishingFor(q, 'wild_card', night), undefined, approved);
};
