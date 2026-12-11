/**
 * The comment bot inside helios-social: its own loop beside the main one, so a long night run never holds up replies.
 * Ticks every minute; the tick itself polls every 5. Skipped while Meta is not configured. Live Claude calls happen only
 * once Lucas turns the bot on from Health (comments.settings.enabled, ships off).
 */
import type { Create } from '@/lib/personality/lab';

import { tick } from './bot';
import { pgCommentStore, type Query } from './store';

export const COMMENT_TICK_MS = 60_000;

export async function runCommentLoop(opts: {
  query: Query;
  stopping: () => boolean;
  log: (message: string, fields?: Record<string, unknown>) => void;
  sleep: (ms: number, cancelled: () => boolean) => Promise<void>;
}): Promise<void> {
  const { createGraph, metaConfigured } = await import('@/lib/instagram/graph');
  const { instagramSource } = await import('./instagram');
  const { newAnthropic } = await import('@/lib/anthropic-client');
  if (!metaConfigured()) {
    opts.log('comments_skipped', { reason: 'META_USER_ACCESS_TOKEN / META_IG_BUSINESS_ACCOUNT_ID not set' });
    return;
  }
  const graph = createGraph();
  const source = instagramSource(graph.call, graph.igUserId, graph.listing);
  const store = pgCommentStore(opts.query);
  let client: Create | null = null;
  const create = (): Create => {
    if (!client) {
      // Built only once there is something to draft.
      const anthropic = newAnthropic();
      client = (params) => anthropic.messages.create(params);
    }
    return client;
  };
  let lastError: string | null = null;
  opts.log('comments_started', { tickMs: COMMENT_TICK_MS });
  while (!opts.stopping()) {
    try {
      const report = await tick({ store, source, create, log: opts.log });
      if (report.fetched || report.drafted || report.sent || report.capped || report.errors.length) opts.log('comments_tick', report);
      lastError = null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastError) opts.log('comments_tick_failed', { error: message });
      lastError = message;
    }
    await opts.sleep(COMMENT_TICK_MS, opts.stopping);
  }
}

