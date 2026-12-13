/**
 * Call 1: the brainstorm. Sonnet reads tonight's pool index, opens the cards it might build on, looks
 * things up (hub_lookup, web_search) and submits 3 to 5 ideas through submit_ideas.
 */
import { indexLine } from './card-text';
import { runToolLoop } from './loop';
import { makeClientTools } from './lookups';
import { buildBrainstormSystem, HUB_LOOKUP_TOOL, OPEN_CARD_TOOL, renderBrainstormUser, submitIdeasTool, webSearchTool } from './prompts';
import { DONT_COPY_SHOWN, IDEATOR_MODEL_DEFAULT, MAX_BRAINSTORM_TURNS, type BrainstormResult, type Idea, type IdeatorOptions } from './types';
import { cardSlides, validateIdeas } from './validate';

export const BRAINSTORM_MAX_TOKENS = 32_000;

export async function brainstorm(o: IdeatorOptions & { searchBudget: number }): Promise<BrainstormResult> {
  const searchBudget = Math.max(0, o.searchBudget);
  const tools = [...(searchBudget > 0 ? [webSearchTool(searchBudget)] : []), OPEN_CARD_TOOL, HUB_LOOKUP_TOOL, submitIdeasTool()];
  const client = makeClientTools({ pool: o.pool, sources: o.sources, readImage: o.readImage, rootDir: o.rootDir ?? process.cwd() });
  const poolIds = new Set(o.pool.map((c) => c.postId));
  // A factor's slide may not point past its card's last slide.
  const slides = new Map(o.pool.map((c) => [c.postId, cardSlides(c)]));
  const user = renderBrainstormUser({
    poolLines: o.pool.map(indexLine),
    dontCopyLines: o.dontCopy.slice(0, DONT_COPY_SHOWN).map(indexLine),
    searches: searchBudget,
    seed: o.seed,
    night: o.night,
  });
  const r = await runToolLoop<Idea[]>({
    create: o.create,
    model: o.model ?? IDEATOR_MODEL_DEFAULT,
    system: buildBrainstormSystem(),
    tools,
    firstUser: [{ type: 'text', text: user }],
    runClientTool: client.run,
    submitTool: 'submit_ideas',
    validateSubmit: (input) => validateIdeas(input, { poolIds, seeded: Boolean(o.seed), slides, night: o.night, format: o.seed ? (o.seedFormat ?? null) : null }),
    searchBudget,
    maxTurns: MAX_BRAINSTORM_TURNS,
    maxTokens: BRAINSTORM_MAX_TOKENS,
    effort: o.effort,
    tally: o.tally,
    capUsd: o.capUsd,
    label: 'Ideator brainstorm',
  });
  return { ideas: r.value, calls: r.calls, stats: r.stats };
}
