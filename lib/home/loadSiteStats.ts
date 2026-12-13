import 'server-only';

import { unstable_cache } from 'next/cache';

import { liveNetworkingQuery } from '@/lib/networking/repository';
import { calendarStats } from '@/lib/resource-tracker/calendar-stats';
import { gamesOverview, liveGameQuery } from '@/lib/resource-tracker/game-stats';
import { loadSeoSummary } from '@/lib/seo/load-summary';
import { formatMetric } from '@/lib/social-hub/metrics';
import { resolveTrafficRange } from '@/lib/traffic/format';
import { loadTrafficSummary } from '@/lib/traffic/summary';

/** Home's "Last 7 days" site lines: the same loaders /traffic, /seo and /resource-tracker use, cached 10 min. */
export type SiteStat = { label: string; value: string };

const count = (n: number | null | undefined) => formatMetric(n ?? null, 'count');

async function read(): Promise<SiteStat[]> {
  const now = new Date();
  const [traffic, seo, games, calendar] = await Promise.all([
    loadTrafficSummary({ range: resolveTrafficRange({ period: '7d', from: null, to: null }), environment: 'production', filters: [] }).catch(() => null),
    loadSeoSummary(new URLSearchParams({ period: '7d', type: 'web' })).catch(() => null),
    gamesOverview(liveGameQuery(), '14d', now).catch(() => null),
    calendarStats(liveNetworkingQuery, '14d', now, { views: false }).catch(() => null),
  ]);
  const out: SiteStat[] = [];
  if (traffic?.configured) out.push({ label: 'Website visitors', value: count(traffic.totals.visitors) });
  if (seo) out.push({ label: 'SEO clicks · impressions', value: `${count(seo.totals.clicks)} · ${count(seo.totals.impressions)}` });
  if (games?.configured) out.push({ label: 'Game players (14d)', value: count(games.players) });
  if (calendar) out.push({ label: 'Calendar clicks (14d)', value: count(calendar.totals.clicks) });
  return out;
}

export const loadSiteStats = unstable_cache(read, ['home-site-stats-v1'], { revalidate: 600 });
