/**
 * How old a cached hub read may be when it is served (Tommy 2026-12-04). The hub's caches are stale-while-revalidate:
 * a stale entry is served first and rebuilt behind it. Overnight runs happen on the worker, which never clears the
 * cache, so the first visit of the morning was shown the previous evening's posts (Lucas, 10 AM: no Morning
 * Download or Last Few Days, both made by 3:19 AM). A read older than this is read again before it is served.
 */
export const MAX_SERVED_AGE_MS = 5 * 60_000;

/** True when a read taken at `readAt` (ms) is too old to show at `now` (ms). A missing time counts as too old. */
export function tooOldToServe(readAt: number | null | undefined, now: number = Date.now()): boolean {
  return typeof readAt !== 'number' || !Number.isFinite(readAt) || now - readAt > MAX_SERVED_AGE_MS;
}

/** The oldest of several read times: a dataset is only as fresh as its oldest part. Null when there are none. */
export function oldestRead(times: ReadonlyArray<number>): number | null {
  return times.length ? Math.min(...times) : null;
}
