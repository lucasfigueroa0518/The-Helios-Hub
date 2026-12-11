import { dbQuery, dbTransaction } from '@/lib/db';
import { TYPE_CONFIG } from '@/lib/content-type/config';
import { planBookingSwaps, type Booking } from '@/lib/content-type/pool-binding';
import { rescheduleItem } from '@/lib/social-hub/placement';
import { ideaRef } from '@/lib/social-hub/views/moves';
import type { Vertical } from '@/lib/social-hub/types';

/**
 * After a drag on an evergreen pool, the schedule follows the pool (lib/content-type/pool-binding.ts): the made ideas'
 * waiting bookings are dealt back out in pool order (swaps only, nothing is made again). When the idea now on top is
 * made but booked later than an open next slot, it moves into that slot first.
 */
export async function followPoolOrder(
  vertical: Vertical,
  order: readonly string[],
  next: { nyDate: string; slot: string } | null,
  by: string,
  now = new Date(),
): Promise<{ moved: number }> {
  // Wild Card fills its own slots from approved posts, oldest approval first (lib/wild-card/hub/schedule.ts), so its
  // pool order never moves bookings.
  if (TYPE_CONFIG[vertical]?.freshness !== 'evergreen' || vertical === 'wild_card' || order.length === 0) return { moved: 0 };
  const q = (text: string, params?: unknown[]) => dbQuery(text, params as never) as never;
  const refOf = new Map(order.map((id) => [ideaRef(id), id]));
  const read = async () => {
    const { rows } = await dbQuery<{ id: string; ny_date: string; slot: string; publish_at: Date; ref: string; item: string | null }>(
      `SELECT s.id::text, s.ny_date::text AS ny_date, s.slot, s.publish_at, coalesce(s.idea_ref, ci.idea_ref) AS ref, s.content_item_id::text AS item
         FROM social_hub.schedule s LEFT JOIN social_hub.content_items ci ON ci.id = s.content_item_id
        WHERE s.vertical = $1 AND s.status = 'scheduled' AND coalesce(s.idea_ref, ci.idea_ref) = ANY($2::text[])
        ORDER BY s.publish_at`,
      [vertical, [...refOf.keys()]],
    );
    return rows.map((r) => ({ ideaId: refOf.get(r.ref)!, scheduleId: r.id, nyDate: r.ny_date, slot: r.slot, publishAt: new Date(r.publish_at).toISOString(), item: r.item }));
  };
  let moved = 0;
  let bookings = await read();
  // The top idea is made and the next slot is open: it takes that slot (a person's move, like the calendar's).
  const top = bookings.find((b) => b.ideaId === order[0]);
  if (next && top && (top.nyDate !== next.nyDate || top.slot !== next.slot) && !bookings.some((b) => b.nyDate === next.nyDate && b.slot === next.slot)) {
    const out = await rescheduleItem(q, { vertical: vertical as never, itemId: top.item, ideaRef: ideaRef(top.ideaId), nyDate: next.nyDate, slot: next.slot, now, by });
    if (out.ok) { moved += 1; bookings = await read(); }
  }
  const moves = planBookingSwaps(order, bookings as Booking[], now);
  if (!moves.length) return { moved };
  // Swapped slots collide on the one-booking-per-slot index mid-way: park the moving rows on distinct far-past days first.
  await dbTransaction(async (c) => {
    for (const [i, m] of moves.entries()) {
      await c.query(`UPDATE social_hub.schedule SET ny_date = '1900-01-01'::date + $2::int WHERE id = $1::uuid AND status = 'scheduled'`, [m.scheduleId, i]);
    }
    for (const m of moves) {
      const res = await c.query(
        `UPDATE social_hub.schedule SET ny_date = $2::date, slot = $3, publish_at = $4::timestamptz, error = NULL WHERE id = $1::uuid AND status = 'scheduled'`,
        [m.scheduleId, m.nyDate, m.slot, m.publishAt],
      );
      if (res.rowCount !== 1) throw new Error('A booking started posting while the pool was reordered; nothing was swapped.');
    }
  });
  return { moved: moved + moves.length };
}
