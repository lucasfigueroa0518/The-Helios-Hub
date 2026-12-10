'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronDown, Plus } from 'lucide-react';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/Menu';
import { Segmented } from '@/components/ui/Segmented';
import { TagBadge } from '@/app/components/tag-badge';
import { TagInputPopover } from '@/app/components/tag-input-popover';
import { hubGetJson, invalidateHubCache } from '@/app/hub/hub-data';
import { HubLoadingSpinner } from '@/app/hub/hub-loading';
import { requestJson } from '@/lib/client-request';
import type { AnalyticsSummary } from '@/lib/analytics';
import {
  ChoiceList,
  FilterAccordion,
  MobileFilterBar,
  MobileFilterMenu,
} from '@/app/components/mobile-filter-menu';

// The drilldown drawer only opens on a click; load it on first use.
const AnalyticsDrilldownDrawer = dynamic(
  () => import('@/app/hub/analytics-drilldown-drawer').then((m) => m.AnalyticsDrilldownDrawer),
  { ssr: false },
);

type Period = 'week' | 'month' | 'all' | 'custom';
type ViewMode = 'campaigns' | 'per_sender';
type AnalyticsMenuSection = 'period' | 'content' | 'sender' | 'address' | 'campaigns' | 'tags';

type RunRow = {
  id: string;
  campaign_name: string;
  run_type: string;
  status: string;
  lead_count: number;
  created_at: string;
  excluded: boolean;
  reason: string | null;
};

function formatUsd(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return '—';
  return `$${value.toFixed(2)}`;
}

function formatPct(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

export function AnalyticsHub() {
  const [period, setPeriod] = useState<Period>('week');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  // Filters
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [selectedIdentitySlug, setSelectedIdentitySlug] = useState<string>('');
  const [selectedFromEmail, setSelectedFromEmail] = useState<string>('');
  const [selectedMessageMode, setSelectedMessageMode] = useState<'all' | 'ai' | 'custom'>('all');

  const [viewMode, setViewMode] = useState<ViewMode>('campaigns');
  const [expandedIdentity, setExpandedIdentity] = useState<string | null>(null);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [selectedExclusions, setSelectedExclusions] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Ref locks: two clicks in the same frame send one request.
  const busyLock = useRef(false);
  const tagLock = useRef(false);

  // Drilldown state
  const [drilldownMetricKey, setDrilldownMetricKey] = useState<string | null>(null);

  // Inline Tagging state for Campaign Matrix
  const [editingTagCampaignId, setEditingTagCampaignId] = useState<string | null>(null);
  const [campaignMenuOpen, setCampaignMenuOpen] = useState(false);
  const campaignFilterRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openSection, setOpenSection] = useState<AnalyticsMenuSection | null>(null);

  const summaryEnabled = period !== 'custom' || (Boolean(customFrom) && Boolean(customTo));

  const activeFilterCount =
    (selectedCampaignIds.length ? 1 : 0) +
    (selectedTags.length ? 1 : 0) +
    (selectedUserId ? 1 : 0) +
    (selectedIdentitySlug ? 1 : 0) +
    (selectedFromEmail ? 1 : 0) +
    (selectedMessageMode !== 'all' ? 1 : 0) +
    (period === 'custom' ? 1 : 0);

  async function loadSummary() {
    if (!summaryEnabled) return;
    if (!summary) setLoading(true);
    try {
      const params = new URLSearchParams({ period });
      if (period === 'custom') {
        params.set('from', customFrom);
        params.set('to', customTo);
      }
      if (selectedCampaignIds.length) {
        params.set('campaignIds', selectedCampaignIds.join(','));
      }
      if (selectedTags.length) {
        params.set('tags', selectedTags.join(','));
      }
      if (selectedUserId) {
        params.set('userId', selectedUserId);
      }
      if (selectedIdentitySlug) params.set('identitySlug', selectedIdentitySlug);
      if (selectedFromEmail) params.set('fromEmail', selectedFromEmail);
      if (selectedMessageMode !== 'all') params.set('messageMode', selectedMessageMode);

      const summaryData = await hubGetJson<AnalyticsSummary>(
        `/api/analytics/summary?${params.toString()}`,
      );
      setSummary(summaryData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, customFrom, customTo, selectedCampaignIds, selectedTags, selectedUserId, selectedIdentitySlug, selectedFromEmail, selectedMessageMode]);

  // Load runs after the summary settles so we don't open two heavy queries
  // at once against the session pooler.
  useEffect(() => {
    if (!summary) return;
    let cancelled = false;
    void hubGetJson<{ runs: RunRow[] }>('/api/analytics/runs')
      .then((runsData) => {
        if (!cancelled) setRuns(runsData.runs);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [summary]);

  useEffect(() => {
    if (!campaignMenuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (!campaignFilterRef.current?.contains(event.target as Node)) {
        setCampaignMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setCampaignMenuOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [campaignMenuOpen]);

  const selectedExcluded = useMemo(
    () => [...selectedExclusions].every((id) => runs.find((r) => r.id === id)?.excluded),
    [selectedExclusions, runs],
  );

  function toggleExclusion(id: string) {
    setSelectedExclusions((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function excludeSelected() {
    if (busyLock.current) return;
    busyLock.current = true;
    setBusy(true);
    try {
      await requestJson('/api/analytics/runs/exclude', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runIds: [...selectedExclusions] }),
      });
      setSelectedExclusions(new Set());
      invalidateHubCache('/api/analytics');
      const runsData = await hubGetJson<{ runs: RunRow[] }>('/api/analytics/runs', { force: true });
      setRuns(runsData.runs);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to exclude runs');
    } finally {
      busyLock.current = false;
      setBusy(false);
    }
  }

  async function includeSelected() {
    if (busyLock.current) return;
    busyLock.current = true;
    setBusy(true);
    try {
      await requestJson('/api/analytics/runs/include', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runIds: [...selectedExclusions] }),
      });
      setSelectedExclusions(new Set());
      invalidateHubCache('/api/analytics');
      const runsData = await hubGetJson<{ runs: RunRow[] }>('/api/analytics/runs', { force: true });
      setRuns(runsData.runs);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to include runs');
    } finally {
      busyLock.current = false;
      setBusy(false);
    }
  }

  function resetFilters() {
    setPeriod('week');
    setCustomFrom('');
    setCustomTo('');
    setSelectedCampaignIds([]);
    setSelectedTags([]);
    setSelectedUserId('');
    setSelectedIdentitySlug('');
    setSelectedFromEmail('');
    setSelectedMessageMode('all');
  }

  function toggleTagFilter(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  function toggleCampaignFilter(id: string) {
    setSelectedCampaignIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );
  }

  async function handleAddTag(campaignId: string, tagName: string, colorId: string) {
    if (tagLock.current) return;
    tagLock.current = true;
    try {
      await requestJson(`/api/campaigns/${campaignId}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: tagName, color: colorId }),
      });
      setEditingTagCampaignId(null);
      invalidateHubCache('/api/analytics');
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add tag');
    } finally {
      tagLock.current = false;
    }
  }

  async function handleRemoveTag(campaignId: string, tag: string) {
    if (tagLock.current) return;
    tagLock.current = true;
    try {
      await requestJson(`/api/campaigns/${campaignId}/tags?tag=${encodeURIComponent(tag)}`, {
        method: 'DELETE',
      });
      invalidateHubCache('/api/analytics');
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove tag');
    } finally {
      tagLock.current = false;
    }
  }

  const metrics = summary?.aggregate;

  const campaignTriggerLabel = useMemo(() => {
    if (selectedCampaignIds.length === 0) return 'All campaigns';
    if (selectedCampaignIds.length === 1) {
      const match = summary?.available_campaigns?.find((c) => c.id === selectedCampaignIds[0]);
      return match?.name ?? '1 campaign';
    }
    return `${selectedCampaignIds.length} campaigns`;
  }, [selectedCampaignIds, summary?.available_campaigns]);

  if (loading && !summary) {
    return <HubLoadingSpinner label="Loading analytics" />;
  }

  const periodLabel = period === 'week' ? '1 week' : period === 'month' ? '1 month' : period === 'all' ? 'All time' : 'Custom';
  const profileLabel = selectedIdentitySlug === 'lucas' ? 'Lucas Figueroa' : selectedIdentitySlug === 'tommy' ? 'Thomas Pozo' : 'All profiles';
  const drill = (key: string) => () => setDrilldownMetricKey(key);

  return (
    <main className="ox-an">
      <header className="hx-glow ox-an-head">
        <h1 className="hx-title">Analytics Hub</h1>
        <p className="ox-an-sub">Cold outreach campaign spend & conversion actuals</p>
      </header>

      {error && <p className="ox-an-error">{error}</p>}

      <MobileFilterBar
        title="Filters"
        summary={[
          periodLabel,
          selectedMessageMode === 'all' ? 'All content' : selectedMessageMode === 'ai' ? 'AI-generated' : 'Custom message',
          campaignTriggerLabel,
        ].join(' · ')}
        onOpen={() => setMenuOpen(true)}
      />

      <section className="ox-an-filters hub-desktop-toolbar" aria-label="Filters">
        <div className="ox-an-filters__row">
          <Segmented
            label="Date range"
            value={period}
            onChange={setPeriod}
            options={[
              { value: 'week', label: '1 week' },
              { value: 'month', label: '1 month' },
              { value: 'all', label: 'All time' },
              { value: 'custom', label: 'Custom' },
            ]}
          />
          <Segmented
            label="Content"
            value={selectedMessageMode}
            onChange={setSelectedMessageMode}
            options={[
              { value: 'all', label: 'All' },
              { value: 'ai', label: 'AI-generated' },
              { value: 'custom', label: 'Custom message' },
            ]}
          />
          {period === 'custom' && (
            <div className="ox-an-dates">
              <input className="hx-input" type="date" aria-label="From date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <span className="hx-muted">to</span>
              <input className="hx-input" type="date" aria-label="To date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </div>
          )}
          <OxPick
            label="Sender profile"
            value={selectedIdentitySlug}
            current={profileLabel}
            options={[
              { value: '', label: 'All profiles' },
              { value: 'lucas', label: 'Lucas Figueroa' },
              { value: 'tommy', label: 'Thomas Pozo' },
            ]}
            onChange={(v) => {
              setSelectedIdentitySlug(v);
              setSelectedFromEmail('');
            }}
          />
          <OxPick
            label="From address"
            value={selectedFromEmail}
            current={selectedFromEmail || 'All addresses'}
            options={[
              { value: '', label: 'All addresses' },
              ...(summary?.available_inboxes ?? [])
                .filter((inbox) => !selectedIdentitySlug || inbox.identity_slug === selectedIdentitySlug)
                .map((inbox) => ({ value: inbox.email, label: inbox.email })),
            ]}
            onChange={setSelectedFromEmail}
          />
          {summary?.available_campaigns?.length ? (
            <div className="hx-pop hx-pop--left ox-an-pick" ref={campaignFilterRef}>
              <button
                type="button"
                className="hx-btn"
                aria-haspopup="menu"
                aria-expanded={campaignMenuOpen}
                aria-label={`Campaigns: ${campaignTriggerLabel}`}
                onClick={() => setCampaignMenuOpen((open) => !open)}
              >
                {campaignTriggerLabel}
                <ChevronDown aria-hidden="true" />
              </button>
              {campaignMenuOpen ? (
                <Menu label="Campaigns">
                  <MenuItem
                    aria-checked={selectedCampaignIds.length === 0}
                    data-state={selectedCampaignIds.length === 0 ? 'selected' : undefined}
                    onClick={() => setSelectedCampaignIds([])}
                  >
                    All campaigns
                  </MenuItem>
                  <MenuSeparator />
                  {summary.available_campaigns.map((c) => {
                    const isSelected = selectedCampaignIds.includes(c.id);
                    return (
                      <MenuItem
                        key={c.id}
                        aria-checked={isSelected}
                        data-state={isSelected ? 'selected' : undefined}
                        onClick={() => toggleCampaignFilter(c.id)}
                      >
                        {c.name}
                      </MenuItem>
                    );
                  })}
                </Menu>
              ) : null}
            </div>
          ) : null}
          {activeFilterCount > 0 && (
            <>
              <span className="hx-muted ox-an-small">{activeFilterCount} active</span>
              <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={resetFilters}>
                Clear all filters
              </button>
            </>
          )}
        </div>

        {summary?.available_tags?.length ? (
          <div className="ox-an-filters__tags">
            <span className="hx-muted ox-an-small">Tags</span>
            {summary.available_tags.map((tag) => (
              <TagBadge
                key={tag}
                tag={tag}
                isSelected={selectedTags.includes(tag)}
                onClick={() => toggleTagFilter(tag)}
                size="sm"
              />
            ))}
          </div>
        ) : null}
      </section>

      {metrics && (
        <>
          <section className="hx-panel">
            <div className="hx-panel__head"><h2 className="hx-panel__label">Spend Analytics</h2></div>
            <div className="hx-tiles">
              <DrillableTile label="Total Hub Spend" value={formatUsd(metrics.total_spend_usd)} sub="Outreach + wasted" onClick={drill('total_hub_spend')} />
              <DrillableTile label="Outreach Spend" value={formatUsd(metrics.outreach_spend_usd)} sub={`${metrics.outreached_leads} outreached leads`} onClick={drill('outreach_spend')} />
              <DrillableTile label="Wasted Spend" value={formatUsd(metrics.wasted_spend_usd)} sub="Unsent manual leads" onClick={drill('wasted_spend')} />
              <DrillableTile label="Spend per lead outreach" value={formatUsd(metrics.spend_per_outreach_usd)} sub={`${metrics.emails_sent} sent emails`} onClick={drill('spend_per_outreach')} />
              <DrillableTile label="Wasted lead rate" value={formatPct(metrics.wasted_lead_rate)} sub={`${metrics.wasted_leads} of ${metrics.total_leads} leads`} onClick={drill('wasted_lead_rate')} />
            </div>
            <div className="hx-tiles">
              <DrillableTile label="Enrichment" value={formatUsd(metrics.enrichment_cost_usd)} sub="Claude research + Apollo + extraction" onClick={drill('enrichment')} />
              <DrillableTile label="Drafting" value={formatUsd(metrics.drafting_cost_usd)} sub="Research/write + replies" onClick={drill('drafting')} />
              <DrillableTile label="Worker" value={formatUsd(metrics.worker_cost_usd)} sub="GCP VM allocated · local $0" onClick={drill('worker')} />
              <DrillableTile
                label="Smartlead"
                value={formatUsd(metrics.smartlead_cost_usd)}
                sub={summary?.delivery ? `Used ${formatPct(summary.delivery.smartleadUsedRatio)} of send capacity` : 'Monthly subscription'}
                onClick={drill('smartlead')}
              />
              <DrillableTile label="Delivery" value={formatUsd(metrics.agentmail_cost_usd)} sub="6 MX hosting plans + verifier + AgentMail" onClick={drill('agentmail')} />
            </div>
            {summary?.delivery ? (
              <p className="hx-muted ox-an-small ox-an-note">
                MX hosting {formatUsd(summary.delivery.fixedUsd)}
                {' · '}Smartlead {formatUsd(summary.delivery.smartleadUsd)}
                {summary.delivery.smartleadClock === 'prorated' ? ' (prorated)' : ''}
                {' · '}used {formatUsd(summary.delivery.smartleadUsedUsd)}
                {' · '}unused {formatUsd(summary.delivery.smartleadUnusedUsd)}
                {' · '}verifier {formatUsd(summary.delivery.perEventUsd)}
                {' · '}legacy AgentMail {formatUsd(summary.delivery.legacyUsd)}
                {summary.delivery.unallocatedUsd > 0 ? ` · unallocated ${formatUsd(summary.delivery.unallocatedUsd)}` : ''}
                {summary.delivery.monthly_used != null ? ` · ${summary.delivery.monthly_used} Smartlead sends this cycle` : ''}
              </p>
            ) : null}
          </section>

          <section className="hx-panel">
            <div className="hx-panel__head"><h2 className="hx-panel__label">Conversion Analytics</h2></div>
            <div className="hx-tiles">
              <DrillableTile label="Emails sent" value={String(metrics.emails_sent)} sub="Smartlead outreach" onClick={drill('emails_sent')} />
              <DrillableTile
                label="Delivered"
                value={String(metrics.emails_delivered)}
                sub={formatPct(metrics.delivery_rate) === '—' ? 'Delivery rate' : `${formatPct(metrics.delivery_rate)} delivery`}
                onClick={drill('delivery_rate')}
              />
              <DrillableTile
                label="Bounced"
                value={String(metrics.emails_bounced)}
                sub={formatPct(metrics.bounce_rate) === '—' ? 'Bounce rate' : `${formatPct(metrics.bounce_rate)} bounce`}
                onClick={drill('emails_bounced')}
              />
              <DrillableTile
                label="Replied"
                value={String(metrics.emails_replied)}
                sub={formatPct(metrics.reply_rate) === '—' ? 'Reply rate' : `${formatPct(metrics.reply_rate)} reply`}
                onClick={drill('reply_rate')}
              />
            </div>
          </section>

          <section className="hx-panel">
            <div className="hx-panel__head">
              <h2 className="hx-panel__label">{viewMode === 'campaigns' ? 'Campaign Performance Matrix' : 'Sender Performance'}</h2>
              <Segmented
                label="View"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: 'campaigns', label: 'By Campaign' },
                  { value: 'per_sender', label: 'By Sender' },
                ]}
              />
            </div>

            {viewMode === 'campaigns' && summary && (
              <div className="ox-an-tablewrap">
                <table className="ox-an-table">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Owner</th>
                      <th>Tags</th>
                      <th>Leads</th>
                      <th>Outreached</th>
                      <th>Wasted rate</th>
                      <th>Sent</th>
                      <th>Delivery %</th>
                      <th>Reply %</th>
                      <th>Outreach $</th>
                      <th>Wasted $</th>
                      <th>Total $</th>
                      <th>Spend/outreach</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.by_campaign.length === 0 && (
                      <tr>
                        <td colSpan={13} className="hx-muted">No campaigns matched current filter criteria.</td>
                      </tr>
                    )}
                    {summary.by_campaign.map((row) => (
                      <tr key={row.campaign_id}>
                        <td className="ox-an-strong">{row.campaign_name}</td>
                        <td className="ox-an-small">{row.owner_name || row.owner_email || row.owner_id.slice(0, 8)}</td>
                        <td>
                          <div className="ox-an-tags">
                            {(row.tag_details?.length ? row.tag_details : row.tags.map((t) => ({ tag: t, color: null }))).map((item) => (
                              <TagBadge
                                key={item.tag}
                                tag={item.tag}
                                color={item.color}
                                onRemove={() => void handleRemoveTag(row.campaign_id, item.tag)}
                                size="sm"
                              />
                            ))}
                            {editingTagCampaignId === row.campaign_id ? (
                              <TagInputPopover
                                onAddTag={(tagName, colorId) => handleAddTag(row.campaign_id, tagName, colorId)}
                                onCancel={() => setEditingTagCampaignId(null)}
                                excludeTags={(row.tag_details?.length ? row.tag_details : row.tags.map((t) => ({ tag: t }))).map((item) => item.tag)}
                              />
                            ) : (
                              <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={() => setEditingTagCampaignId(row.campaign_id)}>
                                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                                Tag
                              </button>
                            )}
                          </div>
                        </td>
                        <td>{row.lead_count}</td>
                        <td>{row.outreached_leads}</td>
                        <td>{formatPct(row.wasted_lead_rate)}</td>
                        <td>{row.emails_sent}</td>
                        <td>{formatPct(row.delivery_rate)}</td>
                        <td>{formatPct(row.reply_rate)}</td>
                        <td>{formatUsd(row.outreach_spend_usd)}</td>
                        <td>{formatUsd(row.wasted_spend_usd)}</td>
                        <td className="ox-an-strong">{formatUsd(row.total_spend_usd)}</td>
                        <td>{formatUsd(row.spend_per_outreach_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {viewMode === 'per_sender' && summary && (
              <div className="ox-an-tablewrap">
                <table className="ox-an-table">
                  <thead>
                    <tr>
                      <th>Sender</th>
                      <th>Sent</th>
                      <th>Delivered</th>
                      <th>Bounced</th>
                      <th>Replied</th>
                      <th>$/email</th>
                      <th>Total Spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(summary.by_identity ?? []).length === 0 && (
                      <tr><td colSpan={7}>No sender activity in this window.</td></tr>
                    )}
                    {(summary.by_identity ?? []).flatMap((row) => {
                      const open = expandedIdentity === row.identity_slug;
                      return [
                        <tr
                          key={row.identity_slug}
                          className="ox-an-click"
                          onClick={() => setExpandedIdentity(open ? null : row.identity_slug)}
                        >
                          <td>
                            <span className="ox-an-strong">{row.display_name}</span>
                            <span className="hx-muted ox-an-small ox-an-gap">
                              {open ? 'Hide inboxes' : `${row.inboxes.length} inbox${row.inboxes.length === 1 ? '' : 'es'}`}
                            </span>
                          </td>
                          <td>{row.emails_sent}</td>
                          <td>{row.emails_delivered}</td>
                          <td>{row.emails_bounced}</td>
                          <td>{row.emails_replied}</td>
                          <td>{formatUsd(row.cost_per_email_usd)}</td>
                          <td className="ox-an-strong">{formatUsd(row.total_spend_usd)}</td>
                        </tr>,
                        ...(open ? row.inboxes.map((inbox) => (
                          <tr key={`${row.identity_slug}-${inbox.from_email}`}>
                            <td className="ox-an-indent">{inbox.from_email}</td>
                            <td>{inbox.emails_sent}</td>
                            <td>{inbox.emails_delivered}</td>
                            <td>{inbox.emails_bounced}</td>
                            <td>{inbox.emails_replied}</td>
                            <td>{formatUsd(inbox.cost_per_email_usd)}</td>
                            <td>{formatUsd(inbox.total_spend_usd)}</td>
                          </tr>
                        )) : []),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <section className="hx-panel">
        <div className="hx-panel__head">
          <div>
            <h2 className="hx-panel__label">Run exclusions</h2>
            <p className="hx-muted ox-an-small ox-an-flush">Multi-select runs to drop from analytics calculations.</p>
          </div>
          <div className="ox-an-actions">
            {selectedExclusions.size > 0 ? (
              <span className="hx-muted ox-an-small">{selectedExclusions.size} selected</span>
            ) : null}
            <button
              type="button"
              className="hx-btn hx-btn--primary"
              disabled={busy || selectedExclusions.size === 0 || selectedExcluded}
              onClick={() => void excludeSelected()}
            >
              Exclude from analytics
            </button>
            <button
              type="button"
              className="hx-btn"
              disabled={busy || selectedExclusions.size === 0 || !selectedExcluded}
              onClick={() => void includeSelected()}
            >
              Include in analytics
            </button>
          </div>
        </div>
        <div className="ox-an-tablewrap">
          <table className="ox-an-table">
            <thead>
              <tr>
                <th />
                <th>Campaign</th>
                <th>Status</th>
                <th>Leads</th>
                <th>Created</th>
                <th>Excluded</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} className={run.excluded ? 'ox-an-excluded' : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      className="ox-an-check"
                      aria-label={`Select run ${run.campaign_name}`}
                      checked={selectedExclusions.has(run.id)}
                      onChange={() => toggleExclusion(run.id)}
                    />
                  </td>
                  <td>{run.campaign_name}</td>
                  <td>{run.status}</td>
                  <td>{run.lead_count}</td>
                  <td>{new Date(run.created_at).toLocaleString()}</td>
                  <td>{run.excluded ? 'Yes' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {summary?.notes?.length ? (
        <ul className="ox-an-notes">
          {summary.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      ) : null}

      <MobileFilterMenu
        title="Analytics filters"
        subtitle="Date range, content, sender, and campaigns."
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      >
        <FilterAccordion
          label="Date range"
          value={period === 'week' ? '1 week' : period === 'month' ? '1 month' : period === 'all' ? 'All time' : 'Custom'}
          open={openSection === 'period'}
          onToggle={() => setOpenSection((current) => (current === 'period' ? null : 'period'))}
        >
          <ChoiceList
            options={[
              { id: 'week', label: '1 week' },
              { id: 'month', label: '1 month' },
              { id: 'all', label: 'All time' },
              { id: 'custom', label: 'Custom' },
            ]}
            value={period}
            onChange={(id) => setPeriod(id as Period)}
          />
          {period === 'custom' ? (
            <div className="ox-an-dates ox-an-dates--menu">
              <input className="hx-input" type="date" aria-label="From date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <span className="hx-muted">to</span>
              <input className="hx-input" type="date" aria-label="To date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </div>
          ) : null}
        </FilterAccordion>
        <FilterAccordion
          label="Content"
          value={selectedMessageMode === 'all' ? 'All' : selectedMessageMode === 'ai' ? 'AI-generated' : 'Custom message'}
          open={openSection === 'content'}
          onToggle={() => setOpenSection((current) => (current === 'content' ? null : 'content'))}
        >
          <ChoiceList
            options={[
              { id: 'all', label: 'All' },
              { id: 'ai', label: 'AI-generated' },
              { id: 'custom', label: 'Custom message' },
            ]}
            value={selectedMessageMode}
            onChange={(id) => setSelectedMessageMode(id as 'all' | 'ai' | 'custom')}
          />
        </FilterAccordion>
        <FilterAccordion
          label="Sender profile"
          value={selectedIdentitySlug === 'lucas' ? 'Lucas Figueroa' : selectedIdentitySlug === 'tommy' ? 'Thomas Pozo' : 'All profiles'}
          open={openSection === 'sender'}
          onToggle={() => setOpenSection((current) => (current === 'sender' ? null : 'sender'))}
        >
          <ChoiceList
            options={[
              { id: '', label: 'All profiles' },
              { id: 'lucas', label: 'Lucas Figueroa' },
              { id: 'tommy', label: 'Thomas Pozo' },
            ]}
            value={selectedIdentitySlug}
            onChange={(id) => {
              setSelectedIdentitySlug(id);
              setSelectedFromEmail('');
            }}
          />
        </FilterAccordion>
        <FilterAccordion
          label="From address"
          value={selectedFromEmail || 'All addresses'}
          open={openSection === 'address'}
          onToggle={() => setOpenSection((current) => (current === 'address' ? null : 'address'))}
        >
          <ChoiceList
            options={[
              { id: '', label: 'All addresses' },
              ...(summary?.available_inboxes ?? [])
                .filter((inbox) => !selectedIdentitySlug || inbox.identity_slug === selectedIdentitySlug)
                .map((inbox) => ({ id: inbox.email, label: inbox.email })),
            ]}
            value={selectedFromEmail}
            onChange={setSelectedFromEmail}
          />
        </FilterAccordion>
        {(summary?.available_campaigns?.length ?? 0) > 0 ? (
          <FilterAccordion
            label="Campaigns"
            value={campaignTriggerLabel}
            open={openSection === 'campaigns'}
            onToggle={() => setOpenSection((current) => (current === 'campaigns' ? null : 'campaigns'))}
          >
            <ChoiceList
              multi
              options={[
                { id: '', label: 'All campaigns' },
                ...(summary?.available_campaigns ?? []).map((campaign) => ({ id: campaign.id, label: campaign.name })),
              ]}
              value={selectedCampaignIds.length ? selectedCampaignIds : ['']}
              onChange={(id) => {
                if (!id) setSelectedCampaignIds([]);
                else toggleCampaignFilter(id);
              }}
            />
          </FilterAccordion>
        ) : null}
        {(summary?.available_tags?.length ?? 0) > 0 ? (
          <FilterAccordion
            label="Tags"
            value={selectedTags.length ? `${selectedTags.length} selected` : 'All tags'}
            open={openSection === 'tags'}
            onToggle={() => setOpenSection((current) => (current === 'tags' ? null : 'tags'))}
          >
            <ChoiceList
              multi
              options={(summary?.available_tags ?? []).map((tag) => ({ id: tag, label: tag }))}
              value={selectedTags}
              onChange={toggleTagFilter}
            />
          </FilterAccordion>
        ) : null}
        {activeFilterCount > 0 ? (
          <div className="hub-mobile-actions ox-an-mobile-actions">
            <button type="button" className="hx-btn" onClick={resetFilters}>Clear all filters</button>
          </div>
        ) : null}
      </MobileFilterMenu>

      {/* Slide-Over Drill-down Drawer */}
      {drilldownMetricKey && (
        <AnalyticsDrilldownDrawer
          metricKey={drilldownMetricKey}
          period={period}
          from={period === 'custom' ? customFrom : undefined}
          to={period === 'custom' ? customTo : undefined}
          campaignIds={selectedCampaignIds}
          tags={selectedTags}
          userId={selectedUserId}
          messageMode={selectedMessageMode}
          onClose={() => setDrilldownMetricKey(null)}
        />
      )}
    </main>
  );
}

function DrillableTile({
  label,
  value,
  sub,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="hx-tile ox-an-tile" onClick={onClick} aria-label={`${label}: ${value}. Drill down`}>
      <span className="hx-tile__label">{label}</span>
      <span className="hx-tile__value">{value}</span>
      {sub && <span className="hx-tile__delta">{sub}</span>}
    </button>
  );
}

/** Tinted button + hub Menu in place of a native select: same options, value and onChange. */
function OxPick({
  label,
  value,
  current,
  options,
  onChange,
}: {
  label: string;
  value: string;
  current: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="hx-pop hx-pop--left ox-an-pick" ref={ref}>
      <button type="button" className="hx-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${current}`} onClick={() => setOpen((v) => !v)}>
        {current}
        <ChevronDown aria-hidden="true" />
      </button>
      {open ? (
        <Menu label={label}>
          {options.map((o) => (
            <MenuItem
              key={o.value || 'all'}
              aria-checked={o.value === value}
              data-state={o.value === value ? 'selected' : undefined}
              onClick={() => { onChange(o.value); setOpen(false); }}
            >
              {o.label}
            </MenuItem>
          ))}
        </Menu>
      ) : null}
    </div>
  );
}
