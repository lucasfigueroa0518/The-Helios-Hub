/**
 * One charter to one finished post (makers-contract.md §1): the writing node, the asset makers, the
 * composer (render-checked), the caption and the reviewer, then at most MAX_FIX_PASSES fix pass:
 * writer orders → the writer again in fix mode, then the composer again with every composer order;
 * the caption again when the words changed or the reviewer sent it an order; the review again. The last review's fails, the
 * render issues still present and every asset fallback taken become the post's flags. The asset
 * makers get the original's slides (recognized images are matched against them) and the picture deps
 * (live or stub), and a seeded post's own pictures, offered before any search; what they spend and the
 * recognized images they bank go on the post. Writes post.json into outDir.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import { cardImages } from '@/lib/wild-card/ideator/lookups';
import { errorText, StepError } from '@/lib/wild-card/ideator/loop';
import type { CallStats, PoolCard } from '@/lib/wild-card/ideator/types';
import { resolveImagePath, SpendCapError, type MessagesCreate, type ReadImage, type SpendTally } from '@/lib/wild-card/trend/llm';

import { makeAssets } from './assets';
import { withHeliosLine, writeCaption } from './caption';
import { composePost } from './composer';
import type { PictureDeps } from './images';
import { MAX_FIX_PASSES, type CheckGroup, type ComposerResult, type FixOrder, type MadeAsset, type Post, type RenderIssue, type Review, type Words } from './post-types';
import { renderFrames, type openBrowser } from './render';
import { reviewPost } from './reviewer';
import type { Charter } from './types';
import { sumStats, writeWords } from './writer';

export type RenderBrowser = Awaited<ReturnType<typeof openBrowser>>;

export const POST_FILE = 'post.json';

const GROUP_LABEL: Record<CheckGroup, string> = { factor: 'Working factor', weak_spots: 'Weak spot', facts: 'Facts', landing: 'Landing', limits: 'Limit', standing: 'Standing' };

/** A fix order as one line for the writer's or the composer's user message. */
export function orderLine(f: FixOrder): string {
  const where = [f.frame !== null ? `frame ${f.frame}` : null, f.element].filter(Boolean).join(' · ');
  return where ? `${where}: ${f.fix}` : f.fix;
}

/** The review page's flags: checks still failing, then render issues still present, then every asset fallback taken. */
export function postFlags(review: Review, issues: RenderIssue[], assets: readonly MadeAsset[] = []): string[] {
  return [
    ...review.checks.filter((c) => !c.pass).map((c) => `${GROUP_LABEL[c.group] ?? c.group} check failed: ${c.check} Note: ${c.note}`),
    ...issues.map((i) => `Render issue on frame ${i.frame}${i.element ? ` · ${i.element}` : ''} (${i.kind}): ${i.message}`),
    ...assets.filter((a) => a.status === 'fallback').map((a) => `Asset fallback · ${a.element}${a.frame !== null && a.frame !== undefined ? ` (frame ${a.frame})` : ''} · ${a.tool}: ${a.note}`),
    ...assets.filter((a) => a.standIn).map((a) => `Asset stand-in · ${a.element}${a.frame !== null && a.frame !== undefined ? ` (frame ${a.frame})` : ''} · ${a.tool}: ${a.standIn}`),
  ];
}

/** The inspiring post's slides as absolute paths, in order (recognized images are matched against them). */
export function originalSlides(card: PoolCard | null, rootDir: string): string[] {
  if (!card) return [];
  const base = path.join(rootDir, card.runDir);
  return (card.input.images?.files ?? []).map((f) => resolveImagePath(f, base));
}

const sameWords = (a: Words, b: Words) => JSON.stringify(a.slots) === JSON.stringify(b.slots);

export interface MakePostOptions {
  create: MessagesCreate;
  charter: Charter;
  /** The inspiring post's card; null when it is no longer in the pool or the archive. */
  card: PoolCard | null;
  /** The post's folder: frames, assets and post.json land here. */
  outDir: string;
  /** Repo root the card's runDir and the voice file are read from (default: cwd). */
  rootDir?: string;
  /** Reads the inspiring post's images (tests pass a stand-in). Frames are always read from disk. */
  readImage?: ReadImage;
  tally?: SpendTally;
  capUsd?: number;
  /** One browser for the whole run (render.ts openBrowser); the composer opens its own when absent. */
  browser?: RenderBrowser;
  /** How pictures are found, generated and picked: livePictureDeps({ create }) or stubPictureDeps() (images.ts). Always passed, so a test never reaches a live route by default. */
  pictures: PictureDeps;
  /** The recognized-image bank's root (default: rootDir); a stub run passes its lab folder. */
  bankRoot?: string;
  /**
   * A seeded post's own pictures (local files, e.g. the seed's uploads downloaded to the run folder):
   * the post's own materials, offered to every picture row before any stock, finder, search or
   * generation (assets.ts). Absent on a night post.
   */
  seedImages?: string[];
  now?: Date;
}

export async function makePost(o: MakePostOptions): Promise<Post> {
  const rootDir = o.rootDir ?? process.cwd();
  const c = o.charter;
  const stats: CallStats[] = [];
  let step = 'Inspiring post';
  const { create, tally, capUsd, browser } = o;
  try {
    await mkdir(o.outDir, { recursive: true });
    const images: Anthropic.ImageBlockParam[] = o.card ? (await cardImages(o.card, { readImage: o.readImage, rootDir })).images : [];

    step = 'Writer';
    const written = await writeWords({ create, charter: c, images, tally, capUsd });
    stats.push(written.stats);
    let words = written.words;

    step = 'Assets';
    const postId = `${c.id}-post`;
    const made = await makeAssets({ charter: c, outDir: o.outDir, root: rootDir, browser, postId, originalSlides: originalSlides(o.card, rootDir), pictures: o.pictures, bankRoot: o.bankRoot, seedImages: o.seedImages });
    const assets = made.assets;
    // Pictures are paid outside the model calls; the run's cap counts them too.
    if (tally && made.costUsd > 0) tally.costUsd += made.costUsd;

    step = 'Composer';
    let composed: ComposerResult = await composePost({ create, charter: c, words, assets, images, outDir: o.outDir, tally, capUsd, browser, root: rootDir });
    stats.push(composed.stats);

    step = 'Caption';
    const cap = await writeCaption({ create, charter: c, words, frames: composed.rendered, tally, capUsd, rootDir });
    stats.push(cap.stats);
    let caption = cap.caption;

    step = 'Reviewer';
    let review = await reviewPost({ create, charter: c, words, caption, frames: composed.rendered, images, tally, capUsd });
    stats.push(review.stats);
    let firstReview: Review | null = null;
    const passFlags: string[] = [];

    for (let pass = 0; pass < MAX_FIX_PASSES; pass++) {
      if (!review.checks.some((x) => !x.pass) || !review.fixes.length) break;
      const writerOrders = review.fixes.filter((f) => f.to === 'writer').map(orderLine);
      const composerOrders = review.fixes.filter((f) => f.to === 'composer').map(orderLine);
      const captionOrders = review.fixes.filter((f) => f.to === 'caption').map(orderLine);
      firstReview = review;
      const before = { words, composed, caption, review };
      let reRendered = false;
      try {
      let wordsChanged = false;
      if (writerOrders.length) {
        step = 'Writer (fix)';
        const fixed = await writeWords({ create, charter: c, images, fix: { words, orders: writerOrders }, tally, capUsd });
        stats.push(fixed.stats);
        wordsChanged = !sameWords(words, fixed.words);
        words = fixed.words;
      }
      if (wordsChanged || composerOrders.length) {
        step = 'Composer (fix)';
        reRendered = true;
        composed = await composePost({ create, charter: c, words, assets, images, outDir: o.outDir, fixOrders: composerOrders, tally, capUsd, browser, root: rootDir });
        stats.push(composed.stats);
      }
      if (wordsChanged || captionOrders.length) {
        step = 'Caption (fix)';
        const fix = captionOrders.length ? { caption, orders: captionOrders } : undefined;
        const again = await writeCaption({ create, charter: c, words, frames: composed.rendered, fix, tally, capUsd, rootDir });
        stats.push(again.stats);
        caption = again.caption;
      }
      step = 'Reviewer (fix)';
      review = await reviewPost({ create, charter: c, words, caption, frames: composed.rendered, images, tally, capUsd });
      stats.push(review.stats);
      } catch (e) {
        // A post is never blocked: a failed fix pass ships the first version, flagged.
        if (e instanceof SpendCapError) throw e;
        if (e instanceof StepError) stats.push(e.stats);
        ({ words, composed, caption, review } = before);
        firstReview = null;
        // The fix composer may have overwritten the frames on disk: draw the first version again.
        if (reRendered) await renderFrames({ frames: composed.frames, charter: c, words, outDir: o.outDir, browser, root: rootDir });
        passFlags.push(`The fix pass failed at ${step} (${errorText(e)}); the first version ships, with the first review's flags.`);
      }
    }

    const post: Post = {
      id: postId,
      charterId: c.id,
      briefId: c.briefId,
      cardPostId: c.cardPostId,
      createdAt: (o.now ?? new Date()).toISOString(),
      charter: c,
      words,
      assets,
      composed,
      // The Helios line is appended here, after every fix pass, so the reviewer and fixes never touch it.
      caption: withHeliosLine(caption, postId),
      review,
      firstReview,
      flags: [...passFlags, ...postFlags(review, composed.issues, assets)],
      recognized: { added: made.recognized.added, wanted: made.recognized.wanted },
      // Model calls plus what the pictures cost (generation, edits, vision picks).
      costUsd: stats.reduce((s, x) => s + x.costUsd, 0) + made.costUsd,
      stats,
    };
    await writeFile(path.join(o.outDir, POST_FILE), JSON.stringify(post, null, 2));
    return post;
  } catch (e) {
    if (e instanceof SpendCapError) throw e;
    const spent = e instanceof StepError ? [...stats, e.stats] : stats;
    throw new StepError(`${step}: ${errorText(e)}`, sumStats('makers', spent), e instanceof StepError ? e.calls : [], { cause: e });
  }
}
