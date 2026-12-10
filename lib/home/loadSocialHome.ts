import 'server-only';

import { fromHubMedia, type HxMedia } from '@/components/ui/media-base';
import { SOCIAL_HUB_FLAGS } from '@/lib/social-hub/flags';
import { needsApproval, timeLeft, todayPosts } from '@/lib/social-hub/house';
import { HUB_BASE } from '@/lib/social-hub/links';
import { postHref } from '@/lib/social-hub/ids';
import { formatMetric, metricValue } from '@/lib/social-hub/metrics';
import { nyDateOf, timeLabel } from '@/lib/social-hub/time';
import type { HubPost, Vertical } from '@/lib/social-hub/types';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { analyticsTablePosts, overviewKpis, parseQuery } from '@/lib/social-hub/views/analytics';
import { loadHubDataset } from '@/lib/social-hub/views/cached-dataset';
import { signVisibleStoryFrames } from '@/lib/social-hub/views/story-frames';

export type HomePost = { id: string; href: string; title: string; vertical: Vertical; typeLabel: string; media: HxMedia; feed: boolean };

/** What Home shows from the Social Hub (migration 8, "The wall"). Small and serialisable. */
export type SocialHome = {
  approvals: { total: number; items: Array<HomePost & { when: string | null }> } | null;
  performance: {
    kpis: Array<{ label: string; value: string; delta: string; up: boolean }>;
    top: Array<HomePost & { views: string }>;
  } | null;
  today: Array<{ id: string; href: string; time: string; title: string; typeLabel: string; done: boolean; next: boolean }> | null;
  unavailable: boolean;
};

export const HOME_APPROVALS_SHOWN = 8;
const HOME_TOP_POSTS = 3;
const HOME_TODAY_SHOWN = 6;

function delta(value: number | null, previous: number | null): { text: string; up: boolean } {
  if (value == null || previous == null || previous === 0) return { text: '—', up: true };
  const pct = Math.round(((value - previous) / previous) * 100);
  return { text: `${pct > 0 ? '+' : ''}${pct}%`, up: pct >= 0 };
}

function homePost(p: HubPost): HomePost {
  return {
    id: p.id,
    href: postHref(HUB_BASE, p.id),
    title: p.name,
    vertical: p.vertical,
    typeLabel: verticalInfo(p.vertical).label,
    media: fromHubMedia(p.media, { making: p.status === 'generating', failed: p.status === 'failed' }),
    feed: p.format === 'feed',
  };
}

export async function loadSocialHome(now: Date): Promise<SocialHome> {
  const showApprovals = SOCIAL_HUB_FLAGS.views.house;
  const showPerformance = SOCIAL_HUB_FLAGS.views.analytics;
  const empty: SocialHome = { approvals: null, performance: null, today: null, unavailable: false };
  if (!showApprovals && !showPerformance) return empty;
  let dataset;
  try {
    dataset = await loadHubDataset();
  } catch {
    return { ...empty, unavailable: true };
  }
  const all = dataset.posts;

  const waiting = showApprovals ? needsApproval(all, now) : [];
  const q = parseQuery({ range: '7d' }, null, now);
  const overview = showPerformance ? overviewKpis(all, q, null) : null;
  const top = overview ? analyticsTablePosts(overview.posts, q, HOME_TOP_POSTS).items : [];

  // Only the covers on screen get signed story frames, as the Social Hub does.
  const shown = new Set([...waiting.slice(0, HOME_APPROVALS_SHOWN), ...top].map((p) => p.id));
  const signed = await signVisibleStoryFrames(dataset, shown).catch(() => dataset);
  const byId = new Map(signed.posts.map((p) => [p.id, p]));
  const fresh = (p: HubPost) => byId.get(p.id) ?? p;

  const approvals: SocialHome['approvals'] = showApprovals
    ? { total: waiting.length, items: waiting.slice(0, HOME_APPROVALS_SHOWN).map((p) => ({ ...homePost(fresh(p)), when: timeLeft(p, now) })) }
    : null;

  const performance: SocialHome['performance'] = overview
    ? {
      kpis: overview.kpis
        .filter((k) => k.key === 'views' || k.key === 'shares')
        .map((k) => {
          const d = delta(k.value, k.previous);
          return { label: k.label, value: formatMetric(k.value, k.display === 'money' ? 'count' : k.display), delta: d.text, up: d.up };
        }),
      top: top.map((p) => ({ ...homePost(fresh(p)), views: formatMetric(metricValue(p.metrics, 'views'), 'count') })),
    }
    : null;

  let today: SocialHome['today'] = null;
  if (showApprovals) {
    const todayKey = nyDateOf(now);
    const list = todayKey ? todayPosts(all, todayKey) : [];
    let nextMarked = false;
    today = list.slice(0, HOME_TODAY_SHOWN).map((p) => {
      const at = p.postedAt ?? p.publishAt;
      const done = p.status === 'published';
      const next = !nextMarked && !done && p.status === 'scheduled' && !!p.publishAt && Date.parse(p.publishAt) > now.getTime();
      if (next) nextMarked = true;
      return { id: p.id, href: postHref(HUB_BASE, p.id), time: timeLabel(at), title: p.name, typeLabel: verticalInfo(p.vertical).label, done, next };
    });
  }

  return { approvals, performance, today, unavailable: false };
}
