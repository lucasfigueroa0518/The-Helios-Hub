import type { IdeaAdjustment, MoveTag } from '@/lib/social-hub/views/moves';

/**
 * The idea pool standard's pure core (spec 2026-10-21-idea-pool-standard-design).
 *
 * Everything a person does to an idea is a row in social_hub.idea_adjustments.
 * This file turns ideas and those rows into the queue: pinned ideas first (in
 * the order pinned), then everything else by effective score, where a dragged
 * idea's effective score is the key its drop left it at and any other idea's
 * is its machine score. The machine score is never rewritten. Type-only
 * imports, so night workers import it without Next, Jev or a database.
 */

/** Open ideas a type keeps (Stories: per series). Pinned, Yours, Placed and Generated ideas are never dropped for it. */
export const POOL_CAP = 30;

/** A drop lands this far above or below its neighbour's effective score. */
const STEP = 0.01;

export type QueueItem = { id: string; score: number | null };

export type QueuedIdea<T> = { item: T; rank: number; pinned: boolean; placed: boolean; effective: number | null };

/** Archive is permanent: any archive row hides the idea. */
export function isArchived(moves: readonly Pick<IdeaAdjustment, 'ideaId' | 'kind'>[], ideaId: string): boolean {
  return moves.some((m) => m.ideaId === ideaId && m.kind === 'archive');
}

/**
 * The queue, best first. `moves` are the active rows, oldest first. Pins
 * (a `pin`, or an old `promote`) lead in the order they were made; a `place`
 * on a pinned idea is ignored while it stays pinned. An old `demote` row still sinks its idea to the bottom (the latest of
 * an idea's pin, promote and demote rows wins); nothing makes new ones. Rows on ideas absent from `items` change nothing.
 * Ties keep the order `items` came in.
 *
 * `lead` (Lucas, 2026-10-26) is the last run's picks, best first: they sit at the top of the unpinned list, each a
 * step above the best other idea, so a drag lands between real neighbours and its key stays on the score scale.
 * A pin, a drag or an old demote on a lead idea wins over its lead place.
 */
export function queueOrder<T extends QueueItem>(items: readonly T[], moves: readonly IdeaAdjustment[], lead: readonly string[] = []): QueuedIdea<T>[] {
  const here = new Set(items.map((i) => i.id));
  const archived = new Set(moves.filter((m) => m.kind === 'archive' && here.has(m.ideaId)).map((m) => m.ideaId));
  const pinAt = new Map<string, number>();
  const key = new Map<string, number>();
  const sunk = new Set<string>();
  moves.forEach((m, order) => {
    if (!here.has(m.ideaId)) return;
    if (m.kind === 'pin' || m.kind === 'promote') {
      pinAt.set(m.ideaId, pinAt.get(m.ideaId) ?? order);
      sunk.delete(m.ideaId);
    } else if (m.kind === 'demote') {
      pinAt.delete(m.ideaId);
      sunk.add(m.ideaId);
    } else if (m.kind === 'place' && m.sortKey != null) key.set(m.ideaId, m.sortKey);
  });
  const live = items.filter((i) => !archived.has(i.id));
  const pinned = live.filter((i) => pinAt.has(i.id)).sort((a, b) => pinAt.get(a.id)! - pinAt.get(b.id)!);
  const leadAt = new Map(lead.filter((id) => here.has(id) && !pinAt.has(id) && !key.has(id) && !sunk.has(id)).map((id, i, all) => [id, all.length - i]));
  const unpinned = live.filter((i) => !pinAt.has(i.id));
  // From machine scores only: a drag above the lead keeps its key above it on the next read.
  const top = Math.max(...unpinned.filter((i) => !leadAt.has(i.id) && !key.has(i.id)).map((i) => i.score ?? -Infinity));
  const above = Number.isFinite(top) ? top : Math.max(0, ...unpinned.map((i) => i.score ?? 0));
  const rest = unpinned
    .map((item, order) => ({ item, order, effective: leadAt.has(item.id) ? round(above + STEP * leadAt.get(item.id)!) : key.get(item.id) ?? item.score }))
    .sort((a, b) => (b.effective ?? -Infinity) - (a.effective ?? -Infinity) || a.order - b.order);
  const out: QueuedIdea<T>[] = pinned.map((item) => ({ item, rank: 0, pinned: true, placed: false, effective: item.score }));
  for (const r of rest.filter((x) => !sunk.has(x.item.id))) out.push({ item: r.item, rank: 0, pinned: false, placed: key.has(r.item.id), effective: r.effective });
  for (const r of rest.filter((x) => sunk.has(x.item.id))) out.push({ item: r.item, rank: 0, pinned: false, placed: false, effective: r.effective });
  return out.map((q, i) => ({ ...q, rank: i + 1 }));
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * A made post with no idea row (Stories sets, Last Few Days, AI Events, Carousels without a story, Field Notes date
 * posts; pool R7) in the moves (D2/D7, 2026-12-15): `<vertical>:made:<post id>`. It has the moves' idea-id shape, so a
 * drag on it is a `place` row like an idea's, and the pool list and the booking follow read it back. Nothing makes a
 * post row, so no night reads it (nightQueue's prefixes never match it) and a night's finishPlacements leaves it.
 */
export const postMoveId = (vertical: string, postId: string): string => `${vertical}:made:${postId}`;

/** Whether a move's id names a made post's own row (postMoveId), and of which type. */
export function isPostMoveId(id: string, vertical?: string): boolean {
  const at = id.indexOf(':made:');
  return at > 0 && (vertical == null ? !id.slice(0, at).includes(':') : id.slice(0, at) === vertical);
}

/** The post id inside a postMoveId, or null. */
export function postIdOfMove(id: string): string | null {
  const at = id.indexOf(':made:');
  return at > 0 && !id.slice(0, at).includes(':') ? id.slice(at + ':made:'.length) || null : null;
}

/** Each id's latest drag key among `moves` (active rows, oldest first). Used for post rows, which are never pinned. */
export function placeKeys(moves: ReadonlyArray<{ ideaId: string; kind: string; sortKey?: number | null }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of moves) if (m.kind === 'place' && m.sortKey != null) out.set(m.ideaId, m.sortKey);
  return out;
}

/**
 * Made posts' own rows among themselves (pool R7; D7/D9, 2026-12-15): best effective first (a drag's key, else the
 * post's score), unscored last, then newest made, then id. The pool list (pool-view placePosts) and Wild Card's own fill
 * (lib/wild-card/hub/schedule.ts) both order by this, so its slots follow the list.
 */
export function byPostRowOrder<T>(list: readonly T[], of: (x: T) => { id: string; effective: number | null; madeAt: string | null }): T[] {
  return [...list].sort((x, y) => {
    const a = of(x);
    const b = of(y);
    return (b.effective ?? -Infinity) - (a.effective ?? -Infinity) || (b.madeAt ?? '').localeCompare(a.madeAt ?? '') || a.id.localeCompare(b.id);
  });
}

/** Whether an idea is pinned now: its latest pin, promote or demote row is a pin or promote. */
export function pinnedNow(moves: ReadonlyArray<{ ideaId: string; kind: string }>, ideaId: string): boolean {
  let pinned = false;
  for (const m of moves) {
    if (m.ideaId !== ideaId) continue;
    if (m.kind === 'pin' || m.kind === 'promote') pinned = true;
    else if (m.kind === 'demote' || m.kind === 'archive') pinned = false;
  }
  return pinned;
}

/**
 * Each unpinned idea's effective score (its drag key, else its machine score, lead picks a step above): the numbers a
 * drop's key is worked out between. The one place both the server (idea-queue keyFor) and the pool list (pool-view, for
 * where a dragged post row sorts among the ideas) read them, so the two agree.
 */
export function unpinnedEffective<T extends QueueItem & { runPick?: number | null }>(ideas: readonly T[], moves: readonly IdeaAdjustment[]): Map<string, number | null> {
  return new Map(queueOrder(ideas, moves, runLead(ideas)).filter((q) => !q.pinned).map((q) => [q.item.id, q.effective]));
}

/** The last run's picks as queueOrder's `lead`, best first (ideas carry `runPick`, 0 first; Text on Screen sets it). */
export function runLead(ideas: ReadonlyArray<{ id: string; runPick?: number | null }>): string[] {
  return ideas.filter((i) => i.runPick != null).sort((a, b) => a.runPick! - b.runPick!).map((i) => i.id);
}

/**
 * The lead for a page's queue: ideas with content already made lead (newest made first), then the last run's picks.
 * A made idea has no better score than the rest, so without this it sinks to wherever its machine score falls.
 * Ideas on a curriculum follow, in teaching order.
 */
export function poolLead(ideas: ReadonlyArray<{ id: string; runPick?: number | null; hasContent?: boolean; state?: string; generatedAt?: string | null; curriculumRank?: number | null }>): string[] {
  const made = ideas
    .filter((i) => i.hasContent && (i.state === 'idea_only' || i.state === 'content_ready'))
    .sort((a, b) => (b.generatedAt ?? '').localeCompare(a.generatedAt ?? ''))
    .map((i) => i.id);
  // a vertical with a curriculum (Explainers' syllabus) lists its ideas in teaching order, not by score
  const taught = ideas.filter((i) => i.curriculumRank != null).sort((a, b) => a.curriculumRank! - b.curriculumRank!).map((i) => i.id);
  const taken = new Set(made);
  return [...made, ...[...runLead(ideas), ...taught].filter((id) => !taken.has(id) && (taken.add(id), true))];
}

/**
 * Where a dragged idea sorts. `others` are the effective scores of the
 * unpinned list without the dragged idea, in display order; `index` is where
 * it was dropped among them; `up` is whether it moved toward the top. Up lands
 * 0.01 above the idea now below it, down 0.01 below the idea now above it;
 * where that would cross a neighbour (a gap under 0.02) it takes the midpoint.
 * Equal neighbours cannot be split by a number: the idea lands next to them.
 */
export function dropKey(others: readonly (number | null)[], index: number, up: boolean): number {
  const hasAbove = index > 0;
  const hasBelow = index < others.length;
  const hi = hasAbove ? others[index - 1] ?? null : null;
  const lo = hasBelow ? others[index] ?? null : null;
  if (!hasAbove && !hasBelow) return 0;
  if (!hasAbove) return round((lo ?? 0) + STEP); // the top
  if (!hasBelow) return round((hi ?? 0) - STEP); // the bottom
  if (hi == null && lo == null) return up ? STEP : 0;
  if (hi == null) return round(lo! + STEP);
  if (lo == null) return round(hi - STEP);
  if (hi - lo > 2 * STEP) return round(up ? lo + STEP : hi - STEP);
  return round((hi + lo) / 2);
}

/**
 * The ideas a type's refill drops to hold the cap: everything ranked past the first `cap` that is not protected. Protected
 * ideas below the line are kept, so the pool can pass the cap; they never push an idea inside the cap out.
 */
export function capOverflow<T extends QueueItem>(queued: readonly QueuedIdea<T>[], cap: number, isProtected: (q: QueuedIdea<T>) => boolean): T[] {
  return queued.slice(cap).filter((q) => !isProtected(q)).map((q) => q.item);
}

/** The key for a drop between two neighbours the caller saw (either may be absent: the top or the bottom of the list). */
export function dropKeyBetween(above: number | null | undefined, below: number | null | undefined, up: boolean): number {
  const others: Array<number | null> = [];
  if (above !== undefined) others.push(above);
  if (below !== undefined) others.push(below);
  return dropKey(others, above !== undefined ? 1 : 0, up);
}

/**
 * The chip a hand-moved idea carries in the queue: Pinned (or why the night could not
 * make it), or Placed. Ideas absent from `present` (gone from the pool) get none.
 */
export function queueTags(moves: readonly IdeaAdjustment[], present: ReadonlySet<string>): Map<string, MoveTag> {
  const tags = new Map<string, MoveTag>();
  for (const m of moves) {
    if (!present.has(m.ideaId)) continue;
    if (m.kind === 'demote') tags.set(m.ideaId, { kind: 'demoted', text: 'Demoted' });
    else if (m.kind === 'archive') tags.delete(m.ideaId);
    else if (m.kind === 'place') { if (!tags.has(m.ideaId) || tags.get(m.ideaId)!.kind === 'placed') tags.set(m.ideaId, { kind: 'placed', text: 'Placed' }); }
    else tags.set(m.ideaId, m.skipReason != null ? { kind: 'cant', text: `Can’t be made: ${m.skipReason}` } : { kind: 'pinned', text: 'Pinned' });
  }
  return tags;
}

/**
 * A night worker's own list in the queue's order, without disturbing how the worker ranks otherwise. Archived ideas are
 * dropped; pins lead in the order pinned; each placed idea is inserted where its key sorts among the others' scores;
 * everything else keeps the order given. Ids must be in one space (`ids` and `idOf` agree).
 */
export function orderForNight<T>(
  list: readonly T[],
  idOf: (x: T) => string,
  scoreOf: (x: T) => number | null,
  night: { pins: readonly string[]; placed: ReadonlyMap<string, number>; archived: ReadonlySet<string>; demoted?: ReadonlySet<string> },
): T[] {
  const live = list.filter((x) => !night.archived.has(idOf(x)));
  const pinOrder = new Map(night.pins.map((id, i) => [id, i]));
  const pinned = live.filter((x) => pinOrder.has(idOf(x))).sort((a, b) => pinOrder.get(idOf(a))! - pinOrder.get(idOf(b))!);
  const rest = live.filter((x) => !pinOrder.has(idOf(x)) && !night.demoted?.has(idOf(x)));
  const sunk = live.filter((x) => !pinOrder.has(idOf(x)) && night.demoted?.has(idOf(x)));
  const placed = rest.filter((x) => night.placed.has(idOf(x))).sort((a, b) => night.placed.get(idOf(b))! - night.placed.get(idOf(a))!);
  const out = rest.filter((x) => !night.placed.has(idOf(x)));
  const effective = (o: T) => night.placed.get(idOf(o)) ?? scoreOf(o) ?? -Infinity;
  for (const x of placed) {
    const key = night.placed.get(idOf(x))!;
    const at = out.findIndex((o) => effective(o) < key);
    out.splice(at < 0 ? out.length : at, 0, x);
  }
  return [...pinned, ...out, ...sunk];
}

/** A night's view of a type's queue, by native id: pins in the order pinned, dragged keys, archived and (old) demoted ideas. */
export type NightQueue = { pins: string[]; placed: Map<string, number>; archived: Set<string>; demoted: Set<string> };

export const EMPTY_NIGHT: NightQueue = { pins: [], placed: new Map(), archived: new Set(), demoted: new Set() };

/**
 * A type's queue for its night worker, from its active moves (oldest first), with each idea id's `prefix` stripped (moves
 * on other prefixes are ignored). The same rule as views/moves tonightMoves (every type is on the queue; Field Notes,
 * Last Few Days and AI Events read it through here, Tommy, 2026-11-16). A pin with a recorded skip steps
 * aside; an archived idea is never pinned or placed; a pin outranks a placement.
 */
export function nightQueue(
  moves: ReadonlyArray<{ ideaId: string; kind: string; sortKey?: number | null; skipReason?: string | null }>,
  prefix = '',
): NightQueue {
  const mine = moves.filter((m) => m.ideaId.startsWith(prefix)).map((m) => ({ ...m, id: m.ideaId.slice(prefix.length) }));
  const archived = new Set(mine.filter((m) => m.kind === 'archive').map((m) => m.id));
  const lastPin = new Map<string, { skipReason?: string | null }>();
  const demoted = new Set<string>();
  for (const m of mine) {
    if (m.kind === 'pin' || m.kind === 'promote') { lastPin.delete(m.id); lastPin.set(m.id, m); demoted.delete(m.id); }
    else if (m.kind === 'demote') { lastPin.delete(m.id); demoted.add(m.id); }
  }
  const pins = [...lastPin.entries()].filter(([id, m]) => m.skipReason == null && !archived.has(id)).map(([id]) => id);
  const placed = new Map<string, number>();
  for (const m of mine) if (m.kind === 'place' && m.sortKey != null && !lastPin.has(m.id) && !archived.has(m.id)) placed.set(m.id, m.sortKey);
  return { pins, placed, archived, demoted: new Set([...demoted].filter((id) => !archived.has(id))) };
}

/**
 * The queue as a page shows it: the cap's overflow removed (lowest-ranked unprotected ideas), so a type whose pool is not
 * stored by us (a scored slate, a run's shortlist) still shows no more than POOL_CAP open ideas. Pinned, dragged, yours and
 * made ideas are protected, so a pool full of them shows more.
 */
export function capQueued<T extends QueueItem & { yours?: boolean; hasContent?: boolean }>(queued: readonly QueuedIdea<T>[], cap = POOL_CAP): QueuedIdea<T>[] {
  const drop = new Set(capOverflow(queued, cap, (q) => q.pinned || q.placed || q.item.yours === true || q.item.hasContent === true));
  return queued.filter((q) => !drop.has(q.item));
}

/**
 * Today's slots from the list as the person sees it (Lucas, 2026-10-26): what is already booked or posted keeps its
 * place, and the rest are the top of the list, in its order, until the day's slots are full.
 */
export function slotsFromOrder<T>(ordered: readonly T[], booked: (x: T) => boolean, slots: number): T[] {
  const held = ordered.filter(booked);
  return [...held, ...ordered.filter((x) => !booked(x))].slice(0, Math.max(slots, 0));
}
