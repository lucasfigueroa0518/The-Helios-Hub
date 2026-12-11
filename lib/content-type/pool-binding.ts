import { addDays, nyDateOf, nyDayStart } from '@/lib/social-hub/time';

/**
 * Evergreen pools bind to the schedule (Lucas, 2026-12-10): the idea at the TOP of the pool fills the NEXT slot
 * (today or a later day), and the made posts' bookings follow the pool's order. A drag only reorders; nothing made is
 * ever made again: bookings swap. Pure: the pool screen (PoolQueue) and the queue route draw from the same rules.
 *
 *   - An idea with nothing made that lands on top, when that slot is close enough that its night run has already gone
 *     (run day = slot day − lead days), asks "Generate this now?" before the move stands. No → the drag reverts.
 *   - The next slot posts within 2 hours (or is posting now) and the incoming idea has nothing made: the move is refused.
 */

/** Inside this window before the next slot posts, an idea with nothing made can't take it. */
export const TOP_REFUSE_MS = 2 * 60 * 60 * 1000;

/** The next slot, as the board shows it. */
export type NextSlot = {
  nyDate: string;
  /** The board slot's id (plan window id), as rescheduleItem takes it. */
  slot: string;
  /** When it posts (ISO). */
  at: string;
  /** "Today 7:00 PM". */
  label: string;
  /** A post in it is posting right now. */
  posting: boolean;
  /** The idea already booked there, if any (a made one). */
  heldBy: string | null;
};

type BoardDayLike = { date: string; slots: ReadonlyArray<{ id: string; date: string; startMinute: number; label: string; past: boolean; kind: string; post: { status: string; publishAt?: string | null; idea?: { id: string } | null } | null }> };

/** The first slot on the board that hasn't started, or that is posting now. Days in date order. */
export function nextSlotOf(days: readonly BoardDayLike[], now: Date): NextSlot | null {
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const s of [...d.slots].sort((a, b) => a.startMinute - b.startMinute)) {
      const posting = s.post?.status === 'publishing';
      if (s.past && !posting) continue;
      const at = s.post?.publishAt ?? new Date(nyDayStart(s.date).getTime() + s.startMinute * 60_000).toISOString();
      if (!posting && Date.parse(at) <= now.getTime()) continue;
      return { nyDate: s.date, slot: s.id, at, label: s.label, posting, heldBy: s.kind === 'post' ? s.post?.idea?.id ?? null : null };
    }
  }
  return null;
}

export type TopVerdict = { kind: 'ok' } | { kind: 'ask'; slot: NextSlot } | { kind: 'refuse'; message: string };

/**
 * What happens when an idea lands at the top of an evergreen pool. `hasContent`: made or being made.
 * Non-evergreen types, and any drop that isn't the top, are always ok here (their own rules stand).
 */
export function judgeTopDrop(input: { evergreen: boolean; landsOnTop: boolean; hasContent: boolean; next: NextSlot | null; leadDays: number; now: Date }): TopVerdict {
  const { evergreen, landsOnTop, hasContent, next, leadDays, now } = input;
  if (!evergreen || !landsOnTop || hasContent || !next) return { kind: 'ok' };
  if (next.posting || Date.parse(next.at) - now.getTime() <= TOP_REFUSE_MS) {
    return { kind: 'refuse', message: `The next slot (${next.label}) posts too soon to make this in time. It can only take something already made.` };
  }
  const runDay = addDays(next.nyDate, -Math.max(0, Math.floor(leadDays)));
  const today = nyDateOf(now)!;
  return today >= runDay ? { kind: 'ask', slot: next } : { kind: 'ok' };
}

/** A made idea's waiting booking. */
export type Booking = { ideaId: string; scheduleId: string; nyDate: string; slot: string; publishAt: string };
export type BookingMove = { scheduleId: string; ideaId: string; nyDate: string; slot: string; publishAt: string };

/**
 * The schedule follows the pool: the movable bookings (waiting, more than 2 hours out) of ideas in `order` are dealt
 * back out, earliest slot to the highest idea. Returns only the bookings that change. A booking within 2 hours, or of
 * an idea not in `order`, stays put and keeps its slot out of the deal.
 */
export function planBookingSwaps(order: readonly string[], bookings: readonly Booking[], now: Date): BookingMove[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  const seen = new Set<string>();
  const movable = bookings.filter((b) => {
    if (!rank.has(b.ideaId) || seen.has(b.ideaId)) return false;
    if (Date.parse(b.publishAt) - now.getTime() <= TOP_REFUSE_MS) return false;
    seen.add(b.ideaId);
    return true;
  });
  const slots = [...movable].sort((a, b) => a.publishAt.localeCompare(b.publishAt) || a.slot.localeCompare(b.slot));
  const ideas = [...movable].sort((a, b) => rank.get(a.ideaId)! - rank.get(b.ideaId)!);
  const moves: BookingMove[] = [];
  ideas.forEach((b, i) => {
    const s = slots[i]!;
    if (s.scheduleId !== b.scheduleId) moves.push({ scheduleId: b.scheduleId, ideaId: b.ideaId, nyDate: s.nyDate, slot: s.slot, publishAt: s.publishAt });
  });
  return moves;
}
