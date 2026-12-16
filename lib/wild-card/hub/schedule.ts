/**
 * Wild Card on the calendar (hub-wiring decisions 5 and 6; hub-contract.md §Rules, Slots). Approved posts wait as a
 * backlog and fill Wild Card's template slots in the pool list's order (D12, Tommy 2026-12-15: "do not keep oldest
 * approval first"): a post a person dragged sits at its drag, the rest newest made first (queue.ts byPostRowOrder, the
 * order the pool draws its post rows in); a slot with no approved post posts nothing. A drag on the pool swaps the
 * bookings already made to follow it (lib/content-type/pool-follow.ts).
 * Modelled on Field Notes (lib/field-notes/schedule.ts): bookings go through the spine's bookSlot, the slot is chosen
 * by chooseTemplateSlot over the calendar's Wild Card slots, and nothing is booked while the type is Paused (D16).
 *
 * - approveWildCardPost: after Approve (the review state and the spine approval are the action's), runs the fill, so
 *   the post takes the next open slot unless older approved posts are still waiting for one.
 * - fillWildCardSlots: books every approved, unbooked, in-stock post into the open Wild Card slots of the next
 *   WILD_CARD_FILL_DAYS days. The night (night.ts) and the worker (scripts/wild_card_worker.ts) call it. A post past
 *   good_until is never booked, and a dated post is booked only on or before its good_until.
 *
 * Due slots become publish attempts through releaseDueWildCard (lib/publishing/drivers/wild-card.ts), which checks
 * the spine approval in Approval (Live books and posts posts waiting for review too; never an archived one). Pure over a query function.
 */
import { holdApprovedWhilePaused, MANUAL_HOLD_REASONS } from '@/lib/content-type/unslot';
import { holdsSlots, requiresApproval, stateOf, type TypeState } from '@/lib/content-type/state';
import { calendarDateKey, SOCIAL_TIMEZONE } from '@/lib/instagram/clock';
import { busyFeedTimes } from '@/lib/instagram/feed-spacing';
import { addCalendarDays, uniformIndex } from '@/lib/instagram/window';
import { slotPlan, type SlotPlan } from '@/lib/social-hub/slots';
import { chooseTemplateSlot } from '@/lib/social-hub/slots/scheduler';
import { bookSlot, ensureContentItem, type SpineQuery } from '@/lib/social-hub/spine';
import { readSettings } from '@/lib/wild-card/db/settings';
import { byPostRowOrder, placeKeys, postMoveId } from '@/lib/social-hub/queue';
import { wildCardIdeaHubId } from '@/lib/social-hub/adapters/wild-card';

/** How far ahead the fill books (the schedulers' two weeks, lib/social-hub/slots PLAN_DAYS). */
export const WILD_CARD_FILL_DAYS = 14;

export const WILD_CARD_APPROVED_PAUSED_NOTE =
  'Approved. Wild Card is Paused, so it stays in the pool. Place it in a slot once Wild Card is in Approval or Live (its Settings tab).';
export const WILD_CARD_NO_SLOT_NOTE =
  'Approved. No Wild Card slot is open for it in the next two weeks, so it waits in the pool and fills the next one that opens.';

type Rng = (count: number) => number;

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === '23505';

/** The type's state (D16): stateOf(auto_run, publishing_live). Unreadable: paused, so nothing is booked. */
export function wildCardState(q: SpineQuery): Promise<TypeState> {
  return readSettings(q).then((s) => stateOf(s.autoRun, s.publishingLive).state).catch(() => 'paused' as const);
}

/**
 * Approved, unposted posts still in stock (good_until today or later, or evergreen) with no waiting, posting or posted
 * slot and not rejected on the spine, newest made first (the pool's order before any drag; fillWildCardSlots applies the
 * drags). With $2 true (Live: no approval needed), posts still waiting for review are booked too; an archived post never is.
 */
export const UNBOOKED_APPROVED_SQL = `SELECT p.id::text AS id, p.content_item_id::text AS content_item_id, p.good_until::text AS good_until, coalesce(p.updated_at, p.created_at) AS made_at,
       p.idea_id::text AS idea_id, (SELECT -i.rank FROM wild_card.ideas i WHERE i.id = p.idea_id) AS score
  FROM wild_card.posts p
 WHERE (p.review_state = 'approved' OR ($2::boolean AND p.review_state = 'waiting')) AND p.posted_at IS NULL AND (p.good_until IS NULL OR p.good_until >= $1::date)
   AND NOT EXISTS (SELECT 1 FROM social_hub.schedule s
                    WHERE s.content_item_id = p.content_item_id AND s.status IN ('scheduled', 'publishing', 'published'))
   AND NOT EXISTS (SELECT 1 FROM social_hub.approvals a WHERE a.content_item_id = p.content_item_id AND a.decision = 'rejected')
   -- D17/D18 (Lucas 2026-12-10: Wild Card follows the hub rule): a post pulled from its slot by Pause, approved while
   -- Paused, or whose slot passed while Paused stays in the pool until a person places it. Judged by its latest row.
   AND COALESCE((SELECT s.status = 'cancelled' AND s.error IN (${MANUAL_HOLD_REASONS.map((r) => `'${r}'`).join(', ')})
                   FROM social_hub.schedule s WHERE s.content_item_id = p.content_item_id
                  ORDER BY s.created_at DESC, s.id DESC LIMIT 1), false) = false
 ORDER BY coalesce(p.updated_at, p.created_at) DESC, p.id`;

const ACTIVE_SLOT_SQL = `SELECT id, ny_date::text AS ny_date, publish_at FROM social_hub.schedule
  WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`;

/** Wild Card's own booked instants (busyFeedTimes covers the other feed types). */
const OWN_TIMES_SQL = `SELECT publish_at FROM social_hub.schedule
  WHERE vertical = 'wild_card' AND status IN ('scheduled', 'publishing', 'published') AND publish_at >= $1::timestamptz`;

/** The pool list's drags on Wild Card's post rows (postMoveId keys). Unreadable: none, so the fill keeps made order. */
async function wildCardDrags(q: SpineQuery): Promise<Map<string, number>> {
  try {
    const { rows } = await q(
      `SELECT idea_id, kind, sort_key FROM social_hub.idea_adjustments
        WHERE vertical = 'wild_card' AND kind = 'place' AND consumed_at IS NULL ORDER BY created_at, id`,
      [],
    );
    return placeKeys(rows.map((r) => ({ ideaId: String(r.idea_id), kind: String(r.kind), sortKey: r.sort_key == null ? null : Number(r.sort_key) })));
  } catch {
    return new Map();
  }
}

/**
 * The candidates in the pool list's order (D12): a post's hub id is `wild_card:<post id>` (lib/social-hub/lifecycle.ts),
 * its row's move id postMoveId of that; byPostRowOrder sorts them as the pool draws its rows (review S3): a drag on the
 * post's row, else a drag on its idea's row (the idea row stands for the post while the idea is in the pool), else its
 * idea's score (the critic's rank, carried as its negative, as the adapter does), then made-at (updated, else created,
 * the adapter's generatedAt), then id. Pins are not read here (a pinned Wild Card post books in this order).
 */
export async function wildCardListOrder<R extends Record<string, unknown>>(q: SpineQuery, rows: readonly R[]): Promise<R[]> {
  if (rows.length < 2) return [...rows];
  const drags = await wildCardDrags(q);
  return byPostRowOrder(rows, (r) => {
    const hubPostId = `wild_card:${String(r.id)}`;
    const ideaDrag = r.idea_id == null ? undefined : drags.get(wildCardIdeaHubId(String(r.idea_id)));
    const score = r.score == null || !Number.isFinite(Number(r.score)) ? null : Number(r.score);
    return { id: hubPostId, effective: drags.get(postMoveId('wild_card', hubPostId)) ?? ideaDrag ?? score, madeAt: r.made_at == null ? null : new Date(String(r.made_at)).toISOString() };
  });
}

export type WildCardBooking = { postId: string; itemId: string; id: string; nyDate: string; publishAt: string };

export type FillResult = {
  state: TypeState;
  /** Bookings made by this pass, in the order made. */
  booked: WildCardBooking[];
  /** Approved, in-stock posts still without a slot after it. */
  unbooked: string[];
};

/** Book one item into the earliest open Wild Card slot through `throughDate`; an item already booked keeps its slot. */
async function bookOne(q: SpineQuery, plan: SlotPlan, itemId: string, now: Date, rng: Rng, throughDate: string): Promise<Omit<WildCardBooking, 'postId' | 'itemId'> | null> {
  const active = async () => {
    const row = (await q(ACTIVE_SLOT_SQL, [itemId])).rows[0];
    return row ? { id: String(row.id), nyDate: String(row.ny_date).slice(0, 10), publishAt: new Date(row.publish_at).toISOString() } : null;
  };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const own = (await q(OWN_TIMES_SQL, [new Date(now.getTime() - 60 * 60_000).toISOString()])).rows.map((r) => new Date(String(r.publish_at)));
    const busy = [...(await busyFeedTimes(q, now, null)), ...own];
    const choice = await chooseTemplateSlot(q, plan, 'wild_card', { now, busy, rng, throughDate });
    if (!choice) return null;
    try {
      const booked = await bookSlot(q, { vertical: 'wild_card', itemId, nyDate: choice.nyDate, slot: choice.slot, publishAt: choice.publishAt, source: 'auto' });
      return { id: booked.id, nyDate: choice.nyDate, publishAt: booked.publishAt };
    } catch (error) {
      // A slot just taken, or this item booked by a racing fill (one waiting slot per item): look again.
      if (!isUniqueViolation(error)) throw error;
      const raced = await active();
      if (raced) return raced;
    }
  }
  return null;
}

/**
 * Book approved, unbooked, in-stock posts into the open Wild Card slots of the next WILD_CARD_FILL_DAYS days, in the
 * pool list's order (wildCardListOrder). Nothing while Paused, and nothing while the calendar is on legacy slots (Wild Card books template
 * slots only). A dated post is booked only through its good_until; once the evergreen posts find no slot, the rest stop.
 */
export async function fillWildCardSlots(q: SpineQuery, o: { now?: Date; rng?: Rng; state?: TypeState } = {}): Promise<FillResult> {
  const now = o.now ?? new Date();
  const rng = o.rng ?? uniformIndex;
  const state = o.state ?? (await wildCardState(q));
  if (!holdsSlots(state)) return { state, booked: [], unbooked: [] };
  const today = calendarDateKey(now, SOCIAL_TIMEZONE);
  const rows = await wildCardListOrder(q, (await q(UNBOOKED_APPROVED_SQL, [today, !requiresApproval(state)])).rows);
  if (!rows.length) return { state, booked: [], unbooked: [] };
  const plan = await slotPlan(q, today, WILD_CARD_FILL_DAYS);
  const all = rows.map((r) => String(r.id));
  if (!plan) return { state, booked: [], unbooked: all };
  const lastDay = addCalendarDays(today, WILD_CARD_FILL_DAYS - 1);
  const booked: WildCardBooking[] = [];
  for (const row of rows) {
    const postId = String(row.id);
    const goodUntil = row.good_until ? String(row.good_until).slice(0, 10) : null;
    const itemId = row.content_item_id
      ? String(row.content_item_id)
      : await ensureContentItem(q, { vertical: 'wild_card', format: 'feed', nativeRef: postId, ideaRef: null });
    const through = goodUntil && goodUntil < lastDay ? goodUntil : lastDay;
    const slot = await bookOne(q, plan, itemId, now, rng, through);
    if (slot) booked.push({ postId, itemId, ...slot });
    else if (!goodUntil) break; // an evergreen post found no slot: none is open for the rest either
  }
  const done = new Set(booked.map((b) => b.postId));
  return { state, booked, unbooked: all.filter((id) => !done.has(id)) };
}

export type WildCardApproveOutcome = { booked: true; nyDate: string; publishAt: string; note: string } | { booked: false; note: string };

/**
 * After a person approves a post (its review state and spine approval written by the action): in Approval or Live the
 * fill runs, so it takes the next open slot (in the pool list's order when several wait). Paused: it stays in the pool.
 */
export async function approveWildCardPost(q: SpineQuery, postId: string, o: { now?: Date; rng?: Rng; state?: TypeState } = {}): Promise<WildCardApproveOutcome> {
  const state = o.state ?? (await wildCardState(q));
  if (!holdsSlots(state)) {
    // D18: approved while Paused is held for a person to place, never booked by the fill once Wild Card is back on.
    const item = (await q(`SELECT content_item_id::text AS id FROM wild_card.posts WHERE id = $1::uuid`, [postId])).rows[0]?.id as string | undefined;
    await holdApprovedWhilePaused(q, { vertical: 'wild_card', itemId: item ?? null, now: o.now });
    return { booked: false, note: WILD_CARD_APPROVED_PAUSED_NOTE };
  }
  const out = await fillWildCardSlots(q, { ...o, state });
  const mine = out.booked.find((b) => b.postId === postId);
  if (mine) return { booked: true, nyDate: mine.nyDate, publishAt: mine.publishAt, note: `Approved. It posts in the Wild Card slot on ${mine.nyDate}.` };
  const item = (await q(`SELECT content_item_id::text AS id FROM wild_card.posts WHERE id = $1::uuid`, [postId])).rows[0]?.id as string | undefined;
  const kept = item ? (await q(ACTIVE_SLOT_SQL, [item])).rows[0] : undefined;
  if (kept) return { booked: true, nyDate: String(kept.ny_date).slice(0, 10), publishAt: new Date(kept.publish_at).toISOString(), note: `Approved. It keeps its Wild Card slot on ${String(kept.ny_date).slice(0, 10)}.` };
  return { booked: false, note: WILD_CARD_NO_SLOT_NOTE };
}
