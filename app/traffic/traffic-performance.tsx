'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

import { WhMenu } from '@/app/seo/wh-menu';
import { HubLoadingSpinner } from '@/app/hub/hub-loading';
import { requestJson } from '@/lib/client-request';
import {
  addUtcDays,
  earliestTrafficFrom,
  formatCompactNumber,
  formatDeltaPercent,
  formatPagesPerVisitor,
  inclusiveDayCount,
  isoDate,
} from '@/lib/traffic/format';
import {
  TRAFFIC_MAX_RANGE_DAYS,
  type TrafficDimension,
  type TrafficDimensionRow,
  type TrafficEnvironment,
  type TrafficFilter,
  type TrafficPeriod,
  type TrafficSummaryResponse,
} from '@/lib/traffic/types';

import { CHART_METRICS, TrafficChart, type ChartMetric } from './traffic-chart';

const PERIODS: Array<[TrafficPeriod, string]> = [
  ['24h', '24 hours'],
  ['7d', '7 days'],
  ['28d', '28 days'],
  ['62d', '62 days'],
  ['custom', 'More'],
];

const ENV_OPTIONS = [
  { value: 'production', label: 'Production' },
  { value: 'preview', label: 'Preview' },
  { value: 'all', label: 'All environments' },
];

const UTM_OPTIONS: Array<[TrafficDimension, string]> = [
  ['utmSource', 'Source'],
  ['utmMedium', 'Medium'],
  ['utmCampaign', 'Campaign'],
];

const FILTER_LABEL: Record<TrafficDimension, string> = {
  requestPath: 'Page',
  route: 'Route',
  referrerHostname: 'Referrer',
  utmSource: 'UTM source',
  utmMedium: 'UTM medium',
  utmCampaign: 'UTM campaign',
  country: 'Country',
  deviceType: 'Device',
  browserName: 'Browser',
  osName: 'OS',
};

function formatRange(range: { from: string; to: string } | undefined): string | null {
  if (!range) return null;
  const from = new Date(`${range.from}T00:00:00.000Z`);
  const to = new Date(`${range.to}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
  const base = { month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const left = from.toLocaleDateString('en-US', sameYear ? base : { ...base, year: 'numeric' });
  const right = to.toLocaleDateString('en-US', { ...base, year: 'numeric' });
  const days = Math.round((to.getTime() - from.getTime()) / 864e5) + 1;
  if (days === 1) return right;
  return `${left} – ${right} · ${days} days`;
}

function Delta({ value }: { value: number | null }) {
  const label = formatDeltaPercent(value);
  if (!label) return <span className="hx-tile__delta">—</span>;
  const direction = (value ?? 0) > 0 ? 'is-up' : (value ?? 0) < 0 ? 'is-down' : '';
  return (
    <span className="hx-tile__delta">
      <b className={direction || undefined}>{label}</b>
    </span>
  );
}

function TrafficBarList({
  rows,
  totalVisitors,
  display,
  onSelect,
}: {
  rows: TrafficDimensionRow[];
  totalVisitors: number;
  display: 'count' | 'share';
  onSelect: (row: TrafficDimensionRow) => void;
}) {
  const max = Math.max(0, ...rows.map((row) => row.visitors));
  if (!rows.length) {
    return <p className="wh-empty">No rows in this range.</p>;
  }
  return (
    <ul className="wh-bars">
      {rows.map((row) => {
        const width = max > 0 ? (row.visitors / max) * 100 : 0;
        const share = totalVisitors > 0 ? (row.visitors / totalVisitors) * 100 : 0;
        const clickable = Boolean(row.key) && row.key !== 'Others';
        return (
          <li key={row.key || row.label}>
            <button
              type="button"
              className="wh-bar-row"
              disabled={!clickable}
              onClick={() => { if (clickable) onSelect(row); }}
            >
              <span className="wh-bar-row__fill" style={{ width: `${width}%` }} aria-hidden="true" />
              <span className="wh-bar-row__label" title={row.key || row.label}>{row.label}</span>
              <span className="wh-bar-row__value">
                {display === 'share' ? `${Math.round(share)}%` : formatCompactNumber(row.visitors)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PanelTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<[string, string]>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="hx-seg" role="tablist">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          aria-pressed={value === id}
          className="hx-seg__opt"
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * `initialSummary`: the default view (7 days, production, no filters), started on the server with the page so the
 * first numbers don't wait for hydration and then a fetch. Null (or a failure) falls back to the usual fetch.
 */
export function TrafficPerformance({ initialSummary }: { initialSummary?: Promise<TrafficSummaryResponse | null> } = {}) {
  const initialSummaryRef = useRef(initialSummary);
  const [period, setPeriod] = useState<TrafficPeriod>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [environment, setEnvironment] = useState<TrafficEnvironment>('production');
  const [filters, setFilters] = useState<TrafficFilter[]>([]);
  const [enabled, setEnabled] = useState<Record<ChartMetric, boolean>>({
    visitors: true,
    pageviews: true,
  });
  const [pathTab, setPathTab] = useState<'requestPath' | 'route'>('requestPath');
  const [sourceTab, setSourceTab] = useState<'referrerHostname' | 'utm'>('referrerHostname');
  const [utmDimension, setUtmDimension] = useState<TrafficDimension>('utmSource');
  const [deviceTab, setDeviceTab] = useState<'deviceType' | 'browserName'>('deviceType');
  const [summary, setSummary] = useState<TrafficSummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const rangeReady = period !== 'custom' || (Boolean(customFrom) && Boolean(customTo));
  const today = isoDate(new Date());
  const customToBound = customTo || today;
  const customFromMin = earliestTrafficFrom(customToBound);
  const customFromMax = customToBound < today ? customToBound : today;
  const customToMin = customFrom || undefined;
  const latestAllowedTo = customFrom ? addUtcDays(customFrom, TRAFFIC_MAX_RANGE_DAYS - 1) : today;
  const customToMax = latestAllowedTo < today ? latestAllowedTo : today;

  const setClampedCustomFrom = (next: string) => {
    if (!next) {
      setCustomFrom('');
      return;
    }
    if (customTo && next > customTo) {
      setCustomFrom(customTo);
      return;
    }
    if (customTo && inclusiveDayCount(next, customTo) > TRAFFIC_MAX_RANGE_DAYS) {
      setCustomFrom(earliestTrafficFrom(customTo));
      return;
    }
    setCustomFrom(next);
  };

  const setClampedCustomTo = (next: string) => {
    if (!next) {
      setCustomTo('');
      return;
    }
    const to = next > today ? today : next;
    setCustomTo(to);
    if (customFrom && customFrom > to) {
      setCustomFrom(to);
      return;
    }
    if (customFrom && inclusiveDayCount(customFrom, to) > TRAFFIC_MAX_RANGE_DAYS) {
      setCustomFrom(earliestTrafficFrom(to));
    }
  };

  const query = useMemo(() => {
    const params = new URLSearchParams({ period, environment });
    if (period === 'custom') {
      params.set('from', customFrom);
      params.set('to', customTo);
    }
    if (filters.length) params.set('filters', JSON.stringify(filters));
    return params;
  }, [customFrom, customTo, environment, filters, period]);

  useEffect(() => {
    if (!rangeReady) return;
    let cancelled = false;
    setLoading(true);
    // The first run is always the default view, which the server already started.
    const first = initialSummaryRef.current;
    initialSummaryRef.current = undefined;
    const url = `/api/traffic/summary?${query.toString()}`;
    void (first ? first.then((data) => data ?? requestJson<TrafficSummaryResponse>(url)) : requestJson<TrafficSummaryResponse>(url))
      .then((data) => {
        if (cancelled) return;
        setSummary(data);
        setError(data.configured ? data.error : null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load Traffic');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, rangeReady]);

  function toggleMetric(metric: ChartMetric) {
    setEnabled((current) => {
      const next = { ...current, [metric]: !current[metric] };
      if (!CHART_METRICS.some((key) => next[key])) return current;
      return next;
    });
  }

  function setFilter(dimension: TrafficDimension, row: TrafficDimensionRow) {
    if (!row.key || row.key === 'Others') return;
    setFilters((current) => {
      const without = current.filter((item) => item.dimension !== dimension);
      return [...without, { dimension, value: row.key }];
    });
  }

  function removeFilter(dimension: TrafficDimension) {
    setFilters((current) => current.filter((item) => item.dimension !== dimension));
  }

  if (loading && !summary) {
    return <HubLoadingSpinner label="Loading Traffic" />;
  }

  const totals = summary?.totals ?? { visitors: 0, pageviews: 0, pagesPerVisitor: 0 };
  const deltas = summary?.deltas ?? { visitors: null, pageviews: null, pagesPerVisitor: null };
  const rangeLabel = formatRange(summary?.range);
  const breakdowns = summary?.breakdowns;
  const sourceRows = sourceTab === 'utm'
    ? (breakdowns?.[utmDimension as 'utmSource' | 'utmMedium' | 'utmCampaign'] ?? [])
    : (breakdowns?.referrerHostname ?? []);
  const sourceDimension: TrafficDimension = sourceTab === 'utm' ? utmDimension : 'referrerHostname';

  const panel = (head: ReactNode, body: ReactNode, sub?: ReactNode) => (
    <div className="hx-panel">
      <div className="hx-panel__body">
        <div className="wh-panel__head">
          {head}
          <span className="wh-quiet">Visitors</span>
        </div>
        {sub}
        {body}
      </div>
    </div>
  );

  return (
    <main className="app-shell hx wh">
      <header className="hx-glow wh-head">
        <div>
          <h1 className="hx-title">Traffic</h1>
          <p className="wh-head__sub">heliosgroup.ai · Vercel Web Analytics</p>
        </div>
        <span className="wh-quiet">Live from Vercel</span>
      </header>

      {error && <p className="wh-error">{error}</p>}
      {summary && !summary.configured && (
        <p className="wh-quiet">
          Add VERCEL_ANALYTICS_TOKEN, VERCEL_ANALYTICS_TEAM_ID, and
          VERCEL_ANALYTICS_PROJECT_ID for heliosmarketingwebsite. Do not reuse
          Vercel’s reserved VERCEL_PROJECT_ID / VERCEL_ORG_ID — those are this Hub.
        </p>
      )}

      <div className="wh-bar">
        <div className="hx-seg" role="group" aria-label="Date range">
          {PERIODS.map(([value, label]) => (
            <button key={value} type="button" className="hx-seg__opt" aria-pressed={period === value} onClick={() => setPeriod(value)}>
              {label}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="wh-dates">
            <input
              className="hx-input"
              type="date"
              aria-label="From"
              min={customFromMin}
              max={customFromMax}
              value={customFrom}
              onChange={(event) => setClampedCustomFrom(event.target.value)}
            />
            <span className="wh-quiet">to</span>
            <input
              className="hx-input"
              type="date"
              aria-label="To"
              min={customToMin}
              max={customToMax}
              value={customTo}
              onChange={(event) => setClampedCustomTo(event.target.value)}
            />
          </div>
        )}
        <WhMenu
          label="Environment"
          value={environment}
          options={ENV_OPTIONS}
          onChange={(next) => setEnvironment(next as TrafficEnvironment)}
        />
        {rangeLabel && <span className="wh-quiet wh-bar__end">{rangeLabel}</span>}
      </div>

      {filters.length > 0 && (
        <div className="wh-chips">
          {filters.map((filter) => (
            <button
              key={`${filter.dimension}:${filter.value}`}
              type="button"
              className="hx-btn hx-btn--sm"
              aria-label={`Remove filter ${FILTER_LABEL[filter.dimension]}: ${filter.value}`}
              onClick={() => removeFilter(filter.dimension)}
            >
              {FILTER_LABEL[filter.dimension]}: {filter.value}
              <X aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="hx-btn hx-btn--sm hx-btn--ghost" onClick={() => setFilters([])}>
            Clear filters
          </button>
        </div>
      )}

      <div className="hx-tiles">
        {([['visitors', 'Visitors', formatCompactNumber(totals.visitors), deltas.visitors], ['pageviews', 'Page views', formatCompactNumber(totals.pageviews), deltas.pageviews]] as const).map(([metric, label, value, delta]) => (
          <button
            key={metric}
            type="button"
            className={`hx-tile wh-m--${metric}${enabled[metric] ? '' : ' wh-tile--off'}`}
            aria-pressed={enabled[metric]}
            onClick={() => toggleMetric(metric)}
          >
            <span className="hx-tile__label wh-tile__label"><span><i className="wh-dot" aria-hidden="true" />{label}</span></span>
            <span className="hx-tile__value" style={{ display: 'block' }}>{value}</span>
            <Delta value={delta} />
          </button>
        ))}
        <div className="hx-tile">
          <div className="hx-tile__label">Pages / visitor</div>
          <div className="hx-tile__value">{formatPagesPerVisitor(totals.pagesPerVisitor)}</div>
          <Delta value={deltas.pagesPerVisitor} />
        </div>
      </div>

      <div className="hx-panel">
        <div className="hx-panel__body">
          <TrafficChart series={summary?.series ?? []} enabled={enabled} />
        </div>
      </div>

      <div className="wh-panels">
        {panel(
          <PanelTabs tabs={[['requestPath', 'Pages'], ['route', 'Routes']]} value={pathTab} onChange={(next) => setPathTab(next as 'requestPath' | 'route')} />,
          <TrafficBarList rows={breakdowns?.[pathTab] ?? []} totalVisitors={totals.visitors} display="count" onSelect={(row) => setFilter(pathTab, row)} />,
        )}
        {panel(
          <PanelTabs tabs={[['referrerHostname', 'Referrers'], ['utm', 'UTM']]} value={sourceTab} onChange={(next) => setSourceTab(next as 'referrerHostname' | 'utm')} />,
          <TrafficBarList rows={sourceRows} totalVisitors={totals.visitors} display="count" onSelect={(row) => setFilter(sourceDimension, row)} />,
          sourceTab === 'utm' ? (
            <PanelTabs tabs={UTM_OPTIONS} value={utmDimension} onChange={(next) => setUtmDimension(next as TrafficDimension)} />
          ) : null,
        )}
      </div>

      <div className="wh-panels wh-panels--trio">
        {panel(
          <span className="wh-panel__title">Countries</span>,
          <TrafficBarList rows={breakdowns?.country ?? []} totalVisitors={totals.visitors} display="share" onSelect={(row) => setFilter('country', row)} />,
        )}
        {panel(
          <PanelTabs tabs={[['deviceType', 'Devices'], ['browserName', 'Browsers']]} value={deviceTab} onChange={(next) => setDeviceTab(next as 'deviceType' | 'browserName')} />,
          <TrafficBarList rows={breakdowns?.[deviceTab] ?? []} totalVisitors={totals.visitors} display="share" onSelect={(row) => setFilter(deviceTab, row)} />,
        )}
        {panel(
          <span className="wh-panel__title">Operating systems</span>,
          <TrafficBarList rows={breakdowns?.osName ?? []} totalVisitors={totals.visitors} display="share" onSelect={(row) => setFilter('osName', row)} />,
        )}
      </div>
    </main>
  );
}
