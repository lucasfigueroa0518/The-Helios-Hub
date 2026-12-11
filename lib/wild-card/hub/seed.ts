/**
 * Lucas's clicks, run by the worker (hub-wiring.md decisions 7, 9–12, 15):
 *
 * - runWildCardSeed: a seed (topic, link, format, notes, images) → a seeded brainstorm + critic → the
 *   best idea made at once (brief → charter → post), under seed_cap_usd. The seed's images are
 *   downloaded to the run folder and offered to the makers as the post's own pictures, first.
 * - makeIdeaNow: "Make it" on a pooled idea, under seed_cap_usd (a seeded idea keeps its seed).
 * - revisePost: a note on the caption, one frame or the whole post remakes only what it touches
 *   (writer, composer, caption in fix mode, then the reviewer). The version before it is kept in the
 *   revise run's payload (`previous`) and its frames stay in the bucket, so undoRevise restores it.
 *
 * Seeds and "Make it" spend from their own cap, never the night's; a made post waits for approval
 * and counts toward the stock like any other.
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import { cardImages } from '@/lib/wild-card/ideator/lookups';
import { errorText, StepError } from '@/lib/wild-card/ideator/loop';
import type { ArchivedCard, CallStats, Idea } from '@/lib/wild-card/ideator/types';
import { orderLine, postFlags } from '@/lib/wild-card/generator/make-post';
import type { ComposerResult, Post, RenderedFrame } from '@/lib/wild-card/generator/post-types';
import { SpendCapError } from '@/lib/wild-card/trend/llm';
import type { FrameRef, WildCardSeedRow } from '@/lib/wild-card/db/types';
import type { PartRef } from '@/lib/revisions/types';

import { dbHub, liveEngine, type Engine, type HubDb, type JobBase } from './deps';
import { storePostFrames } from './frames';
import { CapStop, cardOf, IDEAS_ESTIMATE_USD, makeOne, nyToday, reserve, type SeedContext } from './make';
import { brainstormIdeas, pillarsFor, rankIdeas, saveStore, upkeepCards } from './night';

type Resolved = { db: HubDb; engine: Engine; rootDir: string; log: (line: string) => void; now: Date };

async function resolve(o: JobBase & { now?: Date }, label: string): Promise<Resolved> {
  return {
    db: o.db ?? dbHub(o.q),
    engine: o.engine ?? (await liveEngine()),
    rootDir: o.rootDir ?? process.cwd(),
    log: o.log ?? ((line: string) => console.log(`[wild-card ${label}] ${line}`)),
    now: o.now ?? new Date(),
  };
}

// ---------- the seed's own context ----------

/** The seed as the brainstorm and the brief read it ("Tonight's topic, from Lucas: …"). */
export function seedText(seed: Pick<WildCardSeedRow, 'topic' | 'link' | 'format' | 'notes'>, images: number): string {
  return [
    seed.topic.trim(),
    seed.link ? `Link: ${seed.link.trim()}` : null,
    seed.notes?.trim() ? `Lucas's notes: ${seed.notes.trim()}` : null,
    seed.format ? `Format: ${seed.format === 'photo' ? 'one photo' : 'a carousel'}.` : null,
    images ? `Lucas attached ${images} picture${images === 1 ? '' : 's'} of it; the post uses them as its own pictures.` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/** The seed's images from the bucket into dataDir/seeds/<seedId>/, in order (an image that won't download is skipped, logged). */
export async function downloadSeedImages(engine: Engine, seed: Pick<WildCardSeedRow, 'id' | 'imagePaths'>, dataDir: string, log: (line: string) => void): Promise<string[]> {
  const dir = path.join(dataDir, 'seeds', seed.id);
  const out: string[] = [];
  for (const [i, objectPath] of seed.imagePaths.entries()) {
    try {
      const bytes = await engine.download(objectPath);
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${i + 1}${path.extname(objectPath).toLowerCase() || '.jpg'}`);
      await writeFile(file, bytes);
      out.push(file);
    } catch (e) {
      log(`seed image ${objectPath} could not be downloaded: ${errorText(e)}`);
    }
  }
  return out;
}

async function seedContext(r: Resolved, seedId: string | null, dataDir: string): Promise<SeedContext | null> {
  if (!seedId) return null;
  const seed = await r.db.getSeed(seedId);
  if (!seed) return null;
  const images = await downloadSeedImages(r.engine, seed, dataDir, r.log);
  return { id: seed.id, text: seedText(seed, images.length), images, format: seed.format };
}

// ---------- a seed ----------

export async function runWildCardSeed(o: JobBase & { seedId: string; now?: Date }): Promise<{ postId: string | null; costUsd: number; ideaId: string | null; failures: { ideaId: string; error: string }[]; warnings: string[] }> {
  const r = await resolve(o, 'seed');
  const { db, engine, now, log } = r;
  const { create, tally, settings } = o;
  const cap = settings.seedCapUsd;
  const seedRow = await db.getSeed(o.seedId);
  if (!seedRow) throw new Error(`no seed ${o.seedId}`);
  const today = nyToday(now);
  const warnings: string[] = [];
  const failures: { ideaId: string; error: string }[] = [];
  const images = await downloadSeedImages(engine, seedRow, o.dataDir, log);
  const seed: SeedContext = { id: seedRow.id, text: seedText(seedRow, images.length), images, format: seedRow.format };

  const store = await db.loadTrendStore();
  const archive: ArchivedCard[] = await db.readCardArchive();
  const left: ArchivedCard[] = [];
  upkeepCards(store, now, left);
  try {
    reserve(tally, cap, IDEAS_ESTIMATE_USD, 'idea step');
    const ideas = await brainstormIdeas({ create, engine, store, archive, night: today, now, seed: seed.text, seedFormat: seed.format, tally, capUsd: cap, rootDir: r.rootDir, warnings });
    if (!ideas.length) throw new Error(`the seeded brainstorm found no ideas${warnings.length ? ` (${warnings.join('; ')})` : ''}`);
    const pillars = await pillarsFor(engine.sources, store, now, warnings);
    const critic = await rankIdeas({ create, ideas, pillars, tally, capUsd: cap, warnings });
    // A failed critic still leaves Lucas's ideas: they are tried in the brainstorm's order.
    const ranked: { idea: Idea; why: string }[] = critic
      ? critic.ranking.map((x) => ({ idea: ideas.find((i) => i.id === x.ideaId)!, why: x.why }))
      : ideas.map((idea) => ({ idea, why: 'the critic failed; brainstorm order' }));
    const cuts = critic ? critic.cuts.map((c) => ({ idea: ideas.find((i) => i.id === c.ideaId)!, why: `${c.reason}: ${c.detail}` })) : [];
    // The seed's ideas are recorded with it; they wait to be made in rank order and never join the night's pool.
    const ids = await db.insertIdeas([
      ...ranked.map((x, i) => ({ idea: x.idea, night: today, seedId: seed.id, rank: i + 1, rankWhy: x.why, state: 'make_requested' as const, momentUntil: x.idea.momentUntil ?? null })),
      ...cuts.map((x) => ({ idea: x.idea, night: today, seedId: seed.id, rank: null, rankWhy: x.why, state: 'cut' as const, momentUntil: x.idea.momentUntil ?? null })),
    ]);
    const pictures = engine.pictures({ create, tally, capUsd: cap });
    const architectSystem = await engine.architectSystem();
    let made: { postId: string; ideaId: string } | null = null;
    let stopped: string | null = null;
    for (const [i, x] of ranked.entries()) {
      const rowId = ids[i]!;
      if (made || stopped) {
        await db.updateIdea(rowId, { state: 'expired', rank: null, rankWhy: `${x.why} · ${made ? 'the seed made another of its ideas' : `the seed stopped: ${stopped}`}` });
        continue;
      }
      await db.updateIdea(rowId, { state: 'making' });
      try {
        const one = await makeOne({ db, engine, create, tally, capUsd: cap, dataDir: o.dataDir, rootDir: r.rootDir, now, night: today, idea: x.idea, ideaRowId: rowId, seed, source: 'seed', store, archive, left, architectSystem, pictures, runId: o.runId ?? null, log });
        await db.updateIdea(rowId, { state: 'made', postId: one.postId, rank: null });
        made = { postId: one.postId, ideaId: rowId };
      } catch (e) {
        if (e instanceof CapStop || e instanceof SpendCapError) {
          stopped = e.message;
          await db.updateIdea(rowId, { state: 'expired', rank: null, rankWhy: `${x.why} · the seed stopped: ${stopped}` });
          continue;
        }
        failures.push({ ideaId: rowId, error: errorText(e) });
        await db.updateIdea(rowId, { state: 'failed', rank: null, rankWhy: `${x.why} · failed: ${errorText(e)}`.slice(0, 1000) });
      }
    }
    if (made) await db.updateSeed(seed.id, { ideaId: made.ideaId, postId: made.postId });
    if (!made) throw new Error(stopped ?? `every idea from the seed failed: ${failures.map((f) => f.error).join(' | ').slice(0, 1500)}`);
    return { postId: made.postId, costUsd: tally.costUsd, ideaId: made.ideaId, failures, warnings };
  } finally {
    await saveStore(db, store, left);
  }
}

// ---------- "Make it" ----------

export async function makeIdeaNow(o: JobBase & { ideaId: string; now?: Date }): Promise<{ postId: string | null; costUsd: number }> {
  const r = await resolve(o, 'make-now');
  const { db, engine, now, log } = r;
  const { create, tally, settings } = o;
  const cap = settings.seedCapUsd;
  const row = await db.getIdea(o.ideaId);
  if (!row) throw new Error(`no idea ${o.ideaId}`);
  if (!(await db.moveIdeaState(row.id, ['make_requested', 'pooled'], 'making'))) throw new Error(`idea ${row.id} is ${row.state}, not waiting to be made`);
  const today = nyToday(now);
  const store = await db.loadTrendStore();
  const archive = await db.readCardArchive();
  const left: ArchivedCard[] = [];
  try {
    const seed = await seedContext(r, row.seedId, o.dataDir);
    const one = await makeOne({
      db, engine, create, tally, capUsd: cap, dataDir: o.dataDir, rootDir: r.rootDir, now, night: today,
      idea: { ...row.idea, id: 'idea-1', momentUntil: row.momentUntil }, ideaRowId: row.id, seed, source: 'make_now',
      store, archive, left, architectSystem: await engine.architectSystem(), pictures: engine.pictures({ create, tally, capUsd: cap }), runId: o.runId ?? null, log,
    });
    await db.updateIdea(row.id, { state: 'made', postId: one.postId, rank: null });
    return { postId: one.postId, costUsd: tally.costUsd };
  } catch (e) {
    // Stopped at the cap before anything was made: a pool idea goes back to the pool untouched; a seed's idea never
    // joins the night's pool, so it expires (as runWildCardSeed's own stopped ideas do).
    if (e instanceof CapStop || e instanceof SpendCapError) {
      await db.updateIdea(row.id, row.seedId ? { state: 'expired', rank: null, rankWhy: `"Make it" stopped: ${errorText(e)}`.slice(0, 1000) } : { state: 'pooled' });
    }
    else await db.updateIdea(row.id, { state: 'failed', rank: null, rankWhy: `"Make it" failed: ${errorText(e)}`.slice(0, 1000) });
    throw e;
  } finally {
    await saveStore(db, store, left);
  }
}

// ---------- revise ----------

/** Rough prices of the fix-mode makers, reserved before each (writer and composer Opus/Sonnet with the post's images). */
export const REVISE_ESTIMATES = { writer: 0.15, composer: 0.3, caption: 0.05, reviewer: 0.15 } as const;

/** What a revise touches: the caption, one frame (1-based), or the whole post. */
export type ReviseScope = { kind: 'caption' } | { kind: 'frame'; n: number } | { kind: 'post' };

export function reviseScope(part: PartRef | null): ReviseScope {
  if (!part) return { kind: 'post' };
  if (part.kind === 'caption') return { kind: 'caption' };
  const n = Number(part.key);
  if (part.kind === 'frame' && Number.isInteger(n) && n >= 1) return { kind: 'frame', n };
  return { kind: 'post' };
}

/** The version a revise replaced, kept in its run's payload for Undo. */
export interface PreviousVersion {
  caption: string;
  frames: FrameRef[];
  post: Post | null;
}

/** Frame numbers whose HTML changed (or that are new) between two composer results. */
export function changedFrames(before: Pick<ComposerResult, 'frames'>, after: Pick<ComposerResult, 'frames'>): number[] {
  const old = new Map(before.frames.map((f) => [f.n, f.html]));
  return after.frames.filter((f) => old.get(f.n) !== f.html).map((f) => f.n);
}

const exists = (file: string) => stat(file).then(() => true, () => false);

export async function revisePost(o: JobBase & { postId: string; part: PartRef | null; instruction: string; now?: Date }): Promise<{ costUsd: number }> {
  const r = await resolve(o, 'revise');
  const { db, engine, now, log } = r;
  const { create, tally, settings } = o;
  const cap = settings.seedCapUsd;
  const start = tally.costUsd;
  const instruction = o.instruction.trim();
  if (!instruction) throw new Error('a revise needs an instruction');
  const row = await db.getPost(o.postId);
  if (!row?.post) throw new Error(`post ${o.postId} has no made post to revise`);
  const p = row.post;
  const scope = reviseScope(o.part);
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15);
  const revDir = path.join(o.dataDir, 'revisions', row.id, stamp);
  const run = o.runId ? await db.getRun(o.runId) : ((await db.listRuns({ kinds: ['revise'], states: ['running'], ref: row.id }))[0] ?? null);

  // The inspiring post's slides, when its card is still on this machine.
  let images: Anthropic.ImageBlockParam[] = [];
  try {
    const store = await db.loadTrendStore();
    const card = cardOf(store, await db.readCardArchive(), p.cardPostId);
    if (card) images = (await cardImages(card, { rootDir: r.rootDir })).images;
  } catch (e) {
    log(`the inspiring post's slides could not be read: ${errorText(e)}`);
  }

  // The frames as they stand: on disk where the post was made, else from the bucket.
  let rendered: RenderedFrame[] = p.composed.rendered;
  if (!(await Promise.all(rendered.map((f) => exists(f.png)))).every(Boolean)) {
    const dir = path.join(revDir, 'before');
    await mkdir(dir, { recursive: true });
    rendered = [];
    for (const [i, f] of row.frames.entries()) {
      const file = path.join(dir, `frame-${i + 1}.jpg`);
      await writeFile(file, await engine.download(f.path));
      rendered.push({ n: i + 1, png: file });
    }
  }

  const note = `Lucas's note: ${instruction}`;
  const order = orderLine({ to: 'writer', frame: scope.kind === 'frame' ? scope.n : null, element: null, fix: note });
  const stats: CallStats[] = [];
  const step = async <T>(name: keyof typeof REVISE_ESTIMATES, fn: () => Promise<T>): Promise<T> => {
    reserve(tally, cap, REVISE_ESTIMATES[name], `revise ${name}`);
    try {
      return await fn();
    } catch (e) {
      if (e instanceof StepError) stats.push(e.stats);
      throw e;
    }
  };

  let words = p.words;
  let composed = p.composed;
  let caption = p.caption;
  if (scope.kind === 'caption') {
    const c = await step('caption', () => engine.writeCaption({ create, charter: p.charter, words, frames: rendered, fix: { caption, orders: [note] }, tally, capUsd: cap, rootDir: r.rootDir }));
    stats.push(c.stats);
    caption = c.caption;
  } else {
    const missing = p.assets.filter((a) => a.status === 'ready' && a.file).map((a) => a.file!);
    const gone = (await Promise.all(missing.map(async (f) => ((await exists(f)) ? null : f)))).filter(Boolean);
    if (gone.length) throw new Error(`this post's working files are not on this machine (${gone.length} assets, e.g. ${gone[0]}); only its caption can be revised here`);
    const w = await step('writer', () => engine.writeWords({ create, charter: p.charter, images, fix: { words, orders: [order] }, tally, capUsd: cap }));
    stats.push(w.stats);
    const wordsChanged = JSON.stringify(w.words.slots) !== JSON.stringify(words.slots);
    words = w.words;
    composed = await step('composer', () => engine.composePost({ create, charter: p.charter, words, assets: p.assets, images, outDir: revDir, fixOrders: [order], tally, capUsd: cap, root: r.rootDir }));
    stats.push(composed.stats);
    if (wordsChanged || scope.kind === 'post') {
      const c = await step('caption', () =>
        engine.writeCaption({ create, charter: p.charter, words, frames: composed.rendered, fix: scope.kind === 'post' ? { caption, orders: [note] } : undefined, tally, capUsd: cap, rootDir: r.rootDir }),
      );
      stats.push(c.stats);
      caption = c.caption;
    }
  }
  const framesNow = scope.kind === 'caption' ? rendered : composed.rendered;
  const review = await step('reviewer', () => engine.reviewPost({ create, charter: p.charter, words, caption, frames: framesNow, images, tally, capUsd: cap }));
  stats.push(review.stats);

  // Only frames whose HTML changed go to the bucket, under a fresh name; the others keep their files.
  let frames = row.frames;
  if (scope.kind !== 'caption') {
    const changed = changedFrames(p.composed, composed);
    const byN = new Map(composed.rendered.map((f) => [f.n, f.png]));
    const stored = await storePostFrames(row.id, changed.map((n) => byN.get(n)!), { upload: engine.upload, numbers: changed, tag: `r${stamp}` });
    const next = [...frames];
    changed.forEach((n, i) => (next[n - 1] = stored[i]!));
    frames = next.slice(0, composed.rendered.length);
    log(`revise ${row.id}: frames ${changed.join(', ') || 'none'} changed`);
  }

  const spent = tally.costUsd - start;
  const revised: Post = {
    ...p,
    words,
    composed,
    caption,
    review,
    firstReview: null,
    flags: postFlags(review, composed.issues, p.assets),
    costUsd: p.costUsd + spent,
    stats: [...p.stats, ...stats],
  };
  // Undo may have come while this ran (lib/revisions/descriptions/wild-card.ts marks the run undone): then nothing is
  // written, so the Undo stands. The run is read again for that, and its payload kept as it is now.
  const latest = run ? await db.getRun(run.id) : null;
  if (latest?.payload.undoneAt) {
    log(`revise ${row.id}: undone while it ran, so the remake is dropped`);
    await db.recordCosts([{ runId: run!.id, vendor: 'anthropic', stage: 'revise', usd: spent }]).catch(() => undefined);
    return { costUsd: spent };
  }
  const previous: PreviousVersion = { caption: row.caption, frames: row.frames, post: row.post };
  if (run) await db.updateRun(run.id, { payload: { ...(latest ?? run).payload, previous, scope } });
  else log(`revise ${row.id}: no running revise run found, so this version can't be undone`);
  await db.updatePost(row.id, { post: revised, caption, frames, costUsd: row.costUsd + spent });
  await db.logReview(row.id, 'revise', `${scope.kind === 'frame' ? `frame ${scope.n}` : scope.kind}: ${instruction}`.slice(0, 1000), null);
  await db.recordCosts([{ runId: run?.id ?? null, vendor: 'anthropic', stage: 'revise', usd: spent }]).catch(() => undefined);
  return { costUsd: spent };
}

/** Puts back the version a revise run replaced (its payload's `previous`); its cost stays spent. */
export async function undoRevise(o: { q: JobBase['q']; runId: string; db?: HubDb; by?: string | null }): Promise<void> {
  const db = o.db ?? dbHub(o.q);
  const run = await db.getRun(o.runId);
  const previous = run?.payload.previous as PreviousVersion | undefined;
  if (!run?.ref || !previous) throw new Error(`revise run ${o.runId} has no version to undo`);
  if (run.payload.undoneAt) throw new Error(`revise run ${o.runId} was already undone`);
  await db.updatePost(run.ref, { post: previous.post, caption: previous.caption, frames: previous.frames });
  await db.logReview(run.ref, 'revise', `undo: ${String(run.payload.instruction ?? '').slice(0, 900)}`, o.by ?? null);
  await db.updateRun(run.id, { payload: { ...run.payload, undoneAt: new Date().toISOString() } });
}
