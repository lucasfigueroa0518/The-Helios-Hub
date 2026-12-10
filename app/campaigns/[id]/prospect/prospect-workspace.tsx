'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { CampaignTabs } from '@/app/campaigns/[id]/campaign-tabs';
import { ReviewTable } from '@/app/campaigns/[id]/review/review-table';
import { LivePulse } from '@/app/components/live-pulse';
import { expansionLabel } from '@/lib/auto-campaigns/expansion';
import { requestJson } from '@/lib/client-request';
import type { Campaign } from '@/lib/campaigns';
import type { CampaignSheetViewRow } from '@/lib/campaign-sheet';
import { usePoll } from '@/lib/use-poll';

const SenderSetupModal = dynamic(
  () => import('@/app/campaigns/[id]/draft/sender-setup-modal').then((m) => m.SenderSetupModal),
  { ssr: false },
);

type ProspectLogEntry = {
  at: string;
  kind: string;
  message: string;
  page?: number;
  count?: number;
};

type ProspectPayload = {
  campaign: Campaign;
  days: string[];
  selected_day: string | null;
  leads: CampaignSheetViewRow[];
  pulled_count: number;
  sent_count: number;
  cycle_job: 'pending' | 'in_flight' | null;
  active_run: {
    id: string;
    status: string;
    stats: { prospect?: { log?: ProspectLogEntry[] } };
    error: string | null;
    started_at: string;
  } | null;
};

function prospectActivity(payload: ProspectPayload | null): { busy: boolean; message: string } {
  if (!payload) {
    return { busy: true, message: 'Opening prospecting…' };
  }
  const health = payload.campaign.auto_status ?? 'pending_sender';
  const log = payload.active_run?.stats?.prospect?.log ?? [];
  const latest = log[log.length - 1]?.message;
  if (health === 'pending_sender') {
    return { busy: false, message: 'Sender setup is required before Apollo can run.' };
  }
  if (payload.campaign.status === 'terminated') {
    return { busy: false, message: 'Terminated. This campaign no longer sends or takes capacity.' };
  }
  if (health === 'paused') {
    return { busy: false, message: 'Paused. Edit targeting, then resume.' };
  }
  if (health === 'error') {
    return { busy: false, message: payload.campaign.auto_error || 'The last cycle hit an error.' };
  }
  if (health === 'exhausted') {
    return { busy: false, message: 'Exact and similar profiles are exhausted.' };
  }
  const running = payload.cycle_job === 'pending'
    || payload.cycle_job === 'in_flight'
    || payload.active_run?.status === 'prospecting';
  if (running) {
    return {
      busy: true,
      message: latest ?? (
        payload.cycle_job === 'pending'
          ? 'First cycle is queued. Apollo people search starts next.'
          : 'Running Apollo people search…'
      ),
    };
  }
  if (!payload.campaign.last_cycle_at) {
    return { busy: true, message: 'First cycle is queued. Apollo people search starts next.' };
  }
  if (latest) return { busy: false, message: latest };
  return { busy: false, message: 'Waiting for the next weekday cycle.' };
}

export function ProspectWorkspace({
  campaignId,
  defaultDisplayName,
  defaultWorkEmail,
}: {
  campaignId: string;
  defaultDisplayName: string;
  defaultWorkEmail: string;
}) {
  const [data, setData] = useState<ProspectPayload | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const patchLock = useRef(false);
  const [showSender, setShowSender] = useState(false);
  const [editPaused, setEditPaused] = useState(false);
  const [industry, setIndustry] = useState('');
  const [seniority, setSeniority] = useState('');
  const [geography, setGeography] = useState('');
  const [businessSize, setBusinessSize] = useState('');
  const load = useCallback(async (selected?: string | null) => {
    const params = selected ? `?day=${encodeURIComponent(selected)}` : '';
    const payload = await requestJson<ProspectPayload>(`/api/campaigns/${campaignId}/prospect${params}`);
    setData(payload);
    setDay(payload.selected_day);
    setIndustry(payload.campaign.lead_attributes.industry);
    setSeniority(payload.campaign.lead_attributes.seniority);
    setGeography(payload.campaign.lead_attributes.geography);
    setBusinessSize(payload.campaign.lead_attributes.business_size);
  }, [campaignId]);

  useEffect(() => {
    void load(day).catch((err) => setError(err instanceof Error ? err.message : 'Unable to load prospecting'));
  }, [load, day]);

  const prospectLive = data?.campaign.auto_status === 'live';
  const prospectRunning = data?.active_run?.status === 'prospecting'
    || data?.cycle_job === 'pending'
    || data?.cycle_job === 'in_flight';
  const prospectBusy = !data || !data.campaign.last_cycle_at || prospectRunning;
  usePoll(
    () => load(day),
    data && !prospectLive && !prospectRunning ? null : prospectBusy ? 1000 : 2500,
  );

  const campaign = data?.campaign;
  const days = data?.days ?? [];
  const dayIndex = day ? days.indexOf(day) : 0;
  const live = campaign?.status === 'active' && campaign?.auto_status === 'live';
  const terminated = campaign?.status === 'terminated';
  const health = terminated ? 'terminated' : (campaign?.auto_status ?? 'pending_sender');
  const activity = prospectActivity(data);

  async function patch(body: Record<string, unknown>) {
    if (patchLock.current) return;
    patchLock.current = true;
    setSaving(true);
    try {
      await requestJson(`/api/campaigns/${campaignId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      await load(day);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update campaign');
    } finally {
      setSaving(false);
      patchLock.current = false;
    }
  }

  return (
    <>
      <CampaignTabs
        campaignId={campaignId}
        active="prospect"
        mode="auto"
        showReview={false}
        reviewEnabled={false}
        draftEnabled
      />

      {error ? <p className="ox-error">{error}</p> : null}

      <div className="ox-panel ox-health">
        <LivePulse live={live} />
        {live ? null : <span className="ox-health__status">{health.replace(/_/g, ' ')}</span>}
        {campaign?.auto_error ? <span className="ox-error">{campaign.auto_error}</span> : null}
        <div className="ox-actions">
          {health === 'pending_sender' ? (
            <button type="button" className="hx-btn hx-btn--primary" onClick={() => setShowSender(true)}>
              Complete sender setup
            </button>
          ) : null}
          {live || health === 'error' ? (
            <button type="button" className="hx-btn" disabled={saving} onClick={() => void patch({ auto_status: 'paused' })}>
              Pause
            </button>
          ) : null}
          {health === 'paused' || health === 'error' || health === 'exhausted' ? (
            <button type="button" className="hx-btn hx-btn--primary" disabled={saving} onClick={() => void patch({ auto_status: 'live' })}>
              Resume
            </button>
          ) : null}
          {terminated ? null : (
            <button
              type="button"
              className="hx-btn"
              disabled={saving}
              onClick={() => {
                if (!window.confirm('Terminate this campaign? It stops sending and gives its capacity back. This cannot be resumed.')) return;
                void patch({ status: 'terminated' });
              }}
            >
              Terminate
            </button>
          )}
        </div>
      </div>

      <div className="hx-tiles">
        <div className="hx-tile">
          <div className="hx-tile__label">Total leads</div>
          <div className="hx-tile__value">{data?.pulled_count ?? 0}</div>
        </div>
        <div className="hx-tile">
          <div className="hx-tile__label">Leads this day</div>
          <div className="hx-tile__value">{data?.leads.length ?? 0}</div>
        </div>
        <div className="hx-tile">
          <div className="hx-tile__label">
            {campaign?.delivery_settings.capacity_pct != null ? 'Capacity share' : 'Emails / day'}
          </div>
          <div className="hx-tile__value">
            {campaign?.delivery_settings.capacity_pct != null
              ? `${campaign.delivery_settings.capacity_pct}%`
              : (campaign?.emails_per_day ?? '—')}
          </div>
        </div>
        <div className="hx-tile">
          <div className="hx-tile__label">Profile match</div>
          <div className="hx-tile__value">
            {expansionLabel(campaign?.expansion_step ?? 0)}
          </div>
        </div>
      </div>

      <p className="ox-note">
        {campaign?.lead_attributes.seniority} · {campaign?.lead_attributes.industry} · {campaign?.lead_attributes.geography} · {campaign?.lead_attributes.business_size}
      </p>

      {health === 'paused' ? (
        <details className="ox-panel ox-edit" open={editPaused} onToggle={(event) => setEditPaused(event.currentTarget.open)}>
          <summary>Edit targeting</summary>
          <form
            className="ox-form"
            onSubmit={(event) => {
              event.preventDefault();
              void patch({
                lead_attributes: {
                  industry,
                  seniority,
                  geography,
                  business_size: businessSize,
                },
              });
            }}
          >
            <label className="hx-field"><span className="hx-field__label">Industry</span><input className="hx-input" value={industry} onChange={(e) => setIndustry(e.target.value)} required /></label>
            <label className="hx-field"><span className="hx-field__label">Seniority</span><input className="hx-input" value={seniority} onChange={(e) => setSeniority(e.target.value)} required /></label>
            <label className="hx-field"><span className="hx-field__label">Geography</span><input className="hx-input" value={geography} onChange={(e) => setGeography(e.target.value)} required /></label>
            <label className="hx-field"><span className="hx-field__label">Business size</span><input className="hx-input" value={businessSize} onChange={(e) => setBusinessSize(e.target.value)} required /></label>
            <button className="hx-btn hx-btn--primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save targeting'}</button>
          </form>
        </details>
      ) : null}

      <div className="ox-activity" role="status" aria-live="polite">
        {activity.busy ? <Loader2 size={14} strokeWidth={1.75} className="hx-spin" aria-hidden="true" /> : null}
        <span>{activity.message}</span>
      </div>

      <div className="ox-pager">
        <button
          type="button"
          className="hx-btn hx-btn--ghost hx-btn--icon"
          disabled={dayIndex <= 0}
          onClick={() => dayIndex > 0 && setDay(days[dayIndex - 1] ?? null)}
          aria-label="Previous day"
        >
          <ChevronLeft size={16} strokeWidth={1.75} />
        </button>
        <strong>{day ?? 'No leads yet'}</strong>
        <button
          type="button"
          className="hx-btn hx-btn--ghost hx-btn--icon"
          disabled={dayIndex < 0 || dayIndex >= days.length - 1}
          onClick={() => dayIndex >= 0 && setDay(days[dayIndex + 1] ?? null)}
          aria-label="Next day"
        >
          <ChevronRight size={16} strokeWidth={1.75} />
        </button>
      </div>

      {data?.leads.length ? (
        <ReviewTable campaignId={campaignId} initialRows={data.leads} compact />
      ) : null}

      {showSender ? (
        <SenderSetupModal
          open={showSender}
          defaultDisplayName={defaultDisplayName}
          defaultWorkEmail={defaultWorkEmail}
          onClose={() => setShowSender(false)}
          onSaved={() => {
            setShowSender(false);
            void patch({ auto_status: 'live' });
          }}
        />
      ) : null}
    </>
  );
}
