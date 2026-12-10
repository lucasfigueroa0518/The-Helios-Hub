/**
 * Wild Card · charter lab: the architect on an inspiration lab's briefs, each charter beside its
 * brief and the post that inspired it, so Lucas can grade the charters (generator-contract.md §6).
 *
 * Read-only on the store and the banks: nothing is marked used, nothing is saved back. Each charter is
 * checkpointed (charters/<briefId>.json), so a stopped run resumes without paying twice; a failed one
 * is saved as a failure and tried again on the next run.
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_charter_lab.ts --stub                     canned Opus, stand-in banks
 *   npx tsx scripts/wild_card_charter_lab.ts --cap-usd 6                live, needs Lucas's go-ahead
 *   npx tsx scripts/wild_card_charter_lab.ts --render-only --out <lab dir>
 *
 * --from <inspiration lab dir> picks the briefs (its nights/*.json); --only <postIds> keeps the briefs
 * whose cardPostId is listed (comma-separated). A brief written before working factors (build 2) is
 * skipped: re-run the inspiration lab on its card first.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadEnvConfig } from '@next/env';

import { architectSystem, writeCharter } from '@/lib/wild-card/generator/architect';
import { type CharterLabItem, writeCharterLab } from '@/lib/wild-card/generator/lab';
import { liveArchitectSources } from '@/lib/wild-card/generator/lookups';
import { stubArchitectCreate, stubArchitectSources } from '@/lib/wild-card/generator/stub';
import { ARCHITECT_MODEL_DEFAULT, ARCHITECT_SEARCHES, type ArchitectSources, type CharterResult } from '@/lib/wild-card/generator/types';
import { StepError } from '@/lib/wild-card/ideator/loop';
import { archivePath, readArchive } from '@/lib/wild-card/ideator/pool';
import type { Brief, IdeatorNight, PoolCard } from '@/lib/wild-card/ideator/types';
import { liveCreate } from '@/lib/wild-card/live-client';
import { createSpendTally, SpendCapError } from '@/lib/wild-card/trend/llm';
import { loadStore, nightOf } from '@/lib/wild-card/trend/store';

/** Rough price of one charter: Opus with a long cached system prompt, every slide (up to 10, downscaled), a few searches and a long submit. */
const ARCHITECT_RUN_ESTIMATE_USD = 0.7;

const { values: args } = parseArgs({
  options: {
    stub: { type: 'boolean', default: false },
    from: { type: 'string', default: '.wild-card/labs/inspiration-2026-12-05-v2' },
    store: { type: 'string' },
    /** Held-out cards kept outside the store (a JSON array of pool cards), found after the pool and the archive. */
    cards: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    searches: { type: 'string', default: String(ARCHITECT_SEARCHES) },
    model: { type: 'string', default: ARCHITECT_MODEL_DEFAULT },
    effort: { type: 'string' },
    'cap-usd': { type: 'string', default: '0' },
    'render-only': { type: 'boolean', default: false },
  },
});

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

const stub = args.stub;
const now = new Date();
const night = nightOf(now);
const labId = args.out ? path.basename(args.out) : `${stub ? 'stub-' : ''}charters-${night}`;
const outDir = path.resolve(args.out ?? path.join('.wild-card', 'labs', labId));
const CAP_USD = stub ? 1e9 : Number(args['cap-usd']);
const SEARCHES = Number(args.searches);
if (!Number.isInteger(SEARCHES) || SEARCHES < 0) throw new Error('--searches must be a whole number, 0 or more');
const CONCURRENCY = Math.max(1, Number(args.concurrency) || 1);
const only = new Set((args.only ?? '').split(',').map((s) => s.trim()).filter(Boolean));

const log = (msg: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
const safe = (key: string) => key.replace(/[^a-z0-9_-]+/gi, '_');
const checkpoint = (briefId: string) => path.join(outDir, 'charters', `${safe(briefId)}.json`);

/** A checkpoint: the charter, or why it failed (with what the failed call spent). */
type Saved = CharterResult | { failed: true; briefId: string; error: string; stats: CharterResult['stats'] | null; calls: CharterResult['calls'] };
const isResult = (s: Saved | null): s is CharterResult => Boolean(s && 'charter' in s);

async function readJson<T>(file: string): Promise<T | null> {
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as T) : null;
}

/** Every brief the source lab's runs ended with, in file order, one per brief id. */
async function readBriefs(fromDir: string): Promise<Brief[]> {
  const dir = path.join(fromDir, 'nights');
  if (!existsSync(dir)) throw new Error(`${path.relative(process.cwd(), dir)} does not exist; pass --from <inspiration lab dir>`);
  const briefs = new Map<string, Brief>();
  for (const f of (await readdir(dir)).filter((x) => x.endsWith('.json')).sort()) {
    const n = await readJson<IdeatorNight>(path.join(dir, f));
    if (!n?.brief || briefs.has(n.brief.id)) continue;
    // Briefs from before build 2 have no working factors; the architect can't carry what isn't named.
    if (!Array.isArray(n.brief.factors)) {
      log(`${n.brief.id}: written before working factors; skipped (re-run the inspiration lab on ${n.brief.cardPostId ?? 'its card'})`);
      continue;
    }
    briefs.set(n.brief.id, n.brief);
  }
  return [...briefs.values()];
}

async function main(): Promise<void> {
  if (stub && !path.basename(outDir).startsWith('stub-')) throw new Error('a stub lab writes only to a folder named stub-…');
  const fromDir = path.resolve(args.from!);
  const storePath = path.resolve(args.store ?? path.join('.wild-card', 'pools.json'));
  const store = await loadStore(storePath);
  const archive = await readArchive(archivePath(storePath));
  const held: PoolCard[] = args.cards ? JSON.parse(await readFile(path.resolve(args.cards), 'utf8')) : [];
  // The pool's card wins; otherwise the archive's latest entry for the post, then a held-out card.
  const cardOf = (postId: string | null): PoolCard | null => {
    if (!postId) return null;
    return store.cardPool.find((c) => c.postId === postId) ?? [...archive].reverse().find((c) => c.postId === postId) ?? held.find((c) => c.postId === postId) ?? null;
  };

  const briefs = (await readBriefs(fromDir)).filter((b) => !only.size || (b.cardPostId !== null && only.has(b.cardPostId)));
  const saved = new Map<string, Saved>();
  for (const b of briefs) {
    const s = await readJson<Saved>(checkpoint(b.id));
    if (s) saved.set(b.id, s);
  }
  const todo = args['render-only'] ? [] : briefs.filter((b) => !isResult(saved.get(b.id) ?? null));
  log(`lab ${labId}${stub ? ' (stub)' : ''}: ${briefs.length} briefs from ${path.relative(process.cwd(), fromDir)}, ${briefs.length - todo.length} done, ${todo.length} to run`);

  // The cap check comes before any client is built or any call is made.
  const tally = createSpendTally();
  if (todo.length && !stub) {
    const estimate = todo.length * ARCHITECT_RUN_ESTIMATE_USD;
    if (!(CAP_USD > 0)) throw new Error(`${todo.length} charters × the architect on ${args.model} is about $${estimate.toFixed(2)} ($${ARCHITECT_RUN_ESTIMATE_USD.toFixed(2)} each). Re-run with --cap-usd <approved dollars>; nothing was spent.`);
    log(`about $${estimate.toFixed(2)} for ${todo.length} charters; cap $${CAP_USD.toFixed(2)}; ${Math.min(CONCURRENCY, todo.length)} at a time`);
  }

  await mkdir(path.join(outDir, 'charters'), { recursive: true });
  const sources: ArchitectSources = stub ? stubArchitectSources() : liveArchitectSources();
  const create = stub ? stubArchitectCreate() : todo.length ? liveCreate() : null;
  // One system prompt for the whole run (with the critter card): every charter sends the same cached prefix.
  const system = todo.length ? await architectSystem() : '';

  let next = 0;
  let inFlight = 0;
  let stopped: string | null = null;
  const worker = async () => {
    while (!stopped && next < todo.length) {
      if (!stub && tally.costUsd + ARCHITECT_RUN_ESTIMATE_USD * (inFlight + 1) > CAP_USD) {
        stopped = `stopped before the $${CAP_USD.toFixed(2)} cap with $${tally.costUsd.toFixed(2)} spent`;
        break;
      }
      const brief = todo[next++]!;
      inFlight++;
      try {
        const r = await writeCharter({
          create: create!,
          sources,
          brief,
          card: cardOf(brief.cardPostId),
          model: args.model,
          searches: SEARCHES,
          effort: args.effort as 'low' | 'medium' | 'high' | undefined,
          tally,
          capUsd: CAP_USD,
          system,
          rootDir: process.cwd(),
          now,
        });
        await writeFile(checkpoint(brief.id), JSON.stringify(r, null, 2));
        saved.set(brief.id, r);
        const g = r.charter.glance;
        log(`${brief.id}: ${r.charter.frames.frames.length} frames, ${g.carry.length} of ${g.factors.length} factors carried, ${g.captionCarries.length} caption lines, looks ${r.charter.direction.looks.join('+')}, ${r.changeNote.entries.length ? 'facts changed' : 'facts kept'}, $${r.stats.costUsd.toFixed(3)}, ${r.stats.searches} searches`);
      } catch (e) {
        if (e instanceof SpendCapError) {
          stopped = `stopped at the spend cap: ${e.message}`;
        } else {
          const error = e instanceof Error ? e.message : String(e);
          const failure: Saved = { failed: true, briefId: brief.id, error, stats: e instanceof StepError ? e.stats : null, calls: e instanceof StepError ? e.calls : [] };
          await writeFile(checkpoint(brief.id), JSON.stringify(failure, null, 2));
          saved.set(brief.id, failure);
          log(`${brief.id}: failed: ${error}`);
        }
      } finally {
        inFlight--;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
  if (stopped) log(stopped);

  const items: CharterLabItem[] = briefs.map((b) => {
    const s = saved.get(b.id) ?? null;
    return { key: b.id, brief: b, card: cardOf(b.cardPostId), result: isResult(s) ? s : null, error: s && !isResult(s) ? s.error : null };
  });
  const page = await writeCharterLab(path.join(outDir, 'lab.html'), { labId, title: `Wild Card charter lab · ${labId}`, items });
  log(`page: ${path.relative(process.cwd(), page)} · ${items.filter((i) => i.result).length} of ${items.length} charters · this run $${tally.costUsd.toFixed(4)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
