/**
 * The makers' shared contract (planning/Wild Card/makers-contract.md): what the writing node, the
 * asset makers, the composer, the caption and the reviewer hand each other, from one charter to one
 * finished post. Photos and carousels only for now (Lucas, 2026-12-05); reels come later.
 *
 * Every maker reads the charter (never the brief, never the change note) and sees the inspiring
 * post's images (generator.md G8, G13).
 */
import type { CallStats, ToolCallLog } from '@/lib/wild-card/ideator/types';

import type { Charter } from './types';

export const WRITER_MODEL_DEFAULT = 'claude-opus-5-5';
export const COMPOSER_MODEL_DEFAULT = 'claude-sonnet-5-5';
export const REVIEWER_MODEL_DEFAULT = 'claude-sonnet-5-5';
export const CAPTION_MODEL_DEFAULT = 'claude-sonnet-5-5';

/** Feed frame size, photo and carousel alike. */
export const FRAME_W = 1080;
export const FRAME_H = 1350;
/** No text may be smaller than this at frame size (code limit; a look note may set a larger one). */
export const MIN_TEXT_PX = 26;
/** Nothing that matters may sit closer to the frame's edge than this. */
export const EDGE_MARGIN_PX = 48;
/** Composer submits checked by rendering; after this many failed submits the last render ships flagged. */
export const MAX_COMPOSE_ATTEMPTS = 3;
/** The reviewer's fix pass runs at most once (generator.md §3 row 5). */
export const MAX_FIX_PASSES = 1;
/** Paid pictures (generated or blended) one post may spend; past it, a row takes its fallback (G34). */
export const MAX_IMAGE_USD_PER_POST = 1.5;
/** Words over a picture need at least this contrast ratio against what is under them (WCAG, large text). */
export const MIN_TEXT_CONTRAST = 3;

// ---------- writing node ----------

/** One written slot: a words element with text 'write' on one frame. The hook is copied by code. */
export interface WrittenSlot {
  frame: number;
  element: string;
  text: string;
}

export interface Words {
  slots: WrittenSlot[];
}

export interface WriterResult {
  words: Words;
  stats: CallStats;
}

// ---------- asset makers ----------

export type AssetStatus = 'ready' | 'composer' | 'fallback';

/** A recognized image in the shared bank (G32): found once by name, reused by every later post. */
export interface RecognizedEntry {
  /** The common name, as the ideator wrote it. */
  name: string;
  /** Lowercase, hyphenated name: the bank key. */
  slug: string;
  /** Absolute path of the clean copy. */
  file: string;
  /** Where the clean copy came from; 'dropped' when Lucas added the file by hand. */
  sourceUrl: string;
  /** The post it was first found for. */
  fromPost: string | null;
  addedAt: string;
  width: number;
  height: number;
}

/** One asset row, resolved. */
export interface MadeAsset {
  element: string;
  tool: string;
  /**
   * 'ready' = a file exists at `file`; 'composer' = the composer draws it in HTML (Feed slides and
   * carousels rows: cards, icons, rules); 'fallback' = the planned route failed or isn't wired, so
   * the composer follows the row's fallback and the reviewer is told.
   */
  status: AssetStatus;
  /** Absolute path of the file, for 'ready'. */
  file: string | null;
  width: number | null;
  height: number | null;
  /** What happened, one line (shown on the review page). */
  note: string;
  /** For an element drawn per frame (a critter's pose on each frame): the frame this file is for; null when one file serves every frame. */
  frame: number | null;
  /** G32: set when one of the row's fallback makes made this asset after the row's own make missed; says what missed. */
  standIn?: string;
  /** Where a found picture came from (URL or bank ref); null otherwise. */
  source: string | null;
  /** What making it cost (generation, edits, vision picks); 0 for free routes. */
  costUsd: number;
}

// ---------- composer ----------

/** One frame as the composer writes it: the body of a fixed page shell (frame-kit). */
export interface ComposedFrame {
  n: number;
  html: string;
  /** A revision's edit_html wrote this HTML: the composer no longer draws this frame, and a remake keeps it. */
  handEdited?: boolean;
}

/** A measurable problem the renderer found in one frame (code limits; generator.md §5.4 "code"). */
export interface RenderIssue {
  frame: number;
  /** The data-el name it concerns, when there is one. */
  element: string | null;
  kind: 'missing-element' | 'unknown-element' | 'words-changed' | 'overflow' | 'off-frame' | 'edge' | 'small-text' | 'low-contrast' | 'broken-image' | 'render-error';
  message: string;
}

export interface RenderedFrame {
  n: number;
  /** Absolute path of the 1080×1350 PNG. */
  png: string;
}

export interface ComposerResult {
  frames: ComposedFrame[];
  rendered: RenderedFrame[];
  /** Issues still present in the shipped render; empty when it passed. */
  issues: RenderIssue[];
  attempts: number;
  calls: ToolCallLog[];
  stats: CallStats;
}

// ---------- caption ----------

export interface CaptionResult {
  caption: string;
  stats: CallStats;
}

// ---------- reviewer ----------

/** 'factor' = one check per working factor the post carries, built by code from the charter (G19). */
export const CHECK_GROUPS = ['factor', 'weak_spots', 'facts', 'landing', 'limits', 'standing'] as const;
export type CheckGroup = (typeof CHECK_GROUPS)[number];

export interface CheckResult {
  group: CheckGroup;
  /** The check line as the charter (or the standing checks) states it. */
  check: string;
  pass: boolean;
  /** Required when it fails: what is wrong, where (frame and element). */
  note: string;
}

/** Who fixes a failed check: the writing node (the post's words), the caption step, or the composer (layout, look, sizes). */
export interface FixOrder {
  to: 'writer' | 'composer' | 'caption';
  frame: number | null;
  element: string | null;
  fix: string;
}

export interface Review {
  checks: CheckResult[];
  fixes: FixOrder[];
  stats: CallStats;
}

// ---------- the finished post ----------

export interface Post {
  /** `${charterId}-post`. */
  id: string;
  charterId: string;
  briefId: string;
  cardPostId: string | null;
  createdAt: string;
  charter: Charter;
  words: Words;
  assets: MadeAsset[];
  composed: ComposerResult;
  caption: string;
  /** The review of the shipped version (after the fix pass when one ran). */
  review: Review;
  /** The first review, when a fix pass ran; null otherwise. */
  firstReview: Review | null;
  /** Lines for the review page: checks still failing, render issues still present, fallbacks taken. */
  flags: string[];
  /** Recognized images this post added to the shared bank, and names it could not find (G32). */
  recognized: { added: RecognizedEntry[]; wanted: string[] };
  costUsd: number;
  stats: CallStats[];
}
