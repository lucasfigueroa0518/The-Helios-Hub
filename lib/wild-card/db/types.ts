/**
 * Wild Card's database rows (planning/Wild Card/hub-contract.md §Tables). Owner A fills the
 * functions in lib/wild-card/db/*; these types are the shared contract and change only through it.
 */
import type { SpineQuery } from '@/lib/social-hub/spine';
import type { Idea, Brief } from '@/lib/wild-card/ideator/types';
import type { Post } from '@/lib/wild-card/generator/post-types';

export type Q = SpineQuery;

export interface WildCardSettings {
  autoRun: boolean;
  requireApproval: boolean;
  publishingLive: boolean;
  nightHourNy: number;
  stockTarget: number;
  maxPerNight: number;
  nightCapUsd: number;
  seedCapUsd: number;
  ideaPoolSize: number;
  coverDays: number;
}

export const SETTING_DEFAULTS: WildCardSettings = {
  autoRun: false,
  requireApproval: true,
  publishingLive: false,
  nightHourNy: 1,
  stockTarget: 10,
  maxPerNight: 3,
  nightCapUsd: 7,
  seedCapUsd: 5,
  ideaPoolSize: 20,
  coverDays: 7,
};

export type PostSource = 'night' | 'seed' | 'make_now' | 'backlog';
export type PostFormatHub = 'photo' | 'carousel';
export type ReviewState = 'waiting' | 'approved' | 'archived';
export interface FrameRef { path: string; width: number; height: number }

export interface WildCardPostRow {
  id: string;
  ideaId: string | null;
  seedId: string | null;
  source: PostSource;
  format: PostFormatHub;
  brief: Brief | null;
  post: Post | null;
  caption: string;
  frames: FrameRef[];
  /** ISO date; null = evergreen. */
  goodUntil: string | null;
  reviewState: ReviewState;
  archiveReason: string | null;
  approvedAt: string | null;
  archivedAt: string | null;
  postedAt: string | null;
  contentItemId: string | null;
  costUsd: number;
  createdAt: string;
}

export type IdeaState = 'pooled' | 'make_requested' | 'making' | 'made' | 'cut' | 'expired' | 'failed';
export interface WildCardIdeaRow {
  id: string;
  idea: Idea;
  night: string;
  seedId: string | null;
  rank: number | null;
  rankWhy: string;
  state: IdeaState;
  /** ISO date; null = not tied to a moment. */
  momentUntil: string | null;
  postId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SeedState = 'queued' | 'running' | 'done' | 'failed';
export interface WildCardSeedRow {
  id: string;
  topic: string;
  link: string | null;
  format: PostFormatHub | null;
  notes: string | null;
  /** Bucket paths, wild-card/seeds/<seedId>/<n>.<ext>. */
  imagePaths: string[];
  state: SeedState;
  ideaId: string | null;
  postId: string | null;
  costUsd: number;
  error: string | null;
  createdBy: string | null;
  createdAt: string;
}

export type RunKind = 'night' | 'seed' | 'make_now' | 'revise';
export type RunState = 'queued' | 'running' | 'done' | 'failed' | 'skipped';
export interface WildCardRunRow {
  id: string;
  kind: RunKind;
  /** The seed, idea or post the run is about; null for a night. */
  ref: string | null;
  state: RunState;
  stopReason: string | null;
  made: number;
  costUsd: number;
  payload: Record<string, unknown>;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export type CostVendor = 'anthropic' | 'scrapecreators' | 'meta' | 'jev' | 'other';
export type ReviewAction = 'approve' | 'archive' | 'unarchive' | 'revise';

/** The stock rule (contract §Rules): waiting or approved, not posted, good until today or later (NY date). */
export function inStock(p: Pick<WildCardPostRow, 'reviewState' | 'postedAt' | 'goodUntil'>, todayNy: string): boolean {
  return (p.reviewState === 'waiting' || p.reviewState === 'approved') && p.postedAt === null && (p.goodUntil === null || p.goodUntil >= todayNy);
}

/** How many posts tonight makes (contract §Rules), before the spend cap. */
export function nightMakeCount(stock: number, s: Pick<WildCardSettings, 'stockTarget' | 'maxPerNight'>): number {
  return Math.max(0, Math.min(s.maxPerNight, s.stockTarget - stock));
}
