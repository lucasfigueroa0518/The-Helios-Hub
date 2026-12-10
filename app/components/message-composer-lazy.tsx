'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';

/**
 * The message composer only shows after a click (new-campaign form, "Edit campaign message", editing a draft),
 * so it loads as its own chunk instead of with the page. Pages that can open it call
 * `usePreloadMessageComposer()` so the chunk is fetched while the browser is idle and is there before the click.
 */
const loadComposer = () => import('@/app/components/message-composer');

export const MessageComposer = dynamic(() => loadComposer().then((m) => m.MessageComposer));

export function usePreloadMessageComposer(): void {
  useEffect(() => {
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1));
    ric(() => void loadComposer());
  }, []);
}
