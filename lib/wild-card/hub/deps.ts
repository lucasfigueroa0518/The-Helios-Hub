/**
 * Everything the hub's night, seeds, "Make it" and revise touch outside their own logic, as one
 * injectable seam: the wild_card tables (owner A's lib/wild-card/db/*), the spine, the bucket and the
 * engine's paid steps. The worker passes nothing and gets the live ones (`dbHub`, `liveEngine`);
 * tests pass an in-memory database, canned models and stand-in makers, and never reach a database,
 * a bucket, a browser or a paid service.
 */
import type { IdeatorSources } from '@/lib/wild-card/ideator/types';
import type { ArchivedCard } from '@/lib/wild-card/ideator/types';
import type { PictureDeps } from '@/lib/wild-card/generator/images';
import type { makePost } from '@/lib/wild-card/generator/make-post';
import type { ArchitectSources } from '@/lib/wild-card/generator/types';
import type { writeCharter } from '@/lib/wild-card/generator/architect';
import type { writeCaption } from '@/lib/wild-card/generator/caption';
import type { composePost } from '@/lib/wild-card/generator/composer';
import type { reviewPost } from '@/lib/wild-card/generator/reviewer';
import type { writeWords } from '@/lib/wild-card/generator/writer';
import type { MessagesCreate, SpendTally } from '@/lib/wild-card/trend/llm';
import type { TrendStore } from '@/lib/wild-card/trend/store';
import type { NewCostEvent } from '@/lib/wild-card/db/costs';
import type { NewIdea, IdeaPatch } from '@/lib/wild-card/db/ideas';
import type { PostPatch } from '@/lib/wild-card/db/posts';
import type { RunPatch } from '@/lib/wild-card/db/runs';
import type { SeedPatch } from '@/lib/wild-card/db/seeds';
import type { IdeaState, Q, ReviewAction, WildCardSettings, ReviewState, RunKind, RunState, WildCardIdeaRow, WildCardPostRow, WildCardRunRow, WildCardSeedRow } from '@/lib/wild-card/db/types';

import type { DownloadObject, UploadObject } from './frames';

/** The wild_card tables and the spine, as the hub's jobs use them. */
export interface HubDb {
  listStock(today: string): Promise<WildCardPostRow[]>;
  archivePassedMoments(today: string): Promise<string[]>;
  /** `id`: the post's id when its frames were stored under it first. */
  insertPost(row: Omit<WildCardPostRow, 'id' | 'createdAt'>, id?: string): Promise<string>;
  getPost(id: string): Promise<WildCardPostRow | null>;
  updatePost(id: string, patch: PostPatch): Promise<void>;
  setReviewState(id: string, state: ReviewState, reason?: string | null, by?: string | null): Promise<void>;
  logReview(postId: string, action: ReviewAction, reason?: string | null, by?: string | null): Promise<void>;

  listIdeas(o: { states?: IdeaState[] }): Promise<WildCardIdeaRow[]>;
  insertIdeas(ideas: NewIdea[]): Promise<string[]>;
  getIdea(id: string): Promise<WildCardIdeaRow | null>;
  updateIdea(id: string, patch: IdeaPatch): Promise<void>;
  applyRanking(ranks: { id: string; rank: number | null; rankWhy: string; state: IdeaState }[]): Promise<void>;
  moveIdeaState(id: string, from: IdeaState[], to: IdeaState): Promise<boolean>;
  /** The hub's moves on Wild Card ideas (social_hub.idea_adjustments): archived idea ids, and pinned ones in pin order. */
  ideaMoves(): Promise<IdeaMoves>;

  getSeed(id: string): Promise<WildCardSeedRow | null>;
  updateSeed(id: string, patch: SeedPatch): Promise<void>;

  getRun(id: string): Promise<WildCardRunRow | null>;
  listRuns(o: { kinds?: RunKind[]; states?: RunState[]; ref?: string }): Promise<WildCardRunRow[]>;
  updateRun(id: string, patch: RunPatch): Promise<void>;
  recordCosts(events: NewCostEvent[]): Promise<void>;

  loadTrendStore(): Promise<TrendStore>;
  saveTrendStore(s: TrendStore): Promise<void>;
  readCardArchive(): Promise<ArchivedCard[]>;
  appendCardArchive(cards: ArchivedCard[]): Promise<void>;

  /** lib/social-hub/spine.ts ensureContentItem, vertical 'wild_card'. */
  ensureContentItem(item: { nativeRef: string; ideaRef: string | null }): Promise<string>;
  /** lib/wild-card/hub/schedule.ts fillWildCardSlots: approved, unbooked, in-stock posts into open Wild Card slots. Returns how many were booked. */
  fillSlots(now: Date): Promise<number>;
}

export type IdeaMoves = { archived: string[]; pinned: string[] };

/** The live tables through owner A's modules (loaded when first used, so a test importing the hub loads none). */
export function dbHub(q: Q): HubDb {
  const posts = () => import('@/lib/wild-card/db/posts');
  const ideas = () => import('@/lib/wild-card/db/ideas');
  const seeds = () => import('@/lib/wild-card/db/seeds');
  const runs = () => import('@/lib/wild-card/db/runs');
  const costs = () => import('@/lib/wild-card/db/costs');
  const store = () => import('@/lib/wild-card/db/store');
  return {
    listStock: async (today) => (await posts()).listStock(q, today),
    archivePassedMoments: async (today) => (await posts()).archivePassedMoments(q, today),
    insertPost: async (row, id) => (await posts()).insertPost(q, row, id ?? null),
    getPost: async (id) => (await posts()).getPost(q, id),
    updatePost: async (id, patch) => (await posts()).updatePost(q, id, patch),
    setReviewState: async (id, state, reason, by) => (await posts()).setReviewState(q, id, state, reason ?? null, by ?? null),
    logReview: async (postId, action, reason, by) => (await posts()).logReview(q, postId, action, reason ?? null, by ?? null),
    listIdeas: async (o) => (await ideas()).listIdeas(q, o),
    insertIdeas: async (rows) => (await ideas()).insertIdeas(q, rows),
    getIdea: async (id) => (await ideas()).getIdea(q, id),
    updateIdea: async (id, patch) => (await ideas()).updateIdea(q, id, patch),
    applyRanking: async (ranks) => (await ideas()).applyRanking(q, ranks),
    moveIdeaState: async (id, from, to) => (await ideas()).moveIdeaState(q, id, from, to),
    ideaMoves: async () => (await ideas()).readIdeaMoves(q),
    getSeed: async (id) => (await seeds()).getSeed(q, id),
    updateSeed: async (id, patch) => (await seeds()).updateSeed(q, id, patch),
    getRun: async (id) => (await runs()).getRun(q, id),
    listRuns: async (o) => (await runs()).listRuns(q, o),
    updateRun: async (id, patch) => (await runs()).updateRun(q, id, patch),
    recordCosts: async (events) => (await costs()).recordCosts(q, events),
    loadTrendStore: async () => (await store()).loadTrendStore(q),
    saveTrendStore: async (s) => (await store()).saveTrendStore(q, s),
    readCardArchive: async () => (await store()).readCardArchive(q),
    appendCardArchive: async (cards) => (await store()).appendCardArchive(q, cards),
    ensureContentItem: async (item) => (await import('@/lib/social-hub/spine')).ensureContentItem(q, { vertical: 'wild_card', format: 'feed', ...item }),
    fillSlots: async (now) => (await (await import('./schedule')).fillWildCardSlots(q, { now })).booked.length,
  };
}

/** The night's trend + cards step (scripts/wild_card_trend.ts --db --until interpret), run as its own process. */
export type TrendStep = (o: { now: Date; runId: string; capUsd: number; dataDir: string; log: (line: string) => void }) => Promise<{ costUsd: number; warnings: string[] }>;

/** The engine's paid steps and live sources. */
export interface Engine {
  sources: IdeatorSources;
  architectSources: ArchitectSources;
  /** The architect's system prompt, built once per job (it reads the critter world kit). */
  architectSystem(): Promise<string>;
  writeCharter: typeof writeCharter;
  makePost: typeof makePost;
  pictures(o: { create: MessagesCreate; tally: SpendTally; capUsd: number }): PictureDeps;
  upload: UploadObject;
  download: DownloadObject;
  trend: TrendStep;
  /** The makers a revise re-runs in fix mode. */
  writeWords: typeof writeWords;
  composePost: typeof composePost;
  writeCaption: typeof writeCaption;
  reviewPost: typeof reviewPost;
}

/** The live engine (loaded on first use). */
export async function liveEngine(): Promise<Engine> {
  const [{ liveIdeatorSources }, { liveArchitectSources }, architect, { makePost }, { livePictureDeps }, frames, { trendFromScript }, writer, composer, caption, reviewer] = await Promise.all([
    import('@/lib/wild-card/ideator/hub-live'),
    import('@/lib/wild-card/generator/lookups'),
    import('@/lib/wild-card/generator/architect'),
    import('@/lib/wild-card/generator/make-post'),
    import('@/lib/wild-card/generator/images'),
    import('./frames'),
    import('./trend-step'),
    import('@/lib/wild-card/generator/writer'),
    import('@/lib/wild-card/generator/composer'),
    import('@/lib/wild-card/generator/caption'),
    import('@/lib/wild-card/generator/reviewer'),
  ]);
  return {
    sources: liveIdeatorSources(),
    architectSources: liveArchitectSources(),
    architectSystem: architect.architectSystem,
    writeCharter: architect.writeCharter,
    makePost,
    pictures: (o) => livePictureDeps(o),
    upload: frames.liveUpload,
    download: frames.liveDownload,
    trend: trendFromScript,
    writeWords: writer.writeWords,
    composePost: composer.composePost,
    writeCaption: caption.writeCaption,
    reviewPost: reviewer.reviewPost,
  };
}

/** Options every hub job takes (the worker passes q, create, settings, dataDir, tally; tests add db and engine). */
export interface JobBase {
  q: Q;
  create: MessagesCreate;
  settings: WildCardSettings;
  dataDir: string;
  tally: SpendTally;
  /** The run row this job is recorded under, when there is one (cost events, failures). */
  runId?: string;
  /** Default dbHub(q). */
  db?: HubDb;
  /** Default liveEngine(). */
  engine?: Engine;
  /** Repo root that card runDirs and the voice file are read from (default process.cwd()). */
  rootDir?: string;
  log?: (line: string) => void;
}
