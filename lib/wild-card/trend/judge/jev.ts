/**
 * The usability judge on Jev (TypeSafe System One): one call per post answers the whole question
 * set. Jev reads images and answers yes/no (a probability), choices and scores; it never writes
 * text.
 *
 * The ask is injected: tests pass a stub, and only a runner builds the live one with
 * `createLiveTrendJevAsk()`. Spend is tallied per call and refused past an approved cap.
 */
import { TypeSafeClient, image, type Asset, type Question, type Questions, type SystemOneRequest } from '@typesafe-ai/sdk';

import { jevCostUsd, type JevMeta } from '@/lib/social/jev/client';

import { addToTally, assertUnderCap, readImages, type ReadImage, type SpendTally } from '../llm';
import type { Judgement } from '../types';
import { renderPostText, type JudgeInput } from './post';
import { NONE_OF_THESE, QUESTION_SET_VERSION, SAME_TOPIC_P_KEY, type JudgeQuestion } from './questions';

/** A Jev answer as this node reads it (System One's noul, score and choice responses). */
export type JevRawAnswer =
  | { type: 'noul'; noul: number }
  | { type: 'score'; score: number; probabilities?: Record<string, number> }
  | { type: 'choice'; choice: string; probabilities: Record<string, number> };

export interface JevRawResult {
  answers: Record<string, JevRawAnswer>;
  usage: { input_tokens: number | null; output_tokens: number | null };
  model: string;
}

export type TrendJevAsk = (request: SystemOneRequest<Questions>, meta: JevMeta) => Promise<JevRawResult>;

/**
 * Live Jev for a runner. The client is built on the first call, so importing this module never
 * needs TYPESAFE_API_KEY and tests never reach the API.
 */
/** TypeSafe's opt-in for images (SDK README, Images). */
export const JEV_IMAGE_HEADERS = { 'TypeSafe-Danger-Zone-Images': 'true' } as const;

export function createLiveTrendJevAsk(config: ConstructorParameters<typeof TypeSafeClient>[0] = {}): TrendJevAsk {
  let client: TypeSafeClient | null = null;
  return async (request) => {
    // Images are an opt-in API feature: without this header every request with images is a 400.
    client ??= new TypeSafeClient({ ...config, defaultHeaders: { ...JEV_IMAGE_HEADERS, ...config.defaultHeaders } });
    const res = await client.systemOne(request);
    return res as unknown as JevRawResult;
  };
}

/** Score rubric: Jev scores index from 0, so index 0 is "1" and index 9 is "10". */
function scoreCriteria(q: JudgeQuestion): [string, string, ...string[]] {
  const scale = q.scale ?? { low: 'Lowest', high: 'Highest' };
  // The SDK types allow null for an undescribed point, but the live API answers 422: every point
  // needs a string, so the middle points are their numbers.
  const middle = Array.from({ length: 8 }, (_, i) => String(i + 2));
  return [`1: ${scale.low}`, `2`, ...middle.slice(1), `10: ${scale.high}`];
}

/** The question set as System One questions, keyed like the Haiku schema. */
export function renderJevQuestions(questions: JudgeQuestion[]): Questions {
  const out: Questions = {};
  for (const q of questions) {
    let rendered: Question;
    if (q.kind === 'yesno') rendered = { type: 'noul', instructions: q.text };
    else if (q.kind === 'score') rendered = { type: 'score', instructions: q.text, criteria: scoreCriteria(q) };
    else rendered = { type: 'choice', instructions: q.text, criteria: Object.fromEntries((q.options ?? []).map((o) => [o, null])) };
    out[q.key] = rendered;
  }
  return out;
}

/** The request's state: the prefix, then the post's text, then its images in order. */
export function buildJevState(prefix: string, postText: string, images: Asset[]): NonNullable<SystemOneRequest['state']> {
  return { instructions: prefix, post: postText, images };
}

const round = (v: number, places = 4) => Math.round(v * 10 ** places) / 10 ** places;

/** Map System One answers to Judgement answers: scores 1–10, yes/no as probabilities, choices as labels. */
export function mapJevAnswers(questions: JudgeQuestion[], raw: JevRawResult): Record<string, number | string> {
  const answers: Record<string, number | string> = {};
  const problems: string[] = [];
  for (const q of questions) {
    const a = raw.answers[q.key];
    if (!a) {
      problems.push(`${q.key}: missing`);
      continue;
    }
    if (q.kind === 'yesno' && a.type === 'noul') answers[q.key] = round(a.noul);
    else if (q.kind === 'score' && a.type === 'score') answers[q.key] = round(Math.min(10, Math.max(1, a.score + 1)), 2);
    else if (q.kind === 'choice' && a.type === 'choice') {
      if (!q.options?.includes(a.choice)) {
        problems.push(`${q.key}: "${a.choice}" is not an option`);
        continue;
      }
      answers[q.key] = a.choice;
      if (q.key === 'same_topic') answers[SAME_TOPIC_P_KEY] = round(1 - (a.probabilities[NONE_OF_THESE] ?? 0));
    } else problems.push(`${q.key}: expected ${q.kind}, got ${a.type}`);
  }
  if (problems.length) throw new Error(`Jev answers don't fit the question set: ${problems.join('; ')}`);
  return answers;
}

export interface JevJudgeOptions {
  ask: TrendJevAsk;
  /** buildJudgePrefix() output, built once per run. */
  prefix: string;
  /** judgeQuestions() for this post's format and this week's cards. */
  questions: JudgeQuestion[];
  tally?: SpendTally;
  /** Approved spend limit for the run; the call is refused once the tally reaches it. */
  capUsd?: number;
  readImage?: ReadImage;
  /** The run folder, for relative image paths. */
  baseDir?: string;
  /** Model override; omitted means the client's default. */
  model?: string;
}

export async function judgeWithJev(input: JudgeInput, opts: JevJudgeOptions): Promise<Judgement> {
  assertUnderCap(opts.tally, opts.capUsd, 'Jev');
  const bytes = await readImages(input.images.files, opts.readImage, opts.baseDir);
  const assets = bytes.map((b) => image(b));
  const request: SystemOneRequest<Questions> = {
    state: buildJevState(opts.prefix, renderPostText(input, assets.length), assets),
    questions: renderJevQuestions(opts.questions),
    ...(opts.model ? { model: opts.model } : {}),
  };
  const raw = await opts.ask(request, { version: QUESTION_SET_VERSION, subjectId: input.post.id });
  const answers = mapJevAnswers(opts.questions, raw);
  const usage = { input_tokens: raw.usage.input_tokens ?? 0, output_tokens: raw.usage.output_tokens ?? 0 };
  const costUsd = jevCostUsd(usage);
  addToTally(opts.tally, usage.input_tokens, usage.output_tokens, costUsd);
  return {
    postId: input.post.id,
    judge: 'jev',
    model: raw.model,
    answers,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    costUsd,
  };
}
