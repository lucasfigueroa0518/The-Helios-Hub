/**
 * The post generator's shared contract (planning/Wild Card/generator-contract.md).
 *
 * The architect reads one brief and its inspiring post and writes the post's charter: the one
 * source of truth every later step works from (generator.md G13). The model submits a
 * CharterDraft through submit_charter; code assembles the Charter, copying the brief's idea,
 * hook, trick, format, CTA and facts into it word for word unless the draft replaced one (G11).
 * The change note says what was replaced and why; it is saved beside the charter, shown on
 * Lucas's grading page and never read by a later step (G15).
 */
import type { CallStats, PoolCard, PostFormat, ToolCallLog } from '@/lib/wild-card/ideator/types';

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
export const MAX_ELEMENTS_PER_FRAME = 6;
export const MAX_LIST_LINES = 6;
export const MAX_TEXT_ROLES = 6;
export const MAX_LIMITS = 10;
export const MAX_ASSETS = 12;
export const MAX_CHECKS_PER_GROUP = 5;
export const MAX_ADDED_FACTS = 3;
export const CHECK_PREFIX = 'Passes when ';

/** Every element on the post does at least one of these jobs: no job, no element. */
export const JOB_TAGS = ['hook', 'message', 'value', 'trick', 'proof', 'identity', 'cta'] as const;
export type JobTag = (typeof JOB_TAGS)[number];

/** What an element is made of. Words are written by the writing node; the rest come from assets or the composer. */
export const ELEMENT_KINDS = ['words', 'picture', 'mark', 'shape', 'motion', 'sound'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

/**
 * Where a words element's words come from: 'hook' = the charter's hook, verbatim; 'write' = the
 * writing node writes them from `says` within `room`. Null for every other kind.
 */
export const WORDS_SOURCES = ['hook', 'write'] as const;
export type WordsSource = (typeof WORDS_SOURCES)[number];

export const LIMIT_KINDS = ['code', 'check'] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

/** The brief fields the architect may replace (G11), each only with a reason in the change note. */
export const REPLACEABLE = ['hook', 'borrowed_trick', 'format', 'facts'] as const;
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

export interface AssetRow {
  /** An element name from Frame by frame. */
  element: string;
  /** A capability name, or DURABLE_ASSET_TOOL. */
  tool: string;
  /** The query, prompt or path that gets it. */
  how: string;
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

export interface CharterDraft {
  /** null keeps the brief's. */
  replace: {
    hook: string | null;
    borrowedTrick: string | null;
    format: PostFormat | null;
  };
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
  };
  frames: { usesPost: string; frames: Frame[] };
  direction: {
    usesPost: string;
    /** A look id from the house looks. */
    look: string;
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
    trick: string[];
    facts: string[];
    landing: string[];
  };
  /** One entry per replaced field or changed fact set; empty when the charter keeps the brief whole. */
  changeNote: ChangeNoteEntry[];
}

// ---------- what code assembles ----------

/** A brief field as the charter holds it: the brief's words, or the architect's replacement. */
export interface Held<T> {
  value: T;
  replaced: boolean;
}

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
    hook: Held<string>;
    borrowedTrick: Held<string>;
    format: Held<PostFormat>;
    /** The brief's CTA, verbatim. */
    cta: string;
    facts: CharterFact[];
    useOfPost: string[];
    borrowed: string[];
    ours: string[];
    /** The brief's notes for the maker, verbatim ('' when none). */
    forTheMaker: string;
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
