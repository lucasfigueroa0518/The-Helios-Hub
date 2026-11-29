import type { Queryable } from '@/lib/explainers/db';
import { BLUE_CHIP_PLAYERS } from '@/lib/social-hub/blue-chip-players';
import type { ReelAiDramaSettings } from '@/lib/reel-ai-drama/settings';
import type { Era, StoryType } from '@/lib/reel-ai-drama/types';
import { DAY_MS, toIso } from '@/lib/reel-ai-drama/development/util';

/**
 * The search ledger (2026-11-27: player cells). A cell is one blue-chip player, a person or a company; story types and
 * eras are the producer's guidance for finding that player's strongest stories, never a filter. The producer searches
 * one player per call. A searched player is not searched again for `cell_due_days` (15: the spread limit), and a
 * player already holding MAX_POOLED_PER_PLAYER pooled ideas waits. Among the players that may go, news comes first,
 * then the strongest unused story in the player's bank (a player never searched counts as FRESH_STRENGTH).
 * The old player × story type × era cells stay in the table as history; they are never picked.
 */

/** The key a player cell carries in the old `story_type` and `era` columns. */
export const ANY = 'any' as const;

export type CellRow = {
  id: string;
  player_id: string;
  story_type: StoryType | typeof ANY;
  era: Era | typeof ANY;
  searches: number;
  pitches_made: number;
  last_searched_at: string | null;
  due_at: string | null;
  reopen_reason: string | null;
  created_at: string;
};

/** Most pooled ideas one player may hold at a time (the spread limit's second half). */
export const MAX_POOLED_PER_PLAYER = 2;

/** How a never-searched player ranks against banked stories: above an average bank, below a strong one. */
export const FRESH_STRENGTH = 0.7;

export function allCells(): { player_id: string; story_type: typeof ANY; era: typeof ANY }[] {
  return BLUE_CHIP_PLAYERS.map((p) => ({ player_id: p.id, story_type: ANY, era: ANY }));
}

/** Insert every player cell not yet in the ledger; returns how many were new. Idempotent. */
export async function seedCells(db: Queryable): Promise<number> {
  const cells = allCells();
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.cells (player_id, story_type, era)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
     ON CONFLICT (player_id, story_type, era) DO NOTHING
     RETURNING id`,
    [cells.map((c) => c.player_id), cells.map((c) => c.story_type), cells.map((c) => c.era)],
  );
  return rows.length;
}

export function cellFromRow(r: Record<string, unknown>): CellRow {
  return {
    id: String(r.id),
    player_id: String(r.player_id),
    story_type: r.story_type as CellRow['story_type'],
    era: r.era as CellRow['era'],
    searches: Number(r.searches),
    pitches_made: Number(r.pitches_made),
    last_searched_at: toIso(r.last_searched_at),
    due_at: toIso(r.due_at),
    reopen_reason: (r.reopen_reason as string | null) ?? null,
    created_at: toIso(r.created_at) ?? '',
  };
}

export type ReopenRequest = {
  playerId: string;
  reason: string;
  /** When the news appeared: only a player searched before it is reopened, so one item reopens a player once. */
  since?: string;
};

/** Pooled ideas per player: the cell the idea was found in, or its central player when it has no cell. */
export async function pooledByPlayer(db: Queryable): Promise<Map<string, number>> {
  const { rows } = await db.query<{ player_id: string; n: string }>(
    `SELECT COALESCE(c.player_id, p.central_player_id) AS player_id, count(*) AS n
     FROM reel_ai_drama.pitches p LEFT JOIN reel_ai_drama.cells c ON c.id = p.cell_id
     WHERE p.status = 'pooled' AND COALESCE(c.player_id, p.central_player_id) IS NOT NULL
     GROUP BY 1`,
  );
  return new Map(rows.map((r) => [r.player_id, Number(r.n)]));
}

/** The strongest unused banked story per player. */
export async function bankLeads(db: Queryable): Promise<Map<string, number>> {
  const { rows } = await db.query<{ player_id: string; s: string }>(
    `SELECT player_id, max(strength) AS s FROM reel_ai_drama.story_bank WHERE status = 'unused' GROUP BY 1`,
  );
  return new Map(rows.map((r) => [r.player_id, Number(r.s)]));
}

/**
 * The players to search this session. Only player cells that are due (never searched, or searched `cell_due_days`
 * ago) and whose player holds fewer than MAX_POOLED_PER_PLAYER pooled ideas. One slot is kept for a player news
 * reopened; the rest go by the strongest unused banked story (FRESH_STRENGTH for a player never searched).
 */
export async function pickCells(
  db: Queryable,
  settings: Pick<ReelAiDramaSettings, 'cells_per_session'>,
  now: Date,
  opts: { reopen?: ReopenRequest[]; count?: number; random?: () => number } = {},
): Promise<CellRow[]> {
  for (const r of opts.reopen ?? []) {
    await db.query(
      `UPDATE reel_ai_drama.cells SET reopen_reason = $2
       WHERE player_id = $1 AND story_type = '${ANY}' AND last_searched_at IS NOT NULL
         AND reopen_reason IS NULL AND ($3::timestamptz IS NULL OR last_searched_at < $3::timestamptz)`,
      [r.playerId, r.reason.slice(0, 500), r.since ?? null],
    );
  }
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT * FROM reel_ai_drama.cells
     WHERE story_type = '${ANY}' AND (last_searched_at IS NULL OR due_at IS NULL OR due_at <= $1)`,
    [now.toISOString()],
  );
  const pooled = await pooledByPlayer(db);
  const leads = await bankLeads(db);
  const random = opts.random ?? Math.random;
  const eligible = rows
    .map(cellFromRow)
    .filter((c) => (pooled.get(c.player_id) ?? 0) < MAX_POOLED_PER_PLAYER)
    .map((c) => ({ c, lead: c.last_searched_at ? (leads.get(c.player_id) ?? 0) : FRESH_STRENGTH, k: random() }))
    .sort((a, b) => b.lead - a.lead || a.k - b.k);

  const count = opts.count ?? settings.cells_per_session;
  const picked: CellRow[] = [];
  const reopened = eligible.find((x) => x.c.reopen_reason !== null);
  if (reopened && count > 0) picked.push(reopened.c);
  for (const x of eligible) {
    if (picked.length >= count) break;
    if (!picked.includes(x.c)) picked.push(x.c);
  }
  return picked;
}

/** A player was searched (even when it came back empty, which is information too). */
export async function markSearched(
  db: Queryable,
  cellId: string,
  { pitchesMade, now, dueDays }: { pitchesMade: number; now: Date; dueDays: number },
): Promise<void> {
  await db.query(
    `UPDATE reel_ai_drama.cells
     SET searches = searches + 1, pitches_made = pitches_made + $2, last_searched_at = $3,
         due_at = $4, reopen_reason = NULL
     WHERE id = $1`,
    [cellId, pitchesMade, now.toISOString(), new Date(now.getTime() + dueDays * DAY_MS).toISOString()],
  );
}

// ── News touching a player (the Hub's news pool, read only) ──────────────────

export type NewsItem = { playerId: string; headline: string; url: string; publishedAt: string };

export type NewsCandidate = { headline: string; url: string; publishedAt: string | null };

/** Reads the Hub news pool (lib/stories). A dep so tests never touch the shared database. */
export type NewsPoolRead = (db: Queryable, now: Date) => Promise<NewsCandidate[]>;

export const liveNewsPoolRead: NewsPoolRead = async (db, now) => {
  const { livePoolReads } = await import('@/lib/stories/pool');
  const { reels, carousel } = await livePoolReads(db, now).morning();
  return [...carousel, ...reels].map((c) => ({ headline: c.headline, url: c.url, publishedAt: c.publishedAt }));
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A player's headline matcher: exact-case tokens and names, on word boundaries. */
const PLAYER_MATCHERS: ReadonlyArray<[string, RegExp]> = BLUE_CHIP_PLAYERS.map((p) => [
  p.id,
  new RegExp(`\\b(?:${[...new Set([...p.tokens, p.name, ...(p.aka ?? [])])].map(escape).join('|')})\\b`),
]);

export function playersInHeadline(headline: string): string[] {
  return PLAYER_MATCHERS.filter(([, re]) => re.test(headline)).map(([id]) => id);
}

/**
 * News from the last `days` that names a blue-chip player, one row per player and story. `db` is the
 * shared (stories) connection the Hub news pool lives on; `read` is stubbed in tests.
 */
export async function newsTouching(
  db: Queryable,
  now: Date,
  days: number,
  read: NewsPoolRead = liveNewsPoolRead,
): Promise<NewsItem[]> {
  const since = now.getTime() - days * DAY_MS;
  const out: NewsItem[] = [];
  const seen = new Set<string>();
  for (const c of await read(db, now)) {
    if (!c.publishedAt) continue;
    const at = new Date(c.publishedAt).getTime();
    if (!Number.isFinite(at) || at < since || at > now.getTime()) continue;
    for (const playerId of playersInHeadline(c.headline)) {
      const key = `${playerId}|${c.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ playerId, headline: c.headline, url: c.url, publishedAt: new Date(at).toISOString() });
    }
  }
  return out;
}
