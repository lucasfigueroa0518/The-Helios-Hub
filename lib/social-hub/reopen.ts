/**
 * Reopen a date whose made post was archived (Lucas, 2026-11-30: "we will archive a reel if it's bad. That doesn't
 * mean we want to miss a day of posting").
 *
 * A night run fills a date once: its run row (`explainers.idea_cycles`, `reel_ai_drama.nights`, keyed by the date it
 * fills) stays `ok`, and later nights pass the date over. When everything that night made or placed for the date is
 * gone (archived or deleted in the hub, or its render failed), nothing is left to post, so the next night makes the
 * date again: the old row is marked superseded (it stays `ok`, so the health history of the night it ran is unchanged)
 * and a new run row takes the date. A night that made nothing for the date, or whose post is still alive (in flight,
 * made and waiting, booked), keeps the date closed as before. The date's spend caps still bound the remake.
 *
 * Gone, on the spine: the item is deleted (`content_items.deleted_at`, the hub's delete) or rejected
 * (`approvals.decision = 'rejected'`, the hub's Archive through the type's own reject verb). Pure decision plus one
 * SQL fragment; each type lists what its night made.
 */

/** One thing a night made or placed for a date: its job's status (null when unknown) and whether its spine item is gone. */
export type MadeForDate = { jobStatus: string | null; gone: boolean };

/** Job statuses that mean the render is still being made. */
const IN_FLIGHT = new Set(['requested', 'queued', 'running']);
/** Job statuses that mean the render will never exist. */
const DEAD = new Set(['failed', 'killed']);

/**
 * Pure. True when the night made or placed something for the date and none of it can still post (archived, deleted or
 * failed). A night that made nothing keeps its date: a finished run with nothing made is also how a date reads as done
 * (a forced run, a quota met), and the run rows do not say which. The caller still checks the date's quota and caps.
 */
export function madeIsGone(made: readonly MadeForDate[]): boolean {
  if (!made.length) return false;
  return made.every((m) => {
    if (m.jobStatus && IN_FLIGHT.has(m.jobStatus)) return false;
    if (m.jobStatus && DEAD.has(m.jobStatus)) return true;
    return m.gone;
  });
}

/**
 * SQL: true when the spine item whose native ref is `refExpr` is deleted or rejected. `verticals`: the item's type
 * (a Stories engine set names one of three; null: any, the native ref is a unique id).
 */
export const itemGoneSql = (verticals: string | readonly string[] | null, refExpr: string) => `EXISTS (
  SELECT 1 FROM social_hub.content_items ci
   WHERE ${verticals === null ? '' : `ci.vertical IN (${(typeof verticals === 'string' ? [verticals] : verticals).map((v) => `'${v.replace(/'/g, "''")}'`).join(', ')}) AND `}ci.native_ref = ${refExpr}
     AND (ci.deleted_at IS NOT NULL
          OR EXISTS (SELECT 1 FROM social_hub.approvals a WHERE a.content_item_id = ci.id AND a.decision = 'rejected')))`;

type Q = { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

const hasColumn = new WeakMap<object, Map<string, boolean>>();

/**
 * True when `schema.table` has `superseded_at` (db/reopen_archived_dates_2026_11_30.sql). Until the migration is
 * applied a date is never reopened, so the night runs exactly as before. Cached per handle once true.
 */
export async function canSupersede(db: Q, schema: string, table: string): Promise<boolean> {
  const seen = hasColumn.get(db) ?? new Map<string, boolean>();
  hasColumn.set(db, seen);
  const key = `${schema}.${table}`;
  if (seen.get(key)) return true;
  const { rows } = await db.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = 'superseded_at'`,
    [schema, table],
  );
  const ok = rows.length > 0;
  if (ok) seen.set(key, true);
  return ok;
}
