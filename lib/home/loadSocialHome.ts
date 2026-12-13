import 'server-only';

import type { BadgeState } from '@/components/ui/parts';
import { fromHubMedia, type HxMedia } from '@/components/ui/media-base';
import { SOCIAL_HUB_FLAGS } from '@/lib/social-hub/flags';
import { homeSlots } from '@/lib/social-hub/house';
import { HUB_BASE } from '@/lib/social-hub/links';
import { postHref } from '@/lib/social-hub/ids';
import { formatMetric, metricValue } from '@/lib/social-hub/metrics';
import { timeLabel } from '@/lib/social-hub/time';
import type { HubPost, Vertical } from '@/lib/social-hub/types';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { needsPerson } from '@/lib/social-hub/views/state';
import { analyticsTablePosts, overviewKpis, parseQuery } from '@/lib/social-hub/views/analytics';
import { loadHubDataset } from '@/lib/social-hub/views/cached-dataset';
import { signVisibleStoryFrames } from '@/lib/social-hub/views/story-frames';

export type HomePost = { id: string; href: string; title: string; vertical: Vertical; typeLabel: string; media: HxMedia; feed: boolean };

/** What Home shows from the Social Hub (migration 8, "The wall"). Small and serialisable. */
export type SocialHome = {
  /** Today's and tomorrow's slots (Q1-Q4, mockup hub-home-today-tomorrow); `needs` counts only these. */
  content: { needs: number; today: string; tomorrow: string; items: Array<HomePost & { time: string; state: BadgeState; stateLabel: string; tomorrow: boolean }> } | null;
  performance: {
    kpis: Array<{ label: string; value: string; delta: string; up: boolean }>;
    top: Array<HomePost & { views: string }>;
  } | null;
  unavailable: boolean;
};

const HOME_TOP_POSTS = 3;

function slotState(p: HubPost, now: Date): { state: BadgeState; stateLabel: string } {
  if (needsPerson(p, now)) return { state: 'needs', stateLabel: 'Needs you' };
  if (p.status === 'generating') return { state: 'making', stateLabel: 'Making' };
  if (p.status === 'published') return { state: 'published', stateLabel: 'Posted' };
  if (p.status === 'failed') return { state: 'failed', stateLabel: 'Failed' };
  return { state: 'scheduled', stateLabel: 'Scheduled' };
}

function shortDay(nyDate: string): string {
  const [y, m, d] = nyDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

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
  const empty: SocialHome = { content: null, performance: null, unavailable: false };
  if (!showApprovals && !showPerformance) return empty;
  let dataset;
  try {
    dataset = await loadHubDataset();
  } catch {
    return { ...empty, unavailable: true };
  }
  const all = dataset.posts;

  const slots = showApprovals ? homeSlots(all, now) : null;
  const q = parseQuery({ range: '7d' }, null, now);
  const overview = showPerformance ? overviewKpis(all, q, null) : null;
  const top = overview ? analyticsTablePosts(overview.posts, q, HOME_TOP_POSTS).items : [];

  // Only the covers on screen get signed story frames, as the Social Hub does.
  const shown = new Set([...(slots?.posts ?? []), ...top].map((p) => p.id));
  const signed = await signVisibleStoryFrames(dataset, shown).catch(() => dataset);
  const byId = new Map(signed.posts.map((p) => [p.id, p]));
  const fresh = (p: HubPost) => byId.get(p.id) ?? p;

  const content: SocialHome['content'] = slots
    ? {
      needs: slots.posts.filter((p) => needsPerson(p, now)).length,
      today: slots.today ? shortDay(slots.today) : '',
      tomorrow: slots.tomorrow ? shortDay(slots.tomorrow) : '',
      items: slots.posts.map((p) => ({ ...homePost(fresh(p)), time: timeLabel(p.postedAt ?? p.publishAt), ...slotState(p, now), tomorrow: p.nyDate === slots.tomorrow })),
    }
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

  return { content, performance, unavailable: false };
}
