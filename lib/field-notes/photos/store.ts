/** field_notes.pool writes, plus the reads re-exported from ./read.ts. The query function is injected (tests pass a fake or PGlite). */
import type { Query } from '@/lib/media-library/types';

import type { PhotoKind } from '../types';
import { PHOTO_KINDS } from '../types';

export { faceCheckOf, listPool, type FaceCheckState, type PoolPhotoWithFaces } from './read';

/** The `seq`-th published post used these photos: they rest. */
export async function recordUse(db: Query, photoIds: string[], seq: number): Promise<void> {
  if (photoIds.length === 0) return;
  await db(`UPDATE field_notes.pool SET status = 'resting', last_used_post_seq = $2 WHERE photo_id = ANY($1::uuid[]) AND status <> 'retired'`, [photoIds, seq]);
}

/**
 * The rest clock (photos/pool.ts): published Field Notes posts so far. Photos rest only once posted (Lucas,
 * 2026-11-27), so a draft that is never published moves nothing.
 */
export async function publishedPostCount(db: Query): Promise<number> {
  const { rows } = await db(`SELECT count(*)::int AS n FROM field_notes.posts WHERE status = 'published'`);
  return Number((rows[0] as { n?: number } | undefined)?.n ?? 0);
}

/** A post just went out: its photos rest from the published count it made (call after the post is marked published). */
export async function recordPostedUse(db: Query, postId: string): Promise<void> {
  await db(
    `UPDATE field_notes.pool SET status = 'resting',
            last_used_post_seq = (SELECT count(*)::int FROM field_notes.posts WHERE status = 'published')
      WHERE photo_id IN (SELECT unnest(photo_ids) FROM field_notes.posts WHERE id = $1::uuid) AND status <> 'retired'`,
    [postId],
  );
}

/** Photos in drafts still waiting for review: not resting, but the picker takes them last (photos/pool.ts preferFree). */
export async function pendingDraftPhotoIds(db: Query): Promise<Set<string>> {
  const { rows } = await db(`SELECT DISTINCT unnest(photo_ids)::text AS id FROM field_notes.posts WHERE status = 'review'`);
  return new Set((rows as Array<{ id: string }>).map((r) => r.id));
}

/** Resting photos whose rest is over go back to live (the same rule as `restEnded`). */
export async function releaseRested(db: Query, nextSeq: number, restPosts: number): Promise<number> {
  const { rows } = await db(
    `UPDATE field_notes.pool SET status = 'live' WHERE status = 'resting' AND last_used_post_seq IS NOT NULL AND $1::int - last_used_post_seq > $2::int RETURNING photo_id`,
    [nextSeq, restPosts],
  );
  return rows.length;
}

export async function retirePhoto(db: Query, photoId: string, reason: string): Promise<boolean> {
  const why = reason.trim();
  if (!why) throw new Error('a rejection needs a reason');
  const { rows } = await db(`UPDATE field_notes.pool SET status = 'retired', reject_reason = $2 WHERE photo_id = $1::uuid RETURNING photo_id`, [photoId, why]);
  return rows.length > 0;
}

export async function restorePhotoToPool(db: Query, photoId: string): Promise<boolean> {
  const { rows } = await db(
    `UPDATE field_notes.pool SET status = CASE WHEN last_used_post_seq IS NULL THEN 'live' ELSE 'resting' END, reject_reason = NULL
      WHERE photo_id = $1::uuid AND status = 'retired' RETURNING photo_id`,
    [photoId],
  );
  return rows.length > 0;
}

/** Change a photo's tags: its kind, whether it is a good first slide, or both. False when it is not in the pool. */
export async function setPhotoTags(db: Query, photoId: string, tags: { kind?: PhotoKind; opener?: boolean }): Promise<boolean> {
  if (tags.kind === undefined && tags.opener === undefined) throw new Error('nothing to change');
  if (tags.kind !== undefined && !PHOTO_KINDS.includes(tags.kind)) throw new Error(`kind must be one of ${PHOTO_KINDS.join(', ')}`);
  const { rows } = await db(
    `UPDATE field_notes.pool SET kind = COALESCE($2, kind), opener = COALESCE($3::boolean, opener) WHERE photo_id = $1::uuid RETURNING photo_id`,
    [photoId, tags.kind ?? null, tags.opener ?? null],
  );
  return rows.length > 0;
}
