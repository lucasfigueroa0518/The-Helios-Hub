import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import type { Vertical } from '@/lib/social-hub/types';

import type { Attachment, SetAside, Snapshot } from './kit';

export type { Vertical };

/** The longest instruction a person can type (the route's parser and the `revise` verb both check it). */
export const INSTRUCTION_MAX_CHARS = 1000;

export type FixKind = 'photo' | 'wording' | 'color' | 'layout' | 'motion';

/** One addressable part of an item, e.g. { kind: 'slide', key: '3' }. */
export type PartRef = { kind: string; key: string };

export type RevisionStatus =
  | 'requested'
  | 'asking'
  | 'running'
  /** A box message the editor has read and split into its change rows (kind 'change', message_id). */
  | 'planned'
  | 'applied'
  | 'blocked'
  | 'failed'
  | 'paused_at_cap'
  | 'paused_at_ceiling'
  /** A kit message whose cost estimate is over the line (or whose spend ran past its OK): waits for a person's OK (CONTRACT §5.3). */
  | 'waiting_ok'
  | 'undone';

/**
 * What kind of error a change fixed (the error log; db/revisions_schema.sql pins the same list).
 * The editor picks one per change, so recurring errors can be counted (revisions.error_trends).
 */
export const ERROR_CATEGORIES = [
  'photo_wrong',
  'photo_missing',
  'factual_error',
  'typo',
  'wording_style',
  'too_long',
  'layout',
  'color',
  'motion',
  'other',
] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

/**
 * A row's role: what a person typed ('message'), one change planned from it ('change'), something the agent could only
 * do by a fallback route ('gap', a developer to-do), or null (a request from before one-box revisions).
 */
export type RequestKind = 'message' | 'change' | 'gap';

/** What the editor decided one change is. Shape is owned by the engine. */
export type Interpretation = {
  vertical: Vertical;
  part: PartRef;
  fixKind: FixKind;
  stageTag: string;
  instruction: string;
  args?: Record<string, string>;
};

/** A part's state before or after a revision (stored as jsonb). */
export type PartState = { copy?: unknown; photo?: unknown; colors?: unknown; layout?: unknown; files: string[] };

export type RevisionRow = {
  id: string;
  vertical: Vertical;
  itemId: string;
  refs: ActionTarget;
  requestedBy: string | null;
  instruction: string;
  parentId: string | null;
  kind: RequestKind | null;
  /** A change row's box message. */
  messageId: string | null;
  errorCategory: ErrorCategory | null;
  errorDetail: string | null;
  /** A message row's raw editor output (changes, skipped items, labels). */
  plan: unknown;
  status: RevisionStatus;
  question: string | null;
  interpretation: Interpretation | null;
  stageTag: string | null;
  fixKind: FixKind | null;
  part: PartRef | null;
  capUsd: number | null;
  ceilingUsd: number | null;
  overrideUsd: number | null;
  spendUsd: number;
  before: PartState | null;
  after: PartState | null;
  note: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  undoneAt: string | null;
  undoneBy: string | null;
  /** Kit messages (CONTRACT §7): the recipe and files before the first change; Undo restores it. */
  snapshot: Snapshot | null;
  /** Files after the last render, for the before/after view. */
  afterFiles: string[] | null;
  /** The estimate a `waiting_ok` message waits on. */
  estimateUsd: number | null;
  /** The amount a person OK'd, and who. */
  okUsd: number | null;
  okBy: string | null;
  attachments: Attachment[];
  /** House rules the edit set aside on purpose (D16), shown on the review screen. */
  setAside: SetAside[];
};

// ---- Task 2: the per-content-type description ----

/** Spend tracker handed to a revision; throws CeilingReached (caps.ts) past the ceiling. */
export type CostMeter = { spend(usd: number): void; readonly spent: number };

export type PostSnapshot = {
  vertical: Vertical;
  refs: ActionTarget;
  status: 'preview' | 'review' | 'approved' | 'scheduled' | 'published' | 'rejected';
  parts: ReadonlyArray<{
    ref: PartRef;
    text?: string;
    photoUrl?: string;
    photoCredit?: string;
    color?: string;
    layout?: string;
  }>;
};

export type RevisionResult =
  | { ok: true; before: PartState; after: PartState }
  | { ok: false; reason: 'blocked' | 'failed'; note: string };

/** Code-defined description each content type supplies to the shared revision engine. */
export interface ContentTypeDescription {
  vertical: Vertical;
  label: string;
  /** The type's StageTag list (its pipeline stages a revision can be attributed to). */
  stageTags: readonly string[];
  fixKinds: readonly FixKind[];
  /** Per fix kind: the `args` keys the interpreter must return (put in its static system block). */
  argsGuide?: Partial<Record<FixKind, string>>;
  load(q: Query, refs: ActionTarget): Promise<PostSnapshot | null>;
  estimate(fix: FixKind): number;
  revise(ctx: { q: Query; refs: ActionTarget; interpretation: Interpretation; meter: CostMeter }): Promise<RevisionResult>;
  restore(ctx: { q: Query; refs: ActionTarget; part: PartRef; state: PartState }): Promise<void>;
  unschedule(q: Query, refs: ActionTarget): Promise<{ ok: boolean; note: string }>;
}

/**
 * A revise failure whose message is already the whole, accurate note for the person (e.g. "the
 * working files need a manual repair"). The engine ends the row `failed` with it as is, without its
 * generic "the original was kept" wrapper, and never pauses it at the ceiling (the message says so).
 */
export class RevisionFailure extends Error {
  constructor(note: string) {
    super(note);
    this.name = 'RevisionFailure';
  }
}
