import { postsToInstagram, requiresApproval, stateOf } from '@/lib/content-type/state';
import { checkAccountQuota } from '@/lib/instagram/account-gate';
import { ensureContentItem } from '@/lib/social-hub/spine';
import {
  CAPTION_MAX_CHARS,
  CAROUSEL_MAX_ITEMS,
  CAROUSEL_MIN_ITEMS,
  PUBLISH_IMAGE_URL_SECONDS,
  PUBLISH_POLL_SECONDS,
  PUBLISH_POLL_TIMEOUT_MINUTES,
  PUBLISH_STALE_MINUTES,
} from '@/lib/social/overnight/config';
import { createCarouselInsightsClient, pollCarouselInsights } from '@/lib/social/overnight/insights';
import type { CarouselMetaClient } from '@/lib/social/overnight/meta';
import { markScheduleForAttempt, type FeedVertical, type PublishTrigger, type Queued } from '@/lib/social/overnight/publish';
import { releaseDueFor } from '@/lib/social/overnight/schedule';
import type { Query } from '@/lib/social/store/pg';
import type { PostFormatHub, ReviewState, WildCardPostRow, WildCardSettings } from '@/lib/wild-card/db/types';

import type { PublishDriver } from './types';

/**
 * Wild Card for the publisher (planning/Wild Card/hub-contract.md, owner D). A Wild Card post is
 * either one photo or a carousel, its frames JPEGs in the slide bucket (`wild-card/posts/<postId>/frame-<n>.jpg`).
 * A photo goes to Instagram as one plain image container with the caption (no `is_carousel_item`);
 * a carousel goes the feed-carousel way (one item per frame, a CAROUSEL parent). Both then take
 * the shared status poll and `media_publish`, through the account gate, one attempt on the
 * lifecycle spine (social_hub.publish_attempts, vertical `wild_card`), posting once (D36).
 * Once Instagram has the post, `wild_card.posts.posted_at` is set (lib/wild-card/db/posts.ts).
 *
 * The Live state (D16: stateOf(auto_run, publishing_live)) is checked at queueing as well as by the
 * publisher, so nothing queues unless Wild Card is Live. An unreadable wild_card schema reads as
 * "not live", so it can never stop the other types' tick.
 */

export const WILD_CARD_VERTICAL = 'wild_card' as const;
/**
 * The spine's shared feed rules (releaseDueFor, the insights read) only run SQL on the vertical; their
 * FeedVertical union does not list Wild Card (lib/social/overnight/publish.ts, integrator).
 */
const FEED: FeedVertical = WILD_CARD_VERTICAL;

export const WILD_CARD_PUBLISHING_OFF_NOTE = 'Wild Card is Paused, so nothing posts to Instagram. Set it to Approval or Live in its Settings tab first.';
export const WILD_CARD_NOT_APPROVED_NOTE = 'Nobody approved this Wild Card post before its slot, so it was not posted.';
export const WILD_CARD_REJECTED_NOTE = 'This Wild Card post was archived, so it was not posted.';
export const WILD_CARD_HARD_PUBLISH_NOTE = 'Hard published from the Social Hub (posted now, outside its slot).';

/** What the publish path reads and writes in the wild_card schema (owner A's lib/wild-card/db/*). */
export interface WildCardPublishStore {
  readSettings(q: Query): Promise<WildCardSettings>;
  getPost(q: Query, id: string): Promise<WildCardPostRow | null>;
  setReviewState(q: Query, id: string, state: ReviewState, reason?: string | null, by?: string | null): Promise<void>;
  /** Instagram has the post: `posted_at` (and the spine item) on the wild_card.posts row. */
  markPosted(q: Query, id: string, postedAt: string, contentItemId: string): Promise<void>;
}

/** The live store: owner A's functions. */
export async function liveWildCardPublishStore(): Promise<WildCardPublishStore> {
  const [posts, settings] = await Promise.all([import('@/lib/wild-card/db/posts'), import('@/lib/wild-card/db/settings')]);
  return {
    readSettings: settings.readSettings,
    getPost: posts.getPost,
    setReviewState: posts.setReviewState,
    markPosted: (q, id, postedAt, contentItemId) => posts.updatePost(q, id, { postedAt, contentItemId }),
  };
}

/** Posts in Approval and Live (D16): Generate off with Live on reads as paused. Unreadable: posts nothing. */
export function wildCardLive(q: Query, store: WildCardPublishStore): Promise<boolean> {
  return store.readSettings(q).then((s) => postsToInstagram(stateOf(s.autoRun, s.publishingLive).state)).catch(() => false);
}

/** Approval needs a person's approval; Live does not (requiresApproval). Unreadable: approval needed. */
export function wildCardRequiresApproval(q: Query, store: WildCardPublishStore): Promise<boolean> {
  return store.readSettings(q).then((s) => requiresApproval(stateOf(s.autoRun, s.publishingLive).state)).catch(() => true);
}

/** Instagram's feed takes JPEG; the publisher sends nothing else (contract D: JPEG only). */
export const isJpegObject = (objectPath: string): boolean => /\.jpe?g$/i.test(objectPath);

/** Why a post can't go to Instagram, or null: a photo has one frame, a carousel 2–10, all JPEG, a caption within the limit. */
export function checkWildCardPayload(post: { format: PostFormatHub; frames: readonly { path: string }[]; caption: string }): string | null {
  const paths = post.frames.map((f) => f.path);
  if (post.format === 'photo' && paths.length !== 1) return `A photo post needs exactly 1 image in Storage (has ${paths.length}).`;
  if (post.format === 'carousel' && (paths.length < CAROUSEL_MIN_ITEMS || paths.length > CAROUSEL_MAX_ITEMS)) {
    return `A carousel needs ${CAROUSEL_MIN_ITEMS}–${CAROUSEL_MAX_ITEMS} images in Storage (has ${paths.length}).`;
  }
  const notJpeg = paths.find((p) => !isJpegObject(p));
  if (notJpeg) return `Instagram gets JPEG frames only; ${notJpeg} is not a .jpg.`;
  const caption = post.caption.trim();
  if (!caption) return 'The post has no caption.';
  if (caption.length > CAPTION_MAX_CHARS) return `The caption is ${caption.length} characters; Instagram takes ${CAPTION_MAX_CHARS}.`;
  return null;
}

/** The post's item on the lifecycle spine: its stored id, else the item for its row (native_ref = the post id, format feed). */
export async function wildCardItemId(q: Query, post: Pick<WildCardPostRow, 'id' | 'contentItemId'>): Promise<string> {
  return post.contentItemId ?? ensureContentItem(q, { vertical: WILD_CARD_VERTICAL, format: 'feed', nativeRef: post.id, ideaRef: null });
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505';
}

/** Queue one approved post for Instagram: one requested attempt; a second in flight or published is refused. */
export async function queueWildCardPublish(q: Query, store: WildCardPublishStore, postId: string, trigger: PublishTrigger): Promise<Queued> {
  if (!(await wildCardLive(q, store))) return { queued: false, note: WILD_CARD_PUBLISHING_OFF_NOTE, terminal: false };
  const post = await store.getPost(q, postId);
  if (!post) return { queued: false, note: 'The post is gone.', terminal: true };
  if (post.postedAt) return { queued: false, note: 'This Wild Card post is already published.', terminal: true, alreadyPublished: true };
  if (post.reviewState === 'archived') return { queued: false, note: WILD_CARD_REJECTED_NOTE, terminal: true };
  if (post.reviewState !== 'approved' && (await wildCardRequiresApproval(q, store))) {
    return { queued: false, note: 'Only approved Wild Card posts publish (this one is waiting for review).', terminal: true };
  }
  const problem = checkWildCardPayload(post);
  if (problem) return { queued: false, note: problem, terminal: true };
  const caption = post.caption.trim();
  const itemId = await wildCardItemId(q, post);
  // publish_once (D36): an item with a published attempt never queues again, even if its row was not marked.
  const { rows: published } = await q(`SELECT 1 FROM social_hub.publish_attempts WHERE content_item_id = $1 AND status = 'published' LIMIT 1`, [itemId]);
  if (published[0]) return { queued: false, note: 'This Wild Card post is already published.', terminal: true, alreadyPublished: true };
  try {
    const inserted = await q(
      `INSERT INTO social_hub.publish_attempts (content_item_id, vertical, trigger, status, caption, payload)
       VALUES ($1, $2, $3, 'requested', $4, $5::jsonb) RETURNING id`,
      [itemId, WILD_CARD_VERTICAL, trigger, caption, JSON.stringify({ format: post.format, image_objects: post.frames.map((f) => f.path) })],
    );
    return { queued: true, id: inserted.rows[0].id as string };
  } catch (error) {
    if (isUniqueViolation(error)) return { queued: false, note: 'This Wild Card post is already publishing or published.', terminal: false };
    throw error;
  }
}

/** Fail Wild Card attempts a dead worker left mid-publish. */
export async function failStaleWildCardAttempts(q: Query): Promise<void> {
  await q(
    `UPDATE social_hub.publish_attempts
        SET status = 'failed', finished_at = now(), error = $3
      WHERE vertical = $2 AND status IN ('creating', 'processing', 'publishing')
        AND started_at < now() - make_interval(mins => $1)`,
    [PUBLISH_STALE_MINUTES, WILD_CARD_VERTICAL, 'The worker stopped while this Wild Card post was publishing. Check Instagram before trying again.'],
  );
}

/** Due Wild Card slots become attempts under the shared feed rule (approval on the spine), with this type's queue and notes. */
export async function releaseDueWildCard(q: Query, store: WildCardPublishStore): Promise<number> {
  return releaseDueFor(q, {
    vertical: FEED,
    requireApproval: await wildCardRequiresApproval(q, store),
    queue: (postId, trigger) => queueWildCardPublish(q, store, postId, trigger),
    notApprovedNote: WILD_CARD_NOT_APPROVED_NOTE,
    rejectedNote: WILD_CARD_REJECTED_NOTE,
  });
}

export type WildCardCarryDeps = {
  query: Query;
  meta: CarouselMetaClient;
  signImage: (objectPath: string, expiresIn: number) => Promise<string>;
  store: WildCardPublishStore;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

async function update(q: Query, id: string, fields: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(fields);
  const sets = keys.map((key, index) => `${key} = $${index + 2}`);
  await q(`UPDATE social_hub.publish_attempts SET ${sets.join(', ')} WHERE id = $1`, [id, ...keys.map((key) => fields[key])]);
}

/**
 * Carry one claimed attempt (status `creating`) to Instagram: the rejection check (D41), the account
 * gate, the container (photo: one image post with the caption; carousel: one item per frame and the
 * CAROUSEL parent), the status poll to FINISHED, `media_publish`, then `posted_at` and the slot.
 * The same failure rule as the feed carousels (lib/social/overnight/publish.ts carryFeedAttempt):
 * before Instagram returns a media id a failure fails the attempt and its slot; after, the attempt
 * stays published (so it never posts twice) and the bookkeeping is still tried.
 */
export async function carryWildCardAttempt(deps: WildCardCarryDeps, id: string): Promise<{ id: string; status: 'published' | 'failed' }> {
  const { query: q, meta } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const statusLog: Array<{ at: string; statusCode: string; status: string | null }> = [];
  let posted: { mediaId: string; permalink: string | null; postId: string; itemId: string; marked: boolean } | null = null;
  try {
    const { rows } = await q(
      `SELECT ci.native_ref, a.content_item_id::text AS content_item_id, a.caption,
              a.payload->>'format' AS format, a.payload->'image_objects' AS image_objects
         FROM social_hub.publish_attempts a JOIN social_hub.content_items ci ON ci.id = a.content_item_id
        WHERE a.id = $1`,
      [id],
    );
    const attempt = rows[0] as { native_ref: string; content_item_id: string; caption: string; format: string; image_objects: string[] } | undefined;
    if (!attempt) throw new Error('The publish attempt is gone.');
    const objects = Array.isArray(attempt.image_objects) ? attempt.image_objects : [];

    // Archived after its slot opened: never posts (D41).
    const { rows: rejected } = await q(
      `SELECT 1 FROM social_hub.publish_attempts a JOIN social_hub.approvals ap ON ap.content_item_id = a.content_item_id
        WHERE a.id = $1 AND ap.decision = 'rejected'`,
      [id],
    );
    if (rejected[0]) throw new Error('This Wild Card post was archived after its slot opened; nothing was posted.');

    const format = attempt.format === 'photo' || attempt.format === 'carousel' ? attempt.format : null;
    if (!format) throw new Error(`The attempt has no Wild Card format (${attempt.format ?? 'none'}).`);
    const problem = checkWildCardPayload({ format, frames: objects.map((path) => ({ path })), caption: attempt.caption ?? '' });
    if (problem) throw new Error(problem);

    // The account is shared by every content type (lib/instagram/account-gate.ts).
    const gate = await checkAccountQuota({ ops: meta, query: q });
    if (!gate.ok) throw new Error(gate.message);

    let containerId: string;
    if (format === 'photo') {
      if (!meta.createImagePost) throw new Error('The Instagram client cannot make a single-image post.');
      containerId = await meta.createImagePost(await deps.signImage(objects[0], PUBLISH_IMAGE_URL_SECONDS), attempt.caption);
    } else {
      const children: string[] = [];
      for (const objectPath of objects) children.push(await meta.createImageItem(await deps.signImage(objectPath, PUBLISH_IMAGE_URL_SECONDS)));
      await update(q, id, { child_container_ids: JSON.stringify(children) });
      containerId = await meta.createCarousel(children, attempt.caption);
    }
    await update(q, id, { status: 'processing', container_id: containerId });

    const deadline = now() + PUBLISH_POLL_TIMEOUT_MINUTES * 60_000;
    for (;;) {
      const status = await meta.containerStatus(containerId);
      statusLog.push({ at: new Date(now()).toISOString(), ...status });
      if (status.statusCode === 'FINISHED') break;
      if (status.statusCode === 'ERROR' || status.statusCode === 'EXPIRED') {
        throw new Error(`Instagram could not process the Wild Card post (${status.statusCode}): ${status.status ?? 'no detail'}`);
      }
      if (now() >= deadline) throw new Error(`The container was still ${status.statusCode} after ${PUBLISH_POLL_TIMEOUT_MINUTES} minutes.`);
      await sleep(PUBLISH_POLL_SECONDS * 1000);
    }

    await update(q, id, { status: 'publishing', status_log: JSON.stringify(statusLog) });
    const mediaId = await meta.publishContainer(containerId);
    // Instagram has the post from here on: nothing below may mark it failed.
    posted = { mediaId, permalink: null, postId: attempt.native_ref, itemId: attempt.content_item_id, marked: false };
    posted.permalink = await meta.permalink(mediaId).catch(() => null);
    const finishedAt = new Date(now()).toISOString();
    await update(q, id, { status: 'published', media_id: mediaId, permalink: posted.permalink, finished_at: finishedAt, status_log: JSON.stringify(statusLog) });
    await deps.store.markPosted(q, posted.postId, finishedAt, posted.itemId);
    posted.marked = true;
    await markScheduleForAttempt(q, id, 'published', null).catch(() => undefined);
    return { id, status: 'published' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (posted) {
      // Posted, then the bookkeeping failed. Keep it published (publish_once then refuses a second post).
      const finishedAt = new Date(now()).toISOString();
      statusLog.push({ at: finishedAt, statusCode: 'POSTED_BOOKKEEPING_ERROR', status: message });
      console.warn(`[publish] Wild Card attempt ${id} posted as ${posted.mediaId}, then failed to record: ${message}`);
      await update(q, id, { status: 'published', media_id: posted.mediaId, permalink: posted.permalink, finished_at: finishedAt, status_log: JSON.stringify(statusLog) })
        .catch((e) => console.warn(`[publish] could not record attempt ${id} as published: ${e instanceof Error ? e.message : String(e)}`));
      if (!posted.marked) {
        await deps.store.markPosted(q, posted.postId, finishedAt, posted.itemId)
          .catch((e) => console.warn(`[publish] could not mark Wild Card post ${posted?.postId} posted: ${e instanceof Error ? e.message : String(e)}`));
      }
      await markScheduleForAttempt(q, id, 'published', null).catch(() => undefined);
      return { id, status: 'published' };
    }
    await update(q, id, { status: 'failed', error: message, finished_at: new Date(now()).toISOString(), status_log: JSON.stringify(statusLog) }).catch(() => undefined);
    await markScheduleForAttempt(q, id, 'failed', message).catch(() => undefined);
    return { id, status: 'failed' };
  }
}

export function wildCardDriver(deps: {
  query: Query;
  meta: () => CarouselMetaClient;
  signImage: (objectPath: string, expiresIn: number) => Promise<string>;
  store: WildCardPublishStore;
  token: () => string;
}): PublishDriver {
  return {
    vertical: WILD_CARD_VERTICAL,
    refusesAtRelease: 'cancel',
    // Posts in Approval and Live (D16).
    live: () => wildCardLive(deps.query, deps.store),
    // Approval needs a person's approval; Live does not (requiresApproval).
    requireApproval: () => wildCardRequiresApproval(deps.query, deps.store),
    failStale: () => failStaleWildCardAttempts(deps.query),
    releaseDue: () => releaseDueWildCard(deps.query, deps.store),
    carry: (id) => carryWildCardAttempt({ query: deps.query, meta: deps.meta(), signImage: deps.signImage, store: deps.store }, id),
    pollInsights: () => pollCarouselInsights(deps.query, createCarouselInsightsClient({ token: deps.token() }), new Date(), 200, FEED),
  };
}
