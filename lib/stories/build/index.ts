/**
 * Build one requested set end to end (plan §4): watch check (plan §9) →
 * the series' open ideas from stories.pool (refreshed first if the pool has
 * no refresh for the day; each series from the intake or today's sources per
 * the consumer switch, the intake topped up first when it is stale) → series builder (M3, M6, M7) → save → render
 * stage (M2) → the ideas it used are marked used in the pool. The worker calls
 * this for each set it claims. A click on Generate (or an auto series) is the
 * approval boundary for these live calls (rule 0.1).
 */
import type { JevTransport } from '@/lib/reels/jev/runner';
import type { StoriesDb } from '@/lib/stories/db';
import type { Series } from '@/lib/stories/render/types';
import { createStoriesJev } from '@/lib/stories/jev';
import type { PhotoFinder } from '@/lib/stories/photos';
import type { Renderer } from '@/lib/stories/render/render';
import type { ReviewCall } from '@/lib/stories/render/review';
import { createIntakeJev } from '@/lib/intake/jev';
import { ensureIntakeFresh } from '@/lib/intake/run';
import { INTAKE_TOPUP_CAP_USD, type IntakeJev } from '@/lib/intake/types';
import { markPoolUsed, openPool, refreshPoolIfDue, servedTriviaKeys, type OpenPool, type PoolMeta, type PoolModes } from '@/lib/stories/pool';
import { anyIntake, storiesPoolReads, type ReadConsumerMode } from '@/lib/stories/pool-intake';
import { tonightMoves, type IdeaAdjustment } from '@/lib/social-hub/views/moves';
import type { NightQueue } from '@/lib/social-hub/queue';
import { ringForNight, ringRule, type RingEntry } from '@/lib/social-hub/ring';
import { nyDateOf } from '@/lib/social-hub/time';
import { finishNightPlacements } from '@/lib/social-hub/queue-store';
import { storyKey } from '@/lib/stories/sources/reels';
import { runRenderStage, type RenderClips } from '@/lib/stories/render-stage';
import { failSet, getSet, markSkipped, moveMadeSet, recordCost, saveBuild, type StorySet } from '@/lib/stories/repository';
import { loadSettings, seriesTypeSettings } from '@/lib/stories/settings';
import { verticalOfSeries } from '@/lib/social-hub/story-types';
import type { StoriesStorage } from '@/lib/stories/storage';
import type { WriterCreate } from '@/lib/stories/writer';

import { capSpendUsd, type BuildDeps, type BuildResult } from './common';
import { buildAiTrivia } from './ai-trivia';
import { buildMorningDownload } from './morning-download';
import { buildRealOrAi } from './real-or-ai';
import { madeCandidates, madeSetsCompete, madeWinner, newSetPinned, newSetScore, type MadeSet } from './made-ring';

export type SetBuilderDeps = {
  db: StoriesDb;
  sourceDb: StoriesDb;
  jevTransport: JevTransport;
  write: WriterCreate;
  /** AI Trivia's opponent (AT-74/75): GPT-5 nano, then Llama 3.1 8B on fal, then on Hugging Face (opponent.ts). Absent: no opponent. */
  opponent?: import('@/lib/stories/trivia/opponent').OpponentClient;
  /** The old Stories photo finder: only the retired Free vs. Paid builder used it. Absent (the worker): no finder photos. */
  photos?: PhotoFinder;
  renderer: Renderer;
  /** AI Trivia's video renderer (lib/stories/trivia/render); tests stub it. Default: renderTriviaClips. */
  triviaRender?: RenderClips;
  review: ReviewCall;
  storage: StoriesStorage;
  now?: () => Date;
  log?: (line: string) => void;
  /** The central intake (consumer switch): the posted check's Jev, the freshness top-up, the mode read. Tests stub them. */
  intake?: {
    jev?: () => IntakeJev;
    /** ensureIntakeFresh (never throws): run before the pool is read when any series is on the intake. */
    ensureFresh?: () => Promise<unknown>;
    readMode?: ReadConsumerMode;
  };
  /** Tests swap a series builder for a stub. */
  builders?: Partial<Record<Series, (d: BuildDeps) => Promise<BuildResult>>>;
  /** Morning Download's video finder for one set (MD-LFD D16–D19, lib/stories/video.ts). Absent: photos only. */
  video?: (setId: string) => Promise<import('@/lib/stories/video').StoryVideoDeps | null>;
  /** Morning Download's news chain clients (shortlist, rerank, photos, writer). Absent: Morning Download skips. */
  news?: import('./common').NewsChainDeps;
};

export type SetBuildOutcome = { status: 'ready' | 'skipped' | 'failed'; detail: string; flagged?: boolean };

/** Build a set the worker has claimed (status `building`). */
export async function buildSet(deps: SetBuilderDeps, setId: string): Promise<SetBuildOutcome> {
  const got = await getSet(deps.db, setId);
  if (!got) throw new Error(`no set ${setId}`);
  const now = deps.now?.() ?? new Date();
  const settings = await loadSettings(deps.db);
  // The daily cap is the set's type's (SS-1); it counts against the day the set posts for a type made ahead
  // (Bald-Eagle D4), the run day otherwise.
  const cap = seriesTypeSettings(settings, got.set.series).dailyCapUsd;
  const today = await capSpendUsd(deps.db, got.set.series, got.set.ny_date, now);
  if (today >= cap) {
    // The new set cannot be made, so it does not hold the seat: an eligible made set takes the day (R2, R3).
    const won = await madeSetTakesDay(deps, got.set, undefined, now);
    if (won) return { status: 'skipped', detail: `daily cap reached; made set ${won.id} took the slot` };
    await markSkipped(deps.db, setId, `daily cap reached ($${today.toFixed(2)} of $${cap})`);
    return { status: 'skipped', detail: 'daily cap reached' };
  }
  const photoUsdBefore = deps.photos?.usd ?? 0;
  try {
    const series = got.set.series;
    const poolReadAt = new Date();
    const { pool, modes } = await seriesPool(deps, series, now);
    // The made-set ring (R3): before the night makes an evergreen set, the made sets compete with it; a made winner moves
    // onto this day and slot, and this set is skipped (nothing is built or spent).
    if (got.set.trigger === 'auto' && madeSetsCompete(series)) {
      const served = series === 'ai_trivia' ? await servedTriviaKeys(deps.db).catch(() => new Set<string>()) : new Set<string>();
      const won = await madeSetTakesDay(deps, got.set, newSetScore(series, pool, served), now, newSetPinned(series, pool, served));
      if (won) return { status: 'skipped', detail: `made set ${won.id} took the slot` };
    }
    const jev = createStoriesJev(deps.jevTransport, deps.db);
    const order = ORDER_OF[series];
    const onIntake = order ? modes?.[order] === 'intake' : false;
    const video = series === 'morning_download' && deps.video ? await deps.video(setId).catch((err) => (deps.log?.(`video: off for this set: ${err instanceof Error ? err.message : String(err)}`), null)) : null;
    const bd: BuildDeps = { db: deps.db, sourceDb: deps.sourceDb, jev, write: deps.write, ...(deps.opponent ? { opponent: deps.opponent } : {}), ...(deps.photos ? { photos: deps.photos } : {}), settings, now, setId, nyDate: got.set.ny_date, pool, ...(onIntake ? { intake: true } : {}), ...(video ? { video } : {}), ...(series === 'morning_download' && deps.news ? { news: deps.news } : {}) };
    const builder = deps.builders?.[series] ?? BUILDERS[series];
    if (!builder) {
      await markSkipped(deps.db, setId, `${series} is retired: no new sets are built`);
      return { status: 'skipped', detail: `${series} is retired` };
    }
    const result = await builder(bd).finally(async () => {
      // The video finder's spend (Haiku, Jev, Serper) counts whether or not the build posts.
      const spent = video?.spent();
      const lines = spent ? ([['anthropic', spent.anthropic], ['jev', spent.jev], ['web_search', spent.search]] as const) : [];
      for (const [vendor, usd] of lines) if (usd > 0) await recordCost(deps.db, { setId, vendor, component: 'md-video-finder', usd }).catch(() => {});
    });
    if (!result.ok) {
      await deps.db.query(`UPDATE stories.sets SET payload = payload || $2::jsonb WHERE id = $1`, [setId, JSON.stringify({ candidates: result.candidates.length })]);
      await markSkipped(deps.db, setId, result.skip);
      return { status: 'skipped', detail: result.skip };
    }
    await saveBuild(deps.db, setId, { payload: { ...result.payload, historyKeys: result.historyKeys }, frames: result.frames, candidates: result.candidates });
    if (pool) {
      const used = result.historyKeys;
      await markPoolUsed(deps.db, series, used, now).catch((err) => deps.log?.(`pool: could not mark used: ${err instanceof Error ? err.message : String(err)}`));
      // The series' set is built from the pool: hand placements for this series (under its type, SS-1) are used up and its ideas compete by score again.
      await finishNightPlacements((text, params) => deps.db.query(text, params as never) as never, verticalOfSeries(series), `stories:pool:${series}:`, poolReadAt);
    }
    const photoUsd = (deps.photos?.usd ?? 0) - photoUsdBefore;
    if (photoUsd > 0) await recordCost(deps.db, { setId, vendor: 'jev', component: 'photo-finder', usd: photoUsd });
    const r = await runRenderStage({ db: deps.db, storage: deps.storage, renderer: deps.renderer, review: deps.review, setId, ...(deps.triviaRender ? { triviaRender: deps.triviaRender } : {}) });
    return { status: 'ready', detail: r.log.join('; '), flagged: r.flagged };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await failSet(deps.db, setId, message).catch(() => {});
    return { status: 'failed', detail: message };
  }
}

/**
 * The made-set ring for a night set (R3): an auto set of an evergreen series only. The winner between the eligible made
 * sets and the new set (`newScore`; undefined when the new set cannot be made) is decided by madeWinner; a made winner
 * moves onto the set's day and slot and the set is skipped, in one transaction (the slot key never holds both). Any
 * failure leaves the night as it was (the set builds as usual). Returns the made set that took the day, or null.
 */
async function madeSetTakesDay(deps: SetBuilderDeps, set: StorySet, newScore: number | null | undefined, now: Date, newPinned = false): Promise<MadeSet | null> {
  if (set.trigger !== 'auto' || !madeSetsCompete(set.series)) return null;
  try {
    const made = await madeCandidates(deps.db, set.series, nyDateOf(now)!, now);
    const won = madeWinner(set.series, set.ny_date, made, newScore, newPinned);
    if (!won) return null;
    await deps.db.transaction(async (tx) => {
      await markSkipped(tx, set.id, `the ring gave this slot to made set ${won.id} (made for ${won.nyDate})`);
      await moveMadeSet(tx, won.id, { nyDate: set.ny_date, slotMinute: set.slot_minute, fromSlotMinute: won.slotMinute, ...(won.status === 'ready' ? { unapprovedPasses: won.passes } : {}) });
    });
    const slot = set.slot_minute == null ? '' : `@${set.slot_minute}`;
    const beat = newScore === undefined ? 'cannot be made' : String(newScore ?? 'none');
    deps.log?.(`made-set ring: ${set.series} ${set.ny_date}${slot}: made set ${won.id} (${won.status}, score ${won.score ?? 'none'}) beat the new set (${beat}); moved from ${won.nyDate}`);
    return won;
  } catch (err) {
    deps.log?.(`made-set ring: ${err instanceof Error ? err.message : String(err)}; the night's set goes on`);
    return null;
  }
}

/**
 * The intake order each series reads into its pool, when it reads one. AI Trivia's pool is its own writer's;
 * Free vs. Paid is retired (SS-1).
 */
const ORDER_OF: Partial<Record<Series, keyof PoolModes>> = { morning_download: 'md' };

/**
 * The live builders. Guess the Number (AT-14) and Free vs. Paid (replaced by Real or AI?) are retired: they have
 * none, so a set still requested for them is skipped.
 */
const BUILDERS: Partial<Record<Series, (d: BuildDeps) => Promise<BuildResult>>> = { morning_download: buildMorningDownload, ai_trivia: buildAiTrivia, real_or_ai: buildRealOrAi };

/**
 * The pool's reads for a build or the worker's refresh: each series from the intake or today's sources (consumer
 * switch). The posted check's Jev is the intake's own (its cost bucket), made only when a qualified story needs it.
 */
export function buildPoolReads(deps: Pick<SetBuilderDeps, 'sourceDb' | 'jevTransport' | 'intake'>, now: Date) {
  const jev = deps.intake?.jev ?? (() => createIntakeJev(deps.jevTransport, deps.sourceDb, null, INTAKE_TOPUP_CAP_USD));
  return storiesPoolReads(deps.sourceDb, now, { readMode: deps.intake?.readMode, intake: { jev } });
}

/**
 * The series' open ideas. The pool refreshes first when it has no refresh for
 * the day (a Generate before the 3:00 AM pass), or when an intake or carousel
 * run started since it last read. Before that, a series on the intake gets
 * ensureIntakeFresh (a top-up when the last run is over 180 minutes old). Null
 * pool when stories.pool cannot be read (schema not applied yet): the build
 * reads its sources directly.
 */
async function seriesPool(deps: SetBuilderDeps, series: Series, now: Date): Promise<{ pool: OpenPool | null; modes: PoolModes | null }> {
  let modes: PoolModes | null = null;
  try {
    const reads = buildPoolReads(deps, now);
    modes = await reads.modes();
    if (anyIntake(modes)) {
      const fresh = await (deps.intake?.ensureFresh ?? (() => ensureIntakeFresh(deps.sourceDb)))().catch((err: unknown) => ({ ran: false, reason: err instanceof Error ? err.message : String(err) }));
      deps.log?.(`intake: ${JSON.stringify(fresh)}`);
    }
    const r = await refreshPoolIfDue(deps.db, () => reads, now);
    if (r) deps.log?.(`pool: refreshed before build (${r.upserted} in, ${r.dropped} dropped${r.errors.length ? `; ${r.errors.join('; ')}` : ''}${r.intake ? `; sources ${JSON.stringify(r.intake)}` : ''})`);
    return { pool: await inQueueOrder(deps.db, series, await openPool(deps.db, series), nyDateOf(now) ?? undefined), modes };
  } catch (err) {
    deps.log?.(`pool: unavailable, reading sources directly: ${err instanceof Error ? err.message : String(err)}`);
    return { pool: null, modes };
  }
}

/**
 * The series' pool in the slot ring's order (planning/Social Hub/2026-11-28-slotting, S1/S4/S5; pool standard 2026-10-21):
 * its pins in the order pinned, archived ideas gone, a dragged idea at its key, the rest by the pool's score (ties: made
 * first, then the pool's own order). Every list the series builds from goes through it, AI Trivia's questions and Real
 * or AI?'s images included (they used to skip pins and drags). Stories pool rows are never made content (a made set is
 * a stories.sets row, not a pool entry), so `made` is false here; the pool's entry time is unknown (refreshed_at is
 * overwritten on each refresh, plan "Known limit"), so Morning Download's 3-day freshness stays the pool's own stale
 * drop (FRESH_MS, S11). The series' own final pick runs after this (contract rule 5). A failed read of the moves leaves
 * the pool as it was.
 */
export async function inQueueOrder(db: SetBuilderDeps['db'], series: string, pool: OpenPool, day: string = nyDateOf(new Date())!): Promise<OpenPool> {
  if (!pool.meta) return pool;
  const prefix = `stories:pool:${series}:`;
  const vertical = verticalOfSeries(series);
  type Row = { idea_id: string; kind: IdeaAdjustment['kind']; sort_key: number | string | null; skip_reason: string | null; created_at: string };
  let rows: Row[];
  try {
    rows = (await db.query<Row>(
      `SELECT idea_id, kind, sort_key, skip_reason, created_at::text AS created_at FROM social_hub.idea_adjustments
        WHERE vertical = $2 AND idea_id LIKE $1 AND consumed_at IS NULL ORDER BY created_at, id`,
      [`${prefix}%`, vertical],
    )).rows;
  } catch {
    return pool;
  }
  const night = tonightMoves(
    rows.map((r) => ({ id: r.idea_id, vertical, ideaId: r.idea_id.slice(prefix.length), nyDate: '', kind: r.kind, createdAt: r.created_at, sortKey: r.sort_key == null ? null : Number(r.sort_key), skipReason: r.skip_reason })),
    vertical,
  );
  const ids: NightQueue = { pins: night.pins.map((p) => p.ideaId), placed: new Map(night.placed), archived: new Set(night.archived), demoted: new Set(night.demoted) };
  const rule = ringRule(vertical);
  // Each list and its meta move together, so meta stays parallel to its list (the made-set ring scores from it).
  const reorder = <T,>(list: readonly T[] | undefined, meta: readonly PoolMeta[] | undefined): { list: T[]; meta: PoolMeta[] | undefined } | undefined => {
    if (!list) return undefined;
    if (!meta || meta.length !== list.length) return { list: [...list], meta: meta ? [...meta] : meta };
    const ordered = ringForNight(list.map((x, i) => ({ x, ...meta[i]! })), (e): RingEntry => ({ id: e.key, score: e.score, made: false, enteredAt: null }), ids, rule, day);
    return { list: ordered.map((e) => e.x), meta: ordered.map((e) => ({ key: e.key, score: e.score })) };
  };
  const stories = reorder(pool.stories, pool.meta.stories)!;
  const leads = reorder(pool.leads, pool.meta.leads)!;
  const trivia = reorder(pool.trivia, pool.meta.trivia);
  const roa = reorder(pool.roa, pool.meta.roa);
  return {
    ...pool,
    stories: stories.list,
    leads: leads.list,
    ...(trivia ? { trivia: trivia.list } : {}),
    ...(roa ? { roa: roa.list } : {}),
    meta: {
      stories: stories.meta ?? pool.meta.stories,
      leads: leads.meta ?? pool.meta.leads,
      ...(trivia?.meta ? { trivia: trivia.meta } : pool.meta.trivia ? { trivia: pool.meta.trivia } : {}),
      ...(roa?.meta ? { roa: roa.meta } : pool.meta.roa ? { roa: pool.meta.roa } : {}),
    },
    // The series' pins in pin order (R4, R6): builders that reorder after the ring keep these ahead.
    pins: [...ids.pins],
  };
}
