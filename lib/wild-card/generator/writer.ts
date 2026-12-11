/**
 * The writing node (makers-contract.md §1 step 1): one Opus call that writes every 'write' slot on a
 * post from its charter, with the inspiring post's images in view. Structured output
 * (`output_config.format`): `{ slots: [{ frame, element, text }] }`. Code checks it against
 * writeSlots(charter): every slot once, no others, text non-empty; one retry with the problems.
 *
 * Fix mode (step 6) is the same call with the reviewer's writer orders and the words as they stand.
 *
 * Prompt caching: the system prompt is static across a run and carries the only breakpoint; the
 * charter and the images are the per-post suffix after it. A one-shot call, so no conversation cache.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { emptyStats, errorText, recordUsage, StepError, type Check } from '@/lib/wild-card/ideator/loop';
import type { CallStats } from '@/lib/wild-card/ideator/types';
import { assertUnderCap, RUN_CACHE_TTL, SpendCapError, structuredText, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';

import { buildWriterSystem, renderWriterUser, writeSlots } from './maker-prompts';
import { WRITER_MODEL_DEFAULT, type Words, type WriterResult } from './post-types';
import type { Charter } from './types';

export const WRITER_MAX_TOKENS = 16_000;
/** A structured call is retried once with its problems (makers-contract.md §1 step 1). */
export const MAX_STRUCTURED_RETRIES = 1;

export function writerOutputSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      slots: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            frame: { type: 'integer', description: 'The frame number the slot is on' },
            element: { type: 'string', description: 'The element name, exactly as the charter gives it' },
            text: { type: 'string', description: 'The words, exactly as they will appear on the frame' },
          },
          required: ['frame', 'element', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['slots'],
    additionalProperties: false,
  };
}

const slotKey = (frame: number, element: string) => `${frame}:${element}`;

/** The words against the charter's slots: each once, no others, text non-empty. Returned in slot order, trimmed. */
export function validateWords(c: Charter, input: unknown): Check<Words> {
  const raw = (input && typeof input === 'object' ? (input as { slots?: unknown }).slots : undefined) as unknown;
  if (!Array.isArray(raw)) return { ok: false, errors: ['The answer has no slots array.'] };
  const wanted = writeSlots(c);
  const wantedKeys = new Set(wanted.map((s) => slotKey(s.frame, s.element)));
  const got = new Map<string, string>();
  const errors: string[] = [];
  for (const s of raw as unknown[]) {
    const o = (s ?? {}) as { frame?: unknown; element?: unknown; text?: unknown };
    if (typeof o.frame !== 'number' || typeof o.element !== 'string') {
      errors.push(`A slot is missing its frame or element: ${JSON.stringify(s)}.`);
      continue;
    }
    const key = slotKey(o.frame, o.element);
    if (!wantedKeys.has(key)) {
      errors.push(`frame ${o.frame} · ${o.element} is not one of your slots; return only the slots listed.`);
      continue;
    }
    if (got.has(key)) {
      errors.push(`frame ${o.frame} · ${o.element} appears more than once; give each slot one text.`);
      continue;
    }
    const text = typeof o.text === 'string' ? o.text.trim() : '';
    if (!text) errors.push(`frame ${o.frame} · ${o.element} has no text.`);
    got.set(key, text);
  }
  for (const s of wanted) if (!got.has(slotKey(s.frame, s.element))) errors.push(`frame ${s.frame} · ${s.element} is missing; write a text for it.`);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { slots: wanted.map((s) => ({ frame: s.frame, element: s.element, text: got.get(slotKey(s.frame, s.element))! })) } };
}

/** Sum several calls' stats into one (a failed step reports what it spent). */
export function sumStats(model: string, all: CallStats[]): CallStats {
  const out = emptyStats(model);
  for (const s of all) {
    out.turns += s.turns;
    out.searches += s.searches;
    out.inputTokens += s.inputTokens;
    out.outputTokens += s.outputTokens;
    out.costUsd += s.costUsd;
  }
  return out;
}

export interface StructuredCallOptions<T> {
  create: MessagesCreate;
  model: string;
  system: string;
  user: Anthropic.ContentBlockParam[];
  schema: Record<string, unknown>;
  maxTokens: number;
  /** Parse + check the JSON; errors go back to the model once. */
  check(json: unknown): Check<T>;
  tally?: SpendTally;
  capUsd?: number;
  label: string;
}

/**
 * One structured-output call with one retry. The retry continues the conversation when the reply
 * had text (so the model sees what it wrote) and otherwise asks again with the problems appended.
 * Throws a StepError (spend attached) when the retry fails too; a SpendCapError passes through.
 */
export async function structuredCall<T>(o: StructuredCallOptions<T>): Promise<{ value: T; stats: CallStats }> {
  const stats = emptyStats(o.model);
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: o.user }];
  let lastErrors: string[] = [];
  try {
    for (let attempt = 0; attempt <= MAX_STRUCTURED_RETRIES; attempt++) {
      assertUnderCap(o.tally, o.capUsd, o.label);
      // SDK 0.65 does not type output_config; the API accepts format here.
      const request = {
        model: o.model,
        max_tokens: o.maxTokens,
        system: cachedSystemText(o.system, RUN_CACHE_TTL),
        messages: messages.slice(),
        output_config: { format: { type: 'json_schema', schema: o.schema } },
      } as unknown as Anthropic.MessageCreateParamsNonStreaming;
      const message = await o.create(request);
      recordUsage(stats, message, o.tally);
      let text: string | null = null;
      try {
        text = structuredText(message);
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error('The reply is not JSON.');
        }
        const r = o.check(json);
        if (r.ok) return { value: r.value, stats };
        lastErrors = r.errors;
      } catch (e) {
        lastErrors = [errorText(e)];
      }
      const note = `Your answer has these problems. Fix them and answer again in full:\n${lastErrors.map((x) => `- ${x}`).join('\n')}`;
      if (text !== null) {
        messages.push({ role: 'assistant', content: message.content as Anthropic.ContentBlockParam[] }, { role: 'user', content: [{ type: 'text', text: note }] });
      } else {
        messages.splice(0, messages.length, { role: 'user', content: [...o.user, { type: 'text', text: note }] });
      }
    }
    throw new Error(`${o.label}: no valid answer after a retry: ${lastErrors.join('; ')}`);
  } catch (e) {
    if (e instanceof SpendCapError || e instanceof StepError) throw e;
    throw new StepError(errorText(e), stats, [], { cause: e });
  }
}

export interface WriteWordsOptions {
  create: MessagesCreate;
  model?: string;
  charter: Charter;
  /** The inspiring post's images. */
  images: Anthropic.ImageBlockParam[];
  /** Fix mode: the words as they stand and the reviewer's writer orders. */
  fix?: { words: Words; orders: string[] };
  tally?: SpendTally;
  capUsd?: number;
}

export async function writeWords(o: WriteWordsOptions): Promise<WriterResult> {
  const model = o.model ?? WRITER_MODEL_DEFAULT;
  // A post whose only words are the hook (G44) has nothing to write: no call.
  if (!writeSlots(o.charter).length) return { words: { slots: [] }, stats: emptyStats(model) };
  const r = await structuredCall<Words>({
    create: o.create,
    model,
    system: buildWriterSystem(),
    user: [{ type: 'text', text: renderWriterUser(o.charter, o.fix) }, ...o.images],
    schema: writerOutputSchema(),
    maxTokens: WRITER_MAX_TOKENS,
    check: (json) => validateWords(o.charter, json),
    tally: o.tally,
    capUsd: o.capUsd,
    label: o.fix ? 'Writer (fix)' : 'Writer',
  });
  return { words: r.value, stats: r.stats };
}
