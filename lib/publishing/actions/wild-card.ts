// lib/publishing/actions/wild-card.ts
import {
  queueWildCardPublish,
  wildCardItemId,
  wildCardLive,
  WILD_CARD_HARD_PUBLISH_NOTE,
  WILD_CARD_PUBLISHING_OFF_NOTE,
  WILD_CARD_REJECTED_NOTE,
  type WildCardPublishStore,
} from '@/lib/publishing/drivers/wild-card';
import { reviseVerbs } from '@/lib/revisions/actions';
import { approveItem } from '@/lib/social-hub/spine';
import type { Placement, PlacementOutcome, PlacementTarget } from '@/lib/social-hub/placement';
import { forceApproveItem, rejectItemAndSlot, unscheduleItem } from '@/lib/social/overnight/schedule';
import type { Query } from '@/lib/social/store/pg';
import { calendarDateKey, SOCIAL_TIMEZONE } from '@/lib/instagram/clock';
import type { WildCardApproveOutcome } from '@/lib/wild-card/hub/schedule';

import { need, needPlacement, type ActionInput, type ActionOutcome, type ActionTarget, type ContentActions } from './types';

type Place = (q: Query, input: PlacementTarget & Placement & { by?: string }) => Promise<PlacementOutcome>;

/** The ref a Wild Card post is named by in the hub (HubPost.refs). */
export const WILD_CARD_REF = 'wildCardPostId';

const ARCHIVED_NOTE = 'This Wild Card post is archived, so it can’t be approved or published. Unarchive it first.';
const POSTED_NOTE = 'This Wild Card post is already published.';
const passedNote = (goodUntil: string) => `This Wild Card post was good until ${goodUntil}, so it can’t be approved now. Archive it, or revise it into a new post.`;

/**
 * Wild Card (planning/Wild Card/hub-contract.md): approve (the post's review state and the spine
 * approval, then the slot fill: in Approval or Live it takes the next open Wild Card slot, oldest
 * approved first; Paused, it stays in the pool; lib/wild-card/hub/schedule.ts; a post past its
 * good_until is refused), reject (archived with the reason given, its waiting slot cancelled), Publish now (refused unless
 * Live, D16: approved by the click, a force attempt queued), unschedule, place or move on the
 * calendar (D50), and Targeted Revisions. An archived post is refused by approve and Publish now.
 * Unschedule withdraws the approval too, so the post goes back to waiting for review.
 */
export function wildCardActions(deps: {
  query: () => Promise<Query>;
  store: () => Promise<WildCardPublishStore>;
  placeItem: Place;
  rescheduleItem: Place;
  /** After approve: the slot fill (default lib/wild-card/hub/schedule.ts approveWildCardPost). */
  approveSlot?: (q: Query, postId: string) => Promise<WildCardApproveOutcome>;
  /** After an unschedule: the post waits for review again (default lib/wild-card/db/posts.ts sendBackForReview). */
  sendBackForReview?: (q: Query, postId: string) => Promise<void>;
  /** Today's New York date (tests pin it). */
  today?: () => string;
}): ContentActions {
  const approveSlot = deps.approveSlot ?? (async (q: Query, postId: string) => (await import('@/lib/wild-card/hub/schedule')).approveWildCardPost(q, postId));
  const sendBack = deps.sendBackForReview ?? (async (q: Query, postId: string) => (await import('@/lib/wild-card/db/posts')).sendBackForReview(q, postId));
  const today = deps.today ?? (() => calendarDateKey(new Date(), SOCIAL_TIMEZONE));
  const itemOf = async (q: Query, postId: string): Promise<string | null> => {
    const post = await (await deps.store()).getPost(q, postId);
    return post ? wildCardItemId(q, post) : null;
  };
  async function placement(t: ActionTarget, input: ActionInput | undefined, fn: Place, by?: string): Promise<ActionOutcome> {
    const at = needPlacement(input);
    const q = await deps.query();
    const itemId = await itemOf(q, need(t, WILD_CARD_REF));
    if (!itemId) return { ok: false, note: 'The post is gone.' };
    return fn(q, { vertical: 'wild_card', itemId, ...at, ...(by ? { by } : {}) });
  }
  return {
    vertical: 'wild_card',
    async approve(t, by) {
      const q = await deps.query();
      const store = await deps.store();
      const post = await store.getPost(q, need(t, WILD_CARD_REF));
      if (!post) return { ok: false, note: 'The post is gone.' };
      if (post.reviewState === 'archived') return { ok: false, note: ARCHIVED_NOTE, status: 409 };
      if (post.postedAt) return { ok: false, note: POSTED_NOTE, status: 409 };
      if (post.goodUntil && post.goodUntil < today()) return { ok: false, note: passedNote(post.goodUntil), status: 409 };
      if (post.reviewState !== 'approved') await store.setReviewState(q, post.id, 'approved', null, by);
      await approveItem(q, await wildCardItemId(q, post), 'user', by);
      return { ok: true, note: (await approveSlot(q, post.id)).note };
    },
    async reject(t, by, input) {
      const q = await deps.query();
      const store = await deps.store();
      const post = await store.getPost(q, need(t, WILD_CARD_REF));
      if (!post) return { ok: false, note: 'The post is gone.' };
      if (post.postedAt) return { ok: false, note: POSTED_NOTE, status: 409 };
      await rejectItemAndSlot(q, await wildCardItemId(q, post), by, WILD_CARD_REJECTED_NOTE);
      if (post.reviewState !== 'archived') await store.setReviewState(q, post.id, 'archived', input?.note?.trim() || null, by);
      return { ok: true, note: 'Archived. It will not post.' };
    },
    async publishNow(t, by) {
      const q = await deps.query();
      const store = await deps.store();
      const post = await store.getPost(q, need(t, WILD_CARD_REF));
      if (!post) return { ok: false, note: 'The post is gone.' };
      if (post.reviewState === 'archived') return { ok: false, note: ARCHIVED_NOTE, status: 409 };
      if (post.postedAt) return { ok: false, note: POSTED_NOTE, status: 409 };
      // Only Live posts (D16): otherwise nothing is approved, closed or queued; a force attempt would wait unclaimed.
      if (!(await wildCardLive(q, store))) return { ok: false, note: WILD_CARD_PUBLISHING_OFF_NOTE, status: 409 };
      if (post.reviewState !== 'approved') await store.setReviewState(q, post.id, 'approved', null, by);
      await forceApproveItem(q, await wildCardItemId(q, post), WILD_CARD_HARD_PUBLISH_NOTE);
      const out = await queueWildCardPublish(q, store, post.id, 'force');
      return out.queued ? { ok: true, note: 'Queued to publish now.' } : { ok: false, note: out.note };
    },
    async unschedule(t) {
      const q = await deps.query();
      const postId = need(t, WILD_CARD_REF);
      const itemId = await itemOf(q, postId);
      if (!itemId) return { ok: false, note: 'The post is gone.' };
      const out = await unscheduleItem(q, itemId);
      if (!out.ok) return { ok: false, note: out.note, status: 409 };
      // The spine approval is withdrawn, so the post waits for review again; otherwise the fill would book it right back.
      await sendBack(q, postId);
      return { ok: true, note: out.note };
    },
    place: (t, by, input) => placement(t, input, deps.placeItem, by),
    reschedule: (t, by, input) => placement(t, input, deps.rescheduleItem, by),
    ...reviseVerbs({ vertical: 'wild_card', query: deps.query, itemOf: (q, t) => itemOf(q, need(t, WILD_CARD_REF)) }),
  };
}
