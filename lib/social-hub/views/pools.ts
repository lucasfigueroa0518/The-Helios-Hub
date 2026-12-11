import { isStoryVertical } from '@/lib/social-hub/story-types';
import { VERTICAL_IDS } from '@/lib/social-hub/verticals';
import type { HubIdea, IdeaState, Vertical } from '@/lib/social-hub/types';
import { capQueued } from '@/lib/social-hub/queue';
import { curriculumLead, ringQueue } from '@/lib/social-hub/ring';
import { movesFor, type IdeaAdjustment } from '@/lib/social-hub/views/moves';
import type { HubPost } from '@/lib/social-hub/types';
import { ideaOwns } from '@/lib/social-hub/views/day-rank';
import { isRejected } from '@/lib/social-hub/views/state';
import { poolRowState } from '@/lib/content-type/pool-rules';

/**
 * Idea pools (BRIEFS.md §1, REVISIONS C6): how full each type's tank is and
 * what's next. Each type keeps its own score scale, so scores are never
 * compared across types, only ranked within one.
 */

/** Every pool refills at least nightly; three days without one means its run has stopped (Last Few Days and AI Events refill less often). */
export const POOL_STALE_MS = 3 * 86_400_000;

/** Last Few Days refills twice a week (Friday to Tuesday is four days), so its pool is stale only after five. */
const LFD_STALE_MS = 5 * 86_400_000;

/** AI Events ranks its pool once a week (Sunday noon), Field Notes runs one or two a week, and Wild Card brainstorms only on nights its stock is short, so each is stale only after eight days. */
export const AI_EVENTS_STALE_MS = 8 * 86_400_000;

export function poolStale(lastRefill: string | null | undefined, now: Date, vertical?: Vertical): boolean {
  const limit = vertical === 'last_few_days' ? LFD_STALE_MS : (vertical === 'ai_events' || vertical === 'field_notes' || vertical === 'wild_card') ? AI_EVENTS_STALE_MS : POOL_STALE_MS;
  return Boolean(lastRefill) && now.getTime() - Date.parse(lastRefill!) > limit;
}

export const IDEA_STATE_LABEL: Record<IdeaState, string> = {
  idea_only: 'Idea',
  content_ready: 'Content ready',
  on_deck: 'Scheduled',
  published: 'Posted',
  retired: 'Retired',
  skipped: 'Skipped',
};

/** Ideas that can still become a post. */
const OPEN: ReadonlySet<IdeaState> = new Set(['idea_only', 'content_ready']);

export type PoolSummary = {
  vertical: Vertical;
  open: number;
  ready: number;
  next: HubIdea[];
  lastRefill: string | null;
  scoreLabel: string | null;
};

/** Open ideas with content already made lead the pool, whatever their score (a made idea must not sink to the bottom). */
const madeOpen = (i: HubIdea) => (i.hasContent && OPEN.has(i.state) ? 1 : 0);

/** Curriculum order first (fundamentals before depth), ideas off the curriculum after it. */
const rankOf = (i: HubIdea) => i.curriculumRank ?? Infinity;

export function rankIdeas(ideas: readonly HubIdea[]): HubIdea[] {
  return [...ideas].sort((a, b) => madeOpen(b) - madeOpen(a) || rankOf(a) - rankOf(b) || (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.title.localeCompare(b.title));
}

/** Ideas whose posts are built from the whole list (each post uses many), so no one idea fills a slot. */
export const WHOLE_LIST_TYPES: ReadonlySet<Vertical> = new Set(['last_few_days', 'ai_events']);

/** Post statuses that mean the idea is made: it has content (ready), is booked, posting or posted. */
export const MADE_STATUSES: ReadonlySet<string> = new Set(['ready', 'scheduled', 'publishing', 'published']);

/**
 * The one definition of "an idea on the Ideas list" (the type page's Ideas tab and the home card count both use it):
 * not archived, not held out, not retired or skipped, and not owning a made post (ready, booked, posting or posted,
 * not rejected). Last Few Days and AI Events build each post from the whole list, so their made items stay listed.
 */
export function ideasListKeeps(vertical: Vertical, posts: readonly HubPost[] = [], adjustments: readonly IdeaAdjustment[] = []): (idea: HubIdea) => boolean {
  const archived = new Set(adjustments.filter((a) => a.vertical === vertical && a.kind === 'archive').map((a) => a.ideaId));
  const wholeList = WHOLE_LIST_TYPES.has(vertical);
  const made = wholeList ? [] : posts.filter((p) => p.vertical === vertical && MADE_STATUSES.has(p.status) && !isRejected(p));
  return (idea) => {
    if (archived.has(idea.id) || idea.hold === 'excluded' || idea.state === 'retired' || idea.state === 'skipped') return false;
    if (made.some((p) => ideaOwns(idea, p))) return false;
    const row = poolRowState(idea);
    return row === 'idea' || row === 'making' || row === 'failed' || (wholeList && (row === 'ready' || row === 'scheduled'));
  };
}

/** A type's pool for the home card: counted with the Ideas tab's definition (ideasListKeeps) when posts are passed. */
export function poolSummary(ideas: readonly HubIdea[], vertical: Vertical, posts?: readonly HubPost[], adjustments?: readonly IdeaAdjustment[]): PoolSummary {
  const mine = ideas.filter((i) => i.vertical === vertical);
  const keeps = posts ? ideasListKeeps(vertical, posts, adjustments) : () => true;
  const open = rankIdeas(mine.filter((i) => OPEN.has(i.state) && keeps(i)));
  const lastRefill = mine.map((i) => i.createdAt ?? i.generatedAt).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;
  return {
    vertical,
    open: open.length,
    ready: open.filter((i) => i.state === 'content_ready').length,
    next: open.slice(0, 3),
    lastRefill,
    scoreLabel: mine[0]?.scoreLabel ?? null,
  };
}

/** How often a type's pool normally refills, for the stale note ("it normally refills …"). */
export const REFILL_CADENCE: Record<Vertical, string> = {
  reels: 'every night',
  explainers: 'every night',
  carousels: 'every night',
  stories: 'every night',
  ai_trivia: 'every night',
  real_or_ai: 'every night',
  last_few_days: 'twice a week',
  ai_events: 'every Sunday at noon',
  field_notes: 'on each run (one or two a week)',
  reel_ai_drama: 'every night at 10 PM while fewer than five pitches wait',
  wild_card: 'every night at 1 AM while fewer than 10 posts are in stock',
};

export function poolSummaries(ideas: readonly HubIdea[], posts?: readonly HubPost[], adjustments?: readonly IdeaAdjustment[]): PoolSummary[] {
  return VERTICAL_IDS.map((v) => poolSummary(ideas, v, posts, adjustments));
}

export type PoolFilter = 'open' | 'ready' | 'all';

/** A type's pool as the queue: pinned ideas first, then everything by score or where a drag left it; archived ideas gone (2026-10-21 pool standard). */
export function poolList(ideas: readonly HubIdea[], vertical: Vertical, filter: PoolFilter, adjustments: readonly IdeaAdjustment[] = []): HubIdea[] {
  const mine = ideas.filter((i) => i.vertical === vertical);
  const kept = filter === 'all' ? mine : filter === 'ready' ? mine.filter((i) => i.state === 'content_ready') : mine.filter((i) => OPEN.has(i.state));
  const moves = movesFor(adjustments, vertical);
  // One order everywhere (slot ring, Tommy 2026-11-28 S1/S4): pins, drags, score, a tie to the made idea. A made idea no
  // longer leads on being made (it replaces the made-first lead of 2026-11-01).
  const queue = (list: readonly HubIdea[]) => ringQueue(rankIdeas(list).map((idea) => ({ id: idea.id, score: idea.score, made: idea.hasContent === true && OPEN.has(idea.state), idea, yours: idea.yours, hasContent: idea.hasContent })), moves, curriculumLead(list));
  if (filter === 'all') return queue(kept).map((q) => q.item.idea);
  // At most 30 open ideas per type (a Stories-format type: per series, one each since SS-1); pinned, dragged, yours and made ideas are never cut.
  const groups = new Map<string, HubIdea[]>();
  for (const idea of rankIdeas(kept)) groups.set(isStoryVertical(vertical) ? idea.group ?? '' : '', [...(groups.get(isStoryVertical(vertical) ? idea.group ?? '' : '') ?? []), idea]);
  return [...groups.values()].flatMap((list) => capQueued(queue(list)).map((q) => q.item.idea));
}
