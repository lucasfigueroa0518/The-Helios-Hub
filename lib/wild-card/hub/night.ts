/**
 * Wild Card's night on the server (hub-wiring.md "The flow", hub-contract.md §Rules):
 *
 *   1 upkeep    posts past good_until → archived 'moment passed' (their slots reopen); pooled ideas past
 *               moment_until → expired; ideas archived in the hub's pool → cut; approved posts fill open slots
 *   2 trend     pull, judge, card pool (scripts/wild_card_trend.ts --db), every night
 *   3 ideas     only when nightMakeCount > 0: the brainstorm's new ideas join the idea pool; the critic
 *               ranks the pooled ideas with tonight's (fresh ids per call, mapped back); the best
 *               idea_pool_size stay pooled by rank, cuts are cut, the rest expire. An idea Lucas pinned stays
 *               pooled whatever the critic says.
 *   4 make      pinned ideas first (in pin order), then the top ranked ideas, up to the count: brief → charter → post → frames → waiting post + spine.
 *               A failed brief, charter or post marks its idea failed and the next ranked idea takes
 *               its turn; nothing is retried. Each step reserves its estimate first; a step that would
 *               pass night_cap_usd stops the night.
 *
 * Every dependency (models, tables, bucket, makers, trend step, clock) comes in through the options.
 */
import { brainstorm } from '@/lib/wild-card/ideator/brainstorm';
import { critique } from '@/lib/wild-card/ideator/critic';
import { errorText } from '@/lib/wild-card/ideator/loop';
import { wildCardPillar } from '@/lib/wild-card/ideator/run';
import { dontCopyFrom, upkeep } from '@/lib/wild-card/ideator/pool';
import { BRAINSTORM_SEARCHES, IDEATOR_MODEL_DEFAULT, PILLAR_DAYS, type ArchivedCard, type CriticResult, type Idea, type IdeatorSources, type PillarTitle } from '@/lib/wild-card/ideator/types';
import { QUESTION_SET_VERSION } from '@/lib/wild-card/trend/judge/questions';
import { SpendCapError, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';
import type { TrendStore } from '@/lib/wild-card/trend/store';
import { nightMakeCount, type IdeaState, type WildCardIdeaRow } from '@/lib/wild-card/db/types';

import { dbHub, liveEngine, type Engine, type HubDb, type JobBase } from './deps';
import { CapStop, IDEAS_ESTIMATE_USD, MakeFailure, makeOne, nyToday, reserve, TREND_CAP_USD, TREND_ESTIMATE_USD } from './make';

// ---------- the idea pool (pure) ----------

/** Pooled ideas past their moment (moment_until before today, NY date). */
export function passedMoments(rows: readonly WildCardIdeaRow[], today: string): WildCardIdeaRow[] {
  return rows.filter((r) => r.state === 'pooled' && r.momentUntil !== null && r.momentUntil < today);
}

/** The ideas as one critic call sees them: fresh ids idea-1… in order, mapped back to their rows. */
export function showIdeas(rows: readonly WildCardIdeaRow[]): { shown: Idea[]; rowOf: Map<string, string> } {
  const rowOf = new Map<string, string>();
  const shown = rows.map((r, i) => {
    const id = `idea-${i + 1}`;
    rowOf.set(id, r.id);
    return { ...r.idea, id, momentUntil: r.momentUntil };
  });
  return { shown, rowOf };
}

export interface PoolRank {
  id: string;
  rank: number | null;
  rankWhy: string;
  state: IdeaState;
}

/**
 * The critic's answer as the pool's new state (contract §Rules, Idea pool): ranked ideas keep their
 * position as `rank` up to poolSize and stay pooled; ranked ideas past it expire; cuts are cut.
 */
export function rankPool(critic: Pick<CriticResult, 'cuts' | 'ranking'>, rowOf: ReadonlyMap<string, string>, poolSize: number, pinned: ReadonlySet<string> = new Set()): PoolRank[] {
  const out: PoolRank[] = [];
  critic.ranking.forEach((r, i) => {
    const id = rowOf.get(r.ideaId);
    if (!id) return;
    out.push(i < poolSize || pinned.has(id) ? { id, rank: i + 1, rankWhy: r.why, state: 'pooled' } : { id, rank: null, rankWhy: `past the pool's ${poolSize}: ${r.why}`, state: 'expired' });
  });
  for (const c of critic.cuts) {
    const id = rowOf.get(c.ideaId);
    if (!id) continue;
    const why = `${c.reason}${c.rule ? ` (${c.rule})` : ''}: ${c.detail}`;
    // A pin is Lucas's call: the critic's cut is kept as the reason, the idea stays in the pool.
    out.push(pinned.has(id) ? { id, rank: null, rankWhy: `pinned; the critic would cut it: ${why}`, state: 'pooled' } : { id, rank: null, rankWhy: why, state: 'cut' });
  }
  return out;
}

/**
 * The make order: pinned ideas still pooled, in pin order, then the rest of the pooled ideas by rank. A pinned idea
 * the critic left out of its answer is still made first when it is in `pooled` (the ideas the critic was shown).
 */
export function makeOrder(ranks: readonly PoolRank[], pinned: readonly string[], pooled: ReadonlySet<string> = new Set()): PoolRank[] {
  const kept = ranks.filter((r) => r.state === 'pooled');
  const ranked = new Set(ranks.map((r) => r.id));
  const byId = new Map(kept.map((r) => [r.id, r]));
  const first = pinned
    .map((id) => byId.get(id) ?? (!ranked.has(id) && pooled.has(id) ? { id, rank: null, rankWhy: 'pinned', state: 'pooled' as const } : undefined))
    .filter((r): r is PoolRank => Boolean(r));
  const pins = new Set(first.map((r) => r.id));
  const rest = kept.filter((r) => !pins.has(r.id)).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
  return [...first, ...rest];
}

// ---------- shared with seeds: the two idea calls ----------

/** What our pillars posted, scheduled or pooled, plus Wild Card's own briefs (as runIdeator reads them). */
export async function pillarsFor(sources: IdeatorSources, store: TrendStore, now: Date, warnings: string[]): Promise<PillarTitle[]> {
  let pillars: PillarTitle[] = [];
  try {
    pillars = await sources.pillarTitles(now, PILLAR_DAYS);
  } catch (err) {
    const partial = (err as { partial?: unknown } | null)?.partial;
    if (Array.isArray(partial)) pillars = partial as PillarTitle[];
    warnings.push(`Pillar titles: ${errorText(err)}`);
  }
  return [...pillars, ...wildCardPillar(store.briefLog, now)];
}

/** The brainstorm on the card pool (and a seed's topic). A failed brainstorm is a warning; the cap propagates. */
export async function brainstormIdeas(o: {
  create: MessagesCreate;
  engine: Engine;
  store: TrendStore;
  archive: ArchivedCard[];
  night: string;
  now: Date;
  seed: string | null;
  /** A seed's format (null: the agent picks): ideas of another format fail validation. */
  seedFormat?: 'photo' | 'carousel' | null;
  tally: SpendTally;
  capUsd: number;
  rootDir: string;
  warnings: string[];
}): Promise<Idea[]> {
  if (!o.store.cardPool.length && !o.seed) {
    o.warnings.push('the card pool is empty, so the brainstorm did not run');
    return [];
  }
  try {
    const r = await brainstorm({
      create: o.create,
      sources: o.engine.sources,
      pool: o.store.cardPool,
      dontCopy: dontCopyFrom(o.archive, o.store.cardPool),
      briefLog: o.store.briefLog,
      night: o.night,
      now: o.now,
      seed: o.seed,
      seedFormat: o.seedFormat ?? null,
      model: IDEATOR_MODEL_DEFAULT,
      tally: o.tally,
      capUsd: o.capUsd,
      rootDir: o.rootDir,
      searchBudget: BRAINSTORM_SEARCHES,
    });
    return r.ideas;
  } catch (err) {
    if (err instanceof SpendCapError) throw err;
    o.warnings.push(`Brainstorm failed: ${errorText(err)}`);
    return [];
  }
}

/** The critic over the given ideas; null (with a warning) when it fails. The cap propagates. */
export async function rankIdeas(o: { create: MessagesCreate; ideas: Idea[]; pillars: PillarTitle[]; tally: SpendTally; capUsd: number; warnings: string[] }): Promise<CriticResult | null> {
  try {
    return await critique({ create: o.create, model: IDEATOR_MODEL_DEFAULT, ideas: o.ideas, pillars: o.pillars, tally: o.tally, capUsd: o.capUsd });
  } catch (err) {
    if (err instanceof SpendCapError) throw err;
    o.warnings.push(`Critic failed: ${errorText(err)}`);
    return null;
  }
}

/** Card upkeep at today's age (free); cards that leave go to the archive list. */
export function upkeepCards(store: TrendStore, now: Date, left: ArchivedCard[]): void {
  const r = upkeep(store.cardPool, now, QUESTION_SET_VERSION);
  store.cardPool = r.pool;
  left.push(...r.left);
}

/** Saves the store and appends the cards that left. */
export async function saveStore(db: HubDb, store: TrendStore, left: ArchivedCard[]): Promise<void> {
  await db.saveTrendStore(store);
  if (left.length) await db.appendCardArchive(left);
}

// ---------- the night ----------

export interface NightResult {
  /** Post ids made tonight, in order. */
  made: string[];
  /** Why nothing was made (null when something was). */
  skipped: string | null;
  costUsd: number;
  /** Why the night stopped early, when it did with something made (the cap). */
  stopReason: string | null;
  /** Ideas that failed tonight, each with the step and the error. */
  failures: { ideaId: string; error: string }[];
  /** Posts archived at upkeep because their moment passed. */
  archived: string[];
  /** Approved posts booked into open Wild Card slots at upkeep. */
  booked: number;
  warnings: string[];
  stock: number;
  count: number;
}

export async function runWildCardNight(o: JobBase & { now: Date }): Promise<NightResult> {
  const db = o.db ?? dbHub(o.q);
  const engine = o.engine ?? (await liveEngine());
  const log = o.log ?? ((line: string) => console.log(`[wild-card night] ${line}`));
  const rootDir = o.rootDir ?? process.cwd();
  const { tally, settings, now, create } = o;
  const cap = settings.nightCapUsd;
  const today = nyToday(now);
  const warnings: string[] = [];
  const failures: NightResult['failures'] = [];
  const made: string[] = [];
  const result = (skipped: string | null, stopReason: string | null, extra: { archived: string[]; booked: number; stock: number; count: number }): NightResult => ({
    made,
    skipped: made.length ? null : skipped,
    costUsd: tally.costUsd,
    stopReason: made.length ? stopReason : null,
    failures,
    warnings,
    ...extra,
  });
  const record = async (r: NightResult) => {
    if (!o.runId) return r;
    const run = await db.getRun(o.runId).catch(() => null);
    await db
      .updateRun(o.runId, { payload: { ...(run?.payload ?? {}), failures: r.failures, warnings: r.warnings, archived: r.archived, booked: r.booked, stock: r.stock, count: r.count, stopReason: r.stopReason } })
      .catch((e) => log(`run payload not written: ${errorText(e)}`));
    return r;
  };

  // 1 upkeep
  const archived = await db.archivePassedMoments(today);
  const moves = await db.ideaMoves();
  const pooledNow = await db.listIdeas({ states: ['pooled'] });
  const passed = passedMoments(pooledNow, today);
  // Archive in the hub's pool reaches the engine: an archived idea is cut (the hub also cuts it at the click).
  const archivedIdeas = new Set(moves.archived);
  const pulled = pooledNow.filter((r) => archivedIdeas.has(r.id) && !passed.includes(r));
  const upkeepRanks = [
    ...passed.map((r) => ({ id: r.id, rank: null, rankWhy: `moment passed (${r.momentUntil})`, state: 'expired' as const })),
    ...pulled.map((r) => ({ id: r.id, rank: null, rankWhy: 'archived in the hub', state: 'cut' as const })),
  ];
  if (upkeepRanks.length) await db.applyRanking(upkeepRanks);
  // Approved posts fill the open slots (a full stock makes nothing, but the slots still fill).
  let booked = 0;
  try {
    booked = await db.fillSlots(now);
  } catch (e) {
    warnings.push(`Slot fill: ${errorText(e)}`);
  }
  const stock = (await db.listStock(today)).length;
  const count = nightMakeCount(stock, settings);
  const extra = { archived, booked, stock, count };
  log(`${today}: ${archived.length} posts past their moment archived, ${passed.length} ideas expired, ${pulled.length} archived ideas cut, ${booked} approved posts booked; stock ${stock} of ${settings.stockTarget}, make ${count}`);

  // 2 trend + cards, every night
  try {
    reserve(tally, cap, TREND_ESTIMATE_USD, 'trend step');
    const t = await engine.trend({ now, runId: o.runId ?? `night-${today}`, capUsd: Math.min(TREND_CAP_USD, cap - tally.costUsd), dataDir: o.dataDir, log });
    tally.costUsd += t.costUsd;
    warnings.push(...t.warnings);
    if (o.runId && t.costUsd > 0) await db.recordCosts([{ runId: o.runId, vendor: 'anthropic', stage: 'trend', usd: t.costUsd }]).catch(() => undefined);
  } catch (e) {
    if (e instanceof CapStop) return record(result(e.message, null, extra));
    warnings.push(`Trend step: ${errorText(e)}`);
  }

  if (count === 0) return record(result(`the stock is full (${stock} of ${settings.stockTarget})`, null, extra));

  // 3 ideas
  const store = await db.loadTrendStore();
  const archive = await db.readCardArchive();
  const left: ArchivedCard[] = [];
  upkeepCards(store, now, left);
  try {
    reserve(tally, cap, IDEAS_ESTIMATE_USD, 'idea step');
  } catch (e) {
    await saveStore(db, store, left);
    return record(result((e as Error).message, null, extra));
  }
  let stopReason: string | null = null;
  try {
    const fresh = await brainstormIdeas({ create, engine, store, archive, night: today, now, seed: null, tally, capUsd: cap, rootDir, warnings });
    if (fresh.length) await db.insertIdeas(fresh.map((idea) => ({ idea, night: today, seedId: null, rank: null, state: 'pooled', momentUntil: idea.momentUntil ?? null })));
    const pooled = await db.listIdeas({ states: ['pooled'] });
    if (!pooled.length) return record(result('no ideas in the pool', null, extra));
    const { shown, rowOf } = showIdeas(pooled);
    const pillars = await pillarsFor(engine.sources, store, now, warnings);
    const critic = await rankIdeas({ create, ideas: shown, pillars, tally, capUsd: cap, warnings });
    if (!critic) return record(result('the critic failed, so nothing was ranked', null, extra));
    const pinned = moves.pinned.filter((id) => !archivedIdeas.has(id));
    const ranks = rankPool(critic, rowOf, settings.ideaPoolSize, new Set(pinned));
    await db.applyRanking(ranks);
    const order = makeOrder(ranks, pinned, new Set(pooled.map((r) => r.id)));
    const byRow = new Map(pooled.map((r) => [r.id, r]));
    const shownOf = new Map([...rowOf.entries()].map(([shownId, rowId]) => [rowId, shown.find((i) => i.id === shownId)!]));
    log(`ideas: ${fresh.length} new, ${pooled.length} ranked, ${ranks.filter((r) => r.state === 'cut').length} cut, ${ranks.filter((r) => r.state === 'expired').length} past the pool`);

    // 4 make
    const pictures = engine.pictures({ create, tally, capUsd: cap });
    let architectSystem: string | null = null;
    for (const r of order) {
      if (made.length >= count) break;
      if (!(await db.moveIdeaState(r.id, ['pooled'], 'making'))) continue;
      try {
        architectSystem ??= await engine.architectSystem();
        const one = await makeOne({
          db, engine, create, tally, capUsd: cap, dataDir: o.dataDir, rootDir, now, night: today,
          idea: shownOf.get(r.id)!, ideaRowId: r.id, seed: null, source: 'night',
          store, archive, left, architectSystem, pictures, runId: o.runId ?? null, log,
        });
        await db.updateIdea(r.id, { state: 'made', postId: one.postId, rank: null });
        made.push(one.postId);
      } catch (e) {
        if (e instanceof CapStop || e instanceof SpendCapError) {
          await db.updateIdea(r.id, { state: 'pooled' });
          stopReason = e.message;
          break;
        }
        const error = errorText(e);
        await db.updateIdea(r.id, { state: 'failed', rank: null, rankWhy: `${byRow.get(r.id)?.rankWhy ?? ''} · failed: ${error}`.slice(0, 1000) });
        failures.push({ ideaId: r.id, error });
        log(`idea ${r.id} failed (${e instanceof MakeFailure ? e.step : 'make'}): ${error}`);
      }
    }
  } catch (e) {
    if (!(e instanceof SpendCapError)) throw e;
    stopReason = e.message;
  } finally {
    await saveStore(db, store, left);
  }
  const why = stopReason ?? (failures.length ? `every idea tried failed (${failures.length})` : 'no ranked idea could be made');
  return record(result(why, stopReason, extra));
}
