/**
 * Captioner stage (social-captions redesign, 2026-10-19): one finished
 * carousel → its caption, as two tagged parts (the news, then the builder's
 * read) submitted through submit_caption and joined by code.
 *
 * The call is runStructuredCall (cached tool and system, one retry with the
 * check errors). The check holds the caption to the Writer's rules for it:
 * claim tags exist in the BRIEF (checkDraft's tag rule)
 * (the Helios line is code-written now), no hashtags or Source/Photos line (first attempt only: on the
 * retry they pass and the mechanical stage's F6 strips them), and the caption's C1–C4 text
 * checks (draftTextFailures, stage 'captioner'), with room left under the
 * 2,200 limit for the code-built Source and Photos lines.
 * Wiring into the pipeline is the orchestrator's (not here).
 */
import { STAGE_MODELS, type StageModelConfig } from '@/lib/social/pipeline/models';
import { heliosLine, longestHeliosLine } from '@/lib/social/captions/helios-line';
import { draftTextFailures, LIMITS } from '@/lib/social/mechanical/checks';
import { checkShape, type Brief } from '@/lib/social/reporter/brief';
import type { MessagesCreate } from '@/lib/social/reporter/reporter';
import type { DraftSubmission, FilledDraft, TaggedLine } from '@/lib/social/writer/draft';
import { runStructuredCall, type StructuredResult } from '@/lib/social/writer/structured-call';

import { SUBMIT_CAPTION_TOOL, captionerUserMessage, captionerSystem } from './prompt';

/** Room kept under the caption limit for the Source and Photos lines code adds after the caption. */
export const CAPTION_HEADROOM = 300;
export const CAPTION_MAX_WRITTEN = LIMITS.caption - CAPTION_HEADROOM;

export type CaptionParts = { news: TaggedLine; read: TaggedLine };

export type CaptionerDeps = { create: MessagesCreate; config?: StageModelConfig };

/** The caption as posted (before the Source and Photos lines): the news, a blank line, the read. */
export function joinCaption(parts: CaptionParts): string {
  return `${parts.news.text.trim()}\n\n${parts.read.text.trim()}`;
}

const HASHTAG = /(^|\s)#[\p{L}_][\p{L}\p{N}_]*/u;
const CREDIT_LINE = /^\s*(Sources?|Photos?):/im;

/** The code-written Helios line for this carousel (planning/Caption Voice/PLAN.md). `seed` is the story id. */
export function carouselHeliosLine(seed: string): TaggedLine {
  return { text: heliosLine('carousels', seed), facts: [] };
}

/** Throws an Error listing every problem; returns the news as submitted plus the code-written Helios line. */
export function checkCaptionSubmission(input: unknown, brief: Brief, filled: FilledDraft, attempt: number, seed: string): CaptionParts {
  const shape = checkShape(input, SUBMIT_CAPTION_TOOL.input_schema, 'caption');
  if (shape.length > 0) throw new Error(shape.map((e) => `${e.section}: ${e.message}`).join('\n'));
  const { news } = input as { news: TaggedLine };
  const parts: CaptionParts = { news: { text: news.text, facts: news.facts }, read: carouselHeliosLine(seed) };
  const errors: string[] = [];
  const known = new Set([...brief.facts, ...brief.background, ...brief.quotes, ...brief.numbers].map((x) => x.id));
  for (const id of news.facts) if (!known.has(id)) errors.push(`news.facts: claim tag ${id} isn't in the brief`);
  // Style, not safety: on the retry these pass and the mechanical stage strips them (F6).
  if (attempt <= 1 && HASHTAG.test(news.text)) errors.push('news: no hashtags');
  if (attempt <= 1 && CREDIT_LINE.test(news.text)) errors.push('news: no Source or Photos line; code adds them');
  // Any Helios line fits: the length gate counts the longest one code can add.
  const longest = news.text.trim().length + 2 + longestHeliosLine('carousels').length;
  if (longest > CAPTION_MAX_WRITTEN) {
    errors.push(`length: news is ${news.text.trim().length} characters, limit ${CAPTION_MAX_WRITTEN - 2 - longestHeliosLine('carousels').length} (${longest - CAPTION_MAX_WRITTEN} over); code adds a line about the page, then the Source and Photos lines, under the ${LIMITS.caption.toLocaleString('en-US')} cap`);
  }
  const joined = joinCaption(parts);
  const withCaption: FilledDraft = { ...filled, caption: { text: joined, facts: [...new Set([...parts.news.facts, ...parts.read.facts])] } };
  for (const f of draftTextFailures(withCaption, brief, attempt, 'captioner')) errors.push(`${f.id} ${f.where}: ${f.detail}`);
  if (errors.length > 0) throw new Error(errors.join('\n'));
  return parts;
}

/** `draft.submission` is unused here; Task 5's caption stage passes the draft through whole and sets its caption fields from the result. */
export async function runCaptioner(
  brief: Brief,
  draft: { submission: DraftSubmission; filled: FilledDraft },
  /** Stable per post (the story id): seeds the code-written Helios line. */
  seed: string,
  deps: CaptionerDeps,
): Promise<StructuredResult<CaptionParts>> {
  return runStructuredCall({
    create: deps.create,
    config: deps.config ?? STAGE_MODELS.captioner,
    system: captionerSystem(),
    tool: SUBMIT_CAPTION_TOOL,
    user: captionerUserMessage(draft.filled, brief),
    check: (input, attempt) => checkCaptionSubmission(input, brief, draft.filled, attempt, seed),
  });
}
