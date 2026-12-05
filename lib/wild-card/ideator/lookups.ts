/**
 * The brainstorm's client tools: open_card (the whole card, its caption and up to four images) and
 * hub_lookup (short rows from what the hub already holds). Read-only; the sources are injected.
 */
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import { imageBlock, readImageFromDisk, resolveImagePath, type ReadImage } from '@/lib/wild-card/trend/llm';

import { cardText } from './card-text';
import { errorText, type ClientToolResult } from './loop';
import { HUB_SOURCES, MAX_IMAGES_PER_CARD, MAX_OPEN_CARDS, type HubRow, type HubSource, type IdeatorSources, type PoolCard } from './types';

export const HUB_LOOKUP_MAX_ROWS = 15;

const field = (input: unknown, key: string): unknown => (input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined);
const fail = (text: string): ClientToolResult => ({ content: text, isError: true, note: text });

export function clampLimit(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return HUB_LOOKUP_MAX_ROWS;
  return Math.min(HUB_LOOKUP_MAX_ROWS, Math.max(1, Math.round(n)));
}

/** `- title — detail (date) url`, leaving out the parts a row doesn't have. */
export function hubRowLine(r: HubRow): string {
  const date = r.date ? r.date.slice(0, 10) : null;
  return ['-', r.title.trim() || '(untitled)', r.detail.trim() ? `— ${r.detail.trim()}` : null, date ? `(${date})` : null, r.url].filter(Boolean).join(' ');
}

/**
 * A card's post images (up to MAX_IMAGES_PER_CARD, read from rootDir/runDir) and the note that goes
 * before them. open_card and the brief both read a card this way.
 */
export async function cardImages(
  card: PoolCard,
  a: { readImage?: ReadImage; rootDir: string },
): Promise<{ images: Anthropic.ImageBlockParam[]; skipped: number[]; lines: string[] }> {
  const read = a.readImage ?? readImageFromDisk;
  const files = card.input.images.files.slice(0, MAX_IMAGES_PER_CARD);
  const baseDir = path.join(a.rootDir, card.runDir);
  const images: Anthropic.ImageBlockParam[] = [];
  const skipped: number[] = [];
  for (const [i, file] of files.entries()) {
    try {
      images.push(imageBlock(await read(resolveImagePath(file, baseDir))));
    } catch {
      skipped.push(i + 1);
    }
  }
  const lines: string[] = [];
  if (images.length) lines.push(`${images.length} image${images.length === 1 ? '' : 's'} of the post follow, in order.`);
  if (skipped.length) lines.push(`Image${skipped.length === 1 ? '' : 's'} ${skipped.join(', ')} of the post could not be read and ${skipped.length === 1 ? 'is' : 'are'} left out.`);
  return { images, skipped, lines };
}

export function makeClientTools(a: { pool: PoolCard[]; sources: IdeatorSources; readImage?: ReadImage; rootDir: string }): {
  run(name: string, input: unknown): Promise<ClientToolResult>;
  opened: string[];
} {
  const byId = new Map(a.pool.map((c) => [c.postId, c]));
  const opened: string[] = [];

  async function openCard(input: unknown): Promise<ClientToolResult> {
    const id = String(field(input, 'post_id') ?? '').trim();
    const card = byId.get(id);
    if (!card) return fail(`No card ${id} in tonight's pool.`);
    if (!opened.includes(id)) {
      if (opened.length >= MAX_OPEN_CARDS) return fail(`You have opened ${MAX_OPEN_CARDS} cards, the most for one night; build on the cards you opened.`);
      opened.push(id);
    }
    const { images, skipped, lines: imageLines } = await cardImages(card, a);
    const lines = [cardText(card, { caption: true }), ...imageLines];
    return {
      content: [{ type: 'text', text: lines.join('\n') }, ...images],
      isError: false,
      note: `${images.length} image${images.length === 1 ? '' : 's'}${skipped.length ? `, ${skipped.length} unreadable` : ''}`,
    };
  }

  async function hubLookup(input: unknown): Promise<ClientToolResult> {
    const source = String(field(input, 'source') ?? '');
    if (!(HUB_SOURCES as readonly string[]).includes(source)) return fail(`No hub source "${source}"; use one of: ${HUB_SOURCES.join(', ')}.`);
    const query = String(field(input, 'query') ?? '').trim() || null;
    const limit = clampLimit(field(input, 'limit'));
    let rows: HubRow[];
    try {
      rows = await a.sources.hubLookup(source as HubSource, query, limit);
    } catch (err) {
      return fail(`Lookup failed: ${errorText(err)}`);
    }
    rows = rows.slice(0, limit);
    return { content: rows.length ? rows.map(hubRowLine).join('\n') : 'No rows.', isError: false, note: `${rows.length} rows` };
  }

  return {
    opened,
    async run(name, input) {
      if (name === 'open_card') return openCard(input);
      if (name === 'hub_lookup') return hubLookup(input);
      return fail(`No tool named ${name}.`);
    },
  };
}
