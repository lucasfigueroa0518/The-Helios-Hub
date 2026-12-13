/**
 * The ideator's night as both runners run it (scripts/wild_card_trend.ts stage "ideate" and
 * scripts/wild_card_ideator.ts): pool upkeep, the three calls, then the pool and brief-log changes
 * the brief implies. The store and the archive are the only things written; the caller saves the
 * store file.
 */
import path from 'node:path';

import { judgeWithHaiku } from '@/lib/wild-card/trend/judge/haiku';
import { buildJudgePrefix } from '@/lib/wild-card/trend/judge/prefix';
import { judgeQuestions, QUESTION_SET_VERSION } from '@/lib/wild-card/trend/judge/questions';
import { SpendCapError, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';
import type { TrendStore } from '@/lib/wild-card/trend/store';

import {
  addBriefLog,
  ageDaysAt,
  appendArchive,
  archivePath,
  dontCopyFrom,
  markUsed,
  readArchive,
  upkeep,
} from './pool';
import { runIdeator } from './run';
import type { ArchivedCard, IdeatorNight, IdeatorOptions, PoolCard } from './types';

/** Rough price of one ideator night (brainstorm + critic on Sonnet, brief on Opus), for the runner's cap check. */
export const IDEATOR_ESTIMATE_USD = 1.0;

export interface UpkeepOutcome {
  left: ArchivedCard[];
  stale: string[];
}

/** Re-scores the pool at today's age; cards that leave go to the archive. Free. */
export async function upkeepPool(store: TrendStore, storePath: string, now: Date, questionSet: string): Promise<UpkeepOutcome> {
  const r = upkeep(store.cardPool, now, questionSet);
  store.cardPool = r.pool;
  if (r.left.length) await appendArchive(archivePath(storePath), r.left);
  return { left: r.left, stale: r.stale };
}

export interface IdeateArgs extends Omit<IdeatorOptions, 'pool' | 'dontCopy' | 'briefLog'> {
  store: TrendStore;
  storePath: string;
}

export interface IdeateOutcome {
  night: IdeatorNight;
  /** The card the brief used, now archived; null when the brief had no card or none stood. */
  used: ArchivedCard | null;
}

/** Why tonight has nothing to ideate from, or null when it does. The runners skip the cap check on it. */
export function ideateSkipReason(pool: readonly PoolCard[], seed: string | null): string | null {
  return pool.length || seed ? null : 'the pool is empty and there is no seed, so the ideator did not run';
}

/**
 * Runs the brainstorm, critic and brief on the current pool. When a brief stands, its card leaves
 * the pool as used and the brief joins the log the critic checks overlap against.
 */
export async function ideate(a: IdeateArgs): Promise<IdeateOutcome> {
  const { store, storePath, ...opts } = a;
  const archiveFile = archivePath(storePath);
  const skip = ideateSkipReason(store.cardPool, a.seed);
  if (skip) {
    const night: IdeatorNight = { night: a.night, seed: a.seed, poolSize: 0, brainstorm: null, critic: null, briefs: [], brief: null, failures: [], warnings: [skip], costUsd: 0, searches: 0 };
    return { night, used: null };
  }
  const archive = await readArchive(archiveFile);
  const night = await runIdeator({
    ...opts,
    pool: store.cardPool,
    dontCopy: dontCopyFrom(archive, store.cardPool),
    briefLog: store.briefLog,
  });
  // Ids unique per run, so a second run the same night (a re-run, a seeded night) never replaces a log entry.
  const stamp = a.now.toISOString().slice(11, 19).replace(/:/g, '');
  for (const r of night.briefs) r.brief.id = `${r.brief.night}-${stamp}-${r.brief.ideaId}`;
  let used: ArchivedCard | null = null;
  const brief = night.brief;
  if (brief) {
    if (brief.cardPostId) {
      const r = markUsed(store.cardPool, brief.cardPostId, brief.id, a.now);
      store.cardPool = r.pool;
      used = r.left;
      if (used) await appendArchive(archiveFile, [used]);
    }
    store.briefLog = addBriefLog(store.briefLog, { id: brief.id, night: brief.night, title: brief.title, cardPostId: brief.cardPostId }, a.now);
  }
  return { night, used };
}

/** Haiku's price per post, for the cap check before a re-judge. */
export const REJUDGE_ESTIMATE_USD = 0.0015;

/**
 * Re-judges pool cards whose answers came from another question set, so old and new strengths
 * compare fairly (ideator.md: "When the judge's questions change, the pool is re-judged"). Each card
 * is judged as tonight's judge would see it: same post, images and comments, at its current age.
 * Upkeep then re-scores them.
 */
export async function rejudgeCards(
  store: TrendStore,
  ids: readonly string[],
  o: { create: MessagesCreate; now: Date; rootDir: string; tally?: SpendTally; capUsd?: number },
): Promise<{ done: string[]; failed: { postId: string; error: string }[] }> {
  const prefix = buildJudgePrefix();
  const done: string[] = [];
  const failed: { postId: string; error: string }[] = [];
  for (const id of ids) {
    const card = store.cardPool.find((c) => c.postId === id);
    if (!card) continue;
    const input = { ...card.input, facts: { ...card.input.facts, ageDays: ageDaysAt(card.input.post.takenAt, o.now) } };
    try {
      card.judgement = await judgeWithHaiku(input, {
        create: o.create,
        prefix,
        questions: judgeQuestions({ format: card.input.post.format, weekCardTitles: [] }),
        tally: o.tally,
        capUsd: o.capUsd,
        baseDir: path.resolve(o.rootDir, card.runDir),
      });
      card.questionSet = QUESTION_SET_VERSION;
      done.push(id);
    } catch (e) {
      if (e instanceof SpendCapError) throw e;
      failed.push({ postId: id, error: (e as Error).message });
    }
  }
  return { done, failed };
}
