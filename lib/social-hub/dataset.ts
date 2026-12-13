import { carouselIdeas, carouselPosts } from '@/lib/social-hub/adapters/carousels';
import { explainerIdeas, explainerPosts } from '@/lib/social-hub/adapters/explainers';
import { reelIdeas, reelPosts } from '@/lib/social-hub/adapters/reels';
import { storyIdeas, storyPosts } from '@/lib/social-hub/adapters/stories';
import { lfdIdeas, lfdPosts } from '@/lib/social-hub/adapters/last-few-days';
import { aiEventsIdeas, aiEventsPosts } from '@/lib/social-hub/adapters/ai-events';
import { fieldNotesIdeas, fieldNotesPosts } from '@/lib/social-hub/adapters/field-notes';
import { dramaIdeas, dramaPosts } from '@/lib/social-hub/adapters/reel-ai-drama';
import { wildCardIdeas, wildCardPosts } from '@/lib/social-hub/adapters/wild-card';
import type { WildCardRead } from '@/lib/social-hub/queries/wild-card';
import type { ReelAiDramaRead } from '@/lib/social-hub/queries/reel-ai-drama';
import type { LfdRead } from '@/lib/social-hub/queries/last-few-days';
import type { AiEventsRead, AiEventsWeek } from '@/lib/social-hub/queries/ai-events';
import type { FieldNotesRead } from '@/lib/social-hub/queries/field-notes';
import type { DayQuotas, IdeaAdjustment } from '@/lib/social-hub/views/day-rank';
import type { CarouselsRead } from '@/lib/social-hub/queries/carousels';
import type { ExplainersRead } from '@/lib/social-hub/queries/explainers';
import type { ReelsRead } from '@/lib/social-hub/queries/reels';
import { storiesFor, type StoriesRead } from '@/lib/social-hub/queries/stories';
import { allocate, itemCosts, withItemCosts, type CostLedger, type ItemCosts } from '@/lib/social-hub/cost';
import { agreement, buildLedger, type CostReads } from '@/lib/social-hub/queries/costs';
import { dedupeSources } from '@/lib/social-hub/sources';
import type { AccountRead } from '@/lib/social-hub/queries/account';
import type { OffHubRead } from '@/lib/social-hub/queries/off-hub';
import type { HubIdea, HubPost, HubSource, Vertical } from '@/lib/social-hub/types';

export type VerticalReads = {
  reels: ReelsRead | Error;
  explainers: ExplainersRead | Error;
  carousels: CarouselsRead | Error;
  /** Morning Download's part of the Stories engine read (SS-1: queries/stories.ts storiesFor). */
  stories: StoriesRead | Error;
  /** Are you smarter than AI? and Real or AI?: their parts of the same read. Optional: a caller that leaves them out shows none. */
  ai_trivia?: StoriesRead | Error;
  real_or_ai?: StoriesRead | Error;
  /** Optional: a caller that reads only the first four types (older fixtures) shows no Last Few Days posts. */
  last_few_days?: LfdRead | Error;
  /** Optional the same way: a caller that leaves it out shows no AI Events posts or pool. */
  ai_events?: AiEventsRead | Error;
  /** And Field Notes. */
  field_notes?: FieldNotesRead | Error;
  /** Optional the same way: a caller that leaves it out shows no AI Drama posts or pitches. */
  reel_ai_drama?: ReelAiDramaRead | Error;
  /** And Wild Card. */
  wild_card?: WildCardRead | Error;
};

export type HubDataset = {
  posts: HubPost[];
  ideas: HubIdea[];
  sources: HubSource[];
  /** A vertical whose read failed shows an error note; the rest of the hub still works. */
  errors: Array<{ vertical: Vertical; message: string }>;
  /** Set when a connection timeout was replaced with the last good read, or when there was nothing to show. */
  staleNote?: string;
  /** The allocated ledger (§8a); null when the cost reads failed. */
  cost: CostLedger | null;
  /** Cost read failures, shown as failed notes. */
  costNotes: string[];
  /** Denormalized totals that disagree with their rows (`agreement()`): informational, not a failure. */
  costChecks?: string[];
  /** Newest quota message the publishers logged, if any (Content House header). */
  latestQuota: { text: string | null; at: string | null } | null;
  /** `social_hub` account tables: absent until applied (Phase 2), then filled by the collector. */
  account: AccountRead;
  /** Today's Promote / Demote moves (lib/social-hub/views/day-rank.ts). */
  adjustments?: IdeaAdjustment[];
  /** Each type's posts per day, for its quota candidates. */
  dayQuotas?: DayQuotas | null;
  /** Whether Last Few Days is Live (D16: stateOf(auto_run, publishing_live); false when unreadable): Hard publish only then. */
  lfdPublishingLive?: boolean;
  /** Whether AI Events is Live (D16: stateOf(auto_run, publishing_live); false when unreadable): Hard publish only then. */
  aiEventsPublishingLive?: boolean;
  /** Whether Field Notes is Live (D16: stateOf(auto_run, publishing_live); false when unreadable): Hard publish only then. */
  fieldNotesPublishingLive?: boolean;
  /** The week the AI Events pool shows, and whether Pin / Exclude still change it; null when unread. */
  aiEventsWeek?: AiEventsWeek | null;
  /** Posts made outside the hub and Meta ad spend (lib/social-hub/queries/off-hub.ts); never in `posts`, rankings or pools. */
  offHub?: OffHubRead;
  loadedAt: string;
};

function adapt(reads: VerticalReads, vertical: Vertical): { posts: HubPost[]; ideas: HubIdea[] } | Error {
  switch (vertical) {
    case 'reels': {
      const r = reads.reels;
      return r instanceof Error ? r : { posts: reelPosts(r), ideas: reelIdeas(r.ideas) };
    }
    case 'explainers': {
      const r = reads.explainers;
      return r instanceof Error ? r : { posts: explainerPosts(r), ideas: explainerIdeas(r.topics) };
    }
    case 'carousels': {
      const r = reads.carousels;
      return r instanceof Error ? r : { posts: carouselPosts(r), ideas: carouselIdeas(r.ideas) };
    }
    case 'stories':
    case 'ai_trivia':
    case 'real_or_ai': {
      const r = reads[vertical];
      if (!r) return { posts: [], ideas: [] };
      if (r instanceof Error) return r;
      // Each type keeps only its own series, whatever read it was handed (storiesFor is idempotent).
      const own = storiesFor(r, vertical);
      return { posts: storyPosts(own), ideas: storyIdeas(own.pool) };
    }
    case 'last_few_days': {
      const r = reads.last_few_days;
      if (!r) return { posts: [], ideas: [] };
      return r instanceof Error ? r : { posts: lfdPosts(r), ideas: lfdIdeas(r.latestRun, r.seeds) };
    }
    case 'ai_events': {
      const r = reads.ai_events;
      if (!r) return { posts: [], ideas: [] };
      return r instanceof Error ? r : { posts: aiEventsPosts(r), ideas: aiEventsIdeas(r) };
    }
    case 'field_notes': {
      const r = reads.field_notes;
      if (!r) return { posts: [], ideas: [] };
      return r instanceof Error ? r : { posts: fieldNotesPosts(r), ideas: fieldNotesIdeas(r) };
    }
    case 'reel_ai_drama': {
      const r = reads.reel_ai_drama;
      if (!r) return { posts: [], ideas: [] };
      return r instanceof Error ? r : { posts: dramaPosts(r), ideas: dramaIdeas(r.pitches) };
    }
    case 'wild_card': {
      const r = reads.wild_card;
      if (!r) return { posts: [], ideas: [] };
      return r instanceof Error ? r : { posts: wildCardPosts(r), ideas: wildCardIdeas(r) };
    }
  }
}

const ORDER: Vertical[] = ['reels', 'explainers', 'carousels', 'stories', 'ai_trivia', 'real_or_ai', 'last_few_days', 'ai_events', 'field_notes', 'reel_ai_drama', 'wild_card'];

/**
 * The cost half of the dataset, built on its own so it can be cached apart
 * from the content (views/cached-dataset.ts): an action changes a post, not
 * what it cost, so it should not re-read and re-allocate the whole ledger.
 */
export type CostPart = { kind: 'cost-part'; ledger: CostLedger | null; items: ItemCosts | null; notes: string[]; checks?: string[] };

export function buildCostPart(costReads: CostReads | Error | null): CostPart {
  const notes: string[] = [];
  if (costReads instanceof Error) {
    notes.push(`Cost could not be read: ${costReads.message}`);
    return { kind: 'cost-part', ledger: null, items: null, notes };
  }
  if (!costReads) return { kind: 'cost-part', ledger: null, items: null, notes };
  const { rows, pools } = buildLedger(costReads);
  const ledger = allocate(rows, pools);
  const checks = agreement(costReads);
  const missing = (costReads as CostReads & { explainersMissing?: string }).explainersMissing;
  if (missing) notes.push(`Explainer costs not included: ${missing}`);
  return { kind: 'cost-part', ledger, items: itemCosts(ledger), notes, checks };
}

function isCostPart(costs: CostReads | Error | CostPart | null): costs is CostPart {
  return Boolean(costs && !(costs instanceof Error) && (costs as CostPart).kind === 'cost-part');
}

export function buildDataset(
  reads: VerticalReads,
  costReads: CostReads | Error | CostPart | null = null,
  now = new Date(),
  latestQuota: HubDataset['latestQuota'] = null,
  account: AccountRead = { present: false },
): HubDataset {
  const posts: HubPost[] = [];
  const ideas: HubIdea[] = [];
  const errors: HubDataset['errors'] = [];
  for (const vertical of ORDER) {
    try {
      const adapted = adapt(reads, vertical);
      if (adapted instanceof Error) {
        errors.push({ vertical, message: adapted.message });
        continue;
      }
      posts.push(...adapted.posts);
      ideas.push(...adapted.ideas);
    } catch (error) {
      errors.push({ vertical, message: error instanceof Error ? error.message : String(error) });
    }
  }
  const part = isCostPart(costReads) ? costReads : buildCostPart(costReads);
  const cost = part.ledger;
  const costNotes = part.notes;
  const costChecks = part.checks ?? [];
  const costed = part.items ? withItemCosts(posts, part.items) : posts;
  costed.sort((a, b) => (b.postedAt ?? b.publishAt ?? '').localeCompare(a.postedAt ?? a.publishAt ?? '') || a.id.localeCompare(b.id));
  const ai = reads.ai_events && !(reads.ai_events instanceof Error) ? reads.ai_events : null;
  const fn = reads.field_notes && !(reads.field_notes instanceof Error) ? reads.field_notes : null;
  return {
    posts: costed, ideas, sources: dedupeSources(costed), errors, cost, costNotes, costChecks, latestQuota, account,
    ...(ai ? { aiEventsWeek: ai.week, aiEventsPublishingLive: ai.publishingLive } : {}),
    ...(fn ? { fieldNotesPublishingLive: fn.publishingLive } : {}),
    loadedAt: now.toISOString(),
  };
}

export function findPost(dataset: HubDataset, id: string): HubPost | null {
  return dataset.posts.find((p) => p.id === id) ?? dataset.posts.find((p) => p.aliases?.includes(id)) ?? null;
}
