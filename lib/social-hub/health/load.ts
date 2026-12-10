import { liveHubQuery } from '@/lib/social-hub/db';
import { daysEnding } from '@/lib/social-hub/health/day/model';
import { readDays, type DayRead } from '@/lib/social-hub/health/day/read';
import { readinessFor, type Readiness } from '@/lib/social-hub/health/readiness';
import { nyDateOf } from '@/lib/social-hub/time';

/**
 * Never throws (like loadForPage). The Health page reads live on every load (plan.md H6): the run and slot records
 * of the days on screen, ending today, and the readiness rates. The 07:30 stored reports are no longer read here.
 */
export async function loadHealthPage(now: Date, windowDays: 14 | 30): Promise<{ read: DayRead; readiness: Readiness[]; today: string } | { error: string }> {
  try {
    const today = nyDateOf(now)!;
    const days = daysEnding(today, windowDays);
    const [read, readiness] = await Promise.all([readDays(liveHubQuery, days[0]!, today, now), readinessFor(liveHubQuery, now).catch((): Readiness[] => [])]);
    return { read, readiness, today };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
