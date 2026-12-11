/**
 * One idea to one waiting post, the way the night, a seed and "Make it" all make it: the Opus fact
 * check + brief → the architect's charter → the makers (makePost) → the frames as JPEGs in the
 * bucket → the posts row (`waiting`, good_until from the brief, inserted only once its frames are stored) → the
 * spine item. A seed that names a format refuses a brief of any other format. Each paid step
 * reserves its estimate against the job's cap before it starts, as the labs do; a step that would
 * pass the cap stops the job (CapStop) with nothing more spent. Any other failure is the idea's
 * (MakeFailure): the caller marks it failed and hands its turn on; nothing here retries.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { writeBrief } from '@/lib/wild-card/ideator/brief';
import { errorText, StepError } from '@/lib/wild-card/ideator/loop';
import { addBriefLog, markUsed } from '@/lib/wild-card/ideator/pool';
import { BRAINSTORM_SEARCHES, BRIEF_MODEL_DEFAULT, WEB_SEARCHES_PER_NIGHT, type ArchivedCard, type Brief, type Idea, type PoolCard } from '@/lib/wild-card/ideator/types';
import type { PictureDeps } from '@/lib/wild-card/generator/images';
import type { Post } from '@/lib/wild-card/generator/post-types';
import { SpendCapError, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';
import type { TrendStore } from '@/lib/wild-card/trend/store';
import type { NewCostEvent } from '@/lib/wild-card/db/costs';
import type { FrameRef, PostFormatHub, PostSource } from '@/lib/wild-card/db/types';

import type { Engine, HubDb } from './deps';
import { storePostFrames } from './frames';

/** Rough prices, reserved before each step (the labs' numbers: charter lab $0.70, post lab $1.60). */
export const TREND_ESTIMATE_USD = 1.0;
/** The trend step's own cap: decision 4 puts trend + cards at about $1. */
export const TREND_CAP_USD = 2.0;
/** Brainstorm + critic on Sonnet. */
export const IDEAS_ESTIMATE_USD = 0.6;
/** The Opus fact check + brief. */
export const BRIEF_ESTIMATE_USD = 0.4;
export const CHARTER_ESTIMATE_USD = 0.7;
export const POST_ESTIMATE_USD = 1.6;
/** The brief's web searches: what the night's budget leaves after the brainstorm's share. */
export const BRIEF_SEARCHES = WEB_SEARCHES_PER_NIGHT - BRAINSTORM_SEARCHES;

/** A step would pass the job's cap: the job stops here; the idea is not to blame. */
export class CapStop extends Error {
  constructor(readonly step: string, capUsd: number, spentUsd: number) {
    super(`stopped before the ${step} at the $${capUsd.toFixed(2)} cap ($${spentUsd.toFixed(2)} spent)`);
    this.name = 'CapStop';
  }
}

/** The idea could not be made (a brief that does not stand, a failed charter or post). */
export class MakeFailure extends Error {
  constructor(readonly step: 'brief' | 'charter' | 'post' | 'frames', message: string) {
    super(`${step}: ${message}`);
    this.name = 'MakeFailure';
  }
}

/** Refuse a step whose estimate would take the job past its cap. */
export function reserve(tally: SpendTally, capUsd: number, estimateUsd: number, step: string): void {
  if (tally.costUsd + estimateUsd > capUsd + 1e-9) throw new CapStop(step, capUsd, tally.costUsd);
}

/** The New York date of an instant (the contract's "today"). */
export function nyToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The card an idea borrows from: the pool's, else its newest archived copy; null when neither holds it. */
export function cardOf(store: TrendStore, archive: readonly ArchivedCard[], postId: string | null): PoolCard | null {
  if (!postId) return null;
  return store.cardPool.find((c) => c.postId === postId) ?? [...archive].reverse().find((c) => c.postId === postId) ?? null;
}

const safe = (key: string) => key.replace(/[^a-z0-9_-]+/gi, '_');

/** A seed as the makers read it: its text for the brief, its pictures, and the format Lucas asked for (null: the agent picks). */
export interface SeedContext {
  id: string;
  text: string;
  images: string[];
  format: PostFormatHub | null;
}

export interface MadeOne {
  postId: string;
  brief: Brief;
  post: Post;
  costUsd: number;
}

export interface MakeOneOptions {
  db: HubDb;
  engine: Engine;
  create: MessagesCreate;
  tally: SpendTally;
  capUsd: number;
  dataDir: string;
  rootDir: string;
  now: Date;
  /** The night's date the brief is written for (NY date). */
  night: string;
  /** The idea as the brief reads it (its id is the per-job id, e.g. idea-1). */
  idea: Idea;
  ideaRowId: string;
  seed: SeedContext | null;
  source: PostSource;
  /** The trend store, loaded by the caller: a made post's card leaves the pool as used and its brief joins the log. The caller saves it. */
  store: TrendStore;
  archive: ArchivedCard[];
  /** Cards that left the pool here (used), for the caller to append to the archive. */
  left: ArchivedCard[];
  /** The architect's system prompt, built once per job. */
  architectSystem: string;
  pictures: PictureDeps;
  runId: string | null;
  log: (line: string) => void;
}

/** Makes one idea into a waiting post. Throws CapStop (stop the job), MakeFailure (the idea failed) or SpendCapError. */
export async function makeOne(o: MakeOneOptions): Promise<MadeOne> {
  const { db, engine, create, tally, capUsd, now } = o;
  const card = cardOf(o.store, o.archive, o.idea.cardPostId);
  const costs: NewCostEvent[] = [];
  const cost = (stage: string, usd: number, vendor: NewCostEvent['vendor'] = 'anthropic') => costs.push({ runId: o.runId, vendor, stage, usd });
  // Each step reserves itself and every step still after it, so a post is only begun when it can be finished.
  const step = async <T>(name: MakeFailure['step'], estimate: number, run: () => Promise<T>): Promise<T> => {
    if (estimate > 0) reserve(tally, capUsd, estimate, name);
    try {
      return await run();
    } catch (e) {
      if (e instanceof SpendCapError || e instanceof CapStop) throw e;
      if (e instanceof StepError) cost(name, e.stats.costUsd);
      throw new MakeFailure(name, errorText(e));
    }
  };

  try {
    const briefR = await step('brief', BRIEF_ESTIMATE_USD + CHARTER_ESTIMATE_USD + POST_ESTIMATE_USD, () =>
      writeBrief({ create, model: BRIEF_MODEL_DEFAULT, idea: o.idea, card, night: o.night, seed: o.seed?.text ?? null, searchBudget: BRIEF_SEARCHES, tally, capUsd, rootDir: o.rootDir }),
    );
    cost('brief', briefR.stats.costUsd);
    const brief = briefR.brief;
    brief.id = `${o.night}-${now.toISOString().slice(11, 19).replace(/:/g, '')}-${o.idea.id}`;
    if (!brief.stands) throw new MakeFailure('brief', `the brief does not stand without the facts it dropped (${brief.droppedFacts.map((f) => f.claim).join('; ').slice(0, 300) || 'none listed'})`);
    // A seed's format is Lucas's call (decision 11): a brief of another format is not made.
    if (o.seed?.format && brief.format !== o.seed.format) throw new MakeFailure('brief', `the seed asks for a ${o.seed.format}, but the brief is a ${brief.format}`);

    const charterR = await step('charter', CHARTER_ESTIMATE_USD + POST_ESTIMATE_USD, () =>
      engine.writeCharter({ create, sources: engine.architectSources, brief, card, tally, capUsd, system: o.architectSystem, rootDir: o.rootDir, now }),
    );
    cost('charter', charterR.stats.costUsd);

    const outDir = path.join(o.dataDir, 'posts', o.night, safe(brief.id));
    const post = await step('post', POST_ESTIMATE_USD, () =>
      engine.makePost({ create, charter: charterR.charter, card, outDir, rootDir: o.rootDir, tally, capUsd, pictures: o.pictures, seedImages: o.seed?.images.length ? o.seed.images : undefined, now }),
    );
    const pictureUsd = post.assets.reduce((s, a) => s + (a.costUsd ?? 0), 0);
    cost('post', post.costUsd - pictureUsd);
    cost('pictures', pictureUsd, 'other');

    const costUsd = briefR.stats.costUsd + charterR.stats.costUsd + post.costUsd;
    const format: PostFormatHub = brief.format === 'photo' ? 'photo' : 'carousel';
    // The frames go up first, under the post's id; the row is written only once they are stored, so a failed upload
    // leaves no waiting post without frames.
    const postId = randomUUID();
    let frames: FrameRef[];
    try {
      frames = await storePostFrames(postId, post.composed.rendered.map((r) => r.png), { upload: engine.upload });
    } catch (e) {
      throw new MakeFailure('frames', errorText(e));
    }
    await db.insertPost(
      {
        ideaId: o.ideaRowId,
        seedId: o.seed?.id ?? null,
        source: o.source,
        format,
        brief,
        post,
        caption: post.caption,
        frames,
        goodUntil: brief.goodUntil ?? null,
        reviewState: 'waiting',
        archiveReason: null,
        approvedAt: null,
        archivedAt: null,
        postedAt: null,
        contentItemId: null,
        costUsd,
      },
      postId,
    );
    try {
      const contentItemId = await db.ensureContentItem({ nativeRef: postId, ideaRef: `wild_card:idea:${o.ideaRowId}` });
      await db.updatePost(postId, { contentItemId });
    } catch (e) {
      // The row exists but is not on the spine: it leaves the stock at once, with why, and stays visible.
      await db.setReviewState(postId, 'archived', `not put on the hub's calendar: ${errorText(e)}`.slice(0, 500), 'night').catch(() => undefined);
      throw new MakeFailure('frames', errorText(e));
    }

    // The made post's card leaves the pool as used, and its brief joins the log the critic checks overlap against.
    if (brief.cardPostId) {
      const r = markUsed(o.store.cardPool, brief.cardPostId, brief.id, now);
      o.store.cardPool = r.pool;
      if (r.left) o.left.push(r.left);
    }
    o.store.briefLog = addBriefLog(o.store.briefLog, { id: brief.id, night: brief.night, title: brief.title, cardPostId: brief.cardPostId }, now);
    o.log(`made "${brief.title}" → post ${postId}${brief.goodUntil ? ` (good until ${brief.goodUntil})` : ' (evergreen)'}, $${costUsd.toFixed(3)}`);
    return { postId, brief, post, costUsd };
  } finally {
    await db.recordCosts(costs).catch((e) => o.log(`cost events not recorded: ${errorText(e)}`));
  }
}
