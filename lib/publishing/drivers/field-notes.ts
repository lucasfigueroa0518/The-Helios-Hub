import type { PhotoHashDeps } from '@/lib/photos/published-posts';
import { FIELD_NOTES_SPINE_VERTICAL } from '@/lib/field-notes/config';
import { carryFieldNotesAttempt, failStaleFieldNotesAttempts } from '@/lib/field-notes/publish';
import { releaseDueFieldNotes } from '@/lib/field-notes/schedule';
import { readFieldNotesSettings } from '@/lib/field-notes/settings';
import { createCarouselInsightsClient, pollCarouselInsights } from '@/lib/social/overnight/insights';
import type { CarouselMetaClient } from '@/lib/social/overnight/meta';
import type { Query } from '@/lib/social/store/pg';
import { postsToInstagram, requiresApproval, stateOf } from '@/lib/content-type/state';

import type { PublishDriver } from './types';

/**
 * Field Notes for the publisher: field_notes.settings' own switches, its queue rule and the shared
 * feed-carousel publish (lib/field-notes). An unreadable field_notes schema reads as "not live",
 * so it can never stop the other types' tick.
 */
export function fieldNotesDriver(deps: {
  query: Query;
  meta: () => CarouselMetaClient;
  signImage: (objectPath: string, expiresIn: number) => Promise<string>;
  /** The publish-time used-photo write's reader (CI-32); `{}` = live. Absent: no download. */
  photoHashes?: PhotoHashDeps;
  token: () => string;
}): PublishDriver {
  const settings = () => readFieldNotesSettings(deps.query).catch(() => null);
  const driver: PublishDriver = {
    vertical: FIELD_NOTES_SPINE_VERTICAL,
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
    failStale: () => failStaleFieldNotesAttempts(deps.query),
    releaseDue: async () => releaseDueFieldNotes(deps.query, { requireApproval: await driver.requireApproval() }),
    carry: (id) => carryFieldNotesAttempt({ query: deps.query, meta: deps.meta(), signImage: deps.signImage, photoHashes: deps.photoHashes }, id),
    pollInsights: () => pollCarouselInsights(deps.query, createCarouselInsightsClient({ token: deps.token() }), new Date(), 200, 'field_notes'),
  };
  return driver;
}
