import { isRegenerating, isSuperseded, REGENERATING_PUBLISH_NOTE, regeneratingRefs, SUPERSEDED_NOTE, supersededRefs, waitsForRegenerate } from '@/lib/publishing/regenerating';
import { dbQuery } from '@/lib/db';
import { queuePublish, publishReadiness, type PublishTrigger } from '@/lib/reels/music/publish';
import { holdsSlots, postsToInstagram, requiresApproval, stateOf, type TypeState } from '@/lib/content-type/state';
import { HOLD_REASONS, holdApprovedWhilePaused, MANUAL_HOLD_REASONS, missedSlotSql, REJOIN_MAX_UNAPPROVED, REJOIN_SINCE } from '@/lib/content-type/unslot';
import { getSetting } from '@/lib/reels/music/store';
import { calendarDateKey } from '@/lib/reels/schedule';
import { REEL_SCHEDULE } from '@/lib/reels/spine-tables';
import { approveReel, reelItemId, reelsSpine } from '@/lib/reels/publish/items';
import { busyFeedTimes, ownFeedTimes } from '@/lib/instagram/feed-spacing';
import { bookingFeedMode, slotPlan } from '@/lib/social-hub/slots';
import { openWindowRange, spacedOffsets, windowMinuteInstant, type PostingWindow } from '@/lib/instagram/window';
import { driftMinute } from '@/lib/social-hub/slots/book';
import { chooseTemplateSlot, templateSlots } from '@/lib/social-hub/slots/scheduler';
import { clockLabel, DAY_END, FEED_GAP } from '@/lib/social-hub/slots/times';
import { parseSlotId, slotId, type FeedMode } from '@/lib/social-hub/slots/types';
import { bookSlot } from '@/lib/social-hub/spine';
import {
  chooseSlot,
  openMinuteRange,
  POSTING_SLOTS,
  POSTING_TIME_ZONE,
  slotKey,
  slotLabel,
  uniformIndex,
  type SlotId,
} from '@/lib/reels/publish/slots';

/**
 * One reel per posting slot per Eastern day. The nightly run fills the slots
 * while Text on Screen holds slots (Approval or Live, contract §4.3); only Live
 * posts them (D16). A person can schedule a reel into the next open slot either
 * way. Force post does not use a slot.
 *
 * Slots live on the lifecycle spine (social_hub.schedule, vertical 'reels',
 * D39). A slot belongs to the post idea (idea_ref) and gets its video's item
 * when the video is attached. Its approval (approved_at) is the slot's; it is
 * carried onto the video's item when the slot posts it.
 */

export type ScheduleStatus = 'scheduled' | 'publishing' | 'published' | 'cancelled' | 'failed';
export type ScheduleSource = 'auto' | 'user';

export type StoredSchedule = {
  id: string;
  postIdeaId: string;
  videoJobId: string | null;
  nyDate: string;
  slot: SlotId;
  publishAt: string;
  status: ScheduleStatus;
  source: ScheduleSource;
  /** Trial or Main feed, from the booking (weekly slot calendar); set where a note is written. */
  feedMode?: FeedMode;
};

export type ScheduleOutcome =
  | { scheduled: true; schedule: StoredSchedule; note: string }
  | { scheduled: false; status: number; note: string };

type ScheduleRow = {
  id: string;
  post_idea_id: string;
  video_job_id: string | null;
  ny_date: string;
  slot: SlotId;
  publish_at: string;
  status: ScheduleStatus;
  source: ScheduleSource;
};

function toSchedule(row: ScheduleRow): StoredSchedule {
  return {
    id: row.id,
    postIdeaId: row.post_idea_id,
    videoJobId: row.video_job_id,
    nyDate: row.ny_date,
    slot: row.slot,
    publishAt: new Date(row.publish_at).toISOString(),
    status: row.status,
    source: row.source,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

export function formatPublishAt(iso: string): string {
  const when = new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${when} ET`;
}

/** A window's label (legacy), or a free-time slot's start ("12:00 PM slot"). */
function noteSlotLabel(slot: string): string {
  const free = parseSlotId(slot);
  return free ? `${clockLabel(free.startMinute)} slot` : slotLabel(slot as SlotId);
}

function scheduleNote(schedule: StoredSchedule): string {
  const feed = schedule.feedMode === 'main' ? ' It posts to the main feed.' : ' It posts as a trial reel.';
  return `Scheduled for ${formatPublishAt(schedule.publishAt)} (${noteSlotLabel(schedule.slot)}).${feed}`;
}

/** The app pool as a slot / spacing query handle. */
const hubQ = (text: string, params?: unknown[]) => dbQuery(text, params) as Promise<{ rows: any[] }>;

/**
 * The booking's Trial / Main feed. Read on its own, not in SCHEDULE_COLUMNS:
 * bookingFeedMode falls back to trial on a database without the feed_mode
 * column, so the legacy path keeps working there.
 */
async function withFeedMode(schedule: StoredSchedule): Promise<StoredSchedule> {
  return { ...schedule, feedMode: await bookingFeedMode(hubQ, null, 'reels', schedule.postIdeaId) };
}

async function outcome(schedule: StoredSchedule): Promise<ScheduleOutcome> {
  const withMode = await withFeedMode(schedule);
  return { scheduled: true, schedule: withMode, note: scheduleNote(withMode) };
}

/**
 * Whether Text on Screen is Live (D16): posts go to Instagram only in the Live state. Generate off with Live on reads
 * as paused (stateOf), so it books nothing. Off until it is turned on.
 */
export async function publishingLive(): Promise<boolean> {
  return postsToInstagram(await reelsState());
}

/** Text on Screen's state (D16): stateOf(auto_run, publishing_live). */
export async function reelsState(): Promise<TypeState> {
  const [generate, live] = await Promise.all([getSetting<unknown>('auto_run'), getSetting<unknown>('publishing_live')]);
  return stateOf(generate === true, live === true).state;
}

/** Whether Text on Screen books slots (contract §4.3): Approval and Live. A paused type holds none (D17). */
export async function reelsHoldsSlots(): Promise<boolean> {
  return holdsSlots(await reelsState());
}

/**
 * Whether an auto-scheduled reel needs a person's approval before its slot: in Approval yes, in Live no
 * (requiresApproval). A rejected reel never posts. The stored require_approval row is not read.
 */
export async function requireApproval(): Promise<boolean> {
  return requiresApproval(await reelsState());
}

export const NOT_APPROVED_NOTE = 'Nobody approved this reel before its slot, so it was not posted.';
export const REJECTED_NOTE = 'This reel was rejected, so it was not posted.';

const SCHEDULE_COLUMNS = `id, post_idea_id, video_job_id, ny_date::text AS ny_date, slot, publish_at, status, source`;

async function activeSchedule(postIdeaId: string): Promise<StoredSchedule | null> {
  const { rows } = await dbQuery<ScheduleRow>(
    `SELECT ${SCHEDULE_COLUMNS}
       FROM ${REEL_SCHEDULE} s
      WHERE post_idea_id = $1 AND status IN ('scheduled', 'publishing')
      ORDER BY created_at DESC
      LIMIT 1`,
    [postIdeaId],
  );
  return rows[0] ? toSchedule(rows[0]) : null;
}

async function scheduleById(id: string): Promise<StoredSchedule> {
  const { rows } = await dbQuery<ScheduleRow>(`SELECT ${SCHEDULE_COLUMNS} FROM ${REEL_SCHEDULE} s WHERE id = $1`, [id]);
  return toSchedule(rows[0]!);
}

async function takenSlots(fromDate: string): Promise<Set<string>> {
  const { rows } = await dbQuery<{ ny_date: string; slot: SlotId }>(
    `SELECT ny_date::text AS ny_date, slot
       FROM social_hub.schedule
      WHERE vertical = 'reels'
        AND status IN ('scheduled', 'publishing', 'published')
        AND ny_date >= $1::date`,
    [fromDate],
  );
  return new Set(rows.map((row) => slotKey(row.ny_date, row.slot)));
}

/**
 * The posting day a reel was made for (Bald-Eagle D4: Text on Screen is made 2 days ahead, and its slate is
 * keyed by that day): the earliest New York date from today on whose newest slate scoring this idea selected
 * it. Null when no slate from today on selected it (the bench, or a day that has passed).
 */
export async function reelTargetDate(postIdeaId: string, now = new Date()): Promise<string | null> {
  const { rows } = await dbQuery<{ ny_date: string }>(
    `SELECT d.ny_date FROM (
       SELECT DISTINCT ON (sl.ny_date) sl.ny_date::text AS ny_date, s.selected
         FROM reels.idea_scores s
         JOIN reels.score_slates sl ON sl.id = s.slate_id
        WHERE s.post_idea_id = $1::uuid AND sl.ny_date >= $2::date
        ORDER BY sl.ny_date, sl.scored_at DESC) d
      WHERE d.selected
      ORDER BY d.ny_date
      LIMIT 1`,
    [postIdeaId, calendarDateKey(now)],
  );
  return rows[0]?.ny_date ?? null;
}

/** The 409 note when nothing could be booked in the range asked for. */
function noSlotNote(today: string, throughDate?: string): string {
  if (!throughDate) return 'No posting slot is open in the next two weeks.';
  if (throughDate === today) return 'No posting window is still open today.';
  return `No posting slot is open on ${throughDate}.`;
}

/**
 * Reserve the earliest window that has not ended, from `fromDate` (default today) through `throughDate`
 * (default two weeks ahead). A reel that already has a clock time keeps it. A person's Approve with no
 * range given books the reel's own posting day when that day is still ahead (reelTargetDate; Bald-Eagle D4:
 * approving keeps the target date and never moves the reel to today).
 */
export async function schedulePostIdea(
  postIdeaId: string,
  source: ScheduleSource,
  videoJobId: string | null,
  now = new Date(),
  throughDate?: string,
  fromDate?: string,
): Promise<ScheduleOutcome> {
  const existing = await activeSchedule(postIdeaId);
  if (existing) {
    // A person scheduling a reel the night already put on the clock approves that slot.
    if (source === 'user') {
      await dbQuery(`UPDATE social_hub.schedule SET approved_at = coalesce(approved_at, now()) WHERE id = $1`, [existing.id]);
      const video = videoJobId ?? existing.videoJobId;
      if (video) await approveReel(video, 'user');
    }
    return outcome(existing);
  }
  const itemId = videoJobId ? await reelItemId(videoJobId) : null;
  if (source === 'user' && videoJobId) await approveReel(videoJobId, 'user');
  const today = calendarDateKey(now);
  if (throughDate === undefined && fromDate === undefined) {
    const target = await reelTargetDate(postIdeaId, now);
    if (target && target > today) {
      fromDate = target;
      throughDate = target;
    }
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    // A failed slot read throws: it must not silently book by the old rules (ruling P2).
    const plan = await slotPlan(hubQ, today);
    let choice: { nyDate: string; slot: SlotId; publishAt: Date } | null;
    // Template: the mode of the slot chosen, from the plan in hand (no second read).
    let feedMode: FeedMode | null = null;
    if (!plan) {
      // Trial Reels are exempt from the cross-type feed spacing (D33 revises SH-47).
      choice = chooseSlot(now, await takenSlots(today), uniformIndex, POSTING_TIME_ZONE, throughDate, fromDate);
    } else {
      // The calendar: its slots within the daily cap, at [slot, slot + 15]; Main slots space against feed posts.
      const busy = [...(await busyFeedTimes(hubQ, now, 'reels')), ...(await ownFeedTimes(hubQ, 'reels', now))];
      const picked = await chooseTemplateSlot(hubQ, plan, 'reels', { now, busy, rng: uniformIndex, throughDate, fromDate });
      choice = picked ? { nyDate: picked.nyDate, slot: picked.slot as SlotId, publishAt: picked.publishAt } : null;
      feedMode = picked?.feedMode ?? null;
    }
    if (!choice) return { scheduled: false, status: 409, note: noSlotNote(today, throughDate) };
    try {
      const booked = await bookSlot(reelsSpine, {
        vertical: 'reels',
        itemId,
        ideaRef: postIdeaId,
        nyDate: choice.nyDate,
        slot: choice.slot,
        publishAt: choice.publishAt,
        source,
        approved: source === 'user',
        // Legacy books exactly as before (no feed_mode written; it reads as trial).
        ...(feedMode ? { feedMode } : {}),
      });
      return outcome(await scheduleById(booked.id));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await activeSchedule(postIdeaId);
      if (raced) return outcome(raced);
    }
  }
  return { scheduled: false, status: 409, note: 'That slot was just taken. Try again.' };
}

export const BENCH_SCHEDULE_NOTE =
  'Only the reels selected for a day go on the clock. The rest stay on the bench.';

export const MISSED_TODAY_NOTE =
  'This reel missed today’s windows. It carries to tomorrow at its score, instead of being scheduled late.';

/** True when this idea was selected for a day's reels. Rank alone leaves it on the bench. */
export function isPostingRank(selected: boolean): boolean {
  return selected;
}

/**
 * How many of a New York day's windows can still take a reel (default today). A started window counts
 * until it ends; a day ahead (Bald-Eagle D4) has every untaken window open.
 */
export async function windowsStillOpen(now = new Date(), nyDate = calendarDateKey(now)): Promise<number> {
  // A failed slot read throws: it must not silently book by the old rules (ruling P2).
  const plan = await slotPlan(hubQ, nyDate, 1);
  if (plan) {
    // Template mode: the day's reels slots within the cap, untaken, with a drift minute still ahead.
    const { byDate, taken } = await templateSlots(hubQ, plan, 'reels');
    return (byDate.get(nyDate) ?? []).filter(
      (slot) => !taken.has(`${nyDate}|${slotId(slot.startMinute, slot.series)}`) && driftMinute(nyDate, slot, now, [], () => 0) != null,
    ).length;
  }
  const taken = await takenSlots(nyDate);
  return POSTING_SLOTS.filter(
    (slot) => !taken.has(slotKey(nyDate, slot.id)) && openMinuteRange(nyDate, slot.id, now) != null,
  ).length;
}

/**
 * A person can put a selected reel into a window on its own posting day (today, or the day it was made
 * ahead for: reelTargetDate, Bald-Eagle D4). The bench is not scheduled. Today with no window left is a
 * miss, not a tomorrow slot.
 */
export async function scheduleVideo(videoJobId: string, now = new Date()): Promise<ScheduleOutcome> {
  const ready = await publishReadiness(videoJobId);
  if (!ready.ok) return { scheduled: false, status: ready.status, note: ready.note };
  const today = calendarDateKey(now);
  const target = await reelTargetDate(ready.postIdeaId, now);
  if (!isPostingRank(target != null)) {
    return { scheduled: false, status: 409, note: BENCH_SCHEDULE_NOTE };
  }
  const result = await schedulePostIdea(ready.postIdeaId, 'user', videoJobId, now, target!, target!);
  if (!result.scheduled && target === today && result.note === 'No posting window is still open today.') {
    return { scheduled: false, status: result.status, note: MISSED_TODAY_NOTE };
  }
  return result;
}

/**
 * The reels selected for this slate, best rank first, one per window still
 * open on that slate's Eastern day (its posting date: a slate made ahead
 * books only that day, Bald-Eagle D4). A later reel is not scheduled once the
 * day has no window left. Does nothing while Text on Screen is Paused (holdsSlots, D17).
 */
/**
 * unslottedSql (lib/content-type/unslot.ts) at the idea level: Text on Screen books by post idea, and its slots carry
 * the idea (idea_ref) with or without a video's content item. True when one of the idea's slots went back to Made
 * (reason paused / slot-passed), or its reel was approved while Paused (the D18 hold), and none is waiting, posting or
 * posted. `ideaId` is the SQL expression for the idea id.
 *
 * `rejoin` (slot ring S6/S10/S12/S16; Text on Screen is evergreen, so its schedulers pass it): the same rule as
 * unslottedSql(…, { rejoin: true }). A person's holds (MANUAL_HOLD_REASONS) always hold; a `slot-passed` holds only
 * when that booking predates REJOIN_SINCE, or when the idea is still unapproved after more than
 * REJOIN_MAX_UNAPPROVED missed slots (slot-passed, or a Live cancel nobody approved: missedSlotSql). Approved: an approval on one of the idea's reels, or an approved slot of the idea.
 */
export function reelIdeaUnslottedSql(ideaId: string, opts: { rejoin?: boolean } = {}): string {
  const ofIdea = (a: string) =>
    `${a}.vertical = 'reels' AND (${a}.idea_ref = (${ideaId})::text
       OR ${a}.content_item_id IN (SELECT ci.id FROM social_hub.content_items ci WHERE ci.vertical = 'reels' AND ci.idea_ref = (${ideaId})::text))`;
  const live = `NOT EXISTS (SELECT 1 FROM social_hub.schedule w WHERE ${ofIdea('w')} AND w.status IN ('scheduled', 'publishing', 'published'))`;
  if (!opts.rejoin) {
    const reasons = HOLD_REASONS.map((r) => `'${r}'`).join(', ');
    return `(EXISTS (SELECT 1 FROM social_hub.schedule u WHERE ${ofIdea('u')} AND u.status = 'cancelled' AND u.error IN (${reasons}))
    AND ${live})`;
  }
  const manual = MANUAL_HOLD_REASONS.map((r) => `'${r}'`).join(', ');
  const approved = `(EXISTS (SELECT 1 FROM social_hub.approvals a JOIN social_hub.content_items ai ON ai.id = a.content_item_id
                         WHERE ai.vertical = 'reels' AND ai.idea_ref = (${ideaId})::text AND a.decision = 'approved')
       OR EXISTS (SELECT 1 FROM social_hub.schedule p WHERE ${ofIdea('p')} AND p.approved_at IS NOT NULL))`;
  return `((EXISTS (SELECT 1 FROM social_hub.schedule u WHERE ${ofIdea('u')} AND u.status = 'cancelled' AND u.error IN (${manual}))
      OR EXISTS (SELECT 1 FROM social_hub.schedule u WHERE ${ofIdea('u')} AND u.status = 'cancelled' AND u.error = 'slot-passed' AND u.created_at < '${REJOIN_SINCE}'::timestamptz)
      OR (NOT ${approved}
          AND (SELECT count(*) FROM social_hub.schedule u WHERE ${ofIdea('u')} AND u.status = 'cancelled' AND (${missedSlotSql('u')})) > ${REJOIN_MAX_UNAPPROVED}))
    AND ${live})`;
}

/**
 * Book the slate's selected ideas on its posting day (slot ring: a made video that won tonight's ring, whatever its
 * age, books on this slate's day, never a day that has passed: P4). An idea back in Made by a person's hold stays
 * there; one whose slot passed in Approval or Live rejoins (reelIdeaUnslottedSql rejoin, S6/S16). A booking that
 * fails moves on to the next idea (P4); one live slot per idea (schedulePostIdea keeps an existing one, P5).
 */
export async function scheduleSelectedSlate(slateId: string, now = new Date()): Promise<{ scheduled: number }> {
  if (!(await reelsHoldsSlots())) return { scheduled: 0 };
  const { rows } = await dbQuery<{ post_idea_id: string; ny_date: string }>(
    `SELECT s.post_idea_id, sl.ny_date::text AS ny_date
       FROM reels.idea_scores s
       JOIN reels.score_slates sl ON sl.id = s.slate_id
      WHERE s.slate_id = $1
        AND s.selected
        AND NOT EXISTS (
          SELECT 1 FROM reels.published_status p
           WHERE p.post_idea_id = s.post_idea_id AND p.published
        )
        -- Back in Made (D17, D18): a person's hold stays; a pass in Approval or Live rejoins (slot ring S6/S16).
        AND NOT ${reelIdeaUnslottedSql('s.post_idea_id', { rejoin: true })}
      ORDER BY s.rank NULLS LAST`,
    [slateId],
  );
  const nyDate = rows[0]?.ny_date;
  // P4: never book a day that has passed; a slate whose day is gone books from today on.
  const today = calendarDateKey(now);
  const [fromDate, throughDate] = nyDate && nyDate < today ? [today, undefined] : [nyDate, nyDate];
  let scheduled = 0;
  for (const row of rows) {
    try {
      const result = await schedulePostIdea(row.post_idea_id, 'auto', null, now, throughDate, fromDate);
      if (result.scheduled) scheduled += 1;
    } catch (error) {
      // P4: one failed booking never stops the rest.
      console.warn(`[reels] booking ${row.post_idea_id} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { scheduled };
}

/**
 * Approve while Text on Screen is Paused (D18, 2026-11-20): the reel's video is approved (the hub verb's approveVideo)
 * and held out of automatic placement, by its item and its idea, so scheduleSelectedSlate / scheduleLatestToday pass it
 * over once the type is in Approval or Live. A person placing it clears the hold.
 */
export async function holdApprovedReel(postIdeaId: string, videoJobId: string, now = new Date()): Promise<boolean> {
  return holdApprovedWhilePaused(reelsSpine, { vertical: 'reels', itemId: await reelItemId(videoJobId), ideaRef: postIdeaId, now });
}

/**
 * When Text on Screen leaves Paused (Approval or Live) after the night has already run: the latest slate of today and of every day
 * ahead (Text on Screen is made 2 days ahead, Bald-Eagle D4), each booked on its own day. Only the night's fresh picks,
 * placed for review: a reel approved while Paused, or sent back to Made, is passed over (reelIdeaUnslottedSql, D18).
 */
export async function scheduleLatestToday(now = new Date()): Promise<{ scheduled: number }> {
  const { rows } = await dbQuery<{ id: string }>(
    `SELECT DISTINCT ON (ny_date) id FROM reels.score_slates
      WHERE ny_date >= $1::date
      ORDER BY ny_date, scored_at DESC`,
    [calendarDateKey(now)],
  );
  let scheduled = 0;
  for (const row of rows) scheduled += (await scheduleSelectedSlate(row.id, now)).scheduled;
  return { scheduled };
}

async function readyVideo(postIdeaId: string, videoJobId: string | null): Promise<string | null> {
  const { rows } = await dbQuery<{ id: string }>(
    `SELECT v.id
       FROM reels.video_jobs v
      WHERE v.status = 'ok'
        AND v.video_storage_path IS NOT NULL
        AND ($2::uuid IS NULL OR v.id = $2)
        AND v.post_idea_id = $1
        AND EXISTS (
          SELECT 1 FROM reels.song_picks p
           WHERE p.video_job_id = v.id AND p.status = 'ok'
        )
        AND EXISTS (
          SELECT 1 FROM reels.idea_copy c
           WHERE c.post_idea_id = v.post_idea_id AND c.slate_id = v.slate_id AND c.status = 'ok'
        )
      ORDER BY v.finished_at DESC NULLS LAST
      LIMIT 1`,
    [postIdeaId, videoJobId],
  );
  return rows[0]?.id ?? null;
}

/** A failed try waits this long before its one retry (Instagram or Storage hiccups usually pass). */
export const RETRY_AFTER_MINUTES = 4;

/**
 * Errors a retry cannot fix, or must not repeat: a rejection, a caption the
 * gate refuses, a missing video, and a worker that died mid-post (it may have
 * posted; a person checks Instagram first).
 */
const NO_RETRY_ERROR = /rejected|caption still has|video for this reel is gone|worker stopped|no finished video|no caption|already published/i;

export function retryableError(error: string | null): boolean {
  return !NO_RETRY_ERROR.test(error ?? '');
}

/** Template mode (ruling R11): a free-time slot retries until its start + 60 minutes, never past the day's end. */
export const FREE_RETRY_MINUTES = 60;

/**
 * When a failed free-time booking may post again, or null: only on its own
 * day (NY), while now is before min(slot + FREE_RETRY_MINUTES, DAY_END). A
 * Main-feed reel takes the first minute ahead that keeps FEED_GAP from every
 * other feed post; a Trial reel keeps its time (it is released at once).
 * `undefined` means "keep publish_at".
 */
export function freeRetryAt(nyDate: string, startMinute: number, now: Date, main: boolean, busy: readonly Date[]): Date | undefined | null {
  if (calendarDateKey(now) !== nyDate) return null;
  const w: PostingWindow = { id: 'retry', label: '', startMinute, endMinute: Math.min(startMinute + FREE_RETRY_MINUTES, DAY_END) };
  const open = openWindowRange(w, nyDate, now);
  if (!open) return null;
  if (!main) return undefined;
  const at = spacedOffsets((o) => windowMinuteInstant(w, nyDate, o), open.startOffset, open.count, busy, FEED_GAP);
  return at.length ? windowMinuteInstant(w, nyDate, at[0]!) : null;
}

/** The booking's Trial / Main; null on a database without the column (no reel is Main there). */
async function rowFeedMode(id: string): Promise<FeedMode | null> {
  try {
    const { rows } = await dbQuery<{ feed_mode: FeedMode | null }>(`SELECT feed_mode FROM social_hub.schedule WHERE id = $1::uuid`, [id]);
    return rows[0]?.feed_mode ?? null;
  } catch {
    return null;
  }
}

/**
 * One bounded retry for a slot whose post failed cleanly (D41's clean failure):
 * the attempt never reached Instagram (no container, no media id), it is the
 * item's only try, the failure is at least RETRY_AFTER_MINUTES old, and the
 * slot's window has not ended. The slot goes back to 'scheduled' (its time is
 * past, so the next release queues a new attempt). A slot taken again in the
 * meantime, or a second failure, stays failed. Returns how many were reopened.
 */
export async function retryFailedSlots(now = new Date()): Promise<number> {
  const { rows } = await dbQuery<{ id: string; ny_date: string; slot: SlotId; error: string | null }>(
    `SELECT s.id::text AS id, s.ny_date::text AS ny_date, s.slot, a.error
       FROM social_hub.schedule s
       JOIN social_hub.publish_attempts a ON a.id = s.publish_attempt_id
      WHERE s.vertical = 'reels' AND s.status = 'failed'
        AND a.status = 'failed' AND a.container_id IS NULL AND a.media_id IS NULL
        AND a.finished_at IS NOT NULL
        AND a.finished_at <= $1::timestamptz - ($2::int * interval '1 minute')
        AND (SELECT count(*) FROM social_hub.publish_attempts t
              WHERE t.content_item_id = a.content_item_id AND t.trigger <> 'mix_test') = 1`,
    [now.toISOString(), RETRY_AFTER_MINUTES],
  );
  let reopened = 0;
  for (const row of rows) {
    if (!retryableError(row.error)) continue;
    // A free-time slot (template mode, R11): its own day, until slot + 60, a Main reel spaced from feed posts.
    const free = parseSlotId(row.slot);
    let retryAt: Date | undefined;
    if (free) {
      const main = (await rowFeedMode(row.id)) === 'main';
      const busy = main ? [...(await busyFeedTimes(hubQ, now, 'reels')), ...(await ownFeedTimes(hubQ, 'reels', now))] : [];
      const at = freeRetryAt(row.ny_date, free.startMinute, now, main, busy);
      if (at === null) continue;
      retryAt = at;
    } else if (!POSTING_SLOTS.some((w) => w.id === row.slot) || openMinuteRange(row.ny_date, row.slot, now) == null) {
      continue;
    }
    try {
      const done = retryAt
        ? await dbQuery(
            `UPDATE social_hub.schedule SET status = 'scheduled', error = NULL, publish_attempt_id = NULL, publish_at = $2::timestamptz
              WHERE id = $1::uuid AND status = 'failed'`,
            [row.id, retryAt.toISOString()],
          )
        : await dbQuery(
            `UPDATE social_hub.schedule SET status = 'scheduled', error = NULL, publish_attempt_id = NULL
              WHERE id = $1::uuid AND status = 'failed'`,
            [row.id],
          );
      reopened += done.rowCount ?? 0;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  return reopened;
}

/**
 * A due slot becomes a normal publish attempt. The worker then posts it as a
 * trial reel. A reel that is not finished yet stays on the clock.
 */
export async function releaseDueSchedules(): Promise<number> {
  await retryFailedSlots().catch(() => 0);
  const { rows } = await dbQuery<{
    id: string;
    post_idea_id: string;
    video_job_id: string | null;
    source: ScheduleSource;
    approved_at: string | null;
    decision: 'approved' | 'rejected' | null;
  }>(
    `SELECT s.id, s.post_idea_id, s.video_job_id, s.source, s.approved_at, ap.decision
       FROM ${REEL_SCHEDULE} s
       LEFT JOIN social_hub.approvals ap ON ap.content_item_id = s.content_item_id
      WHERE s.status = 'scheduled' AND s.publish_at <= now()
      ORDER BY s.publish_at`,
  );
  const approved = (row: (typeof rows)[number]) => Boolean(row.approved_at) || row.decision === 'approved';
  const approvalNeeded = rows.some((row) => !approved(row)) && (await requireApproval());
  // Never posts mid-regenerate (D6): a slot whose idea's reel is being rebuilt waits for the new one (lib/publishing/regenerating.ts).
  const regenerating = rows.length ? await regeneratingRefs(hubQ, 'reels') : new Set<string>();
  // A slot pinned to a video a newer one of its idea replaced never posts it (lib/publishing/regenerating.ts SUPERSEDED_SQL).
  const superseded = rows.length ? await supersededRefs(hubQ, 'reels', rows.map((r) => r.video_job_id)) : new Set<string>();
  let released = 0;
  for (const row of rows) {
    if (row.decision !== 'rejected' && waitsForRegenerate(row.post_idea_id, regenerating)) continue;
    const refusal = row.decision === 'rejected' ? REJECTED_NOTE
      : isSuperseded(row.video_job_id, superseded) ? SUPERSEDED_NOTE
      : approvalNeeded && !approved(row) ? NOT_APPROVED_NOTE : null;
    if (refusal) {
      await dbQuery(
        `UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE id = $1 AND status = 'scheduled'`,
        [row.id, refusal],
      );
      continue;
    }
    const videoId = await readyVideo(row.post_idea_id, row.video_job_id);
    if (!videoId) continue;
    const itemId = await reelItemId(videoId);
    const claimed = await dbQuery<{ id: string }>(
      `UPDATE social_hub.schedule
          SET status = 'publishing', content_item_id = $2
        WHERE id = $1 AND status = 'scheduled'
        RETURNING id`,
      [row.id, itemId],
    );
    if (!claimed.rows[0]) continue;
    // The slot's approval belongs to the video it now posts (D39).
    if (row.approved_at) await approveReel(videoId, 'user');
    const trigger: PublishTrigger = row.source === 'user' ? 'approve' : 'auto';
    let result: Awaited<ReturnType<typeof queuePublish>>;
    try {
      result = await queuePublish(videoId, trigger);
    } catch (error) {
      await dbQuery(
        `UPDATE social_hub.schedule SET status = 'scheduled', error = $2 WHERE id = $1 AND status = 'publishing'`,
        [row.id, error instanceof Error ? error.message : String(error)],
      );
      continue;
    }
    if (result.queued) {
      await dbQuery(
        `UPDATE social_hub.schedule SET publish_attempt_id = $2 WHERE id = $1`,
        [row.id, result.id],
      );
      released += 1;
      continue;
    }
    if (result.terminal) {
      await dbQuery(
        `UPDATE social_hub.schedule
            SET status = 'failed', error = $2, publish_attempt_id = COALESCE($3, publish_attempt_id)
          WHERE id = $1 AND status = 'publishing'`,
        [row.id, result.note, result.id ?? null],
      );
      continue;
    }
    if (result.note.includes('already published')) {
      await dbQuery(
        `UPDATE social_hub.schedule SET status = 'published', error = NULL WHERE id = $1`,
        [row.id],
      );
      continue;
    }
    if (result.note.includes('already publishing')) continue;
    await dbQuery(
      `UPDATE social_hub.schedule
          SET status = 'scheduled', error = $2
        WHERE id = $1 AND status = 'publishing'`,
      [row.id, result.note],
    );
  }
  return released;
}

/**
 * A person rejects a trial reel (Social Hub Reject, D47): its video is
 * rejected on the spine, and the idea's waiting slot is cancelled with the
 * reason. A reel with no video yet just loses its slot.
 */
export async function rejectReel(postIdeaId: string, videoJobId: string | null, by: string | null): Promise<{ rejected: boolean; note: string }> {
  const { rejectReelItem } = await import('@/lib/reels/publish/items');
  if (videoJobId) await rejectReelItem(videoJobId, by);
  const { rows } = await dbQuery(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = $2
      WHERE vertical = 'reels' AND idea_ref = $1 AND status = 'scheduled' RETURNING id`,
    [postIdeaId, REJECTED_NOTE],
  );
  if (!videoJobId && rows.length === 0) return { rejected: false, note: 'Nothing is waiting to post for this idea.' };
  return { rejected: true, note: 'Rejected. It will not post.' };
}

/** Drop a clock time so Force post does not also fire when the slot arrives. */
export async function cancelScheduledPost(postIdeaId: string): Promise<void> {
  await dbQuery(
    `UPDATE social_hub.schedule
        SET status = 'cancelled'
      WHERE vertical = 'reels' AND idea_ref = $1 AND status = 'scheduled'`,
    [postIdeaId],
  );
}

export async function markScheduleForAttempt(
  attemptId: string,
  status: 'published' | 'failed',
  error: string | null,
): Promise<void> {
  await dbQuery(
    `UPDATE social_hub.schedule
        SET status = $2, error = $3
      WHERE publish_attempt_id = $1 AND status = 'publishing'`,
    [attemptId, status, error],
  );
}

/** Latest clock time for each idea, preferring one that is still ahead. */
export async function loadSchedulesForIdeas(postIdeaIds: string[]): Promise<Record<string, StoredSchedule>> {
  if (postIdeaIds.length === 0) return {};
  const { rows } = await dbQuery<ScheduleRow>(
    `SELECT DISTINCT ON (post_idea_id)
            id, post_idea_id, video_job_id, ny_date::text AS ny_date, slot, publish_at, status, source
       FROM ${REEL_SCHEDULE} s
      WHERE post_idea_id = ANY($1::uuid[])
        AND status IN ('scheduled', 'publishing', 'published', 'failed')
      ORDER BY post_idea_id,
               CASE status WHEN 'publishing' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'failed' THEN 2 ELSE 3 END,
               created_at DESC`,
    [postIdeaIds],
  );
  const out: Record<string, StoredSchedule> = {};
  for (const row of rows) out[row.post_idea_id] = toSchedule(row);
  return out;
}

/**
 * Force post (the /reels Force button, also the Social Hub's Hard publish):
 * post now as a trial reel, skipping the slot. The same three steps as the
 * force branch of POST /api/reels/publish, in one place. Refused unless Text
 * on Screen is Live (D16), before anything is recorded.
 */
export const REELS_NOT_LIVE_NOTE = 'Text on Screen is Paused, so nothing posts to Instagram. Set it to Approval or Live in its Settings tab first.';

export async function forcePost(videoJobId: string): Promise<{ queued: true; id: string; note: string } | { queued: false; status: number; note: string }> {
  if (!(await publishingLive())) return { queued: false, status: 409, note: REELS_NOT_LIVE_NOTE };
  const ready = await publishReadiness(videoJobId, { trigger: 'force' });
  if (!ready.ok) return { queued: false, status: ready.status, note: ready.note };
  // Never posts mid-rebuild (D6, S2): the idea's reel is being made again.
  if (await isRegenerating(hubQ, 'reels', ready.postIdeaId)) return { queued: false, status: 409, note: REGENERATING_PUBLISH_NOTE };
  await cancelScheduledPost(ready.postIdeaId);
  // Force post is a person's click: it counts as approval (SH-17).
  await approveReel(videoJobId, 'force');
  const result = await queuePublish(videoJobId, 'force');
  if (!result.queued) return { queued: false, status: result.status, note: result.note };
  return { queued: true, id: result.id, note: 'Posting to Instagram now as a trial reel.' };
}

export const UNSCHEDULED_NOTE = 'Taken off the calendar by a person (unscheduled). It is not approved any more.';

/**
 * Take a reel's slot off the calendar (the hub's Unschedule): the idea's
 * waiting slot is cancelled and the slot's and the video's approval withdrawn.
 * A reel that is posting can't be unscheduled.
 */
export async function unscheduleIdea(postIdeaId: string): Promise<{ ok: boolean; note: string }> {
  const { rows } = await dbQuery<{ id: string; status: string; content_item_id: string | null }>(
    `SELECT id::text AS id, status, content_item_id::text AS content_item_id
       FROM social_hub.schedule
      WHERE vertical = 'reels' AND idea_ref = $1 AND status IN ('scheduled', 'publishing')
      ORDER BY created_at DESC LIMIT 1`,
    [postIdeaId],
  );
  const slot = rows[0];
  if (!slot) return { ok: false, note: 'It has no slot to remove.' };
  if (slot.status === 'publishing') return { ok: false, note: 'It is posting right now, so it can’t be unscheduled.' };
  await dbQuery(
    `UPDATE social_hub.schedule SET status = 'cancelled', approved_at = NULL, error = $2 WHERE id = $1::uuid AND status = 'scheduled'`,
    [slot.id, UNSCHEDULED_NOTE],
  );
  if (slot.content_item_id) await dbQuery(`DELETE FROM social_hub.approvals WHERE content_item_id = $1::uuid AND decision = 'approved'`, [slot.content_item_id]);
  return { ok: true, note: 'Unscheduled. It is not approved any more; approve it again when you want it to post.' };
}
