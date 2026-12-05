/**
 * The Trend & Strategy node's contract: every stage reads and writes these shapes, and each stage's
 * output is saved to the run folder (`.wild-card/runs/<runId>/<stage>.json`) so a run can resume
 * from any stage and every pick can be traced.
 *
 * Specs: planning/Wild Card/{scoring,feasibility-filter,usability-judge,interpret}.md.
 * Stages: collect → rules → score → media → judge (Jev; Haiku in the comparison) → rank → interpret.
 */

/** Where a post came from. Meta hashtag search is blocked until app review, so hashtags use SC. */
export type Source = 'watchlist' | 'sc-trending' | 'sc-hashtag' | 'sc-keyword';

export type Format = 'photo' | 'carousel' | 'reel';

export interface PostMedia {
  kind: 'image' | 'video';
  /** Remote URL as the source gave it (Meta's expire: save files right away). Null when withheld. */
  url: string | null;
  /** Local path under the run folder once saved. */
  file?: string;
  /** Seconds, for videos (from the source, or read from the saved file). */
  durationS?: number | null;
}

/** One post, normalised across sources. */
export interface Post {
  /** Stable key: `ig:<shortcode>` when the shortcode is known, else `ig:<media id>`. */
  id: string;
  shortcode: string | null;
  permalink: string;
  username: string;
  source: Source;
  /** The baseline pool the post is scored against: the page (watchlist), hashtag, keyword or 'trending'. */
  lane: string;
  format: Format;
  /** ISO timestamp the post went up. */
  takenAt: string;
  caption: string;
  /** Null when the owner hides them. */
  likes: number | null;
  comments: number | null;
  /** Reels only. */
  views: number | null;
  followers: number | null;
  /** Reels: seconds, when the source gives it. */
  durationS: number | null;
  /** Paid partnership or ad; null when the source doesn't say. */
  isPaid: boolean | null;
  isCollab: boolean | null;
  /** Reels: original audio or a licensed song; null when unknown. */
  audio: 'original' | 'licensed' | null;
  accountKind: 'business' | 'creator' | 'personal' | null;
  /** Photo: one image. Carousel: its slides in order. Reel: one video. */
  media: PostMedia[];
  thumbnailUrl: string | null;
}

/** A page from the watchlist (planning/Wild Card/watchlist-picks.md). */
export interface WatchPage {
  username: string;
  love: boolean;
}

export interface Rejection {
  postId: string;
  stage: 'rules' | 'score' | 'media' | 'gates';
  /** Short machine reason, e.g. 'reel-over-10s', 'paid', 'likes-hidden', 'older-than-30d', 'off_3'. */
  reason: string;
  detail?: string;
}

export interface Scored {
  postId: string;
  /** likes + 3 × comments. */
  engagement: number;
  /** The value compared with the lane: log(engagement), or log(engagement ÷ followers) for SC lanes. */
  value: number;
  baselineN: number;
  baselineMedian: number;
  /** Robust z, then shrunk by n ÷ (n + 10). */
  z: number;
  shrunkZ: number;
  /** Normal-curve percentile of the shrunk z, 0–100. */
  percentile: number;
  freshBonus: number;
  loveBonus: number;
  /** percentile + bonuses. */
  score: number;
  /** "× its page's usual": engagement ÷ the lane's median engagement. */
  timesUsual: number | null;
  /** The post beats its lane's median (the only floor). */
  aboveMedian: boolean;
  /**
   * What `value` measures (optional, set by score.ts): log(engagement), log(engagement ÷ followers),
   * or the comments-only fallbacks used when likes are hidden.
   */
  basis?: 'engagement' | 'engagement-per-follower' | 'comments' | 'comments-per-follower';
}

/** Free facts the judge sees beside the post (usability-judge.md, layer 1). */
export interface FactSheet {
  postId: string;
  username: string;
  followers: number | null;
  accountKind: Post['accountKind'];
  usualEngagement: number | null;
  timesUsual: number | null;
  isCollab: boolean | null;
  audio: Post['audio'];
  ageDays: number;
  format: Format;
  slideCount: number;
  durationS: number | null;
  score: number;
}

/** The images a judge sees for one post: the photo, every slide (capped), or 5 reel frames. */
export interface PostImages {
  postId: string;
  /** Local JPEG/PNG paths, in order. */
  files: string[];
}

export type JudgeName = 'jev' | 'haiku';

/**
 * One judge's answers for one post. Keys are the question keys of usability-judge.md
 * (carried_*, content_fits, pop_moment, …, off_1…off_7, truth_claims, plus the log-only asset_*
 * and meme_template). Yes/no answers are probabilities 0–1; scores are 1–10; choices are labels.
 */
export interface Judgement {
  postId: string;
  judge: JudgeName;
  model: string;
  answers: Record<string, number | string>;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export type GateResult = 'pass' | 'fail' | 'unsure';

export interface Ranked {
  postId: string;
  judge: JudgeName;
  gates: Record<string, GateResult>;
  /** The gate that removed it, if any. */
  failedGate: string | null;
  buckets: { content: number; format: number; taste: number };
  usefulness: number;
  /** 1-based place among the posts that passed; null when gated out. */
  rank: number | null;
  picked: boolean;
  /** Personal posts carried by circumstance go to "Ask us" instead of the 15. */
  lane: 'main' | 'ask-us';
}

/** The interpret card (interpret.md §The card). Every field required and concrete. */
export interface InterpretCard {
  postId: string;
  format: string;
  hook: { words: string; type: string };
  skeleton: string;
  look: string;
  tone: string;
  whyItWorked: string[];
  borrowHow: string;
  borrowWhat: string;
  audienceFit: string;
  model: string;
  costUsd: number;
}

/** What one run spent, by vendor. */
export interface RunCost {
  scrapeCreatorsCredits: number;
  jevUsd: number;
  haikuUsd: number;
  interpretUsd: number;
  /** The ideator's night (brainstorm, critic, brief, any pool re-judge). */
  ideatorUsd?: number;
}
