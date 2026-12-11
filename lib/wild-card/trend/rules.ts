/**
 * Step 2, the free rules (planning/Wild Card/feasibility-filter.md §Step 2; scoring.md for age).
 * Pure functions: each post is kept, rejected with a reason, or told to wait a night.
 *
 * - Older than 30 days → out ('older-than-30d').
 * - Paid partnership or ad → out ('paid'). Unknown (null) is kept: only Business Discovery's
 *   silence, not a signal.
 * - Likes hidden: falls back to comments only when the comment count is there (the score then
 *   compares 3 × comments with the lane's 3 × comments); out only when comments are hidden too
 *   ('likes-hidden').
 * - Reel over 10 s → out ('reel-over-10s'). Video slides in a carousel follow the same rule
 *   ('carousel-video-over-10s'). A video with no file and no duration → out ('reel-no-file' /
 *   'carousel-video-no-file').
 * - Under 24 h old → waits a night (not a rejection).
 *
 * Business Discovery gives no duration, so a watchlist reel's length is read from its file. Rather
 * than downloading every reel, `walkDurations` walks the score-ranked list and probes lazily until
 * N posts have passed: the same result as filtering first, with far fewer downloads.
 */
import type { Post, Rejection } from './types';

export const MAX_VIDEO_S = 10;
export const MAX_AGE_DAYS = 30;
export const WAIT_HOURS = 24;

const HOUR = 3_600_000;

export type RuleOutcome =
  | { outcome: 'keep'; commentsOnly: boolean; needsDuration: boolean }
  | { outcome: 'wait'; reason: 'under-24h' }
  | { outcome: 'reject'; rejection: Rejection };

const reject = (post: Post, reason: string, detail?: string): Rejection => ({
  postId: post.id,
  stage: 'rules',
  reason,
  ...(detail ? { detail } : {}),
});

export function ageHours(post: Post, now: Date): number {
  return (now.getTime() - Date.parse(post.takenAt)) / HOUR;
}

/** 'old' past 30 days, 'wait' under 24 h, else null. */
export function ruleAge(post: Post, now: Date): Rejection | 'wait' | null {
  const h = ageHours(post, now);
  if (!Number.isFinite(h) || h > MAX_AGE_DAYS * 24) return reject(post, 'older-than-30d', `${Math.round(h / 24)} days`);
  if (h < WAIT_HOURS) return 'wait';
  return null;
}

export function rulePaid(post: Post): Rejection | null {
  return post.isPaid === true ? reject(post, 'paid') : null;
}

/** Rejection when likes and comments are both hidden; 'comments-only' when only likes are. */
export function ruleLikes(post: Post): Rejection | 'comments-only' | null {
  if (post.likes !== null) return null;
  if (post.comments !== null) return 'comments-only';
  return reject(post, 'likes-hidden', 'likes and comments hidden');
}

/**
 * The 10-second rule for reels and carousel video slides. Returns a Rejection, 'needs-duration'
 * when a video has a file but no known length yet, or null when it passes.
 */
export function ruleDuration(post: Post): Rejection | 'needs-duration' | null {
  if (post.format === 'reel') {
    const m = post.media[0];
    const d = post.durationS ?? m?.durationS ?? null;
    if (d !== null) return d > MAX_VIDEO_S ? reject(post, 'reel-over-10s', `${d.toFixed(1)} s`) : null;
    if (!m?.url && !m?.file) return reject(post, 'reel-no-file', 'no media file and no duration');
    return 'needs-duration';
  }
  if (post.format === 'carousel') {
    let pending = false;
    for (const [i, m] of post.media.entries()) {
      if (m.kind !== 'video') continue;
      const d = m.durationS ?? null;
      if (d !== null) {
        if (d > MAX_VIDEO_S) return reject(post, 'carousel-video-over-10s', `slide ${i + 1}: ${d.toFixed(1)} s`);
        continue;
      }
      if (!m.url && !m.file) return reject(post, 'carousel-video-no-file', `slide ${i + 1}`);
      pending = true;
    }
    return pending ? 'needs-duration' : null;
  }
  return null;
}

export function applyFreeRules(post: Post, now: Date): RuleOutcome {
  const age = ruleAge(post, now);
  if (age && age !== 'wait') return { outcome: 'reject', rejection: age };
  const paid = rulePaid(post);
  if (paid) return { outcome: 'reject', rejection: paid };
  const likes = ruleLikes(post);
  if (likes && likes !== 'comments-only') return { outcome: 'reject', rejection: likes };
  const dur = ruleDuration(post);
  if (dur && dur !== 'needs-duration') return { outcome: 'reject', rejection: dur };
  if (age === 'wait') return { outcome: 'wait', reason: 'under-24h' };
  return { outcome: 'keep', commentsOnly: likes === 'comments-only', needsDuration: dur === 'needs-duration' };
}

export interface RulesResult {
  /** Go on to scoring. Some still need their video length read (`walkDurations`). */
  passed: Post[];
  /** Under 24 h: scored next night. */
  waiting: Post[];
  rejected: Rejection[];
}

export function applyRules(posts: readonly Post[], now: Date): RulesResult {
  const out: RulesResult = { passed: [], waiting: [], rejected: [] };
  for (const p of posts) {
    const r = applyFreeRules(p, now);
    if (r.outcome === 'keep') out.passed.push(p);
    else if (r.outcome === 'wait') out.waiting.push(p);
    else out.rejected.push(r.rejection);
  }
  return out;
}

/** Fills a post's video durations (download + ffprobe). Returns the updated post; may throw. */
export type DurationProbe = (post: Post) => Promise<Post>;

/**
 * Walks posts in score order and applies the duration rule lazily: a post whose length is already
 * known (or that has no video) is judged directly; one that needs it is probed. Stops once `need`
 * posts have passed (default 50). Posts after that point are never downloaded.
 */
export async function walkDurations(
  ranked: readonly Post[],
  probe: DurationProbe,
  opts: { need?: number; log?: (msg: string) => void } = {},
): Promise<{ passed: Post[]; rejected: Rejection[]; probed: number }> {
  const need = opts.need ?? 50;
  const passed: Post[] = [];
  const rejected: Rejection[] = [];
  let probed = 0;
  for (const post of ranked) {
    if (passed.length >= need) break;
    const first = ruleDuration(post);
    if (first === null) {
      passed.push(post);
      continue;
    }
    if (first !== 'needs-duration') {
      rejected.push(first);
      continue;
    }
    probed += 1;
    let updated: Post;
    try {
      updated = await probe(post);
    } catch (e) {
      opts.log?.(`duration: ${post.id} probe failed: ${(e as Error).message}`);
      rejected.push(reject(post, 'download-failed', (e as Error).message.slice(0, 200)));
      continue;
    }
    const second = ruleDuration(updated);
    if (second === null) passed.push(updated);
    else if (second === 'needs-duration') rejected.push(reject(post, 'duration-unreadable'));
    else rejected.push(second);
  }
  return { passed, rejected, probed };
}

