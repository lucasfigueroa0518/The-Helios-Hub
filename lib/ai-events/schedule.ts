/**
 * AI Events on the calendar (plan M4, AE-08, AE-29): on its days (ai_events.settings.days,
 * Sunday) the Miami post takes the 6:00–7:00 PM window and the Boston post 7:00–8:00 PM, each at
 * least 30 minutes from every other feed post. Approve,
 * reject, unschedule, Hard publish and the due-slot release use the same spine helpers as
 * Carousels and Last Few Days (lib/social/overnight/schedule.ts, modelled on lib/lfd/schedule.ts).
 */
import { holdsSlots, postsToInstagram, stateOf, type TypeState } from '@/lib/content-type/state';
import { isRegenerating, REGENERATING_PUBLISH_NOTE } from '@/lib/publishing/regenerating';
import { calendarDateKey, SOCIAL_TIMEZONE } from '@/lib/instagram/clock';
import { busyFeedTimes, ownFeedTimes } from '@/lib/instagram/feed-spacing';
import { chooseFromWindows, slotTakenKey, uniformIndex } from '@/lib/instagram/window';
import { datesByWeekday } from '@/lib/lfd/days';
import { slotPlan } from '@/lib/social-hub/slots';
import { bySlotTime, chooseSlotTime } from '@/lib/social-hub/slots/book';
import { templateSlots } from '@/lib/social-hub/slots/scheduler';
import type { ResolvedSlot } from '@/lib/social-hub/slots/types';
import { approveItem, bookSlot } from '@/lib/social-hub/spine';
import type { Queued } from '@/lib/social/overnight/publish';
import { forceApproveItem, rejectItemAndSlot, releaseDueFor, unscheduleItem, type ScheduleOutcome } from '@/lib/social/overnight/schedule';
import type { Query } from '@/lib/social/store/pg';

import {
  AI_EVENTS_MISSED_AFTER_MINUTES,
  AI_EVENTS_NIGHT_SLOT,
  AI_EVENTS_SLOT,
  AI_EVENTS_SLOT_VERTICAL,
  AI_EVENTS_SPINE_VERTICAL,
  AI_EVENTS_VERTICAL,
  AI_EVENTS_WINDOW_FOR,
  AI_EVENTS_CITY_NAME,
  aiEventsCityAt,
  DEFAULT_AI_EVENTS_DAYS,
  postCityOf,
  type AiEventsPostMetro,
} from './config';
import { aiEventsItemId } from './items';
import { queueAiEventsPublish } from './publish';
import { readAiEventsSettings } from './settings';

export const AI_EVENTS_NOT_APPROVED_NOTE = 'Nobody approved this AI Events post before its slot, so it was not posted.';
export const AI_EVENTS_REJECTED_NOTE = 'This AI Events post was rejected, so it was not posted.';
export const AI_EVENTS_HARD_PUBLISH_NOTE = 'Hard published from the Social Hub (posted now, outside its slot).';
export const AI_EVENTS_APPROVED_OFF_NOTE = 'Approved. AI Events is Paused, so it stays in the pool. Place it in a slot once it’s in Approval or Live (its Settings tab).';
export const AI_EVENTS_DAY_PASSED_NOTE = 'Its Sunday has passed; use Place to pick a day with an AI Events slot.';
export const AI_EVENTS_PUBLISHING_OFF_NOTE = 'AI Events is Paused, so nothing posts to Instagram. Set it to Approval or Live in its Settings tab first.';
export const AI_EVENTS_MISSED_NOTE = 'Missed its window; place it again to post.';

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === '23505';

/** Booked AI Events windows from `fromDate`, plus every day that is not one of its days (no window there). */
async function takenSlots(query: Query, fromDate: string, days: readonly number[]): Promise<Set<string>> {
  const { rows } = await query(
    `SELECT ny_date::text AS ny_date, slot FROM social_hub.schedule
      WHERE vertical = $2 AND status IN ('scheduled', 'publishing', 'published') AND ny_date >= $1::date`,
    [fromDate, AI_EVENTS_VERTICAL],
  );
  const taken = new Set(rows.map((r) => slotTakenKey(r.ny_date as string, r.slot as string)));
  for (const day of datesByWeekday(fromDate, 14, days, false)) {
    taken.add(slotTakenKey(day, AI_EVENTS_SLOT));
    taken.add(slotTakenKey(day, AI_EVENTS_NIGHT_SLOT));
  }
  return taken;
}

/** The post's city (AE-29): Boston, else Miami (a four-city post with no metro books as Miami). */
async function postCity(query: Query, postId: string): Promise<AiEventsPostMetro> {
  return postCityOf((await query(`SELECT metro FROM ai_events.posts WHERE id = $1`, [postId]).catch(() => ({ rows: [] }))).rows[0]?.metro);
}

/**
 * Template mode: only the city's own slot of each day (aiEventsCityAt: the earlier slot is Miami's, the later
 * Boston's), so a Boston post never takes Miami's slot, even when Miami has no post that week or Boston books first.
 */
export function cityOwnSlots(byDate: ReadonlyMap<string, readonly ResolvedSlot[]>, city: AiEventsPostMetro): Map<string, ResolvedSlot[]> {
  const out = new Map<string, ResolvedSlot[]>();
  for (const [nyDate, slots] of byDate) {
    const own = [...slots].sort(bySlotTime).filter((_, i) => aiEventsCityAt(i) === city);
    if (own.length) out.set(nyDate, own);
  }
  return out;
}

/**
 * Put a post into the earliest open AI Events window (through `throughDate` when given: the
 * worker passes the post's own Sunday). A post already on the clock keeps its slot. A person
 * scheduling (`user`) approves it.
 */
export async function scheduleAiEventsPost(
  query: Query,
  postId: string,
  source: 'auto' | 'user',
  now = new Date(),
  throughDate?: string,
  rng: (count: number) => number = uniformIndex,
): Promise<ScheduleOutcome> {
  const itemId = await aiEventsItemId(query, postId);
  if (!itemId) return { scheduled: false, note: 'The post is gone.' };
  if (source === 'user') await approveItem(query, itemId, 'user');
  const active = async () =>
    (await query(
      `SELECT id, publish_at FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`,
      [itemId],
    )).rows[0];
  const existing = await active();
  if (existing) return { scheduled: true, id: existing.id, publishAt: new Date(existing.publish_at).toISOString() };

  const days = await readAiEventsSettings(query).then((s) => s.days).catch(() => [...DEFAULT_AI_EVENTS_DAYS]);
  // Template mode: the calendar's AI Events slots replace ai_events.settings.days and the city windows.
  // A failed slot read throws: it must not silently book by the old rules (ruling P2).
  const plan = await slotPlan(query, calendarDateKey(now, SOCIAL_TIMEZONE));
  const city = await postCity(query, postId);
  const window = AI_EVENTS_WINDOW_FOR[city];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const today = calendarDateKey(now, SOCIAL_TIMEZONE);
    const busy = [...(await busyFeedTimes(query, now, 'ai_events')), ...(await ownFeedTimes(query, 'ai_events', now))];
    const own = plan ? await templateSlots(query, plan, AI_EVENTS_SLOT_VERTICAL).then((t) => ({ byDate: cityOwnSlots(t.byDate, city), taken: t.taken })) : null;
    const choice = own
      ? chooseSlotTime(own.byDate, now, own.taken, busy, rng, throughDate)
      : chooseFromWindows([window], now, await takenSlots(query, today, days), busy, rng, throughDate);
    if (!choice) {
      return {
        scheduled: false,
        note: plan
          ? throughDate ? `No AI Events ${AI_EVENTS_CITY_NAME[city]} slot is open on that day.` : `No AI Events ${AI_EVENTS_CITY_NAME[city]} slot is open in the next two weeks.`
          : throughDate ? `No AI Events window is open on that day (this post goes out on Sundays only, ${window.label}).` : 'No AI Events window is open in the next two weeks.',
      };
    }
    try {
      const booked = await bookSlot(query, { vertical: AI_EVENTS_SPINE_VERTICAL, itemId, nyDate: choice.nyDate, slot: choice.slot, publishAt: choice.publishAt, source });
      return { scheduled: true, id: booked.id, publishAt: booked.publishAt };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await active();
      if (raced) return { scheduled: true, id: raced.id, publishAt: new Date(raced.publish_at).toISOString() };
    }
  }
  return { scheduled: false, note: 'That window was just taken.' };
}

/** Approve's outcome: booked, approved without a slot (with why), or refused. */
export type AiEventsApproveOutcome = ScheduleOutcome | { scheduled: false; approved: true; note: string };

/** The type's state (D16): stateOf(auto_run, publishing_live), never the raw Live key. Unreadable: paused. */
const aiEventsState = (query: Query): Promise<TypeState> =>
  readAiEventsSettings(query).then((s) => stateOf(s.autoRun, s.publishingLive).state).catch(() => 'paused' as const);

/**
 * A person approves a post. In Approval or Live (holdsSlots, contract §4.3) it is booked in its
 * own Sunday's city window only (ai_events.posts.ny_date); when that window has passed or is
 * taken it is approved without a slot (Place picks another day). Only Live posts it. Paused: it
 * is approved and stays in the pool (D17).
 */
export async function approveAiEventsPost(query: Query, postId: string, now = new Date()): Promise<AiEventsApproveOutcome> {
  const itemId = await aiEventsItemId(query, postId);
  if (!itemId) return { scheduled: false, note: 'The post is gone.' };
  if (!holdsSlots(await aiEventsState(query))) {
    await approveItem(query, itemId, 'user');
    return { scheduled: false, approved: true, note: AI_EVENTS_APPROVED_OFF_NOTE };
  }
  const ownDay = (await query(`SELECT ny_date::text AS d FROM ai_events.posts WHERE id = $1`, [postId])).rows[0]?.d as string | undefined;
  if (!ownDay) return { scheduled: false, note: 'The post is gone.' };
  const out = await scheduleAiEventsPost(query, postId, 'user', now, ownDay.slice(0, 10));
  return out.scheduled ? out : { scheduled: false, approved: true, note: AI_EVENTS_DAY_PASSED_NOTE };
}

/**
 * A person rejects a post (D47): it never posts, its waiting slot is cancelled, and the row is
 * marked rejected, so its hook and look stop counting for the next draw and a new build of the
 * week makes a fresh post.
 */
export async function rejectAiEventsPost(query: Query, postId: string, by: string | null = null): Promise<boolean> {
  const itemId = await aiEventsItemId(query, postId);
  if (!itemId) return false;
  await rejectItemAndSlot(query, itemId, by, AI_EVENTS_REJECTED_NOTE);
  await query(`UPDATE ai_events.posts SET status = 'rejected', updated_at = now() WHERE id = $1 AND status = 'review'`, [postId]);
  return true;
}

export async function unscheduleAiEventsPost(query: Query, postId: string): Promise<{ ok: boolean; note: string }> {
  const itemId = await aiEventsItemId(query, postId);
  if (!itemId) return { ok: false, note: 'The post is gone.' };
  return unscheduleItem(query, itemId);
}

/** Hard publish (SH-15/SH-17): approved by the click, its waiting slot closed, a force attempt queued. */
export async function hardPublishAiEventsPost(query: Query, postId: string): Promise<Queued> {
  // Only Live posts (D16): otherwise nothing is approved, closed or queued; a force attempt would wait unclaimed.
  if (!postsToInstagram(await aiEventsState(query))) return { queued: false, note: AI_EVENTS_PUBLISHING_OFF_NOTE, terminal: true };
  // Never posts mid-rebuild (D6, S2): refused before anything is approved or closed.
  if (await isRegenerating(query, 'ai_events', postId)) return { queued: false, note: REGENERATING_PUBLISH_NOTE, terminal: false, status: 409 };
  const itemId = await aiEventsItemId(query, postId);
  if (itemId) await forceApproveItem(query, itemId, AI_EVENTS_HARD_PUBLISH_NOTE);
  return queueAiEventsPublish(query, postId, 'force');
}

/**
 * Due AI Events slots become publish attempts (the Carousels rule, this type's queue and notes).
 * A slot more than AI_EVENTS_MISSED_AFTER_MINUTES past its time (publishing was off, the worker
 * was down) is cancelled instead of posting late: a Sunday-evening post on Monday is stale.
 */
export function releaseDueAiEvents(query: Query, opts: { requireApproval: boolean } = { requireApproval: true }): Promise<number> {
  return releaseDueFor(query, {
    vertical: AI_EVENTS_VERTICAL,
    requireApproval: opts.requireApproval,
    queue: (postId, trigger) => queueAiEventsPublish(query, postId, trigger),
    notApprovedNote: AI_EVENTS_NOT_APPROVED_NOTE,
    rejectedNote: AI_EVENTS_REJECTED_NOTE,
    missed: { afterMinutes: AI_EVENTS_MISSED_AFTER_MINUTES, note: AI_EVENTS_MISSED_NOTE },
  });
}
