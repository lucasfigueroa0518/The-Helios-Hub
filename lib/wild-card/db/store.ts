/**
 * The Trend node's store in Postgres (hub-contract.md §Tables): replaces the laptop `pools.json` and
 * `card-archive.jsonl` (lib/wild-card/trend/store.ts, lib/wild-card/ideator/pool.ts).
 *
 * - trend_state (singleton id = 1): pools, seen, followers, waiting.
 * - cards: one row per card post id. In the pool: in_pool = true, pool_pos = its place in cardPool.
 *   Left: in_pool = false and card = the newest ArchivedCard for that post (left_at, leave_reason).
 *   The file archive kept every leave as a line; the table keeps the newest per post, which is the
 *   only record pool.ts reads (newestArchived, dontCopyFrom), so behaviour is unchanged.
 * - brief_log: BriefLogEntry rows, pos = place in the list.
 *
 * Each load and each save is one statement, so it is atomic on the transaction pooler.
 */
import type { ArchivedCard, BriefLogEntry, PoolCard } from '@/lib/wild-card/ideator/types';
import { emptyStore, type TrendStore } from '@/lib/wild-card/trend/store';

import type { Q } from './types';

export const LOAD_TREND_SQL = `SELECT
  (SELECT jsonb_build_object('pools', pools, 'seen', seen, 'followers', followers, 'waiting', waiting)
     FROM wild_card.trend_state WHERE id = 1) AS state,
  (SELECT coalesce(jsonb_agg(card ORDER BY pool_pos NULLS LAST, post_id), '[]'::jsonb)
     FROM wild_card.cards WHERE in_pool) AS card_pool,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'night', night::text, 'title', title, 'cardPostId', card_post_id) ORDER BY pos, id), '[]'::jsonb)
     FROM wild_card.brief_log) AS brief_log`;

/**
 * $1–$4 trend_state jsonb, $5 the card pool (jsonb array), $6 its post ids, $7 the brief log (jsonb
 * array), $8 its ids. The cards and brief_log CTEs touch disjoint rows, so one statement is safe.
 */
export const SAVE_TREND_SQL = `WITH st AS (
  INSERT INTO wild_card.trend_state (id, pools, seen, followers, waiting, updated_at)
  VALUES (1, $1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb, now())
  ON CONFLICT (id) DO UPDATE SET pools = excluded.pools, seen = excluded.seen, followers = excluded.followers,
    waiting = excluded.waiting, updated_at = now()
  RETURNING 1
), pool_in AS (
  INSERT INTO wild_card.cards (post_id, card, in_pool, pool_pos, left_at, leave_reason, updated_at)
  SELECT e.value->>'postId', e.value, true, (e.ord - 1)::int, NULL, NULL, now()
    FROM jsonb_array_elements($5::jsonb) WITH ORDINALITY AS e(value, ord)
  ON CONFLICT (post_id) DO UPDATE SET card = excluded.card, in_pool = true, pool_pos = excluded.pool_pos,
    left_at = NULL, leave_reason = NULL, updated_at = now()
  RETURNING 1
), pool_out AS (
  UPDATE wild_card.cards SET in_pool = false, pool_pos = NULL, updated_at = now()
   WHERE in_pool AND NOT (post_id = ANY($6::text[]))
  RETURNING 1
), log_out AS (
  DELETE FROM wild_card.brief_log WHERE NOT (id = ANY($8::text[])) RETURNING 1
), log_in AS (
  INSERT INTO wild_card.brief_log (id, night, title, card_post_id, pos)
  SELECT e.value->>'id', (e.value->>'night')::date, coalesce(e.value->>'title', ''), e.value->>'cardPostId', (e.ord - 1)::int
    FROM jsonb_array_elements($7::jsonb) WITH ORDINALITY AS e(value, ord)
  ON CONFLICT (id) DO UPDATE SET night = excluded.night, title = excluded.title, card_post_id = excluded.card_post_id, pos = excluded.pos
  RETURNING 1
)
SELECT (SELECT count(*) FROM st) AS state, (SELECT count(*) FROM pool_in) AS pool_in, (SELECT count(*) FROM pool_out) AS pool_out,
       (SELECT count(*) FROM log_out) AS log_out, (SELECT count(*) FROM log_in) AS log_in`;

/** No row yet is an empty store, as a missing file was. */
export async function loadTrendStore(q: Q): Promise<TrendStore> {
  const { rows } = await q(LOAD_TREND_SQL);
  const r = rows[0] ?? {};
  const st = (r.state ?? {}) as Partial<TrendStore>;
  const base = emptyStore();
  return {
    version: 1,
    pools: st.pools ?? base.pools,
    seen: st.seen ?? base.seen,
    followers: st.followers ?? base.followers,
    waiting: st.waiting ?? base.waiting,
    cardPool: (r.card_pool ?? []) as PoolCard[],
    briefLog: ((r.brief_log ?? []) as BriefLogEntry[]).map((e) => ({ id: e.id, night: e.night, title: e.title, cardPostId: e.cardPostId ?? null })),
  };
}

/** Writes trend_state, the pool's cards and the brief log. Cards that left the pool keep their row (in_pool = false). */
export async function saveTrendStore(q: Q, s: TrendStore): Promise<void> {
  const ids = s.cardPool.map((c) => c.postId);
  if (new Set(ids).size !== ids.length) throw new Error('saveTrendStore: the card pool holds a post twice');
  const logIds = s.briefLog.map((e) => e.id);
  if (new Set(logIds).size !== logIds.length) throw new Error('saveTrendStore: the brief log holds an id twice');
  await q(SAVE_TREND_SQL, [
    JSON.stringify(s.pools),
    JSON.stringify(s.seen),
    JSON.stringify(s.followers),
    JSON.stringify(s.waiting),
    JSON.stringify(s.cardPool),
    ids,
    JSON.stringify(s.briefLog),
    logIds,
  ]);
}

// ---------- the card archive (was card-archive.jsonl) ----------

export const READ_ARCHIVE_SQL = `SELECT card FROM wild_card.cards WHERE NOT in_pool AND left_at IS NOT NULL ORDER BY left_at, post_id`;

/** Every card that left, as its newest ArchivedCard (oldest leave first, like the file). */
export async function readCardArchive(q: Q): Promise<ArchivedCard[]> {
  const { rows } = await q(READ_ARCHIVE_SQL);
  return rows.map((r) => r.card as ArchivedCard);
}

export const APPEND_ARCHIVE_SQL = `INSERT INTO wild_card.cards (post_id, card, in_pool, pool_pos, left_at, leave_reason, updated_at)
SELECT e.value->>'postId', e.value, false, NULL, (e.value->>'leftAt')::timestamptz, e.value->>'reason', now()
  FROM jsonb_array_elements($1::jsonb) AS e(value)
ON CONFLICT (post_id) DO UPDATE SET card = excluded.card, in_pool = false, pool_pos = NULL,
  left_at = excluded.left_at, leave_reason = excluded.leave_reason, updated_at = now()
 WHERE wild_card.cards.left_at IS NULL OR excluded.left_at >= wild_card.cards.left_at`;

/**
 * Records cards that left (appendArchive's job). Per post only the newest leave is kept (latest
 * leftAt; on a tie the later entry), and an older leave never overwrites a newer one.
 */
export async function appendCardArchive(q: Q, cards: ArchivedCard[]): Promise<void> {
  if (!cards.length) return;
  const newest = new Map<string, ArchivedCard>();
  for (const c of cards) {
    const prev = newest.get(c.postId);
    if (!prev || Date.parse(c.leftAt) >= Date.parse(prev.leftAt)) newest.set(c.postId, c);
  }
  await q(APPEND_ARCHIVE_SQL, [JSON.stringify([...newest.values()])]);
}
