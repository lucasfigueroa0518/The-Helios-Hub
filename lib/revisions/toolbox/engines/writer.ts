/**
 * The shared general writer: one Claude call (Sonnet 5.5, the revisions writer price) that returns a patch over
 * the target's text fields only. Used by every type with no writer of its own (Wildcard, new types).
 *
 * Prompt caching (CLAUDE.md): tools → system → messages. The one tool is marked; the system is the shared writer
 * instructions then the type's guide (steps, rules, fields) with the breakpoint on that last stable block; the
 * post, the part and the request are the per-call user turn, never marked.
 *
 * The live client is built on first use (importing this file opens nothing); tests inject `create`.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { priceCall } from '@/lib/stories/cost';

import type { KitCtx, RevisionKit, Target, ToolResult } from '../../kit';
import { WRITER_INSTRUCTIONS, WRITER_TOOL_NAME } from '../prompts';
import { failed, notFor } from '../results';
import type { Engines, FieldDef, MessagesCreate, Metered, Patch, ToolboxOptions, TypeAdapter } from '../types';
import { viewOf } from '../fields';

export const WRITER_MODEL = 'claude-sonnet-5-5';
/** One writer call: a cached ~3k-token system, a few hundred tokens of post, under 1k out. */
export const WRITER_ESTIMATE_USD = 0.05;
const MAX_TOKENS = 2000;
/** The post's words as context, at most this many characters. */
const CONTEXT_CHARS = 8000;

export const WRITER_TOOL: Anthropic.Tool = {
  name: WRITER_TOOL_NAME,
  description: 'Submit the new text for the fields you change. Call it once.',
  input_schema: {
    type: 'object',
    properties: {
      patch: {
        type: 'array',
        description: 'One entry per field you change.',
        items: {
          type: 'object',
          properties: { path: { type: 'string', description: 'The field path exactly as given.' }, value: { type: 'string', description: 'The whole new text.' } },
          required: ['path', 'value'],
          additionalProperties: false,
        },
      },
      note: { type: 'string', description: 'One short line on what changed.' },
    },
    required: ['patch'],
    additionalProperties: false,
  },
};

let live: MessagesCreate | null = null;
/** The live Messages call, built once on first use. */
export async function liveCreate(): Promise<MessagesCreate> {
  if (!live) {
    const { newAnthropic } = await import('@/lib/anthropic-client');
    const client = newAnthropic();
    live = (p) => client.messages.create(p) as Promise<Anthropic.Message>;
  }
  return live;
}

/** A reply's price at its model's list rates (lib/stories/cost: Sonnet 5.5 $2/$10, cache reads 0.1x, 1h writes 2x). */
export const priceOf = (res: Anthropic.Message, model: string): number => priceCall(model, res.usage).usd;

/** The type's guide as the writer needs it (static per type: the cached block). */
export function writerTypeBlock(label: string, guide: RevisionKit['guide']): string {
  return [`How ${label} posts are made.`, '', '## Pipeline steps', guide.steps, '', '## House rules', guide.rules, '', '## Fields', guide.fields].join('\n');
}

export type WriterInput = {
  label: string;
  guide: RevisionKit['guide'];
  /** The post's text, for continuity (per call). */
  post: unknown;
  element: string;
  fields: { path: string; value: unknown; limit?: string; max?: number }[];
  brief: string;
};

/** The writer's request: tools → system (both cached) → the post, the part and the request (not cached). */
export function buildWriterRequest(i: WriterInput): Anthropic.MessageCreateParamsNonStreaming {
  let post = JSON.stringify(i.post);
  if (post.length > CONTEXT_CHARS) post = `${post.slice(0, CONTEXT_CHARS)}…`;
  const fields = i.fields.map((f) => ({ path: f.path, now: f.value, ...(f.limit ? { limit: f.limit } : {}), ...(f.max != null ? { max_characters: f.max } : {}) }));
  const suffix = [
    `THE POST (its words now, for continuity)\n${post}`,
    `THE PART TO REWRITE: ${i.element}\nEditable fields:\n${JSON.stringify(fields, null, 2)}`,
    `WHAT THE PERSON ASKED\n${i.brief.trim()}`,
  ].join('\n\n');
  return {
    model: WRITER_MODEL,
    max_tokens: MAX_TOKENS,
    tools: [WRITER_TOOL],
    // Sonnet 5.5 rejects a forced tool_choice (400): auto, and the instructions say to answer only through the tool.
    tool_choice: { type: 'auto' },
    system: [{ type: 'text', text: WRITER_INSTRUCTIONS }, { type: 'text', text: writerTypeBlock(i.label, i.guide) }],
    messages: [{ role: 'user', content: [{ type: 'text', text: suffix }] }],
  };
}

/** The writer's answer as a patch over the allowed paths only (anything else it sent is dropped). */
export function readWriterReply(res: Anthropic.Message, allowed: ReadonlySet<string>): { patch: Patch; note: string } {
  const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === WRITER_TOOL_NAME);
  const input = (call?.input ?? {}) as { patch?: unknown; note?: unknown };
  const patch: Patch = [];
  for (const p of Array.isArray(input.patch) ? input.patch : []) {
    const o = p as { path?: unknown; value?: unknown };
    if (typeof o?.path !== 'string' || !allowed.has(o.path.trim())) continue;
    if (typeof o.value !== 'string') continue;
    patch.push({ path: o.path.trim(), value: o.value });
  }
  return { patch, note: typeof input.note === 'string' ? input.note : '' };
}

/** Text-only view of the post for the writer's context (no media, no design HTML). */
function wordsOfPost<R>(adapter: TypeAdapter<R>, r: R, status: KitCtx['post']['status']) {
  return viewOf(adapter, r, status).elements.map((e) => ({ id: e.id, label: e.label, words: Object.fromEntries(e.fields.filter((f) => f.kind === 'text' && typeof f.value === 'string' && !/<[a-z][\s\S]*>/i.test(f.value)).map((f) => [f.path, f.value])) }));
}

/** The general writer for a type, as an engine. */
export function generalWriter<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions = {}): NonNullable<Engines<R>['writer']> {
  return async (ctx: KitCtx, i: { recipe: R; target: Target; brief: string; fields: FieldDef<R>[] }, m: Metered): Promise<{ patch: Patch; note?: string } | ToolResult> => {
    const fields = i.fields.filter((f) => f.kind === 'text' && !f.locked && !f.design);
    if (!fields.length) return notFor(`This part of a ${adapter.label} post has no words the writer can change.`);
    if (m.stopped()) m.halt();
    const create = opts.create ?? (await liveCreate());
    const req = buildWriterRequest({
      label: adapter.label,
      guide: adapter.guide,
      post: wordsOfPost(adapter, i.recipe, ctx.post.status),
      element: i.target.element ?? i.target.path ?? '',
      fields: fields.map((f) => ({ path: f.path, value: f.get(i.recipe), limit: f.limit, max: f.max })),
      brief: i.brief,
    });
    const res = await create(req);
    m.spend(priceOf(res, String(req.model)));
    const out = readWriterReply(res, new Set(fields.map((f) => f.path)));
    if (!out.patch.length) return failed('the writer sent back no new words', m.spent);
    return out;
  };
}
