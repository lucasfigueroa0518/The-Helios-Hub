/**
 * Call 3: fact check + brief. Opus (decision 18) reads the card with its post images, checks every fact the chosen idea would state (web search),
 * drops what it can't confirm and submits the brief the post generator works from.
 */
import type { MessagesCreate, ReadImage, SpendTally } from '@/lib/wild-card/trend/llm';

import { cardText } from './card-text';
import { cardImages } from './lookups';
import { runToolLoop, type ClientToolResult } from './loop';
import { buildBriefSystem, renderBriefUser, submitBriefTool, webSearchTool } from './prompts';
import { MAX_BRIEF_TURNS, type Brief, type BriefResult, type Idea, type PoolCard } from './types';
import { cardSlides, validateBrief } from './validate';

export const BRIEF_MAX_TOKENS = 16_000;

/** The brief call has no client tools besides submit_brief. */
async function noClientTools(name: string): Promise<ClientToolResult> {
  const text = `No tool named ${name}.`;
  return { content: text, isError: true, note: text };
}

export async function writeBrief(o: {
  create: MessagesCreate;
  model: string;
  idea: Idea;
  card: PoolCard | null;
  night: string;
  seed: string | null;
  searchBudget: number;
  effort?: 'low' | 'medium' | 'high';
  tally?: SpendTally;
  capUsd?: number;
  /** Tests pass a stand-in; the card's images are read relative to its runDir. */
  readImage?: ReadImage;
  rootDir?: string;
}): Promise<BriefResult> {
  const searchBudget = Math.max(0, o.searchBudget);
  // The card with its caption and post images: facts about what the post shows are checked against the post itself.
  const shown = o.card ? await cardImages(o.card, { readImage: o.readImage, rootDir: o.rootDir ?? process.cwd() }) : null;
  const cardBlock = o.card ? [cardText(o.card, { caption: true }), ...(shown?.lines ?? [])].join('\n') : null;
  const user = renderBriefUser({ idea: o.idea, cardText: cardBlock, seed: o.seed, searches: searchBudget, night: o.night });
  const r = await runToolLoop<Brief>({
    create: o.create,
    model: o.model,
    system: buildBriefSystem(),
    tools: [...(searchBudget > 0 ? [webSearchTool(searchBudget)] : []), submitBriefTool()],
    firstUser: [{ type: 'text', text: user }, ...(shown?.images ?? [])],
    runClientTool: noClientTools,
    submitTool: 'submit_brief',
    validateSubmit: (input, searched) => validateBrief(input, { night: o.night, seed: o.seed, idea: o.idea, slides: cardSlides(o.card), searched }),
    searchBudget,
    maxTurns: MAX_BRIEF_TURNS,
    maxTokens: BRIEF_MAX_TOKENS,
    effort: o.effort,
    tally: o.tally,
    capUsd: o.capUsd,
    label: 'Ideator brief',
  });
  return { brief: r.value, calls: r.calls, stats: r.stats };
}
