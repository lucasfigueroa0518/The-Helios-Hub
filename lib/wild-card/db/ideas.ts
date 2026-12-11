/**
 * wild_card.ideas: the ranked idea pool (hub-contract.md §Tables, §Rules Idea pool). Plain CRUD; the
 * ranking rules live with the night (owner B).
 */
import type { Idea } from '@/lib/wild-card/ideator/types';

import { isoNow, json, num, setList, strOrNull, type Col } from './sql';
import type { IdeaState, Q, WildCardIdeaRow } from './types';

export type { WildCardIdeaRow } from './types';

export const IDEA_COLUMNS = `id::text AS id, idea, night::text AS night, seed_id::text AS seed_id, rank, rank_why, state,
  moment_until::text AS moment_until, post_id::text AS post_id, created_at, updated_at`;

export function toIdeaRow(r: Record<string, unknown>): WildCardIdeaRow {
  return {
    id: String(r.id),
    idea: r.idea as Idea,
    night: String(r.night),
    seedId: strOrNull(r.seed_id),
    rank: r.rank === null || r.rank === undefined ? null : num(r.rank),
    rankWhy: String(r.rank_why ?? ''),
    state: r.state as IdeaState,
    momentUntil: strOrNull(r.moment_until),
    postId: strOrNull(r.post_id),
    createdAt: isoNow(r.created_at),
    updatedAt: isoNow(r.updated_at),
  };
}

export type NewIdea = Omit<WildCardIdeaRow, 'id' | 'createdAt' | 'updatedAt' | 'rankWhy' | 'postId'> & {
  rankWhy?: string;
  postId?: string | null;
};

export const INSERT_IDEAS_SQL = `INSERT INTO wild_card.ideas (idea, night, seed_id, rank, rank_why, state, moment_until, post_id)
SELECT e.value->'idea', (e.value->>'night')::date, (e.value->>'seedId')::uuid, (e.value->>'rank')::int,
       coalesce(e.value->>'rankWhy', ''), e.value->>'state', (e.value->>'momentUntil')::date, (e.value->>'postId')::uuid
  FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS e(value, ord)
 ORDER BY e.ord
RETURNING id::text AS id`;

/** Inserts ideas in one statement; returns their ids in the same order. */
export async function insertIdeas(q: Q, ideas: NewIdea[]): Promise<string[]> {
  if (!ideas.length) return [];
  const { rows } = await q(INSERT_IDEAS_SQL, [JSON.stringify(ideas)]);
  return rows.map((r) => String(r.id));
}

export async function insertIdea(q: Q, idea: NewIdea): Promise<string> {
  return (await insertIdeas(q, [idea]))[0]!;
}

export async function getIdea(q: Q, id: string): Promise<WildCardIdeaRow | null> {
  const { rows } = await q(`SELECT ${IDEA_COLUMNS} FROM wild_card.ideas WHERE id = $1::uuid`, [id]);
  return rows[0] ? toIdeaRow(rows[0]) : null;
}

/** Ideas in the given states (all when omitted), by rank (unranked last), then newest. */
export async function listIdeas(q: Q, o: { states?: IdeaState[]; limit?: number } = {}): Promise<WildCardIdeaRow[]> {
  const { rows } = await q(
    `SELECT ${IDEA_COLUMNS} FROM wild_card.ideas WHERE ($1::text[] IS NULL OR state = ANY($1::text[]))
      ORDER BY rank NULLS LAST, created_at DESC, id LIMIT $2`,
    [o.states ?? null, o.limit ?? 500],
  );
  return rows.map(toIdeaRow);
}

export type IdeaPatch = Partial<Pick<WildCardIdeaRow, 'idea' | 'rank' | 'rankWhy' | 'state' | 'momentUntil' | 'postId' | 'seedId'>>;

const IDEA_PATCH_COLS: Record<keyof IdeaPatch, Col> = {
  idea: { col: 'idea', cast: 'jsonb', to: json },
  rank: { col: 'rank', cast: 'int' },
  rankWhy: { col: 'rank_why' },
  state: { col: 'state' },
  momentUntil: { col: 'moment_until', cast: 'date' },
  postId: { col: 'post_id', cast: 'uuid' },
  seedId: { col: 'seed_id', cast: 'uuid' },
};

export async function updateIdea(q: Q, id: string, patch: IdeaPatch): Promise<void> {
  const set = setList(patch, IDEA_PATCH_COLS, 2);
  if (!set.params.length) return;
  await q(`UPDATE wild_card.ideas SET ${set.sql}, updated_at = now() WHERE id = $1::uuid`, [id, ...set.params]);
}

/** A whole re-rank in one statement: each listed idea's rank, why and state (the night's critic result). */
export const APPLY_RANKING_SQL = `UPDATE wild_card.ideas AS i
   SET rank = r.rank, rank_why = coalesce(r.rank_why, ''), state = r.state, updated_at = now()
  FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, rank int, rank_why text, state text)
 WHERE i.id = r.id`;

export async function applyRanking(q: Q, ranks: { id: string; rank: number | null; rankWhy: string; state: IdeaState }[]): Promise<void> {
  if (!ranks.length) return;
  await q(APPLY_RANKING_SQL, [JSON.stringify(ranks.map((r) => ({ id: r.id, rank: r.rank, rank_why: r.rankWhy, state: r.state })))]);
}

/**
 * Moves an idea from one state to another only if it is still in `from` (e.g. pooled → make_requested
 * on "Make it"); false when it had already moved.
 */
export async function moveIdeaState(q: Q, id: string, from: IdeaState[], to: IdeaState): Promise<boolean> {
  const { rows } = await q(
    `UPDATE wild_card.ideas SET state = $3, updated_at = now() WHERE id = $1::uuid AND state = ANY($2::text[]) RETURNING id`,
    [id, from, to],
  );
  return rows.length > 0;
}

/** The queue id the hub's pool uses for an idea (lib/content-type/idea-queue.ts IDEA_ID). */
export const IDEA_QUEUE_PREFIX = 'wild_card:idea:';

/**
 * The hub's moves on Wild Card ideas (social_hub.idea_adjustments): every archived idea, and the active pins in pin
 * order (oldest first, as the shared queue reads them). Ids are the wild_card.ideas uuids. An unreadable table is no
 * moves, so the night runs as before.
 */
export const IDEA_MOVES_SQL = `SELECT idea_id, kind FROM social_hub.idea_adjustments
  WHERE vertical = 'wild_card' AND (kind = 'archive' OR (kind IN ('pin', 'promote') AND consumed_at IS NULL))
  ORDER BY created_at, id`;

export async function readIdeaMoves(q: Q): Promise<{ archived: string[]; pinned: string[] }> {
  const rows = await q(IDEA_MOVES_SQL).then((r) => r.rows, () => [] as Record<string, unknown>[]);
  const idOf = (v: unknown) => (typeof v === 'string' && v.startsWith(IDEA_QUEUE_PREFIX) ? v.slice(IDEA_QUEUE_PREFIX.length) : null);
  const archived = new Set<string>();
  const pinned: string[] = [];
  for (const r of rows) {
    const id = idOf(r.idea_id);
    if (!id) continue;
    if (r.kind === 'archive') archived.add(id);
    else if (!pinned.includes(id)) pinned.push(id);
  }
  return { archived: [...archived], pinned: pinned.filter((id) => !archived.has(id)) };
}

/**
 * Archive on a Wild Card idea in the hub's pool: the engine's own row is cut too, so no night or "Make it" makes it.
 * Only an idea still waiting (pooled, or failed) moves; one being made or already made keeps its state.
 */
export async function cutArchivedIdea(q: Q, queueId: string): Promise<void> {
  const id = queueId.startsWith(IDEA_QUEUE_PREFIX) ? queueId.slice(IDEA_QUEUE_PREFIX.length) : queueId;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await q(
    `UPDATE wild_card.ideas SET state = 'cut', rank = NULL, rank_why = 'archived in the hub', updated_at = now()
      WHERE id = $1::uuid AND state IN ('pooled', 'failed')`,
    [id],
  );
}
