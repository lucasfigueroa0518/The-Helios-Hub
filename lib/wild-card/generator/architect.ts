/**
 * The architect (generator-contract.md §3): one Opus call that reads a brief and its inspiring post
 * and submits the post's charter. It runs on the ideator's tool loop: web_search (only to confirm a
 * new fact), open_look, bank_lookup and the strict submit_charter, in that order and the same for
 * every charter in a run. The system prompt is the cached prefix; the brief, the card and the post's
 * images go in the first user message. Code then assembles the charter and its change note.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cardText } from '@/lib/wild-card/ideator/card-text';
import { cardImages } from '@/lib/wild-card/ideator/lookups';
import { runToolLoop } from '@/lib/wild-card/ideator/loop';
import { webSearchTool } from '@/lib/wild-card/ideator/prompts';
import type { MessagesCreate, ReadImage, SpendTally } from '@/lib/wild-card/trend/llm';

import { assembleCharter } from './assemble';
import { makeArchitectTools } from './lookups';
import { BANK_LOOKUP_TOOL, buildArchitectSystem, OPEN_LOOK_TOOL, renderArchitectUser, submitCharterTool } from './prompts';
import { ARCHITECT_MAX_TOKENS, ARCHITECT_MODEL_DEFAULT, ARCHITECT_SEARCHES, MAX_ARCHITECT_TURNS, type ArchitectInput, type ArchitectSources, type CharterDraft, type CharterResult } from './types';
import { validateCharter } from './validate';

/** The tools, in contract order. Built from the same inputs, they serialize identically for every charter in a run. */
export function architectTools(banks: readonly string[], searches: number): Anthropic.ToolUnion[] {
  return [...(searches > 0 ? [webSearchTool(searches)] : []), OPEN_LOOK_TOOL(), BANK_LOOKUP_TOOL(banks), submitCharterTool()];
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
    system: o.system ?? buildArchitectSystem(),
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
