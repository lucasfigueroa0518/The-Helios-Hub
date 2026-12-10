import { parsePeriod, parseSearchType, resolveSeoRange } from '@/lib/seo/format';
import { getPropertyByIdOrUrl, getSummary, latestAvailableDate, latestSyncRun, listProperties } from '@/lib/seo/repository';
import type { SeoSummaryResponse } from '@/lib/seo/types';

/** The SEO summary for a set of query params: used by /api/seo/summary and by /seo to draw the first view on the server. */
export async function loadSeoSummary(searchParams: URLSearchParams): Promise<SeoSummaryResponse> {
  const [property, properties, sync] = await Promise.all([
    getPropertyByIdOrUrl(searchParams.get('property')),
    listProperties(),
    latestSyncRun(),
  ]);
  const searchType = parseSearchType(searchParams.get('type'));
  const latest = property ? await latestAvailableDate(property.id) : await latestAvailableDate();
  const range = resolveSeoRange({
    period: parsePeriod(searchParams.get('period')),
    from: searchParams.get('from'),
    to: searchParams.get('to'),
    latestAvailable: latest,
  });
  const summary = property
    ? await getSummary({ propertyId: property.id, from: range.from, to: range.to, searchType })
    : { totals: { clicks: 0, impressions: 0, ctr: 0, position: 0 }, series: [] };
  return {
    property,
    properties,
    range,
    searchType,
    totals: summary.totals,
    series: summary.series,
    latestAvailableDate: latest,
    lastSyncedAt: property?.last_synced_at ?? null,
    sync,
  };
}
