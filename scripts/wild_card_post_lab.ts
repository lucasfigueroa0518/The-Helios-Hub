/**
 * Wild Card · post lab: the makers on a charter lab's charters, one finished post per charter, each
 * beside the post that inspired it, so Lucas can review the posts (makers-contract.md §3, §4).
 *
 * Read-only on the store and the banks: nothing is marked used, nothing is saved back. Each post is
 * checkpointed (posts/<briefId>/post.json), so a stopped run resumes without paying twice; a failed one
 * is saved as a failure and tried again on the next run.
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_post_lab.ts --stub                     canned makers, real renders
 *   npx tsx scripts/wild_card_post_lab.ts --cap-usd 8                live, needs Lucas's go-ahead
 *   npx tsx scripts/wild_card_post_lab.ts --render-only --out <lab dir>
 *
 * --from <charter lab dir> picks the charters (its charters/*.json); --only <postIds> keeps the
 * charters whose cardPostId is listed (comma-separated). A charter written before working factors
 * (build 2) is skipped: re-run the charter lab on its brief first.
 *
 * Pictures: a stub run uses stubPictureDeps() (fixture PNGs, $0); a live run uses livePictureDeps,
 * which generates, blends and finds pictures (at most MAX_IMAGE_USD_PER_POST a post) and banks the
 * recognized images it finds under .wild-card/recognized/.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadEnvConfig } from '@next/env';

import { livePictureDeps, stubPictureDeps, type PictureDeps } from '@/lib/wild-card/generator/images';
import { makePost, POST_FILE, type RenderBrowser } from '@/lib/wild-card/generator/make-post';
import { stubMakersCreate } from '@/lib/wild-card/generator/maker-stub';
import type { Post } from '@/lib/wild-card/generator/post-types';
import { type PostLabItem, writePostLab } from '@/lib/wild-card/generator/post-lab';
import { closeBrowser, openBrowser } from '@/lib/wild-card/generator/render';
import type { Charter, CharterResult } from '@/lib/wild-card/generator/types';
import { StepError } from '@/lib/wild-card/ideator/loop';
import { archivePath, readArchive } from '@/lib/wild-card/ideator/pool';
import type { CallStats, PoolCard } from '@/lib/wild-card/ideator/types';
import { createSpendTally, SpendCapError, type MessagesCreate } from '@/lib/wild-card/trend/llm';
import { loadStore, nightOf } from '@/lib/wild-card/trend/store';

/**
 * Rough price of one post: Opus writer (+ a fix), Sonnet composer with up to three render-checked
 * submits (+ a fix), caption and two reviews, each with every slide of the inspiring post and our
 * frames (about $0.9), plus pictures: generated or blended ones and vision picks, capped at
 * MAX_IMAGE_USD_PER_POST but usually far under it (about $0.7).
 */
const POST_RUN_ESTIMATE_USD = 1.6;

const { values: args } = parseArgs({
  options: {
    stub: { type: 'boolean', default: false },
    from: { type: 'string', default: '.wild-card/labs/charters-2026-12-05-graded' },
    store: { type: 'string' },
    /** Held-out cards kept outside the store (a JSON array of pool cards), found after the pool and the archive. */
    cards: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string' },
    concurrency: { type: 'string', default: '3' },
    'cap-usd': { type: 'string', default: '0' },
    'render-only': { type: 'boolean', default: false },
  },
});

loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

const stub = args.stub;
const now = new Date();
const night = nightOf(now);
const labId = args.out ? path.basename(args.out) : `${stub ? 'stub-' : ''}posts-${night}`;
const outDir = path.resolve(args.out ?? path.join('.wild-card', 'labs', labId));
const CAP_USD = stub ? 1e9 : Number(args['cap-usd']);
const CONCURRENCY = Math.max(1, Number(args.concurrency) || 1);
const only = new Set((args.only ?? '').split(',').map((s) => s.trim()).filter(Boolean));

const log = (msg: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
const safe = (key: string) => key.replace(/[^a-z0-9_-]+/gi, '_');
const postDir = (briefId: string) => path.join(outDir, 'posts', safe(briefId));
const checkpoint = (briefId: string) => path.join(postDir(briefId), POST_FILE);

/** A checkpoint: the post, or why it failed (with what the failed run spent). */
type Saved = Post | { failed: true; briefId: string; error: string; stats: CallStats | null };
const isPost = (s: Saved | null): s is Post => Boolean(s && 'composed' in s);

async function readJson<T>(file: string): Promise<T | null> {
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as T) : null;
}

/** Every charter the source lab made, in file order. Failed charters are skipped. */
async function readCharters(fromDir: string): Promise<Charter[]> {
  const dir = path.join(fromDir, 'charters');
  if (!existsSync(dir)) throw new Error(`${path.relative(process.cwd(), dir)} does not exist; pass --from <charter lab dir>`);
  const out: Charter[] = [];
  for (const f of (await readdir(dir)).filter((x) => x.endsWith('.json')).sort()) {
    const r = await readJson<CharterResult | { failed: true }>(path.join(dir, f));
    if (!r || !('charter' in r)) continue;
    // Charters from before build 2 hold the brief's hook as { value, replaced } and no factors; the makers read the new shape only.
    if (!Array.isArray(r.charter.glance.factors) || !Array.isArray(r.charter.direction.looks)) {
      log(`${r.charter.briefId}: charter written before working factors; skipped (re-run the charter lab on its brief)`);
      continue;
    }
    out.push(r.charter);
  }
  return out;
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

  const charters = (await readCharters(fromDir)).filter((c) => !only.size || (c.cardPostId !== null && only.has(c.cardPostId)));
  const saved = new Map<string, Saved>();
  for (const c of charters) {
    const s = await readJson<Saved>(checkpoint(c.briefId));
    if (s) saved.set(c.briefId, s);
  }
  const todo = args['render-only'] ? [] : charters.filter((c) => !isPost(saved.get(c.briefId) ?? null));
  log(`lab ${labId}${stub ? ' (stub)' : ''}: ${charters.length} charters from ${path.relative(process.cwd(), fromDir)}, ${charters.length - todo.length} done, ${todo.length} to run`);

  // The cap check comes before any client is built or any call is made.
  const tally = createSpendTally();
  if (todo.length && !stub) {
    const estimate = todo.length * POST_RUN_ESTIMATE_USD;
    if (!(CAP_USD > 0)) throw new Error(`${todo.length} posts × the makers is about $${estimate.toFixed(2)} ($${POST_RUN_ESTIMATE_USD.toFixed(2)} each). Re-run with --cap-usd <approved dollars>; nothing was spent.`);
    log(`about $${estimate.toFixed(2)} for ${todo.length} posts; cap $${CAP_USD.toFixed(2)}; ${Math.min(CONCURRENCY, todo.length)} at a time`);
  }

  await mkdir(path.join(outDir, 'posts'), { recursive: true });
  let create: MessagesCreate | null = null;
  if (todo.length) create = stub ? stubMakersCreate() : (await import('@/lib/wild-card/live-client')).liveCreate();
  // Vision picks use the same create function as the makers.
  const pictures: PictureDeps | null = todo.length ? (stub ? stubPictureDeps() : livePictureDeps({ create: create! })) : null;
  // One browser for the whole run.
  const browser: RenderBrowser | null = todo.length ? await openBrowser() : null;

  let next = 0;
  let inFlight = 0;
  let stopped: string | null = null;
  const worker = async () => {
    while (!stopped && next < todo.length) {
      if (!stub && tally.costUsd + POST_RUN_ESTIMATE_USD * (inFlight + 1) > CAP_USD) {
        stopped = `stopped before the $${CAP_USD.toFixed(2)} cap with $${tally.costUsd.toFixed(2)} spent`;
        break;
      }
      const charter = todo[next++]!;
      inFlight++;
      try {
        const post = await makePost({ create: create!, charter, card: cardOf(charter.cardPostId), outDir: postDir(charter.briefId), rootDir: process.cwd(), tally, capUsd: CAP_USD, browser: browser ?? undefined, pictures: pictures!, bankRoot: stub ? outDir : undefined, now });
        saved.set(charter.briefId, post);
        const pics = post.assets.reduce((sum, a) => sum + (a.costUsd ?? 0), 0);
        log(
          `${charter.briefId}: ${post.composed.rendered.length} frames, ${post.flags.length} flags${post.firstReview ? ', fix pass ran' : ''}, ${post.recognized.added.length} recognized added, ${post.recognized.wanted.length} wanted, $${post.costUsd.toFixed(3)} (pictures $${pics.toFixed(3)})`,
        );
      } catch (e) {
        if (e instanceof SpendCapError) {
          stopped = `stopped at the spend cap: ${e.message}`;
        } else {
          const error = e instanceof Error ? e.message : String(e);
          const failure: Saved = { failed: true, briefId: charter.briefId, error, stats: e instanceof StepError ? e.stats : null };
          await mkdir(postDir(charter.briefId), { recursive: true });
          await writeFile(checkpoint(charter.briefId), JSON.stringify(failure, null, 2));
          saved.set(charter.briefId, failure);
          log(`${charter.briefId}: failed: ${error}`);
        }
      } finally {
        inFlight--;
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
  } finally {
    if (browser) await closeBrowser(browser);
  }
  if (stopped) log(stopped);
  // A stub run keeps its stand-in recognized images in its own lab folder (bankRoot), never in the real bank.

  const items: PostLabItem[] = charters.map((c) => {
    const s = saved.get(c.briefId) ?? null;
    return { key: c.briefId, charter: c, card: cardOf(c.cardPostId), post: isPost(s) ? s : null, error: s && !isPost(s) ? s.error : null };
  });
  const page = await writePostLab(path.join(outDir, 'lab.html'), { labId, title: `Wild Card post lab · ${labId}`, items });
  log(`page: ${path.relative(process.cwd(), page)} · ${items.filter((i) => i.post).length} of ${items.length} posts · this run $${tally.costUsd.toFixed(4)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
