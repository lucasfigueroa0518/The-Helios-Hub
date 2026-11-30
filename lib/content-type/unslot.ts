/**
 * Back to Made (settings standard D17, D18; planning/settings-standard/CONTRACT.md §4.5).
 *
 * A paused type holds no slots: pausing cancels the type's future scheduled slots on the lifecycle spine
 * (social_hub.schedule) with reason `paused`. A slot that passes without posting is cancelled the same way with
 * reason `slot-passed` (the publisher's sweep, scripts/publisher_worker.ts). Nothing is deleted and the approval is
 * left alone, so the post stays approved; it is never re-slotted automatically and posts only after a person places
 * it in a slot while the type is Live (D18).
 *
 * The cancel is the spine's existing one (`status = 'cancelled'`, the reason in `error`), as deleteItem,
 * rejectItemAndSlot, releaseDueFor and unscheduleItem already write it. No new status or column. The reason is
 * stored as the bare word so schedulers can match it (`unslottedSql`); it has no "approv" in it, so the adapters'
 * cancelNote shows it as written instead of "Not approved before its slot".
 *
 * How the pool shows an unslotted approved post (checked by reading the code, not a live run):
 *  - Each adapter turns a cancelled spine row into a candidate post with status `cancelled`, its `generatedAt`, and
 *    `approval.approvedAt` from COALESCE(schedule.approved_at, approvals.decided_at)
 *    (lib/social-hub/queries/spine.ts:80, lib/social-hub/adapters/carousels.ts:202–215). The approvals row is kept.
 *  - foldLifecycle (lib/social-hub/lifecycle.ts) keeps one post per content; with no live slot, the cancelled
 *    candidate (or a `ready` content candidate, where the type has one) is the current state.
 *  - The pool's made mark (poolMade, lib/content-type/pool-view.ts:360) lists every post made in the last 30 days in any
 *    status; madeRowState (lib/content-type/pool-rules.ts:55) reads `cancelled` with an approval as `ready`, so the
 *    row shows "Ready", not "Needs you". The pool's source (components/content-type/pool/pool-data.ts:33) keeps
 *    posts by generatedAt, so a cancelled one is still in it.
 *  Caveat for the UI owner: whenText falls back to "For <old day>" for a cancelled post that kept its nyDate.
 *
 * Stories types: stories.sets is the source of truth and the spine is its projection (lib/stories/spine.ts), so a
 * paused Stories type's scheduled sets go back to `approved` with no minute, in the same statement that cancels
 * their spine slots. Pure plumbing over a query function, so tests can stub it.
 */
import type { UnslotReason } from '@/lib/content-type/state';
import { isStoryVertical, SERIES_OF_VERTICAL, STORY_VERTICALS } from '@/lib/social-hub/story-types';
import type { Vertical } from '@/lib/social-hub/types';

export type UnslotQuery = (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;

/** Every reason a slot goes back to Made (D17). Stored in social_hub.schedule.error as written. */
export const UNSLOT_REASONS: readonly UnslotReason[] = ['paused', 'slot-passed'];

/**
 * D18 (Tommy, 2026-11-20): a post approved while its type is Paused stays in Made and is never placed in a slot
 * automatically, for every type, once the type is in Approval or Live again; only a person places it. Approve then
 * writes a marker: a `cancelled` spine row with this reason (holdApprovedWhilePaused), so unslottedSql and every
 * scheduler that already skips 'paused' / 'slot-passed' skips it too. Like those, it has no "approv" in it, so
 * cancelNote shows it as written.
 */
export const APPROVED_PAUSED_REASON = 'paused-hold';

/**
 * A slot that came due while its type was Paused (slot ring S10, Tommy 2026-11-28). Written by the publisher's sweep
 * instead of `slot-passed` for a Paused type, so a post whose slot passed in Approval or Live can rejoin the ring (S6)
 * and one whose slot passed while Paused stays manual, like D18.
 */
export const PAUSED_PASSED_REASON = 'paused-passed';

/** What unslottedSql matches: the unslot reasons (D17), the approved-while-Paused hold (D18) and a Paused pass (S10). */
export const HOLD_REASONS: readonly string[] = [...UNSLOT_REASONS, APPROVED_PAUSED_REASON, PAUSED_PASSED_REASON];

/** Reasons that always hold, rejoin or not: a person's call (Pause, approve while Paused, a pass while Paused). */
export const MANUAL_HOLD_REASONS: readonly string[] = ['paused', APPROVED_PAUSED_REASON, PAUSED_PASSED_REASON];

/**
 * Rejoin (slot ring S6/S10/S12/S16): an evergreen made post whose slot passed while its type was in Approval or Live
 * competes again. Only passes on bookings made from this date on rejoin (older `slot-passed` rows cannot say whether
 * the type was Paused); an unapproved post rejoins at most REJOIN_MAX_UNAPPROVED times, then stays in Made until a
 * person approves it.
 */
export const REJOIN_SINCE = '2026-11-28T23:22:08Z';
export const REJOIN_MAX_UNAPPROVED = 2;

/**
 * An unapproved made post competes for a slot only while it is this many days old (Tommy, 2026-11-28, premortem: an
 * old post nobody reviewed must not win a slot and go out empty). An approved one competes at any age (S4, S13).
 */
export const UNAPPROVED_MADE_DAYS = 7;

/**
 * A slot the post missed: passed in Approval (`slot-passed`) or, while Live, cancelled because nobody approved it in time
 * (each type's "Nobody approved this … before its slot" note). Both count toward REJOIN_MAX_UNAPPROVED, so an unapproved
 * post cannot empty a slot every night in Live either.
 */
export const missedSlotSql = (alias = 'u') => `${alias}.error = 'slot-passed' OR ${alias}.error LIKE 'Nobody approved this %'`;
const MISSED_SLOT_SQL = missedSlotSql('u');

/**
 * The WHERE clause for the type's slots on the spine, its parameters starting at `$first`. A Stories-format type
 * matches by its series, as slotOfType does in lib/content-type/posting.ts: the slot id is the series (legacy) or
 * `t<minute>:<series>` (template mode, lib/stories/spine.ts), on any Stories vertical.
 */
export function typeSlotWhere(type: Vertical, first = 1, alias = ''): { sql: string; params: unknown[] } {
  const col = (c: string) => (alias ? `${alias}.${c}` : c);
  if (!isStoryVertical(type)) return { sql: `${col('vertical')} = $${first}`, params: [type] };
  const series = SERIES_OF_VERTICAL[type];
  return {
    sql: `${col('vertical')} = ANY($${first}::text[]) AND (${col('slot')} = $${first + 1} OR split_part(${col('slot')}, ':', 2) = $${first + 1})`,
    params: [[...STORY_VERTICALS], series],
  };
}

/** How many of the type's slots are scheduled ahead: what Pause sends back to the pool (D17). SELECT only. */
export async function scheduledAhead(query: UnslotQuery, type: Vertical): Promise<number> {
  const where = typeSlotWhere(type);
  const { rows } = await query(
    `SELECT count(*)::int AS n FROM social_hub.schedule WHERE status = 'scheduled' AND publish_at > now() AND ${where.sql}`,
    where.params,
  );
  const n = Number(rows[0]?.n ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Take the type's future scheduled slots off the calendar (D17): status `cancelled`, `error` = the reason.
 * Approvals are untouched (D18). A slot already posting is not `scheduled`, so it is never touched.
 * Returns how many spine slots were cancelled (and, for a Stories type, how many sets went back to approved).
 */
export async function unslotType(query: UnslotQuery, type: Vertical, reason: UnslotReason = 'paused'): Promise<{ slots: number; sets: number }> {
  if (!isStoryVertical(type)) {
    const where = typeSlotWhere(type, 2);
    const { rows } = await query(
      `UPDATE social_hub.schedule SET status = 'cancelled', error = $1
        WHERE status = 'scheduled' AND publish_at > now() AND ${where.sql}
        RETURNING id`,
      [reason, ...where.params],
    );
    return { slots: rows.length, sets: 0 };
  }
  // One statement, so the set and its projection can't disagree: both writes run to completion (Postgres runs
  // data-modifying CTEs once, read or not). The set keeps approved_at; with no publish_at, projectSet leaves the
  // cancelled slot as it is.
  const where = typeSlotWhere(type, 3);
  const { rows } = await query(
    `WITH sets AS (
       UPDATE stories.sets SET status = 'approved', publish_at = NULL, updated_at = now()
        WHERE series = $2 AND status = 'scheduled' AND publish_at > now()
        RETURNING id
     ), slots AS (
       UPDATE social_hub.schedule SET status = 'cancelled', error = $1
        WHERE status = 'scheduled' AND publish_at > now() AND ${where.sql}
        RETURNING id
     )
     SELECT (SELECT count(*) FROM sets)::int AS sets, (SELECT count(*) FROM slots)::int AS slots`,
    [reason, SERIES_OF_VERTICAL[type], ...where.params],
  );
  return { slots: Number(rows[0]?.slots ?? 0), sets: Number(rows[0]?.sets ?? 0) };
}

/**
 * The publisher's sweep (D17): due slots of types that are not Live are cancelled with reason `slot-passed`, so
 * they never post late when the type goes Live again. `verticals` are the not-Live types the caller drives.
 */
export async function cancelPassedSlots(query: UnslotQuery, verticals: readonly Vertical[], paused: readonly Vertical[] = []): Promise<Array<{ id: string; vertical: Vertical }>> {
  if (!verticals.length) return [];
  // A Paused type's due slot gets its own reason (S10), so only a pass in Approval can rejoin the ring.
  const { rows } = await query(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = CASE WHEN vertical = ANY($3::text[]) THEN $4 ELSE $1 END
      WHERE status = 'scheduled' AND publish_at <= now() AND vertical = ANY($2::text[])
      RETURNING id::text AS id, vertical`,
    ['slot-passed' satisfies UnslotReason, [...verticals], [...paused], PAUSED_PASSED_REASON],
  );
  return rows as Array<{ id: string; vertical: Vertical }>;
}

/**
 * SQL that is true when the content item went back to Made (D18): it has a slot cancelled for an unslot reason, or
 * the approved-while-Paused hold (HOLD_REASONS), and no slot that is waiting, posting or posted (a person placing it
 * clears the hold). `rejoin` (evergreen types only, slot ring S6/S12): a pass in Approval or Live does not hold, within
 * the REJOIN_SINCE / REJOIN_MAX_UNAPPROVED limits; time-sensitive types never pass it. Schedulers that book approved posts on their own add
 * `AND NOT (<this>)` so they never re-slot one. `itemId` is the SQL expression for the item's id.
 */
export function unslottedSql(itemId: string, opts: { rejoin?: boolean } = {}): string {
  const live = `NOT EXISTS (SELECT 1 FROM social_hub.schedule w WHERE w.content_item_id = ${itemId} AND w.status IN ('scheduled', 'publishing', 'published'))`;
  if (!opts.rejoin) {
    const reasons = HOLD_REASONS.map((r) => `'${r}'`).join(', ');
    return `(EXISTS (SELECT 1 FROM social_hub.schedule u WHERE u.content_item_id = ${itemId} AND u.status = 'cancelled' AND u.error IN (${reasons}))
    AND ${live})`;
  }
  // Evergreen rejoin (S6/S10/S12/S16): a person's holds always hold; a pass in Approval or Live holds only when the
  // booking predates REJOIN_SINCE, or the post is still unapproved after more than REJOIN_MAX_UNAPPROVED passes.
  const manual = MANUAL_HOLD_REASONS.map((r) => `'${r}'`).join(', ');
  return `((EXISTS (SELECT 1 FROM social_hub.schedule u WHERE u.content_item_id = ${itemId} AND u.status = 'cancelled' AND u.error IN (${manual}))
      OR EXISTS (SELECT 1 FROM social_hub.schedule u WHERE u.content_item_id = ${itemId} AND u.status = 'cancelled' AND u.error = 'slot-passed' AND u.created_at < '${REJOIN_SINCE}'::timestamptz)
      OR (NOT EXISTS (SELECT 1 FROM social_hub.approvals a WHERE a.content_item_id = ${itemId} AND a.decision = 'approved')
          AND (SELECT count(*) FROM social_hub.schedule u WHERE u.content_item_id = ${itemId} AND u.status = 'cancelled' AND (${MISSED_SLOT_SQL})) > ${REJOIN_MAX_UNAPPROVED}))
    AND ${live})`;
}

/**
 * Approve while the type is Paused (D18, 2026-11-20): keep the post out of automatic placement once the type is in
 * Approval or Live again. Writes one `cancelled` spine row with reason APPROVED_PAUSED_REASON: the day it was approved
 * (New York), slot `t0000` (`t0000:<series>` for a Stories type, as typeSlotWhere reads it), never in a unique index
 * (those cover scheduled / publishing / published only). Nothing is written when the item already has a live slot or
 * already holds the marker. A Text on Screen reel also passes its idea, so the idea-level filter
 * (reelIdeaUnslottedSql) sees it. Returns whether a marker was written.
 */
export async function holdApprovedWhilePaused(
  query: UnslotQuery,
  input: { vertical: Vertical; itemId: string | null; ideaRef?: string | null; now?: Date },
): Promise<boolean> {
  if (!input.itemId) return false;
  const slot = isStoryVertical(input.vertical) ? `t0000:${SERIES_OF_VERTICAL[input.vertical]}` : 't0000';
  const ideaRef = input.ideaRef ?? null;
  const { rows } = await query(
    `INSERT INTO social_hub.schedule (content_item_id, idea_ref, vertical, ny_date, slot, publish_at, status, source, error)
     SELECT $1::uuid, $2::text, $3, ($4::timestamptz AT TIME ZONE 'America/New_York')::date, $5, $4::timestamptz, 'cancelled', 'user', $6
      WHERE NOT EXISTS (SELECT 1 FROM social_hub.schedule w
                         WHERE (w.content_item_id = $1::uuid OR ($2::text IS NOT NULL AND w.vertical = $3 AND w.idea_ref = $2::text))
                           AND (w.status IN ('scheduled', 'publishing', 'published') OR (w.status = 'cancelled' AND w.error = $6)))
     RETURNING id`,
    [input.itemId, ideaRef, input.vertical, (input.now ?? new Date()).toISOString(), slot, APPROVED_PAUSED_REASON],
  );
  return rows.length > 0;
}
