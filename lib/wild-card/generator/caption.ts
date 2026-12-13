/**
 * The caption (makers-contract.md §1 step 4): one Sonnet call in the page's one voice. System =
 * buildCaptionSystem(readHeliosVoice()), cached; user = the charter's glance and frames with the
 * finished words, then the rendered frames in order. Plain text out. The model never writes the
 * Helios line: makePost appends heliosLine('wild_card', post id) once, at final assembly, after any
 * reviewer fix pass (withHeliosLine), so no fix can strip or rewrite it.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { heliosLine } from '@/lib/social/captions/helios-line';
import { readHeliosVoice } from '@/lib/social/voice/voice';
import { emptyStats, errorText, recordUsage, StepError } from '@/lib/wild-card/ideator/loop';
import { assertUnderCap, imageBlock, readImageFromDisk, RUN_CACHE_TTL, SpendCapError, type MessagesCreate, type ReadImage, type SpendTally } from '@/lib/wild-card/trend/llm';

import { buildCaptionSystem, charterText } from './maker-prompts';
import { CAPTION_MODEL_DEFAULT, type CaptionResult, type RenderedFrame, type Words } from './post-types';
import type { Charter } from './types';

export const CAPTION_MAX_TOKENS = 4_000;

/** The rendered frames as image blocks, in frame order. */
export async function frameImages(frames: RenderedFrame[], readImage: ReadImage = readImageFromDisk): Promise<Anthropic.ImageBlockParam[]> {
  const sorted = [...frames].sort((a, b) => a.n - b.n);
  return Promise.all(sorted.map(async (f) => imageBlock(await readImage(f.png))));
}

export function renderCaptionUser(c: Charter, words: Words, frameCount: number, fix?: { caption: string; orders: string[] }): string {
  return [
    charterText(c, ['glance', 'frames'], words),
    ...(fix
      ? [
          '# Fix',
          'The reviewer read the finished post and its caption. Change what these orders name, keep the rest of the caption as it is, and reply with the whole caption.',
          fix.orders.map((o) => `- ${o}`).join('\n'),
          `# The caption now\n${fix.caption}`,
        ]
      : []),
    `The finished post's ${frameCount} frame${frameCount === 1 ? '' : 's'} follow${frameCount === 1 ? 's' : ''} in order.`,
    'Reply with the caption only, exactly as it will be posted.',
  ].join('\n\n');
}

/** The caption text: the reply's text blocks, trimmed, with one wrapping pair of quotes removed. */
export function captionFromMessage(message: Anthropic.Message): string {
  if (message.stop_reason === 'refusal') throw new Error('The model refused');
  if (message.stop_reason === 'max_tokens') throw new Error('Output cut off at max_tokens');
  const text = message.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  const unquoted = /^"[\s\S]*"$/.test(text) && !text.slice(1, -1).includes('"') ? text.slice(1, -1).trim() : text;
  if (!unquoted) throw new Error('No caption in the reply');
  return unquoted;
}

/** The posted caption: the model's caption, a blank line, then the code-written Helios line. `seed` is the post id. */
export function withHeliosLine(caption: string, seed: string): string {
  const line = heliosLine('wild_card', seed);
  const body = caption.trim();
  return body.endsWith(line) ? body : `${body}\n\n${line}`;
}

export interface WriteCaptionOptions {
  create: MessagesCreate;
  model?: string;
  charter: Charter;
  words: Words;
  frames: RenderedFrame[];
  tally?: SpendTally;
  capUsd?: number;
  /** Reads the frame PNGs (default: from disk). */
  readImage?: ReadImage;
  /** Repo root the voice file is read from (default: cwd). */
  rootDir?: string;
  /** Fix mode: the caption now and the reviewer's orders for it. */
  fix?: { caption: string; orders: string[] };
}

export async function writeCaption(o: WriteCaptionOptions): Promise<CaptionResult> {
  const model = o.model ?? CAPTION_MODEL_DEFAULT;
  const stats = emptyStats(model);
  try {
    assertUnderCap(o.tally, o.capUsd, 'Caption');
    const images = await frameImages(o.frames, o.readImage);
    const message = await o.create({
      model,
      max_tokens: CAPTION_MAX_TOKENS,
      system: cachedSystemText(buildCaptionSystem(readHeliosVoice(o.rootDir)), RUN_CACHE_TTL),
      messages: [{ role: 'user', content: [{ type: 'text', text: renderCaptionUser(o.charter, o.words, images.length, o.fix) }, ...images] }],
    });
    recordUsage(stats, message, o.tally);
    return { caption: captionFromMessage(message), stats };
  } catch (e) {
    if (e instanceof SpendCapError) throw e;
    throw new StepError(`Caption: ${errorText(e)}`, stats, [], { cause: e });
  }
}
