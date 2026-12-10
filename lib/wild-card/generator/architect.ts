/**
 * The architect (generator-contract.md §3, build-2-contract.md §5): one Opus call that reads a brief
 * and its inspiring post and submits the post's charter. It runs on the ideator's tool loop:
 * web_search (only to confirm a new fact), open_look, bank_lookup and submit_charter (its material ids
 * from MATERIALS), in that order and the same for every charter in a run. The system prompt (with the
 * materials card and the critter card) is the cached prefix, built once per run; the brief, the card
 * and every slide of the post go in the first user message. Code then assembles the charter and its
 * change note.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cardText } from '@/lib/wild-card/ideator/card-text';
import { cardImages } from '@/lib/wild-card/ideator/lookups';
import { runToolLoop } from '@/lib/wild-card/ideator/loop';
import { webSearchTool } from '@/lib/wild-card/ideator/prompts';
import type { MessagesCreate, ReadImage, SpendTally } from '@/lib/wild-card/trend/llm';

import { assembleCharter } from './assemble';
import { critterCard } from './critters';
import { makeArchitectTools } from './lookups';
import { MATERIALS } from './materials';
import { BANK_LOOKUP_TOOL, buildArchitectSystem, OPEN_LOOK_TOOL, renderArchitectUser, submitCharterTool } from './prompts';
import { ARCHITECT_MAX_TOKENS, ARCHITECT_MODEL_DEFAULT, ARCHITECT_SEARCHES, MAX_ARCHITECT_TURNS, type ArchitectInput, type ArchitectSources, type CharterDraft, type CharterResult } from './types';
import { validateCharter } from './validate';

/** The tools, in contract order. Built from the same inputs, they serialize identically for every charter in a run. */
export function architectTools(banks: readonly string[], searches: number): Anthropic.ToolUnion[] {
  return [
    ...(searches > 0 ? [webSearchTool(searches)] : []),
    OPEN_LOOK_TOOL(),
    BANK_LOOKUP_TOOL(banks),
    submitCharterTool(undefined, undefined, MATERIALS.map((m) => m.id)),
  ];
}

/** The architect's system prompt with the critter card (async: it reads the world kit). Build it once per run. */
export async function architectSystem(): Promise<string> {
  return buildArchitectSystem({ critterCard: await critterCard() });
}

export interface WriteCharterOptions extends ArchitectInput {
  create: MessagesCreate;
  sources: ArchitectSources;
  model?: string;
  /** Web searches this charter may make (default ARCHITECT_SEARCHES). */
  searches?: number;
  effort?: 'low' | 'medium' | 'high';
  tally?: SpendTally;
  capUsd?: number;
  /** The system prompt, built once per run so every charter sends the same cached prefix (default: built here). */
  system?: string;
  /** Tests pass a stand-in; the card's images are read relative to rootDir/runDir. */
  readImage?: ReadImage;
  rootDir?: string;
  now?: Date;
}

/** Throws the loop's StepError (spend attached) on failure, or a SpendCapError before a call over the cap. */
export async function writeCharter(o: WriteCharterOptions): Promise<CharterResult> {
  const model = o.model ?? ARCHITECT_MODEL_DEFAULT;
  const searches = Math.max(0, o.searches ?? ARCHITECT_SEARCHES);
  const shown = o.card ? await cardImages(o.card, { readImage: o.readImage, rootDir: o.rootDir ?? process.cwd() }) : null;
  const cardBlock = o.card ? [cardText(o.card, { caption: true }), ...(shown?.lines ?? [])].join('\n') : null;
  const user = renderArchitectUser({ brief: o.brief, cardText: cardBlock, searches });
  const tools = makeArchitectTools({ sources: o.sources });
  const r = await runToolLoop<CharterDraft>({
    create: o.create,
    model,
    system: o.system ?? (await architectSystem()),
    tools: architectTools(o.sources.banks, searches),
    firstUser: [{ type: 'text', text: user }, ...(shown?.images ?? [])],
    runClientTool: (name, input) => tools.run(name, input),
    submitTool: 'submit_charter',
    validateSubmit: (input) => validateCharter(input, o.brief),
    searchBudget: searches,
    maxTurns: MAX_ARCHITECT_TURNS,
    maxTokens: ARCHITECT_MAX_TOKENS,
    effort: o.effort,
    tally: o.tally,
    capUsd: o.capUsd,
    label: 'Architect',
  });
  const { charter, changeNote } = assembleCharter(r.value, o.brief, { createdAt: (o.now ?? new Date()).toISOString(), model });
  return { charter, changeNote, calls: r.calls, stats: r.stats };
}
