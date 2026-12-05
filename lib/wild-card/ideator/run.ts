/**
 * One ideator night: brainstorm → critic → brief for the winner (and, when it doesn't stand, one
 * more brief for the next idea in the ranking). A SpendCapError stops the night and propagates; any
 * other failure is recorded and the night returns what it has. Pool changes (marking the brief's card
 * used, logging the brief) are the runner's job.
 */
import { SpendCapError } from '@/lib/wild-card/trend/llm';

import { brainstorm } from './brainstorm';
import { writeBrief } from './brief';
import { critique } from './critic';
import { errorText, StepError } from './loop';
import {
  BRAINSTORM_SEARCHES,
  BRIEF_MODEL_DEFAULT,
  IDEATOR_MODEL_DEFAULT,
  PILLAR_DAYS,
  WEB_SEARCHES_PER_NIGHT,
  type BriefLogEntry,
  type CallStats,
  type IdeatorNight,
  type IdeatorOptions,
  type PillarTitle,
} from './types';

const DAY_MS = 86_400_000;

/** Wild Card's own briefs in the window, as the pillar "Wild Card". */
export function wildCardPillar(log: readonly BriefLogEntry[], now: Date, days: number = PILLAR_DAYS): PillarTitle[] {
  const since = new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 10);
  return log
    .filter((b) => b.night.slice(0, 10) >= since)
    .map((b) => ({ pillar: 'Wild Card', title: b.title, state: 'posted' as const, date: b.night }));
}

export async function runIdeator(o: IdeatorOptions): Promise<IdeatorNight> {
  const model = o.model ?? IDEATOR_MODEL_DEFAULT;
  const total = Math.max(0, o.searches ?? WEB_SEARCHES_PER_NIGHT);
  const night: IdeatorNight = {
    night: o.night,
    seed: o.seed,
    poolSize: o.pool.length,
    brainstorm: null,
    critic: null,
    briefs: [],
    brief: null,
    failures: [],
    warnings: [],
    costUsd: 0,
    searches: 0,
  };
  const count = (s: CallStats) => {
    night.costUsd += s.costUsd;
    night.searches += s.searches;
  };
  const fail = (step: IdeatorNight['failures'][number]['step'], err: unknown) => {
    if (err instanceof SpendCapError) throw err;
    if (err instanceof StepError) count(err.stats);
    night.failures.push({ step, error: errorText(err) });
  };
  const common = { create: o.create, model, effort: o.effort, tally: o.tally, capUsd: o.capUsd };

  try {
    night.brainstorm = await brainstorm({ ...o, model, searchBudget: Math.min(BRAINSTORM_SEARCHES, total) });
    count(night.brainstorm.stats);
  } catch (err) {
    fail('brainstorm', err);
    return night;
  }
  const ideas = night.brainstorm.ideas;

  let pillars: PillarTitle[] = [];
  try {
    pillars = await o.sources.pillarTitles(o.now, PILLAR_DAYS);
  } catch (err) {
    // A partial read may carry what it did read (hub-live.ts); the critic runs with what is left.
    const partial = (err as { partial?: unknown } | null)?.partial;
    if (Array.isArray(partial)) pillars = partial as PillarTitle[];
    night.warnings.push(`Pillar titles: ${errorText(err)}`);
  }
  pillars = [...pillars, ...wildCardPillar(o.briefLog, o.now)];

  try {
    night.critic = await critique({ ...common, ideas, pillars });
    count(night.critic.stats);
  } catch (err) {
    fail('critic', err);
    return night;
  }

  const order = night.critic.ranking.slice(0, 2).map((r) => ideas.find((i) => i.id === r.ideaId)).filter((i) => i !== undefined);
  for (const idea of order) {
    const searchBudget = Math.max(0, total - night.searches);
    const card = idea.cardPostId ? (o.pool.find((c) => c.postId === idea.cardPostId) ?? null) : null;
    try {
      const result = await writeBrief({ ...common, model: o.briefModel ?? BRIEF_MODEL_DEFAULT, readImage: o.readImage, rootDir: o.rootDir, idea, card, night: o.night, seed: o.seed, searchBudget });
      night.briefs.push(result);
      count(result.stats);
      if (result.brief.stands) {
        night.brief = result.brief;
        break;
      }
    } catch (err) {
      fail('brief', err);
      break;
    }
  }
  return night;
}
