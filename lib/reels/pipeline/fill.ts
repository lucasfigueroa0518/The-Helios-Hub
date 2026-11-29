import { dbQuery } from '@/lib/db';
import { UNAPPROVED_MADE_DAYS } from '@/lib/content-type/unslot';
import { PASSING_REELS_PER_NIGHT } from '@/lib/reels/config';
import { getSetting } from '@/lib/reels/music/store';
import { reelsSpine } from '@/lib/reels/publish/items';
import { reelsForOpenWindows } from '@/lib/reels/publish/slots';
import { calendarDateKey } from '@/lib/reels/schedule';
import type { RunTrigger } from '@/lib/reels/types';
import type { SlotIdea } from '@/lib/reels/copy/slots';
import { reelIdeaUnslottedSql } from '@/lib/reels/publish/schedule';
import { BUCKET_IDS, FRAMEWORK_IDS, type BucketId, type FrameworkId } from '@/lib/reels/scoring/decide';
import { dailyFill, remainingQuota, type DailyFill } from '@/lib/social-hub/fill';
import { fillDates, leadDaysFor } from '@/lib/social-hub/lead';
import { quotaFromSlots } from '@/lib/social-hub/slots';

/**
 * Text on Screen's daily fill (D54). The 1:00 AM run fills a day's quota
 * (PASSING_REELS_PER_NIGHT) less what is already placed for that New York
 * day, one per posting window still open. Ideas a person already placed are
 * not made again, and a carryover idea whose finished video never posted
 * takes its slot with that video instead of a new copy and render (D55). Slot
 * ring S13 (2026-11-28): every made, unposted video competes, whatever its slate
 * age (reusableVideos), so SH-59's two-slate limit on reuse is gone.
 *
 * Lead time (Bald-Eagle D4, D8): the scheduled night makes Text on Screen 2
 * days ahead. It fills every date in fillDates(runDay, 2) that still has room
 * (the cutover night: day+1 and day+2; after that: day+2), and on those dates
 * every booking counts, the night's own from an earlier night included. A
 * person's Run now (trigger 'manual') stays on the day clicked, as before.
 */

/** The dates a run fills, and the lead it counts them with: the scheduled night fills ahead, Run now fills its own day. */
export function reelsRunDates(runDay: string, trigger: RunTrigger): { dates: string[]; lead: number } {
  const lead = trigger === 'scheduled' ? leadDaysFor('reels') : 0;
  return { dates: fillDates(runDay, lead), lead };
}

/**
 * One date's fill: the quota, what is already placed, what is left. Same-day (`lead` 0): the reels
 * people placed. Made ahead (`lead` > 0): every booking on that date (lib/social-hub/fill.ts rule 4).
 */
export async function reelsFill(now = new Date(), opts: { nyDate?: string; lead?: number } = {}): Promise<DailyFill> {
  const nyDate = opts.nyDate ?? calendarDateKey(now);
  return dailyFill(reelsSpine, 'reels', nyDate, await reelsPerDay(now, nyDate), { lead: opts.lead ?? 0 });
}

/** The day's quota: the calendar's reels slots for that day within the daily cap in template mode, else the `posts_per_day` row of reels.settings, else three. */
export async function reelsPerDay(now = new Date(), nyDate = calendarDateKey(now)): Promise<number> {
  // A failed slot read throws: it must not silently book by the old rules (ruling P2).
  const fromSlots = await quotaFromSlots((text, params) => dbQuery(text, params) as never, 'reels', nyDate);
  if (fromSlots != null) return fromSlots;
  const raw = await getSetting<unknown>('posts_per_day');
  // A missing row is the default, not zero (Number(null) is 0).
  const value = raw == null ? NaN : Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : PASSING_REELS_PER_NIGHT;
}

/**
 * Reels already made (or being made) for a posting date that hold no booking there: the selected ideas of the
 * date's newest slate with a finished video, or a copy / frame / video / Generate walk in progress, on that slate.
 * Not rejected, and no waiting, posting or posted booking on the date (those already count in the fill). Publishing
 * off, or a booking that failed, leaves a made reel unbooked: without this the next night would see the date as
 * empty and write and render it again (Bald-Eagle D4, integration review S1).
 */
export async function madeUnbookedOn(nyDate: string): Promise<number> {
  const { rows } = await dbQuery<{ n: number }>(
    `WITH slate AS (
       SELECT id FROM reels.score_slates WHERE ny_date = $1::date ORDER BY scored_at DESC LIMIT 1)
     SELECT count(DISTINCT sc.post_idea_id)::int AS n
       FROM reels.idea_scores sc
       JOIN slate ON slate.id = sc.slate_id
      WHERE sc.selected
        AND (EXISTS (SELECT 1 FROM reels.video_jobs v
                      WHERE v.post_idea_id = sc.post_idea_id AND v.slate_id = slate.id AND v.status IN ('requested', 'running', 'ok'))
          OR EXISTS (SELECT 1 FROM reels.finish_requests f
                      WHERE f.post_idea_id = sc.post_idea_id AND f.slate_id = slate.id AND f.status IN ('active', 'done'))
          OR EXISTS (SELECT 1 FROM reels.copy_jobs c
                      WHERE c.post_idea_id = sc.post_idea_id AND c.slate_id = slate.id AND c.status IN ('requested', 'running'))
          OR EXISTS (SELECT 1 FROM reels.visual_jobs j
                      WHERE j.post_idea_id = sc.post_idea_id AND j.slate_id = slate.id AND j.status IN ('requested', 'running')))
        AND NOT EXISTS (SELECT 1 FROM social_hub.approvals a
                          JOIN social_hub.content_items ci ON ci.id = a.content_item_id
                         WHERE ci.vertical = 'reels' AND ci.idea_ref = sc.post_idea_id::text AND a.decision = 'rejected')
        AND NOT EXISTS (SELECT 1 FROM social_hub.schedule b
                         WHERE b.vertical = 'reels' AND b.idea_ref = sc.post_idea_id::text AND b.ny_date = $1::date
                           AND b.status IN ('scheduled', 'publishing', 'published'))`,
    [nyDate],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * A made-ahead date's fill (lead > 0): every booking on it, plus the reels already made or in progress for it that
 * hold no booking (madeUnbookedOn). Same-day (Run now) stays the plain reelsFill.
 */
export async function reelsLeadFill(now: Date, nyDate: string, lead: number): Promise<DailyFill> {
  const fill = await reelsFill(now, { nyDate, lead });
  if (lead <= 0) return fill;
  const made = await madeUnbookedOn(nyDate);
  if (made === 0) return fill;
  const placed = fill.userPlaced + made;
  return { ...fill, userPlaced: placed, making: remainingQuota(fill.quota, placed) };
}

/** Reels the night makes: one per window still open, never more than the fill leaves. */
export function reelsTonight(openWindows: number, fill: DailyFill): number {
  return reelsForOpenWindows(openWindows, fill.making);
}

/**
 * Of these ideas, the ones a person already put on the calendar (a `user`
 * slot waiting or posting). The daily fill counted them; the night leaves
 * them out of its slots so it doesn't make them a second time.
 */
export async function placedIdeas(ideaIds: readonly string[]): Promise<Set<string>> {
  if (ideaIds.length === 0) return new Set();
  const { rows } = await dbQuery<{ idea_ref: string }>(
    `SELECT DISTINCT idea_ref FROM social_hub.schedule
      WHERE vertical = 'reels' AND source = 'user' AND status IN ('scheduled', 'publishing')
        AND idea_ref = ANY($1::text[])`,
    [ideaIds],
  );
  return new Set(rows.map((row) => row.idea_ref));
}

/**
 * Made videos that compete for this slate's slots (D55; slot ring S2/S13), idea → video job. Text on Screen is
 * evergreen, so a made video competes whatever its slate age (the SH-59 two-slate carryover limit is gone) and
 * whether or not it is approved. The video must be the idea's newest finished one, still in Storage, with its song
 * and its own slate's copy (what posting reads), never rejected, never tried on Instagram (anything but a clean
 * failure, as D41 rules for carousels) and never posted. The idea holds no waiting, posting or posted slot, is not
 * held in Made (reelIdeaUnslottedSql with rejoin: a pass in Approval or Live rejoins, S6/S12/S16), and is not picked
 * on another day's newest slate from `now`'s day on (one day per idea, P5: the night's earlier date keeps its winner).
 * Nothing for the idea may be in the making (a queued or running video, an active finish request), and this slate
 * must not have made it a video of its own. `ideaIds` null: every idea; else only those.
 */
export async function reusableVideos(slateId: string, ideaIds: readonly string[] | null, now = new Date()): Promise<Map<string, string>> {
  if (ideaIds && ideaIds.length === 0) return new Map();
  const { rows } = await dbQuery<{ post_idea_id: string; video_job_id: string }>(
    `WITH slate AS (SELECT id, ny_date, scored_at FROM reels.score_slates WHERE id = $1::uuid),
     newest AS (
       SELECT DISTINCT ON (v.post_idea_id) v.id, v.post_idea_id, v.slate_id, v.video_storage_path, coalesce(v.finished_at, v.created_at) AS made_at
         FROM reels.video_jobs v
        WHERE ($2::uuid[] IS NULL OR v.post_idea_id = ANY($2::uuid[])) AND v.status = 'ok'
        ORDER BY v.post_idea_id, v.finished_at DESC NULLS LAST, v.created_at DESC)
     SELECT n.post_idea_id::text AS post_idea_id, n.id::text AS video_job_id
       FROM newest n
       JOIN slate sl ON true
       LEFT JOIN social_hub.content_items ci ON ci.vertical = 'reels' AND ci.native_ref = n.id::text
      WHERE n.video_storage_path IS NOT NULL
        AND EXISTS (SELECT 1 FROM reels.song_picks p WHERE p.video_job_id = n.id AND p.status = 'ok')
        AND EXISTS (SELECT 1 FROM reels.idea_copy c WHERE c.post_idea_id = n.post_idea_id AND c.slate_id = n.slate_id AND c.status = 'ok')
        AND NOT EXISTS (SELECT 1 FROM social_hub.approvals a WHERE a.content_item_id = ci.id AND a.decision = 'rejected')
        -- Unapproved and older than UNAPPROVED_MADE_DAYS (counted from when tonight's slate was scored, i.e. tonight):
        -- out (an old video nobody reviewed never wins a slot).
        AND (EXISTS (SELECT 1 FROM social_hub.approvals a WHERE a.content_item_id = ci.id AND a.decision = 'approved')
             OR n.made_at >= coalesce(sl.scored_at, now()) - interval '${UNAPPROVED_MADE_DAYS} days')
        AND NOT EXISTS (SELECT 1 FROM social_hub.publish_attempts t
                         WHERE t.content_item_id = ci.id
                           AND (t.status <> 'failed' OR t.media_id IS NOT NULL OR t.error LIKE 'The worker stopped%'))
        AND NOT EXISTS (SELECT 1 FROM reels.published_status ps WHERE ps.post_idea_id = n.post_idea_id AND ps.published)
        AND NOT EXISTS (SELECT 1 FROM social_hub.schedule b
                         WHERE b.vertical = 'reels' AND b.idea_ref = n.post_idea_id::text
                           AND b.status IN ('scheduled', 'publishing', 'published'))
        AND NOT ${reelIdeaUnslottedSql('n.post_idea_id', { rejoin: true })}
        AND NOT EXISTS (SELECT 1 FROM reels.idea_scores o
                          JOIN (SELECT DISTINCT ON (ny_date) id, ny_date FROM reels.score_slates
                                 WHERE ny_date >= $3::date ORDER BY ny_date, scored_at DESC) latest ON latest.id = o.slate_id
                         WHERE o.post_idea_id = n.post_idea_id AND o.selected AND latest.ny_date <> sl.ny_date)
        AND NOT EXISTS (SELECT 1 FROM reels.video_jobs w
                         WHERE w.post_idea_id = n.post_idea_id AND (w.status IN ('requested', 'running') OR w.slate_id = sl.id))
        AND NOT EXISTS (SELECT 1 FROM reels.finish_requests f WHERE f.post_idea_id = n.post_idea_id AND f.status = 'active')`,
    [slateId, ideaIds ? [...ideaIds] : null, calendarDateKey(now)],
  );
  return new Map(rows.map((row) => [row.post_idea_id, row.video_job_id]));
}

/**
 * Slot scores for made ideas that are not on the slate (slot ring S13): each idea's newest stored score row (the one
 * putOnSlate copies), so a made video from any slate age competes on its own net. No re-scoring, no Jev.
 */
export async function loadMadeSlotIdeas(ideaIds: readonly string[]): Promise<SlotIdea[]> {
  if (ideaIds.length === 0) return [];
  const { rows } = await dbQuery<{
    post_idea_id: string;
    net: number;
    bucket_score: number | null;
    psychology: number | null;
    confidence: number | null;
    last_joined: string;
    chosen_framework: string;
    chosen_bucket: string;
  }>(
    `SELECT DISTINCT ON (s.post_idea_id) s.post_idea_id::text, s.net, s.bucket_score, s.psychology, s.confidence, i.last_joined,
            s.chosen_framework, s.chosen_bucket
       FROM reels.idea_scores s
       JOIN reels.score_slates ss ON ss.id = s.slate_id
       JOIN reels.post_ideas i ON i.id = s.post_idea_id
      WHERE s.post_idea_id = ANY($1::uuid[])
        AND s.net IS NOT NULL AND s.chosen_bucket IS NOT NULL AND s.chosen_framework IS NOT NULL
      ORDER BY s.post_idea_id, ss.ny_date DESC, ss.scored_at DESC`,
    [[...ideaIds]],
  );
  return rows.map((row) => ({
    id: row.post_idea_id,
    net: Number(row.net),
    bucketScore: row.bucket_score ?? 0,
    psychologyScore: row.psychology ?? 0,
    lastJoinedMs: new Date(row.last_joined).getTime(),
    confidence: row.confidence ?? 0,
    framework: (FRAMEWORK_IDS as readonly string[]).includes(row.chosen_framework) ? (row.chosen_framework as FrameworkId) : null,
    bucket: (BUCKET_IDS as readonly string[]).includes(row.chosen_bucket) ? (row.chosen_bucket as BucketId) : null,
  }));
}
