import type { HubQuery } from '@/lib/social-hub/db';
import { reasonFor } from '@/lib/social-hub/health/reasons';
import { emptyReport, funnelFrom, goneFailures, goneRefs, publishingFor, quotaDay, quotaFor, withPublishing, type Reporter } from '@/lib/social-hub/health/reporters/shared';
import { cycleBounds } from '@/lib/social-hub/health/time';
import { nyDateOf } from '@/lib/social-hub/time';
import { SERIES_OF_VERTICAL, STORY_VERTICALS, verticalOfSeries, type StoryVertical } from '@/lib/social-hub/story-types';
import type { FailureEvent } from '@/lib/social-hub/health/types';

const MADE = ['ready', 'approved', 'scheduled', 'publishing', 'published'];
/** A person approved it (or it already went out): it can post on its own. */
const APPROVED = ['approved', 'scheduled', 'publishing', 'published'];
type SetRow = { id: string; series: string; status: string; flagged: boolean; error: string | null; spend_usd: number; at: string; ny_date: string };

/**
 * A Stories-format type's night (SS-1: Morning Download, Are you smarter than AI? and Real or AI? each report on
 * their own): the auto sets the night BUILT (created in the night's cycle, whatever date each fills: a night fills
 * the earliest empty date of night..night+lead, not always night+lead), and what is already booked on the date it
 * fills (Bald-Eagle D4: Morning Download the night itself, the other two 2 days on; quotaDay).
 *
 * Made: built and still alive on the spine (a set deleted or rejected in the hub is not made, lib/social-hub/reopen.ts).
 * Covered: made and either approved, or built for a later day than today (a person still has time to approve it).
 * A built set waiting for approval on its own day is not covered: nothing can post it yet.
 */
export function makeStoriesReporter(vertical: StoryVertical): Reporter {
  const series = SERIES_OF_VERTICAL[vertical];
  return async (q: HubQuery, { night, posting, now }) => {
    const date = quotaDay(night, vertical);
    const { start, end } = cycleBounds(night);
    const sets = (await q<SetRow>(
      `SELECT id::text, series, status, flagged, error, spend_usd::float8 AS spend_usd, created_at::text AS at, ny_date::text AS ny_date
         FROM stories.sets WHERE created_at >= $1 AND created_at < $2 AND trigger = 'auto' AND mode = 'production'`,
      [start.toISOString(), end.toISOString()],
    )).rows.filter((s) => verticalOfSeries(s.series) === vertical);
    const gone = await goneRefs(q, STORY_VERTICALS, sets.map((s) => s.id));
    const label = (s: SetRow) => s.series.replace(/_/g, ' ');
    const failures: FailureEvent[] = [];
    for (const s of sets) {
      const item = { kind: 'story-set', id: s.id, label: label(s) };
      if (s.status === 'failed') failures.push({ vertical, night, at: new Date(s.at).toISOString(), stage: 'build', reason: reasonFor('build', s.error), severity: 'failed', rawError: s.error ?? undefined, item });
      if (s.status === 'skipped' && s.error) failures.push({ vertical, night, at: new Date(s.at).toISOString(), stage: 'build', reason: reasonFor('build', s.error), severity: 'warning', rawError: s.error, item });
    }
    const built = sets.filter((s) => MADE.includes(s.status));
    const alive = built.filter((s) => !gone.has(s.id) || s.status === 'published');
    failures.push(...goneFailures(vertical, night, built.filter((s) => !alive.includes(s)).map((s) => ({ id: s.id, at: s.at, label: label(s), kind: 'story-set' }))));
    // Built is not postable: a `ready` set posts only after a person approves it (and never on its own while a frame is
    // flagged).
    for (const s of alive.filter((x) => x.status === 'ready')) {
      const item = { kind: 'story-set', id: s.id, label: label(s) };
      failures.push({ vertical, night, at: new Date(s.at).toISOString(), stage: 'review', reason: 'awaiting_approval', severity: 'warning', rawError: s.flagged ? 'built with flagged frames; needs a person to review and approve it' : 'built; needs a person to approve it', item });
    }
    const today = nyDateOf(now.toISOString())!;
    const covered = alive.filter((s) => APPROVED.includes(s.status) || s.ny_date > today).length;
    const made = alive.length;
    const base = {
      ...emptyReport(vertical, night),
      ran: sets.length > 0,
      made,
      funnel: funnelFrom(sets.length, [['build', sets.length - built.length], ['review', built.length - made]]),
      failures,
      spendUsd: sets.reduce((n, s) => n + s.spend_usd, 0),
    };
    // The date the night filled: the earliest date it built a set for (a catch-up fills an empty date before
    // night+lead), else the type's steady target date. Its slots are what the night owed.
    // A filled date with no slot of the type's (an old fixture, a moved slot) keeps the steady date.
    const builtDay = built.map((s) => s.ny_date).filter(Boolean).sort()[0];
    const filledDay = builtDay && quotaFor(posting, night, builtDay) > 0 ? builtDay : date;
    const publishing = await publishingFor(q, vertical, night);
    // Bookings on the type's target date (a booking's slot names its series: `ai_trivia` or `t0510:ai_trivia`).
    const { rows } = await q<{ source: string; n: number }>(
      `SELECT source, count(*)::int AS n FROM social_hub.schedule
        WHERE vertical = $3 AND ny_date = $1::date AND status <> 'cancelled'
          AND (slot = $2 OR split_part(slot, ':', 2) = $2)
        GROUP BY source`,
      [filledDay, series, vertical],
    );
    const placed = rows.find((r) => r.source === 'user')?.n ?? 0;
    const filled = rows.find((r) => r.source === 'auto')?.n ?? 0;
    return withPublishing(base, posting, { ...publishing, placedToday: placed, filledAutoToday: filled }, filledDay, covered);
  };
}

/** Morning Download's night (the hub id `stories` kept, SS-1). */
export const reportStories: Reporter = makeStoriesReporter('stories');
