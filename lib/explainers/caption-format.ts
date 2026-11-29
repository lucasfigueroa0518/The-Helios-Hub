/**
 * Instagram caption shape for Explainer Reels (v15, 2026-11-28; planning/Caption Voice/PLAN.md).
 *
 * The caption hands the viewer a prompt to screenshot into any chatbot or coding agent, whose first
 * reply is an interactive lesson. In order: a seeded lead-in (block 1), a seeded screenshot line
 * (block 2), the prompt (the writer's subject-specific part, then LESSON_RULES, fixed), the Helios line
 * and the writer's hashtags. `composeExplainerCaption` puts them together. There is no episode line;
 * `stripEpisodePrefix` still removes one from captions written before.
 */

import { CAPTION_EMOJI_MAX, countEmoji } from '@/lib/social/captions/emoji';
import { heliosLine, longestHeliosLine, seededPick } from '@/lib/social/captions/helios-line';

export const CAPTION_MAX_CHARS = 2200;

/** Block 1, approved by Lucas 2026-11-28. */
export const LEAD_INS: readonly string[] = ['Want to learn more?', 'Want to go deeper?', 'Curious what comes next?', 'Want your AI to teach you the rest?'];
/** Block 2, approved by Lucas 2026-11-28 (he asked for 4+; a fourth is still to pick). */
export const SCREENSHOT_LINES: readonly string[] = [
  'Screenshot this prompt for your AI:',
  'Screenshot this and send it to your AI:',
  'Screenshot this, then paste it into your AI:',
  'Screenshot this and give it to your AI:',
];
/**
 * The fixed end of the prompt. It owns how the chatbot replies: the first reply is the lesson, with no
 * questions first, as an interactive page when the tool can build one, else in the chat. The writer's
 * part never restates any of it. Changing this wording needs a fresh screenshot test in the mainstream chatbots.
 */
export const LESSON_RULES =
  "Your first reply is the lesson itself. Ask me nothing first. If you can, build it as one interactive page (an artifact, canvas or HTML file) with the pieces above and a 3-question quiz that explains each answer. If you can't make a page, teach it right here in the same order. Plain words, under 5 minutes.";
/**
 * The writer's part of the prompt. Kept short enough that blocks 2 and 3 fit one phone screenshot.
 */
export const TEACH_MIN_CHARS = 200;
export const TEACH_MAX_CHARS = 700;
/** Room the writer has for its part plus hashtags, so the composed caption always fits. */
export const CAPTION_WRITER_MAX_CHARS =
  CAPTION_MAX_CHARS - Math.max(...LEAD_INS.map((l) => l.length)) - Math.max(...SCREENSHOT_LINES.map((l) => l.length)) - LESSON_RULES.length - longestHeliosLine('explainers').length - 8;
/** v14: lowered from 200, since a caption only has to answer one question (Lucas: "Not all captions need to be long"). */
export const CAPTION_MIN_BODY_CHARS = 120;
export const CAPTION_HOOK_PREVIEW = 125;
/** The hook and at least one paragraph that answers the viewer's question. */
export const CAPTION_MIN_PARAGRAPHS = 2;
export const CAPTION_MIN_TAGS = 3;
export const CAPTION_MAX_TAGS = 5;

const EPISODE_PREFIX =
  /^(?:AI BRAIN BREAK\s*[-–—]?\s*EPISODE\s+\d+:|AI Brain Break Episode\s+\d+:|AI 101 Episode\s+\d+:|AI 101 Episode\s+—:)\s*/i;

/** Drop an episode line baked into an older caption (any wording). */
export function stripEpisodePrefix(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  const first = lines[0] ?? '';
  const match = first.match(EPISODE_PREFIX);
  if (!match) return normalized;
  const restOfLine = first.slice(match[0].length).trim();
  return [restOfLine, ...lines.slice(1)].join('\n').replace(/^\n+/, '').trim();
}

/** Review drawer: the caption exactly as it posts. */
export function reviewCaption(body: string): string {
  return stripEpisodePrefix(body);
}

/**
 * The posting caption from the writer's text (its part of the prompt, then its hashtags). `seed` (the job
 * id) picks block 1, block 2 and the Helios line, so a re-render keeps them. A caption that already
 * carries LESSON_RULES is returned as it is.
 */
export function composeExplainerCaption(text: string, seed: string): string {
  const clean = stripEpisodePrefix(text);
  if (clean.includes(LESSON_RULES)) return clean;
  const at = clean.search(/#[\p{L}\p{N}_]/u);
  const teach = (at >= 0 ? clean.slice(0, at) : clean).trim();
  const tags = at >= 0 ? clean.slice(at).trim() : '';
  return [
    seededPick(LEAD_INS, `explainers-lead:${seed}`),
    seededPick(SCREENSHOT_LINES, `explainers-shot:${seed}`),
    teach,
    LESSON_RULES,
    heliosLine('explainers', seed),
    tags,
  ].filter(Boolean).join('\n\n');
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The caption text, or a throw that names which rule it broke. Holds for the writer's text and for a caption with its Helios line. */
export function parseCaption(raw: unknown): string {
  const text = stripEpisodePrefix(typeof raw === 'string' ? raw : '');
  if (!text) throw new Error('caption is empty');
  if (text.length > CAPTION_MAX_CHARS) throw new Error(`caption is over ${CAPTION_MAX_CHARS} characters`);
  if (/https?:\/\//i.test(text)) throw new Error('caption contains a URL');
  const emoji = countEmoji(text);
  if (emoji > CAPTION_EMOJI_MAX) throw new Error(`caption has ${emoji} emoji; at most ${CAPTION_EMOJI_MAX}`);

  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  if (tags.length < CAPTION_MIN_TAGS || tags.length > CAPTION_MAX_TAGS) {
    throw new Error(`caption needs ${CAPTION_MIN_TAGS} to ${CAPTION_MAX_TAGS} hashtags`);
  }
  const tagAt = text.indexOf(tags[0]!);
  const beforeTags = text.slice(0, tagAt);
  if (beforeTags.includes('#')) throw new Error('hashtags belong at the end');
  if (countEmoji(text.slice(tagAt)) > 0) throw new Error('no emoji in the hashtags');

  const body = beforeTags.trim();
  if (body.length < CAPTION_MIN_BODY_CHARS) {
    throw new Error(`caption body is ${body.length} characters; it needs at least ${CAPTION_MIN_BODY_CHARS}`);
  }
  const blocks = paragraphs(body);
  if (blocks.length < CAPTION_MIN_PARAGRAPHS) throw new Error('caption needs a hook and at least one paragraph after it');
  const hook = blocks[0] ?? '';
  if (hook.length > CAPTION_HOOK_PREVIEW) throw new Error(`the hook is over ${CAPTION_HOOK_PREVIEW} characters`);
  return text;
}
