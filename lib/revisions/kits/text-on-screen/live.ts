/**
 * Live deps for the text on screen kit. Every service import is lazy, so importing the kit loads no
 * storage client, text engine, ffmpeg wrapper or model client. The old path's live deps
 * (descriptions/text-on-screen-live.ts) are reused as they are for storage, the text engine, ffmpeg,
 * the scene and motion writers, the image model, the video model and unschedule.
 *
 * The copy writer call (`rewrite`) sends the copy stage's own prompt (assembleCopyPrompt: tools → system → the
 * idea's sources) with the person's brief as its own block after them. Revision calls use no prompt caching
 * (Tommy, 2026-12-13), so `rewriteRequest` strips every cache_control the copy stage puts on it; assembleCopyPrompt
 * itself is unchanged, because production uses it.
 *
 * The hand-edited plate is drawn by Playwright (html-plate.ts), free. edit_html's designer is the shared design call
 * (toolbox engines/designer.ts buildDesignRequest) on the plate's 1080x1920 canvas, with no caching (lib/revisions).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ColorProfile } from '@/lib/reels/visual/color';

import { meteredCreate } from '../../descriptions/carousels-live';
import { liveTextOnScreenDeps } from '../../descriptions/text-on-screen-live';

import { PLATE_CANVAS } from './html-store';
import type { KitDeps } from './media';
import { effective, plateSpec, type PlateDesign } from './recipe';
import { sqlReelStore } from './store';

const ENGINE_DIR = path.join(process.cwd(), 'helios_text_engine');

function python(): string {
  const venv = path.join(ENGINE_DIR, '.venv', 'bin', 'python');
  return existsSync(venv) ? venv : 'python3';
}

function run(bin: string, args: string[], cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, cwd ? { cwd } : {});
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => err.push(c));
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

/** The text engine with a custom spec file (engine.py --spec): the house spec with the design laid over it. */
async function withSpec<T>(design: PlateDesign, profile: ColorProfile, fn: (dir: string, specPath: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'helios-kit-plate-'));
  try {
    const base = JSON.parse(await readFile(path.join(ENGINE_DIR, 'spec.json'), 'utf8')) as Record<string, unknown>;
    const specPath = path.join(dir, 'spec.json');
    await writeFile(specPath, JSON.stringify(plateSpec(base, design, ENGINE_DIR, profile)));
    return await fn(dir, specPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type CopyParams = import('@anthropic-ai/sdk').default.MessageCreateParamsNonStreaming;

/** A copy of `v` with every `cache_control` key removed, at any depth (tools, system, message blocks, top level). */
export function withoutCacheControl<T>(v: T): T {
  if (Array.isArray(v)) return v.map(withoutCacheControl) as T;
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => k !== 'cache_control').map(([k, x]) => [k, withoutCacheControl(x)])) as T;
  }
  return v;
}

/** The request `rewrite` sends: the copy stage's request with the person's note as the last user block, uncached. */
export function rewriteRequest(params: CopyParams, note: string): CopyParams {
  const messages = [...params.messages];
  const last = messages[messages.length - 1];
  if (last && last.role === 'user') {
    const content = typeof last.content === 'string' ? [{ type: 'text' as const, text: last.content }] : [...last.content];
    messages[messages.length - 1] = { ...last, content: [...content, { type: 'text' as const, text: note }] };
  }
  return withoutCacheControl({ ...params, messages });
}

const summaryOf = (stdout: string): { lines?: string[]; warnings?: string[] } => {
  try {
    return JSON.parse(stdout);
  } catch {
    return {};
  }
};

export const liveKitDeps: KitDeps = {
  media: liveTextOnScreenDeps,
  store: sqlReelStore,

  async customPlate(copy, width, height, profile, cue, design) {
    return withSpec(design, profile, async (dir, spec) => {
      const out = path.join(dir, 'plate.png');
      const args = [path.join(ENGINE_DIR, 'engine.py'), '--spec', spec, 'plate', '--copy', copy, '--width', String(width), '--height', String(height), '--out', out, '--profile', profile, ...(cue ? ['--full-story', cue] : [])];
      const res = await run(python(), args, ENGINE_DIR);
      if (res.code !== 0) throw new Error(res.stderr.trim() || res.stdout.trim() || `Custom text plate failed (${res.code}).`);
      const s = summaryOf(res.stdout);
      return { png: await readFile(out), lines: s.lines ?? [], warnings: s.warnings ?? [] };
    });
  },

  async customFrame(png, copy, profile, cue, design) {
    return withSpec(design, profile, async (dir, spec) => {
      const bg = path.join(dir, 'bg.png');
      const out = path.join(dir, 'frame.png');
      await writeFile(bg, png);
      const args = [path.join(ENGINE_DIR, 'engine.py'), '--spec', spec, 'render', '--bg', bg, '--copy', copy, '--out', out, '--profile', profile, ...(cue ? ['--full-story', cue] : [])];
      const res = await run(python(), args, ENGINE_DIR);
      if (res.code === 2) {
        const parsed = (() => {
          try {
            return JSON.parse(res.stderr) as { error?: string };
          } catch {
            return {};
          }
        })();
        return { ok: false as const, error: parsed.error ?? 'Copy does not fit the frame.' };
      }
      if (res.code !== 0) throw new Error(res.stderr.trim() || `Custom text render failed (${res.code}).`);
      const s = summaryOf(res.stdout);
      return { ok: true as const, png: await readFile(out), lines: s.lines ?? [], warnings: s.warnings ?? [] };
    });
  },

  async htmlPlate(html, width, height) {
    const { htmlPlatePng } = await import('@/lib/reels/visual/html-plate');
    return htmlPlatePng(html, width, height);
  },

  async htmlFrame(png, html) {
    const { htmlOverStill } = await import('@/lib/reels/visual/html-plate');
    return htmlOverStill(png, html);
  },

  async designHtml(input, m) {
    const [{ buildDesignRequest, liveDesignDocs }, { liveCreate, priceOf }, { DESIGN_TOOL_NAME }] = await Promise.all([
      import('../../toolbox/engines/designer'),
      import('../../toolbox/engines/writer'),
      import('../../toolbox/prompts'),
    ]);
    if (m.stopped()) m.halt();
    const req = buildDesignRequest({
      label: 'text on screen',
      typeDesign: input.designSystem,
      docs: await liveDesignDocs(),
      size: PLATE_CANVAS,
      part: { element: 'plate', current_html: input.current ?? null, placeholders: input.placeholders },
      brief: input.brief,
    });
    const res = await (await liveCreate())(req);
    m.spend(priceOf(res, String(req.model)));
    const call = res.content.find((b) => b.type === 'tool_use' && b.name === DESIGN_TOOL_NAME) as { input?: { html?: unknown } } | undefined;
    return { html: typeof call?.input?.html === 'string' ? call.input.html : '' };
  },

  async rewrite(q, { reel, brief, part }, m) {
    const [{ writeCopy }, { newAnthropic }, { priceAnthropicMessages }, { COPY_MODEL }, { recordCost }] = await Promise.all([
      import('@/lib/reels/copy/writer'),
      import('@/lib/anthropic-client'),
      import('@/lib/anthropic-pricing'),
      import('@/lib/reels/config'),
      import('@/lib/reels/repository'),
    ]);
    if (!reel.bucket || !reel.framework) throw new Error('This reel has no stored kind (bucket and framework), so the copy writer cannot run.');
    const { rows } = await q(
      `SELECT role, source_name, headline, body, url, citation_urls, author, byline, publish_time FROM reels.idea_sources_v
        WHERE post_idea_id = $1::uuid ORDER BY CASE role WHEN 'primary' THEN 0 WHEN 'supporting' THEN 1 ELSE 2 END, joined_at`,
      [reel.postIdeaId],
    );
    const members = rows.map((x) => ({
      role: x.role,
      sourceName: x.source_name ?? '',
      headline: x.headline ?? '',
      body: x.body ?? '',
      url: x.url,
      citationUrls: x.citation_urls ?? [],
      author: x.author ?? null,
      byline: x.byline ?? null,
      publishTime: x.publish_time ? String(x.publish_time) : null,
    }));
    const e = effective(reel);
    const note = [
      `A PERSON ASKED FOR THIS CHANGE TO ${part === 'words' ? 'THE WORDS ON THE VIDEO' : 'THE CAPTION'}`,
      brief,
      '',
      'THE POST AS IT IS NOW',
      `Words on the video: ${e.onScreenCopy}`,
      `Caption: ${reel.caption.text}`,
      `Call to action: ${reel.caption.callToAction}`,
      `Viewer stake: ${reel.caption.viewerStake}`,
      `Hashtags: ${reel.caption.hashtags.join(' ')}`,
    ].join('\n');
    const client = newAnthropic();
    type Params = import('@anthropic-ai/sdk').default.MessageCreateParamsNonStreaming;
    type Message = import('@anthropic-ai/sdk').default.Message;
    const priced = (res: Message) => priceAnthropicMessages([res], { modelId: COPY_MODEL, fallbackCacheTtl: '5m' });
    const create = meteredCreate(
      async (params: Params) => {
        const res = (await client.messages.create(rewriteRequest(params, note))) as Message;
        const p = priced(res);
        await recordCost({ runId: null, vendor: 'anthropic', component: 'copy-rewrite', inputTokens: p.uncached_input_tokens + p.cache_read_input_tokens, outputTokens: p.output_tokens, usd: Number(p.costUsd) }).catch(() => undefined);
        return res;
      },
      m,
      (res) => Number(priced(res).costUsd),
    );
    const out = await writeCopy({ messages: { create: (params: Params) => create(params) } }, { bucket: reel.bucket as never, framework: reel.framework as never, members: members as never });
    if (m.stopped()) m.halt();
    if (!out.call) throw new Error(out.error ?? 'The copy writer returned nothing.');
    const c = out.call;
    return { onScreenCopies: c.onScreenCopies, caption: c.caption, callToAction: c.callToAction, viewerStake: c.viewerStake, builderRead: c.builderRead, hashtags: c.hashtags };
  },

  async fetchImage(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`The image link answered ${res.status}.`);
    const type = res.headers.get('content-type') ?? '';
    if (type && !type.startsWith('image/')) throw new Error('The link is not an image.');
    return Buffer.from(await res.arrayBuffer());
  },

  async toVertical(image) {
    const sharp = (await import('sharp')).default;
    return sharp(image).rotate().resize(1152, 2048, { fit: 'cover', position: 'attention' }).png().toBuffer();
  },

  async signUrl(key) {
    const { signFrameObject } = await import('@/lib/reels/visual/storage');
    return signFrameObject(key);
  },

  async grabFrame(videoKey, atMs, toPath) {
    const { downloadFrameObject } = await import('@/lib/reels/visual/storage');
    const src = `${toPath}.src.mp4`;
    await writeFile(src, await downloadFrameObject(videoKey));
    try {
      const res = await run('ffmpeg', ['-y', '-ss', (atMs / 1000).toFixed(3), '-i', src, '-frames:v', '1', toPath]);
      if (res.code !== 0) throw new Error(res.stderr.trim().split('\n').pop() || 'ffmpeg could not grab the frame.');
    } finally {
      await rm(src, { force: true });
    }
  },
};
