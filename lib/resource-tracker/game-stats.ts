import { Pool } from 'pg';

import type { GameDayRow, GameImageRow, GameKey, GameQuestionRow, GamesOverview, GameStats, TopPlayer, TrackerRange } from '@/lib/resource-tracker/types';
import { addDays, GAME_PATH, nyDate, pageVisitorsByDay, ROA_PATH } from '@/lib/resource-tracker/views';

/**
 * The two daily web games' stats from the website's Supabase (schema `game`), read through a SELECT-only role
 * (RT-1, db/site_game_reader_role.sql) at GAME_STATS_DATABASE_URL: "Are you smarter than AI?" (game.days, plays,
 * answers, questions) and "Real or AI?" (game.roa_days, roa_plays, roa_answers, roa_images). Daily plays only: archive
 * replays are not "today's players". Synthetic players are computed on the site and never stored, so every row here is
 * a real device. Accounts (game.accounts) are shared by both games, so a player id is the same person in both.
 */
export type GameQuery = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;

const globalPool = globalThis as typeof globalThis & { __gameStatsPool?: Pool };

export function liveGameQuery(): GameQuery | null {
  const url = process.env.GAME_STATS_DATABASE_URL?.trim();
  if (!url) return null;
  globalPool.__gameStatsPool ??= new Pool({ connectionString: url, max: 3, ssl: { rejectUnauthorized: false }, application_name: 'helios-hub-resource-tracker', connectionTimeoutMillis: 5_000 });
  const pool = globalPool.__gameStatsPool;
  return async <T,>(text: string, params?: unknown[]) => ({ rows: (await pool.query(text, params)).rows as T[] });
}

/** Table names are fixed strings per game, never user input. */
const TABLES: Record<GameKey, { days: string; plays: string; answers: string; path: string }> = {
  stai: { days: 'game.days', plays: 'game.plays', answers: 'game.answers', path: GAME_PATH },
  roa: { days: 'game.roa_days', plays: 'game.roa_plays', answers: 'game.roa_answers', path: ROA_PATH },
};

const RANGE_DAYS: Record<Exclude<TrackerRange, 'all'>, number> = { '14d': 14, '30d': 30, '90d': 90 };
const num = (v: unknown): number | null => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
/** A player beat the AI: on speed points when both have them, else on correct answers. */
const BEAT_AI = `coalesce(p.points > p.ai_points, p.score > p.ai_score, false)`;
const PERFECT = `coalesce(p.score = 5, false)`;
/** What counts as a win in each game's player table. */
const WIN: Record<GameKey, string> = { stai: BEAT_AI, roa: PERFECT };
const TOP_PLAYERS = 10;

/** "Player 3f9a" for a device that never saved progress; the saved email otherwise (the hub is internal). */
export function playerName(playerId: string, email: string | null): string {
  return email ?? `Player ${playerId.replace(/-/g, '').slice(0, 4)}`;
}

export function rangeDates(range: TrackerRange, now: Date): { from: string; to: string } {
  const to = nyDate(now);
  return { from: range === 'all' ? '2000-01-01' : addDays(to, -(RANGE_DAYS[range] - 1)), to };
}

export function emptyGameStats(game: GameKey, range: TrackerRange, configured: boolean, error: string | null = null): GameStats {
  return {
    game, range, configured, error, days: [], topPlayers: [], questions: {}, images: {}, viewsNote: null,
    totals: { players: 0, plays: 0, finishRate: null, returningShare: null, beatAiShare: null, perfectShare: null, avgScore: null },
  };
}

export async function gameStats(q: GameQuery | null, range: TrackerRange, now: Date, opts: { views?: boolean; game?: GameKey } = {}): Promise<GameStats> {
  const game = opts.game ?? 'stai';
  if (!q) return emptyGameStats(game, range, false);
  const T = TABLES[game];
  const { from, to } = rangeDates(range, now);

  // The AI's right answers per day: from its picks (stai); "Real or AI?" has no opponent.
  const aiCte = game === 'stai' ? `, ai AS (SELECT day_number, count(*) FILTER (WHERE ai_picked = correct)::int AS ai_right FROM game.questions GROUP BY day_number)` : '';
  const aiCol = game === 'stai' ? 'ai.ai_right' : 'NULL::int';
  const daysRes = await q<Record<string, unknown>>(
    `WITH d AS (SELECT day_number, ny_date FROM ${T.days} WHERE ny_date BETWEEN $1::date AND $2::date),
          first_day AS (SELECT player_id, min(day_number) AS first FROM ${T.plays} WHERE mode = 'daily' AND finished_at IS NOT NULL GROUP BY player_id)${aiCte}
     SELECT d.day_number, to_char(d.ny_date, 'YYYY-MM-DD') AS date, ${aiCol} AS ai_right,
            count(p.id)::int AS started,
            count(p.id) FILTER (WHERE p.finished_at IS NOT NULL)::int AS players,
            count(p.id) FILTER (WHERE p.finished_at IS NOT NULL AND f.first = p.day_number)::int AS new_players,
            avg(p.score) FILTER (WHERE p.finished_at IS NOT NULL) AS avg_score,
            avg(p.points) FILTER (WHERE p.finished_at IS NOT NULL) AS avg_points,
            avg(p.ai_points) FILTER (WHERE p.finished_at IS NOT NULL) AS ai_points,
            count(p.id) FILTER (WHERE p.finished_at IS NOT NULL AND ${BEAT_AI})::int AS beat_ai,
            count(p.id) FILTER (WHERE p.finished_at IS NOT NULL AND ${PERFECT})::int AS perfect
       FROM d
       LEFT JOIN ${T.plays} p ON p.day_number = d.day_number AND p.mode = 'daily'
       LEFT JOIN first_day f ON f.player_id = p.player_id
       ${game === 'stai' ? 'LEFT JOIN ai ON ai.day_number = d.day_number' : ''}
      GROUP BY d.day_number, d.ny_date${game === 'stai' ? ', ai.ai_right' : ''}
      ORDER BY d.day_number`,
    [from, to],
  );
  const dayNumbers = daysRes.rows.map((r) => Number(r.day_number));
  const firstDate = (daysRes.rows[0]?.date as string | undefined) ?? to;

  const itemsSql = game === 'stai'
    ? `SELECT q.day_number, q.position, q.question, q.options, q.correct, q.ai_picked,
              count(an.play_id)::int AS answers,
              count(an.play_id) FILTER (WHERE an.is_correct)::int AS right_count,
              count(an.play_id) FILTER (WHERE an.choice IS NULL AND an.answered_at IS NOT NULL)::int AS timeouts,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM an.answered_at - an.served_at))
                FILTER (WHERE an.answered_at IS NOT NULL AND an.choice IS NOT NULL) AS median_seconds
         FROM game.questions q
         LEFT JOIN game.plays p ON p.day_number = q.day_number AND p.mode = 'daily'
         LEFT JOIN game.answers an ON an.play_id = p.id AND an.position = q.position
        WHERE q.day_number = ANY($1::int[])
        GROUP BY q.day_number, q.position, q.question, q.options, q.correct, q.ai_picked
        ORDER BY q.day_number, q.position`
    : `SELECT i.day_number, i.position, i.truth, i.image->>'url' AS url,
              count(an.play_id)::int AS answers,
              count(an.play_id) FILTER (WHERE an.is_correct)::int AS right_count,
              count(an.play_id) FILTER (WHERE an.choice = 'B')::int AS called_ai,
              count(an.play_id) FILTER (WHERE an.choice IS NULL AND an.answered_at IS NOT NULL)::int AS timeouts,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM an.answered_at - an.served_at))
                FILTER (WHERE an.answered_at IS NOT NULL AND an.choice IS NOT NULL) AS median_seconds
         FROM game.roa_images i
         LEFT JOIN game.roa_plays p ON p.day_number = i.day_number AND p.mode = 'daily'
         LEFT JOIN game.roa_answers an ON an.play_id = p.id AND an.position = i.position
        WHERE i.day_number = ANY($1::int[])
        GROUP BY i.day_number, i.position, i.truth, i.image
        ORDER BY i.day_number, i.position`;

  const [topRes, itemRes, uniqueRes] = await Promise.all([
    q<Record<string, unknown>>(
      `SELECT p.player_id::text AS player_id, a.email, count(*)::int AS games, avg(p.score)::float AS avg_score,
              count(*) FILTER (WHERE ${WIN[game]})::int AS wins, max(p.day_number)::int AS last_day
         FROM ${T.plays} p LEFT JOIN game.accounts a ON a.player_id = p.player_id
        WHERE p.mode = 'daily' AND p.finished_at IS NOT NULL AND p.day_number = ANY($1::int[])
        GROUP BY 1, 2 ORDER BY games DESC, avg_score DESC, last_day DESC LIMIT ${TOP_PLAYERS}`,
      [dayNumbers],
    ),
    q<Record<string, unknown>>(itemsSql, [dayNumbers]),
    q<{ n: number }>(
      `SELECT count(DISTINCT player_id)::int AS n FROM ${T.plays} WHERE mode = 'daily' AND finished_at IS NOT NULL AND day_number = ANY($1::int[])`,
      [dayNumbers],
    ),
  ]);

  const topIds = topRes.rows.map((r) => String(r.player_id));
  const perDay = topIds.length
    ? await q<{ player_id: string; day_number: number; score: number; win: boolean }>(
        `SELECT p.player_id::text AS player_id, p.day_number, p.score, ${WIN[game]} AS win
           FROM ${T.plays} p
          WHERE p.mode = 'daily' AND p.finished_at IS NOT NULL AND p.player_id = ANY($1::uuid[]) AND p.day_number = ANY($2::int[])`,
        [topIds, dayNumbers],
      )
    : { rows: [] };

  const views = opts.views === false ? { byDay: null, note: null } : await pageVisitorsByDay(T.path, { from: firstDate, to });

  const days: GameDayRow[] = daysRes.rows.map((r) => {
    const players = Number(r.players);
    const newPlayers = Number(r.new_players);
    return {
      dayNumber: Number(r.day_number),
      date: String(r.date),
      visitors: views.byDay ? views.byDay[String(r.date)] ?? 0 : null,
      started: Number(r.started),
      players,
      newPlayers,
      returningPlayers: players - newPlayers,
      avgScore: num(r.avg_score),
      avgPoints: num(r.avg_points),
      aiScore: num(r.ai_right),
      aiPoints: num(r.ai_points),
      beatAi: game === 'stai' ? Number(r.beat_ai) : 0,
      perfect: Number(r.perfect),
    };
  });

  const topPlayers: TopPlayer[] = topRes.rows.map((r) => {
    const id = String(r.player_id);
    const byDay: TopPlayer['byDay'] = {};
    for (const row of perDay.rows) if (row.player_id === id) byDay[Number(row.day_number)] = { score: Number(row.score), win: Boolean(row.win) };
    const email = (r.email as string | null) ?? null;
    return { key: id.slice(0, 8), name: playerName(id, email), saved: Boolean(email), games: Number(r.games), avgScore: Number(r.avg_score), wins: Number(r.wins), lastDay: Number(r.last_day), byDay };
  });

  const questions: Record<number, GameQuestionRow[]> = {};
  const images: Record<number, GameImageRow[]> = {};
  for (const r of itemRes.rows) {
    const day = Number(r.day_number);
    const base = { position: Number(r.position), answers: Number(r.answers), right: Number(r.right_count), timeouts: Number(r.timeouts), medianSeconds: num(r.median_seconds) };
    if (game === 'stai') {
      (questions[day] ??= []).push({
        ...base,
        question: String(r.question),
        options: (r.options as GameQuestionRow['options']) ?? [],
        correct: String(r.correct),
        aiPicked: String(r.ai_picked),
        aiRight: r.ai_picked === r.correct,
      });
    } else {
      (images[day] ??= []).push({ ...base, url: String(r.url ?? ''), truth: r.truth === 'ai' ? 'ai' : 'real', calledAi: Number(r.called_ai) });
    }
  }

  const sum = (f: (d: GameDayRow) => number) => days.reduce((n, d) => n + f(d), 0);
  const plays = sum((d) => d.players);
  const started = sum((d) => d.started);
  const scoreSum = days.reduce((n, d) => n + (d.avgScore ?? 0) * d.players, 0);
  const allImages = Object.values(images).flat();
  const share = (truth: 'real' | 'ai') => {
    const rows = allImages.filter((i) => i.truth === truth);
    const answers = rows.reduce((n, i) => n + i.answers, 0);
    return answers ? rows.reduce((n, i) => n + i.right, 0) / answers : null;
  };
  return {
    game,
    range,
    configured: true,
    error: null,
    days,
    topPlayers,
    questions,
    images,
    totals: {
      players: Number(uniqueRes.rows[0]?.n ?? 0),
      plays,
      finishRate: started ? plays / started : null,
      returningShare: plays ? sum((d) => d.returningPlayers) / plays : null,
      beatAiShare: game === 'stai' && plays ? sum((d) => d.beatAi) / plays : null,
      perfectShare: plays ? sum((d) => d.perfect) / plays : null,
      avgScore: plays ? scoreSum / plays : null,
      ...(game === 'roa' ? { realRight: share('real'), aiRight: share('ai') } : {}),
    },
    viewsNote: views.note,
  };
}

/** Both games over one range: each game's stats, unique players across both, and how many played both. */
export async function gamesOverview(q: GameQuery | null, range: TrackerRange, now: Date, opts: { views?: boolean } = {}): Promise<GamesOverview> {
  if (!q) return { range, configured: false, error: null, stai: emptyGameStats('stai', range, false), roa: emptyGameStats('roa', range, false), players: 0, playedBoth: 0 };
  const { from, to } = rangeDates(range, now);
  const [stai, roa, mix] = await Promise.all([
    gameStats(q, range, now, { ...opts, game: 'stai' }),
    gameStats(q, range, now, { ...opts, game: 'roa' }),
    q<{ players: number; both: number }>(
      `WITH s AS (SELECT DISTINCT p.player_id FROM game.plays p JOIN game.days d ON d.day_number = p.day_number
                   WHERE p.mode = 'daily' AND p.finished_at IS NOT NULL AND d.ny_date BETWEEN $1::date AND $2::date),
            r AS (SELECT DISTINCT p.player_id FROM game.roa_plays p JOIN game.roa_days d ON d.day_number = p.day_number
                   WHERE p.mode = 'daily' AND p.finished_at IS NOT NULL AND d.ny_date BETWEEN $1::date AND $2::date)
       SELECT (SELECT count(*) FROM (SELECT player_id FROM s UNION SELECT player_id FROM r) u)::int AS players,
              (SELECT count(*) FROM s JOIN r USING (player_id))::int AS both`,
      [from, to],
    ),
  ]);
  return { range, configured: true, error: null, stai, roa, players: Number(mix.rows[0]?.players ?? 0), playedBoth: Number(mix.rows[0]?.both ?? 0) };
}
