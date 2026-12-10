/**
 * Made Field Notes posts in the night's ring (slot ring 2026-11-29 R3, G5; planning/Social Hub/2026-11-29-slotting).
 *
 * Field Notes is evergreen. Before the 2:00 AM run makes a post for its target day, every unbooked made post whose own
 * day has passed (a post for a day still ahead holds that day: store.fieldNotesFilledDates) competes
 * with the post the night would make: approved, or unapproved inside UNAPPROVED_MADE_DAYS with at most
 * REJOIN_MAX_UNAPPROVED missed slots, never rejected, never held in Made (unslottedSql with rejoin). A post holds 3+
 * tips, so it scores as the mean of its tips' scores (groupScore), and the new post is scored the same way over the tips
 * it would take. Ties go to the made one. A made winner is booked onto the target day (never made again); a booking that
 * fails tries the next made post ahead of the new one, and when none books the night makes its post as before.
 *
 * Reads only here (one SELECT); the booking goes through schedule.ts (scheduleFieldNotesPost with `onDate`).
 */
import { calendarDateKey, SOCIAL_TIMEZONE } from '@/lib/instagram/clock';
import { missedSlotSql, REJOIN_MAX_UNAPPROVED, UNAPPROVED_MADE_DAYS, unslottedSql } from '@/lib/content-type/unslot';
import type { HubQuery } from '@/lib/social-hub/db';
import { EMPTY_NIGHT } from '@/lib/social-hub/queue';
import { groupScore, ringForNight, ringRule, type RingEntry } from '@/lib/social-hub/ring';
import { UNSCHEDULED_NOTE, type ScheduleOutcome } from '@/lib/social/overnight/schedule';

import { FIELD_NOTES_SPINE_VERTICAL } from './config';

/** An unbooked made post that may compete: its tips' scores (null where a tip has none), the day it was made for. */
export type MadeFieldNotesPost = { postId: string; nyDate: string; approved: boolean; tipScores: Array<number | null> };

const sqlText = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * The made posts that compete tonight (`$1` = now, `$2` = today in New York). In review, made for a day that has passed (not rejected, not published), no slot waiting, posting or
 * posted, no publish try under way, not held in Made by a person (Pause, approved while Paused, a pass while Paused) and,
 * when unapproved: made inside UNAPPROVED_MADE_DAYS, not unscheduled by a person, and at most REJOIN_MAX_UNAPPROVED
 * missed slots. SELECT only.
 */
export const MADE_POSTS_SQL = `
SELECT p.id::text AS post_id, p.ny_date::text AS ny_date, COALESCE(ap.decision = 'approved', false) AS approved,
       ARRAY(SELECT t.score::float8 FROM field_notes.tips t
              WHERE t.id = ANY(CASE WHEN cardinality(p.tip_ids) > 0 THEN p.tip_ids ELSE ARRAY[p.tip_id] END)) AS scores
  FROM field_notes.posts p
  LEFT JOIN social_hub.content_items ci ON ci.vertical = '${FIELD_NOTES_SPINE_VERTICAL}' AND ci.native_ref = p.id::text
  LEFT JOIN social_hub.approvals ap ON ap.content_item_id = ci.id
 WHERE p.status = 'review'
   AND ap.decision IS DISTINCT FROM 'rejected'
   -- Only a post whose own day has passed ($2 = today, New York): one made for a day still ahead holds that day
   -- (store.fieldNotesFilledDates) and is never pulled to an earlier one.
   AND p.ny_date < $2::date
   AND (ap.decision = 'approved'
        OR (ap.decision IS NULL
            AND NOT EXISTS (SELECT 1 FROM social_hub.schedule c WHERE c.content_item_id = ci.id AND c.status = 'cancelled' AND c.error = ${sqlText(UNSCHEDULED_NOTE)})
            AND (SELECT count(*) FROM social_hub.schedule c WHERE c.content_item_id = ci.id AND c.status = 'cancelled' AND (${missedSlotSql('c')})) <= ${REJOIN_MAX_UNAPPROVED}
            -- Unapproved and older than UNAPPROVED_MADE_DAYS: out (an old post nobody reviewed never wins a slot).
            AND p.created_at >= $1::timestamptz - interval '${UNAPPROVED_MADE_DAYS} days'))
   AND NOT EXISTS (SELECT 1 FROM social_hub.schedule s WHERE s.content_item_id = ci.id AND s.status IN ('scheduled', 'publishing', 'published'))
   AND NOT EXISTS (SELECT 1 FROM social_hub.publish_attempts a WHERE a.content_item_id = ci.id AND a.status IN ('requested', 'creating', 'processing', 'publishing', 'published'))
   -- Back in Made (D17, D18): a person's hold holds; an evergreen pass in Approval or Live rejoins (S6/S12/S16).
   AND NOT ${unslottedSql('ci.id', { rejoin: true })}
 ORDER BY p.created_at, p.id`;

export async function listMadeFieldNotesPosts(q: HubQuery, now: Date): Promise<MadeFieldNotesPost[]> {
  const { rows } = await q<{ post_id: string; ny_date: string; approved: boolean; scores: Array<number | string | null> | null }>(MADE_POSTS_SQL, [now.toISOString(), calendarDateKey(now, SOCIAL_TIMEZONE)]);
  return rows.map((r) => ({
    postId: r.post_id,
    nyDate: String(r.ny_date).slice(0, 10),
    approved: r.approved === true,
    tipScores: (r.scores ?? []).map((s) => (s == null || !Number.isFinite(Number(s)) ? null : Number(s))),
  }));
}

/** What the night would make: its tips' scores (a drag's key in place of its score) and whether it holds a person's pin. */
export type NextPost = { tipScores: ReadonlyArray<number | null>; handPicked: boolean };

const NEXT_ID = 'next';

/**
 * The ring for one target day (pure): every made post and the post the night would make, in the ring's order (score,
 * the made one first on a tie). `ahead`: the made posts that rank above the new post, best first; `behind`: the rest.
 * A new post holding a pinned tip is a person's "make this": it leads (pins lead the ring), so nothing is ahead. Seeds the
 * run took on its own (every unused seed goes first) are not a pin: they compete by score like any tip.
 */
export function madeRing(made: readonly MadeFieldNotesPost[], next: NextPost, day: string): { ahead: MadeFieldNotesPost[]; behind: MadeFieldNotesPost[]; nextScore: number | null } {
  const nextScore = groupScore(next.tipScores);
  type E = { entry: RingEntry; post: MadeFieldNotesPost | null };
  const list: E[] = [
    ...made.map((post) => ({ entry: { id: `post:${post.postId}`, score: groupScore(post.tipScores), made: true, madeFor: post.nyDate }, post })),
    { entry: { id: NEXT_ID, score: nextScore, made: false }, post: null },
  ];
  const night = next.handPicked ? { ...EMPTY_NIGHT, pins: [NEXT_ID] } : EMPTY_NIGHT;
  const ordered = ringForNight(list, (e) => e.entry, night, ringRule('field_notes'), day);
  const at = ordered.findIndex((e) => e.post === null);
  const posts = (xs: E[]) => xs.map((e) => e.post).filter((p): p is MadeFieldNotesPost => p !== null);
  return { ahead: posts(ordered.slice(0, at)), behind: posts(ordered.slice(at + 1)), nextScore };
}

/**
 * Book the first of `ahead` that takes `day` (ring order). A booking that fails (no window, a race, an error) is
 * recorded and the next one is tried; never throws. Null when none booked: the night makes its own post.
 */
export async function bookFirstMade(
  ahead: readonly MadeFieldNotesPost[],
  day: string,
  book: (postId: string, day: string) => Promise<ScheduleOutcome>,
): Promise<{ booked: MadeFieldNotesPost | null; publishAt?: string; failures: Array<{ postId: string; note: string }> }> {
  const failures: Array<{ postId: string; note: string }> = [];
  for (const post of ahead) {
    try {
      const out = await book(post.postId, day);
      if (out.scheduled) return { booked: post, publishAt: out.publishAt, failures };
      failures.push({ postId: post.postId, note: out.note });
    } catch (error) {
      failures.push({ postId: post.postId, note: error instanceof Error ? error.message : String(error) });
    }
  }
  return { booked: null, failures };
}
