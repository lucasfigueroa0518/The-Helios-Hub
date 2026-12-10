'use client';

import { LoaderCircle } from 'lucide-react';

import { DraftingProgressPlane } from '@/app/components/plane-flight';
import type { DraftingSnapshot } from '@/app/campaigns/[id]/draft/types';

function statusSentence(snapshot: DraftingSnapshot | null, launching: boolean) {
  if (launching && !snapshot) {
    return 'Starting drafting workspace…';
  }
  if (!snapshot) {
    return 'Loading drafting workspace…';
  }
  const { counts, workspace, progress, rescue } = snapshot;
  if (workspace.paused || workspace.status === 'paused') {
    return 'Drafting paused — click Resume to continue';
  }
  if (launching) {
    return 'Starting drafting workspace…';
  }
  if (workspace.review_complete && counts.mailbox_valid_total > 0) {
    return `All ${counts.mailbox_valid_total} valid-email drafts are downloaded`;
  }
  if (workspace.generation_complete) {
    return 'All valid emails drafted';
  }
  if (!rescue.worker_healthy && !workspace.generation_complete) {
    return 'Drafting paused — worker offline';
  }
  if (counts.running > 0) {
    const total = progress.mailbox_valid_total;
    return `Drafting ${total} valid email${total === 1 ? '' : 's'} · ${progress.generated} of ${total} drafted`;
  }
  if (progress.mailbox_valid_total > 0) {
    return `${progress.generated} of ${progress.mailbox_valid_total} valid emails drafted`;
  }
  return 'No mailbox-verified valid emails yet';
}

export function DraftingStatusStrip({
  snapshot,
  launching,
  leadsAttention,
  pollError,
  decisionsMade,
  rescueBusy,
  rescueNotice,
  pauseBusy,
  resumeBusy,
  cancelRunBusy,
  pauseNotice,
  onRetryPoll,
  onRescue,
  onPause,
  onResume,
  onCancelRun,
  onSelectEmail,
  onSelectLeads,
}: {
  snapshot: DraftingSnapshot | null;
  launching: boolean;
  leadsAttention: number;
  pollError: string | null;
  decisionsMade: number;
  rescueBusy?: boolean;
  rescueNotice?: string | null;
  pauseBusy?: boolean;
  resumeBusy?: boolean;
  cancelRunBusy?: boolean;
  pauseNotice?: string | null;
  onRetryPoll: () => void;
  onRescue?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onCancelRun?: () => void;
  onSelectEmail: () => void;
  onSelectLeads: () => void;
}) {
  const running = launching || ((snapshot?.counts.running ?? 0) > 0 && !snapshot?.workspace.paused);
  const progressMax = snapshot?.progress.mailbox_valid_total ?? 0;
  const progressValue = snapshot?.progress.generated ?? 0;
  const showPlane = running;
  const showTiles = Boolean(snapshot) || launching;
  const sentence = statusSentence(snapshot, launching);
  const rescue = snapshot?.rescue;
  const workspacePaused = Boolean(snapshot?.workspace.paused || snapshot?.workspace.status === 'paused');
  const showRescue = Boolean(rescue?.needed && onRescue && !workspacePaused);
  const showPause = Boolean(
    onPause
    && snapshot
    && !workspacePaused
    && !snapshot.workspace.generation_complete
    && snapshot.workspace.status === 'active',
  );
  const showResume = Boolean(onResume && workspacePaused);

  return (
    <div
      className={`ox-dstrip${running ? ' ox-dstrip--active' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy={running || Boolean(rescueBusy)}
    >
      {showPlane ? <DraftingProgressPlane /> : null}

      <div className="ox-dstrip__head">
        {running ? <LoaderCircle className="hx-spin ox-icon" aria-hidden="true" /> : null}
        <p className="ox-dstrip__sentence">{sentence}</p>
      </div>

      <div className="ox-dprogress">
        {progressMax === 0 ? (
          <>
            {running ? (
              <div className="ox-dprogress__track" aria-hidden="true">
                <div className="ox-dprogress__fill ox-dprogress__fill--indeterminate" />
              </div>
            ) : null}
            <span className="ox-dprogress__label">
              {launching || running ? 'Queueing mailbox-valid leads…' : 'No mailbox-verified valid emails yet'}
            </span>
          </>
        ) : (
          <>
            <div
              className="ox-dprogress__track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progressMax}
              aria-valuenow={progressValue}
              aria-valuetext={`${progressValue} of ${progressMax} valid emails drafted`}
            >
              <div
                className="ox-dprogress__fill"
                style={{ width: `${Math.min(100, (progressValue / progressMax) * 100)}%` }}
              />
            </div>
            <span className="ox-dprogress__label">
              {progressValue} of {progressMax} valid emails drafted
            </span>
          </>
        )}
      </div>

      {showTiles ? (
        <div className="hx-tiles ox-dtiles">
          <button type="button" className="hx-tile ox-dtile" onClick={onSelectEmail}>
            <span className="hx-tile__label">Generated</span>
            <span className="hx-tile__value">{snapshot?.counts.generated ?? '—'}</span>
          </button>
          <button type="button" className="hx-tile ox-dtile" onClick={onSelectEmail}>
            <span className="hx-tile__label">Downloaded</span>
            <span className="hx-tile__value">{snapshot?.counts.approved ?? '—'}</span>
          </button>
          <button type="button" className="hx-tile ox-dtile" onClick={onSelectLeads}>
            <span className="hx-tile__label">
              Need review
              {snapshot && leadsAttention > 0 ? <span className="hx-badge hx-badge--needs">Needs you</span> : null}
            </span>
            <span className="hx-tile__value">{snapshot ? leadsAttention : '—'}</span>
          </button>
        </div>
      ) : null}

      {showRescue ? (
        <div className="ox-dnotice" role="alert">
          <span>{rescue?.message || 'Drafting looks stuck.'}</span>
          <button
            type="button"
            className="hx-btn hx-btn--primary"
            disabled={rescueBusy}
            onClick={onRescue}
          >
            {rescueBusy ? 'Resuming…' : 'Resume drafting'}
          </button>
        </div>
      ) : null}

      {workspacePaused ? (
        <div className="ox-dnotice" role="status">
          <span>Drafting is paused. Item progress is saved — resume when you are ready, or cancel the run to start over from Review.</span>
          <div className="ox-dacts">
            {showResume ? (
              <button
                type="button"
                className="hx-btn hx-btn--primary"
                disabled={resumeBusy || cancelRunBusy}
                onClick={onResume}
              >
                {resumeBusy ? 'Resuming…' : 'Resume'}
              </button>
            ) : null}
            {onCancelRun ? (
              <button
                type="button"
                className="hx-btn"
                disabled={cancelRunBusy || resumeBusy}
                onClick={onCancelRun}
              >
                {cancelRunBusy ? 'Cancelling…' : 'Cancel run'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {showPause ? (
        <div className="ox-dacts">
          <button
            type="button"
            className="hx-btn"
            disabled={pauseBusy}
            onClick={onPause}
          >
            {pauseBusy ? 'Pausing…' : 'Pause drafting'}
          </button>
        </div>
      ) : null}

      {pauseNotice ? <p className="ox-dnote" role="status">{pauseNotice}</p> : null}

      {rescueNotice ? <p className="ox-dnote" role="status">{rescueNotice}</p> : null}

      {pollError ? (
        <div className="ox-dnotice">
          <span>{pollError}</span>
          <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={onRetryPoll}>
            Retry
          </button>
        </div>
      ) : null}
      {decisionsMade > 0 ? (
        <span className="ox-dnote">{decisionsMade} decisions made this session</span>
      ) : null}
    </div>
  );
}
