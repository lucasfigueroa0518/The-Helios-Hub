import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { priceAnthropicUsage, usageBucketsFromMessage, type MessageUsageLike } from '@/lib/anthropic-pricing';
import { CAPTION_WRITER_MAX_CHARS, TEACH_MAX_CHARS, TEACH_MIN_CHARS } from '@/lib/explainers/caption-format';
import { countEmoji } from '@/lib/social/captions/emoji';
import { structuredJson, type StructuredParams } from '@/lib/explainers/ideas/generator';
import { HELIOS_NAME } from '@/lib/social/captions/helios-context';
import { readHeliosVoice } from '@/lib/social/voice/voice';

export {
  CAPTION_HOOK_PREVIEW,
  CAPTION_MAX_CHARS,
  CAPTION_MIN_BODY_CHARS,
  parseCaption,
  reviewCaption,
  stripEpisodePrefix,
  composeExplainerCaption,
  LESSON_RULES,
} from '@/lib/explainers/caption-format';

/**
 * The Instagram caption written beside a finished Explainer Reel.
 * Tracks `.cursor/skills/explainer-caption/SKILL.md`. The burned-in
 * `caption_groups.json` is a different artifact (`captions`).
 *
 * The writer returns its part of the viewer's prompt and the hashtags; the render job composes the
 * caption around them (caption-format.ts composeExplainerCaption). There is no episode line.
 * The system prompt (shared voice, then these instructions) is the stable prefix and carries the cache breakpoint.
 */

// v3 (Explainers 3.0): rule 4 and the shape follow the eight-beat reel. Drafted 2026-10-13,
// awaiting Lucas's approval (R6).
// v4 (social captions redesign, 2026-10-19): the caption closes on a builder's read that puts
// the episode's concept in a real business and names Helios once; "we" is allowed only there.
// Carries the shared Helios context and caption rules. The padding gates are loosened.
// v5 (per-format comps, 2026-10-19): the hook names the viewer's problem; then the why, a save
// prompt or "which would you use first" question, and the Helios line last, before the hashtags.
// Amended before it shipped (Tommy, 2026-10-19): up to two emoji (hook, after the ask), none in
// the Helios line or hashtags; the Helios line names the context industry that best matches (no fixed list).
// Amended again before it shipped (Tommy, 2026-10-20, after the first live check): the Helios line
// makes one concrete point in Helios's view (what Helios builds only under include_build_line; fix
// round 1), never a generic "how we think about it" tag or a recent closing's opening; a follow clause is rare; paragraphs are one or two sentences; usually one emoji
// leads the hook and one follows the ask.
// v6 (fix round 3, Tommy, 2026-10-20, after the live Reels check; v5 shipped 2026-10-20): the Helios
// line says what a business in that industry should start, stop, or watch because of this concept,
// said in Helios's voice (no "Helios's view" label to echo), never opens on a label or framing phrase;
// a reasonable industry match never stretches to an adjacent one; staged reveal phrases are banned (shared rules).
// v7 (Explainers 3.8, EX3-121): a character is named by its role, never "critter", checked in code.
// v8 (Explainers 3.9, EX3-123): the reel's analogy is a named one, and the caption names it by its name.
// v9 (2026-11-03): the caption is the reel's second half. Lucas: "I want the caption to be another source of
// information"; it bridges from the video and promises the answer is here, then gives what the average viewer
// would want to know next (clarify by zooming out, restate, go a level deeper, tie to other things); "lots of
// line breaks", humanized, "like a social media caption". It reads only the final script: "that will also be what
// the viewer is looking at". v10 (same day): the Helios line grows out of the paragraph before it (Lucas: the real
// estate line was "completely out of place… a symptom of overengineering and contradicting instructions"); its
// restated rules are cut, the shared rules own how it sounds.
// v11-v12 (same day) took the industry and the claims about how Helios works out of the Helios line. v13 (same day)
// removes the line: Lucas, "it may be best to just not do this section of the caption at all. Do that." Common advice
// passed off as a finding looks foolish. So no Helios context, shared Helios rules, closings or build-fit call here.
// v14 (caption voice, 2026-11-24; planning/Caption Voice/PLAN.md): the shared Helios voice leads the prompt. The caption
// answers the viewer's most likely next question: if the concept may still be unclear, a fresh "still with us?" kind of
// opener and a re-explanation from a new angle; if it is easy, the most surprising of where it gets serious, where it
// breaks, or what it unlocks. No save ask and no episode line (Lucas: "drop the save this"; "AI 101 Episode N" is too
// hard to track). Code adds a generic Helios line before the hashtags.
// v15 (2026-11-28; planning/Caption Voice/PLAN.md): the caption hands the viewer a prompt to screenshot into any
// chatbot or coding agent, whose first reply is an interactive lesson. Lucas: the prompt that writes the prompt is
// "written at a high level of prompting altitude", so the viewer's prompt carries "specific examples on how to build
// the HTML curriculum that are optimized to that subject and its adjacent subjects". The writer returns only its
// subject-specific part and hashtags; code adds the seeded lead-in and screenshot lines, the fixed LESSON_RULES,
// the Helios line (caption-format.ts composeExplainerCaption). No named skill ("drop the named skill").
export const CAPTION_VERSION = 'explainer-caption-v15';

export const CAPTION_INSTRUCTIONS = `You write one part of the Instagram caption for a finished AI 101 reel, which teaches one AI or software concept to a broad audience. You get the reel's final script: the words the viewer just heard.

The caption hands the viewer a prompt. They screenshot it and paste the screenshot into whatever chatbot or coding agent they use, and that tool's first reply is an interactive lesson. Code writes everything around your part: the lines inviting the screenshot, the fixed instructions that make the first reply the lesson and say how to deliver it (an interactive page when the tool can build one, the chat when it cannot, a short quiz, the length), and a line about the page. You write the part that makes this lesson the best one for this subject, and the hashtags.

HARD CONSTRAINTS. Every one is required.
1. Return JSON matching the schema.
2. \`teach\` is the viewer speaking to their AI, in the first person. Its first sentence names what to teach: this reel's concept, then the two adjacent concepts a learner gains most from next (the ones this concept depends on, or the ones it unlocks). Name each in the plainest words that still identify it exactly.
3. Then, for the concept and for each adjacent concept, say how the lesson should make it click for this subject in particular: what the learner does, what they see change, and what that change shows about how it works. Choose interactions that expose the mechanism. A control that only decorates does not count.
4. End \`teach\` with one sentence on what the quiz must test: the misunderstanding people most often have about this concept.
5. What the script says stays as the script says it. Anything you add is well established and stated accurately. Never invent a number, study, quote, product, or anecdote.
6. Leave to code what code owns: do not say whether to ask questions, what to build the page with, how to format the reply, or how long it takes. No links, no emoji, no hashtags inside \`teach\`. Never name Helios or any author. Name a character from the reel by its role; never call it a "critter".
7. Plain words a 12-year-old follows on one read. Write \`teach\` as short sentences, one part per line, with no blank lines, between ${TEACH_MIN_CHARS} and ${TEACH_MAX_CHARS} characters, so it fits one phone screenshot.
8. \`hashtags\`: 3 to 5 plain hashtags for the concept and its adjacent concepts.`;

/** The cached system prefix: the shared voice, then this caption's structure. */
export function captionSystem(root?: string): string {
  return `${readHeliosVoice(root)}\n\n# This caption\n\n${CAPTION_INSTRUCTIONS}\n\nVersion: ${CAPTION_VERSION}`;
}

const CAPTION_SCHEMA = {
  type: 'object',
  properties: {
    teach: { type: 'string', description: "Your part of the viewer's prompt: what to teach and how the lesson should make each idea click." },
    hashtags: { type: 'array', items: { type: 'string' }, description: '3 to 5 plain hashtags.' },
  },
  required: ['teach', 'hashtags'],
  additionalProperties: false,
} as const;

/** The writer's reply checked and joined as `teach`, a blank line, then the hashtags. Throws the first broken rule. */
export function checkTeach(raw: unknown): string {
  const r = (raw ?? {}) as { teach?: unknown; hashtags?: unknown };
  const teach = (typeof r.teach === 'string' ? r.teach : '').replace(/\r\n/g, '\n').replace(/\n\s*\n+/g, '\n').trim();
  if (!teach) throw new Error('teach is empty');
  if (teach.length < TEACH_MIN_CHARS || teach.length > TEACH_MAX_CHARS) throw new Error(`teach is ${teach.length} characters; keep it between ${TEACH_MIN_CHARS} and ${TEACH_MAX_CHARS}.`);
  if (/https?:\/\/|www\./i.test(teach)) throw new Error('teach has a link; links do not survive a screenshot.');
  if (/#[\p{L}\p{N}_]/u.test(teach)) throw new Error('teach has a hashtag; hashtags go in `hashtags` only.');
  if (countEmoji(teach) > 0) throw new Error('teach has an emoji.');
  if (HELIOS_NAME.test(teach)) throw new Error('teach names Helios. Remove it; code adds the line about the page.');
  checkNoCritter(teach);
  const tags = (Array.isArray(r.hashtags) ? r.hashtags : []).filter((t): t is string => typeof t === 'string').map((t) => t.trim().replace(/^#?/, '#'));
  if (tags.length < 3 || tags.length > 5) throw new Error(`give 3 to 5 hashtags; you gave ${tags.length}.`);
  const bad = tags.find((t) => !/^#[\p{L}\p{N}_]+$/u.test(t));
  if (bad) throw new Error(`"${bad}" is not a plain hashtag.`);
  const text = `${teach}\n\n${tags.join(' ')}`;
  if (text.length > CAPTION_WRITER_MAX_CHARS) throw new Error(`teach and hashtags run ${text.length} characters; keep them within ${CAPTION_WRITER_MAX_CHARS}.`);
  return text;
}

export type CaptionFacts = {
  title: string;
  scope: string | null;
  /** The picked analogy's name (EX3-123); null on a reel without one. */
  analogy?: string | null;
  storyboard: string | null;
  script: string | null;
  source: string | null;
};

export type CaptionDraft = {
  text: string;
  usd: number;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

/** A billed caption call that did not produce a usable post. `spent` is the call to ledger. */
export class CaptionError extends Error {
  constructor(
    message: string,
    readonly spent?: CaptionDraft,
  ) {
    super(message);
  }
}

function clip(value: string | null, max: number): string {
  if (!value) return '';
  return value.length <= max ? value : `${value.slice(0, max)}\n…`;
}

/**
 * Per-post caption inputs: they go in the user message, after the cache breakpoint.
 * `retryReason` is why the previous attempt for this reel was rejected, so the retry is not blind.
 */
export type CaptionOptions = { retryReason?: string };

export function captionUserMessage(facts: CaptionFacts, opts: CaptionOptions): string {
  return [
    "Write your part of this reel's caption: teach and hashtags.",
    '',
    'The final script (SCRIPT.md):',
    clip(facts.script, 12_000),
    ...(opts.retryReason ? ['', `Your last caption for this reel was rejected: ${opts.retryReason.trim()} Fix that, and keep every other rule.`] : []),
  ].join('\n');
}

export function captionParams(facts: CaptionFacts, model: string, opts: CaptionOptions): StructuredParams {
  return {
    model,
    max_tokens: 8000,
    system: cachedSystemText(captionSystem()),
    messages: [{ role: 'user', content: captionUserMessage(facts, opts) }],
    output_config: { format: { type: 'json_schema', schema: CAPTION_SCHEMA } },
  };
}

function draftFrom(message: Anthropic.Message, text: string): CaptionDraft {
  const usage = message.usage as MessageUsageLike['usage'];
  const buckets = usageBucketsFromMessage({ usage }, '1h');
  return {
    text,
    usd: Number(priceAnthropicUsage(buckets, { modelId: message.model }).costUsd),
    model: message.model,
    inputTokens: buckets.uncachedInputTokens,
    outputTokens: buckets.outputTokens,
    cacheReadTokens: buckets.cacheReadInputTokens,
    cacheWriteTokens: buckets.cacheCreation5mInputTokens + buckets.cacheCreation1hInputTokens,
  };
}

function squash(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** v7 (EX3-121): "critter" is the drawing style's word, never shown. Throws a reason the retry can use. */
export function checkNoCritter(caption: string): void {
  const said = /\bcritters?\b/i.exec(caption);
  if (said) throw new Error(`The caption says "${said[0]}". Name each character by its role in the reel (the waiter, the searcher); never "critter".`);
}

/**
 * Live caption. Tests pass a stub into the render job instead of calling this, or a stub
 * `client` here; nothing reaches the API without the lazy import below.
 */
export async function writeExplainerCaption(
  facts: CaptionFacts,
  model: string,
  opts: CaptionOptions & { client?: Pick<Anthropic, 'messages'> },
): Promise<CaptionDraft> {
  const client = opts.client ?? (await import('@/lib/anthropic')).anthropic;
  const message = await client.messages.create(captionParams(facts, model, opts) as never);
  const priced = draftFrom(message as Anthropic.Message, '');
  let text: string;
  try {
    text = checkTeach(structuredJson(message as Anthropic.Message, 'explainer caption'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CaptionError(detail, priced);
  }
  return { ...priced, text };
}
