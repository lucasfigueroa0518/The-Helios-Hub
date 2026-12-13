/**
 * The post generator's shared contract (planning/Wild Card/generator-contract.md).
 *
 * The architect reads one brief and its inspiring post and writes the post's charter: the one
 * source of truth every later step works from (generator.md G13). The model submits a
 * CharterDraft through submit_charter; code assembles the Charter, copying the brief's idea,
 * hook, trick, format, CTA, working factors and facts into it word for word (G11). The architect
 * may change only the facts (G29); it decides how each working factor is carried (G25, G31).
 * The change note says what changed in the facts and why; it is saved beside the charter, shown on
 * Lucas's grading page and never read by a later step (G15).
 */
import type { CallStats, PoolCard, PostFormat, ToolCallLog, WorkingFactor } from '@/lib/wild-card/ideator/types';

export const ARCHITECT_MODEL_DEFAULT = 'claude-opus-5-5';
/** Requests in one architect call (pause_turn continuations count). */
export const MAX_ARCHITECT_TURNS = 8;
/** Web searches one charter may make, only to confirm a new fact (G14). */
export const ARCHITECT_SEARCHES = 4;
export const ARCHITECT_MAX_TOKENS = 32_000;

// ---------- house-style caps (generator.md §5), enforced by validate ----------

/** The prompt asks for about 15 words a line; a line over this many is rejected as a paragraph. */
export const MAX_WORDS_PER_LINE = 25;
export const MAX_FRAMES = 12;
/** Raised from 6 (G34): a comic panel or a layered composite can need more; the reviewer judges density against the original. */
export const MAX_ELEMENTS_PER_FRAME = 12;
export const MAX_LIST_LINES = 6;
export const MAX_TEXT_ROLES = 6;
export const MAX_LIMITS = 10;
/** A runaway guard only: G34 sets no picture count, and the per-post spend cap governs paid pictures. */
export const MAX_ASSETS = 30;
export const MAX_CHECKS_PER_GROUP = 5;
export const MAX_ADDED_FACTS = 3;
export const CHECK_PREFIX = 'Passes when ';

/** Every element on the post does at least one of these jobs: no job, no element. */
export const JOB_TAGS = ['hook', 'message', 'value', 'trick', 'proof', 'identity', 'cta'] as const;
export type JobTag = (typeof JOB_TAGS)[number];

/** What an element is made of. Words are written by the writing node; the rest come from assets or the composer. */
export const ELEMENT_KINDS = ['words', 'picture', 'mark', 'shape', 'motion', 'sound'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];
/** The kinds a photo or carousel uses; the charter tool offers only these (motion and sound stay for old charters). */
export const STILL_ELEMENT_KINDS = ['words', 'picture', 'mark', 'shape'] as const satisfies readonly ElementKind[];

/**
 * Where a words element's words come from: 'hook' = one part of the charter's hook, verbatim, on
 * frame 1 only (G44); 'write' = the writing node writes them from `says` within `room`. Null for
 * every other kind.
 */
export const WORDS_SOURCES = ['hook', 'write'] as const;
export type WordsSource = (typeof WORDS_SOURCES)[number];

export const LIMIT_KINDS = ['code', 'check'] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

/** What the architect may change in the brief: only the facts (G29), with a reason in the change note. */
export const REPLACEABLE = ['facts'] as const;
export type Replaceable = (typeof REPLACEABLE)[number];

/** The asset-row tool for a series' or the page's durable asset, used as its look note defines it. */
export const DURABLE_ASSET_TOOL = 'Durable asset';

// ---------- what the model submits (submit_charter) ----------

export interface Element {
  /** Short, unique across the charter; the same name in every section. */
  name: string;
  kind: ElementKind;
  tags: JobTag[];
  /** One line: what it is or shows. */
  what: string;
  /** Words elements only, else null. */
  text: WordsSource | null;
  /** Words elements with text 'write': what these words must get across (directional, never the words). Else null. */
  says: string | null;
  /** Words elements only: the room the words have (length, lines). Else null. */
  room: string | null;
}

export interface Frame {
  /** 1-based, in viewing order. */
  n: number;
  /** One line: this frame's job. */
  job: string;
  /** Reels only: roughly how long the beat holds; null for photos and slides. */
  seconds: number | null;
  elements: Element[];
}

export interface TextRole {
  role: string;
  font: string;
  size: string;
  presence: string;
}

export interface LimitLine {
  text: string;
  kind: LimitKind;
}

/** The capability ids whose rows the composer draws in the frame's HTML: they never miss, so they take no fallback make. */
export const COMPOSER_TOOLS = ['feed-slides', 'wild-card-frame-kit'] as const;

/** At most this many fallback makes per asset row (G32). */
export const MAX_FALLBACK_MAKES = 2;

/** Another way to make a row's asset (G32), written like a row: a tool that makes a file, and its how. */
export interface FallbackMake {
  tool: string;
  how: string;
}

export interface AssetRow {
  /** An element name from Frame by frame. */
  element: string;
  /** A capability name, or DURABLE_ASSET_TOOL. */
  tool: string;
  /** The query, prompt or path that gets it. A critter row names the critter here; each frame's element line gives its pose. */
  how: string;
  /** A blended picture (G34): the element names or bank refs it is made from; [] otherwise. */
  inputs: string[];
  /** G32: other makes that do the same job, tried in order when the row's own make finds nothing; [] when none would (absent on old charters). */
  fallbackMakes?: FallbackMake[];
  /** What the composer draws in the asset's place when every make misses. */
  fallback: string;
  usableWhen: string;
  /** Materials and rights: why it's OK to show (IDEA row 30). */
  okToShow: string;
}

export interface ChangeNoteEntry {
  field: Replaceable;
  /** What the charter does instead of the brief. */
  change: string;
  /** Why it's significantly better for our audience. */
  why: string;
}

/** How our post carries one working factor (G19, G31). */
export interface Carry {
  /** 1-based number of the factor in glance.factors. */
  factor: number;
  /** One line: how our post carries it. */
  how: string;
  /** Ids from the materials card (materials.ts) that carry it, from any of our looks; [] when none is needed. */
  materials: string[];
}

export interface CharterDraft {
  facts: {
    /** 1-based numbers of the brief's facts this post uses. */
    keep: number[];
    /** New facts, each confirmed with a source this call found (G14). */
    added: { claim: string; sourceUrl: string }[];
  };
  glance: {
    /** How this post uses the inspiring post, at most a few lines. */
    useOfPost: string[];
    borrowed: string[];
    ours: string[];
    /** One per working factor the brief keeps or translates, none for a factor it leaves. */
    carry: Carry[];
    /** What the caption carries that the post doesn't (G21, gap B): context, sources, statistics, commentary. Never its words. */
    captionCarries: string[];
  };
  frames: { usesPost: string; frames: Frame[] };
  direction: {
    usesPost: string;
    /** The house looks this post draws from, by id (G31); at least one. */
    looks: string[];
    color: string[];
    space: string[];
    text: TextRole[];
    durableAssets: { asset: string; use: string }[];
    readingOrder: string[];
  };
  limits: { usesPost: string; lines: LimitLine[] };
  assets: { usesPost: string; rows: AssetRow[] };
  checks: {
    usesPost: string;
    weakSpots: string[];
    facts: string[];
    landing: string[];
  };
  /** One entry when the fact set changed; empty when the charter keeps the brief's facts whole. */
  changeNote: ChangeNoteEntry[];
}

// ---------- what code assembles ----------

export interface CharterFact {
  claim: string;
  sourceUrl: string;
  /** 'brief' = copied from the brief; 'architect' = confirmed by the architect (G14). */
  from: 'brief' | 'architect';
}

export interface Charter {
  /** `${briefId}-charter`. */
  id: string;
  briefId: string;
  cardPostId: string | null;
  createdAt: string;
  model: string;
  /** 1. At a glance: the post's direction as it now stands. */
  glance: {
    title: string;
    /** The brief's idea, verbatim. */
    idea: string;
    /** The brief's hook, borrowed trick and format, verbatim (G29). */
    hook: string;
    borrowedTrick: string;
    format: PostFormat;
    /** The brief's CTA, verbatim. */
    cta: string;
    facts: CharterFact[];
    /** The brief's working factors, verbatim, strongest first. */
    factors: WorkingFactor[];
    useOfPost: string[];
    borrowed: string[];
    ours: string[];
    carry: Carry[];
    captionCarries: string[];
    /** The brief's notes for the maker, verbatim ('' when none). */
    forTheMaker: string;
    /** The brief's claim, verbatim; '' when the post claims nothing (G48). */
    ourClaim: string;
    /** The number of the charter fact holding the study that proves the claim; 0 when there is none (G48). */
    proof: number;
    /** What meets the eye first on the inspiring post's cover and on ours, as the brief named it (G49). */
    cover: string;
  };
  /** 2. Frame by frame (the purpose map). */
  frames: CharterDraft['frames'];
  /** 3. Direction (look). */
  direction: CharterDraft['direction'];
  /** 4. Limits. */
  limits: CharterDraft['limits'];
  /** 5. Assets. */
  assets: CharterDraft['assets'];
  /** 6. Checks. */
  checks: CharterDraft['checks'];
}

/** Saved beside the charter; read only by Lucas's grading page. */
export interface ChangeNote {
  charterId: string;
  entries: ChangeNoteEntry[];
}

export interface CharterResult {
  charter: Charter;
  changeNote: ChangeNote;
  calls: ToolCallLog[];
  stats: CallStats;
}

/** Read-only lookups the architect's client tools serve (injected; stubbed in tests). */
export interface ArchitectSources {
  /** Rows from an asset bank that match a query; a miss returns []. Unknown banks are refused by the tool. */
  bankLookup(bank: string, query: string, limit: number): Promise<{ title: string; detail: string; ref: string }[]>;
  /** Bank names bankLookup serves, shown in the tool's enum. */
  banks: readonly string[];
}

export interface ArchitectInput {
  brief: import('@/lib/wild-card/ideator/types').Brief;
  /** The card the brief borrows from; null for a seeded brief with no card. */
  card: PoolCard | null;
}
