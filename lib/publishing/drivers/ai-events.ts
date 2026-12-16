import type { PhotoHashDeps } from '@/lib/photos/published-posts';
import { AI_EVENTS_SPINE_VERTICAL, AI_EVENTS_VERTICAL } from '@/lib/ai-events/config';
import { carryAiEventsAttempt, failStaleAiEventsAttempts, type SnapshotPublisher } from '@/lib/ai-events/publish';
import { releaseDueAiEvents } from '@/lib/ai-events/schedule';
import { readAiEventsSettings } from '@/lib/ai-events/settings';
import { createCarouselInsightsClient, pollCarouselInsights } from '@/lib/social/overnight/insights';
import type { CarouselMetaClient } from '@/lib/social/overnight/meta';
import type { Query } from '@/lib/social/store/pg';
import { postsToInstagram, requiresApproval, stateOf } from '@/lib/content-type/state';

import type { PublishDriver } from './types';

/**
 * AI Events This Week for the publisher: ai_events.settings' own switches, its queue rule and
 * the shared feed-carousel publish (lib/ai-events). A published post publishes the public
 * calendar snapshot again (`snapshot`, its failure only logged). An unreadable ai_events schema
 * reads as "not live", so it can never stop the other types' tick.
 */
export function aiEventsDriver(deps: {
  query: Query;
  meta: () => CarouselMetaClient;
  signImage: (objectPath: string, expiresIn: number) => Promise<string>;
  /** The publish-time used-photo write's reader (CI-32); `{}` = live. Absent: no download. */
  photoHashes?: PhotoHashDeps;
  token: () => string;
  snapshot?: SnapshotPublisher;
  log?: (message: string, fields?: Record<string, unknown>) => void;
}): PublishDriver {
  const settings = () => readAiEventsSettings(deps.query).catch(() => null);
  const driver: PublishDriver = {
    vertical: AI_EVENTS_SPINE_VERTICAL,
    refusesAtRelease: 'cancel',
    // Posts in Approval and Live (D16): Generate (auto_run) on; publishing_live says which.
    live: async () => {
      const s = await settings();
      return s !== null && postsToInstagram(stateOf(s.autoRun, s.publishingLive).state);
    },
    // Approval needs a person's approval; Live does not (requiresApproval). Unreadable settings: approval needed.
    requireApproval: async () => {
      const s = await settings();
      return s === null || requiresApproval(stateOf(s.autoRun, s.publishingLive).state);
    },
    failStale: () => failStaleAiEventsAttempts(deps.query),
    releaseDue: async () => releaseDueAiEvents(deps.query, { requireApproval: await driver.requireApproval() }),
    carry: (id) =>
      carryAiEventsAttempt({ query: deps.query, meta: deps.meta(), signImage: deps.signImage, photoHashes: deps.photoHashes }, id, { snapshot: deps.snapshot, log: deps.log }),
    pollInsights: () => pollCarouselInsights(deps.query, createCarouselInsightsClient({ token: deps.token() }), new Date(), 200, AI_EVENTS_VERTICAL),
  };
  return driver;
}
