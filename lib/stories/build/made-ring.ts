/**
 * Made sets compete in their series' ring (planning/Social Hub/2026-11-29-slotting CONTRACT.md R3, gap G3).
 *
 * Evergreen series only (EVERGREEN_SERIES: AI Trivia, Real or AI?). Before the night makes a new set for a day, every
 * unbooked made set of the series is compared with the set the night would make:
 *  - eligible: its own day has passed (a set whose day is still ahead keeps it and books there as before), it is not
 *    rejected, failed or skipped, not held in Made (unslottedSetIds, which reads unslottedSql with rejoin), and either
 *    approved, or built within UNAPPROVED_MADE_DAYS with at most REJOIN_MAX_UNAPPROVED passes;
 *  - score: groupScore over its items' pool scores (its historyKeys in stories.pool); the new set is scored the same
 *    way over the items it would take (the head of the series' ring-ordered list); ties go to the made set (ringForNight).
 * A made winner moves onto the day and slot (moveMadeSet), never rebuilt; the new set is skipped. Morning Download is
 * time-sensitive: its made set competes only for its own day, so it never comes here.
 */
import { REJOIN_MAX_UNAPPROVED, UNAPPROVED_MADE_DAYS } from '@/lib/content-type/unslot';
import { EMPTY_NIGHT } from '@/lib/social-hub/queue';
import { groupScore, ringForNight, ringRule, type RingEntry } from '@/lib/social-hub/ring';
import { verticalOfSeries } from '@/lib/social-hub/story-types';
import type { OpenPool, PoolMeta } from '@/lib/stories/pool';
import type { Queryable } from '@/lib/stories/db';
import type { Series } from '@/lib/stories/render/types';
import { SLOT_MINUTE_SQL } from '@/lib/stories/repository';
import { ROA_ROUNDS } from '@/lib/stories/roa/types';
import { EVERGREEN_SERIES, unslottedSetIds } from '@/lib/stories/unslot';

import { triviaOrder } from './ai-trivia';

export type MadeSet = {
  id: string;
  status: 'approved' | 'ready';
  nyDate: string;
  slotMinute: number | null;
  score: number | null;
  /** Unapproved: the passes it has had, this one included. Approved: 0 (it competes at any age, S4). */
  passes: number;
};

/** Whether a series' night sets go through the made-set ring (evergreen only). */
export const madeSetsCompete = (series: Series) => EVERGREEN_SERIES.includes(series);

/** How many pool items a new set of the series takes (AI Trivia one question, Real or AI? ROA_ROUNDS images). */
const ITEMS_PER_SET: Partial<Record<Series, number>> = { ai_trivia: 1, real_or_ai: ROA_ROUNDS };

const DAY_MS = 86_400_000;

/**
 * The series' made sets that may compete for a day (see the header), oldest day first, each with its score. `today` is
 * the run's New York date: only sets whose day is before it come in.
 */
export async function madeCandidates(db: Queryable, series: Series, today: string, now: Date): Promise<MadeSet[]> {
  type Row = { id: string; status: 'approved' | 'ready'; ny_date: string; slot_minute: number | null; payload: Record<string, unknown> | null; made_at: string };
  const { rows } = await db.query<Row>(
    `SELECT id::text AS id, status, to_char(ny_date, 'YYYY-MM-DD') AS ny_date, ${SLOT_MINUTE_SQL} AS slot_minute, payload,
            coalesce(built_at, created_at)::text AS made_at
       FROM stories.sets
      WHERE series = $1 AND status IN ('approved', 'ready') AND ny_date < $2::date
      ORDER BY ny_date, created_at`,
    [series, today],
  );
  const fresh = (r: Row) => {
    const passes = Number((r.payload as { rejoinPasses?: unknown } | null)?.rejoinPasses ?? 0) + 1;
    if (r.status === 'approved') return { r, passes: 0 };
    if (Date.parse(r.made_at) < now.getTime() - UNAPPROVED_MADE_DAYS * DAY_MS) return null;
    if (passes > REJOIN_MAX_UNAPPROVED) return null;
    return { r, passes };
  };
  const open = rows.map(fresh).filter((x): x is { r: Row; passes: number } => x !== null);
  if (!open.length) return [];
  const held = await unslottedSetIds(db, open.map((x) => x.r.id));
  const live = open.filter((x) => !held.has(x.r.id));
  const scores = await itemScores(db, series, live.flatMap((x) => historyKeysOf(x.r.payload)));
  return live.map(({ r, passes }) => {
    const keys = historyKeysOf(r.payload);
    const known = keys.map((k) => scores.get(k)).filter((s): s is number => typeof s === 'number');
    const own = (r.payload as { trivia?: { scores?: { score?: unknown } } } | null)?.trivia?.scores?.score;
    const score = known.length ? groupScore(known) : groupScore([typeof own === 'number' ? own : null]);
    return { id: r.id, status: r.status, nyDate: r.ny_date, slotMinute: r.slot_minute == null ? null : Number(r.slot_minute), score, passes };
  });
}

const historyKeysOf = (payload: Record<string, unknown> | null): string[] => {
  const keys = (payload as { historyKeys?: unknown } | null)?.historyKeys;
  return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : [];
};

/** The pool score of each key (used rows included: a made set's items are marked used). */
async function itemScores(db: Queryable, series: Series, keys: readonly string[]): Promise<Map<string, number>> {
  if (!keys.length) return new Map();
  const { rows } = await db.query<{ key: string; score: string | number | null }>(
    `SELECT key, score FROM stories.pool WHERE series = $1 AND key = ANY($2::text[])`,
    [series, [...new Set(keys)]],
  );
  return new Map(rows.filter((r) => r.score != null).map((r) => [r.key, Number(r.score)]));
}

/**
 * The pool items the set the night would make takes: the head of the series' list in its builder's order (AI Trivia:
 * pins, served, then the rest, R4; Real or AI?: the ring's order). Empty when the pool has nothing to offer (or its meta
 * is not parallel to the list).
 */
export function newSetItems(series: Series, pool: OpenPool | null, served: ReadonlySet<string> = new Set()): PoolMeta[] {
  if (!pool?.meta) return [];
  const n = ITEMS_PER_SET[series] ?? 1;
  const pairs = (list: readonly unknown[] | undefined, meta: readonly PoolMeta[] | undefined): PoolMeta[] =>
    list && meta && meta.length === list.length ? [...meta] : [];
  if (series === 'ai_trivia') {
    const { pinned, unpinned } = triviaOrder(pairs(pool.trivia, pool.meta.trivia), (m) => m.key, pool.pins ?? [], served);
    return [...pinned, ...unpinned].slice(0, n);
  }
  if (series === 'real_or_ai') return pairs(pool.roa, pool.meta.roa).slice(0, n);
  return [];
}

/** The new set's score: groupScore over the items it would take (newSetItems); null when it would take none. */
export function newSetScore(series: Series, pool: OpenPool | null, served: ReadonlySet<string> = new Set()): number | null {
  return groupScore(newSetItems(series, pool, served).map((m) => m.score));
}

/** Whether the new set would take an item a person pinned: then it leads the ring, as a pin does (R3 with P7). */
export function newSetPinned(series: Series, pool: OpenPool | null, served: ReadonlySet<string> = new Set()): boolean {
  const pins = new Set(pool?.pins ?? []);
  return newSetItems(series, pool, served).some((m) => pins.has(m.key));
}

/** The id the night's new set goes by in the ring (never a set id). */
const NEW_SET = '(new set)';

/**
 * The ring's winner for a day between the made sets and the set the night would make: the made set that wins, or null
 * when the new set does (or there is no made set). `newScore` undefined: the new set cannot be made (its spend cap was
 * reached), so any eligible made set takes the day (R2). Ties go to the made set. `newPinned`: the new set holds a
 * person's pin, so it is passed to the ring as a pin and leads whatever the scores (pins win, as on every other type).
 */
export function madeWinner(series: Series, day: string, made: readonly MadeSet[], newScore: number | null | undefined, newPinned = false): MadeSet | null {
  if (!made.length) return null;
  type E = { entry: RingEntry; set: MadeSet | null };
  const list: E[] = [
    ...(newScore === undefined ? [] : [{ entry: { id: NEW_SET, score: newScore, made: false }, set: null }]),
    ...made.map((m) => ({ entry: { id: m.id, score: m.score, made: true, madeFor: m.nyDate }, set: m })),
  ];
  const [first] = ringForNight(list, (e) => e.entry, newPinned && newScore !== undefined ? { ...EMPTY_NIGHT, pins: [NEW_SET] } : EMPTY_NIGHT, ringRule(verticalOfSeries(series)), day);
  return first?.set ?? null;
}
