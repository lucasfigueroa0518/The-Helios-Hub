'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Segmented } from '@/components/ui/Segmented';
import { requestJson } from '@/lib/client-request';
import type { AnalyticsDrilldownData } from '@/lib/analytics-drilldown';

export function AnalyticsDrilldownDrawer({
  metricKey,
  period,
  from,
  to,
  campaignIds,
  tags,
  userId,
  messageMode,
  onClose,
}: {
  metricKey: string;
  period: string;
  from?: string;
  to?: string;
  campaignIds?: string[];
  tags?: string[];
  userId?: string | null;
  messageMode?: 'all' | 'ai' | 'custom';
  onClose: () => void;
}) {
  const [data, setData] = useState<AnalyticsDrilldownData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'campaigns' | 'leads'>('campaigns');

  useEffect(() => {
    let cancelled = false;
    async function fetchDrilldown() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ metricKey, period });
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        if (campaignIds?.length) params.set('campaignIds', campaignIds.join(','));
        if (tags?.length) params.set('tags', tags.join(','));
        if (userId) params.set('userId', userId);
        if (messageMode && messageMode !== 'all') params.set('messageMode', messageMode);

        const result = await requestJson<AnalyticsDrilldownData>(`/api/analytics/drilldown?${params.toString()}`);

        if (!cancelled) {
          setData(result);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error loading details');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void fetchDrilldown();
    return () => {
      cancelled = true;
    };
  }, [metricKey, period, from, to, campaignIds, tags, userId, messageMode]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const maxTrendValue = data?.trend?.length
    ? Math.max(...data.trend.map((t) => t.value), 0.00001)
    : 1;

  return (
    <div className="ox-an-scrim" role="presentation" onClick={onClose}>
      <div
        className="ox-an-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={data?.title || 'Statistic Details'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ox-an-sheet__head">
          <div>
            <h2 className="ox-an-sheet__title">{data?.title || 'Statistic Details'}</h2>
            {data && <div className="ox-an-sheet__total">{data.totalFormatted}</div>}
          </div>
          <button type="button" className="hx-btn hx-btn--ghost hx-btn--icon" onClick={onClose} aria-label="Close drawer">
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="ox-an-sheet__body">
          {loading && <p className="hx-muted">Loading statistic details…</p>}
          {error && <p className="ox-an-error">{error}</p>}

          {!loading && data && (
            <>
              <section className="ox-an-trend">
                <div className="ox-an-trend__head">
                  <span className="ox-an-trend__label">Daily performance trend</span>
                  <span className="hx-muted ox-an-small">{data.trend.length} days in window</span>
                </div>
                <div className="ox-an-trend__bars">
                  {data.trend.map((point) => {
                    const pct = Math.round((point.value / maxTrendValue) * 100);
                    return (
                      <div
                        key={point.date}
                        className="ox-an-trend__col"
                        title={`${point.date}: ${data.unit === 'usd' ? `$${point.value.toFixed(2)}` : data.unit === 'percent' ? `${(point.value * 100).toFixed(1)}%` : point.value.toLocaleString()}`}
                      >
                        <div className="ox-an-trend__bar" style={{ height: `${Math.max(pct, 4)}%` }} />
                        <span className="ox-an-trend__date">{point.date.slice(5)}</span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <Segmented
                label="Drill-down rows"
                value={activeTab}
                onChange={setActiveTab}
                options={[
                  { value: 'campaigns', label: 'By campaign', count: data.campaigns.length },
                  { value: 'leads', label: 'Lead & email rows', count: data.items.length },
                ]}
              />

              {activeTab === 'campaigns' && (
                <div className="ox-an-tablewrap">
                  <table className="ox-an-table">
                    <thead>
                      <tr>
                        <th>Campaign</th>
                        <th>Stat value</th>
                        <th>Leads</th>
                        <th>Emails sent</th>
                        <th>Total spend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.campaigns.length === 0 && (
                        <tr>
                          <td colSpan={5} className="hx-muted">No campaigns matched in this window.</td>
                        </tr>
                      )}
                      {data.campaigns.map((row) => (
                        <tr key={row.campaign_id}>
                          <td className="ox-an-strong">{row.campaign_name}</td>
                          <td className="ox-an-strong">{row.formatted_value}</td>
                          <td>{row.lead_count}</td>
                          <td>{row.emails_sent}</td>
                          <td>${row.total_spend_usd.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'leads' && (
                <div className="ox-an-tablewrap">
                  <table className="ox-an-table">
                    <thead>
                      <tr>
                        <th>Lead</th>
                        <th>Company</th>
                        <th>Campaign</th>
                        <th>Status</th>
                        <th>Spend</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.length === 0 && (
                        <tr>
                          <td colSpan={6} className="hx-muted">No detailed lead rows recorded for this statistic.</td>
                        </tr>
                      )}
                      {data.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div className="ox-an-strong">{item.lead_name}</div>
                            {item.lead_email && <div className="hx-muted ox-an-small">{item.lead_email}</div>}
                          </td>
                          <td>{item.lead_company || '—'}</td>
                          <td>{item.campaign_name}</td>
                          <td>
                            <span className="ox-an-chip">{item.status_or_event}</span>
                          </td>
                          <td title={item.details ?? undefined}>
                            {item.cost_usd == null ? '—' : `$${item.cost_usd.toFixed(2)}`}
                          </td>
                          <td className="hx-muted ox-an-small">{new Date(item.occurred_at).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {data.notes?.length ? (
                <ul className="ox-an-notes">
                  {data.notes.map((note) => <li key={note}>{note}</li>)}
                </ul>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
