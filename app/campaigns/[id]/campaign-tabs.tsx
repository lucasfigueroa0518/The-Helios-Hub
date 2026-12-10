'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePoll } from '@/lib/use-poll';

type TabKey = 'review' | 'draft' | 'prospect';

type Notice = {
  message: string;
  leaving: boolean;
};

export function CampaignTabs({
  campaignId,
  active,
  reviewEnabled: reviewEnabledInitial,
  draftEnabled: draftEnabledInitial = false,
  showReview = true,
  mode = 'manual',
}: {
  campaignId: string;
  active: 'upload' | 'review' | 'draft' | 'prospect';
  reviewEnabled: boolean;
  draftEnabled?: boolean;
  showReview?: boolean;
  mode?: 'manual' | 'auto';
}) {
  const [reviewEnabled, setReviewEnabled] = useState(reviewEnabledInitial);
  const [draftEnabled, setDraftEnabled] = useState(draftEnabledInitial);
  const [shakingItem, setShakingItem] = useState<TabKey | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    setReviewEnabled(reviewEnabledInitial);
  }, [reviewEnabledInitial]);

  useEffect(() => {
    setDraftEnabled(draftEnabledInitial);
  }, [draftEnabledInitial]);

  usePoll(
    async () => {
      const response = await fetch(`/api/campaigns/${campaignId}/uploads`);
      const data = await response.json();
      if (data.review_enabled) setReviewEnabled(true);
    },
    mode === 'auto' || !showReview || reviewEnabled ? null : 2_000,
    { immediate: true },
  );

  const blockNavigation = useCallback(
    (key: TabKey, message: string) => {
      clearTimers();
      setShakingItem(key);
      setNotice({ message, leaving: false });
      timers.current = [
        setTimeout(() => setShakingItem(null), 420),
        setTimeout(() => setNotice((prev) => (prev ? { ...prev, leaving: true } : null)), 2600),
        setTimeout(() => setNotice(null), 3000),
      ];
    },
    [clearTimers],
  );

  const outreachLabel = mode === 'auto' ? 'Outreach' : 'Draft';

  return (
    <div className="hx-seg ox-tabs" role="navigation" aria-label="Campaign sections">
      {mode === 'auto' ? (
        <Link
          href={`/campaigns/${campaignId}/prospect`}
          className="hx-seg__opt"
          aria-current={active === 'prospect' ? 'page' : undefined}
        >
          Prospect
        </Link>
      ) : (
        <Link
          href={`/campaigns/${campaignId}`}
          className="hx-seg__opt"
          aria-current={active === 'upload' ? 'page' : undefined}
        >
          Upload
        </Link>
      )}
      {mode !== 'auto' && showReview && (
        reviewEnabled ? (
          <Link
            href={`/campaigns/${campaignId}/review`}
            className="hx-seg__opt"
          aria-current={active === 'review' ? 'page' : undefined}
          >
            Review
          </Link>
        ) : (
          <button
            type="button"
            className={`hx-seg__opt ox-tabs__off${shakingItem === 'review' ? ' ox-tabs__off--shake' : ''}`}
            aria-disabled="true"
            onClick={() => blockNavigation('review', 'Upload files and run enrichment first')}
          >
            Review
          </button>
        )
      )}
      {draftEnabled || mode === 'auto' ? (
        <Link
          href={`/campaigns/${campaignId}/draft`}
          className="hx-seg__opt"
          aria-current={active === 'draft' ? 'page' : undefined}
        >
          {outreachLabel}
        </Link>
      ) : (
        <button
          type="button"
          className={`hx-seg__opt ox-tabs__off${shakingItem === 'draft' ? ' ox-tabs__off--shake' : ''}`}
          aria-disabled="true"
          onClick={() =>
            blockNavigation(
              'draft',
              showReview
                ? (reviewEnabled
                  ? 'Open Review and click Go to Drafting to start email drafts'
                  : 'Upload files and run enrichment first')
                : 'Upload your sheet and click Go to Draft',
            )
          }
        >
          {outreachLabel}
        </button>
      )}
      {notice && (
        <div className={`ox-tabs__notice${notice.leaving ? ' ox-tabs__notice--leaving' : ''}`} role="status">
          {notice.message}
        </div>
      )}
    </div>
  );
}
