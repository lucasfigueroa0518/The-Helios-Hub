/**
 * Shared plumbing for the Trend node's model calls (the Haiku judge and the interpret writer):
 * the injectable Messages call, Claude prices, image blocks, and a spend tally with a cap.
 *
 * Nothing here reaches a live API. Every caller takes a `MessagesCreate`, so tests pass a stub and
 * only a runner builds one from a real client.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import type { PromptCacheTtl } from '@/lib/anthropic-cache';

export type MessagesCreate = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

/** Reads one image file. Injectable so tests never touch the disk. */
export type ReadImage = (file: string) => Promise<Uint8Array>;

export const readImageFromDisk: ReadImage = async (file) => new Uint8Array(await readFile(file));

/** USD per million tokens. Cache writes are priced from `input` × the TTL multiplier. */
export interface ClaudePrice {
  input: number;
  output: number;
  cacheRead: number;
}

/** Prices given for this build (2026-12-04). Add a model here before configuring it. */
export const CLAUDE_PRICES: Record<string, ClaudePrice> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
};

/** USD per web search: $10 per 1,000 searches (platform pricing page, 2026-12-04), billed via usage.server_tool_use. */
export const WEB_SEARCH_USD = 0.01;

export const CACHE_WRITE_MULTIPLIER: Record<PromptCacheTtl, number> = { '5m': 1.25, '1h': 2 };

/**
 * A nightly run makes its calls back to back, and every read refreshes a 5-minute entry, so the
 * cheaper 5-minute write is enough.
 */
export const RUN_CACHE_TTL: PromptCacheTtl = '5m';

export type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

export function priceFor(model: string, prices: Record<string, ClaudePrice> = CLAUDE_PRICES): ClaudePrice {
  const price = prices[model];
  if (!price) throw new Error(`No price for model ${model}; add it to CLAUDE_PRICES before using it`);
  return price;
}

/** Total input tokens the call was billed for: uncached suffix + cache reads + cache writes. */
export function totalInputTokens(usage: UsageLike): number {
  return (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
}

/**
 * Cost of one call from its usage. `input_tokens` is only the suffix after the last breakpoint;
 * cache reads and writes are separate buckets. Writes use the TTL split when the API gives it,
 * else `fallbackTtl`. Web searches the call ran are added at WEB_SEARCH_USD each.
 */
export function claudeCostUsd(
  model: string,
  usage: UsageLike,
  fallbackTtl: PromptCacheTtl = RUN_CACHE_TTL,
  prices: Record<string, ClaudePrice> = CLAUDE_PRICES,
): number {
  const p = priceFor(model, prices);
  const split = usage.cache_creation;
  const w5 = split ? split.ephemeral_5m_input_tokens ?? 0 : fallbackTtl === '5m' ? usage.cache_creation_input_tokens ?? 0 : 0;
  const w1 = split ? split.ephemeral_1h_input_tokens ?? 0 : fallbackTtl === '1h' ? usage.cache_creation_input_tokens ?? 0 : 0;
  const usd =
    (usage.input_tokens ?? 0) * p.input +
    (usage.cache_read_input_tokens ?? 0) * p.cacheRead +
    w5 * p.input * CACHE_WRITE_MULTIPLIER['5m'] +
    w1 * p.input * CACHE_WRITE_MULTIPLIER['1h'] +
    (usage.output_tokens ?? 0) * p.output;
  return usd / 1_000_000 + (usage.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
}

/** Running tally of one judge's (or the writer's) calls across a run. */
export interface SpendTally {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export function createSpendTally(): SpendTally {
  return { calls: 0, inputTokens: 0, costUsd: 0, outputTokens: 0 };
}

export class SpendCapError extends Error {
  constructor(label: string, capUsd: number, spentUsd: number) {
    super(`${label} spend cap $${capUsd} reached ($${spentUsd.toFixed(5)} spent)`);
    this.name = 'SpendCapError';
  }
}

/**
 * Refuse the next call once the tally reaches the approved cap. Calls already in flight finish,
 * so the overshoot is at most one concurrent batch.
 */
export function assertUnderCap(tally: SpendTally | undefined, capUsd: number | undefined, label: string): void {
  if (!tally || capUsd === undefined) return;
  if (tally.costUsd >= capUsd) throw new SpendCapError(label, capUsd, tally.costUsd);
}

export function addToTally(tally: SpendTally | undefined, inputTokens: number, outputTokens: number, costUsd: number): void {
  if (!tally) return;
  tally.calls += 1;
  tally.inputTokens += inputTokens;
  tally.outputTokens += outputTokens;
  tally.costUsd += costUsd;
}

type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

/** The image type from its first bytes (the extension can lie). */
export function sniffImageType(bytes: Uint8Array): ImageMediaType {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  throw new Error('Unsupported image: not JPEG, PNG, GIF or WebP');
}

/** Resolve an image path: absolute as is, relative against the run folder when one is given. */
export function resolveImagePath(file: string, baseDir?: string): string {
  return path.isAbsolute(file) || !baseDir ? file : path.join(baseDir, file);
}

export async function readImages(files: string[], readImage: ReadImage = readImageFromDisk, baseDir?: string): Promise<Uint8Array[]> {
  return Promise.all(files.map((file) => readImage(resolveImagePath(file, baseDir))));
}

export function imageBlock(bytes: Uint8Array): Anthropic.ImageBlockParam {
  return {
    type: 'image',
    source: { type: 'base64', media_type: sniffImageType(bytes), data: Buffer.from(bytes).toString('base64') },
  };
}

/** The JSON text of a structured-output reply, or an error naming why there is none. */
export function structuredText(message: Anthropic.Message): string {
  if (message.stop_reason === 'refusal') throw new Error('The model refused');
  if (message.stop_reason === 'max_tokens') throw new Error('Output cut off at max_tokens');
  const text = message.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  if (!text.trim()) throw new Error('No text in the reply');
  return text;
}
