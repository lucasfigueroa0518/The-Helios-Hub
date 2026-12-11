// lib/social-hub/slots/times.ts
import { maxCapFor } from '@/lib/content-type/caps';
import { SOCIAL_TIMEZONE, zoneOffsetMinutes } from '@/lib/instagram/clock';
import { isStoryVertical } from '@/lib/social-hub/story-types';
import type { Vertical } from '@/lib/social-hub/types';

import type { FeedMode, ResolvedSlot, StorySeries } from './types';

/**
 * Free-time constants and helpers for the week board
 * (docs/superpowers/specs/2026-10-20-calendar-week-board-redesign.md). All
 * minutes are minutes of the New York day. Pure: no DB, no clock.
 */

/** Board grid, magnetic snap reach, posting drift after the slot time, gap between feed posts. */
export const GRID = 15;
export const MAGNET = 20;
export const DRIFT = 15;
export const FEED_GAP = 30;

/** The timeline runs 8 AM–9 PM; the last start is 8:45 PM so drift still posts by 9 PM. */
export const DAY_START = 8 * 60;
export const DAY_END = 21 * 60;
export const LAST_START = DAY_END - DRIFT;

/** Each type's usual windows: hint bands while dragging, and the magnet's starts. */
export const USUAL: Record<Vertical, ReadonlyArray<{ start: number; end: number; name: string }>> = {
  reels: [
    { start: 525, end: 600, name: 'Morning' },
    { start: 675, end: 750, name: 'Midday' },
    { start: 1080, end: 1260, name: 'Evening' },
  ],
  explainers: [
    { start: 780, end: 870, name: 'Afternoon' },
    { start: 930, end: 1020, name: 'Late afternoon' },
  ],
  carousels: [],
  last_few_days: [{ start: 540, end: 600, name: 'Morning' }],
  stories: [{ start: 510, end: 600, name: 'Morning' }],
  ai_trivia: [{ start: 510, end: 600, name: 'Morning' }],
  real_or_ai: [{ start: 510, end: 600, name: 'Morning' }],
  ai_events: [
    { start: 1080, end: 1140, name: 'Evening' },
    { start: 1140, end: 1200, name: 'Night' },
  ],
  field_notes: [{ start: 870, end: 930, name: 'Afternoon' }],
  reel_ai_drama: [{ start: 1170, end: 1245, name: 'Evening' }],
  wild_card: [{ start: 690, end: 780, name: 'Midday' }],
};

/** Default slot times per type (the seed). LFD runs on its days (Tue/Fri), AI Events on Sunday at 6 and 7 PM (Miami, then Boston; AE-29), Field Notes at 2:30 PM on Tuesday and Friday (1-2 a week), each Stories-format type (SS-1) at 8:30 AM on its days. */
export const DEFAULT_TIMES: Record<Vertical, readonly number[]> = {
  reels: [525, 675, 1080],
  explainers: [780, 930],
  carousels: [],
  last_few_days: [540],
  stories: [510],
  ai_trivia: [510],
  real_or_ai: [510],
  ai_events: [1080, 1140],
  field_notes: [870],
  // AI Drama Reels at 8:00 PM (lib/reel-ai-drama/hub.ts DRAMA_WINDOWS). Not seeded: opt-in on the week board.
  reel_ai_drama: [1200],
  // Wild Card at 12:00 PM. Not seeded: Lucas sets its weekly slots on the week board (hub-wiring decision 1).
  wild_card: [720],
};

/**
 * The most slots a day each type may have: its fixed maximum (lib/content-type/config.ts maxCap). The calendar's
 * slots are the count the night makes (settings standard D20); this only bounds how many times the Calendar lets
 * a person set, so there is no separate daily limit to set. Each Stories-format type has its own (SS-1).
 */
export const DEFAULT_CAPS: Record<Vertical, number> = {
  reels: maxCapFor('reels'), explainers: maxCapFor('explainers'), carousels: maxCapFor('carousels'), last_few_days: maxCapFor('last_few_days'),
  stories: maxCapFor('stories'), ai_trivia: maxCapFor('ai_trivia'), real_or_ai: maxCapFor('real_or_ai'), ai_events: maxCapFor('ai_events'),
  field_notes: maxCapFor('field_notes'), reel_ai_drama: maxCapFor('reel_ai_drama'), wild_card: maxCapFor('wild_card'),
};

/** When each type's run makes the day's posts (overnight; AI Events at Sunday 9:30 AM, AE-08; Field Notes at 2 AM on its days). */
export const RUN_HOUR_LABEL: Record<Vertical, string> = { reels: '1 AM', explainers: '2 AM', carousels: '3 AM', last_few_days: '3 AM', stories: '4 AM', ai_trivia: '4 AM', real_or_ai: '4 AM', ai_events: '9:30 AM', field_notes: '2 AM', reel_ai_drama: '12 AM', wild_card: '1 AM' };

/** Default Trial / Main feed for a new slot of a type (reels Trial, Explainers Main, the rest none). */
export const DEFAULT_FEED_MODE: Record<Vertical, FeedMode | null> = { reels: 'trial', explainers: 'main', carousels: null, last_few_days: null, stories: null, ai_trivia: null, real_or_ai: null, ai_events: null, field_notes: null, reel_ai_drama: 'main', wild_card: null };

/** Names for board copy ("{Day} has {n} {Type}s…", "{Type}s can post at most {cap} a day"). */
export const TYPE_NAME: Record<Vertical, { one: string; many: string }> = {
  reels: { one: 'Text on Screen', many: 'Text on Screen reels' },
  explainers: { one: 'Explainer', many: 'Explainers' },
  carousels: { one: 'Carousel', many: 'Carousels' },
  last_few_days: { one: 'Last Few Days', many: 'Last Few Days posts' },
  ai_events: { one: 'AI Events', many: 'AI Events posts' },
  field_notes: { one: 'Field Notes', many: 'Field Notes posts' },
  stories: { one: 'Morning Download', many: 'Morning Downloads' },
  ai_trivia: { one: 'Are you smarter than AI?', many: 'Are you smarter than AI? sets' },
  real_or_ai: { one: 'Real or AI?', many: 'Real or AI? sets' },
  reel_ai_drama: { one: 'AI Drama reel', many: 'AI Drama reels' },
  wild_card: { one: 'Wild Card post', many: 'Wild Card posts' },
};

export const SERIES_NAME: Record<StorySeries, { one: string; many: string }> = {
  morning_download: { one: 'Morning Download', many: 'Morning Downloads' },
  ai_trivia: { one: 'Are you smarter than AI?', many: 'Are you smarter than AI? sets' },
  real_or_ai: { one: 'Real or AI?', many: 'Real or AI? sets' },
};

/** "8:45 AM" for a minute of the day. */
export function clockLabel(m: number): string {
  const h = Math.floor(m / 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

const clamp = (m: number) => Math.min(LAST_START, Math.max(DAY_START, m));

/**
 * Snap a raw minute to the board: round to the 15-minute grid; take a usual
 * start within MAGNET minutes when the raw value is within 7 minutes of it
 * or the grid value equals it; otherwise keep the grid value. Every
 * 15-minute mark stays reachable. Clamped to the timeline.
 */
export function snapMinute(raw: number, vertical: Vertical): { minute: number; snappedTo: string | null } {
  const grid = clamp(Math.round(raw / GRID) * GRID);
  for (const w of USUAL[vertical]) {
    const d = Math.abs(raw - w.start);
    if (d <= MAGNET && (d <= 7 || grid === w.start)) return { minute: w.start, snappedTo: w.name };
  }
  return { minute: grid, snappedTo: null };
}

/** Whether a start minute sits inside one of the type's usual windows (end exclusive). A type with none (Carousels, opt-in) has no "outside". */
export function isUsual(vertical: Vertical, minute: number): boolean {
  if (USUAL[vertical].length === 0) return true;
  return USUAL[vertical].some((w) => minute >= w.start && minute < w.end);
}

/** The usual start closest to a minute (ties go earlier). */
export function nearestUsualStart(vertical: Vertical, minute: number): number {
  if (USUAL[vertical].length === 0) return minute;
  let best = USUAL[vertical][0]!.start;
  for (const w of USUAL[vertical]) if (Math.abs(w.start - minute) < Math.abs(best - minute)) best = w.start;
  return best;
}

/** The first 15-minute mark strictly after now: a slot at now has already started. */
export function nextOpenMinute(nowMinute: number): number {
  return (Math.floor(nowMinute / GRID) + 1) * GRID;
}

/** Feed posts keep 30 minutes apart: Main-feed reels, Carousels, LFD, AI Events. Stories-format types (SS-1) and Trial reels are exempt. */
export function isFeedSlot(s: Pick<ResolvedSlot, 'vertical' | 'feedMode'>): boolean {
  if (isStoryVertical(s.vertical)) return false;
  if (s.vertical === 'reels' || s.vertical === 'explainers') return s.feedMode === 'main';
  return true;
}

/** Minute of the New York day (wall clock) of an instant; a DST day's minutes skip or repeat the changed hour. */
export function nyMinuteOf(at: Date): number {
  const local = new Date(at.getTime() + zoneOffsetMinutes(at, SOCIAL_TIMEZONE) * 60_000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}
