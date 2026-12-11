/**
 * Wild Card · ideator on its own: thumbs on pool cards, a seeded topic, or a re-run of tonight's
 * idea without a new trend run. The nightly run calls the same step from scripts/wild_card_trend.ts
 * (stage "ideate"). Plan: planning/Wild Card/ideator.md.
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_ideator.ts --stub --store .wild-card/runs/<stub run>/pools.json
 *   npx tsx scripts/wild_card_ideator.ts --cap-usd 1                       tonight's idea from the pool
 *   npx tsx scripts/wild_card_ideator.ts --cap-usd 5 --seed "a topic"        seeded night
 *   npx tsx scripts/wild_card_ideator.ts --thumb-up ig:abc --note "why"      thumbs only (free)
 *   npx tsx scripts/wild_card_ideator.ts --rejudge --cap-usd 0.1             re-judge stale cards only
 *
 * Spend guards: model calls refuse to start without --cap-usd (CLAUDE.md Rule 1: a live run needs
 * Lucas's go-ahead at the quoted price). A stub run works on a copy of the store, never the real one.
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadEnvConfig } from '@next/env';

import { liveIdeatorSources } from '@/lib/wild-card/ideator/hub-live';
import { ideate, IDEATOR_ESTIMATE_USD, ideateSkipReason, rejudgeCards, REJUDGE_ESTIMATE_USD, upkeepPool } from '@/lib/wild-card/ideator/night';
import { appendArchive, applyThumb, archivePath, readArchive } from '@/lib/wild-card/ideator/pool';
import { renderIdeatorSection, renderPoolSection, writeIdeatorPage } from '@/lib/wild-card/ideator/report';
import { stubIdeatorCreate, stubIdeatorSources } from '@/lib/wild-card/ideator/stub';
import { BRIEF_MODEL_DEFAULT, IDEATOR_MODEL_DEFAULT, WEB_SEARCHES_PER_NIGHT } from '@/lib/wild-card/ideator/types';
import { liveCreate } from '@/lib/wild-card/live-client';
import { QUESTION_SET_VERSION } from '@/lib/wild-card/trend/judge/questions';
import { createSpendTally, SpendCapError } from '@/lib/wild-card/trend/llm';
import { loadStore, nightOf, saveStore } from '@/lib/wild-card/trend/store';
import { stubCreate } from '@/lib/wild-card/trend/stub';

const { values: args } = parseArgs({
  options: {
    stub: { type: 'boolean', default: false },
    store: { type: 'string' },
    out: { type: 'string' },
    seed: { type: 'string' },
    'thumb-up': { type: 'string' },
    'thumb-down': { type: 'string' },
    note: { type: 'string' },
    /** Run the ideator after applying thumbs (thumbs alone don't spend). */
    ideate: { type: 'boolean', default: false },
    rejudge: { type: 'boolean', default: false },
    searches: { type: 'string', default: String(WEB_SEARCHES_PER_NIGHT) },
    /** The brainstorm and the critic. */
    model: { type: 'string', default: IDEATOR_MODEL_DEFAULT },
    'brief-model': { type: 'string', default: BRIEF_MODEL_DEFAULT },
    effort: { type: 'string' },
    'cap-usd': { type: 'string', default: '0' },
  },
});

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

const stub = args.stub;
const now = new Date();
const night = nightOf(now);
const outId = args.out ?? `${stub ? 'stub-' : ''}${now.toISOString().slice(0, 16).replace(/[:]/g, '')}${args.seed ? '-seeded' : ''}`;
const outDir = path.resolve('.wild-card', 'ideator', outId);
const CAP_USD = stub ? 1e9 : Number(args['cap-usd']);
const effort = args.effort as 'low' | 'medium' | 'high' | undefined;
const ids = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const thumbsUp = ids(args['thumb-up']);
const thumbsDown = ids(args['thumb-down']);
const SEARCHES = Number(args.searches);
if (!Number.isInteger(SEARCHES) || SEARCHES < 0) throw new Error('--searches must be a whole number, 0 or more');
const thumbsOnly = (thumbsUp.length > 0 || thumbsDown.length > 0) && !args.ideate && !args.seed;

const log = (msg: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

function requireCap(stage: string, quote: string, estimateUsd: number, spentUsd: number): void {
  if (stub) return;
  if (!(CAP_USD > 0)) throw new Error(`${stage} calls paid models (${quote}). Re-run with --cap-usd <approved dollars>; nothing was spent.`);
  if (spentUsd + estimateUsd > CAP_USD) {
    throw new Error(`${stage} (${quote}) would take spend to about $${(spentUsd + estimateUsd).toFixed(2)}, over the $${CAP_USD.toFixed(2)} cap; nothing more was spent.`);
  }
  log(`${stage}: ${quote}; cap $${CAP_USD.toFixed(2)}`);
}

async function main(): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const realStore = path.resolve('.wild-card', 'pools.json');
  let storePath = args.store ? path.resolve(args.store) : realStore;
  if (stub) {
    // A stub run never writes the real store or its archive: it works on copies in its own folder.
    if (!args.store) throw new Error('--stub needs --store <a stub trend run>/pools.json');
    const copy = path.join(outDir, 'pools.json');
    if (path.resolve(copy) === realStore || path.resolve(storePath) === realStore) throw new Error('a stub run never reads or writes the real store; pass a stub run\'s pools.json and a plain --out');
    await copyFile(storePath, copy);
    await copyFile(archivePath(storePath), archivePath(copy)).catch(() => undefined);
    storePath = copy;
  }
  const store = await loadStore(storePath);
  const tally = createSpendTally();
  log(`ideator ${outId}${stub ? ' (stub: canned models, stand-in hub)' : ''}: ${store.cardPool.length} cards in the pool`);

  // Thumbs first: free, and they change what the brainstormer reads.
  if (thumbsUp.length || thumbsDown.length) {
    const archive = await readArchive(archivePath(storePath));
    const left = [];
    for (const [list, thumb] of [[thumbsUp, 'up'], [thumbsDown, 'down']] as const) {
      for (const id of list) {
        const r = applyThumb(store.cardPool, archive, id, thumb, args.note ?? null, now);
        store.cardPool = r.pool;
        if (r.left) left.push(r.left);
        log(`thumb ${thumb}: ${id}${r.restored ? ' (back from the archive)' : ''}`);
      }
    }
    if (left.length) await appendArchive(archivePath(storePath), left);
    await saveStore(storePath, store);
    if (thumbsOnly) return;
  }

  const kept = await upkeepPool(store, storePath, now, QUESTION_SET_VERSION);
  log(`upkeep: ${store.cardPool.length} cards, ${kept.left.length} left (${kept.left.map((c) => `${c.postId} ${c.reason}`).join(', ') || 'none'}), ${kept.stale.length} stale`);

  if (kept.stale.length) {
    if (args.rejudge) {
      const quote = `${kept.stale.length} cards on Haiku, about $${(kept.stale.length * REJUDGE_ESTIMATE_USD).toFixed(3)}`;
      requireCap('re-judge', quote, kept.stale.length * REJUDGE_ESTIMATE_USD, tally.costUsd);
      const r = await rejudgeCards(store, kept.stale, { create: stub ? stubCreate() : liveCreate(), now, rootDir: process.cwd(), tally, capUsd: CAP_USD });
      const again = await upkeepPool(store, storePath, now, QUESTION_SET_VERSION);
      kept.left.push(...again.left);
      kept.stale = again.stale;
      log(`re-judge: ${r.done.length} done, ${r.failed.length} failed; ${again.left.length} more left`);
    } else {
      log(`warning: ${kept.stale.length} cards were judged on an older question set; their strength is not comparable until --rejudge`);
    }
  }
  await saveStore(storePath, store);

  if (args.rejudge && !args.ideate && !args.seed) return;

  if (!ideateSkipReason(store.cardPool, args.seed ?? null)) requireCap('ideate', `brainstorm + critic on ${args.model}, brief on ${args['brief-model']}, about $${IDEATOR_ESTIMATE_USD.toFixed(2)}`, IDEATOR_ESTIMATE_USD, tally.costUsd);
  const { night: result, used } = await ideate({
    store,
    storePath,
    create: stub ? stubIdeatorCreate() : liveCreate(),
    sources: stub ? stubIdeatorSources() : liveIdeatorSources(),
    night,
    now,
    seed: args.seed ?? null,
    searches: SEARCHES,
    model: args.model,
    briefModel: args['brief-model'],
    effort,
    tally,
    capUsd: CAP_USD,
    rootDir: process.cwd(),
  });
  await saveStore(storePath, store);
  await writeFile(path.join(outDir, 'ideator.json'), JSON.stringify(result, null, 2));

  const page = await writeIdeatorPage(path.join(outDir, 'ideator.html'), {
    title: `Wild Card ideator · ${night}${result.seed ? ` · ${result.seed}` : ''}`,
    sections: [
      renderIdeatorSection(result, store.cardPool.concat(used ? [used] : []), outDir, process.cwd()),
      renderPoolSection({ pool: store.cardPool, admitted: [], left: [...kept.left, ...(used ? [used] : [])], stale: kept.stale, plan: null, reportDir: outDir, rootDir: process.cwd() }),
    ],
  });
  log(`ideas: ${result.brainstorm?.ideas.length ?? 0}; winner: ${result.critic?.winner ?? 'none'}; brief: ${result.brief ? `"${result.brief.title}"${used ? ` (card ${used.postId} used)` : ''}` : 'none'}`);
  for (const f of result.failures) log(`failure (${f.step}): ${f.error}`);
  for (const w of result.warnings) log(`warning: ${w}`);
  log(`page: ${path.relative(process.cwd(), page)}`);
  log(`cost: $${result.costUsd.toFixed(4)} · ${result.searches} web searches · tally $${tally.costUsd.toFixed(4)}`);
}

main().catch((e) => {
  if (e instanceof SpendCapError) console.error(`Stopped at the spend cap: ${e.message}`);
  else console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
