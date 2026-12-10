/** "Need you" for comments: which hub posts have a reply waiting for a tap. Read fresh beside the cached dataset. */
import type { HubDataset } from '@/lib/social-hub/dataset';

import { waitingByPermalink } from './store';

/** Never throws: before the schema is applied, or on a failed read, nothing is waiting. */
export async function readRepliesWaiting(): Promise<Record<string, number>> {
  try {
    const { dbQuery } = await import('@/lib/db');
    return await waitingByPermalink((text, params) => dbQuery(text, params));
  } catch {
    return {};
  }
}

export function withRepliesWaiting<D extends HubDataset>(dataset: D, waiting: Record<string, number>): D {
  if (!Object.keys(waiting).length) return dataset;
  return { ...dataset, posts: dataset.posts.map((p) => (p.permalink && waiting[p.permalink] ? { ...p, repliesWaiting: waiting[p.permalink] } : p)) };
}
