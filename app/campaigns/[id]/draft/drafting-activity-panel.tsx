'use client';

import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import type { DraftingSnapshot, WorkspaceActivityPhase } from '@/app/campaigns/[id]/draft/types';

function phaseLabel(phase: WorkspaceActivityPhase, state: string): string {
  if (phase === 'research') {
    if (state === 'researching') return 'Researching';
    if (state === 'waiting_company_research') return 'Waiting on company research';
    return 'Queued for research';
  }
  if (phase === 'writing') {
    return state === 'writing' ? 'Drafting email' : 'Queued to draft';
  }
  if (phase === 'repair') return 'Repairing draft';
  if (phase === 'rewrite') {
    return state === 'rewriting' ? 'Rewriting' : 'Queued to rewrite';
  }
  if (phase === 'template') {
    return state === 'filling_template' ? 'Filling message' : 'Queued to fill';
  }
  return state === 'verifying_mailbox' ? 'Verifying mailbox' : 'Queued to verify';
}

function phaseClass(phase: WorkspaceActivityPhase): string {
  return `ox-dact__phase--${phase}`;
}

function leadLabel(item: DraftingSnapshot['activity']['items'][number]): string {
  const name = item.lead_name ?? 'Unknown lead';
  const detail = [item.title, item.company].filter(Boolean).join(' · ');
  return detail ? `${name} — ${detail}` : name;
}

export function DraftingActivityPanel({ snapshot }: { snapshot: DraftingSnapshot }) {
  const [expanded, setExpanded] = useState(false);
  const { activity, progress, workspace, counts } = snapshot;
  const generationActive = (!workspace.generation_complete && progress.mailbox_valid_total > 0)
    || activity.items.length > 0
    || counts.running > 0;
  if (!generationActive && activity.items.length === 0) return null;

  const workerCount = activity.active_workers;
  const workerLimit = activity.worker_limit;

  return (
    <section className="hx-panel__body ox-dact" aria-live="polite" aria-label="Drafting activity">
      <header className="ox-dact__head">
        <div>
          <strong>Live drafting activity</strong>
          <p>
            {workerCount > 0
              ? `${workerCount} worker${workerCount === 1 ? '' : 's'} running`
              : 'Workers idle — queue catching up'}
            {workerLimit > 0 ? ` · up to ${workerLimit} parallel` : ''}
          </p>
        </div>
        {workerCount > 0 ? (
          <LoaderCircle className="hx-spin ox-icon" aria-hidden="true" />
        ) : null}
      </header>

      {activity.items.length > 0 ? (
        <>
          <div className={`ox-dact__wrap${expanded ? '' : ' ox-dact__wrap--collapsed'}`}>
            <ul className="ox-dact__list">
              {activity.items.map((item) => (
                <li className="ox-dact__item" key={item.item_id}>
                  <div className="ox-dact__itemhead">
                    <span className="ox-dact__ord">#{item.ordinal}</span>
                    <span className="ox-dact__lead">{leadLabel(item)}</span>
                    <span className={`ox-dact__phase ${phaseClass(item.phase)}`}>
                      {phaseLabel(item.phase, item.state)}
                    </span>
                  </div>
                  {item.snippet ? (
                    <blockquote className="ox-dact__snippet">
                      {item.snippet}
                    </blockquote>
                  ) : item.phase === 'research' || item.phase === 'writing' || item.phase === 'template' ? (
                    <p className="ox-dnote">
                      {item.phase === 'research'
                        ? 'Gathering prospect and company context…'
                        : item.phase === 'template'
                          ? 'Filling the campaign message…'
                          : 'Turning research into a personalized draft…'}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            {!expanded && activity.items.length > 2 ? (
              <div className="ox-dact__fade" />
            ) : null}
          </div>
          {activity.items.length > 2 ? (
            <button
              type="button"
              className="hx-btn hx-btn--ghost hx-btn--sm"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Show less' : 'Show more'}
            </button>
          ) : null}
        </>
      ) : (
        <p className="ox-dnote">
          Queueing mailbox-valid leads — active jobs will appear here as workers pick them up.
        </p>
      )}
    </section>
  );
}
