import type { Query } from '@/lib/social/store/pg';

import { holdsSlots, postsToInstagram } from '@/lib/content-type/state';
import { holdApprovedWhilePaused, unslottedSql } from '@/lib/content-type/unslot';

import { calendarDateKey } from '@/lib/instagram/clock';
import { busyFeedTimes, ownFeedTimes } from '@/lib/instagram/feed-spacing';
import { slotTakenKey } from '@/lib/instagram/window';
import { dailyFill, quotaFilledNote, type DailyFill } from '@/lib/social-hub/fill';
import { quotaFromSlots, slotPlan } from '@/lib/social-hub/slots';
import { chooseTemplateSlot } from '@/lib/social-hub/slots/scheduler';
import type { SlotSource } from '@/lib/social-hub/slots/types';
import { approveItem, bookSlot, rejectItem } from '@/lib/social-hub/spine';
import { isRegenerating, isSuperseded, REGENERATING_PUBLISH_NOTE, regeneratingRefs, SUPERSEDED_NOTE, SUPERSEDED_SQL, supersededRefs, waitsForRegenerate } from '@/lib/publishing/regenerating';
import { readTypeGate } from '@/lib/social/refill';
import { datesByWeekday } from '@/lib/lfd/days';
import { carouselOffDays } from '@/lib/lfd/settings';
import { CAROUSEL_SLOTS, DEFAULT_POSTS_PER_DAY, SOCIAL_TIMEZONE } from './config';
import { carouselItemId } from './items';
import { queuePublish, type FeedVertical, type PublishTrigger, type Queued } from './publish';
import { chooseCarouselSlots, uniformIndex } from './slots';

/**
 * Up to `posts_per_day` carousels per Eastern day (default 2), one per
 * window (9:00–10:00 AM, 2:30–3:30 PM), each ≥ 30 minutes from any other
 * feed post (SH-46 – SH-48). The 3:00 AM run fills today's windows while
 * Carousels holds slots (Approval or Live, contract §4.3); a due slot becomes a
 * publish attempt only while it is Live (D16).
 *
 * Slots live on the lifecycle spine (social_hub.schedule, vertical
 * 'carousels'); approval is the item's (social_hub.approvals), so content a
 * person approved stays approved wherever it is placed (D36).
 */

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505';
}

async function takenSlots(query: Query, fromDate: string): Promise<Set<string>> {
  const { rows } = await query(
    `SELECT ny_date::text AS ny_date, slot FROM social_hub.schedule
      WHERE vertical = 'carousels' AND status IN ('scheduled', 'publishing', 'published') AND ny_date >= $1::date`,
    [fromDate],
  );
  return new Set(rows.map((r) => slotTakenKey(r.ny_date as string, r.slot as string)));
}

/** `posts_per_day` from social.settings (SH-48), else the default. */
export async function postsPerDay(query: Query): Promise<number> {
  const { rows } = await query(`SELECT value FROM social.settings WHERE key = 'posts_per_day'`);
  const value = Number(rows[0]?.value);
  return Number.isInteger(value) && value >= 1 ? value : DEFAULT_POSTS_PER_DAY;
}

/**
 * Today's daily fill (D54): `posts_per_day`, less the carousels people placed
 * for today (`source = 'user'` slots waiting, posting or posted). What is
 * left is what the 3 AM run may make and schedule.
 */
export async function carouselFill(query: Query, now = new Date()): Promise<DailyFill> {
  const day = calendarDateKey(now, SOCIAL_TIMEZONE);
  // Template mode: the day's quota is its carousel slots within the daily cap; legacy keeps posts_per_day.
  // A failed slot read throws: it must not silently book by the old rules (ruling P2).
  return dailyFill(query, 'carousels', day, (await quotaFromSlots(query, 'carousels', day)) ?? (await postsPerDay(query)));
}

/**
 * Stories the nightly run makes: the fill's remainder, never more than
 * `run_stories` (the run's own spend knob, default 2). Zero: the run is skipped.
 */
export function nightStories(fill: DailyFill, runStories: number): number {
  const knob = Number.isFinite(runStories) ? Math.max(0, Math.floor(runStories)) : 0;
  return Math.min(knob, fill.making);
}

/**
 * The nightly carousel run's story count. Template mode: the day's carousel
 * slots are the knob, so run_stories never cuts the fill. Legacy: nightStories.
 */
export function nightStoriesFor(fill: DailyFill, runStories: number, source: SlotSource): number {
  return nightStories(fill, source === 'template' ? Math.max(runStories, fill.making) : runStories);
}

export type ScheduleOutcome = { scheduled: true; id: string; publishAt: string } | { scheduled: false; note: string };

/**
 * Put a post into the earliest open window (through `throughDate` when given).
 * A post already on the clock keeps it. A person scheduling (`user`) approves it.
 */
export async function schedulePost(
  query: Query,
  postId: string,
  source: 'auto' | 'user',
  now = new Date(),
  throughDate?: string,
  rng: (count: number) => number = uniformIndex,
): Promise<ScheduleOutcome> {
  const itemId = await carouselItemId(query, postId);
  if (!itemId) return { scheduled: false, note: 'The post is gone.' };
  if (source === 'user') await approveItem(query, itemId, 'user');
  const active = async () =>
    (await query(
      `SELECT id, publish_at FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`,
      [itemId],
    )).rows[0];
  const existing = await active();
  if (existing) return { scheduled: true, id: existing.id, publishAt: new Date(existing.publish_at).toISOString() };

  // Template mode: the calendar's carousel slots within the daily cap, never on a Last Few Days
  // day. Legacy (LFD-02): while Last Few Days' auto_run is on, its days have no carousel windows.
  // A failed slot read throws: it must not silently book by the old rules (ruling P2).
  const plan = await slotPlan(query, calendarDateKey(now, SOCIAL_TIMEZONE));
  const off = plan ? [] : await carouselOffDays(query);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const busy = [...(await busyFeedTimes(query, now, 'social')), ...(await ownFeedTimes(query, 'social', now))];
    let choice: { nyDate: string; slot: string; publishAt: Date } | null;
    if (plan) {
      choice = await chooseTemplateSlot(query, plan, 'carousels', { now, busy, rng, throughDate });
    } else {
      const today = calendarDateKey(now, SOCIAL_TIMEZONE);
      const taken = await takenSlots(query, today);
      for (const day of datesByWeekday(today, 14, off, true)) for (const w of CAROUSEL_SLOTS) taken.add(slotTakenKey(day, w.id));
      choice = chooseCarouselSlots(now, taken, busy, await postsPerDay(query), rng, throughDate);
    }
    if (!choice) return { scheduled: false, note: throughDate ? 'Today’s carousel windows are taken or over.' : 'No carousel window is open in the next two weeks.' };
    try {
      const booked = await bookSlot(query, { vertical: 'carousels', itemId, nyDate: choice.nyDate, slot: choice.slot, publishAt: choice.publishAt, source });
      return { scheduled: true, id: booked.id, publishAt: booked.publishAt };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await active();
      if (raced) return { scheduled: true, id: raced.id, publishAt: new Date(raced.publish_at).toISOString() };
    }
  }
  return { scheduled: false, note: 'That window was just taken.' };
}

/** How many of a run's posts scheduleRunPosts reads (more than a day's fill, so a failed booking falls through to the next). */
const SHIP_LIST_MAX = 20;

/** A run's own posts, best-ranked story first (lowest slug number), for runs recorded before `ship_post_ids`. */
const RUN_POSTS_BY_SLUG = `
SELECT id FROM social.posts
 WHERE run_id = $1 AND status = 'review' AND origin = 'pipeline' AND slide_objects IS NOT NULL
 ORDER BY slug
 LIMIT $2`;

/** The run's ship list in rank order: its new posts and the stored posts it reused (SH-60). */
const RUN_SHIP_LIST = `
SELECT p.id FROM social.runs r
 CROSS JOIN LATERAL jsonb_array_elements_text(r.ship_post_ids) WITH ORDINALITY AS o(post_id, n)
 JOIN social.posts p ON p.id::text = o.post_id
WHERE r.id = $1 AND p.status = 'review' AND p.origin = 'pipeline' AND p.slide_objects IS NOT NULL
  -- A reused post already waiting in a slot keeps it; it does not take one of today's windows (D41).
  AND NOT EXISTS (SELECT 1 FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id
                   WHERE ci.vertical = 'carousels' AND ci.native_ref = p.id::text AND s.status IN ('scheduled', 'publishing'))
  -- Back in Made (D17, D18): a post unslotted by Pause or a passed slot stays approved and is never re-slotted here.
  AND NOT ${unslottedSql(`(SELECT ci.id FROM social_hub.content_items ci WHERE ci.vertical = 'carousels' AND ci.native_ref = p.id::text LIMIT 1)`)}
  -- A post a rerun replaced is never booked again (review M3).
  AND NOT ${SUPERSEDED_SQL.carousels!('p.id::text')}
ORDER BY o.n
LIMIT $2`;

/**
 * After a run: the run's best posts that are in review with slides stored go
 * into today's windows, up to `posts_per_day` (SH-48: the top two by
 * default) less what people placed for today (daily fill, D54). A story
 * whose finished post was reused (SH-60) is in the ship list at its rank, so
 * its stored post takes the slot. The caller checks that Carousels holds slots
 * (Approval or Live, holdsSlots) first.
 */
export async function scheduleRunPosts(query: Query, runId: string, now = new Date(), rng?: (count: number) => number): Promise<ScheduleOutcome[]> {
  const fill = await carouselFill(query, now);
  if (fill.making < 1) return [{ scheduled: false, note: quotaFilledNote(fill, 'carousel') }];
  const run = (await query(`SELECT ship_post_ids IS NOT NULL AS listed FROM social.runs WHERE id = $1`, [runId])).rows[0];
  // Every post the run shipped, best first: one that cannot be booked does not stop the rest (slot ring P4), the next one
  // takes its place, until today's fill is booked.
  const { rows } = await query(run?.listed ? RUN_SHIP_LIST : RUN_POSTS_BY_SLUG, [runId, SHIP_LIST_MAX]);
  if (!rows[0]) return [{ scheduled: false, note: 'The run shipped no post ready to schedule.' }];
  const out: ScheduleOutcome[] = [];
  let booked = 0;
  const seen = new Set<string>();
  for (const row of rows) {
    if (booked >= fill.making) break;
    // One live slot per post (P5): a post listed twice is booked once.
    if (seen.has(String(row.id))) continue;
    seen.add(String(row.id));
    const result = await schedulePost(query, row.id, 'auto', now, calendarDateKey(now, SOCIAL_TIMEZONE), rng);
    out.push(result);
    if (result.scheduled) booked += 1;
  }
  return out;
}

/** The run's best post only (kept for callers that want one). */
export async function scheduleRunPost(query: Query, runId: string, now = new Date(), rng?: (count: number) => number): Promise<ScheduleOutcome> {
  return (await scheduleRunPosts(query, runId, now, rng))[0]!;
}

/** A person approves a scheduled carousel (the Social Hub review screen): the content in that slot. */
export async function approveSchedule(query: Query, scheduleId: string): Promise<boolean> {
  const { rows } = await query(
    `SELECT content_item_id FROM social_hub.schedule WHERE id = $1 AND vertical = 'carousels' AND status = 'scheduled'`,
    [scheduleId],
  );
  if (!rows[0]) return false;
  await approveItem(query, rows[0].content_item_id, 'user');
  return true;
}

export const CAROUSEL_APPROVED_PAUSED_NOTE = 'Approved. Carousels is Paused, so it stays in the pool. Place it in a slot once it’s in Approval or Live (its Settings tab).';
export const CAROUSEL_NOT_LIVE_NOTE = 'Carousels is Paused, so nothing posts to Instagram. Set it to Approval or Live in its Settings tab first.';

/**
 * A person approves a carousel that has no slot yet (Content ready, P2-M4). In Approval or Live (holdsSlots,
 * contract §4.3) it is approved and placed in the earliest open window; one already waiting in a slot is approved
 * there. Only Live posts it. Paused: it is approved and stays in the pool (D17).
 */
export async function approvePost(query: Query, postId: string, now = new Date()): Promise<ScheduleOutcome | { scheduled: false; approved: true; note: string }> {
  // One post per story: a newer post of the same story (made fresh after this one, slot ring R5) is the one that goes out.
  if (await newerPostOfStory(query, postId)) return { scheduled: false, note: CAROUSEL_SUPERSEDED_NOTE };
  if (!(await readTypeGate(query, 'carousels')).holds) {
    const itemId = await carouselItemId(query, postId);
    if (!itemId) return { scheduled: false, note: 'The post is gone.' };
    await approveItem(query, itemId, 'user');
    // D18: approved while Paused, never placed in a slot automatically later; only a person places it.
    await holdApprovedWhilePaused(query, { vertical: 'carousels', itemId, now });
    return { scheduled: false, approved: true, note: CAROUSEL_APPROVED_PAUSED_NOTE };
  }
  return schedulePost(query, postId, 'user', now);
}

export const CAROUSEL_SUPERSEDED_NOTE = 'A newer post of this story was made since, so this one isn’t approved. Approve the newer one.';

/**
 * Whether the story of `postId` has a newer post (same origin) in review or published (slot ring 2026-11-29 R5: a
 * story whose made post was for another day is made fresh when it wins, and the older post must not be approved and
 * post the story twice). A rejected newer post does not count. SELECT only.
 */
export async function newerPostOfStory(query: Query, postId: string): Promise<boolean> {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM social.posts p
         JOIN social.posts n ON n.story_id = p.story_id AND n.id <> p.id AND n.origin = p.origin
                            AND n.created_at > p.created_at AND n.status IN ('review', 'published')
        WHERE p.id::text = $1 AND p.story_id IS NOT NULL) AS newer`,
    [postId],
  );
  return rows[0]?.newer === true;
}

export const NOT_APPROVED_NOTE = 'Nobody approved this carousel before its slot, so it was not posted.';
export const REJECTED_NOTE = 'This carousel was rejected, so it was not posted.';

/** What a due feed slot turns into: the type's queue rule, and the notes a refused slot keeps. */
export type ReleaseRules = {
  vertical: FeedVertical;
  requireApproval: boolean;
  queue: (nativeRef: string, trigger: PublishTrigger) => Promise<Queued>;
  notApprovedNote: string;
  rejectedNote: string;
  /** Optional (Last Few Days only): a slot more than `afterMinutes` past due is cancelled with `note`, never posted late. */
  missed?: { afterMinutes: number; note: string };
  /** Optional (Field Notes): the slots this pass cancelled because nobody approved them, after the pass. */
  afterNotApproved?: (scheduleIds: string[]) => Promise<unknown>;
};

/**
 * Due slots become publish attempts. While approval is needed (the Approval state,
 * requiresApproval), an unapproved slot is cancelled instead; a rejected one always is. A failing queue check fails the
 * slot, with the reason. Carousels and Last Few Days share this rule.
 */
export async function releaseDueFor(query: Query, rules: ReleaseRules): Promise<number> {
  const { rows } = await query(
    `SELECT s.id, ci.native_ref, s.source, a.decision, s.publish_at
       FROM social_hub.schedule s
       JOIN social_hub.content_items ci ON ci.id = s.content_item_id
       LEFT JOIN social_hub.approvals a ON a.content_item_id = s.content_item_id
      WHERE s.vertical = $1 AND s.status = 'scheduled' AND s.publish_at <= now()
      ORDER BY s.publish_at`,
    [rules.vertical],
  );
  const cancel = (id: string, note: string) =>
    query(`UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE id = $1 AND status = 'scheduled'`, [id, note]);
  // Never posts mid-regenerate (D6): a slot whose post is regenerating waits for the new version (lib/publishing/regenerating.ts).
  const regenerating = rows.length ? await regeneratingRefs(query, rules.vertical) : new Set<string>();
  // A version a newer one replaced never posts, in any state (lib/publishing/regenerating.ts SUPERSEDED_SQL).
  const superseded = rows.length ? await supersededRefs(query, rules.vertical, rows.map((r) => r.native_ref)) : new Set<string>();
  let released = 0;
  const notApproved: string[] = [];
  for (const row of rows) {
    if (row.decision === 'rejected') {
      await cancel(row.id, rules.rejectedNote);
      continue;
    }
    if (waitsForRegenerate(row.native_ref, regenerating)) continue;
    if (isSuperseded(row.native_ref, superseded)) {
      await cancel(row.id, SUPERSEDED_NOTE);
      continue;
    }
    if (rules.requireApproval && row.decision !== 'approved') {
      await cancel(row.id, rules.notApprovedNote);
      notApproved.push(String(row.id));
      continue;
    }
    if (rules.missed && new Date(row.publish_at).getTime() < Date.now() - rules.missed.afterMinutes * 60_000) {
      await cancel(row.id, rules.missed.note);
      continue;
    }
    const claimed = await query(
      `UPDATE social_hub.schedule SET status = 'publishing' WHERE id = $1 AND status = 'scheduled' RETURNING id`,
      [row.id],
    );
    if (!claimed.rows[0]) continue;
    const result = await rules.queue(row.native_ref, row.source === 'user' ? 'approve' : 'auto');
    if (result.queued) {
      await query(`UPDATE social_hub.schedule SET publish_attempt_id = $2 WHERE id = $1`, [row.id, result.id]);
      released += 1;
    } else if (result.alreadyPublished) {
      await query(`UPDATE social_hub.schedule SET status = 'published', error = NULL WHERE id = $1`, [row.id]);
    } else if (result.terminal) {
      await query(`UPDATE social_hub.schedule SET status = 'failed', error = $2 WHERE id = $1`, [row.id, result.note]);
    } else {
      await query(`UPDATE social_hub.schedule SET status = 'scheduled', error = $2 WHERE id = $1`, [row.id, result.note]);
    }
  }
  if (notApproved.length && rules.afterNotApproved) await rules.afterNotApproved(notApproved);
  return released;
}

/** Carousels' due slots (the carousel queue rule and notes). */
export async function releaseDueSchedules(query: Query, opts: { requireApproval: boolean } = { requireApproval: true }): Promise<number> {
  return releaseDueFor(query, {
    vertical: 'carousels',
    requireApproval: opts.requireApproval,
    queue: (postId, trigger) => queuePublish(query, postId, trigger),
    notApprovedNote: NOT_APPROVED_NOTE,
    rejectedNote: REJECTED_NOTE,
  });
}

/** Reject an item (it never posts, D47) and cancel its waiting slot with `note`. */
export async function rejectItemAndSlot(query: Query, itemId: string, by: string | null, note: string): Promise<void> {
  await rejectItem(query, itemId, by);
  await query(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE content_item_id = $1 AND status = 'scheduled'`,
    [itemId, note],
  );
}

/** Hard publish's first half (SH-17): the click approves the item, and its waiting slot is closed so it can't post twice. */
export async function forceApproveItem(query: Query, itemId: string, note: string): Promise<void> {
  await approveItem(query, itemId, 'force');
  await query(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE content_item_id = $1 AND status = 'scheduled'`,
    [itemId, note],
  );
}

/**
 * A person rejects a carousel (Social Hub Reject, D47): its item is rejected on
 * the spine, so it never posts and is never reused (SH-60), and its waiting slot
 * is cancelled with the reason.
 */
export async function rejectPost(query: Query, postId: string, by: string | null = null): Promise<boolean> {
  const itemId = await carouselItemId(query, postId);
  if (!itemId) return false;
  await rejectItemAndSlot(query, itemId, by, REJECTED_NOTE);
  return true;
}

export const HARD_PUBLISH_NOTE = 'Hard published from the Social Hub (posted now, outside its slot).';

/**
 * Hard publish (Social Hub, SH-15/SH-17): post this carousel now. A person's
 * click is its approval, so the post's waiting slot is approved and closed
 * (cancelled with the reason) before the force attempt is queued; the slot
 * can then never post it a second time. Refused unless Carousels is Live (D16): nothing is approved, closed or
 * queued then, since a force attempt would wait unclaimed.
 */
export async function hardPublishPost(query: Query, postId: string): Promise<Queued> {
  if (!postsToInstagram((await readTypeGate(query, 'carousels')).state)) return { queued: false, note: CAROUSEL_NOT_LIVE_NOTE, terminal: true };
  // Never posts mid-regenerate (D6, S2): refused before anything is approved or closed.
  if (await isRegenerating(query, 'carousels', postId)) return { queued: false, note: REGENERATING_PUBLISH_NOTE, terminal: false, status: 409 };
  const itemId = await carouselItemId(query, postId);
  if (itemId) await forceApproveItem(query, itemId, HARD_PUBLISH_NOTE);
  return queuePublish(query, postId, 'force');
}

export const UNSCHEDULED_NOTE = 'Taken off the calendar by a person (unscheduled). It is not approved any more.';

/**
 * Take an item off the calendar (the hub's Unschedule): its waiting slot is
 * cancelled and its approval withdrawn, so it is made and waiting again. A
 * rejection stays; content that is posting or has posted can't be unscheduled.
 */
export async function unscheduleItem(query: Query, itemId: string): Promise<{ ok: boolean; note: string }> {
  const { rows: busy } = await query(
    `SELECT (SELECT count(*) FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'publishing')
          + (SELECT count(*) FROM social_hub.publish_attempts WHERE content_item_id = $1 AND status IN ('requested', 'creating', 'processing', 'publishing', 'published')) AS n`,
    [itemId],
  );
  if (Number(busy[0]?.n ?? 0) > 0) return { ok: false, note: 'It is posting, or has already posted, so it can’t be unscheduled.' };
  const cancelled = await query(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE content_item_id = $1 AND status = 'scheduled' RETURNING id`,
    [itemId, UNSCHEDULED_NOTE],
  );
  await query(`DELETE FROM social_hub.approvals WHERE content_item_id = $1 AND decision = 'approved'`, [itemId]);
  return cancelled.rows.length
    ? { ok: true, note: 'Unscheduled. It is not approved any more; approve and schedule it again when you want it to post.' }
    : { ok: true, note: 'It had no slot. Its approval is withdrawn.' };
}

/** Take a carousel off the calendar (the hub's Unschedule). */
export async function unschedulePost(query: Query, postId: string): Promise<{ ok: boolean; note: string }> {
  const itemId = await carouselItemId(query, postId);
  if (!itemId) return { ok: false, note: 'The post is gone.' };
  return unscheduleItem(query, itemId);
}
