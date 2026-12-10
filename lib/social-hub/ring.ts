import { poolFreshness, type PoolFreshness } from '@/lib/content-type/pool-rules';
import { nyDateOf } from '@/lib/social-hub/time';
import type { Vertical } from '@/lib/social-hub/types';
import { orderForNight, queueOrder, type NightQueue, type QueuedIdea } from '@/lib/social-hub/queue';
import type { IdeaAdjustment } from '@/lib/social-hub/views/moves';

/**
 * The slot ring (Tommy, 2026-11-28; planning/Social Hub/2026-11-28-slotting/plan.md S1–S6): ONE order decides what
 * fills a type's slots, on the pool page, today's slot cards and every night worker. Made posts that are not booked
 * or posted (approved or not) compete with unmade ideas; being made never wins a slot on its own.
 *
 *  - Evergreen (made ahead): every open idea and every unbooked made post competes, whatever its age (S4). A made post
 *    whose slot passed rejoins (S6).
 *  - Time-sensitive (made the day it posts): a made post competes only for the day it was made for; unmade ideas
 *    compete only while they entered the pool inside the type's freshness window (S5). Last Few Days keeps its reuse,
 *    so it has no window.
 *
 * Order: pins (in the order pinned), drags at their key, then score; equal scores put the made one first (it costs
 * nothing more). Pure, no server imports, so night workers, routes and the page all use it.
 */

/** Freshness window in New York calendar days for time-sensitive types (2: entered today or yesterday). None: no window. */
export const FRESH_DAYS: Readonly<Partial<Record<Vertical, number>>> = Object.freeze({ stories: 3, carousels: 2 }); // Morning Download: its pool's own 3-day refresh rule (lib/stories/pool.ts FRESH_MS, Tommy S11)

export type RingEntry = {
  id: string;
  score: number | null;
  /** Has a post or video made that is not booked or posted. */
  made: boolean;
  /** The New York date a made post was made for (its target day). A time-sensitive made post with none is read as
   *  made for the day it was made (callers pass that: premortem P1), never as "any day". */
  madeFor?: string | null;
  /** When the idea entered the pool (ISO); null when unknown. */
  enteredAt?: string | null;
};

export type RingRule = { freshness: PoolFreshness; windowDays: number | null };

/** A type's ring rule: its freshness tag (pool-rules.ts poolFreshness, TYPE_CONFIG) and, if time-sensitive, its window. */
export function ringRule(vertical: Vertical): RingRule {
  const freshness: PoolFreshness = poolFreshness(vertical);
  return { freshness, windowDays: freshness === 'time_sensitive' ? FRESH_DAYS[vertical] ?? null : null };
}

const dayGap = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/**
 * Whether an entry may compete for `day`'s slots. Evergreen: always. Time-sensitive: a made post only when it was
 * made for `day` (no day: out, premortem P1); an unmade idea only while it entered within the window (unknown entry: in).
 */
export function ringEligible(entry: RingEntry, rule: RingRule, day: string): boolean {
  if (rule.freshness === 'evergreen') return true;
  if (entry.made) return entry.madeFor === day;
  if (rule.windowDays == null) return true;
  const entered = nyDateOf(entry.enteredAt ?? null);
  if (!entered) return true;
  const age = dayGap(entered, day);
  return age < rule.windowDays;
}

/** Score best first; equal scores put the made one first; otherwise the given order. Stable. */
function byScoreMadeFirst<T>(list: readonly T[], scoreOf: (x: T) => number | null, madeOf: (x: T) => boolean): T[] {
  return list
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (scoreOf(b.x) ?? -Infinity) - (scoreOf(a.x) ?? -Infinity) || Number(madeOf(b.x)) - Number(madeOf(a.x)) || a.i - b.i)
    .map((e) => e.x);
}

/**
 * The ring for a page or a planner: eligible entries in the one order (pins, drags, score, made on ties), archived
 * ones gone. `moves` are the type's active idea_adjustments, oldest first.
 */
export function ringOrder<T extends RingEntry>(entries: readonly T[], moves: readonly IdeaAdjustment[], rule: RingRule, day: string, lead: readonly string[] = []): QueuedIdea<T>[] {
  const handled = handMoved(moves);
  return ringQueue(entries.filter((e) => handled.has(e.id) || ringEligible(e, rule, day)), moves, lead);
}

/** Ideas a person pinned or dragged (and has not archived): they skip the freshness filter (premortem P7). */
function handMoved(moves: readonly IdeaAdjustment[]): Set<string> {
  const archived = new Set(moves.filter((m) => m.kind === 'archive').map((m) => m.ideaId));
  return new Set(moves.filter((m) => (m.kind === 'pin' || m.kind === 'promote' || m.kind === 'place') && !archived.has(m.ideaId)).map((m) => m.ideaId));
}

/**
 * The ring's order with no day filter (the pool page lists every open idea in the same order the slots use). `lead`:
 * a type's standing teaching order (Explainers' syllabus, 2026-11-21), ahead of the scored ideas; pins and drags win.
 */
export function ringQueue<T extends RingEntry>(entries: readonly T[], moves: readonly IdeaAdjustment[], lead: readonly string[] = []): QueuedIdea<T>[] {
  return queueOrder(byScoreMadeFirst(entries, (e) => e.score, (e) => e.made), moves, lead);
}

/** A type's standing lead: ideas on a curriculum in teaching order (none for most types). */
export function curriculumLead(ideas: ReadonlyArray<{ id: string; curriculumRank?: number | null }>): string[] {
  return ideas.filter((i) => i.curriculumRank != null).sort((a, b) => a.curriculumRank! - b.curriculumRank!).map((i) => i.id);
}

/**
 * The ring for a night worker over its own list (ids in the worker's space, NightQueue from nightQueue/tonightMoves):
 * eligible entries, pins first, drags at their key, then score with made first on ties.
 */
export function ringForNight<T>(
  list: readonly T[],
  entryOf: (x: T) => RingEntry,
  night: NightQueue,
  rule: RingRule,
  day: string,
): T[] {
  // Pinned and dragged ideas skip the freshness filter (premortem P7).
  const eligible = list.filter((x) => night.pins.includes(entryOf(x).id) || night.placed.has(entryOf(x).id) || ringEligible(entryOf(x), rule, day));
  const sorted = byScoreMadeFirst(eligible, (x) => entryOf(x).score, (x) => entryOf(x).made);
  return orderForNight(sorted, (x) => entryOf(x).id, (x) => entryOf(x).score, night);
}

/**
 * The score of a made post or set that holds several ideas (a Stories set's questions, a Field Notes post's tips), on
 * the type's own scale: the mean of its known item scores; null when none is known (slotting 2026-11-29). A new post
 * the night would make is scored the same way over the items it would take, so made and unmade compare like for like.
 */
export function groupScore(scores: ReadonlyArray<number | null | undefined>): number | null {
  const known = scores.filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
}
