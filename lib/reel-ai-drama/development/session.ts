import type { Queryable } from '@/lib/explainers/db';
import { developmentSpendSince, recordCost, spendFor } from '@/lib/reel-ai-drama/cost';
import { refillNightStart } from '@/lib/reel-ai-drama/production/schedule';
import { RecordingDramaJevRunner, type DramaJevRunner } from '@/lib/reel-ai-drama/jev';
import { loadSettings, type ReelAiDramaSettings } from '@/lib/reel-ai-drama/settings';
import type { Pitch, PitchRow } from '@/lib/reel-ai-drama/types';
import type { JevTransport } from '@/lib/reels/jev/runner';
import { eventKey, findDuplicate } from '@/lib/reel-ai-drama/development/dedupe';
import { MAX_POOLED_PER_PLAYER, markSearched, pickCells, seedCells, type CellRow, type NewsItem } from '@/lib/reel-ai-drama/development/ledger';
import { pitchFromRow, pooledPitches, rankScore, tendPool, trimPool } from '@/lib/reel-ai-drama/development/pool';
import {
  producePitches,
  ProducerError,
  MAX_BANK,
  MAX_NEAREST,
  type BankEntry,
  type ProduceResult,
  type ProducerDeps,
  type UsedStory,
} from '@/lib/reel-ai-drama/development/producer';
import { scoreDrama, scoreMaterial } from '@/lib/reel-ai-drama/development/scores';
import { checkVisuals, type VisualsCheckDeps } from '@/lib/reel-ai-drama/development/visuals-check';
import { DAY_MS, centralPlayerId, isoDate } from '@/lib/reel-ai-drama/development/util';
import { cappedJevTransport, RefillBudget, withoutCapped } from '@/lib/reels/refill-budget';
import { beginRefill, settleRefill, type TotalQuery } from '@/lib/content-type/refill-total';
import { dbQuery } from '@/lib/db';

/**
 * One development session (PROCESS.md D1–D7): pick cells → producer → dedupe → drama → material →
 * visuals check (only for pitches clearing both bars) → pool. Pending seed pitches (status `new`) go
 * through the same checks first. It stops starting new work once the night's development spend (since the
 * last 22:00 New York) reaches `nightly_dev_cap_usd` (MD-156); a step already started finishes.
 */

/** Most rounds of cells one nightly session searches, whatever else happens. */
const MAX_ROUNDS = 40;

/** A producer cell's usual cost with margin (iteration 5 measured about $0.36; Nov 2026 sessions $0.21–0.34 a cell), for launching cells in parallel. */
export const CELL_ESTIMATE_USD = 0.4;

export type DevelopmentDeps = {
  db: Queryable;
  /** The nightly refill total's ledger (D19); the main database when absent. */
  totalQuery?: TotalQuery;
  /** The producer's send and prompt loader; the session supplies db, session id, model and count. */
  producer: Pick<ProducerDeps, 'create' | 'loadPrompt'>;
  /** Jev transport (live: `liveJevTransport`); the session wraps it in a RecordingDramaJevRunner. */
  jevTransport: JevTransport;
  /** Visuals-check deps without `record` (the session records each paid call against the pitch). */
  visuals: Omit<VisualsCheckDeps, 'record'>;
  /** News touching a player in the last `days` (live: `newsTouching(storiesDb, now, days)`); none when absent. */
  news?: (now: Date, days: number) => Promise<NewsItem[]>;
  settings?: ReelAiDramaSettings;
  now?: () => Date;
  random?: () => number;
  log?: (event: string, fields?: Record<string, unknown>) => void;
};

export type SessionSummary = {
  sessionId: string;
  status: 'ok' | 'failed' | 'capped';
  trigger: 'auto' | 'click' | 'calibration';
  cellsSearched: number;
  pitchesMade: number;
  pitchesPooled: number;
  duplicates: number;
  rejected: number;
  usd: number;
  nightSpendBefore: number;
  errors: string[];
};

/** News this recent can reopen a searched cell of its player. */
export const NEWS_REOPEN_DAYS = 7;


const REVIVE = {
  drama: 'new reporting shows a central figure whose want drives the events',
  material: 'new photos, documents or posts about the story surface',
  visuals: 'the visuals check finds a face for the central figure and enough story-specific visuals',
} as const;

/** A short ref the producer can cite for a row id (`P…` for a pitch, `B…` for a bank entry). */
export const shortRef = (prefix: 'P' | 'B', id: string): string => `${prefix}${id.replace(/-/g, '').slice(0, 8)}`;

/**
 * Whether a used story may come back, as the producer is told (Lucas, 2026-11-27): a visuals reject only with new
 * material; a reject from the old scorer for having no central person only when retold through one protagonist;
 * everything else (pooled, made, a duplicate, a drama reject under the protagonist scorer) never.
 */
export function mayReturn(status: string, rejectReason: string | null, cap: string | null): string {
  if (status !== 'rejected') return 'never';
  if (rejectReason?.startsWith('thin visuals')) return 'only with new visuals (a face for the protagonist, story-specific pictures)';
  if (cap?.startsWith('no central person') || cap?.startsWith('the central figure is not a named person')) return 'only retold through one protagonist';
  return 'never';
}

/** Every story already used for a player, from any cell: searched under it, centred on it, or with it in the cast. */
export async function usedStories(db: Queryable, playerId: string, limit = MAX_NEAREST): Promise<(UsedStory & { id: string })[]> {
  const { rows } = await db.query<{ id: string; pitch: Pitch; status: string; reject_reason: string | null; cap: string | null }>(
    `SELECT p.id, p.pitch, p.status, p.reject_reason, p.drama->'notes'->>'cap' AS cap
     FROM reel_ai_drama.pitches p LEFT JOIN reel_ai_drama.cells c ON c.id = p.cell_id
     WHERE (c.player_id = $1 OR p.central_player_id = $1 OR p.pitch->'cast' @> jsonb_build_array(jsonb_build_object('player_id', $1::text)))
       AND NOT (p.origin = 'seed' AND p.status IN ('rejected', 'retired'))
     ORDER BY p.created_at DESC
     LIMIT $2`,
    [playerId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    ref: shortRef('P', r.id),
    title: r.pitch.title,
    event_date: r.pitch.event_date ?? null,
    protagonist: r.pitch.cast?.[0]?.name ?? null,
    status: r.status,
    may_return: mayReturn(r.status, r.reject_reason, r.cap),
  }));
}

/** The player's unused banked stories, strongest first. */
export async function bankFor(db: Queryable, playerId: string, limit = MAX_BANK): Promise<(BankEntry & { id: string })[]> {
  const { rows } = await db.query<{ id: string; title: string; line: string; event_date: string | null; story_type: string | null; strength: string }>(
    `SELECT id, title, line, event_date, story_type, strength FROM reel_ai_drama.story_bank
     WHERE player_id = $1 AND status = 'unused' ORDER BY strength DESC, created_at LIMIT $2`,
    [playerId, limit],
  );
  return rows.map((r) => ({ id: r.id, ref: shortRef('B', r.id), title: r.title, line: r.line, event_date: r.event_date, story_type: r.story_type, strength: Number(r.strength) }));
}

/** Write the visit's bank back: re-ranked entries updated, new ones added, dropped ones marked. Returns ref → id. */
export async function writeBank(
  db: Queryable,
  playerId: string,
  sessionId: string,
  result: Pick<ProduceResult, 'bank' | 'drops'>,
  known: ReadonlyMap<string, string>,
  now: Date,
): Promise<void> {
  for (const b of result.bank) {
    const id = b.ref ? known.get(b.ref) : undefined;
    if (id) {
      await db.query(
        `UPDATE reel_ai_drama.story_bank SET title = $2, line = $3, event_date = $4, story_type = $5, strength = $6, session_id = $7, updated_at = $8
         WHERE id = $1 AND status = 'unused'`,
        [id, b.title, b.line, b.event_date, b.story_type, b.strength, sessionId, now.toISOString()],
      );
    } else {
      await db.query(
        `INSERT INTO reel_ai_drama.story_bank (player_id, title, line, event_date, story_type, strength, session_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
        [playerId, b.title, b.line, b.event_date, b.story_type, b.strength, sessionId, now.toISOString()],
      );
    }
  }
  for (const d of result.drops) {
    const id = known.get(d.ref);
    if (id) await db.query(`UPDATE reel_ai_drama.story_bank SET status = 'dropped', drop_reason = $2, updated_at = $3 WHERE id = $1`, [id, d.why.slice(0, 500), now.toISOString()]);
  }
}

/** Mark the bank entry a pitch developed as pitched, or record the pitch in the bank when it came from nowhere banked. */
async function bankPitched(db: Queryable, playerId: string, sessionId: string, bankId: string | undefined, pitchId: string, p: Pitch, now: Date): Promise<string> {
  if (bankId) {
    await db.query(`UPDATE reel_ai_drama.story_bank SET status = 'pitched', pitch_id = $2, updated_at = $3 WHERE id = $1`, [bankId, pitchId, now.toISOString()]);
    return bankId;
  }
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.story_bank (player_id, title, line, event_date, story_type, strength, status, pitch_id, session_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 1, 'pitched', $6, $7, $8, $8) RETURNING id`,
    [playerId, p.title, p.brief.slice(0, 280), p.event_date, p.story_type, pitchId, sessionId, now.toISOString()],
  );
  return rows[0].id;
}

/** The spread limit's pool half: a player keeps its MAX_POOLED_PER_PLAYER best pooled ideas; the rest retire. */
export async function capPlayerPool(db: Queryable, playerId: string, now: Date): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT p.id FROM reel_ai_drama.pitches p LEFT JOIN reel_ai_drama.cells c ON c.id = p.cell_id
     WHERE p.status = 'pooled' AND COALESCE(c.player_id, p.central_player_id) = $1
     ORDER BY p.rank_score DESC NULLS LAST, p.created_at`,
    [playerId],
  );
  const extra = rows.slice(MAX_POOLED_PER_PLAYER);
  for (const r of extra) {
    await db.query(
      `UPDATE reel_ai_drama.pitches SET status = 'retired', reject_reason = $2, revive_when = $3, updated_at = $4 WHERE id = $1`,
      [r.id, `the player already holds ${MAX_POOLED_PER_PLAYER} stronger pooled ideas (spread limit)`, 'one of this player\'s pooled ideas is made or retired', now.toISOString()],
    );
  }
  return extra.length;
}

async function insertPitch(
  db: Queryable,
  p: Pitch,
  ids: { sessionId: string; searchId: string | null; cellId: string | null },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.pitches (session_id, search_id, cell_id, origin, title, pitch, event_key, event_date, central_player_id, status)
     VALUES ($1, $2, $3, 'producer', $4, $5::jsonb, $6, $7::date, $8, 'new') RETURNING id`,
    [ids.sessionId, ids.searchId, ids.cellId, p.title, JSON.stringify(p), eventKey(p), p.event_date, centralPlayerId(p)],
  );
  return rows[0].id;
}

async function setStatus(
  db: Queryable,
  id: string,
  now: Date,
  fields: Partial<Record<'status' | 'duplicate_of' | 'reject_reason' | 'revive_when' | 'rank_score' | 'drama' | 'drama_score' | 'material' | 'material_score' | 'visuals_card' | 'visuals_grade', unknown>>,
): Promise<void> {
  const keys = Object.keys(fields);
  const json = new Set(['drama', 'material', 'visuals_card']);
  const sets = keys.map((k, i) => `${k} = $${i + 3}${json.has(k) ? '::jsonb' : ''}`);
  await db.query(`UPDATE reel_ai_drama.pitches SET ${[...sets, 'updated_at = $2'].join(', ')} WHERE id = $1`, [
    id,
    now.toISOString(),
    ...keys.map((k) => (json.has(k) ? JSON.stringify((fields as Record<string, unknown>)[k]) : (fields as Record<string, unknown>)[k])),
  ]);
}

/** `held`: the refill cap was reached before the visuals check; the pitch stays `new` for the next session. */
export type Outcome = 'duplicate' | 'rejected' | 'pooled' | 'held';

/**
 * Dedupe → drama → material → visuals → pool, for one pitch already saved as `new`. Also run by a one-box seed
 * (lib/seed/one-box/workers/drama.ts) at once, outside any session: its `sessionId` is null.
 */
export async function checkPitch(
  ctx: { db: Queryable; jev: DramaJevRunner; deps: DevelopmentDeps; settings: ReelAiDramaSettings; sessionId: string | null; now: Date; capped?: () => Promise<boolean> },
  id: string,
  p: Pitch,
  allow: readonly string[] = [],
): Promise<Outcome> {
  const { db, jev, settings, now } = ctx;
  const dup = await findDuplicate(db, jev, p, { excludeId: id, pitchId: id, allow });
  if (dup) {
    await setStatus(db, id, now, { status: 'duplicate', duplicate_of: dup.duplicateOf, reject_reason: dup.why });
    return 'duplicate';
  }
  const drama = await scoreDrama(jev, { id, pitch: p });
  await setStatus(db, id, now, { drama, drama_score: drama.score });
  if (drama.score < settings.drama_bar) {
    await setStatus(db, id, now, { status: 'rejected', reject_reason: `drama ${drama.score} under the bar ${settings.drama_bar}`, revive_when: REVIVE.drama });
    return 'rejected';
  }
  const material = await scoreMaterial(jev, { id, pitch: p });
  await setStatus(db, id, now, { material, material_score: material.score });
  if (material.score < settings.material_bar) {
    await setStatus(db, id, now, { status: 'rejected', reject_reason: `material ${material.score} under the bar ${settings.material_bar}`, revive_when: REVIVE.material });
    return 'rejected';
  }
  // The visuals check is the paid step: none starts once the refill cap is reached (D14).
  if (ctx.capped && (await ctx.capped())) return 'held';
  const card = await checkVisuals(
    {
      ...ctx.deps.visuals,
      record: (line) =>
        recordCost(db, {
          sessionId: ctx.sessionId,
          pitchId: id,
          mode: 'development',
          vendor: line.vendor,
          component: 'visuals_check',
          inputTokens: line.inputTokens,
          outputTokens: line.outputTokens,
          cacheReadTokens: line.cacheReadTokens,
          cacheWriteTokens: line.cacheWriteTokens,
          usd: line.usd,
        }),
    },
    p,
    settings.visuals_check_cap_usd,
  );
  if (card.grade === 'red') {
    await setStatus(db, id, now, {
      visuals_card: card,
      visuals_grade: card.grade,
      status: 'rejected',
      reject_reason: `thin visuals: ${card.gaps.join('; ') || 'too few'}`,
      revive_when: REVIVE.visuals,
    });
    return 'rejected';
  }
  const { rows } = await db.query<Record<string, unknown>>('SELECT * FROM reel_ai_drama.pitches WHERE id = $1', [id]);
  const row: PitchRow = { ...pitchFromRow(rows[0]), visuals_card: card, visuals_grade: card.grade };
  await setStatus(db, id, now, {
    visuals_card: card,
    visuals_grade: card.grade,
    status: 'pooled',
    reject_reason: card.grade === 'amber' ? `thin visuals: ${card.gaps.join('; ')}` : null,
    rank_score: rankScore(row, settings, now),
  });
  return 'pooled';
}

/**
 * A development session. The weekly automatic one is AI Drama's pool refill: it is also held to the nightly total of
 * all refills (D19): its cap is cut to what is left of tonight's total, and with nothing left it is skipped
 * (`refill_total_capped`, status 'capped') and the next week's session tries again. A person's click is not held to it.
 */
export async function runDevelopmentSession(
  deps: DevelopmentDeps,
  opts: { trigger: 'auto' | 'click' | 'calibration'; refillCapUsd?: number; fill?: boolean },
): Promise<SessionSummary> {
  if (opts.refillCapUsd == null) return runSession(deps, opts);
  const log = deps.log ?? (() => {});
  const totalQuery: TotalQuery = deps.totalQuery ?? ((t, p) => dbQuery(t, p as unknown[]) as Promise<{ rows: any[] }>);
  const now = (deps.now ?? (() => new Date()))();
  const grant = await beginRefill(totalQuery, 'reel_ai_drama', opts.refillCapUsd, { ref: 'development', log: (m, f) => log(m, { vertical: 'reel_ai_drama', ...f }), now });
  let summary: SessionSummary | null = null;
  try {
    // Nothing left of the total: a $0 cap, so the session opens and closes at once with status 'capped'.
    summary = await runSession(deps, { ...opts, refillCapUsd: grant?.capUsd ?? 0 });
    return summary;
  } finally {
    const spent = summary ? await spendFor(deps.db, { sessionId: summary.sessionId }).catch(() => grant?.capUsd ?? 0) : (grant?.capUsd ?? 0);
    await settleRefill(totalQuery, grant, spent, (m, f) => log(m, { vertical: 'reel_ai_drama', ...f }));
  }
}

async function runSession(
  deps: DevelopmentDeps,
  /**
   * `refillCapUsd`: the nightly session is AI Drama's pool refill (settings standard D16), held to `pool_refill_cap_usd`
   * (D14) on top of the weekly development cap. Absent (a person's click, calibration): only the weekly cap, as before.
   */
  opts: { trigger: 'auto' | 'click' | 'calibration'; refillCapUsd?: number; fill?: boolean },
): Promise<SessionSummary> {
  const { db } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const settings = deps.settings ?? (await loadSettings(db));
  const log = deps.log ?? (() => {});
  const nightStart = refillNightStart(now);
  const nightSpendBefore = await developmentSpendSince(db, nightStart);

  const { rows: [session] } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.sessions (status, mode, trigger, started_at) VALUES ('running', 'development', $1, $2) RETURNING id`,
    [opts.trigger, now.toISOString()],
  );
  const sessionId = session.id;
  const summary: SessionSummary = {
    sessionId,
    status: 'ok',
    trigger: opts.trigger,
    cellsSearched: 0,
    pitchesMade: 0,
    pitchesPooled: 0,
    duplicates: 0,
    rejected: 0,
    usd: 0,
    nightSpendBefore,
    errors: [],
  };
  // The refill cap counts this session's own cost_events; it logs refill_capped once when reached.
  const refill = new RefillBudget(opts.refillCapUsd ?? null, () => spendFor(db, { sessionId }), (fields) =>
    log('refill_capped', { vertical: 'reel_ai_drama', sessionId, ...fields }),
  );
  // The refill cap first, so reaching it always logs refill_capped (D14).
  const capReached = async () => (await refill.reached()) || (await developmentSpendSince(db, nightStart)) >= settings.nightly_dev_cap_usd;
  // Jev calls refuse once the refill cap is reached (a pitch they stop stays `new` for the next session).
  const jev = new RecordingDramaJevRunner(cappedJevTransport(deps.jevTransport, refill), db, { mode: 'development', sessionId });
  const ctx = { db, jev, deps, settings, sessionId, now, capped: () => refill.reached() };
  const tally = (o: Outcome) => {
    if (o === 'held') return;
    if (o === 'pooled') summary.pitchesPooled += 1;
    else if (o === 'duplicate') summary.duplicates += 1;
    else summary.rejected += 1;
  };

  try {
    // Pending pitches first (seeds from seedCalibrationPitches, or any left `new` by a failed session).
    const { rows: pending } = await db.query<{ id: string; pitch: Pitch }>(
      `SELECT id, pitch FROM reel_ai_drama.pitches WHERE status = 'new' ORDER BY created_at`,
    );
    for (const row of pending) {
      if (await capReached()) {
        summary.status = 'capped';
        break;
      }
      try {
        tally(await checkPitch(ctx, row.id, row.pitch));
      } catch (e) {
        summary.errors.push(`pitch ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    if (opts.trigger !== 'calibration' && summary.status !== 'capped') {
      await seedCells(db);
      const news = deps.news ? await deps.news(now, NEWS_REOPEN_DAYS) : [];
      const reopen = news.map((n) => ({ playerId: n.playerId, reason: `news: ${n.headline}`, since: n.publishedAt }));

      // Cells search at the same time (Lucas, 2026-11-03: "running in parallel to the max"); each checks the cap before it starts.
      const runCell = async (cell: CellRow): Promise<void> => {
        if (await capReached()) {
          summary.status = 'capped';
          return;
        }
        const { rows: [search] } = await db.query<{ id: string }>(
          `INSERT INTO reel_ai_drama.searches (session_id, cell_id, started_at) VALUES ($1, $2, $3) RETURNING id`,
          [sessionId, cell.id, now.toISOString()],
        );
        const producerDeps: ProducerDeps = {
          ...deps.producer,
          db,
          sessionId,
          model: settings.producer_model,
          pitchesPerCell: settings.pitches_per_cell,
        };
        let pitches: ProduceResult['pitches'];
        // Early dedupe: the producer sees every story already used for this player, and its unused bank, before it starts.
        const used = await usedStories(db, cell.player_id);
        const bank = await bankFor(db, cell.player_id);
        const usedIds = new Map(used.map((u) => [u.ref, { id: u.id, mayReturn: u.may_return !== 'never' }]));
        const bankIds = new Map(bank.map((b) => [b.ref, b.id]));
        try {
          const result = await producePitches(producerDeps, cell, {
            used: used.map(({ id: _id, ...u }) => u),
            bank: bank.map(({ id: _id, ...b }) => b),
            news: news.filter((n) => n.playerId === cell.player_id),
            today: isoDate(now),
          });
          pitches = result.pitches;
          await writeBank(db, cell.player_id, sessionId, result, bankIds, now);
          await db.query(
            `UPDATE reel_ai_drama.searches SET queries = $2::jsonb, pitches_made = $3, empty = $4, error = $5, finished_at = $6 WHERE id = $1`,
            [search.id, JSON.stringify(result.queries), pitches.length, pitches.length === 0, result.dropped.length ? `dropped: ${result.dropped.map((d) => `${d.title} (${d.why})`).join('; ')}`.slice(0, 2000) : null, new Date().toISOString()],
          );
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          summary.errors.push(`player ${cell.player_id}: ${msg}`);
          await db.query(`UPDATE reel_ai_drama.searches SET error = $2, queries = $3::jsonb, finished_at = $4 WHERE id = $1`, [
            search.id,
            msg.slice(0, 2000),
            JSON.stringify(e instanceof ProducerError ? e.spend.queries : []),
            new Date().toISOString(),
          ]);
          return; // not marked searched: the cell stays a candidate
        }
        summary.cellsSearched += 1;
        summary.pitchesMade += pitches.length;
        await markSearched(db, cell.id, { pitchesMade: pitches.length, now, dueDays: settings.cell_due_days });

        const checkOne = async ({ pitch: p, bankRef, revives }: ProduceResult['pitches'][number]) => {
          const id = await insertPitch(db, p, { sessionId, searchId: search.id, cellId: cell.id });
          const bankId = await bankPitched(db, cell.player_id, sessionId, bankRef ? bankIds.get(bankRef) : undefined, id, p, now);
          await db.query(`UPDATE reel_ai_drama.pitches SET bank_id = $2 WHERE id = $1`, [id, bankId]);
          if (await capReached()) {
            summary.status = 'capped';
            return; // saved as `new`: the next session checks it
          }
          // A revival of a used story that may return is not its own duplicate; anything else is checked as usual.
          const revived = revives ? usedIds.get(revives) : undefined;
          try {
            const outcome = await checkPitch(ctx, id, p, revived?.mayReturn ? [revived.id] : []);
            tally(outcome);
            if (outcome === 'pooled') {
              const retired = await capPlayerPool(db, cell.player_id, now);
              if (retired) log('player_pool_capped', { player: cell.player_id, retired });
            }
          } catch (e) {
            summary.errors.push(`pitch ${p.title}: ${e instanceof Error ? e.message : String(e)}`);
          }
        };
        // Under a refill cap the checks run one at a time, so the cap can stop the next paid visuals check.
        if (refill.capUsd != null) for (const p of pitches) await checkOne(p);
        else await Promise.all(pitches.map(checkOne));
      };
      // The nightly session goes round after round until it has made `ideas_per_night` pitches and the pool holds
      // `pool_refill_below`, or a cap stops it. A person's click is one round.
      for (let round = 0; round < MAX_ROUNDS; round++) {
      const cells = await pickCells(db, settings, now, { reopen: round === 0 ? reopen : [], random: deps.random });
      if (!cells.length) break;
      log('cells', { picked: cells.map((c) => c.player_id) });
      const searchedBefore = summary.cellsSearched;
      // In parallel the cap can't stop a later cell after an expensive one, so launch only the cells the
      // budget left can cover at a cell's usual cost; the rest wait for the next session.
      const nightlyLeft = settings.nightly_dev_cap_usd - (await developmentSpendSince(db, nightStart));
      const left = refill.capUsd == null ? nightlyLeft : Math.min(nightlyLeft, refill.capUsd - (await refill.spentUsd()));
      const launch = cells.slice(0, Math.max(1, Math.floor(left / CELL_ESTIMATE_USD)));
      if (launch.length < cells.length) summary.status = 'capped';
      await Promise.all(launch.map(runCell));
      if ((opts.trigger !== 'auto' && !opts.fill) || summary.status === 'capped' || (await capReached())) break;
      if (summary.cellsSearched === searchedBefore) break; // every search failed: don't keep paying for errors
      if (summary.pitchesMade >= settings.ideas_per_night && (await pooledPitches(db)).length >= settings.pool_refill_below) break;
      }
    }
    await tendPool(db, settings, now);
    if (opts.trigger !== 'calibration') {
      const trimmed = await trimPool(db, settings, now);
      if (trimmed) log('pool_trimmed', { sessionId, retired: trimmed });
    }
  } catch (e) {
    summary.status = 'failed';
    summary.errors.push(e instanceof Error ? e.message : String(e));
  }

  if (refill.capped && summary.status === 'ok') summary.status = 'capped';
  summary.errors = withoutCapped(summary.errors);
  summary.usd = await spendFor(db, { sessionId });
  await db.query(
    `UPDATE reel_ai_drama.sessions SET status = $2, cells_searched = $3, pitches_made = $4, pitches_pooled = $5, error = $6, finished_at = $7 WHERE id = $1`,
    [sessionId, summary.status, summary.cellsSearched, summary.pitchesMade, summary.pitchesPooled, summary.errors.join('\n').slice(0, 4000) || null, new Date().toISOString()],
  );
  log('session', { ...summary });
  return summary;
}
