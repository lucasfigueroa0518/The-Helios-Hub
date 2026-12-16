import { dbQuery } from '@/lib/db';
import type { HubDataset } from '@/lib/social-hub/dataset';
import { configFor } from '@/lib/content-type/config';
import { dropKeyBetween, isPostMoveId, pinnedNow, unpinnedEffective } from '@/lib/social-hub/queue';
import { typeHubModel } from '@/lib/content-type/model';
import { poolRowKey, poolRows } from '@/lib/content-type/pool-view';
import { archiveIdea, pinIdea, placeIdea, reorderPins, unpinIdea } from '@/lib/social-hub/queue-store';
import { ideaOfType } from '@/lib/content-type/story-series';
import type { Vertical } from '@/lib/social-hub/types';
import { isUnscoredSeed } from '@/lib/reels/seeds';

/**
 * One person's move on a type's idea queue (spec 2026-10-21-idea-pool-standard-design):
 * Pin, Unpin, a drag (place), reordering the pins, or Archive. The server works out a
 * drag's key from the neighbours the browser saw, never from a number the browser sends.
 *
 * D3 (Tommy, 2026-12-15): pinning is the Pin button only. A drag never pins or unpins: a pinned card moves only among
 * the pins (reorder-pins), an unpinned one only among the unpinned (place). D2/D7: a made post with no idea row is
 * dragged too; its move names it by postMoveId (`<vertical>:made:<post id>`), which may be dragged or be a neighbour,
 * never pinned or archived.
 */

const IDEA_ID = /^(reels|carousels|explainers|stories|last_few_days|reel_ai_drama|field_notes|ai_events|ai_trivia|real_or_ai|wild_card):[A-Za-z_]+:[^\s]{1,2000}$/;

export type QueueAction =
  | { action: 'pin' | 'unpin' | 'archive'; vertical: Vertical; ideaId: string }
  | ({ action: 'place'; vertical: Vertical; ideaId: string; aboveId: string | null; belowId: string | null; up: boolean } & PoolFollow)
  | ({ action: 'reorder-pins'; vertical: Vertical; order: string[] } & PoolFollow);

/**
 * A drag on an evergreen pool also sends the pool's order as the person now sees it and the next slot, so the
 * schedule follows (lib/content-type/pool-follow.ts). Optional: older pages send neither.
 */
export type PoolFollow = { poolOrder?: string[]; nextSlot?: { nyDate: string; slot: string } | null };

export function parseQueueAction(body: unknown): QueueAction {
  const b = (body ?? {}) as Record<string, unknown>;
  // Every type's pool is on the shared queue (lib/content-type/config.ts), so every type takes pins, drags and archives.
  if (typeof b.vertical !== 'string' || !configFor(b.vertical)) throw new Error('Unknown content type.');
  const vertical = b.vertical as Vertical;
  // `card`: an idea, or a made post's own row (postMoveId), which only drags.
  const idea = (v: unknown, what: string, card = false) => {
    if (typeof v !== 'string' || !IDEA_ID.test(v) || !(isPostMoveId(v) ? card && isPostMoveId(v, vertical) : ideaOfType(vertical, v))) throw new Error(`Unknown ${what}.`);
    return v;
  };
  const neighbour = (v: unknown) => (v == null ? null : idea(v, 'neighbour', true));
  const follow = (): PoolFollow => {
    if (b.poolOrder == null) return {};
    if (!Array.isArray(b.poolOrder) || b.poolOrder.length > 400) throw new Error('poolOrder must be a list of ideas.');
    const n = b.nextSlot as { nyDate?: unknown; slot?: unknown } | null | undefined;
    const nextSlot = n && typeof n.nyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.nyDate) && typeof n.slot === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(n.slot) ? { nyDate: n.nyDate, slot: n.slot } : null;
    return { poolOrder: b.poolOrder.map((x) => idea(x, 'idea', true)), nextSlot };
  };
  switch (b.action) {
    case 'pin': case 'unpin': case 'archive':
      return { action: b.action, vertical, ideaId: idea(b.ideaId, 'idea') };
    case 'place':
      return { action: 'place', vertical, ideaId: idea(b.ideaId, 'idea', true), aboveId: neighbour(b.aboveId), belowId: neighbour(b.belowId), up: b.up === true, ...follow() };
    case 'reorder-pins':
      if (!Array.isArray(b.order) || b.order.length > 200) throw new Error('order must be a list of ideas.');
      return { action: 'reorder-pins', vertical, order: b.order.map((x) => idea(x, 'idea')), ...follow() };
    default:
      throw new Error('action must be pin, unpin, place, archive or reorder-pins.');
  }
}

/**
 * A drag's key from the queue as the dataset shows it now. A neighbour that is gone (or pinned) counts as the end of the
 * list. A made post's own row as a neighbour: its key is read off the pool list itself (pool-view poolRows, the rows the
 * page draws), whose ideas carry the same effective scores (unpinnedEffective).
 */
export function keyFor(dataset: HubDataset, move: Extract<QueueAction, { action: 'place' }>, now = new Date()): number {
  const moves = (dataset.adjustments ?? []).filter((a) => a.vertical === move.vertical);
  if ([move.aboveId, move.belowId].some((id) => id != null && isPostMoveId(id))) {
    const model = typeHubModel(dataset, move.vertical, now);
    const rows = poolRows(model, now, { posts: dataset.posts.filter((p) => p.vertical === move.vertical), dayQuotas: dataset.dayQuotas ?? null, adjustments: moves });
    const effective = (id: string | null) => (id == null ? undefined : rows.find((r) => poolRowKey(r) === id && !(r.idea && r.pinned))?.effective);
    return dropKeyBetween(effective(move.aboveId), effective(move.belowId), move.up);
  }
  const queued = unpinnedEffective(dataset.ideas.filter((i) => i.vertical === move.vertical), moves);
  const effective = (id: string | null) => (id == null || !queued.has(id) ? undefined : queued.get(id));
  return dropKeyBetween(effective(move.aboveId), effective(move.belowId), move.up);
}

export async function recordQueueAction(move: QueueAction, by: string, dataset: HubDataset): Promise<void> {
  const q = (text: string, params?: unknown[]) => dbQuery(text, params as never) as never;
  switch (move.action) {
    case 'pin': {
      // A typed-in Text on Screen idea with no net score cannot be copied onto tonight's slate: say so now, not as "not in the pool" at 1 AM.
      const id = move.vertical === 'reels' ? /^reels:idea:([0-9a-f-]{36})$/.exec(move.ideaId)?.[1] : undefined;
      if (id && (await isUnscoredSeed(id))) throw Object.assign(new Error('No bucket cleared its bar, so the night has nothing to make it from.'), { status: 409 });
      return pinIdea(q, move.vertical, move.ideaId, by);
    }
    case 'unpin': return unpinIdea(q, move.vertical, move.ideaId);
    case 'archive': {
      await archiveIdea(q, move.vertical, move.ideaId, by);
      // Wild Card's engine keeps its own idea rows (wild_card.ideas): an archived idea is cut there too, so no night makes it.
      if (move.vertical === 'wild_card') await (await import('@/lib/wild-card/db/ideas')).cutArchivedIdea(q, move.ideaId);
      return;
    }
    case 'place':
      // D3: a drag never unpins. A pinned card is reordered among the pins (reorder-pins), never placed.
      if (pinnedNow((dataset.adjustments ?? []).filter((a) => a.vertical === move.vertical), move.ideaId)) {
        throw Object.assign(new Error('A pinned card moves only among the pins. Unpin it to move it among the rest.'), { status: 409 });
      }
      return placeIdea(q, move.vertical, move.ideaId, keyFor(dataset, move), by);
    case 'reorder-pins': return reorderPins(q, move.vertical, move.order, by);
  }
}
