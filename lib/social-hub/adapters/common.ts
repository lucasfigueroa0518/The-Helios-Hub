import type { UnslotReason } from '@/lib/content-type/state';
import { clockLabel, SERIES_NAME } from '@/lib/social-hub/slots/times';
import { parseSlotId } from '@/lib/social-hub/slots/types';
import { nyDateOf } from '@/lib/social-hub/time';
import type { FactorValue, HubMetrics, HubStatus, MetricSnapshot } from '@/lib/social-hub/types';

export function num(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function iso(value: unknown): string | null {
  if (value == null || value === '') return null;
  const at = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

export function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** `media_insights` column → hub metric. Same columns in reels, explainers and social. */
const INSIGHT_COLUMNS: Array<[string, keyof HubMetrics]> = [
  ['views', 'views'],
  ['reach', 'reach'],
  ['likes', 'likes'],
  ['comments', 'comments'],
  ['saved', 'saved'],
  ['shares', 'shares'],
  ['reposts', 'reposts'],
  ['total_interactions', 'totalInteractions'],
  ['avg_watch_time_ms', 'avgWatchTimeMs'],
  ['total_watch_time_ms', 'totalWatchTimeMs'],
  ['skip_rate', 'skipRate'],
  ['follows', 'follows'],
  ['profile_visits', 'profileVisits'],
];

export function insightMetrics(row: Record<string, unknown>): HubMetrics {
  const out: HubMetrics = {};
  for (const [column, key] of INSIGHT_COLUMNS) {
    if (column in row) out[key] = num(row[column]);
  }
  return out;
}

/** Daily snapshots per media id, oldest first; the newest is the post's latest totals (SH-10). */
export function historyByMedia(rows: ReadonlyArray<Record<string, unknown>>): Map<string, MetricSnapshot[]> {
  const out = new Map<string, MetricSnapshot[]>();
  for (const row of rows) {
    const mediaId = String(row.media_id);
    const list = out.get(mediaId) ?? [];
    list.push({ nyDate: String(row.ny_date).slice(0, 10), metrics: insightMetrics(row) });
    out.set(mediaId, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.nyDate.localeCompare(b.nyDate));
  return out;
}

export function latest(history: readonly MetricSnapshot[]): HubMetrics {
  return history.length ? history[history.length - 1]!.metrics : {};
}

/** publish_attempts.status → hub status. */
export function attemptStatus(status: string): HubStatus {
  if (status === 'published') return 'published';
  if (status === 'failed') return 'failed';
  return 'publishing';
}

/** posting_schedule.status → hub status (only rows with no attempt reach here). */
export function scheduleStatus(status: string): HubStatus {
  if (status === 'scheduled') return 'scheduled';
  if (status === 'publishing') return 'publishing';
  if (status === 'published') return 'published';
  if (status === 'failed') return 'failed';
  return 'cancelled';
}

export const CANCELLED_UNAPPROVED = 'Not approved before its slot';

/**
 * A cancel reason in words: the overnight code writes the reason into `error`. Only the sweep's "Nobody approved
 * this … before its slot" becomes CANCELLED_UNAPPROVED; any other reason (a person unscheduling it, a rejection)
 * shows as written, so a missed slot can be told from a pulled post.
 */
export function cancelNote(error: string | null): string {
  const note = text(error);
  if (!note) return 'Cancelled';
  return /^(nobody approved this |not approved before its slot)/i.test(note) ? CANCELLED_UNAPPROVED : note;
}

/**
 * Cancel notes that mean the booking's slot came and went without the post going out: the missed slots of
 * lib/content-type/unslot.ts `missedSlotSql`, and a slot that came due while its type was Paused. A person's
 * unschedule, a rejection, a delete or a hard publish is not one.
 */
// 'paused-passed' is lib/content-type/unslot.ts PAUSED_PASSED_REASON, written out: unslot.ts writes to the DB, and hub read
// code must never import a write module (tests/social-hub-scope.test.ts).
const MISSED_SLOT_NOTES: ReadonlySet<string> = new Set([CANCELLED_UNAPPROVED, 'slot-passed' satisfies UnslotReason, 'paused-passed']);

export function missedSlotNote(note: string | null | undefined): boolean {
  return note != null && MISSED_SLOT_NOTES.has(note);
}

/**
 * A booking's slot for people: a legacy window id by its type's label, a
 * free-time id (`t0675`, `t0510:morning_download`) by its clock time
 * ("11:15 AM", "Morning Download · 8:30 AM"), anything else as stored.
 */
export function slotText(id: string, legacy: Record<string, string> = {}): string {
  if (legacy[id]) return legacy[id]!;
  const parsed = parseSlotId(id);
  if (!parsed) return id;
  return parsed.series ? `${SERIES_NAME[parsed.series].one} · ${clockLabel(parsed.startMinute)}` : clockLabel(parsed.startMinute);
}

/** The slot factor (posts grouped by slot), labelled as slotText reads it. */
export function slotCategory(id: string | null | undefined, legacy: Record<string, string>): FactorValue {
  if (!id) return { kind: 'category', key: 'unknown', label: 'Outside a slot' };
  return { kind: 'category', key: id, label: slotText(id, legacy) };
}

export function category(key: string | null | undefined, labels: Record<string, string>, empty = 'Unknown'): FactorValue {
  if (!key) return { kind: 'category', key: 'unknown', label: empty };
  return { kind: 'category', key, label: labels[key] ?? key };
}

export function yesNo(value: boolean | null | undefined, yes: [string, string], no: [string, string]): FactorValue {
  if (value == null) return { kind: 'category', key: 'unknown', label: 'Unknown' };
  return value ? { kind: 'category', key: yes[0], label: yes[1] } : { kind: 'category', key: no[0], label: no[1] };
}

export function nyDateFor(...candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    const day = nyDateOf(candidate ?? null);
    if (day) return day;
  }
  return null;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}/;

/**
 * The New York day the board shows an item on (Bald-Eagle D4). Posted: the day it posted. Booked:
 * its slot's day. Unbooked: its target-date stamp (`target`, the 'YYYY-MM-DD' date a cushion type
 * made it FOR, read as a calendar date, never through a time zone), else the day it was made
 * (`madeAt`, an instant). A same-day type passes no `target` and gets the old nyDateFor order.
 */
export function boardDate(o: { postedAt?: string | null; publishAt?: string | null; target?: string | null; madeAt?: string | null }): string | null {
  const fixed = nyDateFor(o.postedAt, o.publishAt);
  if (fixed) return fixed;
  const target = typeof o.target === 'string' && DAY_KEY.test(o.target) ? o.target.slice(0, 10) : null;
  return target ?? nyDateFor(o.madeAt);
}

export function firstLine(value: string | null | undefined): string | null {
  return value?.split('\n').map((part) => part.trim()).find(Boolean) ?? null;
}
