/**
 * The same usability questions answered by Claude Haiku 5.5, for the side-by-side comparison with
 * Jev (compare.ts). Not the deciding judge unless Lucas picks it.
 *
 * Prompt caching: system = the judge prefix (identical to Jev's) with an explicit breakpoint, so the
 * night's 50 calls share one cache entry; the user message (images, post text, questions) is the
 * per-post suffix after it. Typed answers come from structured outputs (`output_config.format`).
 * The Messages call is injected: tests stub it.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';

import {
  addToTally,
  assertUnderCap,
  claudeCostUsd,
  imageBlock,
  readImages,
  RUN_CACHE_TTL,
  structuredText,
  totalInputTokens,
  type MessagesCreate,
  type ReadImage,
  type SpendTally,
} from '../llm';
import type { Judgement } from '../types';
import { renderPostText, type JudgeInput } from './post';
import type { JudgeQuestion } from './questions';

export const HAIKU_JUDGE_MODEL = 'claude-haiku-5-5';
/** Ceiling, not spend; leaves room for low-effort thinking plus ~50 short answers. */
const MAX_TOKENS = 8000;

const SCORE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The structured-output schema: one property per question, in the set's order. */
export function haikuOutputSchema(questions: JudgeQuestion[]): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const q of questions) {
    if (q.kind === 'score') properties[q.key] = { type: 'integer', enum: SCORE_VALUES, description: 'Whole number from 1 to 10' };
    else if (q.kind === 'yesno') properties[q.key] = { type: 'number', description: 'Probability that the answer is yes, from 0 to 1' };
    else properties[q.key] = { type: 'string', enum: q.options ?? [] };
  }
  return { type: 'object', properties, required: questions.map((q) => q.key), additionalProperties: false };
}

/** The questions as Haiku reads them, after the post. */
export function renderHaikuQuestions(questions: JudgeQuestion[]): string {
  const lines = [
    '# Questions',
    '',
    'Answer every question about this post. Yes/no questions: give the probability that the answer is yes, from 0 to 1. Scores: a whole number from 1 to 10. Choices: one option, written exactly as listed.',
    '',
  ];
  for (const q of questions) {
    if (q.kind === 'score') lines.push(`${q.key} (score 1–10; 1 = ${q.scale?.low ?? 'lowest'}, 10 = ${q.scale?.high ?? 'highest'}): ${q.text}`);
    else if (q.kind === 'yesno') lines.push(`${q.key} (yes/no): ${q.text}`);
    else lines.push(`${q.key} (choice): ${q.text}\n  Options: ${(q.options ?? []).map((o) => JSON.stringify(o)).join(', ')}`);
  }
  return lines.join('\n');
}

export interface HaikuJudgeOptions {
  create: MessagesCreate;
  prefix: string;
  questions: JudgeQuestion[];
  tally?: SpendTally;
  capUsd?: number;
  readImage?: ReadImage;
  baseDir?: string;
  model?: string;
}

export async function buildHaikuRequest(input: JudgeInput, opts: Omit<HaikuJudgeOptions, 'create' | 'tally' | 'capUsd'>): Promise<Anthropic.MessageCreateParamsNonStreaming> {
  const bytes = await readImages(input.images.files, opts.readImage, opts.baseDir);
  const content: Anthropic.ContentBlockParam[] = [
    ...bytes.map((b) => imageBlock(b)),
    { type: 'text', text: renderPostText(input, bytes.length) },
    { type: 'text', text: renderHaikuQuestions(opts.questions) },
  ];
  return {
    model: opts.model ?? HAIKU_JUDGE_MODEL,
    max_tokens: MAX_TOKENS,
    system: cachedSystemText(opts.prefix, RUN_CACHE_TTL),
    messages: [{ role: 'user', content }],
    // SDK 0.65 does not type output_config; the API accepts effort and format here.
    output_config: { effort: 'low', format: { type: 'json_schema', schema: haikuOutputSchema(opts.questions) } },
  } as unknown as Anthropic.MessageCreateParamsNonStreaming;
}

/** Parse and check a structured reply: probabilities clamped to 0–1, scores whole 1–10, choices from the options. */
export function parseHaikuAnswers(questions: JudgeQuestion[], text: string): Record<string, number | string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Haiku reply is not JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Haiku reply is not an object');
  const raw = parsed as Record<string, unknown>;
  const answers: Record<string, number | string> = {};
  const problems: string[] = [];
  for (const q of questions) {
    const v = raw[q.key];
    if (q.kind === 'choice') {
      if (typeof v === 'string' && q.options?.includes(v)) answers[q.key] = v;
      else problems.push(`${q.key}: ${JSON.stringify(v)} is not an option`);
    } else if (typeof v !== 'number' || !Number.isFinite(v)) {
      problems.push(`${q.key}: expected a number`);
    } else if (q.kind === 'score') {
      answers[q.key] = Math.min(10, Math.max(1, Math.round(v)));
    } else {
      answers[q.key] = Math.min(1, Math.max(0, v));
    }
  }
  if (problems.length) throw new Error(`Haiku answers don't fit the question set: ${problems.join('; ')}`);
  return answers;
}

export async function judgeWithHaiku(input: JudgeInput, opts: HaikuJudgeOptions): Promise<Judgement> {
  assertUnderCap(opts.tally, opts.capUsd, 'Haiku');
  const request = await buildHaikuRequest(input, opts);
  const message = await opts.create(request);
  const model = opts.model ?? HAIKU_JUDGE_MODEL;
  const costUsd = claudeCostUsd(model, message.usage);
  const inputTokens = totalInputTokens(message.usage);
  const outputTokens = message.usage.output_tokens ?? 0;
  addToTally(opts.tally, inputTokens, outputTokens, costUsd);
  const answers = parseHaikuAnswers(opts.questions, structuredText(message));
  return { postId: input.post.id, judge: 'haiku', model: message.model || model, answers, inputTokens, outputTokens, costUsd };
}
