/**
 * wild_card.cost_events: what each run spent, by vendor and stage (hub-contract.md §Tables; the cost
 * page reads it). Only spend that happened is recorded; caps are enforced by the run's SpendTally.
 */
import { isoNow, num, strOrNull } from './sql';
import type { CostVendor, Q } from './types';

export interface CostEventRow {
  id: string;
  runId: string | null;
  vendor: CostVendor;
  stage: string;
  usd: number;
  at: string;
}

export interface NewCostEvent {
  runId: string | null;
  vendor: CostVendor;
  stage: string;
  usd: number;
}

export const INSERT_COSTS_SQL = `INSERT INTO wild_card.cost_events (run_id, vendor, stage, usd)
SELECT (e.value->>'runId')::uuid, e.value->>'vendor', e.value->>'stage', (e.value->>'usd')::numeric
  FROM jsonb_array_elements($1::jsonb) AS e(value)`;

/** Records spend events in one statement; zero and negative amounts are skipped. */
export async function recordCosts(q: Q, events: NewCostEvent[]): Promise<void> {
  const real = events.filter((e) => Number.isFinite(e.usd) && e.usd > 0);
  if (!real.length) return;
  await q(INSERT_COSTS_SQL, [JSON.stringify(real)]);
}

export async function recordCost(q: Q, e: NewCostEvent): Promise<void> {
  await recordCosts(q, [e]);
}

export async function listCosts(q: Q, o: { runId?: string; since?: string; limit?: number } = {}): Promise<CostEventRow[]> {
  const { rows } = await q(
    `SELECT id::text AS id, run_id::text AS run_id, vendor, stage, usd, at FROM wild_card.cost_events
      WHERE ($1::uuid IS NULL OR run_id = $1::uuid) AND ($2::timestamptz IS NULL OR at >= $2::timestamptz)
      ORDER BY at DESC, id LIMIT $3`,
    [o.runId ?? null, o.since ?? null, o.limit ?? 1000],
  );
  return rows.map((r) => ({ id: String(r.id), runId: strOrNull(r.run_id), vendor: r.vendor as CostVendor, stage: String(r.stage), usd: num(r.usd), at: isoNow(r.at) }));
}

/** Total spend since `since` (ISO time), optionally for one run. */
export async function sumCosts(q: Q, o: { since: string; runId?: string }): Promise<number> {
  const { rows } = await q(
    `SELECT coalesce(sum(usd), 0) AS usd FROM wild_card.cost_events WHERE at >= $1::timestamptz AND ($2::uuid IS NULL OR run_id = $2::uuid)`,
    [o.since, o.runId ?? null],
  );
  return num(rows[0]?.usd);
}
