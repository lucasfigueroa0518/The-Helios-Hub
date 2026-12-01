import { groupProblems, type Problem } from '@/lib/social-hub/health/problems';
import type { Readiness } from '@/lib/social-hub/health/readiness';
import type { FailureEvent } from '@/lib/social-hub/health/types';
import { dayStreak, dayTone, EMPTY_SLOTS_FROM, emptySlotEvent, GONE_REASONS, sortEvents, type DayEvent, type DayTone } from '@/lib/social-hub/health/day/rules';
import { addDays } from '@/lib/social-hub/time';
import type { Vertical } from '@/lib/social-hub/types';
import { VERTICALS, verticalInfo } from '@/lib/social-hub/verticals';

/**
 * The Health page from day events (plan.md H5–H8): one row per type, one square per New York day, the hover card
 * a plain list of what happened, the headline what broke today. Pure.
 */

/** A calendar slot on a day: when it is (ISO) and whether the type planned no post for it. */
export type ExpectedSlot = { vertical: Vertical; day: string; at: string; label: string; planned: boolean };

export type DayBlock = { day: string; tone: DayTone; title: string; status: string; lines: Array<{ text: string; outcome: DayEvent['outcome'] }> };
export type DayRow = { id: Vertical; label: string; colorVar: string | null; blocks: DayBlock[]; status: DayTone; statusWord: string; sub: string };
export type DayHealthModel = {
  today: string;
  eyebrow: string;
  clean: boolean;
  headline: string;
  emphasis: string | null;
  lede: string[];
  chips: Array<{ id: string; text: string; bad?: boolean }>;
  rows: DayRow[];
  problems: Problem[];
  fixed: Problem[];
  readiness: Readiness[];
  windowDays: number;
};

const WORD: Record<DayTone, string> = { worked: 'Clean', failed: 'Missed', none: 'Nothing to do', live: 'In progress' };

export function daysEnding(day: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(day, i - (n - 1)));
}

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
/** "Sun Nov 29". */
export const cardDay = (day: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).formatToParts(noon(day)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.month} ${p.day}`;
};
const longDay = (day: string) => noon(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** A booking this close to another covers the same calendar slot. */
const SAME_SLOT_MS = 45 * 60_000;

/**
 * Drops a gone post's slot line (deleted or rejected in the hub) when another booking of the same type and day took
 * that slot (a remake, a person's replacement): the slot was filled, so the gone post is history, not a miss.
 */
export function dropReplaced(events: readonly DayEvent[]): DayEvent[] {
  const isGone = (e: DayEvent) => e.kind === 'slot' && GONE_REASONS.has(e.reason);
  return events.filter((e) => !isGone(e) || !events.some((o) =>
    o !== e && o.kind === 'slot' && !isGone(o) && o.vertical === e.vertical && o.day === e.day && Math.abs(Date.parse(o.at) - Date.parse(e.at)) <= SAME_SLOT_MS));
}

/**
 * Adds an empty-slot event for each calendar slot that no booking covers (from EMPTY_SLOTS_FROM, never after
 * today). A booking covers the nearest slot of its type within 45 minutes; the number of empties is never more
 * than slots minus bookings, so a booking a person moved still covers one.
 */
export function withEmptySlots(events: readonly DayEvent[], expected: readonly ExpectedSlot[], today: string, now: Date): DayEvent[] {
  const out = events.slice();
  const groups = new Map<string, ExpectedSlot[]>();
  for (const s of expected) {
    if (s.day < EMPTY_SLOTS_FROM || s.day > today) continue;
    const k = `${s.vertical}|${s.day}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
  }
  for (const [k, slots] of groups) {
    const bookings = events.filter((e) => e.kind === 'slot' && `${e.vertical}|${e.day}` === k).map((e) => Date.parse(e.at));
    const used = new Set<number>();
    const empty: ExpectedSlot[] = [];
    for (const s of slots.slice().sort((a, b) => a.at.localeCompare(b.at))) {
      const t = Date.parse(s.at);
      let best = -1;
      bookings.forEach((b, i) => {
        if (used.has(i) || Math.abs(b - t) > SAME_SLOT_MS) return;
        if (best < 0 || Math.abs(b - t) < Math.abs(bookings[best]! - t)) best = i;
      });
      if (best >= 0) used.add(best);
      else empty.push(s);
    }
    for (const s of empty.slice(0, Math.max(0, slots.length - bookings.length))) out.push(emptySlotEvent({ vertical: s.vertical, day: s.day, at: s.at, label: s.label, planned: s.planned }, now));
  }
  return out;
}

function block(v: Vertical, day: string, events: DayEvent[], isToday: boolean): DayBlock {
  const tone = dayTone(events, isToday);
  const lines = sortEvents(events).map((e) => ({ text: e.kind === 'run' ? `${clockOf(e.at)} ${e.text}` : e.text, outcome: e.outcome }));
  const status = tone === 'none' && !events.length ? 'Nothing scheduled' : WORD[tone];
  return { day, tone, title: `${verticalInfo(v).label} · ${cardDay(day)}${isToday ? ' (today)' : ''}`, status, lines };
}
const clockOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

const toFailure = (e: DayEvent): FailureEvent => ({ vertical: e.vertical, night: e.day, at: e.at, stage: e.stage, reason: e.reason, severity: 'failed', rawError: e.raw ?? undefined });

export function dayHealthModel(input: {
  events: readonly DayEvent[];
  expected: readonly ExpectedSlot[];
  readiness: Readiness[];
  now: Date;
  today: string;
  windowDays: 14 | 30;
  publisher: 'worked' | 'failed' | 'none';
}): DayHealthModel {
  const { today, now } = input;
  const days = daysEnding(today, input.windowDays);
  const all = withEmptySlots(dropReplaced(input.events), input.expected, today, now);
  const by = new Map<string, DayEvent[]>();
  for (const e of all) {
    const k = `${e.vertical}|${e.day}`;
    (by.get(k) ?? by.set(k, []).get(k)!).push(e);
  }

  const rows: DayRow[] = VERTICALS.map((info) => {
    const blocks = days.map((d) => block(info.id, d, by.get(`${info.id}|${d}`) ?? [], d === today));
    const tones = blocks.map((b) => b.tone);
    const streak = dayStreak(tones);
    const status = tones.at(-1) ?? 'none';
    const counted = tones.filter((t) => t === 'worked' || t === 'failed');
    return {
      id: info.id, label: info.label, colorVar: info.colorVar, blocks, status, statusWord: WORD[status],
      sub: streak >= 2 ? `🔥 ${streak} clean days in a row` : counted.length ? `${counted.filter((t) => t === 'worked').length} of ${counted.length} days clean` : status === 'live' ? 'First day with work' : 'No work in this window',
    };
  });

  // Problems use the visible window, newest day = today.
  const grouped = groupProblems(all.filter((e) => e.outcome === 'failed' && days.includes(e.day)).map(toFailure), days);
  const problems = grouped.filter((p) => p.state === 'open');
  const fixed = grouped.filter((p) => p.state !== 'open');

  const todayRows = rows.map((r) => ({ r, b: r.blocks.at(-1)! }));
  const broken = todayRows.filter((x) => x.b.tone === 'failed');
  const live = todayRows.filter((x) => x.b.tone === 'live');
  const clean = broken.length === 0;
  const headline = !clean ? "Today isn't clean." : live.length ? 'Today is clean so far.' : todayRows.some((x) => x.b.tone === 'worked') ? 'Today is clean ✓' : 'Nothing was scheduled today.';
  const emphasis = broken.length ? `${listOf(broken.map((x) => x.r.label))} missed.` : null;
  const lede = broken.length
    ? broken.map((x) => `${x.r.label}: ${sortEvents((by.get(`${x.r.id}|${today}`) ?? []).filter((e) => e.outcome === 'failed')).map((e) => e.text).join('; ')}.`)
    : live.length
      ? [`Still to come: ${listOf(live.map((x) => x.r.label))}. Everything that has happened so far worked.`]
      : [];

  const chips: DayHealthModel['chips'] = [];
  const top = rows.map((r) => ({ r, s: dayStreak(r.blocks.map((b) => b.tone)) })).sort((a, b) => b.s - a.s)[0];
  if (top && top.s >= 2) chips.push({ id: 'streak', text: `🔥 ${top.r.label}: ${top.s} clean days in a row` });
  if (input.publisher === 'failed') chips.push({ id: 'publisher', text: 'Publisher has stopped: nothing can post', bad: true });
  else if (input.publisher === 'worked') chips.push({ id: 'publisher', text: 'Publisher is running' });

  return {
    today, eyebrow: `Live · ${longDay(today)} · updated ${clockOf(now.toISOString())}`, clean, headline, emphasis, lede, chips,
    rows, problems, fixed, readiness: input.readiness, windowDays: input.windowDays,
  };
}

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}
