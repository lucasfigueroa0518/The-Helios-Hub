import { addDays, nyDateOf, nyDayStart } from '@/lib/social-hub/time';

/**
 * Pools bind to the schedule (Lucas, 2026-12-10, evergreen; D7/D9, Tommy 2026-12-15: every type): the card at the TOP of
 * the pool fills the NEXT slot (today or a later day), and the made posts' bookings follow the pool's order. A drag only
 * reorders; nothing made is ever made again: bookings swap. Pure: the pool screen (PoolQueue) and the queue route draw
 * from the same rules. A time-sensitive type's post is made for its day, so its bookings swap only within a day; a post
 * with a last day (Wild Card's good_until) never moves past it.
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
 * What happens when a card lands at the top of a pool. `hasContent`: made or being made. `bound`: the type's top card
 * takes the next slot (every type whose ideas are made one per post; not Last Few Days or AI Events, whose posts are
 * built from the whole list). Unbound types, and any drop that isn't the top, are always ok here.
 */
export function judgeTopDrop(input: { bound: boolean; landsOnTop: boolean; hasContent: boolean; next: NextSlot | null; leadDays: number; now: Date }): TopVerdict {
  const { bound, landsOnTop, hasContent, next, leadDays, now } = input;
  if (!bound || !landsOnTop || hasContent || !next) return { kind: 'ok' };
  if (next.posting || Date.parse(next.at) - now.getTime() <= TOP_REFUSE_MS) {
    return { kind: 'refuse', message: `The next slot (${next.label}) posts too soon to make this in time. It can only take something already made.` };
  }
  const runDay = addDays(next.nyDate, -Math.max(0, Math.floor(leadDays)));
  const today = nyDateOf(now)!;
  return today >= runDay ? { kind: 'ask', slot: next } : { kind: 'ok' };
}

/** A made card's waiting booking. `ideaId`: the card's list key (an idea id, or a post row's postMoveId). `until`: the last day it may post. */
/** `lane`: bookings only swap within their lane (a Stories-format set's series: a series posts only in its own slots). */
export type Booking = { ideaId: string; scheduleId: string; nyDate: string; slot: string; publishAt: string; until?: string | null; lane?: string | null };
export type BookingMove = { scheduleId: string; ideaId: string; nyDate: string; slot: string; publishAt: string };

/**
 * The schedule follows the pool: the movable bookings (waiting, more than 2 hours out) of cards in `order` are dealt
 * back out, earliest slot to the highest card. Returns only the bookings that change. A booking within 2 hours, or of a
 * card not in `order`, stays put and keeps its slot out of the deal. `sameDay` (time-sensitive types): each day's
 * bookings are dealt among that day's slots only. Bookings with a `lane` are dealt among their lane's slots only. A
 * booking whose deal would land past its `until` stays put, and the rest are dealt again without it.
 */
export function planBookingSwaps(order: readonly string[], bookings: readonly Booking[], now: Date, opts: { sameDay?: boolean } = {}): BookingMove[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  const seen = new Set<string>();
  let movable = bookings.filter((b) => {
    if (!rank.has(b.ideaId) || seen.has(b.ideaId)) return false;
    if (Date.parse(b.publishAt) - now.getTime() <= TOP_REFUSE_MS) return false;
    seen.add(b.ideaId);
    return true;
  });
  const deal = (list: readonly Booking[]): BookingMove[] => {
    const groups = new Map<string, Booking[]>();
    for (const b of list) {
      const k = `${opts.sameDay ? b.nyDate : ''}|${b.lane ?? ''}`;
      groups.set(k, [...(groups.get(k) ?? []), b]);
    }
    const moves: BookingMove[] = [];
    for (const group of groups.values()) {
      const slots = [...group].sort((a, b) => a.publishAt.localeCompare(b.publishAt) || a.slot.localeCompare(b.slot));
      const cards = [...group].sort((a, b) => rank.get(a.ideaId)! - rank.get(b.ideaId)!);
      cards.forEach((b, i) => {
        const s = slots[i]!;
        if (s.scheduleId !== b.scheduleId) moves.push({ scheduleId: b.scheduleId, ideaId: b.ideaId, nyDate: s.nyDate, slot: s.slot, publishAt: s.publishAt });
      });
    }
    return moves;
  };
  for (;;) {
    const moves = deal(movable);
    const late = new Set(moves.filter((m) => {
      const until = movable.find((b) => b.scheduleId === m.scheduleId)?.until;
      return until != null && m.nyDate > until;
    }).map((m) => m.scheduleId));
    if (!late.size) return moves.sort((a, b) => rank.get(a.ideaId)! - rank.get(b.ideaId)!);
    movable = movable.filter((b) => !late.has(b.scheduleId));
  }
}
