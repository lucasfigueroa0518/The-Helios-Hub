/**
 * Wild Card · Trend & Strategy node: one full run, stage by stage, with a checkpoint per stage in
 * `.wild-card/runs/<runId>/` so a run resumes where it stopped and every pick can be traced.
 *
 *   collect → rules → score → durations → media + comments → judge (Jev, Haiku) → rank
 *   → pool (upkeep, admission) + interpret (cards for admitted posts only) → ideate → report.html
 *   (+ compare.html when both judges ran)
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_trend.ts --stub                      offline: fake posts, canned models
 *   npx tsx scripts/wild_card_trend.ts --until top --sc-credits 150 pull + media only (no model calls)
 *   npx tsx scripts/wild_card_trend.ts --run <id> --cap-usd 2        resume <id> through the model stages
 *
 * Spend guards: ScrapeCreators spends only up to --sc-credits (0 = watchlist only, no comments).
 * Model stages refuse to start without --cap-usd; the cap covers Jev + Haiku + interpret together
 * and every call is refused once the tally reaches it. The ideator (planning/Wild Card/ideator.md)
 * runs on the card pool in `--store`; a stub run keeps its own store in its run folder. CLAUDE.md Rule 1: a live model run needs
 * Lucas's go-ahead at the quoted price. Automated tests never run this script live.
 *
 * --db (the server's night, lib/wild-card/hub/trend-step.ts): the store is the wild_card tables
 * (lib/wild-card/db/store.ts) instead of a file. The run works on a copy of them in its run folder
 * (pools.json + card-archive.jsonl, so every stage runs unchanged), which is written back to the
 * tables when the run ends, stopped or not; run folders go under --data-dir (WILD_CARD_DATA_DIR,
 * default .wild-card). spend.json in the run folder holds what the run spent on models. Without --db
 * nothing changes: the laptop file store, .wild-card/runs.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadEnvConfig } from '@next/env';

import { liveIdeatorSources } from '@/lib/wild-card/ideator/hub-live';
import { ideate, IDEATOR_ESTIMATE_USD, ideateSkipReason, rejudgeCards, REJUDGE_ESTIMATE_USD, upkeepPool } from '@/lib/wild-card/ideator/night';
import { admitCards, appendArchive, archivePath, newPoolCard, planAdmission, readArchive } from '@/lib/wild-card/ideator/pool';
import { renderIdeatorSection, renderPoolSection } from '@/lib/wild-card/ideator/report';
import { stubIdeatorCreate, stubIdeatorSources } from '@/lib/wild-card/ideator/stub';
import { BRIEF_MODEL_DEFAULT, IDEATOR_MODEL_DEFAULT, WEB_SEARCHES_PER_NIGHT, type AdmissionPlan, type ArchivedCard, type IdeatorNight } from '@/lib/wild-card/ideator/types';
import { liveCreate } from '@/lib/wild-card/live-client';

import { collect, completeCarousel, dedupePosts } from '@/lib/wild-card/trend/collect';
import { writeComparePage } from '@/lib/wild-card/trend/compare';
import { buildFactSheet } from '@/lib/wild-card/trend/facts';
import {
  buildInterpretSystem,
  INTERPRET_MODEL_DEFAULT,
  interpretPost,
  loadInterpretSpec,
  parseCardRules,
} from '@/lib/wild-card/trend/interpret';
import { createLiveTrendJevAsk, judgeWithJev, type TrendJevAsk } from '@/lib/wild-card/trend/judge/jev';
import { HAIKU_JUDGE_MODEL, judgeWithHaiku } from '@/lib/wild-card/trend/judge/haiku';
import type { JudgeInput, TopComment } from '@/lib/wild-card/trend/judge/post';
import { buildJudgePrefix, whatWeWantCard } from '@/lib/wild-card/trend/judge/prefix';
import { judgeQuestions, QUESTION_SET_VERSION, type JudgeQuestion } from '@/lib/wild-card/trend/judge/questions';
import { createSpendTally, SpendCapError, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';
import { durationProbe, savePostImages, type MediaOptions } from '@/lib/wild-card/trend/media';
import { rankJudgements, type RankResult } from '@/lib/wild-card/trend/rank';
import { writeRunReport, type StageCount } from '@/lib/wild-card/trend/report';
import { applyRules, walkDurations } from '@/lib/wild-card/trend/rules';
import { rankForCut, scoreAll, type BaselineEntry } from '@/lib/wild-card/trend/score';
import { createMetaClient } from '@/lib/wild-card/trend/sources/meta';
import { createScClient, type ScClient } from '@/lib/wild-card/trend/sources/scrapecreators';
import { loadStore, markSeen, rememberWaiting, saveStore, type TrendStore } from '@/lib/wild-card/trend/store';
import { stubCollect, stubComments, stubCreate, stubJevAsk } from '@/lib/wild-card/trend/stub';
import type {
  FactSheet,
  Format,
  InterpretCard,
  JudgeName,
  Judgement,
  Post,
  PostImages,
  Rejection,
  RunCost,
  Scored,
} from '@/lib/wild-card/trend/types';
import { LOVE_PAGES } from '@/lib/wild-card/trend/watchlist';

const STAGES = ['collect', 'top', 'judge', 'rank', 'interpret', 'ideate', 'report'] as const;
type Stage = (typeof STAGES)[number];

const { values: args } = parseArgs({
  options: {
    run: { type: 'string' },
    stub: { type: 'boolean', default: false },
    until: { type: 'string', default: 'report' },
    redo: { type: 'string' },
    /** Re-judge only the posts a judge failed on, merging into its checkpoint. */
    'retry-failed': { type: 'boolean', default: false },
    judges: { type: 'string', default: 'haiku' },
    decider: { type: 'string', default: 'haiku' },
    top: { type: 'string', default: '50' },
    picks: { type: 'string', default: '15' },
    'sc-credits': { type: 'string', default: '0' },
    'meta-calls': { type: 'string', default: '150' },
    comments: { type: 'boolean', default: true },
    'cap-usd': { type: 'string', default: '0' },
    'interpret-model': { type: 'string', default: INTERPRET_MODEL_DEFAULT },
    effort: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    store: { type: 'string' },
    /** Reuse the watchlist posts another run already pulled (when Meta's hourly limit is spent). */
    'watchlist-from': { type: 'string' },
    /** The ideator's web search budget for the night. */
    searches: { type: 'string', default: String(WEB_SEARCHES_PER_NIGHT) },
    'ideator-model': { type: 'string', default: IDEATOR_MODEL_DEFAULT },
    'brief-model': { type: 'string', default: BRIEF_MODEL_DEFAULT },
    /** Read and write the store through the wild_card tables (the server's night). */
    db: { type: 'boolean', default: false },
    /** With --db: where run folders go (default WILD_CARD_DATA_DIR, else .wild-card). */
    'data-dir': { type: 'string' },
  },
});

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

const stub = args.stub;
const runId = args.run ?? `${stub ? 'stub-' : ''}${new Date().toISOString().slice(0, 16).replace(/[:]/g, '')}`;
const useDb = args.db;
if (useDb && stub) throw new Error('--db never runs with --stub: a stub run never touches the real store');
if (useDb && args.store) throw new Error('--db reads the store from the database; leave --store out');
const dataDir = path.resolve(args['data-dir'] ?? (process.env.WILD_CARD_DATA_DIR?.trim() || '.wild-card'));
const runDir = useDb ? path.join(dataDir, 'runs', runId) : path.resolve('.wild-card', 'runs', runId);
const until = args.until as Stage;
if (!STAGES.includes(until)) throw new Error(`--until must be one of ${STAGES.join(', ')}`);
const redoFrom = args.redo as Stage | undefined;
const judges = args.judges.split(',').map((s) => s.trim()).filter(Boolean) as JudgeName[];
const decider = args.decider as JudgeName;
if (!judges.includes(decider)) throw new Error(`--decider ${decider} must be one of --judges`);
const TOP = Number(args.top);
const PICKS = Number(args.picks);
const SC_CREDITS = stub ? 0 : Number(args['sc-credits']);
const CAP_USD = stub ? 1e9 : Number(args['cap-usd']);
const CONCURRENCY = Number(args.concurrency);
const effort = args.effort as 'low' | 'medium' | 'high' | undefined;
// With --db the run works on a copy of the tables in its run folder (mirrorIn / mirrorOut below).
const storePath = args.store ?? (stub || useDb ? path.join(runDir, 'pools.json') : path.resolve('.wild-card', 'pools.json'));
// A stub run writes canned cards: it never touches the real store.
if (stub && path.resolve(storePath) === path.resolve('.wild-card', 'pools.json')) {
  throw new Error('a stub run never writes the real store (.wild-card/pools.json); leave --store out or point it at a stub run');
}
const SEARCHES = Number(args.searches);
if (!Number.isInteger(SEARCHES) || SEARCHES < 0) throw new Error('--searches must be a whole number, 0 or more');

const log = (msg: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

// ---------- checkpoints ----------

const cp = (name: string) => path.join(runDir, `${name}.json`);
const shouldRun = (stage: Stage, file: string) =>
  !existsSync(file) || (redoFrom !== undefined && STAGES.indexOf(stage) >= STAGES.indexOf(redoFrom));
async function save(name: string, data: unknown): Promise<void> {
  await writeFile(cp(name), JSON.stringify(data, null, 2));
}
async function load<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(cp(name), 'utf8')) as T;
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// ---------- stage shapes ----------

interface CollectOut {
  nowIso: string;
  night: string;
  candidates: Post[];
  baselines: Record<string, BaselineEntry[]>;
  failures: { source: string; lane: string; reason: string; detail: string }[];
  stats: { fetched: number; unique: number; scCredits: number; metaCalls: number; byLane?: Record<string, number> };
}

interface TopOut {
  posts: Post[];
  scored: Scored[];
  facts: FactSheet[];
  images: PostImages[];
  comments: Record<string, TopComment[]>;
  rejections: Rejection[];
  stageCounts: StageCount[];
  scCredits: number;
  metaCalls: number;
}

type Failure = { postId: string; stage: string; error: string };
interface JudgeOut {
  judgements: Judgement[];
  failures: Failure[];
}
interface InterpretOut {
  cards: InterpretCard[];
  failures: Failure[];
  costUsd: number;
}
/** Tonight's pool changes, kept so a resumed run reports them without re-admitting. */
interface PoolNightOut {
  plan: AdmissionPlan;
  admitted: string[];
  left: ArchivedCard[];
  stale: string[];
}
interface IdeatorOut {
  night: IdeatorNight;
  used: ArchivedCard | null;
}

// ---------- live clients (built only when a live stage runs) ----------

let scClient: ScClient | null | undefined;
function sc(): ScClient | null {
  if (scClient !== undefined) return scClient;
  scClient = SC_CREDITS > 0 ? createScClient({ creditCap: SC_CREDITS, log }) : null;
  return scClient;
}
let metaClient: ReturnType<typeof createMetaClient> | undefined;
function meta() {
  metaClient ??= createMetaClient({ maxCalls: Number(args['meta-calls']), log });
  return metaClient;
}

/**
 * A paid stage runs only with a cap, and only when what is already spent plus the stage's own
 * estimate fits under it. The per-call check alone lets parallel calls run past the cap.
 */
function requireCap(stage: string, quote: string, estimateUsd: number, spentUsd: number): void {
  if (stub) return;
  if (!(CAP_USD > 0)) {
    throw new Error(`${stage} calls paid models (${quote}). Re-run with --cap-usd <approved dollars>; nothing was spent.`);
  }
  if (spentUsd + estimateUsd > CAP_USD) {
    throw new Error(`${stage} (${quote}) would take spend to about $${(spentUsd + estimateUsd).toFixed(2)}, over the $${CAP_USD.toFixed(2)} cap; nothing more was spent.`);
  }
  log(`${stage}: ${quote}; cap $${CAP_USD.toFixed(2)} across all model calls`);
}

// ---------- stages ----------

async function stageCollect(): Promise<CollectOut> {
  const now = new Date();
  if (stub) {
    const { candidates, baselines } = await stubCollect(runDir, now);
    return {
      nowIso: now.toISOString(),
      night: now.toISOString().slice(0, 10),
      candidates,
      baselines,
      failures: [],
      stats: { fetched: candidates.length, unique: candidates.length, scCredits: 0, metaCalls: 0 },
    };
  }
  const from = args['watchlist-from'];
  if (from) {
    // Watchlist from an earlier pull (same night), search lanes fresh. Meta is not called at all,
    // so search owners get no follower lookups and score against their lane on raw engagement.
    const prev = JSON.parse(readFileSync(path.resolve('.wild-card', 'runs', from, 'collect.json'), 'utf8')) as CollectOut;
    const watch = prev.candidates.filter((p) => p.source === 'watchlist');
    const res = await collect({ storePath, now, meta: null, sc: sc(), log });
    const candidates = dedupePosts([...watch, ...res.candidates]);
    log(`collect: ${watch.length} watchlist posts from ${from} + ${res.stats.fetched} from search (${res.stats.scCredits} credits) → ${candidates.length} candidates`);
    return {
      nowIso: now.toISOString(),
      night: res.night,
      candidates,
      baselines: { ...prev.baselines, ...res.baselines },
      failures: [...prev.failures, ...res.failures],
      stats: {
        fetched: prev.stats.fetched + res.stats.fetched,
        unique: candidates.length,
        scCredits: res.stats.scCredits,
        metaCalls: prev.stats.metaCalls,
        byLane: { ...prev.stats.byLane, ...res.stats.byLane },
      },
    };
  }
  const res = await collect({ storePath, now, meta: meta(), sc: sc(), log });
  log(`collect: ${res.stats.fetched} fetched, ${res.candidates.length} new candidates, ${res.stats.scCredits} credits, ${res.stats.metaCalls} Meta calls`);
  return {
    nowIso: now.toISOString(),
    night: res.night,
    candidates: res.candidates,
    baselines: res.baselines,
    failures: res.failures,
    stats: res.stats,
  };
}

async function stageTop(c: CollectOut): Promise<TopOut> {
  const now = new Date(c.nowIso);
  const metaBefore = metaClient?.calls() ?? 0;
  const scBefore = scClient?.spent() ?? 0;
  const rejections: Rejection[] = [];
  const store: TrendStore = await loadStore(storePath);
  const counts: StageCount[] = [
    { stage: 'fetched', count: c.stats.fetched },
    { stage: 'new candidates', count: c.candidates.length },
  ];

  const rules = applyRules(c.candidates, now);
  rejections.push(...rules.rejected);
  rememberWaiting(store, rules.waiting, now);
  counts.push({ stage: 'passed free rules', count: rules.passed.length }, { stage: 'waiting (under 24 h)', count: rules.waiting.length });

  const scored = scoreAll(rules.passed, c.baselines, { now, lovePages: LOVE_PAGES });
  for (const s of scored) {
    if (!s.aboveMedian) rejections.push({ postId: s.postId, stage: 'score', reason: 'below-lane-median', detail: `${s.timesUsual?.toFixed(2) ?? '?'}× usual` });
  }
  const cut = rankForCut(scored);
  counts.push({ stage: 'above lane median', count: cut.length });
  const byId = new Map(rules.passed.map((p) => [p.id, p]));
  const scoredById = new Map(scored.map((s) => [s.postId, s]));

  const mediaOpts: MediaOptions = { runDir, log };
  const walk = await walkDurations(
    cut.map((s) => byId.get(s.postId)!),
    durationProbe(mediaOpts),
    { need: TOP + 10, log },
  );
  rejections.push(...walk.rejected);
  log(`durations: ${walk.passed.length} passed, ${walk.rejected.length} out, ${walk.probed} read from files`);

  const posts: Post[] = [];
  const images: PostImages[] = [];
  for (const candidate of walk.passed) {
    if (posts.length >= TOP) break;
    try {
      const full = stub ? candidate : await completeCarousel(candidate, { meta: args['watchlist-from'] ? null : meta(), sc: sc(), allowScPostInfo: true, log });
      const saved = await savePostImages(full, mediaOpts);
      if (!saved.images.files.length) {
        rejections.push({ postId: candidate.id, stage: 'media', reason: 'no-images', detail: saved.errors.join('; ') });
        continue;
      }
      posts.push(saved.post);
      images.push(saved.images);
    } catch (e) {
      rejections.push({ postId: candidate.id, stage: 'media', reason: 'media-failed', detail: (e as Error).message });
    }
  }
  counts.push({ stage: 'top posts with images', count: posts.length });

  const comments: Record<string, TopComment[]> = {};
  const client = sc();
  await mapLimit(posts, 2, async (p) => {
    if (stub) comments[p.id] = stubComments(p.id);
    else if (client && args.comments) {
      try {
        comments[p.id] = (await client.comments(p.permalink, { max: 20 })).map((x) => ({ text: x.text, likes: x.likes }));
      } catch (e) {
        log(`comments ${p.id}: ${(e as Error).message}`);
        comments[p.id] = [];
      }
    } else comments[p.id] = [];
  });

  const facts = posts.map((p) => buildFactSheet(p, scoredById.get(p.id)!, now));

  markSeen(store, c.candidates.filter((p) => !rules.waiting.includes(p)).map((p) => p.id), c.night);
  await saveStore(storePath, store);

  return {
    posts,
    scored,
    facts,
    images,
    comments,
    rejections,
    stageCounts: counts,
    scCredits: c.stats.scCredits + (client ? client.spent() - scBefore : 0),
    metaCalls: c.stats.metaCalls + (metaClient ? metaClient.calls() - metaBefore : 0),
  };
}

/** Expected spend per judged post, for the quote and the first-call check. */
const JUDGE_ESTIMATE_USD: Record<JudgeName, number> = { jev: 0.001, haiku: 0.003 };

const questionCache = new Map<Format, JudgeQuestion[]>();
const questionsFor = (format: Format) => {
  if (!questionCache.has(format)) questionCache.set(format, judgeQuestions({ format, weekCardTitles: [] }));
  return questionCache.get(format)!;
};

function inputs(t: TopOut): JudgeInput[] {
  return t.posts.map((post, i) => ({ post, facts: t.facts[i], images: t.images[i], comments: t.comments[post.id] ?? [] }));
}

/**
 * Jev's input limit: a post with 8–10 full-size slides runs past it (400 max_tokens_exceeded). Five
 * images is what a reel sends (its frames) and always fits, so a long carousel shows Jev its first
 * five slides. Haiku still sees every slide.
 */
const JEV_MAX_IMAGES = 5;

async function stageJudge(judge: JudgeName, t: TopOut, tally: SpendTally, only?: ReadonlySet<string>): Promise<JudgeOut> {
  const prefix = buildJudgePrefix();
  const failures: Failure[] = [];
  const judgements: Judgement[] = [];
  let stopped = false;
  const liveAsk: TrendJevAsk | null = judge === 'jev' && !stub ? createLiveTrendJevAsk() : null;
  const create: MessagesCreate | null = judge === 'haiku' ? (stub ? stubCreate() : liveCreate()) : null;

  const one = async (input: JudgeInput) => {
    if (stopped) return;
    const questions = questionsFor(input.post.format);
    try {
      const j =
        judge === 'jev'
          ? await judgeWithJev({ ...input, images: { ...input.images, files: input.images.files.slice(0, JEV_MAX_IMAGES) } }, { ask: liveAsk ?? stubJevAsk(questions, input.post.id), prefix, questions, tally, capUsd: CAP_USD, baseDir: runDir })
          : await judgeWithHaiku(input, { create: create!, prefix, questions, tally, capUsd: CAP_USD, baseDir: runDir });
      judgements.push(j);
    } catch (e) {
      if (e instanceof SpendCapError) stopped = true;
      failures.push({ postId: input.post.id, stage: `judge-${judge}`, error: (e as Error).message });
    }
  };

  const all = inputs(t).filter((i) => !only || only.has(i.post.id));
  // The first call runs alone: for Haiku it writes the cached prefix; for both it shows the real
  // per-post price before the rest go out. Far above the estimate (e.g. Jev billing per question)
  // stops the stage here.
  if (all.length) await one(all[0]);
  const first = judgements[0];
  if (first && !stub && first.costUsd > 5 * JUDGE_ESTIMATE_USD[judge]) {
    stopped = true;
    const error = `first call cost $${first.costUsd.toFixed(4)}, over 5x the $${JUDGE_ESTIMATE_USD[judge]} estimate; stopped before the rest`;
    failures.push({ postId: first.postId, stage: `judge-${judge}`, error });
    log(`judge ${judge}: STOPPED. ${error}`);
  }
  await mapLimit(all.slice(1), CONCURRENCY, one);
  const spent = judgements.reduce((s, j) => s + j.costUsd, 0);
  log(`judge ${judge}: ${judgements.length}/${all.length} answered, ${failures.length} failed, $${spent.toFixed(4)}`);
  return { judgements, failures };
}

/** Cards for the given posts (tonight's pool admissions), in that order. */
async function stageInterpret(t: TopOut, postIds: readonly string[], judged: JudgeOut, tally: SpendTally): Promise<InterpretOut> {
  const picked = postIds.map((postId) => ({ postId }));
  const system = buildInterpretSystem(parseCardRules(loadInterpretSpec()), whatWeWantCard());
  const create = stub ? stubCreate() : liveCreate();
  const byPost = new Map(inputs(t).map((i) => [i.post.id, i]));
  const judgementOf = new Map(judged.judgements.map((j) => [j.postId, j]));
  const cards: InterpretCard[] = [];
  const failures: Failure[] = [];
  let costUsd = 0;
  let stopped = false;

  const one = async (postId: string) => {
    if (stopped) return;
    const input = byPost.get(postId)!;
    try {
      const res = await interpretPost(
        { ...input, judgement: judgementOf.get(postId)! },
        { create, system, model: args['interpret-model'], effort, tally, capUsd: CAP_USD, baseDir: runDir },
      );
      if (res.ok) {
        cards.push(res.card);
        costUsd += res.card.costUsd;
      } else {
        costUsd += res.costUsd;
        failures.push({ postId, stage: 'interpret', error: res.errors.join('; ') });
      }
    } catch (e) {
      if (e instanceof SpendCapError) stopped = true;
      failures.push({ postId, stage: 'interpret', error: (e as Error).message });
    }
  };

  if (picked.length) await one(picked[0].postId);
  await mapLimit(picked.slice(1).map((r) => r.postId), CONCURRENCY, one);
  const order = new Map(picked.map((r, i) => [r.postId, i]));
  cards.sort((a, b) => (order.get(a.postId) ?? 0) - (order.get(b.postId) ?? 0));
  log(`interpret: ${cards.length}/${picked.length} cards, ${failures.length} failed, $${costUsd.toFixed(4)}`);
  return { cards, failures, costUsd };
}

// ---------- main ----------

// ---------- --db: the tables mirrored into the run folder ----------

type DbQ = import('@/lib/wild-card/db/types').Q;
let dbQ: DbQ | null = null;
let archivedAtStart = 0;

/** The tables → pools.json + card-archive.jsonl in the run folder (a resumed run starts from the tables again). */
async function mirrorIn(): Promise<void> {
  const { dbQuery } = await import('@/lib/db');
  const { loadTrendStore, readCardArchive } = await import('@/lib/wild-card/db/store');
  dbQ = (text, params) => dbQuery(text, params as unknown[]);
  await saveStore(storePath, await loadTrendStore(dbQ));
  const archive = await readCardArchive(dbQ);
  await writeFile(archivePath(storePath), archive.map((c) => `${JSON.stringify(c)}\n`).join(''));
  archivedAtStart = archive.length;
  log(`db: store loaded (${archive.length} archived cards)`);
}

/** The run folder's store → the tables, plus every card archived during the run. */
async function mirrorOut(): Promise<void> {
  if (!dbQ) return;
  const { saveTrendStore, appendCardArchive } = await import('@/lib/wild-card/db/store');
  const store = await loadStore(storePath);
  await saveTrendStore(dbQ, store);
  const archived = (await readArchive(archivePath(storePath))).slice(archivedAtStart);
  await appendCardArchive(dbQ, archived);
  log(`db: store saved (${store.cardPool.length} cards in the pool, ${archived.length} archived tonight)`);
}

const tally = createSpendTally();

async function main(): Promise<void> {
  await mkdir(runDir, { recursive: true });
  if (useDb) await mirrorIn();
  try {
    await stages();
  } finally {
    await writeFile(path.join(runDir, 'spend.json'), JSON.stringify({ costUsd: tally.costUsd }));
    if (useDb) {
      await mirrorOut();
      await (await import('@/lib/db')).closeDbPool();
    }
  }
}

async function stages(): Promise<void> {
  // A stub run's folder holds canned posts and cards; resuming it live would pay to judge them.
  const stubMarker = path.join(runDir, '.stub');
  if (stub) await writeFile(stubMarker, '');
  else if (runId.startsWith('stub-') || existsSync(stubMarker)) throw new Error(`run ${runId} is a stub run; resume it with --stub`);
  log(`run ${runId}${stub ? ' (stub: no network, canned models)' : ''}${useDb ? ' (store: database)' : ''} → ${path.relative(process.cwd(), runDir)}`);

  let c: CollectOut;
  if (shouldRun('collect', cp('collect'))) await save('collect', (c = await stageCollect()));
  else c = await load<CollectOut>('collect');
  if (until === 'collect') return;

  let t: TopOut;
  if (shouldRun('top', cp('top'))) await save('top', (t = await stageTop(c)));
  else t = await load<TopOut>('top');
  log(`top: ${t.posts.length} posts ready for the judges; ${t.scCredits} SC credits, ${t.metaCalls} Meta calls so far`);
  if (until === 'top') return;

  const judged: Partial<Record<JudgeName, JudgeOut>> = {};
  for (const judge of judges) {
    const name = `judge-${judge}`;
    if (shouldRun('judge', cp(name))) {
      requireCap(`judge ${judge}`, `${t.posts.length} posts, about $${(t.posts.length * JUDGE_ESTIMATE_USD[judge]).toFixed(2)}`, t.posts.length * JUDGE_ESTIMATE_USD[judge], tally.costUsd);
      await save(name, (judged[judge] = await stageJudge(judge, t, tally)));
    } else {
      const prior = await load<JudgeOut>(name);
      const failed = new Set(prior.failures.map((f) => f.postId));
      if (args['retry-failed'] && failed.size) {
        requireCap(`judge ${judge} (retry)`, `${failed.size} posts, about $${(failed.size * JUDGE_ESTIMATE_USD[judge]).toFixed(3)}`, failed.size * JUDGE_ESTIMATE_USD[judge], tally.costUsd);
        const again = await stageJudge(judge, t, tally, failed);
        const answered = new Set(again.judgements.map((j) => j.postId));
        await save(name, (judged[judge] = {
          judgements: [...prior.judgements.filter((j) => !answered.has(j.postId)), ...again.judgements],
          failures: again.failures,
        }));
      } else judged[judge] = prior;
    }
  }
  if (until === 'judge') return;

  const ranks: Partial<Record<JudgeName, RankResult>> = {};
  for (const judge of judges) {
    ranks[judge] = rankJudgements(judge, judged[judge]!.judgements, t.facts, { pickCount: PICKS });
    await save(`rank-${judge}`, ranks[judge]);
  }
  const decided = ranks[decider]!;
  log(`rank (${decider}): ${decided.ranked.filter((r) => r.rank !== null).length} passed the gates, ${decided.ranked.filter((r) => r.picked).length} picked, ${decided.ranked.filter((r) => r.lane === 'ask-us' && !r.failedGate).length} for Ask us`);
  if (judged.jev && judged.haiku) {
    const compare = await writeComparePage({
      // The question set is part of the name, so picks saved for one set never load onto another.
      runId: `${runId} · ${QUESTION_SET_VERSION}`,
      runDir,
      posts: t.posts,
      facts: t.facts,
      images: t.images,
      jev: { judgements: judged.jev.judgements, ranked: ranks.jev!.ranked },
      haiku: { judgements: judged.haiku.judgements, ranked: ranks.haiku!.ranked },
    });
    log(`compare: ${path.relative(process.cwd(), compare)}`);
  }
  if (until === 'rank') return;

  // ---------- the card pool (planning/Wild Card/ideator.md §The card pool) ----------
  // Upkeep re-scores every card at today's age (free); a post gets a card only if it passes the
  // gates and beats the weakest card it would replace. Cards are kept per post in cards.json, so a
  // resumed run never pays for a card twice.
  const now = new Date(c.nowIso);
  const store = await loadStore(storePath);
  let interp: InterpretOut = shouldRun('interpret', cp('cards')) ? { cards: [], failures: [], costUsd: 0 } : await load<InterpretOut>('cards');
  let poolNight: PoolNightOut;
  if (shouldRun('interpret', cp('pool-night'))) {
    const kept = await upkeepPool(store, storePath, now, QUESTION_SET_VERSION);
    if (kept.stale.length && decider === 'haiku') {
      const quote = `${kept.stale.length} stale pool cards on Haiku, about $${(kept.stale.length * REJUDGE_ESTIMATE_USD).toFixed(3)}`;
      requireCap('re-judge pool', quote, kept.stale.length * REJUDGE_ESTIMATE_USD, tally.costUsd);
      const r = await rejudgeCards(store, kept.stale, { create: stub ? stubCreate() : liveCreate(), now, rootDir: process.cwd(), tally, capUsd: CAP_USD });
      const again = await upkeepPool(store, storePath, now, QUESTION_SET_VERSION);
      kept.left.push(...again.left);
      kept.stale = again.stale;
      log(`re-judge pool: ${r.done.length} done, ${r.failed.length} failed`);
    }
    // Saved now: upkeep already archived the cards that left, so a crash here must not archive them twice.
    await saveStore(storePath, store);
    const archive = await readArchive(archivePath(storePath));
    const pageOf = new Map(t.posts.map((p) => [p.id, p.username.toLowerCase()]));
    const candidates = decided.ranked
      .filter((r) => r.rank !== null && r.lane === 'main')
      .map((r) => ({ postId: r.postId, page: pageOf.get(r.postId) ?? '', usefulness: r.usefulness }));
    const plan = planAdmission(store.cardPool, candidates, new Set(archive.map((a) => a.postId)));

    const carded = new Set(interp.cards.map((x) => x.postId));
    const missing = plan.admit.filter((id) => !carded.has(id));
    if (missing.length) {
      const cardEstimate = missing.length * (effort === 'low' ? 0.06 : 0.09);
      requireCap('interpret', `${missing.length} cards on ${args['interpret-model']}${effort ? ` (${effort})` : ''}, about $${cardEstimate.toFixed(2)}`, cardEstimate, tally.costUsd);
      const fresh = await stageInterpret(t, missing, judged[decider]!, tally);
      interp = {
        cards: [...interp.cards, ...fresh.cards],
        failures: [...interp.failures.filter((f) => !missing.includes(f.postId)), ...fresh.failures],
        costUsd: interp.costUsd + fresh.costUsd,
      };
    }
    await save('cards', interp);

    const inputOf = new Map(inputs(t).map((i) => [i.post.id, i]));
    const judgementOf = new Map(judged[decider]!.judgements.map((j) => [j.postId, j]));
    const cardOf = new Map(interp.cards.map((x) => [x.postId, x]));
    const entries = plan.admit
      .filter((id) => cardOf.has(id) && inputOf.has(id) && judgementOf.has(id))
      .map((id) =>
        newPoolCard({
          input: inputOf.get(id)!,
          runDir: path.relative(process.cwd(), runDir),
          judgement: judgementOf.get(id)!,
          questionSet: QUESTION_SET_VERSION,
          card: cardOf.get(id)!,
          now,
        }),
      );
    const adm = admitCards(store.cardPool, entries, now);
    store.cardPool = adm.pool;
    if (adm.left.length) await appendArchive(archivePath(storePath), adm.left);
    await saveStore(storePath, store);
    const admitted = entries.map((e) => e.postId).filter((id) => !adm.skipped.includes(id));
    poolNight = { plan, admitted, left: [...kept.left, ...adm.left], stale: kept.stale };
    await save('pool-night', poolNight);
  } else poolNight = await load<PoolNightOut>('pool-night');
  log(`pool: ${store.cardPool.length} cards; ${poolNight.admitted.length} new tonight; ${poolNight.left.length} left; ${poolNight.stale.length} stale`);
  const admitOrder = new Map(poolNight.admitted.map((id, i) => [id, i]));
  const shownCards = interp.cards.filter((x) => admitOrder.has(x.postId)).sort((a, b) => admitOrder.get(a.postId)! - admitOrder.get(b.postId)!);
  if (until === 'interpret') return;

  // ---------- the ideator: brainstorm → critic → fact check + brief ----------
  let ideatorOut: IdeatorOut;
  if (shouldRun('ideate', cp('ideator'))) {
    const skip = ideateSkipReason(store.cardPool, null);
    if (!skip) requireCap('ideate', `brainstorm + critic on ${args['ideator-model']}, brief on ${args['brief-model']}, about $${IDEATOR_ESTIMATE_USD.toFixed(2)}`, IDEATOR_ESTIMATE_USD, tally.costUsd);
    const r = await ideate({
      store,
      storePath,
      create: stub ? stubIdeatorCreate() : liveCreate(),
      sources: stub ? stubIdeatorSources() : liveIdeatorSources(),
      night: c.night,
      now,
      seed: null,
      searches: SEARCHES,
      model: args['ideator-model'],
      briefModel: args['brief-model'],
      tally,
      capUsd: CAP_USD,
      rootDir: process.cwd(),
    });
    await saveStore(storePath, store);
    await save('ideator', (ideatorOut = { night: r.night, used: r.used }));
    log(`ideate: ${r.night.brainstorm?.ideas.length ?? 0} ideas; winner ${r.night.critic?.winner ?? 'none'}; brief ${r.night.brief ? `"${r.night.brief.title}"` : 'none'}; $${r.night.costUsd.toFixed(4)}, ${r.night.searches} searches`);
    for (const f of r.night.failures) log(`ideate failure (${f.step}): ${f.error}`);
    for (const w of r.night.warnings) log(`ideate warning: ${w}`);
  } else ideatorOut = await load<IdeatorOut>('ideator');
  if (until === 'ideate') return;

  const sum = (js: Judgement[] | undefined) => (js ?? []).reduce((s, j) => s + j.costUsd, 0);
  const cost: RunCost = {
    scrapeCreatorsCredits: t.scCredits,
    jevUsd: sum(judged.jev?.judgements),
    haikuUsd: sum(judged.haiku?.judgements),
    interpretUsd: interp.costUsd,
    ideatorUsd: ideatorOut.night.costUsd,
  };
  await save('cost', cost);

  const judgedCount = judged[decider]!.judgements.length;
  const stageCounts: StageCount[] = [
    ...t.stageCounts,
    { stage: `judged (${decider})`, count: judgedCount },
    { stage: 'passed the gates', count: decided.ranked.filter((r) => r.rank !== null).length },
    { stage: 'picked', count: decided.ranked.filter((r) => r.picked).length },
    { stage: 'new pool cards', count: shownCards.length },
    { stage: 'cards in the pool', count: store.cardPool.length },
  ];
  const failures = [...Object.values(judged).flatMap((j) => j!.failures), ...interp.failures];

  const report = await writeRunReport({
    runId,
    runDir,
    stageCounts,
    rejections: [...t.rejections, ...decided.rejections],
    posts: t.posts,
    facts: t.facts,
    images: t.images,
    judgements: Object.values(judged).flatMap((j) => j!.judgements),
    ranked: decided.ranked,
    cards: shownCards,
    extraSections: [
      renderIdeatorSection(ideatorOut.night, store.cardPool.concat(ideatorOut.used ? [ideatorOut.used] : []), runDir, process.cwd()),
      renderPoolSection({
        pool: store.cardPool,
        admitted: poolNight.admitted,
        left: [...poolNight.left, ...(ideatorOut.used ? [ideatorOut.used] : [])],
        stale: poolNight.stale,
        plan: poolNight.plan,
        reportDir: runDir,
        rootDir: process.cwd(),
      }),
    ],
    cost,
    failures,
  });
  log(`report: ${path.relative(process.cwd(), report)}`);

  log(
    `cost: ${cost.scrapeCreatorsCredits} SC credits · Jev $${cost.jevUsd.toFixed(4)} · Haiku $${cost.haikuUsd.toFixed(4)} · interpret $${cost.interpretUsd.toFixed(4)} · ideator $${(cost.ideatorUsd ?? 0).toFixed(4)} · total $${(cost.jevUsd + cost.haikuUsd + cost.interpretUsd + (cost.ideatorUsd ?? 0)).toFixed(4)}`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
