/**
 * The ideator's tool loop (brainstorm and brief): one growing conversation with web search (a server
 * tool), our client tools and a strict submit tool that carries the answer.
 *
 * Prompt caching: tools → system (cached block) → messages, plus top-level automatic caching, which
 * moves the breakpoint to the last block as the conversation grows. The tools array never changes
 * inside one loop, and earlier messages are never edited: assistant turns go back exactly as returned
 * (thinking blocks included) and per-turn notes are fresh text blocks after the tool results.
 *
 * No output_config.format here: structured outputs return 400 alongside web search citations, so the
 * answer comes through the submit tool. No tool_choice (forced tool use returns 400 on this model) and
 * no thinking field (adaptive is the default).
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import {
  addToTally,
  assertUnderCap,
  claudeCostUsd,
  RUN_CACHE_TTL,
  SpendCapError,
  totalInputTokens,
  type MessagesCreate,
  type SpendTally,
} from '@/lib/wild-card/trend/llm';

import type { CallStats, ToolCallLog } from './types';

export type Check<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export interface ClientToolResult {
  content: Anthropic.ToolResultBlockParam['content'];
  isError: boolean;
  /** Short note for the call log. */
  note: string;
}

export interface ToolLoopOptions<T> {
  create: MessagesCreate;
  model: string;
  system: string;
  tools: Anthropic.ToolUnion[];
  firstUser: Anthropic.ContentBlockParam[];
  runClientTool(name: string, input: unknown): Promise<ClientToolResult>;
  submitTool: string;
  /**
   * May be async (the composer validates a submit by rendering it); the loop awaits it either way.
   * `searched`: every link the conversation's web searches have returned so far.
   */
  validateSubmit(input: unknown, searched: ReadonlySet<string>): Check<T> | Promise<Check<T>>;
  searchBudget: number;
  maxTurns: number;
  maxTokens: number;
  effort?: 'low' | 'medium' | 'high';
  tally?: SpendTally;
  capUsd?: number;
  label: string;
}

/** Invalid submits answered with an error result; the next invalid one ends the loop. */
export const MAX_INVALID_SUBMITS = 2;

export const SEARCHES_USED_NOTE = 'Your web searches for tonight are used up; finish without searching.';
export const lastTurnNote = (submitTool: string) => `This is your last turn: call ${submitTool} now with what you have.`;
export const callSubmitNote = (submitTool: string) => `Call ${submitTool} with your answer.`;

/** A step that failed after spending: carries what it spent and did, so the night still counts it. */
export class StepError extends Error {
  constructor(
    message: string,
    readonly stats: CallStats,
    readonly calls: ToolCallLog[],
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'StepError';
  }
}

export function emptyStats(model: string): CallStats {
  return { model, turns: 0, searches: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
}

/** Count one response into the step's stats and the run's tally. */
export function recordUsage(stats: CallStats, message: Anthropic.Message, tally?: SpendTally): void {
  const usage = message.usage;
  const cost = claudeCostUsd(stats.model, usage);
  const input = totalInputTokens(usage);
  const output = usage.output_tokens ?? 0;
  stats.turns += 1;
  stats.searches += usage.server_tool_use?.web_search_requests ?? 0;
  stats.inputTokens += input;
  stats.outputTokens += output;
  stats.costUsd += cost;
  addToTally(tally, input, output, cost);
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Log the server-side web searches of one response, with what came back, and keep every link they returned. */
function logServerTools(content: Anthropic.ContentBlock[], calls: ToolCallLog[], searched: Set<string>): void {
  const results = new Map<string, Anthropic.WebSearchToolResultBlock>();
  for (const b of content) if (b.type === 'web_search_tool_result') results.set(b.tool_use_id, b);
  for (const r of results.values()) if (Array.isArray(r.content)) for (const hit of r.content) if (hit.url) searched.add(hit.url);
  for (const b of content) {
    if (b.type !== 'server_tool_use') continue;
    const r = results.get(b.id);
    if (!r) calls.push({ name: b.name, input: b.input, ok: true, note: 'no result in this turn' });
    else if (Array.isArray(r.content)) calls.push({ name: b.name, input: b.input, ok: true, note: `${r.content.length} results` });
    else calls.push({ name: b.name, input: b.input, ok: false, note: r.content.error_code });
  }
}

function buildRequest<T>(o: ToolLoopOptions<T>, messages: Anthropic.MessageParam[]): Anthropic.MessageCreateParamsNonStreaming {
  // SDK 0.65 types neither top-level cache_control nor output_config; the API accepts both.
  return {
    model: o.model,
    max_tokens: o.maxTokens,
    system: cachedSystemText(o.system, RUN_CACHE_TTL),
    tools: o.tools,
    messages: messages.slice(),
    cache_control: { type: 'ephemeral' },
    ...(o.effort ? { output_config: { effort: o.effort } } : {}),
  } as unknown as Anthropic.MessageCreateParamsNonStreaming;
}

/**
 * Run the conversation until the submit tool carries a valid answer. Throws a StepError on a cut-off,
 * a refusal, too many invalid submits or too many turns; a SpendCapError passes through as is.
 */
export async function runToolLoop<T>(o: ToolLoopOptions<T>): Promise<{ value: T; calls: ToolCallLog[]; stats: CallStats }> {
  const stats = emptyStats(o.model);
  const calls: ToolCallLog[] = [];
  const searched = new Set<string>();
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: o.firstUser }];
  let invalidSubmits = 0;
  // Once the searches are spent, the call gets two more requests at most: one to finish, one to submit.
  let turnLimit = o.maxTurns;
  try {
    for (;;) {
      if (stats.turns >= turnLimit) throw new Error(`no valid ${o.submitTool} within ${turnLimit} requests`);
      assertUnderCap(o.tally, o.capUsd, o.label);
      const message = await o.create(buildRequest(o, messages));
      recordUsage(stats, message, o.tally);
      logServerTools(message.content, calls, searched);
      const assistant: Anthropic.MessageParam = { role: 'assistant', content: message.content as Anthropic.ContentBlockParam[] };

      if (message.stop_reason === 'max_tokens') throw new Error('output cut off at max_tokens');
      if (message.stop_reason === 'refusal') throw new Error('the model refused');
      if (message.stop_reason === 'model_context_window_exceeded') throw new Error('the context window is full');
      if (message.stop_reason === 'pause_turn') {
        messages.push(assistant);
        continue;
      }

      const toolUses = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (message.stop_reason !== 'tool_use' || toolUses.length === 0) {
        messages.push(assistant, { role: 'user', content: [{ type: 'text', text: callSubmitNote(o.submitTool) }] });
        continue;
      }

      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const use of toolUses) {
        if (use.name === o.submitTool) {
          const check = await o.validateSubmit(use.input, searched);
          if (check.ok) {
            calls.push({ name: use.name, input: use.input, ok: true, note: 'accepted' });
            return { value: check.value, calls, stats };
          }
          invalidSubmits += 1;
          calls.push({ name: use.name, input: use.input, ok: false, note: check.errors.join('; ') });
          if (invalidSubmits > MAX_INVALID_SUBMITS) throw new Error(`${o.submitTool} failed the check ${invalidSubmits} times: ${check.errors.join('; ')}`);
          results.push({
            type: 'tool_result',
            tool_use_id: use.id,
            is_error: true,
            content: `The answer failed the check. Fix these and call ${o.submitTool} again:\n- ${check.errors.join('\n- ')}`,
          });
          continue;
        }
        let r: ClientToolResult;
        try {
          r = await o.runClientTool(use.name, use.input);
        } catch (err) {
          r = { content: `The tool failed: ${errorText(err)}`, isError: true, note: errorText(err) };
        }
        calls.push({ name: use.name, input: use.input, ok: !r.isError, note: r.note });
        results.push({ type: 'tool_result', tool_use_id: use.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
      }

      const notes: Anthropic.TextBlockParam[] = [];
      if (o.searchBudget > 0 && stats.searches >= o.searchBudget) {
        notes.push({ type: 'text', text: SEARCHES_USED_NOTE });
        turnLimit = Math.min(turnLimit, stats.turns + 2);
      }
      if (stats.turns + 1 === turnLimit) notes.push({ type: 'text', text: lastTurnNote(o.submitTool) });
      messages.push(assistant, { role: 'user', content: [...results, ...notes] });
    }
  } catch (err) {
    if (err instanceof SpendCapError) throw err;
    throw new StepError(`${o.label}: ${errorText(err)}`, stats, calls, { cause: err });
  }
}
