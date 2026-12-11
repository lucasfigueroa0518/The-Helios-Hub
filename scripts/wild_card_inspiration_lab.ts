/**
 * Wild Card · inspiration lab: one brief per pool card, each beside the post that inspired it, so
 * Lucas can say whether the brief used its post the right way. Each card gets its own ideator run
 * with a pool of just that card (brainstorm, critic, brief, as on a normal night).
 *
 * Read-only on the store: no card is marked used, no brief joins the log, nothing is saved back.
 * Each run's result is checkpointed, so a stopped run resumes without paying twice.
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_inspiration_lab.ts --stub                 canned models, stand-in hub
 *   npx tsx scripts/wild_card_inspiration_lab.ts --cap-usd 6            live (all runs at once), needs Lucas's go-ahead
 *   npx tsx scripts/wild_card_inspiration_lab.ts --render-only --out <lab dir>
 *
 * --cards <file> adds held-out cards (a JSON array of pool cards kept outside the store; never written back).
 * --only <postIds> (comma-separated) runs just those cards: from the pool, or from the card archive
 * when they have left it (used or retired), so a past lab's cards can be run again.
 *
 * --with-night adds a night's own brief (default: the 12-04 night); with --rerun-night its card
 * gets a one-card run like the others instead. --full-pool adds one run over all the lab's cards
 * together, as a night would see them. --previous <lab dir> (plus --previous-reviews <json>,
 * { postId: { verdict, note } }) shows each card's last brief and Lucas's verdict beside the new one.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadEnvConfig } from '@next/env';

import { liveIdeatorSources } from '@/lib/wild-card/ideator/hub-live';
import { type LabItem, type LabPrevious, writeInspirationLab } from '@/lib/wild-card/ideator/lab';
import { archivePath, dontCopyFrom, readArchive } from '@/lib/wild-card/ideator/pool';
import { runIdeator } from '@/lib/wild-card/ideator/run';
import { stubIdeatorCreate, stubIdeatorSources } from '@/lib/wild-card/ideator/stub';
import { BRIEF_MODEL_DEFAULT, IDEATOR_MODEL_DEFAULT, type ArchivedCard, type IdeatorNight, type IdeatorSources, type PoolCard, WEB_SEARCHES_PER_NIGHT } from '@/lib/wild-card/ideator/types';
import { liveCreate } from '@/lib/wild-card/live-client';
import { createSpendTally, SpendCapError } from '@/lib/wild-card/trend/llm';
import { loadStore, nightOf } from '@/lib/wild-card/trend/store';

/** Rough price of one run: brainstorm + critic on Sonnet, brief on Opus with up to 10 searches (12-05: $0.10–0.43 a card). */
const LAB_RUN_ESTIMATE_USD = 0.45;
const FULL_POOL_KEY = 'full-pool';

const { values: args } = parseArgs({
  options: {
    stub: { type: 'boolean', default: false },
    store: { type: 'string' },
    out: { type: 'string' },
    'with-night': { type: 'string', default: '.wild-card/runs/full-1204/ideator.json' },
    'rerun-night': { type: 'boolean', default: false },
    'full-pool': { type: 'boolean', default: false },
    previous: { type: 'string' },
    'previous-reviews': { type: 'string' },
    only: { type: 'string' },
    cards: { type: 'string' },
    concurrency: { type: 'string', default: '12' },
    searches: { type: 'string', default: String(WEB_SEARCHES_PER_NIGHT) },
    model: { type: 'string', default: IDEATOR_MODEL_DEFAULT },
    'brief-model': { type: 'string', default: BRIEF_MODEL_DEFAULT },
    effort: { type: 'string' },
    'cap-usd': { type: 'string', default: '0' },
    'render-only': { type: 'boolean', default: false },
  },
});

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

const stub = args.stub;
const now = new Date();
const night = nightOf(now);
const labId = args.out ? path.basename(args.out) : `${stub ? 'stub-' : ''}inspiration-${night}`;
const outDir = path.resolve(args.out ?? path.join('.wild-card', 'labs', labId));
const CAP_USD = stub ? 1e9 : Number(args['cap-usd']);
const SEARCHES = Number(args.searches);
if (!Number.isInteger(SEARCHES) || SEARCHES < 0) throw new Error('--searches must be a whole number, 0 or more');
const CONCURRENCY = Math.max(1, Number(args.concurrency) || 1);
const only = new Set((args.only ?? '').split(',').map((s) => s.trim()).filter(Boolean));

const log = (msg: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
const safe = (key: string) => key.replace(/[^a-z0-9_-]+/gi, '_');
const checkpointIn = (dir: string, key: string) => path.join(dir, 'nights', `${safe(key)}.json`);

interface Job {
  key: string;
  pool: PoolCard[];
}

async function readJson<T>(file: string): Promise<T | null> {
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as T) : null;
}

async function main(): Promise<void> {
  await mkdir(path.join(outDir, 'nights'), { recursive: true });
  if (stub && !path.basename(outDir).startsWith('stub-')) throw new Error('a stub lab writes only to a folder named stub-…');
  const storePath = path.resolve(args.store ?? path.join('.wild-card', 'pools.json'));
  const store = await loadStore(storePath);
  const archive = await readArchive(archivePath(storePath));
  const dontCopy = dontCopyFrom(archive, store.cardPool);

  // The night's own brief: shown as it is, or its card re-run like the others (--rerun-night).
  const withNight = args['with-night'] ? path.resolve(args['with-night']) : null;
  const nightJson = withNight ? await readJson<{ night: IdeatorNight; used: ArchivedCard | null }>(withNight) : null;
  const nightCard = nightJson?.used && (!only.size || only.has(nightJson.used.postId)) ? nightJson.used : null;

  // --only may name cards that have left the pool: the archive's latest entry stands in.
  // --cards adds held-out cards that live outside the store.
  const held: PoolCard[] = args.cards ? JSON.parse(await readFile(path.resolve(args.cards), 'utf8')) : [];
  const inPool = new Set(store.cardPool.map((c) => c.postId));
  const fromArchive: PoolCard[] = [];
  for (const id of only) {
    if (inPool.has(id) || id === nightCard?.postId) continue;
    const a = held.find((c) => c.postId === id) ?? [...archive].reverse().find((c) => c.postId === id);
    if (a) fromArchive.push(a);
    else log(`--only ${id}: not in the pool, the archive or --cards; skipped`);
  }
  const cards: PoolCard[] = [
    ...(nightCard && args['rerun-night'] ? [nightCard] : []),
    ...store.cardPool.filter((c) => (!only.size || only.has(c.postId)) && c.postId !== nightCard?.postId),
    ...fromArchive,
  ].sort((a, b) => b.strength - a.strength);

  const jobs: Job[] = [
    ...(args['full-pool'] ? [{ key: FULL_POOL_KEY, pool: cards }] : []),
    ...cards.map((c) => ({ key: c.postId, pool: [c] })),
  ];
  const done = new Map<string, IdeatorNight>();
  for (const j of jobs) {
    const saved = await readJson<IdeatorNight>(checkpointIn(outDir, j.key));
    if (saved) done.set(j.key, saved);
  }
  const todo = args['render-only'] ? [] : jobs.filter((j) => !done.has(j.key));
  log(`lab ${labId}${stub ? ' (stub)' : ''}: ${cards.length} cards, ${jobs.length} runs, ${done.size} already done, ${todo.length} to run`);

  const tally = createSpendTally();
  if (todo.length && !stub) {
    const estimate = todo.length * LAB_RUN_ESTIMATE_USD;
    if (!(CAP_USD > 0)) throw new Error(`${todo.length} runs × (brainstorm + critic on ${args.model}, brief on ${args['brief-model']}) is about $${estimate.toFixed(2)}. Re-run with --cap-usd <approved dollars>; nothing was spent.`);
    log(`about $${estimate.toFixed(2)} for ${todo.length} runs; cap $${CAP_USD.toFixed(2)}; ${Math.min(CONCURRENCY, todo.length)} at a time`);
  }

  let sources: IdeatorSources = stub ? stubIdeatorSources() : liveIdeatorSources();
  if (!stub) {
    // One pillar read for the whole lab; every run checks overlap against the same titles.
    const base = sources;
    let titles: ReturnType<IdeatorSources['pillarTitles']> | null = null;
    sources = { hubLookup: (s, q, l) => base.hubLookup(s, q, l), pillarTitles: (n, d) => (titles ??= base.pillarTitles(n, d)) };
  }
  const create = stub ? stubIdeatorCreate() : todo.length ? liveCreate() : null;

  let next = 0;
  let inFlight = 0;
  let stopped: string | null = null;
  const worker = async () => {
    while (!stopped && next < todo.length) {
      if (!stub && tally.costUsd + LAB_RUN_ESTIMATE_USD * (inFlight + 1) > CAP_USD) {
        stopped = `stopped before the $${CAP_USD.toFixed(2)} cap with $${tally.costUsd.toFixed(2)} spent`;
        break;
      }
      const job = todo[next++]!;
      inFlight++;
      try {
        const n = await runIdeator({
          create: create!,
          sources,
          pool: job.pool,
          dontCopy,
          briefLog: store.briefLog,
          night,
          now,
          seed: null,
          searches: SEARCHES,
          model: args.model,
          briefModel: args['brief-model'],
          effort: args.effort as 'low' | 'medium' | 'high' | undefined,
          tally,
          capUsd: CAP_USD,
          rootDir: process.cwd(),
        });
        for (const r of n.briefs) r.brief.id = `lab-${night}-${job.key}-${r.brief.ideaId}`;
        await writeFile(checkpointIn(outDir, job.key), JSON.stringify(n, null, 2));
        done.set(job.key, n);
        log(`${job.key}: ${n.brainstorm?.ideas.length ?? 0} pitches, brief ${n.brief ? `"${n.brief.title}" (card ${n.brief.cardPostId})` : 'none'}, $${n.costUsd.toFixed(3)}, ${n.searches} searches${n.failures.length ? `, failures: ${n.failures.map((f) => `${f.step}: ${f.error}`).join('; ')}` : ''}`);
        for (const w of n.warnings) log(`  warning: ${w}`);
      } catch (e) {
        if (e instanceof SpendCapError) stopped = `stopped at the spend cap: ${e.message}`;
        else log(`${job.key}: failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        inFlight--;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
  if (stopped) log(stopped);

  // The previous lab's brief for each card, and Lucas's verdict on it, for a before/after read.
  const reviews = args['previous-reviews'] ? (await readJson<Record<string, { verdict: string; note: string }>>(path.resolve(args['previous-reviews']))) ?? {} : {};
  const previousOf = async (postId: string): Promise<LabPrevious | undefined> => {
    if (!args.previous) return undefined;
    const n = postId === nightJson?.used?.postId ? nightJson.night : await readJson<IdeatorNight>(checkpointIn(path.resolve(args.previous), postId));
    if (!n?.brief) return undefined;
    return { title: n.brief.title, hook: n.brief.hook, idea: n.brief.idea, verdict: reviews[postId]?.verdict, note: reviews[postId]?.note };
  };

  const items: LabItem[] = [];
  const full = done.get(FULL_POOL_KEY);
  if (full) {
    const card = cards.find((c) => c.postId === full.brief?.cardPostId) ?? cards[0]!;
    items.push({ key: FULL_POOL_KEY, card, night: full, origin: `full pool of ${cards.length}, as on a night`, previous: nightJson?.night.brief ? await previousOf(nightJson.used!.postId) : undefined });
  }
  if (nightCard && !args['rerun-night'] && nightJson) items.push({ card: nightCard, night: nightJson.night, origin: `${nightJson.night.night} night, full pool of ${nightJson.night.poolSize}` });
  for (const c of cards) {
    const n = done.get(c.postId);
    if (n) items.push({ card: c, night: n, origin: 'lab, this card only', previous: await previousOf(c.postId) });
  }
  const page = await writeInspirationLab(path.join(outDir, 'lab.html'), { labId, title: `Wild Card inspiration lab · ${labId}`, items });
  log(`page: ${path.relative(process.cwd(), page)} · ${items.length} briefs · this run $${tally.costUsd.toFixed(4)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
