/**
 * Small helpers the wild_card table modules share: value coercion for what node-postgres returns
 * (timestamps as Date, numeric as string) and a parameterized SET builder for patches.
 */

/** A timestamptz as an ISO string; null stays null. */
export function iso(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** A timestamptz that is never null (created_at). */
export function isoNow(v: unknown): string {
  return iso(v) ?? new Date(0).toISOString();
}

/** numeric comes back as a string; a missing value is 0. */
export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function strOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}

/** One column of a patch: its SQL name and an optional cast for the parameter. */
export interface Col {
  col: string;
  cast?: string;
  /** Turns the JS value into the parameter (default: as is; jsonb columns stringify). */
  to?: (v: unknown) => unknown;
}

export const json = (v: unknown) => JSON.stringify(v ?? null);

/**
 * Builds `col = $n, ...` for the keys present in `patch` (undefined keys are skipped), starting at
 * parameter `$start`. Returns the SET list and its params. Unknown keys throw (never a silent drop).
 */
export function setList(patch: Record<string, unknown>, cols: Record<string, Col>, start: number): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const c = cols[k];
    if (!c) throw new Error(`wild_card: no column for patch key "${k}"`);
    params.push(c.to ? c.to(v) : v);
    parts.push(`${c.col} = $${start + params.length - 1}${c.cast ? `::${c.cast}` : ''}`);
  }
  return { sql: parts.join(', '), params };
}
