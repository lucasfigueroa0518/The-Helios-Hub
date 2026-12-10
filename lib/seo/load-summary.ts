import { parsePeriod, parseSearchType, resolveSeoRange } from '@/lib/seo/format';
import { getSummary, latestSyncRun, listPropertiesWithLatest } from '@/lib/seo/repository';
import type { SeoProperty, SeoSummaryResponse } from '@/lib/seo/types';

/** The SEO summary for a set of query params: used by /api/seo/summary and by /seo to draw the first view on the server. */
export async function loadSeoSummary(searchParams: URLSearchParams): Promise<SeoSummaryResponse> {
  // One read gives the list, the chosen property and each property's latest day (same picks as
  // getPropertyByIdOrUrl and latestAvailableDate: id or URL, else heliosgroup.ai, else the first).
  const [rows, sync] = await Promise.all([listPropertiesWithLatest(), latestSyncRun()]);
  const wanted = searchParams.get('property');
  const chosen = wanted
    ? rows.find((row) => row.id === wanted || row.site_url === wanted)
    : rows.find((row) => row.site_url === 'sc-domain:heliosgroup.ai') ?? rows[0];
  const properties: SeoProperty[] = rows.map(({ latest_date: _latest, ...row }) => row);
  const property: SeoProperty | null = chosen ? properties[rows.indexOf(chosen)]! : null;
  const searchType = parseSearchType(searchParams.get('type'));
  // Every daily_totals row belongs to a property (FK), so the overall latest day is the max over properties.
  const latest = chosen
    ? chosen.latest_date
    : rows.reduce<string | null>((max, row) => (row.latest_date && (!max || row.latest_date > max) ? row.latest_date : max), null);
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
