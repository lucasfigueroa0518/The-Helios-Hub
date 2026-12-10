'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';

import type { DraftingSnapshot } from '@/app/campaigns/[id]/draft/types';

export type ExportPulse = {
  id: number;
  recipientLabel: string;
  approvedCount: number;
} | null;

/**
 * Download visual guide — only appears after the user downloads a draft for
 * export. Sending lives on the draft card; this panel is the export queue.
 */
export function ExportPanel({
  campaignId,
  snapshot,
  exportPulse,
  onSwitchToLeads,
}: {
  campaignId: string;
  snapshot: DraftingSnapshot;
  exportPulse: ExportPulse;
  onSwitchToLeads: () => void;
}) {
  const { exports: exportState, counts } = snapshot;
  const unresolvedLeads = counts.leads_attention + counts.verifying_mailbox + counts.waiting_for_enrichment;
  const [pulseVisible, setPulseVisible] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    if (!exportPulse) return;
    setPulseKey(exportPulse.id);
    setPulseVisible(true);
    const timer = window.setTimeout(() => setPulseVisible(false), 2200);
    return () => window.clearTimeout(timer);
  }, [exportPulse]);

  const exportReadyCount = counts.approved;
  // Stay visible briefly after a download toast even if the optimistic count
  // has not landed yet; otherwise only show once something is queued for export.
  const showGuide = exportReadyCount > 0 || pulseVisible;
  if (!showGuide) return null;

  const generatedForReview = Math.max(counts.generated, exportReadyCount, 1);
  const exportPct = Math.min(100, Math.round((exportReadyCount / generatedForReview) * 100));

  const disabledLink = { 'aria-disabled': true, tabIndex: -1 } as const;

  return (
    <section
      className={`hx-panel ox-dexport${pulseVisible ? ' ox-dexport--pulse' : ''}`}
      aria-labelledby="drafting-export-heading"
    >
      <header className="hx-panel__head">
        <h3 className="hx-panel__label" id="drafting-export-heading">
          {exportState.available ? 'Ready to export' : 'Export queue'}
        </h3>
      </header>
      <div className="hx-panel__body">
        <p className="ox-dnote">
          {exportReadyCount === 0
            ? 'Downloaded drafts land here for CSV or Cowork export.'
            : `${exportReadyCount} downloaded draft${exportReadyCount === 1 ? '' : 's'} ready to export.`}
        </p>
        <div className="ox-dexport__queue" aria-live="polite">
          <div className="ox-dexport__head">
            <span className="hx-muted">Downloaded</span>
            <strong key={`approved-${exportReadyCount}-${pulseKey}`} className="ox-dexport__count">
              {exportReadyCount}
            </strong>
            <span className="hx-muted">of {generatedForReview} generated</span>
          </div>
          <div
            className="ox-dprogress__track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={generatedForReview}
            aria-valuenow={exportReadyCount}
            aria-valuetext={`${exportReadyCount} of ${generatedForReview} drafts downloaded for export`}
          >
            <div className="ox-dprogress__fill" style={{ width: `${exportPct}%` }} />
          </div>
          {pulseVisible && exportPulse ? (
            <p key={pulseKey} className="ox-dnote ox-dexport__toast" role="status">
              <Check size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>
                <strong>{exportPulse.recipientLabel}</strong>
                {' '}queued for export
              </span>
            </p>
          ) : (
            <p className="ox-dnote">
              Use Download on a draft to add it here, then export when you are ready.
            </p>
          )}
        </div>

        {unresolvedLeads > 0 ? (
          <p className="ox-dnote">
            {unresolvedLeads} lead{unresolvedLeads === 1 ? '' : 's'} still need verification or correction.{' '}
            <button type="button" className="ox-dlink" onClick={onSwitchToLeads}>
              View in Leads mode
            </button>
          </p>
        ) : null}

        <div className="ox-dacts">
          {exportState.available ? (
            <a className="hx-btn hx-btn--primary" href={`/api/campaigns/${campaignId}/drafting/export?type=mail`}>
              Export mail-ready CSV
            </a>
          ) : (
            <a className="hx-btn hx-btn--primary ox-dlink--off" {...disabledLink}>Export mail-ready CSV</a>
          )}
          {exportState.available ? (
            <a className="hx-btn" href={`/api/campaigns/${campaignId}/drafting/export?type=cowork`}>
              Export Claude Cowork prompt
            </a>
          ) : (
            <a className="hx-btn ox-dlink--off" {...disabledLink}>Export Claude Cowork prompt</a>
          )}
        </div>
      </div>
    </section>
  );
}
