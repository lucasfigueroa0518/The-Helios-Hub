// lib/social-hub/slots/index.ts
import { zonedTime } from '@/lib/instagram/clock';
import { addCalendarDays } from '@/lib/instagram/window';
import { nyDateOf } from '@/lib/social-hub/time';
import { STORY_VERTICALS } from '@/lib/social-hub/story-types';
import type { Vertical } from '@/lib/social-hub/types';

import { bySlotTime } from './book';
import { loadSlots, readCaps, readSlotSource } from './load';
import type { FeedMode, ResolvedSlot, SlotQuery } from './types';

/**
 * The one question every scheduler and hub view asks (spec §5): which free-time
 * slots (start minutes, Stories by series) does a type have on these dates,
 * and how many of them are within the daily cap? Null while slot_source is
 * 'legacy': the caller then runs its own code exactly as before, so legacy
 * mode is today's code, not a copy of it. SELECT only.
 */

export type SlotPlan = { from: string; to: string; byDate: ReadonlyMap<string, ResolvedSlot[]> };

/** The schedulers look two weeks ahead (PLACEMENT_DAYS_AHEAD + 1). */
export const PLAN_DAYS = 14;

export async function slotPlan(q: SlotQuery, from: string, days = PLAN_DAYS): Promise<SlotPlan | null> {
  if ((await readSlotSource(q)) !== 'template') return null;
  const to = addCalendarDays(from, days - 1);
  return { from, to, byDate: await loadSlots(q, from, to) };
}

export function slotsOn(plan: SlotPlan, vertical: Vertical, nyDate: string): ResolvedSlot[] {
  return (plan.byDate.get(nyDate) ?? []).filter((s) => s.vertical === vertical);
}

/** Decision 7 (literal): a day with a Last Few Days slot is carousel-off, paused or not. */
export function isLfdDay(plan: SlotPlan, nyDate: string): boolean {
  return (plan.byDate.get(nyDate) ?? []).some((s) => s.vertical === 'last_few_days');
}

/** Template mode: whether the calendar has an AI Events slot on `nyDate` (the Sunday noon clock asks it, AE-08). */
export function isAiEventsDay(plan: SlotPlan, nyDate: string): boolean {
  return (plan.byDate.get(nyDate) ?? []).some((s) => s.vertical === 'ai_events');
}

/** Whether the calendar gives Field Notes a slot on this date. */
export function isFieldNotesDay(plan: SlotPlan, nyDate: string): boolean {
  return (plan.byDate.get(nyDate) ?? []).some((s) => s.vertical === 'field_notes');
}

/** Before the calendar: Text on Screen posts as trial reels, Explainers and AI Drama Reels to the main feed. */
export function legacyFeedMode(vertical: Vertical): FeedMode | null {
  return vertical === 'reels' ? 'trial' : vertical === 'explainers' || vertical === 'reel_ai_drama' ? 'main' : null;
}

/**
 * The feed mode an item posts with: its waiting or posting booking's, else
 * the type's old behavior (a force post with no slot, a booking from before
 * the column). Reel types only.
 */
export async function bookingFeedMode(q: SlotQuery, itemId: string | null, vertical: 'reels' | 'explainers' | 'reel_ai_drama', ideaRef: string | null = null): Promise<FeedMode> {
  try {
    const { rows } = await q(
      `SELECT feed_mode FROM social_hub.schedule
        WHERE vertical = $1 AND status IN ('scheduled', 'publishing') AND feed_mode IS NOT NULL
          AND (content_item_id = $2::uuid OR ($3::text IS NOT NULL AND idea_ref = $3::text))
        ORDER BY (status = 'publishing') DESC, publish_at LIMIT 1`,
      [vertical, itemId, ideaRef],
    );
    const mode = rows[0]?.feed_mode;
    if (mode === 'trial' || mode === 'main') return mode;
  } catch {
    // No feed_mode column yet: the old behavior.
  }
  return legacyFeedMode(vertical)!;
}

/**
 * A type's slots on a date split by the hidden daily cap: the first `cap` by
 * time are made, the rest are over. Each Stories-format type holds one series
 * (SS-1), so its cap is that series' cap.
 */
export function slotsWithinCap(plan: SlotPlan, vertical: Vertical, nyDate: string, cap: number): { made: ResolvedSlot[]; over: ResolvedSlot[] } {
  const all = slotsOn(plan, vertical, nyDate).sort(bySlotTime);
  return { made: all.slice(0, Math.max(0, cap)), over: all.slice(Math.max(0, cap)) };
}

/** A type's posts for a date in template mode (its slot count, capped); null while legacy, so the caller keeps posts_per_day. */
export async function quotaFromSlots(q: SlotQuery, vertical: Vertical, nyDate: string): Promise<number | null> {
  const plan = await slotPlan(q, nyDate, 1);
  if (!plan) return null;
  const caps = await readCaps(q);
  return slotsWithinCap(plan, vertical, nyDate, caps[vertical]).made.length;
}

/**
 * Whether `vertical` still has a calendar slot on `nyDate` that starts after `now` (template mode, within its cap). A
 * night that reopens a date (lib/social-hub/reopen.ts) makes it again only then: a day whose slots are all behind can't
 * use a remake. Legacy (no template): true when the date is after today, else false.
 */
export async function slotAheadOn(q: SlotQuery, vertical: Vertical, nyDate: string, now: Date): Promise<boolean> {
  const plan = await slotPlan(q, nyDate, 1);
  if (!plan) return nyDate > (nyDateOf(now) ?? nyDate);
  const caps = await readCaps(q);
  const [y, m, d] = nyDate.split('-').map(Number) as [number, number, number];
  return slotsWithinCap(plan, vertical, nyDate, caps[vertical]).made.some(
    (s) => zonedTime(y, m, d, Math.floor(s.startMinute / 60), s.startMinute % 60).getTime() > now.getTime(),
  );
}

/**
 * Template mode: every Stories-format type's slots on `nyDate` (Morning Download, Are you smarter than AI?,
 * Real or AI?; SS-1), each within its own type's cap; null while legacy (the series' own days stand). The
 * engine picks a series' slots by `series`: each slot keeps its own type in `vertical`.
 */
export async function storiesSlotsOn(q: SlotQuery, nyDate: string): Promise<ResolvedSlot[] | null> {
  const plan = await slotPlan(q, nyDate, 1);
  if (!plan) return null;
  const caps = await readCaps(q);
  return STORY_VERTICALS.flatMap((v) => slotsWithinCap(plan, v, nyDate, caps[v]).made).sort(bySlotTime);
}
