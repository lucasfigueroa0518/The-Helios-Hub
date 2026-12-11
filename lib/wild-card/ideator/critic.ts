/**
 * Call 2: the critic. A separate Sonnet call with no tools reads tonight's ideas (never the
 * brainstormer's reasoning) and what our pillars posted, scheduled or pooled, cuts only for overlap,
 * unmakeable or a broken rule, and ranks the rest. Structured output; one retry with the problems
 * listed, as interpretPost does. Prompt caching: the system block is the breakpoint (one-shot call).
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { assertUnderCap, RUN_CACHE_TTL, SpendCapError, structuredText, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';

import { emptyStats, errorText, recordUsage, StepError } from './loop';
import { buildCriticSystem, criticOutputSchema, renderCriticUser, ruleKeys } from './prompts';
import { PILLAR_TITLES_PER_PILLAR, type CriticResult, type Idea, type PillarTitle } from './types';
import { validateCritic } from './validate';

export const CRITIC_MAX_TOKENS = 16_000;
export const MAX_CRITIC_RETRIES = 1;

export async function critique(o: {
  create: MessagesCreate;
  model: string;
  ideas: Idea[];
  pillars: PillarTitle[];
  effort?: 'low' | 'medium' | 'high';
  tally?: SpendTally;
  capUsd?: number;
}): Promise<CriticResult> {
  const keys = ruleKeys();
  const ideaIds = o.ideas.map((i) => i.id);
  const system = cachedSystemText(buildCriticSystem(), RUN_CACHE_TTL);
  const schema = criticOutputSchema(keys);
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: renderCriticUser(o.pillars, o.ideas, PILLAR_TITLES_PER_PILLAR) }];
  const stats = emptyStats(o.model);
  let errors: string[] = [];
  try {
    for (let attempt = 0; attempt <= MAX_CRITIC_RETRIES; attempt++) {
      assertUnderCap(o.tally, o.capUsd, 'Ideator critic');
      const message = await o.create({
        model: o.model,
        max_tokens: CRITIC_MAX_TOKENS,
        system,
        messages: messages.slice(),
        // SDK 0.65 does not type output_config; the API accepts effort and format here.
        output_config: { ...(o.effort ? { effort: o.effort } : {}), format: { type: 'json_schema', schema } },
      } as unknown as Anthropic.MessageCreateParamsNonStreaming);
      recordUsage(stats, message, o.tally);
      let raw: string | null = null;
      try {
        raw = structuredText(message);
        const check = validateCritic(JSON.parse(raw), ideaIds, keys);
        if (check.ok) return { ...check.value, stats };
        errors = check.errors;
      } catch (err) {
        errors = [errorText(err)];
      }
      if (!raw) break;
      if (attempt < MAX_CRITIC_RETRIES) {
        messages.push({ role: 'assistant', content: message.content as Anthropic.ContentBlockParam[] });
        messages.push({ role: 'user', content: `Your answer failed the check. Fix these and answer again in full:\n- ${errors.join('\n- ')}` });
      }
    }
  } catch (err) {
    if (err instanceof SpendCapError) throw err;
    throw new StepError(`Ideator critic: ${errorText(err)}`, stats, [], { cause: err });
  }
  throw new StepError(`Ideator critic: the answer failed the check: ${errors.join('; ')}`, stats, []);
}
