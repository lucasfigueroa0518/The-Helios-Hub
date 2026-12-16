import { dbQuery, dbTransaction } from '@/lib/db';
import { TYPE_CONFIG } from '@/lib/content-type/config';
import { planBookingSwaps, TOP_REFUSE_MS, type Booking } from '@/lib/content-type/pool-binding';
import { parseHubId } from '@/lib/social-hub/ids';
import { rescheduleItem } from '@/lib/social-hub/placement';
import { postIdOfMove } from '@/lib/social-hub/queue';
import { parseSlotId } from '@/lib/social-hub/slots/types';
import { isStoryVertical } from '@/lib/social-hub/story-types';
import { ideaRef } from '@/lib/social-hub/views/moves';
import type { Vertical } from '@/lib/social-hub/types';

/**
 * After a drag on a pool, the schedule follows the pool (lib/content-type/pool-binding.ts; evergreen first, Lucas
 * 2026-12-10; every type, D7/D9 Tommy 2026-12-15, Wild Card included, D12): the made cards' waiting bookings are dealt
 * back out in pool order (swaps only, nothing is made again). When the card now on top is made but booked later than an
 * open next slot, it moves into that slot first. A card is an idea (its bookings by idea_ref) or a made post's own row
 * (postMoveId: its booking by the post's content). Time-sensitive types swap within a day only; a Wild Card post never
 * moves past its good_until.
 */

type Row = Record<string, unknown>;
/** The database the follow reads and writes: the app's pool by default; tests pass PGlite. */
export type FollowDb = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Row[] }>;
  transaction: <T>(fn: (query: FollowDb['query']) => Promise<T>) => Promise<T>;
  /** The top card's move (tests stub it); rescheduleItem by default. */
  reschedule?: typeof rescheduleItem;
};

const appDb: FollowDb = {
  query: (text, params) => dbQuery(text, params as never) as never,
  transaction: (fn) => dbTransaction((c) => fn((text, params) => c.query(text, params as never) as never)),
};

/** Where a post row's booking is found: its content's native ref, or (an older slot id) the booking itself. */
function postBookingRef(postId: string): { native: string } | { schedule: string } | null {
  const parsed = parseHubId(postId);
  if (!parsed) return null;
  if (parsed.kind === 'schedule') return { schedule: parsed.ref };
  if (parsed.kind === 'content' || parsed.kind === 'post' || parsed.kind === 'job' || parsed.kind === 'set') return { native: parsed.ref };
  return null;
}

export async function followPoolOrder(
  vertical: Vertical,
  order: readonly string[],
  next: { nyDate: string; slot: string } | null,
  by: string,
  now = new Date(),
  db: FollowDb = appDb,
): Promise<{ moved: number }> {
  if (!TYPE_CONFIG[vertical] || order.length === 0) return { moved: 0 };
  const sameDay = TYPE_CONFIG[vertical].freshness === 'time_sensitive';
  const ideaOf = new Map<string, string>();
  const nativeOf = new Map<string, string>();
  const scheduleOf = new Map<string, string>();
  for (const id of order) {
    const postId = postIdOfMove(id);
    if (postId == null) { ideaOf.set(ideaRef(id), id); continue; }
    const ref = postBookingRef(postId);
    if (ref && 'native' in ref) nativeOf.set(ref.native, id);
    else if (ref) scheduleOf.set(ref.schedule, id);
  }
  const story = isStoryVertical(vertical);
  type Q = FollowDb['query'];
  const read = async (q: Q): Promise<Array<Booking & { item: string | null; setId: string | null }>> => {
    const { rows } = await q(
      `SELECT s.id::text AS id, s.ny_date::text AS ny_date, s.slot, s.publish_at, coalesce(s.idea_ref, ci.idea_ref) AS ref, ci.native_ref, s.content_item_id::text AS item,
              s.legacy_id::text AS legacy_id
         FROM social_hub.schedule s LEFT JOIN social_hub.content_items ci ON ci.id = s.content_item_id
        WHERE s.vertical = $1 AND s.status = 'scheduled'
          AND (coalesce(s.idea_ref, ci.idea_ref) = ANY($2::text[]) OR ci.native_ref = ANY($3::text[]) OR s.id::text = ANY($4::text[]))
        ORDER BY s.publish_at`,
      [vertical, [...ideaOf.keys()], [...nativeOf.keys()], [...scheduleOf.keys()]],
    );
    let out = rows.flatMap((r) => {
      // A post row's own booking first (its content), then an idea's.
      const ideaId = scheduleOf.get(String(r.id)) ?? nativeOf.get(String(r.native_ref ?? '')) ?? ideaOf.get(String(r.ref ?? ''));
      return ideaId ? [{ ideaId, scheduleId: String(r.id), nyDate: String(r.ny_date).slice(0, 10), slot: String(r.slot), publishAt: new Date(String(r.publish_at)).toISOString(), item: r.item == null ? null : String(r.item), setId: r.legacy_id == null ? null : String(r.legacy_id) } as Booking & { item: string | null; setId: string | null }] : [];
    });
    if (story && out.length) {
      // A Stories-format set posts from its own row (stories.sets.publish_at, lib/stories/worker.ts), and only in its
      // series' slots: each booking's lane is its set's series, so a swap never crosses series. A booking with no set
      // row is left out (nothing to keep in step).
      const { rows: sets } = await q(`SELECT id::text AS id, series FROM stories.sets WHERE id = ANY($1::uuid[])`, [out.flatMap((b) => (b.setId ? [b.setId] : []))]);
      const seriesOf = new Map(sets.map((r) => [String(r.id), String(r.series)]));
      out = out.flatMap((b) => (b.setId && seriesOf.has(b.setId) ? [{ ...b, lane: seriesOf.get(b.setId)! }] : []));
    }
    if (vertical !== 'wild_card' || !out.length) return out;
    // Wild Card: a dated post posts on or before its good_until (lib/wild-card/hub/schedule.ts); it never moves past it.
    const { rows: dated } = await q(
      `SELECT content_item_id::text AS item, good_until::text AS good_until FROM wild_card.posts WHERE content_item_id = ANY($1::uuid[])`,
      [out.flatMap((b) => (b.item ? [b.item] : []))],
    );
    const until = new Map(dated.map((r) => [String(r.item), r.good_until == null ? null : String(r.good_until).slice(0, 10)]));
    return out.map((b) => ({ ...b, until: b.item ? until.get(b.item) ?? null : null }));
  };
  const far = (at: string) => Date.parse(at) - now.getTime() > TOP_REFUSE_MS;
  // One transaction: the top move and the swaps land together or not at all (a failed swap rolls the top move back).
  return db.transaction(async (q) => {
    let moved = 0;
    let bookings = await read(q);
    // The top card is made and the next slot is open: it takes that slot (a person's move, like the calendar's). Only
    // when its booking and the slot it takes are both more than 2 hours out (TOP_REFUSE_MS), like every swap.
    const top = bookings.find((b) => b.ideaId === order[0]);
    const fits = (b: Booking) => next != null && (!sameDay || b.nyDate === next.nyDate) && (b.until == null || next.nyDate <= b.until)
      && (!story || seriesOfSlot(next.slot) === b.lane);
    if (next && top && far(top.publishAt) && fits(top) && (top.nyDate !== next.nyDate || top.slot !== next.slot) && !bookings.some((b) => b.nyDate === next.nyDate && b.slot === next.slot)) {
      // A savepoint: a refused or failed move leaves the transaction usable for the swaps.
      await q('SAVEPOINT pool_top');
      const out = await (db.reschedule ?? rescheduleItem)(q as never, { vertical: vertical as never, itemId: top.item, ideaRef: postIdOfMove(top.ideaId) == null ? ideaRef(top.ideaId) : null, nyDate: next.nyDate, slot: next.slot, now, by })
        .catch(() => ({ ok: false as const, note: 'failed' }));
      if (out.ok && out.publishAt && far(out.publishAt)) {
        if (story) await keepSetInStep(q, top.setId, { nyDate: next.nyDate, slot: next.slot, publishAt: out.publishAt });
        await q('RELEASE SAVEPOINT pool_top');
        moved += 1;
        bookings = await read(q);
      } else {
        await q('ROLLBACK TO SAVEPOINT pool_top');
      }
    }
    const moves = planBookingSwaps(order, bookings, now, { sameDay });
    if (!moves.length) return { moved };
    // Swapped slots collide on the one-booking-per-slot index mid-way (and a set's on its series' one-set-per-slot
    // index): park the moving rows on distinct far-past days first.
    const setOf = new Map(bookings.map((b) => [b.scheduleId, b.setId]));
    for (const [i, m] of moves.entries()) {
      await q(`UPDATE social_hub.schedule SET ny_date = '1900-01-01'::date + $2::int WHERE id = $1::uuid AND status = 'scheduled'`, [m.scheduleId, i]);
      if (story) await q(`UPDATE stories.sets SET ny_date = '1900-01-01'::date + $2::int WHERE id = $1::uuid AND status = 'scheduled'`, [setOf.get(m.scheduleId), i]);
    }
    for (const m of moves) {
      const res = await q(
        `UPDATE social_hub.schedule SET ny_date = $2::date, slot = $3, publish_at = $4::timestamptz, error = NULL WHERE id = $1::uuid AND status = 'scheduled' RETURNING id`,
        [m.scheduleId, m.nyDate, m.slot, m.publishAt],
      );
      if (res.rows.length !== 1) throw new Error('A booking started posting while the pool was reordered; nothing was swapped.');
      if (story) await keepSetInStep(q, setOf.get(m.scheduleId) ?? null, m);
    }
    return { moved: moved + moves.length };
  });
}

/** The series a Stories slot id belongs to: `t0900:morning_download`, or a legacy slot named by its series. */
function seriesOfSlot(slot: string): string | null {
  const parsed = parseSlotId(slot);
  if (parsed) return parsed.series;
  return /^[a-z_]+$/.test(slot) ? slot : null;
}

/**
 * A Stories-format set's booking moved: its own row (the time the Stories worker posts from) moves with it, in the
 * same transaction. Refused (throws, so nothing moves) when the slot is another series' or the set is not booked.
 */
async function keepSetInStep(q: FollowDb['query'], setId: string | null, to: { nyDate: string; slot: string; publishAt: string }): Promise<void> {
  if (!setId) throw new Error('A Stories booking has no set; the schedule was not changed.');
  const minute = parseSlotId(to.slot)?.startMinute ?? null;
  const res = await q(
    `UPDATE stories.sets SET ny_date = $2::date, publish_at = $3::timestamptz, slot_minute = $4::smallint, updated_at = now()
      WHERE id = $1::uuid AND status = 'scheduled' AND series = $5 RETURNING id`,
    [setId, to.nyDate, to.publishAt, minute, seriesOfSlot(to.slot)],
  );
  if (res.rows.length !== 1) throw new Error('A Stories set posts only in its own series’ slots, and only while booked; the schedule was not changed.');
}
