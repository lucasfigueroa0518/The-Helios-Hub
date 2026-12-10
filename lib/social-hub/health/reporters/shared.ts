import type { PostingState } from '@/lib/content-type/posting';
import type { HubQuery } from '@/lib/social-hub/db';
import { reasonFor } from '@/lib/social-hub/health/reasons';
import { cycleBounds, weekdayIndex } from '@/lib/social-hub/health/time';
import type { FailureEvent, FunnelStep, NightReport } from '@/lib/social-hub/health/types';
import { fillDates, leadDaysFor } from '@/lib/social-hub/lead';
import { itemGoneSql } from '@/lib/social-hub/reopen';
import type { StorySeries } from '@/lib/social-hub/slots/types';
import { addDays } from '@/lib/social-hub/time';
import type { Vertical } from '@/lib/social-hub/types';

export type ReportContext = { night: string; posting: PostingState; now: Date };
export type Reporter = (q: HubQuery, ctx: ReportContext) => Promise<NightReport>;

/**
 * The date a night's run fills for a type (Bald-Eagle D4, lib/social-hub/lead.ts): the night itself for a
 * same-day type, night + 2 for a type made ahead (each Stories-format type by its own lead, SS-1). The run day stays `night` for what
 * ran; the quota and the bookings it is measured against are the target date's.
 */
export function quotaDay(night: string, vertical: Vertical, series?: StorySeries | null): string {
  return addDays(night, leadDaysFor(vertical, series));
}

/** Types whose night fills only the earliest empty date of its window: one post a night (Field Notes, the made-ahead Stories). */
const ONE_DATE_A_NIGHT: ReadonlySet<Vertical> = new Set<Vertical>(['field_notes', 'ai_trivia', 'real_or_ai']);

/**
 * The dates a night owes posts on, for every type alike. A made-ahead night fills the empty dates of night..night+lead
 * (a slot added late, or a post archived, leaves an earlier date empty, and the night fills it: the catch-up), not only
 * night+lead. So the night is measured against the dates it actually filled (`filled`, from its runs, renders and
 * bookings; outside the window ignored), plus its steady date night+lead, which it always owes. A one-post-a-night type
 * owes only the date it filled (its earliest), else the steady date. A same-day type: the night itself, as before.
 */
export function nightDates(vertical: Vertical, night: string, filled: Iterable<string | null | undefined> = [], series?: StorySeries | null): string[] {
  const steady = quotaDay(night, vertical, series);
  const window = new Set(fillDates(night, leadDaysFor(vertical, series)));
  const found = [...new Set([...filled].map((d) => d?.slice(0, 10)).filter((d): d is string => !!d && window.has(d)))].sort();
  if (ONE_DATE_A_NIGHT.has(vertical)) return found.length ? [found[0]!] : [steady];
  return [...new Set([...found, steady])].sort();
}

export function quotaFor(posting: PostingState, night: string, slotDay?: string): number {
  if (posting.type === 'ai_events' || posting.type === 'field_notes') {
    // AI Events' Sunday 5:30 AM run falls inside night N (since 2026-12-06; at 9:30 AM it fell in the next night's
    // cycle) and makes that day's posts: night N asks about N's slot (or weekday). Field Notes runs at 2 AM inside night N and (lead 2) makes N+2's post: night N asks
    // about N+2 (the steady state; the cutover night's extra N+1 post is not counted as owed).
    // AI Events owes one post per city (AE-29): its day's slots, at most Miami and Boston (2); both on a legacy day.
    const perDay = posting.type === 'ai_events' ? 2 : 1;
    // `slotDay`: the date the night's run actually filled (Field Notes: the run's target, which is the earliest empty
    // Field Notes day in night..night+2, not always night+2).
    const sunday = posting.type === 'field_notes' ? slotDay ?? quotaDay(night, 'field_notes') : night;
    const slot = posting.nights?.find((d) => d.nyDate === sunday) ?? posting.schedule?.find((d) => d.nyDate === sunday);
    if (slot) return Math.min(Math.min(slot.count, perDay), posting.cap ?? Number.POSITIVE_INFINITY);
    return posting.days?.includes(weekdayIndex(sunday)) ? perDay : 0;
  }
  // Template mode: the slots of the date the night fills (quotaDay: the night itself, or 2 days on for a type
  // made ahead; the recent nights, else this week's; perDay is today's count), never more than the daily limit
  // (a Stories-format type on its own target date), as the overnight runs make them.
  const slotsOn = (day: string) => posting.nights?.find((d) => d.nyDate === day) ?? posting.schedule?.find((d) => d.nyDate === day);
  const cap = posting.cap ?? Number.POSITIVE_INFINITY;
  // SS-1/SS-24: a Stories-format type is days-based like the others (PostingState.series is always null now).
  // `slotDay`: the date the night's run actually filled, when it says (a Stories-format type fills the earliest empty
  // date of night..night+lead, not always night+lead).
  const day = slotDay ?? quotaDay(night, posting.type as Vertical);
  const slots = slotsOn(day);
  if (slots) {
    if (posting.type === 'last_few_days') return Math.min(slots.count > 0 ? 1 : 0, cap);
    return Math.min(slots.count, cap);
  }
  // Last Few Days: one post on each of its days (spec §7.4).
  if (posting.days) return posting.days.includes(weekdayIndex(day)) ? 1 : 0;
  return posting.perDay ?? 0;
}

export function funnelFrom(start: number, drops: ReadonlyArray<[string, number]>): FunnelStep[] {
  let current = start;
  return drops.map(([stage, n]) => {
    const step = { stage, in: current, out: Math.max(0, current - Math.max(0, n)) };
    current = step.out;
    return step;
  });
}

export function emptyReport(vertical: Vertical, night: string): NightReport {
  return {
    vertical, night, due: false, ran: false, target: 0, made: 0, needed: 0, ready: 0,
    scheduledYesterday: 0, postedYesterday: 0, retriedOk: 0, funnel: [], failures: [], spendUsd: 0,
    unknownCostCalls: 0, feedsStale: [], nearCap: false, reportError: null,
  };
}

export type Publishing = {
  scheduledYesterday: number;
  postedYesterday: number;
  retriedOk: number;
  failures: FailureEvent[];
  placedToday: number;
  filledAutoToday: number;
  /** The dates the night owes posts on (nightDates); placedToday and filledAutoToday count bookings on all of them. */
  dates?: string[];
};

type SlotRow = { id: string; status: string; error: string | null; publish_at: string; content_item_id: string | null; failed_attempts: number; last_error: string | null };

/**
 * What was posted yesterday (night − 1, the run day's neighbor, whatever the lead) and what is already booked on the
 * dates the night owes (nightDates). `filled`: dates the reporter knows the night filled (its runs' or renders'
 * dates); a made-ahead type adds the dates of the auto bookings the night itself made, so a catch-up is found for
 * every type the same way.
 */
export async function publishingFor(q: HubQuery, vertical: Vertical, night: string, filled: readonly (string | null | undefined)[] = []): Promise<Publishing> {
  const booked: string[] = [];
  if (leadDaysFor(vertical) > 0) {
    const { start, end } = cycleBounds(night);
    const { rows } = await q<{ d: string }>(
      `SELECT DISTINCT ny_date::text AS d FROM social_hub.schedule
        WHERE vertical = $1 AND source = 'auto' AND status <> 'cancelled' AND created_at >= $2 AND created_at < $3`,
      [vertical, start.toISOString(), end.toISOString()],
    );
    booked.push(...rows.map((r) => r.d));
  }
  const dates = nightDates(vertical, night, [...filled, ...booked]);
  const yesterday = addDays(night, -1);
  const { rows } = await q<SlotRow>(
    `SELECT s.id::text, s.status, s.error, s.publish_at::text, s.content_item_id::text,
            (SELECT count(*) FROM social_hub.publish_attempts a WHERE a.content_item_id = s.content_item_id AND a.status = 'failed')::int AS failed_attempts,
            (SELECT a.error FROM social_hub.publish_attempts a
              WHERE a.content_item_id = s.content_item_id AND a.status = 'failed'
              ORDER BY a.requested_at DESC LIMIT 1) AS last_error
       FROM social_hub.schedule s
      WHERE s.vertical = $1 AND s.ny_date = $2::date AND s.status <> 'cancelled'`,
    [vertical, yesterday],
  );
  const failures: FailureEvent[] = [];
  let posted = 0;
  let retriedOk = 0;
  for (const r of rows) {
    const item = r.content_item_id ? { kind: 'post', id: r.content_item_id, label: `${yesterday} post` } : undefined;
    if (r.status === 'published') {
      posted++;
      if (r.failed_attempts > 0) {
        retriedOk++;
        failures.push({ vertical, night, at: new Date(r.publish_at).toISOString(), stage: 'publish', reason: reasonFor('publish', r.last_error), severity: 'healed', rawError: r.last_error ?? undefined, item });
      }
    } else if (r.status === 'failed') {
      const raw = r.error ?? r.last_error;
      failures.push({ vertical, night, at: new Date(r.publish_at).toISOString(), stage: 'publish', reason: reasonFor('publish', raw), severity: 'failed', rawError: raw ?? undefined, item });
    }
  }
  const today = await q<{ source: string; n: number }>(
    `SELECT source, count(*)::int AS n FROM social_hub.schedule
      WHERE vertical = $1 AND ny_date = ANY($2::date[]) AND status <> 'cancelled' GROUP BY source`,
    [vertical, dates],
  );
  const count = (source: string) => today.rows.find((r) => r.source === source)?.n ?? 0;
  return { scheduledYesterday: rows.length, postedYesterday: posted, retriedOk, failures, placedToday: count('user'), filledAutoToday: count('auto'), dates };
}

/**
 * The native refs (of `verticals`) whose spine item is gone: deleted in the hub or rejected by a person
 * (lib/social-hub/reopen.ts itemGoneSql). A gone post is not made and covers no slot. `q` reads social_hub.
 */
export async function goneRefs(q: HubQuery, verticals: string | readonly string[], refs: readonly string[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  const { rows } = await q<{ ref: string }>(
    `SELECT r AS ref FROM unnest($1::text[]) AS r WHERE ${itemGoneSql(verticals, 'r')}`,
    [refs],
  );
  return new Set(rows.map((x) => x.ref));
}

/** One warning per gone post, so the hover says why made fell short. */
export function goneFailures(vertical: Vertical, night: string, items: ReadonlyArray<{ id: string; at: string; label: string; kind: string }>): FailureEvent[] {
  return items.map((i) => ({
    vertical, night, at: new Date(i.at).toISOString(), stage: 'review', reason: 'gone_in_hub', severity: 'warning' as const,
    rawError: 'deleted or rejected in the Social Hub; it no longer counts as made', item: { kind: i.kind, id: i.id, label: i.label },
  }));
}

/**
 * Fills target/needed/ready/posted from the quota and publishing reads. `covered`: how many of the night's posts can
 * still go out (alive, and approved or still in time for approval); default `made`.
 */
export function withPublishing(r: NightReport, posting: PostingState, p: Publishing, quotaDates?: string | readonly string[], covered?: number): NightReport {
  // The night owes the slots of every date it filled (nightDates), not only night+lead.
  const dates = typeof quotaDates === 'string' ? [quotaDates] : quotaDates ?? p.dates;
  const quota = dates?.length ? dates.reduce((n, d) => n + quotaFor(posting, r.night, d), 0) : quotaFor(posting, r.night);
  // Due follows the GENERATE switch, not `live` (live only gates publishing).
  // `generate === null` (Stories) means each series carries its own switch,
  // which quotaFor already applies. A run that actually happened is always due,
  // so a crash on a night generation was meant to be off still shows.
  const due = (posting.generate !== false && quota > 0) || r.ran;
  return {
    ...r,
    due,
    needed: quota,
    target: Math.max(0, quota - p.placedToday),
    ready: p.placedToday + Math.max(p.filledAutoToday, covered ?? r.made),
    scheduledYesterday: p.scheduledYesterday,
    postedYesterday: p.postedYesterday,
    retriedOk: p.retriedOk + r.retriedOk,
    failures: [...r.failures, ...p.failures],
  };
}
