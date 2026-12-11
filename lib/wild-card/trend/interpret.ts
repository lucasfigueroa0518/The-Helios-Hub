/**
 * Interpret (planning/Wild Card/interpret.md): one card per picked post, written by a writing model
 * (Opus 5.5 by default) so the ideator can build from it.
 *
 * Prompt caching: system = the card rules (parsed from interpret.md at run time) + the "what we
 * want" card, with an explicit breakpoint, shared by the night's ~15 calls. The user message (the
 * post's images, numbers, caption, comments and the judge's asset answers) is the per-post suffix.
 * Typed fields come from structured outputs. Code fills what it knows (the format), marks every
 * borrowed fact "check before use", and rejects empty or generic fields. The Messages call is
 * injected: tests stub it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';

import { formatLine, renderComments, renderFactSheet, type TopComment } from './judge/post';
import { questionCatalog } from './judge/questions';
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
} from './llm';
import type { FactSheet, InterpretCard, Judgement, Post, PostImages } from './types';

export const INTERPRET_MODEL_DEFAULT = 'claude-opus-5-5';
export const INTERPRET_SPEC_PATH = path.join(process.cwd(), 'planning', 'Wild Card', 'interpret.md');
const MAX_TOKENS = 16_000;
export const MAX_INTERPRET_RETRIES = 1;

export const HOOK_TYPES = [
  'question',
  'bold claim',
  'surprising number',
  'relatable pain',
  'curiosity gap',
  'meme recognition',
  'beautiful image',
  'other',
] as const;

export const CHECK_BEFORE_USE = 'check before use';

/** A fact as the writer gave it, without its own "check before use" (code adds the one mark). */
export function unmarked(fact: string): string {
  return fact
    .replace(/\s*[;,·–-]?\s*check before use/gi, '')
    .replace(/\s*\(\s*\)/g, '')
    .replace(/[\s.]+$/, '');
}

/**
 * The card rules from interpret.md §The card: its opening rule and each field's "what it holds".
 * The made-up example column is dropped (examples pull the writer toward themselves), and so is
 * the Format row, which code fills.
 */
export function parseCardRules(markdown: string): string {
  const start = markdown.search(/^## The card/m);
  if (start < 0) throw new Error('interpret.md: "## The card" section not found');
  const rest = markdown.slice(start).split('\n').slice(1).join('\n');
  const end = rest.search(/^## /m);
  const section = end >= 0 ? rest.slice(0, end) : rest;
  const lines = section.split('\n');
  const intro = lines
    .filter((l) => l.trim() && !l.trim().startsWith('|'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  const fields: string[] = [];
  for (const l of lines) {
    const cells = l.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2 || /^-+$/.test(cells[0]!) || cells[0] === 'Field' || cells[0] === 'Format') continue;
    fields.push(`- ${cells[0]}: ${cells[1]}`);
  }
  if (!intro || fields.length < 7) throw new Error(`interpret.md: card rules incomplete (${fields.length} fields)`);
  return [intro, '', 'The fields:', ...fields].join('\n');
}

export function loadInterpretSpec(file: string = INTERPRET_SPEC_PATH): string {
  return readFileSync(file, 'utf8');
}

/** The writer's cached system prompt: role, card rules, then the "what we want" card. */
export function buildInterpretSystem(cardRules: string, whatWeWantCard: string): string {
  return [
    "You write interpret cards for Helios's Wild Card. Each card turns one outside Instagram post that did well into something our team can build from: how the post says what it says, and what, if anything, we could borrow. Outside posts mostly give us how to say it. Any fact they state is unchecked until we check it.",
    '',
    '# The card',
    '',
    cardRules.trim(),
    '',
    `Put every fact, number or quote the post states that we might reuse in borrow_what_facts, one per item; code marks each "${CHECK_BEFORE_USE}". Leave that list empty when the post states none. why_it_worked holds 1 to 3 reasons, each tied to evidence in this post.`,
    '',
    whatWeWantCard.trim(),
  ].join('\n');
}

export interface InterpretInput {
  post: Post;
  facts: FactSheet;
  images: PostImages;
  comments: TopComment[];
  /** The deciding judge's answers: the asset types and meme template are reused, never asked again. */
  judgement: Judgement;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/** The judge's description answers in plain words (log-only asset questions, meme template, personal). */
export function renderAssetAnswers(j: Judgement): string {
  const catalog = questionCatalog();
  const assets = Object.entries(j.answers)
    .filter(([k, v]) => k.startsWith('asset_') && typeof v === 'number')
    .sort((a, b) => (b[1] as number) - (a[1] as number))
    .map(([k, v]) => `${catalog.get(k)?.label ?? k}: ${pct(v as number)}`);
  const lines = ['## What the judge saw (chance of yes)', ...assets.map((a) => `- ${a}`)];
  if (typeof j.answers.meme_template === 'string') lines.push(`- Meme template: ${j.answers.meme_template}`);
  if (typeof j.answers.personal === 'number') lines.push(`- Works because of the creator personally: ${pct(j.answers.personal)}`);
  return lines.join('\n');
}

export function renderInterpretPost(input: InterpretInput, imageCount: number): string {
  const caption = input.post.caption.trim() || '(no caption)';
  return [
    '# The post',
    '',
    `${imageCount} image${imageCount === 1 ? '' : 's'} above, in order (${formatLine(input.facts)}). Link: ${input.post.permalink}`,
    '',
    '## Fact sheet',
    renderFactSheet(input.facts),
    '',
    '## Caption',
    caption,
    '',
    '## ' + renderComments(input.comments),
    '',
    renderAssetAnswers(input.judgement),
    '',
    'Write the card for this post.',
  ].join('\n');
}

export function interpretOutputSchema(): Record<string, unknown> {
  const text = { type: 'string' };
  return {
    type: 'object',
    properties: {
      hook_words: { type: 'string', description: 'The exact first words, or the first image described' },
      hook_type: { type: 'string', enum: [...HOOK_TYPES] },
      skeleton: text,
      look: text,
      tone: { type: 'string', description: '1 to 3 words' },
      why_it_worked: { type: 'array', items: text, description: '1 to 3 reasons, each tied to evidence' },
      borrow_how: text,
      borrow_what_angle: { type: 'string', description: 'The story, news or angle the post is about that we could borrow, or why there is none' },
      borrow_what_facts: { type: 'array', items: text, description: 'Each fact, number or quote the post states that we might reuse' },
      audience_fit: text,
    },
    required: ['hook_words', 'hook_type', 'skeleton', 'look', 'tone', 'why_it_worked', 'borrow_how', 'borrow_what_angle', 'borrow_what_facts', 'audience_fit'],
    additionalProperties: false,
  };
}

/** Words that say nothing on their own ("relatable", "engaging", "high quality" and kin). */
const GENERIC_PHRASES = [
  'high quality',
  'high-quality',
  'eye catching',
  'eye-catching',
  'attention grabbing',
  'attention-grabbing',
  'visually appealing',
  'well made',
  'well-made',
  'relatable',
  'engaging',
  'catchy',
  'interesting',
  'compelling',
  'captivating',
  'viral',
  'good',
  'great',
  'nice',
  'cool',
  'fun',
  'funny',
  'entertaining',
  'informative',
  'unique',
  'creative',
  'aesthetic',
  'trendy',
  'polished',
];
const FILLER = new Set(['very', 'really', 'super', 'so', 'quite', 'highly', 'extremely', 'just', 'it', 'its', "it's", 'is', 'was', 'the', 'this', 'post', 'and', 'a', 'an', 'content', 'because']);

/** True when the text is only generic praise: nothing concrete left once the generic words go. */
export function isGenericOnly(text: string): boolean {
  let t = ` ${text.toLowerCase().replace(/[^a-z0-9'\- ]+/g, ' ')} `;
  for (const phrase of GENERIC_PHRASES) t = t.split(` ${phrase} `).join(' ').split(` ${phrase} `).join(' ');
  const left = t.split(/\s+/).filter((w) => w && !FILLER.has(w));
  return left.length === 0;
}

interface RawCard {
  hook_words: string;
  hook_type: string;
  skeleton: string;
  look: string;
  tone: string;
  why_it_worked: string[];
  borrow_how: string;
  borrow_what_angle: string;
  borrow_what_facts: string[];
  audience_fit: string;
}

export type CardCheck = { ok: true; card: Omit<InterpretCard, 'postId' | 'format' | 'model' | 'costUsd'> } | { ok: false; errors: string[] };

/** Reject empty fields and bare generic words; assemble the card's text fields. */
export function validateInterpretCard(raw: unknown): CardCheck {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['the card is not an object'] };
  const r = raw as Partial<RawCard>;
  const str = (key: keyof RawCard): string => {
    const v = r[key];
    if (typeof v !== 'string' || !v.trim()) {
      errors.push(`${key} is empty`);
      return '';
    }
    if (isGenericOnly(v)) errors.push(`${key} is only generic words ("${v.trim()}"); point at something concrete in this post`);
    return v.trim();
  };
  const hookWords = str('hook_words');
  const hookType = typeof r.hook_type === 'string' ? r.hook_type : '';
  if (!(HOOK_TYPES as readonly string[]).includes(hookType)) errors.push(`hook_type "${hookType}" is not one of: ${HOOK_TYPES.join(', ')}`);
  const skeleton = str('skeleton');
  const look = str('look');
  const tone = str('tone');
  const borrowHow = str('borrow_how');
  const angle = str('borrow_what_angle');
  const audienceFit = str('audience_fit');
  const why = Array.isArray(r.why_it_worked) ? r.why_it_worked.filter((x): x is string => typeof x === 'string').map((x) => x.trim()) : [];
  if (why.length < 1 || why.length > 3) errors.push(`why_it_worked has ${why.length} reasons; give 1 to 3`);
  why.forEach((w, i) => {
    if (!w) errors.push(`why_it_worked[${i}] is empty`);
    else if (isGenericOnly(w)) errors.push(`why_it_worked[${i}] is only generic words ("${w}")`);
  });
  const facts = Array.isArray(r.borrow_what_facts) ? r.borrow_what_facts.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [];
  if (errors.length) return { ok: false, errors };
  const borrowWhat = [angle, ...facts.map((f) => `Fact: ${unmarked(f)} · ${CHECK_BEFORE_USE}`)].join('\n');
  return {
    ok: true,
    card: { hook: { words: hookWords, type: hookType }, skeleton, look, tone, whyItWorked: why, borrowHow, borrowWhat, audienceFit },
  };
}

export interface InterpretOptions {
  create: MessagesCreate;
  /** buildInterpretSystem() output, built once per run. */
  system: string;
  model?: string;
  /** Opus 5.5 thinks at "medium" by default; "low" roughly halves the output spend. */
  effort?: 'low' | 'medium' | 'high';
  tally?: SpendTally;
  capUsd?: number;
  readImage?: ReadImage;
  baseDir?: string;
}

export type InterpretResult =
  | { ok: true; card: InterpretCard }
  | { ok: false; postId: string; errors: string[]; raw: string | null; costUsd: number };

/** Write one card; on a failed check, one retry with the problems listed, then give up. */
export async function interpretPost(input: InterpretInput, opts: InterpretOptions): Promise<InterpretResult> {
  const model = opts.model ?? INTERPRET_MODEL_DEFAULT;
  const bytes = await readImages(input.images.files, opts.readImage, opts.baseDir);
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: [...bytes.map((b) => imageBlock(b)), { type: 'text', text: renderInterpretPost(input, bytes.length) }] },
  ];
  let costUsd = 0;
  let raw: string | null = null;
  let errors: string[] = [];
  for (let attempt = 0; attempt <= MAX_INTERPRET_RETRIES; attempt++) {
    assertUnderCap(opts.tally, opts.capUsd, 'Interpret');
    const message = await opts.create({
      model,
      max_tokens: MAX_TOKENS,
      system: cachedSystemText(opts.system, RUN_CACHE_TTL),
      messages,
      // SDK 0.65 does not type output_config; the API accepts effort and format here.
      output_config: { ...(opts.effort ? { effort: opts.effort } : {}), format: { type: 'json_schema', schema: interpretOutputSchema() } },
    } as unknown as Anthropic.MessageCreateParamsNonStreaming);
    const callCost = claudeCostUsd(model, message.usage);
    costUsd += callCost;
    addToTally(opts.tally, totalInputTokens(message.usage), message.usage.output_tokens ?? 0, callCost);
    try {
      raw = structuredText(message);
      const check = validateInterpretCard(JSON.parse(raw));
      if (check.ok) {
        return { ok: true, card: { postId: input.post.id, format: formatLine(input.facts), ...check.card, model: message.model || model, costUsd } };
      }
      errors = check.errors;
    } catch (err) {
      errors = [err instanceof Error ? err.message : String(err)];
    }
    if (attempt < MAX_INTERPRET_RETRIES && raw) {
      messages.push({ role: 'assistant', content: raw });
      messages.push({ role: 'user', content: `The card failed the check. Fix these and write the whole card again:\n- ${errors.join('\n- ')}` });
    } else if (!raw) break;
  }
  return { ok: false, postId: input.post.id, errors, raw, costUsd };
}
