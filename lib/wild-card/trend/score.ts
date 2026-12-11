/**
 * Step 3, the score (planning/Wild Card/scoring.md). Free math, no I/O.
 *
 * engagement = likes + 3 × comments → log space → robust z against the post's lane baseline
 * (median, 1.48 × MAD) → shrunk by n ÷ (n + 10) → normal-curve percentile 0–100 → +5 fresh
 * (≤ 7 days) and +5 love page. The only floor: the post must beat its lane's median
 * (`aboveMedian`); posts below it stay in the output, flagged, and are never picked.
 *
 * Lanes: a watchlist page compares log(engagement) with that page's ~25 fetched posts. A
 * ScrapeCreators lane compares log(engagement ÷ followers) with its rolling 30-day pool when the
 * post's followers are known, else log(engagement); either way only baseline posts with the same
 * numbers available are used, so like is compared with like. Likes hidden (comments known): the
 * engagement is 3 × comments, against the baseline's 3 × comments.
 *
 * Two guards the spec doesn't spell out: log(engagement + 1), so a zero-engagement post stays finite,
 * and a spread floor of 0.1 (log units), so a baseline whose MAD is ~0 can't blow the z up.
 */
import type { Post, Scored } from './types';

export const COMMENT_WEIGHT = 3;
export const MAD_SCALE = 1.48;
export const SHRINK_K = 10;
export const MIN_SPREAD = 0.1;
export const FRESH_DAYS = 7;
export const FRESH_BONUS = 5;
export const LOVE_BONUS = 5;

const DAY = 86_400_000;

/** What a baseline needs from each post: watchlist pages pass their Posts, SC lanes their pool. */
export interface BaselineEntry {
  id: string;
  likes: number | null;
  comments: number | null;
  followers: number | null;
}

export type Basis = NonNullable<Scored['basis']>;

export function median(xs: readonly number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function mad(xs: readonly number[], med = median(xs)): number {
  return median(xs.map((x) => Math.abs(x - med)));
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export function shrink(z: number, n: number, k = SHRINK_K): number {
  return n > 0 ? (z * n) / (n + k) : 0;
}

/** likes + 3 × comments, or 3 × comments when likes are hidden. Null when it can't be formed. */
export function engagementOf(e: { likes: number | null; comments: number | null }, commentsOnly: boolean): number | null {
  if (e.comments === null) return null;
  if (commentsOnly) return COMMENT_WEIGHT * e.comments;
  if (e.likes === null) return null;
  return e.likes + COMMENT_WEIGHT * e.comments;
}

export function chooseBasis(post: Post): Basis {
  const commentsOnly = post.likes === null;
  const perFollower = post.source !== 'watchlist' && post.followers !== null && post.followers > 0;
  if (commentsOnly) return perFollower ? 'comments-per-follower' : 'comments';
  return perFollower ? 'engagement-per-follower' : 'engagement';
}

/** The compared value for one entry on a basis; null when the entry lacks what the basis needs. */
export function valueOf(e: BaselineEntry, basis: Basis): number | null {
  const commentsOnly = basis === 'comments' || basis === 'comments-per-follower';
  const eng = engagementOf(e, commentsOnly);
  if (eng === null) return null;
  if (basis === 'engagement-per-follower' || basis === 'comments-per-follower') {
    if (e.followers === null || e.followers <= 0) return null;
    return Math.log((eng + 1) / e.followers);
  }
  return Math.log(eng + 1);
}

export interface ScoreContext {
  now: Date;
  love: boolean;
}

export function scorePost(post: Post, baseline: readonly BaselineEntry[], ctx: ScoreContext): Scored {
  const basis = chooseBasis(post);
  const commentsOnly = basis === 'comments' || basis === 'comments-per-follower';
  const engagement = engagementOf(post, commentsOnly) ?? 0;
  const value = valueOf(post, basis) ?? Math.log(engagement + 1);

  const values: number[] = [];
  const engagements: number[] = [];
  for (const e of baseline) {
    const v = valueOf(e, basis);
    if (v === null) continue;
    values.push(v);
    engagements.push(engagementOf(e, commentsOnly) ?? 0);
  }
  const n = values.length;
  const med = n ? median(values) : value;
  const spread = n ? Math.max(MAD_SCALE * mad(values, med), MIN_SPREAD) : 1;
  const z = n ? (value - med) / spread : 0;
  const shrunkZ = shrink(z, n);
  const percentile = 100 * normalCdf(shrunkZ);
  const ageDays = (ctx.now.getTime() - Date.parse(post.takenAt)) / DAY;
  const freshBonus = ageDays <= FRESH_DAYS ? FRESH_BONUS : 0;
  const loveBonus = ctx.love ? LOVE_BONUS : 0;
  const medEng = engagements.length ? median(engagements) : NaN;
  return {
    postId: post.id,
    engagement,
    value,
    baselineN: n,
    baselineMedian: med,
    z,
    shrunkZ,
    percentile,
    freshBonus,
    loveBonus,
    score: percentile + freshBonus + loveBonus,
    timesUsual: medEng > 0 ? engagement / medEng : null,
    aboveMedian: n > 0 && value > med,
    basis,
  };
}

/** Scores every post against its lane's baseline. Love is by username (any source). */
export function scoreAll(
  posts: readonly Post[],
  baselines: Readonly<Record<string, readonly BaselineEntry[]>>,
  ctx: { now: Date; lovePages: ReadonlySet<string> },
): Scored[] {
  return posts.map((p) => scorePost(p, baselines[p.lane] ?? [], { now: ctx.now, love: ctx.lovePages.has(p.username) }));
}

/** The pickable order: above-median posts only, best score first (ties: higher shrunk z). */
export function rankForCut(scored: readonly Scored[]): Scored[] {
  return scored.filter((s) => s.aboveMedian).sort((a, b) => b.score - a.score || b.shrunkZ - a.shrunkZ);
}
