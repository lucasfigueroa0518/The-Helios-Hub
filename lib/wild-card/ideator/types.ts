/**
 * The Wild Card ideator's contract. Plan: planning/Wild Card/ideator.md. Contract (names, owners,
 * acceptance): planning/Wild Card/ideator-contract.md.
 *
 * Flow: trend node → card pool (best 30) → brainstorm (Sonnet + web search + hub lookups +
 * open_card) → critic (Sonnet, separate call) → fact check + brief (Sonnet + web search) → post
 * generator.
 */
import type { JudgeInput } from '@/lib/wild-card/trend/judge/post';
import type { MessagesCreate, ReadImage, SpendTally } from '@/lib/wild-card/trend/llm';
import type { InterpretCard, Judgement } from '@/lib/wild-card/trend/types';

/** The brainstorm and the critic. */
export const IDEATOR_MODEL_DEFAULT = 'claude-sonnet-5-5';
/** The fact check + brief: Opus runs only on the one idea being made (ideator.md decision 18). */
export const BRIEF_MODEL_DEFAULT = 'claude-opus-5-5';

// ---------- the card pool ----------

/** Why a card left the pool. Leaving cards are archived, never deleted. */
export type LeaveReason =
  /** A stronger new card took its place. */
  | 'beaten'
  /** Older than 7 days and its pop_moment gate no longer passes. */
  | 'moment-passed'
  /** Another gate fails at its current age (after a re-judge). */
  | 'gated'
  /** Tonight's brief was built on it. */
  | 'used'
  /** Lucas removed it; the brainstormer sees it under "Don't copy". */
  | 'thumbs-down';

export interface PoolCard {
  postId: string;
  /** Everything the judge read, so a card can be re-judged when the questions change. Image paths are relative to runDir. */
  input: JudgeInput;
  /** The run folder that holds the post's saved images, relative to the repo root. */
  runDir: string;
  /** Haiku's answers. Strength is recomputed from them every night at the card's current age. */
  judgement: Judgement;
  /** QUESTION_SET_VERSION the judgement answered. A mismatch makes the card stale until re-judged. */
  questionSet: string;
  card: InterpretCard;
  /** usefulness() at the card's age when it was last re-scored. */
  strength: number;
  addedAt: string;
  rescoredAt: string;
  /** 'up' keeps the card outside the 30-card cap until removed. */
  thumb: 'up' | null;
  /** Lucas's optional one-line note with a thumb. */
  note: string | null;
}

export interface ArchivedCard extends PoolCard {
  leftAt: string;
  reason: LeaveReason;
  /** The brief that used it (reason 'used'); null otherwise. */
  briefId: string | null;
}

/** One of tonight's gate-passing, main-lane posts, as admission sees it. */
export interface Candidate {
  postId: string;
  /** Lower-cased username, for the per-page limit. */
  page: string;
  /** usefulness() tonight. */
  usefulness: number;
}

export interface AdmissionPlan {
  /** Posts to write cards for, strongest first (at most MAX_NEW_CARDS_PER_NIGHT). */
  admit: string[];
  /** The cards those posts push out once their cards exist. */
  evict: { postId: string; by: string }[];
  /** Candidates left out, and why. */
  passed: { postId: string; why: 'in-pool' | 'archived' | 'not-stronger' | 'nightly-limit' }[];
}

/** Wild Card's own recent briefs, for the critic's overlap list. Kept 30 days. */
export interface BriefLogEntry {
  id: string;
  night: string;
  title: string;
  cardPostId: string | null;
}

// ---------- lookups ----------

export const HUB_SOURCES = ['news', 'field_notes', 'drama', 'trivia', 'events'] as const;
export type HubSource = (typeof HUB_SOURCES)[number];

export interface HubRow {
  title: string;
  /** One line of detail. */
  detail: string;
  date: string | null;
  url: string | null;
}

export type PillarState = 'posted' | 'scheduled' | 'pooled';

export interface PillarTitle {
  /** The pillar's label as the hub shows it. */
  pillar: string;
  title: string;
  state: PillarState;
  date: string | null;
}

/** Read-only providers. Live ones run SELECT queries on the hub tables; tests use stand-ins. */
export interface IdeatorSources {
  hubLookup(source: HubSource, query: string | null, limit: number): Promise<HubRow[]>;
  /** What each pillar posted, scheduled or pooled in the `days` days before `now` (scheduled: also ahead). */
  pillarTitles(now: Date, days: number): Promise<PillarTitle[]>;
}

// ---------- the three calls ----------

export const POST_FORMATS = ['photo', 'carousel', 'reel'] as const;
export type PostFormat = (typeof POST_FORMATS)[number];
/** What the post generator makes for now (Lucas, 2026-12-05: photos and carousels only); briefs choose among these. */
export const MAKEABLE_FORMATS = ['photo', 'carousel'] as const satisfies readonly PostFormat[];

/** The tools the post generator runs today (generator/assets.ts routes each one); charters choose among these. */
export const MAKEABLE_TOOLS = ['ai-images', 'cutouts-and-drawings', 'explainers-world-kit', 'feed-slides', 'logo-bank', 'news-photo-finder', 'page-screenshots', 'photo-bank', 'recognized-images', 'seed-uploads', 'verified-photo-finder', 'wild-card-frame-kit', 'x-post-cards'] as const;

/**
 * Why the inspiring post works (generator.md G19, G25): the ideator names its working factors, and
 * every later step carries them. keep = take it as it is (structure, format, density, the hook's
 * shape); translate = rebuild it with our nearest means (a look, a material, a subject's imagery);
 * leave = not ours to take (the creator's own face or reach, a bait device), with the reason.
 */
export const TREATMENTS = ['keep', 'translate', 'leave'] as const;
export type Treatment = (typeof TREATMENTS)[number];
export const MIN_FACTORS = 2;
export const MAX_FACTORS = 4;

export interface WorkingFactor {
  /** What it is in the inspiring post: the material, structure or device, in one line. */
  what: string;
  /** What it does for the viewer, in one line. */
  effect: string;
  /** The inspiring post's slide (1-based) where it shows most; 0 when it runs through the whole post. */
  slide: number;
  treatment: Treatment;
  /** Why we leave it, for 'leave' only; '' otherwise. */
  whyLeave: string;
  /** The common name of a recognized image the factor rests on (a known meme, a reaction image, an iconic picture); '' when none (G32). */
  recognized: string;
}

export interface Idea {
  /** "idea-1"… in submission order (set by code). */
  id: string;
  /** The card whose trick it borrows; null only on a seeded night when no card fits. */
  cardPostId: string | null;
  borrowedTrick: string;
  says: string;
  /** Where what it says comes from, in plain words. */
  source: string;
  sourceUrls: string[];
  format: PostFormat;
  /** Names from the capability card (CapabilityNote.name). */
  tools: string[];
  /** Every word on the first frame, one part per line in reading order; empty when it has none (G44). */
  hook: string;
  cta: string;
  /** Every fact the post would state; [] when it states none. */
  facts: string[];
  /** Why the inspiring post works, strongest first (MIN_FACTORS–MAX_FACTORS); [] only for an idea with no card. */
  factors: WorkingFactor[];
  /** The brainstormer's case for it. Shown to Lucas; never shown to the critic. */
  whyItWorks: string;
  /**
   * The last date (YYYY-MM-DD) the idea still lands because it is tied to a moment; null = evergreen.
   * The brainstorm judges it; code only compares dates (an idea past it leaves the idea pool).
   * Absent on ideas written before the hub (read as null).
   */
  momentUntil?: string | null;
}

export interface ToolCallLog {
  name: string;
  input: unknown;
  ok: boolean;
  /** Short note: the error, or what came back (e.g. "6 rows"). */
  note: string;
}

export interface CallStats {
  model: string;
  /** Requests made (a pause_turn continuation counts). */
  turns: number;
  /** Web searches billed (usage.server_tool_use.web_search_requests). */
  searches: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface BrainstormResult {
  ideas: Idea[];
  calls: ToolCallLog[];
  stats: CallStats;
}

export const CUT_REASONS = ['overlap', 'unmakeable', 'rule'] as const;
export type CutReason = (typeof CUT_REASONS)[number];

export interface CriticCut {
  ideaId: string;
  reason: CutReason;
  /** The rule's key (off_1… / rights_repost) when reason is 'rule'; null otherwise. */
  rule: string | null;
  detail: string;
}

export interface CriticResult {
  cuts: CriticCut[];
  /** The ideas that remain, best first. */
  ranking: { ideaId: string; why: string }[];
  /** ranking[0].ideaId, or null when every idea was cut. */
  winner: string | null;
  why: string;
  stats: CallStats;
}

export interface Brief {
  /** `${night}-${HHMMSS}-${ideaId}`, unique per run (set by code). */
  id: string;
  night: string;
  seed: string | null;
  ideaId: string;
  cardPostId: string | null;
  /** A plain title of what the post is about, for overlap lists. */
  title: string;
  /** What the post says. */
  idea: string;
  format: PostFormat;
  tools: string[];
  borrowedTrick: string;
  /** Every word on the first frame, one part per line in reading order; empty when it has none (G44). */
  hook: string;
  cta: string;
  /** Every fact the post may state, each confirmed, with its source. */
  facts: { claim: string; sourceUrl: string }[];
  droppedFacts: { claim: string; why: string }[];
  /** Anything else the generator must know that isn't the words or the look; '' when nothing. */
  forTheMaker: string;
  /** Why the inspiring post works, strongest first, as the brief writer settled them; [] only for a brief with no card. Copied into the charter verbatim. */
  factors: WorkingFactor[];
  /** What our post asserts as true about how people or AI behave; '' when it reports, shows or jokes (G48). */
  ourClaim: string;
  /** The number of the fact (1 for the first) holding the study that proves ourClaim; 0 when there is none (G48). */
  proof: number;
  /** What meets the eye first on the inspiring post's cover and on ours (G49); '' only for a brief with no card. */
  cover: string;
  /** False when the idea no longer works without its dropped facts. */
  stands: boolean;
  /**
   * The last date (YYYY-MM-DD) the post still lands because it is tied to a moment; null = evergreen.
   * The brief writer settles it; the made post copies it to posts.good_until. Absent on briefs written
   * before the hub (read as null).
   */
  goodUntil?: string | null;
}

export interface BriefResult {
  brief: Brief;
  calls: ToolCallLog[];
  stats: CallStats;
}

export interface IdeatorNight {
  night: string;
  seed: string | null;
  /** Cards the brainstormer saw. */
  poolSize: number;
  brainstorm: BrainstormResult | null;
  critic: CriticResult | null;
  /** One per brief attempt: a second only when the first did not stand. */
  briefs: BriefResult[];
  /** The brief handed to the post generator; null when none stood. */
  brief: Brief | null;
  failures: { step: 'brainstorm' | 'critic' | 'brief'; error: string }[];
  /** What went wrong without stopping the night (a pillar that could not be read, an empty pool). */
  warnings: string[];
  costUsd: number;
  searches: number;
}

export interface IdeatorOptions {
  create: MessagesCreate;
  sources: IdeatorSources;
  /** The cards the brainstormer may build on, after upkeep, strongest first. */
  pool: PoolCard[];
  /** Recent thumbs-down cards, newest first (at most DONT_COPY_SHOWN are shown). */
  dontCopy: ArchivedCard[];
  /** Wild Card's own recent briefs; the critic sees them as the pillar "Wild Card". */
  briefLog: BriefLogEntry[];
  night: string;
  now: Date;
  /** Lucas's topic on a seeded night; null on a normal night. */
  seed: string | null;
  /** The format the seed asks for (null or absent: the agent picks); ideas of another format fail validation. */
  seedFormat?: 'photo' | 'carousel' | null;
  /** The night's web search budget across brainstorm and brief (default WEB_SEARCHES_PER_NIGHT). */
  searches?: number;
  /** The brainstorm and the critic (default IDEATOR_MODEL_DEFAULT). */
  model?: string;
  /** The fact check + brief, including its one retry (default BRIEF_MODEL_DEFAULT). */
  briefModel?: string;
  effort?: 'low' | 'medium' | 'high';
  tally?: SpendTally;
  capUsd?: number;
  /** Tests pass a stand-in; images are read relative to each card's runDir. */
  readImage?: ReadImage;
  /** Repo root that card runDirs are relative to (default process.cwd()). */
  rootDir?: string;
}

// ---------- limits (one home; pool.ts, the calls and the runners import these) ----------

/** Cards the brainstormer reads (thumbs-up cards sit outside this cap). */
export const POOL_SIZE = 30;
export const MAX_NEW_CARDS_PER_NIGHT = 10;
export const MAX_POOL_CARDS_PER_PAGE = 3;
/** Thumbs-down cards shown under "Don't copy", newest first. */
export const DONT_COPY_SHOWN = 10;
export const BRIEF_LOG_DAYS = 30;

/** Web searches a night, across brainstorm and brief. */
export const WEB_SEARCHES_PER_NIGHT = 10;
/** The brainstorm's share; the brief gets what is left. */
export const BRAINSTORM_SEARCHES = 6;
export const MAX_OPEN_CARDS = 5;
/** Every slide of a card is shown (the ideator, the architect and the reviewer read later slides too; G19 gap A). */
export const MAX_IMAGES_PER_CARD = 10;
/** Card images are downscaled to this long edge before they are sent, to keep ten slides cheap. */
export const CARD_IMAGE_MAX_EDGE = 1024;
export const MAX_BRAINSTORM_TURNS = 10;
export const MAX_BRIEF_TURNS = 6;
export const PILLAR_DAYS = 14;
export const PILLAR_TITLES_PER_PILLAR = 40;
export const MIN_IDEAS = 3;
export const MAX_IDEAS = 5;
