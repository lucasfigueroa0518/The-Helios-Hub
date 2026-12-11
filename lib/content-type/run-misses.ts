import type { ProgressItem } from '@/lib/content-type/progress';
import type { HubQuery } from '@/lib/social-hub/db';
import { nyDateOf } from '@/lib/social-hub/time';
import type { Vertical } from '@/lib/social-hub/types';
import type { QuotaCandidate } from '@/lib/social-hub/views/day-rank';
import { SERIES_LABEL } from '@/lib/content-type/story-series';
import { isStoryVertical, STORY_VERTICALS, verticalOfSeries, type StoryVertical } from '@/lib/social-hub/story-types';
import { readDramaMisses } from '@/lib/reel-ai-drama/hub-read';

/**
 * "Run didn't finish" (Content page Phase B, B6): today's runs (New York
 * date) that ended without content, read from the records each type already
 * writes. Read only; no worker change.
 *
 *   Explainers  the topic's latest render failed, requested today        → that idea's card
 *   Stories     today's set was skipped, or failed while being built     → that series' card
 *   Reels       the idea's finish request failed today                   → that idea's card
 *   Carousels   today's latest daily run failed                          → every empty carousel card
 *   AI Events   today's latest build failed                              → its empty card
 *   Field Notes today's latest build failed                              → its empty card
 *   AI Drama    the pitch's latest job failed, requested today           → that idea's card
 *   Wild Card   a Make it run on the idea failed, requested today        → that idea's card
 *
 * A Stories set that failed after it had a minute failed while posting: it was
 * made, so it is not a run that didn't finish.
 */
export type RunMiss = { key: string | null; title: string; detail: string | null };
export type RunMisses = Record<Vertical, RunMiss[]>;

export const NO_MISSES: RunMisses = { reels: [], carousels: [], explainers: [], stories: [], ai_trivia: [], real_or_ai: [], last_few_days: [], ai_events: [], field_notes: [], reel_ai_drama: [], wild_card: [] };
export const MISS_TITLE = 'Run didn’t finish';

const DETAIL_MAX = 140;
const short = (text: string | null | undefined): string | null => {
  const t = text?.trim();
  if (!t) return null;
  return t.length > DETAIL_MAX ? `${t.slice(0, DETAIL_MAX - 1)}…` : t;
};
const SERIES: Readonly<Record<string, string>> = SERIES_LABEL;

export async function readRunMisses(q: HubQuery, now = new Date()): Promise<RunMisses> {
  const today = nyDateOf(now)!;
  // A type whose tables can't be read shows no line; the card keeps "Not made yet".
  const read = <T,>(p: Promise<{ rows: T[] }>): Promise<T[]> => p.then((r) => r.rows).catch(() => [] as T[]);
  const [explainers, stories, reels, carousels, aiEvents, fieldNotes, drama, wildCard] = await Promise.all([
    read(q<{ key: string; reason: string | null }>(
      `SELECT j.topic_id::text AS key, j.error AS reason
         FROM explainers.jobs j
        WHERE j.id IN (SELECT DISTINCT ON (topic_id) id FROM explainers.jobs ORDER BY topic_id, requested_at DESC, seq DESC)
          AND j.status = 'failed'
          AND (j.requested_at AT TIME ZONE 'America/New_York')::date = $1::date`,
      [today],
    )),
    read(q<{ key: string; status: string; reason: string | null }>(
      `SELECT series AS key, status, error AS reason
         FROM stories.sets
        WHERE ny_date = $1::date
          AND (status = 'skipped' OR (status = 'failed' AND publish_at IS NULL))
        ORDER BY updated_at DESC`,
      [today],
    )),
    read(q<{ key: string; reason: string | null }>(
      `SELECT post_idea_id::text AS key, error AS reason
         FROM reels.finish_requests
        WHERE status = 'failed' AND (updated_at AT TIME ZONE 'America/New_York')::date = $1::date`,
      [today],
    )),
    read(q<{ status: string; trigger: string; reason: string | null }>(
      `SELECT status, trigger, error AS reason
         FROM social.runs
        WHERE kind = 'daily' AND (requested_at AT TIME ZONE 'America/New_York')::date = $1::date
        ORDER BY requested_at DESC
        LIMIT 1`,
      [today],
    )),
    read(q<{ status: string; trigger: string; reason: string | null }>(
      `SELECT status, trigger, error AS reason
         FROM ai_events.runs
        WHERE kind = 'build' AND (requested_at AT TIME ZONE 'America/New_York')::date = $1::date
        ORDER BY requested_at DESC
        LIMIT 1`,
      [today],
    )),
    read(q<{ status: string; trigger: string; reason: string | null }>(
      `SELECT status, trigger, error AS reason
         FROM field_notes.runs
        WHERE kind = 'build' AND (requested_at AT TIME ZONE 'America/New_York')::date = $1::date
        ORDER BY requested_at DESC
        LIMIT 1`,
      [today],
    )),
    // AI Drama Reels (lib/reel-ai-drama/hub.ts); an unapplied schema shows no line, like the rest.
    readDramaMisses(q, today).catch(() => [] as Array<{ key: string; reason: string | null }>),
    // Wild Card (wild_card.runs): a Make it run is keyed by its idea; the error sits in stop_reason or the payload.
    read(q<{ key: string; reason: string | null }>(
      `SELECT ref::text AS key, COALESCE(stop_reason, payload->>'error') AS reason
         FROM wild_card.runs
        WHERE kind = 'make_now' AND state = 'failed' AND ref IS NOT NULL
          AND (created_at AT TIME ZONE 'America/New_York')::date = $1::date`,
      [today],
    )),
  ]);
  return {
    reel_ai_drama: drama.map((r) => ({ key: r.key, title: MISS_TITLE, detail: short(r.reason) })),
    wild_card: wildCard.map((r) => ({ key: r.key, title: MISS_TITLE, detail: short(r.reason) })),
    explainers: explainers.map((r) => ({ key: r.key, title: MISS_TITLE, detail: short(r.reason) })),
    reels: reels.map((r) => ({ key: r.key, title: MISS_TITLE, detail: short(r.reason) })),
    // Each Stories-format type gets its own series' misses (SS-1; a set's key is its series).
    ...Object.fromEntries(STORY_VERTICALS.map((v) => [v, stories.filter((r) => verticalOfSeries(r.key) === v).map((r) => {
      const why = short(r.reason);
      return { key: r.key, title: MISS_TITLE, detail: `${SERIES[r.key] ?? r.key}: ${r.status}${why ? `, ${why}` : ''}` };
    })])) as Record<StoryVertical, RunMiss[]>,
    carousels: carousels
      .filter((r) => r.status === 'failed')
      .map((r) => ({
        key: null,
        title: r.trigger === 'scheduled' ? 'Tonight’s carousel run didn’t finish' : 'The carousel run didn’t finish',
        detail: short(r.reason),
      })),
    // Last Few Days has no "run didn't finish" line yet (its runs live in lfd.runs); an empty card keeps "Not made yet".
    last_few_days: [],
    ai_events: aiEvents
      .filter((r) => r.status === 'failed')
      .map((r) => ({
        key: null,
        title: r.trigger === 'scheduled' ? 'The Sunday AI Events run didn’t finish' : 'The AI Events run didn’t finish',
        detail: short(r.reason),
      })),
    field_notes: fieldNotes
      .filter((r) => r.status === 'failed')
      .map((r) => ({
        key: null,
        title: r.trigger === 'scheduled' ? 'The scheduled Field Notes run didn’t finish' : 'The Field Notes run didn’t finish',
        detail: short(r.reason),
      })),
  };
}

/** The miss an empty card shows: never on a card with content or with a run in flight. */
export function missFor(c: QuotaCandidate, misses: RunMisses, run: ProgressItem | null): RunMiss | null {
  if (c.post || run) return null;
  const list = misses[c.vertical] ?? [];
  if (c.vertical === 'carousels' || c.vertical === 'ai_events' || c.vertical === 'field_notes') return list[0] ?? null;
  if (isStoryVertical(c.vertical)) return c.seriesId ? list.find((m) => m.key === c.seriesId) ?? null : null;
  const ideaId = c.idea?.id;
  if (!ideaId) return null;
  return list.find((m) => m.key != null && (ideaId === m.key || ideaId.endsWith(`:${m.key}`))) ?? null;
}
