/**
 * The free fact sheet the judge sees beside each post (usability-judge.md, layer 1). Pure.
 */
import type { FactSheet, Post, Scored } from './types';

const DAY = 86_400_000;

/**
 * `usualEngagement` is the lane's median engagement. When the caller doesn't pass it, it's
 * recovered exactly from the score (engagement ÷ timesUsual); null when that is unknown.
 */
export function buildFactSheet(
  post: Post,
  scored: Scored,
  now: Date,
  opts: { usualEngagement?: number | null } = {},
): FactSheet {
  const usual =
    opts.usualEngagement !== undefined
      ? opts.usualEngagement
      : scored.timesUsual && scored.timesUsual > 0
        ? scored.engagement / scored.timesUsual
        : null;
  const ageDays = Math.round(((now.getTime() - Date.parse(post.takenAt)) / DAY) * 10) / 10;
  const durationS =
    post.format === 'reel'
      ? (post.durationS ?? post.media[0]?.durationS ?? null)
      : post.format === 'carousel'
        ? (post.media.reduce<number | null>((max, m) => (m.durationS != null ? Math.max(max ?? 0, m.durationS) : max), null))
        : null;
  return {
    postId: post.id,
    username: post.username,
    followers: post.followers,
    accountKind: post.accountKind,
    usualEngagement: usual === null ? null : Math.round(usual),
    timesUsual: scored.timesUsual === null ? null : Math.round(scored.timesUsual * 100) / 100,
    isCollab: post.isCollab,
    audio: post.audio,
    ageDays,
    format: post.format,
    slideCount: post.format === 'carousel' ? post.media.length : 1,
    durationS: durationS === null ? null : Math.round(durationS * 10) / 10,
    score: Math.round(scored.score * 10) / 10,
  };
}
