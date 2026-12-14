/**
 * The shared general designer: one Claude call that returns HTML for an element's design field, from the type's
 * design system and the brand's (the Helios design skill and the hub's design system), the path the stories and
 * carousel designers already take.
 *
 * Prompt caching (CLAUDE.md): tools → system → messages. The one tool is marked; the system is the design
 * instructions, the type's design section and the design documents in ONE stable block with the breakpoint; the
 * part (its words, images, current design) and the request are the per-call user turn, never marked.
 *
 * Live pieces load on first use; tests inject `create` and `designDocs`.
 */
import type Anthropic from '@anthropic-ai/sdk';


import type { KitCtx, Target, ToolResult } from '../../kit';
import { DESIGN_TOOL_NAME, designInstructions } from '../prompts';
import { failed, notFor } from '../results';
import type { Engines, FieldDef, Metered, Patch, ToolboxOptions, TypeAdapter } from '../types';
import { liveCreate, priceOf } from './writer';

export const DESIGN_MODEL = 'claude-sonnet-5-5';
/** One design call: a ~5k-token cached system, up to ~6k tokens of HTML out. */
export const DESIGN_ESTIMATE_USD = 0.12;
const MAX_TOKENS = 8000;
export const DEFAULT_CANVAS = { w: 1080, h: 1350 } as const;

export const DESIGN_TOOL: Anthropic.Tool = {
  name: DESIGN_TOOL_NAME,
  description: 'Submit the designed part. Call it once.',
  input_schema: {
    type: 'object',
    properties: { html: { type: 'string', description: 'One self-contained HTML fragment (no <html>, <head> or <script>).' }, note: { type: 'string', description: 'One line on what was made.' } },
    required: ['html'],
    additionalProperties: false,
  },
};

let docs: Promise<string> | null = null;
/** The Helios design skill and the hub's design system, read once. */
export function liveDesignDocs(): Promise<string> {
  docs ??= (async () => {
    const [fsp, path] = await Promise.all([import('node:fs/promises'), import('node:path')]);
    // Read from the repo root; a missing file is said in the log (N5), never silently dropped from the prompt.
    const read = (p: string) =>
      fsp.readFile(path.join(process.cwd(), p), 'utf8').catch((e: unknown) => {
        console.warn(`[revisions designer] ${p} could not be read from ${process.cwd()} (${e instanceof Error ? e.message : String(e)}); the design prompt goes without it`);
        return '';
      });
    const [skill, hub] = await Promise.all([read('explainers/design/helios-design-system/SKILL.md'), read('brand/style.md')]);
    return [skill && `HELIOS DESIGN SYSTEM (the brand)\n${skill}`, hub && `HUB DESIGN SYSTEM (shared rules)\n${hub}`].filter(Boolean).join('\n\n');
  })();
  return docs;
}

export type DesignInput = {
  label: string;
  /** The type's design section (the guide's `design`). */
  typeDesign: string;
  docs: string;
  size: { w: number; h: number };
  /** The part as it is now: its words, image URLs, current design (per call). */
  part: unknown;
  brief: string;
};

/** The designer's request: tools → system (both cached, stable per type) → the part and the request (not cached). */
export function buildDesignRequest(i: DesignInput): Anthropic.MessageCreateParamsNonStreaming {
  const system = [designInstructions(i.size), `${i.label.toUpperCase()} DESIGN SYSTEM\n${i.typeDesign}`, i.docs].filter(Boolean).join('\n\n');
  const suffix = [`THE PART (as it is now)\n${JSON.stringify(i.part, null, 2)}`, `WHAT THE PERSON ASKED\n${i.brief.trim()}`].join('\n\n');
  return {
    model: DESIGN_MODEL,
    max_tokens: MAX_TOKENS,
    tools: [DESIGN_TOOL],
    // Sonnet 5.5 rejects a forced tool_choice (400): auto, and the instructions say to answer only through the tool.
    tool_choice: { type: 'auto' },
    system: [{ type: 'text', text: system }],
    messages: [{ role: 'user', content: [{ type: 'text', text: suffix }] }],
  };
}

/** Things a designed part may never contain: code, or anything fetched from outside other than the given images. */
export function designProblems(html: string, allowedUrls: readonly string[]): string[] {
  const out: string[] = [];
  if (/<script\b/i.test(html)) out.push('it has a script');
  if (/\son[a-z]+\s*=/i.test(html)) out.push('it has an event handler');
  if (/<(link|iframe|object|embed)\b/i.test(html)) out.push('it loads an outside page or file');
  if (/@import/i.test(html)) out.push('it imports outside CSS');
  const urls = (html.match(/https?:\/\/[^\s"')<>]+/gi) ?? []).filter((u) => !allowedUrls.includes(u));
  if (urls.length) out.push(`it links outside files (${urls.slice(0, 2).join(', ')})`);
  return out;
}

/** Plain text of designed HTML (for fact checks, alt text, and whether an HTML edit changed the words). */
export const htmlText = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

const urlOf = (v: unknown): string | null => (typeof v === 'string' ? v : v && typeof v === 'object' ? ((v as { src?: unknown }).src as string | undefined) ?? ((v as { url?: unknown }).url as string | undefined) ?? null : null);

/** The general designer for a type, as an engine. Patches the element's design field (FieldDef.design). */
export function generalDesigner<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions = {}): NonNullable<Engines<R>['designer']> {
  return async (_ctx: KitCtx, i: { recipe: R; target: Target; brief: string; fields: FieldDef<R>[] }, m: Metered): Promise<{ patch: Patch } | ToolResult> => {
    const field = i.fields.find((f) => f.design && !f.locked);
    if (!field) return notFor(`This part of a ${adapter.label} post has no custom design; its look is set by its fields.`);
    const images = i.fields.filter((f) => f.kind === 'media').map((f) => urlOf(f.get(i.recipe))).filter((u): u is string => !!u && /^https?:\/\//i.test(u));
    const part = {
      element: i.target.element,
      words: Object.fromEntries(i.fields.filter((f) => f.kind === 'text' && !f.design).map((f) => [f.path, f.get(i.recipe)])),
      images: i.fields.filter((f) => f.kind === 'media').map((f) => ({ path: f.path, value: f.get(i.recipe) })),
      current_design: field.get(i.recipe) || null,
    };
    if (m.stopped()) m.halt();
    const create = opts.create ?? (await liveCreate());
    const req = buildDesignRequest({ label: adapter.label, typeDesign: adapter.guide.design, docs: await (opts.designDocs ?? liveDesignDocs)(), size: adapter.rules?.canvas ?? DEFAULT_CANVAS, part, brief: i.brief });
    const res = await create(req);
    m.spend(priceOf(res, String(req.model)));
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === DESIGN_TOOL_NAME);
    const html = typeof (call?.input as { html?: unknown } | undefined)?.html === 'string' ? ((call!.input as { html: string }).html.trim()) : '';
    if (!html) return failed('the designer returned nothing, so the part was not changed', m.spent);
    const problems = designProblems(html, images);
    if (problems.length) return failed(`the design was refused: ${problems.join('; ')}`, m.spent);
    return { patch: [{ path: field.path, value: html }] };
  };
}
