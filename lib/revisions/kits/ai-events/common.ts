/**
 * Helpers the Slides B kits share (AI Events and Field Notes, both 1080x1350 stills built and drawn by their own
 * code): paths and targets, the metered Claude client, the custom one-slide design call (`design`, D5/D6) and its HTML shell,
 * and the HTML-to-JPEG render. Nothing here reaches a network or a model on import; the live pieces are lazy.
 *
 * The design call uses no caching (lib/revisions exception, Tommy 2026-12-13): tools, then system, then the slide
 * and the person's brief.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { callTool, type FieldNotesClient } from '@/lib/field-notes/write/client';
import { STAGE_MODELS } from '@/lib/social/pipeline/models';

import type { Attachment, Target } from '../../kit';
import type { CaptionDef, FieldDef } from '../../toolbox';

export const CANVAS = { w: 1080, h: 1350 } as const;

/** `slides/s3/title` → { element: 's3', field: 'title' }; `caption/text`; `post/look`. */
export function parsePath(path: string): { scope: 'slides' | 'caption' | 'post'; element: string; field: string } | null {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'slides' && parts.length === 3) return { scope: 'slides', element: parts[1]!, field: parts[2]! };
  if ((parts[0] === 'caption' || parts[0] === 'post') && parts.length === 2) return { scope: parts[0], element: parts[0], field: parts[1]! };
  return null;
}

/** The element a Target names: `element`, else the element part of `path`. */
export function targetElement(t: Target | undefined): string | null {
  if (!t) return null;
  if (t.element) return t.element.startsWith('slides/') ? (t.element.split('/')[1] ?? null) : t.element;
  if (t.path) return parsePath(t.path)?.element ?? null;
  return null;
}

/** A stable slide id not yet used: s1, s2, … */
export function freshId(taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let i = 1; ; i += 1) if (!used.has(`s${i}`)) return `s${i}`;
}

/**
 * The image link a `find` was given (G1): the attachment's, else the url, http(s) only. Null when it gave neither.
 * (The shared `find` has already refused an attachment id that is not on the message.)
 */
export function givenUrl(i: { url?: string; attachment?: Attachment }): { url: string } | { error: string } | null {
  if (i.attachment) return { url: i.attachment.url };
  if (!i.url) return null;
  try {
    const u = new URL(i.url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Only http(s) links can be used as an image.' };
    return { url: u.toString() };
  } catch {
    return { error: `"${i.url}" is not a link.` };
  }
}

/** Hashtags: the caption's last paragraph when every word in it is a #tag. */
export function splitHashtags(caption: string): { body: string; tags: string[] } {
  const paras = caption.split('\n\n');
  const last = paras[paras.length - 1]?.trim() ?? '';
  const words = last.split(/\s+/).filter(Boolean);
  if (paras.length > 1 && words.length && words.every((w) => w.startsWith('#'))) return { body: paras.slice(0, -1).join('\n\n'), tags: words };
  return { body: caption, tags: [] };
}

/**
 * A found photo's credit goes on the caption as one "Photos:" line (once per credit), ahead of the hashtags: a CC BY or
 * BY-SA photo needs it on the post. Built from the base caption each time, so it never doubles.
 */
export function withPhotoCredits(caption: string, credits: ReadonlyArray<string | undefined | null>): string {
  const list = [...new Set(credits.map((c) => c?.trim()).filter((c): c is string => !!c))];
  if (!list.length) return caption;
  const { body, tags } = splitHashtags(caption);
  const line = `${body}\n\nPhotos: ${list.join('; ')}`;
  return tags.length ? `${line}\n\n${tags.join(' ')}` : line;
}

export function withHashtags(caption: string, tags: readonly string[]): string {
  const { body } = splitHashtags(caption);
  const clean = tags.map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`));
  return clean.length ? `${body}\n\n${clean.join(' ')}` : body;
}

export function hashtagValue(value: unknown): string[] | null {
  if (Array.isArray(value)) return value.every((v) => typeof v === 'string') ? (value as string[]) : null;
  if (typeof value === 'string') return value.split(/[\s,]+/).filter(Boolean);
  return null;
}

// ── the caption (G2) ──────────────────────────────────────────────────────────

type Captioned = { caption: string; captionLocked: boolean };

/**
 * The caption's three fields, the same on both types: the text and the hashtags are hand edits that lock the caption
 * (G2); `locked` false rebuilds it from the post (the toolbox calls the type's `caption.rebuild`).
 */
export function captionFields<R extends Captioned>(): FieldDef<R>[] {
  const base = { what: 'words' as const, element: 'caption', facts: true };
  return [
    {
      ...base,
      path: 'caption/text',
      kind: 'text',
      limit: '2200 characters',
      captionText: true,
      get: (r) => r.caption,
      apply: (r, v) => {
        if (typeof v !== 'string' || !v.trim()) return 'The caption must be text.';
        r.caption = v;
        r.captionLocked = true;
        return null;
      },
    },
    {
      ...base,
      path: 'caption/hashtags',
      kind: 'text',
      captionText: true,
      get: (r) => splitHashtags(r.caption).tags.join(' '),
      apply: (r, v) => {
        const tags = hashtagValue(v);
        if (!tags) return 'Hashtags must be text or a list of tags.';
        r.caption = withHashtags(r.caption, tags);
        r.captionLocked = true;
        return null;
      },
    },
    { ...base, path: 'caption/locked', kind: 'bool', get: (r) => r.captionLocked, apply: (r, v) => ((r.captionLocked = v === true), null) },
  ];
}

/** The caption as the toolbox sees it; `rebuild` is the type's own code builder. */
export function captionDef<R extends Captioned>(rebuild: CaptionDef<R>['rebuild']): CaptionDef<R> {
  return {
    get: (r) => ({ text: r.caption, locked: r.captionLocked }),
    set: (r, text, locked) => {
      r.caption = text;
      r.captionLocked = locked;
    },
    rebuild,
  };
}

/** The caption's patch for `write` on it: the code-built caption, unlocked (null when it already is that). */
export function rebuiltCaptionPatch(r: Captioned, built: string): { path: string; value: unknown }[] | null {
  if (r.caption === built && !r.captionLocked) return null;
  return [
    { path: 'caption/text', value: built },
    { path: 'caption/locked', value: false },
  ];
}

// ── metered Claude ──────────────────────────────────────────────────────────

/** A Claude create, as the kits inject it (live: the Anthropic SDK; tests: a stub with canned tool_use answers). */
export type ClaudeCreate = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

/** Charges every reply's real price (lib/anthropic-pricing) to the message's meter. */
export type PriceFn = (res: Anthropic.Message, model: string) => number | Promise<number>;

/** A Claude client that charges each reply to `meter` (the message's meter, or a tool's `Metered` from the toolbox). */
export function meteredClient(create: ClaudeCreate, meter: { spend(usd: number): void }, price: PriceFn): FieldNotesClient {
  return {
    messages: {
      create: async (params) => {
        const res = await create(params);
        meter.spend(await price(res, String(params.model)));
        return res;
      },
    },
  };
}

/** Live: the reply's price at its own model's rates. */
export async function livePrice(res: Anthropic.Message, model: string): Promise<number> {
  const { priceAnthropicMessages } = await import('@/lib/anthropic-pricing');
  return Number(priceAnthropicMessages([res as never], { modelId: model }).costUsd);
}

// ── design (D5, D6) ─────────────────────────────────────────────────────────

export const DESIGN_TOOL_NAME = 'submit_slide_design';
export const DESIGN_MODEL = STAGE_MODELS.writer;
/** Rough price of one design call (a long cached system, about 4k tokens out). */
export const DESIGN_ESTIMATE_USD = 0.08;

const designTool: Anthropic.Tool = {
  name: DESIGN_TOOL_NAME,
  description: 'Return the finished slide: one HTML fragment and its CSS, drawn inside a 1080x1350 frame.',
  input_schema: {
    type: 'object',
    properties: {
      html: { type: 'string', description: 'The slide body markup (no <html>, <head> or <script>).' },
      css: { type: 'string', description: 'CSS for the markup. Class names are your own.' },
      note: { type: 'string', description: 'One line on what was made.' },
    },
    required: ['html', 'css'],
  },
};

/** The shared part of the design instructions: how a custom slide is drawn. Each kit adds its own design system. */
const DESIGN_RULES = `You design one custom slide for a social post, when the post's template has no setting for what the reviewer asked. The slide is drawn by a headless browser at exactly 1080x1350 pixels, then saved as a JPEG.

How the slide is built:
- Answer through ${DESIGN_TOOL_NAME} with an HTML fragment and its CSS. The fragment goes inside a fixed 1080x1350 frame with overflow hidden. Use absolute or flex layout inside it; nothing may fall outside the frame.
- No scripts, no external stylesheets, fonts or images from the web. The fonts already loaded are "Pragmatica Extended" (bold, headlines) and "Roboto" (body). The only images you may place are the placeholders the slide context lists, written exactly as given (for example as an img src or a CSS url()).
- Keep every word the slide context gives unless the brief asks to change it. Never add a fact, number, name, date or quote that is not in the slide context.
- Follow the design system below: its colors, type, spacing and rules. The slide sits among the post's other slides and must look like one of them.
- Text stays readable: large enough for a phone, with strong contrast against what is behind it.`;

export type DesignRequest = {
  /** The type's design system, as principles (static per type, cached). */
  designSystem: string;
  /** The slide's words, images and role as JSON or plain lines (per request). */
  slideContext: string;
  brief: string;
  /** The slide's current custom design, when it has one. */
  current?: string;
};

/** Builds the design request: tools → system (both cached) → the slide and the brief (not cached). */
export function buildDesignRequest(r: DesignRequest): Anthropic.MessageCreateParamsNonStreaming {
  const suffix = [
    `Slide context:\n${r.slideContext}`,
    r.current ? `The slide's current custom design:\n${r.current}` : '',
    `Reviewer's request:\n${r.brief}`,
  ].filter(Boolean).join('\n\n');
  return {
    model: DESIGN_MODEL.model,
    max_tokens: 16_000,
    tools: [designTool],
    system: [{ type: 'text', text: `${DESIGN_RULES}\n\n${r.designSystem}` }],
    messages: [{ role: 'user', content: [{ type: 'text', text: suffix }] }],
    output_config: { effort: 'medium' },
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/** Things a custom slide may never contain: code, or anything fetched from outside. */
export function designProblems(html: string, allowedPlaceholders: readonly string[]): string[] {
  const out: string[] = [];
  if (/<script\b/i.test(html)) out.push('it has a script');
  if (/\bon[a-z]+\s*=/i.test(html)) out.push('it has an event handler');
  if (/<(link|iframe|object|embed)\b/i.test(html)) out.push('it loads an outside page or file');
  if (/@import/i.test(html)) out.push('it imports outside CSS');
  const urls = html.match(/https?:\/\/[^\s"')]+/gi) ?? [];
  if (urls.length) out.push(`it links outside files (${urls.slice(0, 2).join(', ')})`);
  for (const m of html.match(/\{\{[a-z_]+\}\}/gi) ?? []) if (!allowedPlaceholders.includes(m)) out.push(`it uses an unknown image placeholder ${m}`);
  return out;
}

/** Asks the type's designer (one Claude call) for a custom slide; returns the stored HTML (fragment + style). */
export async function designSlide(client: FieldNotesClient, r: DesignRequest, placeholders: readonly string[]): Promise<{ ok: true; html: string; note: string } | { ok: false; reason: string }> {
  const res = await callTool(client, buildDesignRequest(r), DESIGN_TOOL_NAME);
  if (!res.ok) return res;
  const input = (res.input ?? {}) as { html?: unknown; css?: unknown; note?: unknown };
  if (typeof input.html !== 'string' || !input.html.trim()) return { ok: false, reason: 'the design came back without markup' };
  const css = typeof input.css === 'string' ? input.css : '';
  const html = `<style>${css}</style>\n${input.html}`;
  const problems = designProblems(html, placeholders);
  if (problems.length) return { ok: false, reason: `the design was refused: ${problems.join('; ')}` };
  return { ok: true, html, note: typeof input.note === 'string' ? input.note : '' };
}

export const HEADING_FONT_FILE = 'app/fonts/PragmaticaExtended-Bold.otf';
export const BODY_FONT_FILE = 'lib/field-notes/render/assets/fonts/Roboto-400.woff2';

let fontCss: string | null = null;
async function fonts(): Promise<string> {
  if (fontCss !== null) return fontCss;
  const [{ promises: fsp }, path] = await Promise.all([import('node:fs'), import('node:path')]);
  const root = process.cwd();
  const [bold, body] = await Promise.all([fsp.readFile(path.join(root, HEADING_FONT_FILE)), fsp.readFile(path.join(root, BODY_FONT_FILE))]);
  fontCss = `@font-face { font-family: 'Pragmatica Extended'; src: url(data:font/otf;base64,${bold.toString('base64')}) format('opentype'); font-weight: 700; }
@font-face { font-family: 'Roboto'; src: url(data:font/woff2;base64,${body.toString('base64')}) format('woff2'); font-weight: 400; }`;
  return fontCss;
}

/** The full page for a stored custom slide: fonts, the fixed frame, and each placeholder replaced by its image. */
export async function designDocument(fragment: string, images: Readonly<Record<string, string>>): Promise<string> {
  let body = fragment;
  for (const [key, src] of Object.entries(images)) body = body.split(key).join(src);
  const css = `${await fonts()}
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${CANVAS.w}px; height: ${CANVAS.h}px; overflow: hidden; background: #000; }
.rv-frame { position: relative; width: ${CANVAS.w}px; height: ${CANVAS.h}px; overflow: hidden; font-synthesis: none; -webkit-font-smoothing: antialiased; }`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div class="rv-frame">${body}</div></body></html>`;
}

/** Live: one page in headless Chromium, screenshot at 1080x1350, JPEG. */
export async function renderHtmlJpeg(html: string): Promise<Buffer> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: CANVAS.w, height: CANVAS.h }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate('document.fonts.ready');
    const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: CANVAS.w, height: CANVAS.h } });
    const sharp = (await import('sharp')).default;
    return await sharp(png).flatten({ background: '#000000' }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
  } finally {
    await browser.close();
  }
}

/** Words of a text, lowercase, punctuation dropped. */
export const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}#@.]+/gu, ' ').split(/\s+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
export const numbersIn = (s: string) => s.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? [];
