import { isStoryVertical } from '@/lib/social-hub/story-types';
import type { HubQuery } from '@/lib/social-hub/db';
import type { HubPost } from '@/lib/social-hub/types';
import { madeMoveIds, type DayQuotas, type IdeaAdjustment } from '@/lib/social-hub/views/day-rank';
import { readLfdSettings } from '@/lib/lfd/settings';
import { readAiEventsSettings } from '@/lib/ai-events/settings';
import { readFieldNotesSettings } from '@/lib/field-notes/settings';
import { slotPlan, slotsWithinCap } from '@/lib/social-hub/slots';
import { readCaps } from '@/lib/social-hub/slots/load';
import type { SlotsByDate } from '@/lib/social-hub/slots/types';
import { addDays, nyDateOf } from '@/lib/social-hub/time';
import type { Vertical } from '@/lib/social-hub/types';

/**
 * The day's ranking inputs: a person's Promote / Demote moves still in force
 * (consumeMoves is the only write: it marks used moves), and each type's posts per day. Missing tables or rows fall back
 * to no moves and each type's default quota, so the hub never fails on them.
 */

/** Each type's default when its posts_per_day row is missing (lib/reels/config.ts, lib/social/overnight/config.ts, lib/explainers/publish/config.ts). */
export const DEFAULT_DAY_QUOTAS: DayQuotas = { reels: 3, carousels: 2, explainers: 2, last_few_days: 1, ai_events: 2, field_notes: 1, reel_ai_drama: 1, lfdDays: [] };

type AdjustmentRow = {
  id: string; vertical: IdeaAdjustment['vertical']; idea_id: string; ny_date: string; kind: IdeaAdjustment['kind']; created_at: string;
  skip_reason?: string | null; skipped_at?: string | null; sort_key?: number | string | null;
};

const ADJUSTMENT_COLS = `id::text AS id, vertical, idea_id, ny_date::text AS ny_date, kind,
       to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

/** The shared queue's skip columns (2026-10-14): why the last night couldn't make a promote. */
const SKIP_COLS = `, skip_reason, to_char(skipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS skipped_at`;

/** The pool standard's drag key (2026-10-21): where a drop left an idea in the queue. */
const SORT_COL = ', sort_key';

const toAdjustment = (r: AdjustmentRow): IdeaAdjustment => ({
  id: r.id, vertical: r.vertical, ideaId: r.idea_id, nyDate: r.ny_date.slice(0, 10), kind: r.kind, createdAt: r.created_at,
  skipReason: r.skip_reason ?? null, skippedAt: r.skipped_at ?? null, sortKey: r.sort_key == null ? null : Number(r.sort_key),
});

/**
 * The moves still steering (B8): not used yet, from any day, oldest first.
 * Before the consumed_at column is applied, today's moves, as before Phase B.
 * Before the skip columns are applied, the same moves without a skip reason.
 */
export async function readAdjustments(q: HubQuery, nyDate: string): Promise<IdeaAdjustment[]> {
  const active = (cols: string) => q<AdjustmentRow>(`SELECT ${cols} FROM social_hub.idea_adjustments WHERE consumed_at IS NULL ORDER BY created_at`);
  try {
    return (await active(ADJUSTMENT_COLS + SKIP_COLS + SORT_COL)).rows.map(toAdjustment);
  } catch {
    // The sort_key column is not applied yet: the moves without drags.
  }
  try {
    return (await active(ADJUSTMENT_COLS + SKIP_COLS)).rows.map(toAdjustment);
  } catch {
    // The skip columns are not applied yet: the moves without them.
  }
  try {
    return (await active(ADJUSTMENT_COLS)).rows.map(toAdjustment);
  } catch {
    const { rows } = await q<AdjustmentRow>(`SELECT ${ADJUSTMENT_COLS} FROM social_hub.idea_adjustments WHERE ny_date = $1::date ORDER BY created_at`, [nyDate]);
    return rows.map(toAdjustment);
  }
}

/**
 * Use up moves (B8), the one place it happens: a move whose idea got content
 * after it (madeMoveIds, from the posts the hub just loaded, whichever
 * database they live in), or a Stories move whose pool entry the build used
 * (stories.pool.used_at). Marks them consumed and returns the rest. Workers also
 * write consumed_at when a promote is made (markPromoteUsed); this is the
 * catch-all for moves whose idea got content some other way.
 */
export async function consumeMoves(q: HubQuery, adjustments: readonly IdeaAdjustment[], posts: readonly HubPost[]): Promise<IdeaAdjustment[]> {
  if (!adjustments.length) return [];
  const used = new Set(madeMoveIds(adjustments, posts));
  if (adjustments.some((a) => isStoryVertical(a.vertical))) {
    const { rows } = await q<{ id: string }>(
      `SELECT a.id::text AS id
         FROM social_hub.idea_adjustments a
         JOIN stories.pool p ON a.idea_id = 'stories:pool:' || p.series || ':' || p.key
        WHERE a.vertical IN ('stories', 'ai_trivia', 'real_or_ai') AND a.consumed_at IS NULL AND p.used_at IS NOT NULL`,
    );
    for (const r of rows) used.add(r.id);
  }
  if (!used.size) return [...adjustments];
  await q(`UPDATE social_hub.idea_adjustments SET consumed_at = now() WHERE id = ANY($1::uuid[]) AND consumed_at IS NULL`, [[...used]]);
  return adjustments.filter((a) => !used.has(a.id));
}

const perDay = (rows: Array<{ value: unknown }>, fallback: number, min = 0) => {
  const n = Number(rows[0]?.value);
  return rows.length && Number.isInteger(n) && n >= min ? n : fallback;
};

/** AI Drama's legacy quota: posts_per_day (at least 1, else the default) while `auto` is stored true, else 0. */
function dramaQuota(rows: Array<{ key?: string; value: unknown }>): number {
  if (rows.find((r) => r.key === 'auto')?.value !== true) return 0;
  return perDay(rows.filter((r) => r.key === 'posts_per_day'), DEFAULT_DAY_QUOTAS.reel_ai_drama!, 1);
}

/**
 * With the calendar (template mode) each type's quota is today's slot count
 * under its daily limit (what the night makes), `byDate` each later date's own, and `slots` carries
 * today − 7 … today + 21 for the views. A failed slot read falls back to the
 * legacy settings below.
 */
export async function readDayQuotas(q: HubQuery, explainersQ: Promise<HubQuery>, now = new Date()): Promise<DayQuotas> {
  const today = nyDateOf(now)!;
  const plan = await slotPlan(q, addDays(today, -7), 29).catch(() => null);
  if (plan) {
    const slots: SlotsByDate = Object.fromEntries(plan.byDate);
    const caps = await readCaps(q);
    const countOn = (v: Vertical, day: string) => slotsWithinCap(plan, v, day, caps[v]).made.length;
    const count = (v: Vertical) => countOn(v, today);
    // Each date's own counts (today … today + 21): a day ahead on the Content page shows that day's slots, not today's.
    const QUOTA_TYPES: Vertical[] = ['reels', 'carousels', 'explainers', 'last_few_days', 'ai_events', 'field_notes', 'reel_ai_drama'];
    const byDate = Object.fromEntries(Array.from({ length: 22 }, (_, i) => addDays(today, i)).map((d) => [d, Object.fromEntries(QUOTA_TYPES.map((v) => [v, countOn(v, d)]))]));
    return { reels: count('reels'), carousels: count('carousels'), explainers: count('explainers'), last_few_days: count('last_few_days'), ai_events: count('ai_events'), field_notes: count('field_notes'), reel_ai_drama: count('reel_ai_drama'), lfdDays: [], slots, byDate };
  }
  const sql = (schema: string) => `SELECT value FROM ${schema}.settings WHERE key = 'posts_per_day'`;
  const safe = (p: Promise<{ rows: Array<{ value: unknown }> }>) => p.catch(() => ({ rows: [] as Array<{ value: unknown }> }));
  const [reels, carousels, explainers, lfd, aiEvents, fieldNotes, drama] = await Promise.all([
    safe(q<{ value: unknown }>(sql('reels'))),
    safe(q<{ value: unknown }>(sql('social'))),
    safe(explainersQ.then((eq) => eq<{ value: unknown }>(sql('explainers')))),
    // An unreadable lfd schema reads as Last Few Days off: Carousels keep every day.
    readLfdSettings(q).catch(() => null),
    // The same for AI Events: unreadable reads as off.
    readAiEventsSettings(q).catch(() => null),
    // And Field Notes (field_notes.settings).
    readFieldNotesSettings(q).catch(() => null),
    // AI Drama Reels (opt-in) on the explainers handle: `auto` and `posts_per_day`. Unreadable (schema not applied) reads as off.
    // A plain settings read (reel_ai_drama.settings), kept here so the hub's read code never imports drama's write modules.
    safe(explainersQ.then((eq) => eq<{ value: unknown }>(`SELECT key, value FROM reel_ai_drama.settings WHERE key IN ('auto', 'posts_per_day')`))),
  ]);
  // Last Few Days asks for its post (and Carousels give up its days, LFD-02) only while its auto_run is on.
  const lfdOn = lfd?.autoRun === true;
  return {
    reels: perDay(reels.rows, DEFAULT_DAY_QUOTAS.reels),
    carousels: perDay(carousels.rows, DEFAULT_DAY_QUOTAS.carousels),
    explainers: perDay(explainers.rows, DEFAULT_DAY_QUOTAS.explainers, 1),
    last_few_days: lfdOn ? DEFAULT_DAY_QUOTAS.last_few_days : 0,
    // AI Events asks for its Sunday post only while its auto_run is on (its windows already sit on its days only).
    ai_events: aiEvents?.autoRun === true ? DEFAULT_DAY_QUOTAS.ai_events : 0,
    // Field Notes asks for its post only while its auto_run is on (it ships off).
    field_notes: fieldNotes?.autoRun === true ? DEFAULT_DAY_QUOTAS.field_notes : 0,
    // Like Last Few Days and AI Events: AI Drama asks for its posts only while its nightly `auto` is on.
    reel_ai_drama: dramaQuota(drama.rows as Array<{ key?: string; value: unknown }>),
    lfdDays: lfdOn ? lfd!.days : [],
  };
}
