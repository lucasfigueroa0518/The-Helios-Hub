import { logInfo } from '@/lib/observability/log-event';
import type { HubDataset } from '@/lib/social-hub/dataset';

/** Set when unstable_cache runs the full dataset assembler (cache miss or revalidate). */
let rebuildPending = false;

export function logHubDatasetRebuild(detail: Record<string, unknown> = {}): void {
  rebuildPending = true;
  logInfo({
    component: 'social-hub-cache',
    event: 'dataset_rebuild',
    ...detail,
  });
}

export function logHubDatasetServe(
  dataset: HubDataset,
  /** `fresh_read`: the shared copy was too old to show (views/dataset-age.ts), so every type was read again. `servedAgeMs`: the shared copy's age. */
  detail: { durationMs: number; source: 'shared_cache' | 'fresh_read' | 'partial_read' | 'error_path'; servedAgeMs?: number },
): void {
  logInfo({
    component: 'social-hub-cache',
    event: 'dataset_serve',
    source: detail.source,
    cacheMiss: rebuildPending,
    durationMs: detail.durationMs,
    ...(detail.servedAgeMs != null ? { servedAgeMs: detail.servedAgeMs } : {}),
    posts: dataset.posts.length,
    ideas: dataset.ideas.length,
    errorVerticals: dataset.errors.length,
    stale: Boolean(dataset.staleNote),
    hasCost: dataset.cost != null,
  });
  rebuildPending = false;
}
