/**
 * `design` for the slide kits (D5, D6): one custom slide as HTML, made by one Claude call that reads the type's
 * design system and the hub's, then drawn at 1080×1350 by local Chromium with the slide renderer's own CSS
 * (preview.css, the Premium recipes, the slide drafts' CSS) and fonts, so it sits with the rest of the post.
 *
 * Live only: every import is lazy, nothing here runs in tests (the kits take these as injected deps).
 * Caching (CLAUDE.md): tools → system → messages. The tool is marked (withToolCache), the system is one stable
 * block (the instructions plus the design documents, cachedSystemText); the per-request slide sits in the user turn.
 */
import type { Metered } from './common';

export const DESIGN_MODEL = 'claude-sonnet-5-5';
/** One design call's worst case: a ~12k-token cached system plus up to 6k tokens of HTML out, held at the pipeline's per-call reserve. */
export const DESIGN_ESTIMATE_USD = 0.2;
const MAX_TOKENS = 6000;
const W = 1080;
const H = 1350;
const ORIGIN = 'http://helios.local';

const DESIGN_INSTRUCTIONS = `You design one slide of an Instagram post as HTML, at exactly 1080 by 1350 pixels, when the post's template has no setting for what a person asked.
The slide must read as part of its post and of everything else the brand publishes: use only the type's design system and the brand rules below (palette, typefaces, spacing, emphasis roles, attribution style). Never invent new colours, fonts or decorative styles.
Use only the words and images you are given for this slide; never add a claim, number, name or quote. Photo credits given to you stay visible on the slide.
Return one self-contained fragment: a single root element sized 1080x1350 with inline styles or one <style> block scoped to it. No scripts, no external fonts or stylesheets, no images other than the URLs given.
Call submit_slide once with the HTML.`;

const SUBMIT_SLIDE = {
  name: 'submit_slide',
  description: 'Submit the designed slide. Call it once.',
  input_schema: { type: 'object', properties: { html: { type: 'string' }, note: { type: 'string' } }, required: ['html', 'note'], additionalProperties: false },
} as const;

export type DesignInput = {
  /** The type's design section (the kit guide's `design`), placed in the cached system block. */
  typeDesign: string;
  typeLabel: string;
  /** What the person asked for. */
  brief: string;
  /** The slide as stored now (its words, photo, canvas…), and its neighbours' look, for continuity. */
  slide: unknown;
  neighbours: unknown[];
};

async function designDocs(): Promise<string> {
  const [fsp, path] = await Promise.all([import('node:fs/promises'), import('node:path')]);
  const read = (p: string) => fsp.readFile(path.join(process.cwd(), p), 'utf8').catch(() => '');
  const [skills, hub] = await Promise.all([read('lib/social/render/drafts/DESIGN-SKILLS.md'), read('brand/style.md')]);
  return [skills && `SLIDE DESIGN SKILLS\n${skills}`, hub && `HUB DESIGN SYSTEM (the brand's shared rules)\n${hub}`].filter(Boolean).join('\n\n');
}

/** One design call, metered at the reply's own price. */
export async function designSlideLive(input: DesignInput, m: Metered): Promise<{ html: string; note: string }> {
  const [{ newAnthropic }, { priceAnthropicMessages }, { cachedSystemText, withToolCache }] = await Promise.all([
    import('@/lib/anthropic-client'),
    import('@/lib/anthropic-pricing'),
    import('@/lib/anthropic-cache'),
  ]);
  if (m.stopped()) m.halt();
  const system = [DESIGN_INSTRUCTIONS, `${input.typeLabel.toUpperCase()} DESIGN SYSTEM\n${input.typeDesign}`, await designDocs()].join('\n\n');
  const user = [
    `WHAT THE PERSON ASKED\n${input.brief.trim()}`,
    `THIS SLIDE (as stored)\n${JSON.stringify(input.slide, null, 2)}`,
    `NEIGHBOURING SLIDES (for continuity)\n${JSON.stringify(input.neighbours, null, 2)}`,
  ].join('\n\n');
  const client = newAnthropic();
  const res = await client.messages.create({
    model: DESIGN_MODEL,
    max_tokens: MAX_TOKENS,
    tools: [withToolCache(SUBMIT_SLIDE as never)],
    tool_choice: { type: 'tool', name: SUBMIT_SLIDE.name },
    system: cachedSystemText(system),
    messages: [{ role: 'user', content: user }],
  } as never);
  m.spend(Number(priceAnthropicMessages([res as never], { modelId: DESIGN_MODEL }).costUsd));
  const call = (res as { content: Array<{ type: string; input?: { html?: string; note?: string } }> }).content.find((b) => b.type === 'tool_use');
  const html = call?.input?.html?.trim();
  if (!html) throw new Error('the design call returned no HTML');
  if (/<script\b/i.test(html)) throw new Error('the design used a script, which a slide may not');
  return { html, note: call?.input?.note ?? '' };
}

/** The renderer's CSS, as the template's slides are drawn with it (fit-check.ts slideHtml). */
async function rendererCss(): Promise<string> {
  const [fsp, path, { PREMIUM_CSS }] = await Promise.all([import('node:fs/promises'), import('node:path'), import('@/lib/social/render/fit-check')]);
  const draftsDir = path.join(process.cwd(), 'lib/social/render/drafts');
  const files = [...(await fsp.readFile(path.join(draftsDir, 'index.css'), 'utf8')).matchAll(/@import\s+['"]\.\/([^'"]+)['"]/g)].map((x) => x[1]!);
  return [
    await fsp.readFile(path.join(process.cwd(), 'app/social/render/preview/preview.css'), 'utf8'),
    await fsp.readFile(path.join(process.cwd(), PREMIUM_CSS), 'utf8'),
    ...(await Promise.all(files.map((f) => fsp.readFile(path.join(draftsDir, f), 'utf8')))),
  ].join('\n');
}

/** Draws designed HTML at 1080×1350 and uploads the JPEG under `key` (never overwriting: keys are new per revision). */
export async function renderHtmlSlideLive(html: string, key: string): Promise<{ file: string; png: Buffer; problems: string[] }> {
  const [fsp, path, { chromium }, sharpMod, { mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([
    import('node:fs/promises'),
    import('node:path'),
    import('playwright'),
    import('sharp'),
    import('@/lib/media-bucket'),
    import('@/lib/social/overnight/config'),
  ]);
  const page = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700&family=Roboto+Mono:wght@400;500&display=block">
<style>
@font-face { font-family: 'Pragmatica Extended'; src: url('/__fonts/PragmaticaExtended-Bold.otf'); font-weight: 700; font-display: block; }
:root { --font-pragmatica: 'Pragmatica Extended'; --font-roboto: 'Roboto'; --font-roboto-mono: 'Roboto Mono'; }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
${await rendererCss()}
</style></head><body><div id="custom-slide" style="position:relative;width:${W}px;height:${H}px;overflow:hidden">${html}</div></body></html>`;
  const browser = await chromium.launch();
  const problems: string[] = [];
  try {
    const p = await browser.newPage({ viewport: { width: W, height: H } });
    await p.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/__slide') return route.fulfill({ body: page, contentType: 'text/html' });
      if (url.pathname.startsWith('/__fonts/')) {
        const file = path.join(process.cwd(), 'app/fonts', path.basename(decodeURIComponent(url.pathname)));
        return route.fulfill({ body: await fsp.readFile(file).catch(() => Buffer.alloc(0)), contentType: 'font/otf' });
      }
      return route.fulfill({ status: 404, body: '' });
    });
    await p.goto(`${ORIGIN}/__slide`, { waitUntil: 'networkidle', timeout: 90_000 });
    const broken = await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
      return [...document.images].filter((img) => !img.naturalWidth).map((img) => img.src);
    });
    for (const src of broken) problems.push(`image failed to load: ${src}`);
    const png = await p.screenshot({ clip: { x: 0, y: 0, width: W, height: H } });
    if (problems.length) return { file: '', png, problems };
    const jpeg = await sharpMod.default(png).flatten({ background: '#000000' }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    await mediaBucket(SLIDE_BUCKET).upload(key, jpeg, 'image/jpeg');
    return { file: key, png, problems };
  } finally {
    await browser.close();
  }
}

/** A short-lived link to a stored slide image, for `view` and the look check. */
export async function signedSlideUrl(key: string): Promise<string> {
  const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
  return mediaBucket(SLIDE_BUCKET).sign(key, 3600);
}

/** Wraps a Messages `create` so the person's request rides along at the end of the first user turn (the cached prefix is untouched). */
export function withInstruction<C extends (params: never) => Promise<unknown>>(create: C, instruction: string): C {
  return (async (params: { messages?: Array<{ role: string; content: unknown }> }) => {
    const messages = params.messages ? params.messages.map((x) => ({ ...x })) : [];
    const first = messages.find((x) => x.role === 'user');
    if (first) {
      if (typeof first.content === 'string') first.content = `${first.content}\n\n${instruction}`;
      else if (Array.isArray(first.content)) first.content = [...first.content, { type: 'text', text: instruction }];
    }
    return create({ ...params, messages } as never);
  }) as unknown as C;
}
