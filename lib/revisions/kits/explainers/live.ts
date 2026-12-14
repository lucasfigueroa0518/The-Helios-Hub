/**
 * Live deps for the Explainers kit. Every service import is lazy (inside the functions), so importing this file
 * opens no database and loads no client. Runs where the Explainers revisions run: the helios-explainers worker,
 * whose job folders (EXPLAINERS_JOBS_DIR) hold the working files.
 *
 * Paid calls: the script writer (one Messages call, the job's orchestrator model, with the story-design guide as
 * its cached system prompt: CLAUDE.md prompt caching), the HeyGen voice for changed lines only, and the scene
 * rebuild session (descriptions/explainers-live.ts, voice-locked, charged message by message). The music search and
 * the sound library cost nothing.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { EXPLAINERS_RULES, type ExplainersKitDeps } from '../explainers';
import { liveExplainersDeps, liveJobsRoot } from '../../descriptions/explainers-live';
import type { Metered } from '../../descriptions/explainers';
import { isPictureFile } from '../../image-bytes';

import { recordFrames, VOICE_USD_PER_LINE, type CmdResult, type Exec } from './files';
import type { VideoRecipe } from './video-core';
import { videoElements } from './video-kit';


const exec: Exec = (program, args, cwd) => {
  const env = { ...process.env, HYPERFRAMES_SKIP_SKILLS: '1', HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1', HYPERFRAMES_NO_UPDATE_CHECK: '1' };
  const bin = program === 'node' ? process.execPath : program === 'hyperframes' ? path.join(cwd, 'node_modules', '.bin', 'hyperframes') : 'ffmpeg';
  const r = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 15 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? r.error?.message ?? '') } satisfies CmdResult;
};

/** A file moved aside under a dated name (never deleted). */
function aside(file: string, tag: string): void {
  if (fs.existsSync(file)) fs.renameSync(file, `${file}.${tag}-${Date.now()}`);
}

function metered(spend: (usd: number) => void): Metered {
  let stop: unknown = null;
  const halt = (): never => {
    throw stop;
  };
  return {
    spend(x) {
      if (stop) halt();
      try {
        spend(x);
      } catch (e) {
        stop = e;
        throw e;
      }
    },
    stopped: () => stop !== null,
    halt,
  };
}

async function heygenLib(projectDir: string) {
  const lib = path.join(projectDir, 'node_modules', 'hyperframes', 'dist', 'skills', 'media-use', 'audio', 'scripts', 'lib', 'heygen.mjs');
  return (await import(pathToFileURL(lib).href)) as {
    heygenAuthHeaders(): Record<string, string>;
    searchSounds(q: string, kind: 'music' | 'sfx', headers: Record<string, string>, o: { limit: number }): Promise<unknown[]>;
    downloadTo(url: string, dest: string): Promise<void>;
  };
}

const WRITER_TOOL = {
  name: 'put_fields',
  description: 'The new values for the recipe fields the brief changes. Only fields named in the paths you were given.',
  input_schema: {
    type: 'object' as const,
    properties: {
      fields: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, value: { type: 'string' } }, required: ['path', 'value'] } },
      note: { type: 'string', description: 'One line: what was changed, or why nothing could be.' },
    },
    required: ['fields'],
  },
};

const WRITER_RULES = [
  'You are the script writer of an AI 101 explainer reel: one short vertical video that teaches one AI or software idea to a broad audience, in eight frames, each with one spoken line.',
  'You get the reel as fields (paths and values) and a person’s brief. Write the new values the brief asks for, and only those, through put_fields.',
  'Spoken lines are said aloud: short, plain, one idea each, in the same voice as the lines around them. Words come only from the topic and what the reel already says: never add a number, a name or a claim that is not there.',
  'On-screen words are a few words that name what the voice names.',
  'Answer only by calling put_fields.',
].join('\n');

function storyGuide(): string {
  const roots = [path.join(process.cwd(), 'explainers', 'skill-overrides', 'faceless-explainer', 'references', 'story-design.md'), path.join(process.cwd(), 'explainers', 'hyperframes-skills', 'faceless-explainer', 'references', 'story-design.md')];
  for (const f of roots) if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  return '';
}

/** The fields a writer may touch for a target: a line, a scene's words, or the caption. */
function writableFields(recipe: VideoRecipe, target: { element?: string; path?: string }): { path: string; value: unknown }[] {
  const fields = videoElements(recipe, EXPLAINERS_RULES).flatMap((e) => e.fields);
  const want = target.path ?? (target.element?.startsWith('scene:') ? `scenes/${target.element.slice(6)}/` : target.element ?? '');
  const out: { path: string; value: unknown }[] = [];
  for (const f of fields) {
    const words = /\/(text|on_screen)$|^caption\/text$|\/(name|shows|shots)$/.test(f.path);
    if (words && (!want || f.path.startsWith(want) || want.startsWith(f.path))) out.push({ path: f.path, value: f.get(recipe) });
  }
  return out;
}

export function liveExplainersKitDeps(): ExplainersKitDeps {
  const db = async () => (await import('@/lib/explainers/connection')).explainersDb();
  const settings = async () => (await import('@/lib/explainers/settings')).loadSettings(await db());
  return {
    db,
    jobsRoot: liveJobsRoot,

    steps: {
      exec,
      async redoScene(input, spend) {
        const d = await db();
        const { rows } = await d.query<Record<string, unknown>>('SELECT * FROM explainers.jobs WHERE id = $1', [input.job.id]);
        if (!rows[0]) return { ok: false, error: 'the job is gone' };
        // rebuildScene's contract: the frame's module and the old video are moved aside first (kept, never deleted).
        aside(path.join(input.projectDir, 'assets', 'frames', `${input.frameId}.js`), 'before-revision');
        aside(path.join(input.projectDir, 'renders', 'video.mp4'), 'before-revision');
        const out = await liveExplainersDeps.redoScene({ job: rows[0] as never, projectDir: input.projectDir, frameId: input.frameId, frameNumber: input.frameNumber, note: input.note }, metered(spend));
        return out.ok ? { ok: true } : { ok: false, error: out.error };
      },
      async renderVideo(projectDir) {
        const { renderProjectVideo } = await import('@/lib/explainers/render/job');
        // The render skips when a finished video is there: the old one moves aside (kept) so the new one is made.
        aside(path.join(projectDir, 'renders', 'video.mp4'), 'before-revision');
        await renderProjectVideo(projectDir);
        return path.join(projectDir, 'renders', 'video.mp4');
      },
      async contactSheet(projectDir, video) {
        const { contactSheet } = await import('@/lib/reel-ai-drama/render/video');
        return contactSheet(projectDir, video);
      },
      store: (key, localPath) => liveExplainersDeps.store(key, localPath),
      newId: () => randomUUID().slice(0, 8),
    },

    // The scene designer: the job's frame worker model writes the frame's whole module (uncached, one call).
    async designModule({ job, ...input }) {
      const { rows } = await (await db()).query<{ model: string | null }>('SELECT frame_worker_model AS model FROM explainers.jobs WHERE id = $1', [job.id]);
      const model = rows[0]?.model;
      if (!model) throw new Error('the job has no frame worker model');
      const { designSceneModule } = await import('./module-designer-live');
      return designSceneModule(model, input);
    },

    async write({ job, recipe, target, brief }) {
      const [{ newAnthropic }, { priceAnthropicUsage, usageBucketsFromMessage }] = await Promise.all([
        import('@/lib/anthropic-client'),
        import('@/lib/anthropic-pricing'),
      ]);
      const d = await db();
      const { rows } = await d.query<{ model: string }>('SELECT orchestrator_model AS model FROM explainers.jobs WHERE id = $1', [job.id]);
      const model = rows[0]?.model;
      if (!model) throw new Error('the job has no writer model');
      const fields = writableFields(recipe, target);
      if (!fields.length) return { patch: [], usd: 0, note: 'nothing there takes words' };
      const message = await newAnthropic().messages.create({
        model,
        max_tokens: 1500,
        // The tool, then the rules and the story guide; the reel and the brief after. No caching under lib/revisions.
        tools: [WRITER_TOOL as never],
        // A forced tool_choice is a 400 on the current models: auto, and WRITER_RULES say to answer only by calling put_fields.
        tool_choice: { type: 'auto' },
        system: [{ type: 'text', text: `${WRITER_RULES}\n\n${storyGuide()}` }],
        messages: [
          {
            role: 'user',
            content: [
              `Topic: ${recipe.item.topic}${recipe.item.source ? `\nSource: ${recipe.item.source}` : ''}`,
              `The reel, frame by frame:\n${recipe.scenes.map((s) => `${s.number}. ${s.name}: "${s.lines.map((l) => l.text).join(' ')}"${s.on_screen ? ` [on screen: ${s.on_screen}]` : ''}`).join('\n')}`,
              `Fields you may change:\n${fields.map((f) => `${f.path} = ${JSON.stringify(f.value)}`).join('\n')}`,
              `The brief: ${brief}`,
            ].join('\n\n'),
          },
        ],
      } as never);
      const usd = Number(priceAnthropicUsage(usageBucketsFromMessage(message as never), { modelId: (message as { model: string }).model }).costUsd);
      const use = (message as { content: { type: string; input?: { fields?: { path: string; value: string }[]; note?: string } }[] }).content.find((b) => b.type === 'tool_use');
      const allowed = new Set(fields.map((f) => f.path));
      const patch = (use?.input?.fields ?? []).filter((f) => allowed.has(f.path)).map((f) => ({ path: f.path, value: f.value }));
      return { patch, usd, note: use?.input?.note };
    },

    async voice({ projectDir, recipe, frames }) {
      const s = await settings();
      const voiced = { ...recipe, voice: { ...recipe.voice, voice_id: recipe.voice.voice_id ?? s.voice_id ?? null } };
      if (!voiced.voice.voice_id) throw new Error('no HeyGen voice id is set (Settings → HeyGen voice ID)');
      const withKey: Exec = (program, args, cwd) => exec(program, args, cwd);
      const notes = recordFrames(projectDir, frames, voiced, withKey);
      return { usd: frames.length * VOICE_USD_PER_LINE, notes };
    },

    async music({ projectDir, pick, query }) {
      const [{ placeMusic }, h] = await Promise.all([import('@/explainers/world-kit/music.mjs'), heygenLib(projectDir)]);
      const headers = h.heygenAuthHeaders();
      const q = (pick ?? query ?? '').trim();
      const out = (await placeMusic(projectDir, { search: () => h.searchSounds(q, 'music', headers, { limit: 10 }), download: (url: string, dest: string) => h.downloadTo(url, dest) })) as { ok: boolean; errors: string[]; choice: { name?: string | null; id?: string; style?: string } | null };
      if (!out.ok || !out.choice) throw new Error(out.errors.join('; ') || 'no track fits the reel');
      // The level step starts from the new track.
      aside(path.join(projectDir, 'assets', 'bgm', 'track.base.mp3'), 'before-revision');
      return { track: out.choice.name ?? out.choice.id ?? q, mood: q, usd: 0 };
    },

    async sfx({ projectDir, pick, query }) {
      const { loadCatalog, findSfx } = await import('@/explainers/world-kit/sound.mjs');
      const catalog = loadCatalog(path.join(projectDir, 'assets', 'sfx-library')) as { id: string; kind?: string; group: string; tags: string[] }[];
      const words = (pick ?? query ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      const hit = findSfx(catalog as never, { any: words, some: true, weights: Object.fromEntries(words.map((w) => [w, 1])) }) as { id: string; kind?: string; group: string } | null;
      return hit ? { kind: hit.kind ?? 'foley', what: hit.id } : null;
    },

    async swap({ job, topic, url }) {
      const d = await db();
      // Pool match only: a named idea without a link is never researched (idea-swap design).
      const { rows } = await d.query<{ id: string; title: string }>(
        `SELECT id::text, title FROM explainers.topics
          WHERE id <> $1 AND ($2::text IS NOT NULL AND source_url = $2 OR $3::text IS NOT NULL AND title ILIKE '%' || $3 || '%')
          ORDER BY (source_url = $2) DESC NULLS LAST, created_at DESC LIMIT 1`,
        [job.topic_id, url ?? null, topic ?? null],
      );
      const hit = rows[0];
      if (!hit) throw new Error(url ? 'that link is not in the Explainers pool yet (add it there first)' : `no topic in the Explainers pool matches "${topic ?? ''}"`);
      const [{ requestRender }, s] = await Promise.all([import('@/lib/explainers/repository'), settings()]);
      const out = await requestRender(d as never, { topicId: hit.id, trigger: 'click', settings: s });
      if (!out.ok) throw new Error(`the new render was refused (${'reason' in out ? out.reason : 'unknown'})`);
      return { summary: `a new Explainer on "${hit.title}" is being made for this slot; this reel keeps the slot until it is ready`, data: { replaces_job_id: job.id, topic_id: hit.id, request: out } };
    },

    async browse({ pool, query, limit, projectDir }) {
      if (pool === 'items') {
        const d = await db();
        const { rows } = await d.query(`SELECT id::text, title, source_url, status FROM explainers.topics WHERE ($1::text IS NULL OR title ILIKE '%' || $1 || '%') ORDER BY created_at DESC LIMIT $2`, [query ?? null, limit]);
        return rows;
      }
      if (pool === 'sfx' && projectDir) {
        const { loadCatalog } = await import('@/explainers/world-kit/sound.mjs');
        const words = (query ?? '').toLowerCase().split(/\W+/).filter(Boolean);
        const catalog = loadCatalog(path.join(projectDir, 'assets', 'sfx-library')) as { id: string; tags: string[]; kind?: string }[];
        return catalog.filter((s) => !words.length || words.some((w) => s.tags.includes(w) || s.id.includes(w))).slice(0, limit).map((s) => ({ id: s.id, kind: s.kind, tags: s.tags }));
      }
      if (pool === 'music' && projectDir && query) {
        const h = await heygenLib(projectDir);
        return (await h.searchSounds(query, 'music', h.heygenAuthHeaders(), { limit })).slice(0, limit);
      }
      if (pool === 'voices') return [{ voice_id: (await settings()).voice_id ?? null, note: 'the HeyGen voice set in Explainers Settings' }];
      return [];
    },

    async frames({ projectDir, video, sheet, atMs }) {
      const { signArtifact } = await import('@/lib/explainers/storage');
      if (atMs != null && projectDir) {
        const local = path.join(projectDir, 'renders', 'video.mp4');
        if (fs.existsSync(local)) {
          const out = path.join(projectDir, 'renders', `at-${Math.round(atMs)}-${Date.now()}.png`);
          const r = exec('ffmpeg', ['-v', 'error', '-y', '-ss', (atMs / 1000).toFixed(3), '-i', local, '-frames:v', '1', out], projectDir);
          // A still ffmpeg left empty or cut off is not sent: one unreadable image fails the whole request.
          if (r.status === 0 && isPictureFile(out)) return [out];
        }
      }
      if (sheet) return [await signArtifact(sheet.path)];
      if (!video) return [];
      // No contact sheet: a still from the video, never the video itself (live 2026-12-13: the agent was handed the
      // .mp4's link as a picture and the whole revision failed).
      const url = await signArtifact(video.path);
      const out = path.join(os.tmpdir(), `explainer-still-${randomUUID()}.png`);
      const r = exec('ffmpeg', ['-v', 'error', '-y', '-ss', ((atMs ?? 1000) / 1000).toFixed(3), '-i', url, '-frames:v', '1', out], os.tmpdir());
      return r.status === 0 && isPictureFile(out) ? [out] : [];
    },

    unscheduleJob: (d, jobId) => liveExplainersDeps.unscheduleJob(d, jobId),
    perReelCapUsd: async () => (await settings()).per_reel_cap_usd,
  };
}
