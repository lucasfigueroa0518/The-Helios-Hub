/**
 * wild_card.posts and wild_card.review_log (hub-contract.md §Tables, §Rules). Stock is the contract's
 * rule (types.ts inStock), written once here in SQL.
 */
import type { Brief } from '@/lib/wild-card/ideator/types';
import type { Post } from '@/lib/wild-card/generator/post-types';

import { iso, isoNow, json, num, setList, strOrNull, type Col } from './sql';
import type { FrameRef, PostFormatHub, PostSource, Q, ReviewAction, ReviewState, WildCardPostRow } from './types';

export type { WildCardPostRow } from './types';

export const POST_COLUMNS = `id::text AS id, idea_id::text AS idea_id, seed_id::text AS seed_id, source, format, brief, post, caption, frames,
  good_until::text AS good_until, review_state, archive_reason, approved_at, archived_at, posted_at,
  content_item_id::text AS content_item_id, cost_usd, created_at`;

export function toPostRow(r: Record<string, unknown>): WildCardPostRow {
  return {
    id: String(r.id),
    ideaId: strOrNull(r.idea_id),
    seedId: strOrNull(r.seed_id),
    source: r.source as PostSource,
    format: r.format as PostFormatHub,
    brief: (r.brief ?? null) as Brief | null,
    post: (r.post ?? null) as Post | null,
    caption: String(r.caption ?? ''),
    frames: (r.frames ?? []) as FrameRef[],
    goodUntil: strOrNull(r.good_until),
    reviewState: r.review_state as ReviewState,
    archiveReason: strOrNull(r.archive_reason),
    approvedAt: iso(r.approved_at),
    archivedAt: iso(r.archived_at),
    postedAt: iso(r.posted_at),
    contentItemId: strOrNull(r.content_item_id),
    costUsd: num(r.cost_usd),
    createdAt: isoNow(r.created_at),
  };
}

export const INSERT_POST_SQL = `INSERT INTO wild_card.posts
  (id, idea_id, seed_id, source, format, brief, post, caption, frames, good_until, review_state, archive_reason,
   approved_at, archived_at, posted_at, content_item_id, cost_usd)
VALUES (coalesce($17::uuid, gen_random_uuid()), $1::uuid, $2::uuid, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb, $9::date, $10, $11,
   $12::timestamptz, $13::timestamptz, $14::timestamptz, $15::uuid, $16)
RETURNING id::text AS id`;

/** `id` is optional: pass one when the frames are uploaded first (their bucket path holds the post id). */
export async function insertPost(q: Q, row: Omit<WildCardPostRow, 'id' | 'createdAt'>, id: string | null = null): Promise<string> {
  const { rows } = await q(INSERT_POST_SQL, [
    row.ideaId,
    row.seedId,
    row.source,
    row.format,
    row.brief === null ? null : JSON.stringify(row.brief),
    row.post === null ? null : JSON.stringify(row.post),
    row.caption,
    JSON.stringify(row.frames),
    row.goodUntil,
    row.reviewState,
    row.archiveReason,
    row.approvedAt,
    row.archivedAt,
    row.postedAt,
    row.contentItemId,
    row.costUsd,
    id,
  ]);
  return String(rows[0].id);
}

/** Stock (contract §Rules): waiting or approved, not posted, good until `today` (NY date) or evergreen. Newest first. */
export const LIST_STOCK_SQL = `SELECT ${POST_COLUMNS} FROM wild_card.posts
 WHERE review_state IN ('waiting', 'approved') AND posted_at IS NULL AND (good_until IS NULL OR good_until >= $1::date)
 ORDER BY created_at DESC, id`;

export async function listStock(q: Q, today: string): Promise<WildCardPostRow[]> {
  const { rows } = await q(LIST_STOCK_SQL, [today]);
  return rows.map(toPostRow);
}

export async function getPost(q: Q, id: string): Promise<WildCardPostRow | null> {
  const { rows } = await q(`SELECT ${POST_COLUMNS} FROM wild_card.posts WHERE id = $1::uuid`, [id]);
  return rows[0] ? toPostRow(rows[0]) : null;
}

/** Posts newest first, optionally only some review states; `limit` defaults to 200. */
export async function listPosts(q: Q, o: { states?: ReviewState[]; limit?: number } = {}): Promise<WildCardPostRow[]> {
  const { rows } = await q(
    `SELECT ${POST_COLUMNS} FROM wild_card.posts WHERE ($1::text[] IS NULL OR review_state = ANY($1::text[]))
      ORDER BY created_at DESC, id LIMIT $2`,
    [o.states ?? null, o.limit ?? 200],
  );
  return rows.map(toPostRow);
}

const ACTION_FOR: Record<ReviewState, ReviewAction> = { approved: 'approve', archived: 'archive', waiting: 'unarchive' };

/**
 * One statement: the post's new review state and its review_log row (decision 8). Approve stamps
 * approved_at; archive stamps archived_at and keeps the reason; back to waiting (unarchive) clears all three.
 * An unknown post throws.
 */
export const SET_REVIEW_SQL = `WITH p AS (
  UPDATE wild_card.posts SET
    review_state = $2,
    approved_at = CASE $2 WHEN 'approved' THEN now() WHEN 'waiting' THEN NULL ELSE approved_at END,
    archived_at = CASE $2 WHEN 'archived' THEN now() ELSE NULL END,
    archive_reason = CASE $2 WHEN 'archived' THEN $3 ELSE NULL END,
    updated_at = now()
  WHERE id = $1::uuid
  RETURNING id
), l AS (
  INSERT INTO wild_card.review_log (post_id, action, reason, "by") SELECT id, $5, $3, $4 FROM p RETURNING post_id
)
SELECT count(*)::int AS n FROM l`;

export async function setReviewState(q: Q, id: string, state: ReviewState, reason: string | null = null, by: string | null = null): Promise<void> {
  const { rows } = await q(SET_REVIEW_SQL, [id, state, reason, by, ACTION_FOR[state]]);
  if (!num(rows[0]?.n)) throw new Error(`wild_card.posts: no post ${id}`);
}

/** Logs a review action that doesn't change the state (a revise, decision 8). */
export async function logReview(q: Q, postId: string, action: ReviewAction, reason: string | null = null, by: string | null = null): Promise<void> {
  await q(`INSERT INTO wild_card.review_log (post_id, action, reason, "by") VALUES ($1::uuid, $2, $3, $4)`, [postId, action, reason, by]);
}

/** A revised approved post goes back to waiting for review (decision 5); the revise itself is logged by the run. */
export async function sendBackForReview(q: Q, postId: string): Promise<void> {
  await q(`UPDATE wild_card.posts SET review_state = 'waiting', approved_at = NULL, updated_at = now() WHERE id = $1::uuid AND review_state = 'approved'`, [postId]);
}

export interface ReviewLogRow {
  id: string;
  postId: string;
  action: ReviewAction;
  reason: string | null;
  by: string | null;
  at: string;
}

export async function listReviewLog(q: Q, postId: string): Promise<ReviewLogRow[]> {
  const { rows } = await q(
    `SELECT id::text AS id, post_id::text AS post_id, action, reason, "by", at FROM wild_card.review_log WHERE post_id = $1::uuid ORDER BY at, id`,
    [postId],
  );
  return rows.map((r) => ({ id: String(r.id), postId: String(r.post_id), action: r.action, reason: strOrNull(r.reason), by: strOrNull(r.by), at: isoNow(r.at) }));
}

export type PostPatch = Partial<Pick<WildCardPostRow, 'brief' | 'post' | 'caption' | 'frames' | 'goodUntil' | 'postedAt' | 'contentItemId' | 'costUsd' | 'ideaId'>>;

const POST_PATCH_COLS: Record<keyof PostPatch, Col> = {
  brief: { col: 'brief', cast: 'jsonb', to: json },
  post: { col: 'post', cast: 'jsonb', to: json },
  caption: { col: 'caption' },
  frames: { col: 'frames', cast: 'jsonb', to: json },
  goodUntil: { col: 'good_until', cast: 'date' },
  postedAt: { col: 'posted_at', cast: 'timestamptz' },
  contentItemId: { col: 'content_item_id', cast: 'uuid' },
  costUsd: { col: 'cost_usd', cast: 'numeric' },
  ideaId: { col: 'idea_id', cast: 'uuid' },
};

/** Updates the given fields (a revise's new frames or caption, the spine id, posted_at). Review state moves only through setReviewState. */
export async function updatePost(q: Q, id: string, patch: PostPatch): Promise<void> {
  const set = setList(patch, POST_PATCH_COLS, 2);
  if (!set.params.length) return;
  await q(`UPDATE wild_card.posts SET ${set.sql}, updated_at = now() WHERE id = $1::uuid`, [id, ...set.params]);
}

/** Adds to a post's cost (a revise, decision 7). */
export async function addPostCost(q: Q, id: string, usd: number): Promise<void> {
  await q(`UPDATE wild_card.posts SET cost_usd = cost_usd + $2, updated_at = now() WHERE id = $1::uuid`, [id, usd]);
}

/**
 * The night's upkeep (contract §Rules, Leaving the stock): every unposted waiting or approved post past
 * good_until becomes archived with reason 'moment passed', logged. Each one on the spine is rejected there and its
 * waiting slot cancelled (rejectItemAndSlot, as Archive does), so its slot reopens and a requested attempt can't
 * post. Returns the post ids.
 */
export const ARCHIVE_PASSED_SQL = `WITH p AS (
  UPDATE wild_card.posts SET review_state = 'archived', archived_at = now(), archive_reason = 'moment passed', updated_at = now()
   WHERE review_state IN ('waiting', 'approved') AND posted_at IS NULL AND good_until IS NOT NULL AND good_until < $1::date
  RETURNING id, content_item_id
), l AS (
  INSERT INTO wild_card.review_log (post_id, action, reason, "by") SELECT id, 'archive', 'moment passed', 'night' FROM p RETURNING post_id
)
SELECT p.id::text AS id, p.content_item_id::text AS content_item_id FROM p`;

export const MOMENT_PASSED_NOTE = 'This Wild Card post’s moment passed, so it was archived and will not post.';

export async function archivePassedMoments(q: Q, today: string): Promise<string[]> {
  const { rows } = await q(ARCHIVE_PASSED_SQL, [today]);
  const items = rows.map((r) => strOrNull(r.content_item_id)).filter((id): id is string => id !== null);
  if (items.length) {
    const { rejectItemAndSlot } = await import('@/lib/social/overnight/schedule');
    for (const itemId of items) await rejectItemAndSlot(q, itemId, 'night', MOMENT_PASSED_NOTE);
  }
  return rows.map((r) => String(r.id));
}
