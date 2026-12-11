/**
 * The composer (makers-contract.md §1 step 3): one Sonnet tool loop that lays out every frame of a
 * post as HTML inside the frame kit's shell. Its one tool, submit_frames, is validated by rendering:
 * a render with issues goes back to the model as the tool error, listing them; after
 * MAX_COMPOSE_ATTEMPTS submits the last render ships with its issues (they become flags).
 *
 * Prompt caching: buildComposerSystem(KIT_REFERENCE) is the cached system block, the tools array is
 * the same for every post in a run, and the loop adds top-level automatic caching for the growing
 * conversation. The charter, the words, the asset list and the inspiring post's images go in the
 * first user message.
 *
 * stubComposerAnswer is the offline stand-in (stub runs and tests): a canned submit_frames built from
 * the charter text in the user message, laid out so it renders with no issues.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Browser } from 'playwright';

import { runToolLoop, type Check } from '@/lib/wild-card/ideator/loop';
import type { MessagesCreate, SpendTally } from '@/lib/wild-card/trend/llm';

import { KIT_REFERENCE } from './frame-kit';
import { buildComposerSystem, charterText } from './maker-prompts';
import { COMPOSER_MODEL_DEFAULT, FRAME_H, FRAME_W, MAX_COMPOSE_ATTEMPTS, type ComposedFrame, type ComposerResult, type MadeAsset, type RenderedFrame, type RenderIssue, type Words } from './post-types';
import { closeBrowser, issueLine, openBrowser, renderFrames } from './render';
import type { Charter } from './types';

export const SUBMIT_FRAMES = 'submit_frames';
export const COMPOSER_MAX_TOKENS = 64_000;
/** Requests in one composer call: every attempt, plus room for a turn that forgot to submit. */
export const MAX_COMPOSER_TURNS = MAX_COMPOSE_ATTEMPTS + 2;

/** The composer's one tool. Built the same way every time, so it serializes identically across a run. */
export function submitFramesTool(): Anthropic.Tool {
  return {
    name: SUBMIT_FRAMES,
    description: `Submit every frame of the post. Code renders each one at ${FRAME_W}×${FRAME_H} and measures it; problems come back as an error to fix.`,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['frames'],
      properties: {
        frames: {
          type: 'array',
          description: 'Every frame of the post, in order.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['n', 'html'],
            properties: {
              n: { type: 'integer', description: "The frame's number in the charter." },
              html: { type: 'string', description: 'The HTML that goes inside the frame shell.' },
            },
          },
        },
      },
    },
  };
}

const sizeOf = (a: MadeAsset) => (a.width && a.height ? ` (${a.width}×${a.height} px)` : '');
const sourceOf = (a: MadeAsset) => (a.source ? ` Source: ${a.source}.` : '');

/** One asset as the composer's list shows it. */
export function assetLine(a: MadeAsset, fallback: string | null): string {
  const head = `- ${a.element} · ${a.tool} · `;
  if (a.status === 'ready' && a.file) return `${head}ready: \`${a.file}\`${sizeOf(a)}. ${a.note}${sourceOf(a)}`;
  if (a.status === 'composer') return `${head}draw it yourself in HTML, CSS or inline SVG. ${a.note}`;
  return `${head}fallback (${a.note}). Follow the row's fallback${fallback ? `: ${fallback}` : ''}.`;
}

/**
 * The lines for one element: one line when a single file (or none) serves every frame; for an
 * element drawn per frame, one line per frame ("frame 3: <path>"), each frame's own note under it.
 */
export function elementAssetLines(made: MadeAsset[], fallback: string | null): string {
  const perFrame = made.filter((a) => a.frame !== null);
  if (!perFrame.length) return made.map((a) => assetLine(a, fallback)).join('\n');
  const first = perFrame[0]!;
  const lines = perFrame
    .sort((a, b) => (a.frame ?? 0) - (b.frame ?? 0))
    .map((a) =>
      a.status === 'ready' && a.file
        ? `  - frame ${a.frame}: \`${a.file}\`${sizeOf(a)}. ${a.note}${sourceOf(a)}`
        : `  - frame ${a.frame}: fallback (${a.note}). Follow the row's fallback${fallback ? `: ${fallback}` : ''}.`,
    );
  return [`- ${first.element} · ${first.tool} · ready, one file per frame (use each frame's own):`, ...lines, ...made.filter((a) => a.frame === null).map((a) => assetLine(a, fallback))].join('\n');
}

/** The composer's first user message text (contract §1 step 3); the inspiring post's images follow it. */
export function renderComposerUser(o: { charter: Charter; words: Words; assets: MadeAsset[]; fixOrders?: string[] }): string {
  const rows = new Map(o.charter.assets.rows.map((r) => [r.element, r]));
  const byElement = new Map<string, MadeAsset[]>();
  for (const a of o.assets) byElement.set(a.element, [...(byElement.get(a.element) ?? []), a]);
  return [
    charterText(o.charter, ['glance', 'frames', 'direction', 'limits', 'assets'], o.words),
    '# The assets',
    o.assets.length ? [...byElement].map(([el, made]) => elementAssetLines(made, rows.get(el)?.fallback ?? null)).join('\n') : '- none: draw every element yourself.',
    ...(o.fixOrders?.length
      ? ['# Fix', 'The reviewer read the finished post. Make these changes, keep everything else as it was, and submit every frame again.', o.fixOrders.map((f) => `- ${f}`).join('\n')]
      : []),
    "The inspiring post's images follow.",
  ].join('\n\n');
}

const field = (input: unknown, key: string): unknown => (input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined);

/** The submit's shape: an array of { n, html } covering exactly the charter's frames. */
export function parseFrames(input: unknown, charter: Charter): Check<ComposedFrame[]> {
  const raw = field(input, 'frames');
  if (!Array.isArray(raw)) return { ok: false, errors: ['frames must be an array of { n, html }'] };
  const errors: string[] = [];
  const frames: ComposedFrame[] = [];
  const seen = new Set<number>();
  for (const [i, f] of raw.entries()) {
    const n = field(f, 'n');
    const html = field(f, 'html');
    if (typeof n !== 'number' || !Number.isInteger(n)) {
      errors.push(`frames[${i}].n must be an integer`);
      continue;
    }
    if (typeof html !== 'string' || !html.trim()) {
      errors.push(`frame ${n}: html must be a non-empty string`);
      continue;
    }
    if (seen.has(n)) errors.push(`frame ${n} is submitted twice`);
    seen.add(n);
    frames.push({ n, html });
  }
  const want = charter.frames.frames.map((f) => f.n);
  for (const n of want) if (!seen.has(n)) errors.push(`frame ${n} is missing: submit every frame (${want.join(', ')})`);
  for (const n of seen) if (!want.includes(n)) errors.push(`the charter has no frame ${n}`);
  return errors.length ? { ok: false, errors } : { ok: true, value: frames.sort((a, b) => a.n - b.n) };
}

type Shipped = { frames: ComposedFrame[]; rendered: RenderedFrame[]; issues: RenderIssue[] };

export interface ComposePostOptions {
  create: MessagesCreate;
  model?: string;
  charter: Charter;
  words: Words;
  assets: MadeAsset[];
  /** The inspiring post's image blocks, already read. */
  images: Anthropic.ImageBlockParam[];
  outDir: string;
  fixOrders?: string[];
  tally?: SpendTally;
  capUsd?: number;
  browser?: Browser;
  /** The system prompt, built once per run (default: built here; the same text either way). */
  system?: string;
  /** Repo root for the frame shell's fonts and CSS (default process.cwd()). */
  root?: string;
}

/**
 * Throws the loop's StepError on a cut-off, a refusal or a run of malformed submits, and a
 * SpendCapError before a call over the cap. Render issues never throw: after MAX_COMPOSE_ATTEMPTS
 * submits the last render is returned with its issues.
 */
export async function composePost(o: ComposePostOptions): Promise<ComposerResult> {
  const model = o.model ?? COMPOSER_MODEL_DEFAULT;
  const own = o.browser ? null : await openBrowser();
  const browser = o.browser ?? own!;
  let attempts = 0;
  let last: Shipped | null = null;
  try {
    const r = await runToolLoop<Shipped>({
      create: o.create,
      model,
      system: o.system ?? buildComposerSystem(KIT_REFERENCE),
      tools: [submitFramesTool()],
      firstUser: [{ type: 'text', text: renderComposerUser(o) }, ...o.images],
      runClientTool: async (name) => ({ content: `No tool named ${name}; call ${SUBMIT_FRAMES}.`, isError: true, note: `unknown tool ${name}` }),
      submitTool: SUBMIT_FRAMES,
      // Every submit counts as an attempt. Attempts before the last answer with the issues (the loop
      // allows MAX_INVALID_SUBMITS of those); the last attempt ships whatever rendered, flagged.
      validateSubmit: async (input): Promise<Check<Shipped>> => {
        attempts += 1;
        const final = attempts >= MAX_COMPOSE_ATTEMPTS;
        const parsed = parseFrames(input, o.charter);
        if (!parsed.ok) return final && last ? { ok: true, value: last } : parsed;
        const { rendered, issues } = await renderFrames({ frames: parsed.value, charter: o.charter, words: o.words, outDir: o.outDir, browser, root: o.root });
        last = { frames: parsed.value, rendered, issues };
        if (!issues.length || final) return { ok: true, value: last };
        return { ok: false, errors: [`The render found ${issues.length} problem${issues.length === 1 ? '' : 's'}; fix exactly these:`, ...issues.map(issueLine)] };
      },
      searchBudget: 0,
      maxTurns: MAX_COMPOSER_TURNS,
      maxTokens: COMPOSER_MAX_TOKENS,
      tally: o.tally,
      capUsd: o.capUsd,
      label: 'Composer',
    });
    return { ...r.value, attempts, calls: r.calls, stats: r.stats };
  } finally {
    await closeBrowser(own);
  }
}

// ---------- the offline stand-in ----------

type StubElement = { name: string; kind: string; hook: boolean; words: string | null; file: string | null };

function firstUserText(params: Anthropic.MessageCreateParamsNonStreaming): string {
  const first = params.messages[0];
  if (!first) return '';
  if (typeof first.content === 'string') return first.content;
  return first.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
}

/** The frames, their elements and words, and the ready asset files, read back from renderComposerUser's text. */
export function framesFromComposerUser(text: string): { n: number; elements: StubElement[] }[] {
  const files = new Map<string, string>();
  for (const m of text.matchAll(/^- (.+?) · .*? · ready: `([^`]+)`/gm)) files.set(m[1]!, m[2]!);
  // Per-frame files: "- el · tool · ready, one file per frame" then "  - frame n: `path`".
  let perFrameEl: string | null = null;
  for (const line of text.split('\n')) {
    const head = /^- (.+?) · .*? · ready, one file per frame/.exec(line);
    if (head) {
      perFrameEl = head[1]!;
      continue;
    }
    const f = /^ {2}- frame (\d+): `([^`]+)`/.exec(line);
    if (f && perFrameEl) files.set(`${f[1]}:${perFrameEl}`, f[2]!);
    else if (!/^ {2}/.test(line)) perFrameEl = null;
  }
  const frames: { n: number; elements: StubElement[] }[] = [];
  let inFrames = false;
  for (const line of text.split('\n')) {
    const head = /^### Frame (\d+): /.exec(line);
    if (head) {
      inFrames = true;
      frames.push({ n: Number(head[1]), elements: [] });
      continue;
    }
    if (/^#{1,2} /.test(line)) inFrames = false;
    if (!inFrames || !frames.length) continue;
    const cur = frames[frames.length - 1]!;
    const el = /^- (.+?) \((words|picture|mark|shape|motion|sound); /.exec(line);
    if (el) {
      cur.elements.push({ name: el[1]!, kind: el[2]!, hook: false, words: null, file: files.get(`${cur.n}:${el[1]!}`) ?? files.get(el[1]!) ?? null });
      continue;
    }
    const last = cur.elements[cur.elements.length - 1];
    if (!last) continue;
    const hook = /^ {2}Words: the hook(?:'s part \d+ of \d+)?, verbatim: "(.*)"\. Room: /.exec(line);
    if (hook) {
      last.hook = true;
      last.words = hook[1]!;
      continue;
    }
    const words = /^ {2}Words: "(.*)"\s*$/.exec(line);
    if (words) last.words = words[1]!;
  }
  return frames;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STUB_PAD = 104;
const STUB_GAP = 28;
const STUB_MIN_FONT = 30;

/** One frame laid out as a centred column on the lit stage, sized so nothing overflows. */
export function stubFrameHtml(elements: StubElement[]): string {
  const innerW = FRAME_W - 2 * STUB_PAD;
  const innerH = FRAME_H - 2 * STUB_PAD;
  const shown = elements;
  const words = shown.filter((e) => e.kind === 'words');
  const pics = shown.filter((e) => e.kind !== 'words');
  const metric = (e: StubElement) => (e.hook ? { start: 64, width: 0.86, lh: 1.05 } : { start: 40, width: 0.6, lh: 1.3 });
  const heightAt = (e: StubElement, fs: number) => {
    const m = metric(e);
    const text = e.words ?? '';
    const lines = Math.max(1, Math.ceil((text.length * m.width * fs * 1.15) / innerW));
    return lines * fs * m.lh;
  };
  const gaps = Math.max(0, shown.length - 1) * STUB_GAP;
  let k = 1;
  let picH = 0;
  for (; k > 0.3; k *= 0.92) {
    const wordsH = words.reduce((s, e) => s + heightAt(e, Math.max(STUB_MIN_FONT, metric(e).start * k)), 0);
    const room = innerH - gaps - wordsH;
    picH = pics.length ? Math.min(320, room / pics.length) : 0;
    if (room >= 0 && (!pics.length || picH >= 72)) break;
  }
  const parts = shown.map((e) => {
    if (e.kind === 'words') {
      const fs = Math.round(Math.max(STUB_MIN_FONT, metric(e).start * k));
      const font = e.hook ? `font-family:var(--font-heading);text-transform:uppercase;line-height:${metric(e).lh}` : `font-family:var(--font-body);font-weight:400;line-height:${metric(e).lh}`;
      return `<div data-el="${esc(e.name)}" style="${font};font-size:${fs}px;overflow-wrap:anywhere;text-align:center">${esc(e.words ?? '')}</div>`;
    }
    const h = Math.max(48, Math.floor(picH));
    if (e.file) return `<img data-el="${esc(e.name)}" src="${esc(e.file)}" alt="" style="height:${h}px;width:auto;max-width:100%;object-fit:contain;align-self:center">`;
    return `<div data-el="${esc(e.name)}" class="hp-card" style="height:${h}px;width:100%;padding:0"></div>`;
  });
  return `<div class="premium fill stack" style="padding:${STUB_PAD}px;gap:${STUB_GAP}px;justify-content:center;align-items:stretch">${parts.join('')}</div>`;
}

/** A canned submit_frames for the composer request in `params` (it throws for any other request). */
export function stubComposerAnswer(params: Anthropic.MessageCreateParamsNonStreaming): Anthropic.Message {
  if (!(params.tools ?? []).some((t) => 'name' in t && t.name === SUBMIT_FRAMES)) throw new Error('stubComposerAnswer: not a composer request');
  const frames = framesFromComposerUser(firstUserText(params)).map((f) => ({ n: f.n, html: stubFrameHtml(f.elements) }));
  return {
    id: 'msg_stub_composer',
    type: 'message',
    role: 'assistant',
    model: params.model,
    content: [{ type: 'tool_use', id: `toolu_stub_compose_${params.messages.length}`, name: SUBMIT_FRAMES, input: { frames } }],
    stop_reason: 'tool_use',
    stop_sequence: null,
    usage: {
      input_tokens: 2_000,
      output_tokens: 1_500,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      server_tool_use: null,
      service_tier: null,
    },
  } as unknown as Anthropic.Message;
}
