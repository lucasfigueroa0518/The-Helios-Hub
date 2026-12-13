/**
 * wild_card.seeds: Lucas's seeds from the one box (decisions 9, 11, 12). The hub inserts a queued row;
 * the worker claims it (FOR UPDATE SKIP LOCKED) and runs it.
 */
import { isoNow, num, setList, strOrNull, type Col } from './sql';
import type { PostFormatHub, Q, SeedState, WildCardSeedRow } from './types';

export type { WildCardSeedRow } from './types';

export const SEED_COLUMNS = `id::text AS id, topic, link, format, notes, image_paths, state, idea_id::text AS idea_id,
  post_id::text AS post_id, cost_usd, error, created_by, created_at`;

export function toSeedRow(r: Record<string, unknown>): WildCardSeedRow {
  return {
    id: String(r.id),
    topic: String(r.topic),
    link: strOrNull(r.link),
    format: (r.format ?? null) as PostFormatHub | null,
    notes: strOrNull(r.notes),
    imagePaths: (r.image_paths ?? []) as string[],
    state: r.state as SeedState,
    ideaId: strOrNull(r.idea_id),
    postId: strOrNull(r.post_id),
    costUsd: num(r.cost_usd),
    error: strOrNull(r.error),
    createdBy: strOrNull(r.created_by),
    createdAt: isoNow(r.created_at),
  };
}

export interface NewSeed {
  /** Pass one when the images are uploaded first (their path holds the seed id); else the table makes one. */
  id?: string;
  topic: string;
  link?: string | null;
  format?: PostFormatHub | null;
  notes?: string | null;
  imagePaths?: string[];
  createdBy?: string | null;
}

export const INSERT_SEED_SQL = `INSERT INTO wild_card.seeds (id, topic, link, format, notes, image_paths, state, created_by)
VALUES (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6::text[], 'queued', $7)
RETURNING id::text AS id`;

export async function insertSeed(q: Q, s: NewSeed): Promise<string> {
  if (!s.topic.trim()) throw new Error('wild_card.seeds: a seed needs a topic');
  const { rows } = await q(INSERT_SEED_SQL, [s.id ?? null, s.topic.trim(), s.link ?? null, s.format ?? null, s.notes ?? null, s.imagePaths ?? [], s.createdBy ?? null]);
  return String(rows[0].id);
}

export async function getSeed(q: Q, id: string): Promise<WildCardSeedRow | null> {
  const { rows } = await q(`SELECT ${SEED_COLUMNS} FROM wild_card.seeds WHERE id = $1::uuid`, [id]);
  return rows[0] ? toSeedRow(rows[0]) : null;
}

export async function listSeeds(q: Q, o: { states?: SeedState[]; limit?: number } = {}): Promise<WildCardSeedRow[]> {
  const { rows } = await q(
    `SELECT ${SEED_COLUMNS} FROM wild_card.seeds WHERE ($1::text[] IS NULL OR state = ANY($1::text[])) ORDER BY created_at DESC, id LIMIT $2`,
    [o.states ?? null, o.limit ?? 100],
  );
  return rows.map(toSeedRow);
}

export type SeedPatch = Partial<Pick<WildCardSeedRow, 'state' | 'ideaId' | 'postId' | 'costUsd' | 'error' | 'imagePaths'>>;

const SEED_PATCH_COLS: Record<keyof SeedPatch, Col> = {
  state: { col: 'state' },
  ideaId: { col: 'idea_id', cast: 'uuid' },
  postId: { col: 'post_id', cast: 'uuid' },
  costUsd: { col: 'cost_usd', cast: 'numeric' },
  error: { col: 'error' },
  imagePaths: { col: 'image_paths', cast: 'text[]' },
};

export async function updateSeed(q: Q, id: string, patch: SeedPatch): Promise<void> {
  const set = setList(patch, SEED_PATCH_COLS, 2);
  if (!set.params.length) return;
  await q(`UPDATE wild_card.seeds SET ${set.sql}, updated_at = now() WHERE id = $1::uuid`, [id, ...set.params]);
}

/** The oldest queued seed, now running; null when none. Two workers never get the same seed. */
export const CLAIM_SEED_SQL = `UPDATE wild_card.seeds SET state = 'running', updated_at = now()
 WHERE id = (SELECT id FROM wild_card.seeds WHERE state = 'queued' ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING ${SEED_COLUMNS}`;

export async function claimNextSeed(q: Q): Promise<WildCardSeedRow | null> {
  const { rows } = await q(CLAIM_SEED_SQL);
  return rows[0] ? toSeedRow(rows[0]) : null;
}
