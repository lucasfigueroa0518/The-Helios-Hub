import type { AdDayRow, OffHubPost, OffHubRead } from '@/lib/social-hub/queries/off-hub';
import type { HubPost } from '@/lib/social-hub/types';

/**
 * Organic vs paid and the "Ad spend" line (decisions B, D). Pure.
 *
 * Instagram's reach on a boosted post is organic + paid together; paid is what the ads report, organic is the rest,
 * floored at 0. Reach is not additive across days or ads, so the split is an estimate and is labelled so. Off-hub
 * posts count in these totals (decision B) and cost $0 to make; ad spend counts whoever made the post.
 */

export type SplitPost = {
  key: string;
  label: string;
  offHub: boolean;
  mediaId: string | null;
  permalink: string | null;
  nyDate: string | null;
  reach: number;
  interactions: number;
};

export type SplitRow = { key: string; label: string; offHub: boolean; nyDate: string | null; organicReach: number; paidReach: number; spendMicros: number };

export type AdSplit = {
  connected: boolean;
  spendMicros: number;
  matchedMicros: number;
  unmatchedMicros: number;
  /** Posts with any matched spend in the range. */
  boostedPosts: number;
  reach: { total: number; organic: number; paid: number };
  interactions: { total: number; organic: number; paid: number };
  /** Spend per 1,000 paid reach, micro-dollars; null with no paid reach. */
  per1kPaidReachMicros: number | null;
  offHub: { posts: number; reach: number; interactions: number };
  /** Posts with ad spend, most spend first. */
  rows: SplitRow[];
};

const inRange = (day: string | null, from: string, to: string) => Boolean(day && day >= from && day <= to);

export function hubSplitPosts(posts: readonly HubPost[]): SplitPost[] {
  return posts
    .filter((p) => p.status === 'published')
    .map((p) => ({
      key: p.id,
      label: p.name,
      offHub: false,
      mediaId: null,
      permalink: p.permalink,
      nyDate: p.nyDate,
      reach: p.metrics.reach ?? 0,
      interactions: p.metrics.totalInteractions ?? 0,
    }));
}

const FORMAT_LABEL: Record<OffHubPost['format'], string> = { feed: 'Post', reel: 'Reel', story: 'Story' };

export function offHubSplitPosts(posts: readonly OffHubPost[]): SplitPost[] {
  return posts.map((p) => ({
    key: p.id,
    label: FORMAT_LABEL[p.format],
    offHub: true,
    mediaId: p.mediaId,
    permalink: p.permalink,
    nyDate: p.nyDate,
    reach: p.reach ?? 0,
    interactions: p.interactions ?? 0,
  }));
}

export function adSplit(input: { posts: readonly SplitPost[]; ads: readonly AdDayRow[]; connected: boolean; from: string; to: string }): AdSplit {
  const { from, to } = input;
  const ads = input.ads.filter((a) => inRange(a.nyDate, from, to));
  const posts = input.posts.filter((p) => inRange(p.nyDate, from, to));

  type Paid = { spend: number; reach: number; engagements: number; permalink: string | null };
  const byMedia = new Map<string, Paid>();
  let spendMicros = 0;
  let unmatchedMicros = 0;
  let paidReach = 0;
  let paidEngagements = 0;
  for (const a of ads) {
    spendMicros += a.spendMicros;
    paidReach += a.reach;
    paidEngagements += a.engagements;
    if (!a.mediaId) {
      unmatchedMicros += a.spendMicros;
      continue;
    }
    const p = byMedia.get(a.mediaId) ?? { spend: 0, reach: 0, engagements: 0, permalink: a.permalink };
    p.spend += a.spendMicros;
    p.reach += a.reach;
    p.engagements += a.engagements;
    p.permalink ??= a.permalink;
    byMedia.set(a.mediaId, p);
  }
  const byPermalink = new Map([...byMedia.values()].filter((p) => p.permalink).map((p) => [p.permalink!, p]));
  const paidOf = (p: SplitPost): Paid | null => (p.mediaId ? byMedia.get(p.mediaId) : undefined) ?? (p.permalink ? byPermalink.get(p.permalink) : undefined) ?? null;

  const totalReach = posts.reduce((n, p) => n + p.reach, 0);
  const totalInteractions = posts.reduce((n, p) => n + p.interactions, 0);
  const rows: SplitRow[] = [];
  for (const p of posts) {
    const paid = paidOf(p);
    if (!paid || paid.spend <= 0) continue;
    rows.push({ key: p.key, label: p.label, offHub: p.offHub, nyDate: p.nyDate, organicReach: Math.max(0, p.reach - paid.reach), paidReach: paid.reach, spendMicros: paid.spend });
  }
  rows.sort((a, b) => b.spendMicros - a.spendMicros || a.key.localeCompare(b.key));
  const off = posts.filter((p) => p.offHub);
  return {
    connected: input.connected,
    spendMicros,
    matchedMicros: spendMicros - unmatchedMicros,
    unmatchedMicros,
    boostedPosts: byMedia.size,
    reach: { total: totalReach, organic: Math.max(0, totalReach - paidReach), paid: paidReach },
    interactions: { total: totalInteractions, organic: Math.max(0, totalInteractions - paidEngagements), paid: paidEngagements },
    per1kPaidReachMicros: paidReach > 0 ? Math.round((spendMicros / paidReach) * 1000) : null,
    offHub: { posts: off.length, reach: off.reduce((n, p) => n + p.reach, 0), interactions: off.reduce((n, p) => n + p.interactions, 0) },
    rows,
  };
}

/** The split for a dataset's published posts plus its off-hub read. */
export function datasetSplit(posts: readonly HubPost[], offHub: OffHubRead | undefined, from: string, to: string): AdSplit {
  const read = offHub ?? { posts: [], ads: [], adConnected: false };
  return adSplit({ posts: [...hubSplitPosts(posts), ...offHubSplitPosts(read.posts)], ads: read.ads, connected: read.adConnected, from, to });
}
