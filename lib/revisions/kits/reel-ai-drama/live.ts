/**
 * Live deps for the AI Drama kit. Every service import is lazy, so importing this file opens no database and loads
 * no client. Scene-level work needs the job folders (DRAMA_JOBS_DIR on the machine that made the reel).
 *
 * Paid calls: the writer-revise (the type's own, lib/reel-ai-drama/writing/writer.ts, cached prompts), HeyGen for the
 * changed frames only, the image model for a made picture (render/make.ts, capped), one Messages call for a custom
 * piece (the creative-pass prompt as its cached system), and the Jev facts check on changed lines. Compile, assemble
 * and render are code.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Queryable } from '@/lib/explainers/db';
import type { Asset, FactSheet, VisualsInventory } from '@/lib/reel-ai-drama/types';

import { DRAMA_MAKE_CAP_USD, type DramaKitDeps } from '../reel-ai-drama';
import { dramaJobsDir } from '@/lib/reel-ai-drama/local-dir';

import { addText } from './files';

const HEYGEN_USD_PER_FRAME = 0.05;
const DESIGN_MODEL_FALLBACK = 'claude-sonnet-4-5';

function aside(file: string, tag: string): void {
  if (fs.existsSync(file)) fs.renameSync(file, `${file}.${tag}-${Date.now()}`);
}

function run(cmd: string, args: string[], cwd: string, env: Record<string, string | undefined> = {}) {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, HYPERFRAMES_SKIP_SKILLS: '1', HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1', HYPERFRAMES_NO_UPDATE_CHECK: '1', ...env }, encoding: 'utf8', timeout: 15 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${path.basename(args[0] ?? cmd)} failed: ${String(r.stderr || r.stdout || r.error?.message || '').trim().slice(-300)}`);
  return r;
}

async function latestText<T>(db: Queryable, jobId: string, kind: string): Promise<T | null> {
  const { rows } = await db.query<{ content: string | null }>(`SELECT content FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = $2 ORDER BY seq DESC LIMIT 1`, [jobId, kind]);
  try {
    return rows[0]?.content ? (JSON.parse(rows[0].content) as T) : null;
  } catch {
    return null;
  }
}

/** A new inventory row with this asset added (append-only). */
async function addAsset(db: Queryable, jobId: string, inv: VisualsInventory | null, asset: Asset): Promise<void> {
  const base = inv ?? { assets: [], usable_count: 0, counts: {}, kill: null, usd: 0 };
  const next = { ...base, assets: [...base.assets.filter((a) => a.id !== asset.id), asset], usable_count: base.usable_count + 1 };
  if (!(await addText(db, jobId, 'inventory', JSON.stringify(next, null, 2)))) throw new Error('the reel changed or started posting just now');
}

const nextAssetId = (inv: VisualsInventory | null, prefix: string) => {
  const taken = new Set((inv?.assets ?? []).map((a) => a.id));
  let n = (inv?.assets.length ?? 0) + 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
};

export function liveDramaKitDeps(): DramaKitDeps {
  const db = async () => (await import('@/lib/explainers/connection')).explainersDb();
  const jobsDir = () => dramaJobsDir();
  const musicStyles = async () => {
    const { STYLE_KEYS } = (await import(path.join(process.cwd(), 'explainers', 'reel-ai-drama', 'kit', 'music.mjs'))) as { STYLE_KEYS: string[] };
    return STYLE_KEYS;
  };
  const settings = async () => (await import('@/lib/reel-ai-drama/settings')).loadSettings(await db());

  return {
    db,
    projectDir(jobId) {
      const dir = path.join(jobsDir(), jobId, 'render', 'project');
      return fs.existsSync(path.join(dir, 'STORYBOARD.md')) ? dir : null;
    },
    jobDir(jobId) {
      const dir = path.join(jobsDir(), jobId);
      return fs.existsSync(dir) ? dir : null;
    },

    steps: {
      async writeProjectFiles(projectDir, input) {
        const kit = (await import(path.join(process.cwd(), 'explainers', 'reel-ai-drama', 'kit', 'project-files.mjs'))) as { writeProjectFiles: (d: string, i: typeof input) => unknown };
        return kit.writeProjectFiles(projectDir, input);
      },
      async voice({ projectDir, frames, recipe }) {
        const [{ scriptsDir, scaleWords }, { prepareTts }, s] = await Promise.all([
          import('@/lib/reel-ai-drama/render/voice'),
          import('@/explainers/reel-ai-drama/kit/pronounce.mjs'),
          settings(),
        ]);
        const heygen = process.env.HEYGEN_API_KEY?.trim();
        if (!heygen) throw new Error('the worker has no HEYGEN_API_KEY');
        const voiceId = recipe.voice.voice_id ?? (await (await import('@/lib/explainers/settings')).loadSettings(await db())).voice_id;
        if (!voiceId) throw new Error('no HeyGen voice id is set');
        // Only these frames leave the voice's meta (their old files are kept aside), so --missing-only voices them alone.
        const metaFile = path.join(projectDir, 'audio_meta.json');
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { voices?: { frame: number; path?: string; duration_s?: number; words?: { text: string; start: number; end: number }[] }[] };
        for (const v of meta.voices ?? []) if (frames.includes(Number(v.frame)) && v.path) aside(path.join(projectDir, v.path), 'before-revoice');
        meta.voices = (meta.voices ?? []).filter((v) => !frames.includes(Number(v.frame)));
        fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
        aside(path.join(projectDir, 'assets', 'voice', 'orig'), 'before-revoice');
        const { script } = prepareTts(projectDir, recipe.voice.pronounce) as { script: string };
        run(process.execPath, [path.join(scriptsDir(projectDir), 'audio.mjs'), '--missing-only', '--script', script, '--storyboard', './STORYBOARD.md', '--hyperframes', '.', '--out', './audio_meta.json', '--voice', voiceId], projectDir, { HEYGEN_API_KEY: heygen, HELIOS_VOICE_ID: voiceId });
        // The take tempo the production applies (voice_tempo), on the new frames only.
        const tempo = (s.voice_tempo ?? 1) * (recipe.voice.speed || 1);
        const after = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { voices: NonNullable<typeof meta.voices> };
        if (Math.abs(tempo - 1) > 0.01) {
          for (const v of after.voices.filter((x) => frames.includes(Number(x.frame)) && x.path)) {
            const file = path.join(projectDir, v.path!);
            const tmp = `${file}.tempo.wav`;
            run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-filter:a', `atempo=${tempo}`, tmp], projectDir);
            fs.renameSync(tmp, file);
            v.words = scaleWords(v.words ?? [], tempo) as typeof v.words;
            if (v.duration_s) v.duration_s = v.duration_s / tempo;
          }
          fs.writeFileSync(metaFile, JSON.stringify(after, null, 2));
        }
        run(process.execPath, ['assets/kit/pronounce.mjs', 'restore'], projectDir);
        const missing = frames.filter((n) => !after.voices.some((v) => Number(v.frame) === n));
        if (missing.length) throw new Error(`no voice came back for frame(s) ${missing.join(', ')}`);
        return { usd: frames.length * HEYGEN_USD_PER_FRAME, notes: [] };
      },
      async repace(projectDir) {
        const { scriptsDir } = await import('@/lib/reel-ai-drama/render/voice');
        run(process.execPath, [path.join(scriptsDir(projectDir), 'audio.mjs'), 'sync-durations', '--audio-meta', './audio_meta.json', '--storyboard', './STORYBOARD.md'], projectDir);
        run(process.execPath, ['assets/kit/pace.mjs'], projectDir);
      },
      async compileReel(input) {
        return (await import('@/lib/reel-ai-drama/render/compile')).compileReel(input);
      },
      async assembleProject(projectDir) {
        return (await import('@/lib/reel-ai-drama/render/assemble')).assembleProject(projectDir);
      },
      async renderVideo(projectDir) {
        aside(path.join(projectDir, 'renders', 'video.mp4'), 'before-revision');
        return (await import('@/lib/reel-ai-drama/render/video')).renderVideo(projectDir);
      },
      async contactSheet(projectDir, video) {
        return (await import('@/lib/reel-ai-drama/render/video')).contactSheet(projectDir, video);
      },
      async store(key, localPath) {
        const { artifactStoreFromEnv } = await import('@/lib/explainers/storage');
        const out = await artifactStoreFromEnv().put(key, localPath);
        return { storagePath: out.storagePath, bytes: out.bytes, location: out.location ?? 'local' };
      },
      newId: () => randomUUID().slice(0, 8),
    },

    dramaCaption: async (d, jobId) => (await import('@/lib/reel-ai-drama/publish/publish')).dramaCaption(d, jobId),

    async reviseLines({ job, rows, lineIds, brief }) {
      const [{ reviseScript }, { anthropicCreate }, { newAnthropic }, s, d] = await Promise.all([
        import('@/lib/reel-ai-drama/writing/writer'),
        import('@/lib/reel-ai-drama/development/producer'),
        import('@/lib/anthropic-client'),
        settings(),
        db(),
      ]);
      const facts = await latestText<FactSheet>(d, job.id, 'fact_sheet');
      if (!facts || !rows.draft) throw new Error('the reel has no fact sheet or script to revise from');
      let usd = 0;
      const draft = await reviseScript(
        { create: anthropicCreate(newAnthropic(), 'writer_revise'), db: d, mode: 'production', jobId: job.id, settings: s, onSpend: (_c, x) => (usd += x) },
        { draft: rows.draft, notes: [{ source: 'Story editor', lines: lineIds, note: brief, suggestion: brief }], facts, inventory: rows.inventory },
      );
      return { draft, usd };
    },

    async findPicture({ job, rows, url, file, query, credit }) {
      const d = await db();
      const src = url ?? file;
      if (!src) throw new Error('find needs a link or an uploaded picture (or search words: the photo route finds one)');
      const jobDir = path.join(jobsDir(), job.id);
      const id = nextAssetId(rows.inventory, 'V');
      const ext = (/\.(png|jpe?g|webp|gif)(\?|$)/i.exec(src)?.[1] ?? 'jpg').toLowerCase();
      const rel = path.join('media', `${id}.${ext}`);
      fs.mkdirSync(path.join(jobDir, 'media'), { recursive: true });
      const res = await fetch(src);
      if (!res.ok) throw new Error(`the picture could not be fetched (${res.status})`);
      fs.writeFileSync(path.join(jobDir, rel), Buffer.from(await res.arrayBuffer()));
      const host = (() => {
        try {
          return new URL(src).hostname.replace(/^www\./, '');
        } catch {
          return 'supplied';
        }
      })();
      const asset: Asset = { id, kind: 'photo' as Asset['kind'], file: rel, url: src, source_page: url ?? null, credit: credit ?? host, license: null, shows: query ?? 'a picture supplied in a revision', people: [], qids: [], place: null, date_taken: null, date_confidence: 'unknown', width: 0, height: 0, phash: null, character_image: false, made: false, upscaled: false, flags: ['revision'] };
      await addAsset(d, job.id, rows.inventory, asset);
      return { asset, usd: 0 };
    },

    async makePicture({ job, rows, brief }) {
      const [{ makeAssets }, d] = await Promise.all([import('@/lib/reel-ai-drama/render/make'), db()]);
      if (!rows.plan || !rows.draft || !rows.inventory) throw new Error('the reel has no plan to make a picture for');
      const id = nextAssetId(rows.inventory, 'M');
      const plan = { ...rows.plan, makes: [{ id, kind: 'drawing' as const, brief, people: [], from_assets: [], seed: null }] };
      const jobDir = path.join(jobsDir(), job.id);
      const out = await makeAssets({ plan, inventory: rows.inventory, jobDir, draft: rows.draft }, { maxUsd: DRAMA_MAKE_CAP_USD });
      const asset = out.assets[0];
      if (!asset) throw new Error(out.problems.join('; ') || 'the picture could not be made');
      await addAsset(d, job.id, rows.inventory, asset);
      return { asset, usd: out.usd };
    },

    // edit_html with a brief: the frame's whole module, from the orchestrator model (uncached, one call).
    async designModule({ job: _job, ...input }) {
      const [{ designSceneModule }, s] = await Promise.all([import('../explainers/module-designer-live'), settings()]);
      return designSceneModule(s.orchestrator_model || DESIGN_MODEL_FALLBACK, input);
    },

    async designPiece({ rows, frame, brief }) {
      const [{ newAnthropic }, { priceAnthropicUsage, usageBucketsFromMessage }, { loadPrompt }, s] = await Promise.all([
        import('@/lib/anthropic-client'),
        import('@/lib/anthropic-pricing'),
        import('@/lib/reel-ai-drama/prompts'),
        settings(),
      ]);
      const system = `${loadPrompt('creative-pass' as never)}\n\nNow write ONE custom piece only: the JavaScript body of a small piece drawn in its box (assets/custom/<id>.js), as the creative pass writes custom pieces. Reply with the code only, no fences.`;
      const f = rows.plan?.frames.find((x) => x.n === frame);
      const message = await newAnthropic().messages.create({
        model: s.orchestrator_model || DESIGN_MODEL_FALLBACK,
        max_tokens: 4000,
        system: [{ type: 'text', text: system }],
        messages: [{ role: 'user', content: `Frame ${frame}${f ? ` (${f.name}: ${f.purpose})` : ''}.\nThe piece: ${brief}` }],
      } as never);
      const m = message as unknown as { model: string; content: { type: string; text?: string }[] };
      const code = m.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n').replace(/^```\w*\n?|```$/g, '').trim();
      if (!code) throw new Error('no code came back');
      const usd = Number(priceAnthropicUsage(usageBucketsFromMessage(message as never), { modelId: m.model }).costUsd);
      return { code, usd };
    },

    musicStyles,

    async sfxFor(query) {
      const q = query.toLowerCase();
      const kind = ['hit', 'riser', 'whoosh', 'sub', 'silence', 'spot'].find((k) => q.includes(k));
      return kind ? { kind, what: kind } : null;
    },

    async swap({ job, topic, url }) {
      const d = await db();
      // Pool match only: a named idea without a link is never researched (idea-swap design).
      const { rows } = await d.query<{ id: string; title: string }>(
        `SELECT id::text, title FROM reel_ai_drama.pitches
          WHERE id <> $1 AND status = 'pooled'
            AND ($2::text IS NOT NULL AND pitch::text ILIKE '%' || $2 || '%' OR $3::text IS NOT NULL AND title ILIKE '%' || $3 || '%')
          ORDER BY created_at DESC LIMIT 1`,
        [job.pitch_id, url ?? null, topic ?? null],
      );
      const hit = rows[0];
      if (!hit) throw new Error(url ? 'that link is in no pooled AI Drama pitch (add it to the pool first)' : `no pooled AI Drama pitch matches "${topic ?? ''}"`);
      const { requestDramaJob } = await import('@/lib/reel-ai-drama/requests');
      const out = await requestDramaJob(d, { pitchId: hit.id, by: 'revision', trigger: 'click' });
      if (!out.ok) throw new Error(`the new reel was refused (${out.reason})`);
      return { summary: `a new AI Drama reel on "${hit.title}" is being made for this slot; this reel keeps the slot until it is ready`, data: { replaces_job_id: job.id, pitch_id: hit.id, job_id: out.jobId } };
    },

    async browse({ pool, query, limit, rows }) {
      const q = (query ?? '').toLowerCase();
      if (pool === 'photos') return (rows.inventory?.assets ?? []).filter((a) => !q || `${a.shows} ${a.credit} ${a.people.join(' ')}`.toLowerCase().includes(q)).slice(0, limit).map((a) => ({ id: a.id, url: a.url, credit: a.credit, shows: a.shows, made: a.made }));
      if (pool === 'items') {
        const { rows: r } = await (await db()).query(`SELECT id::text, title, status FROM reel_ai_drama.pitches WHERE status = 'pooled' AND ($1::text = '' OR title ILIKE '%' || $1 || '%') ORDER BY created_at DESC LIMIT $2`, [q, limit]);
        return r;
      }
      if (pool === 'music') return (await musicStyles()).filter((s) => !q || s.includes(q)).slice(0, limit);
      if (pool === 'sfx') return ['hit', 'riser', 'whoosh', 'sub', 'silence', 'spot'];
      return [];
    },

    async checkLines({ job, rows, lineIds, frames = [] }) {
      const [{ checkFacts }, { RecordingDramaJevRunner }, { liveJevTransport }, d] = await Promise.all([
        import('@/lib/reel-ai-drama/checks/facts'),
        import('@/lib/reel-ai-drama/jev'),
        import('@/lib/reels/jev/client'),
        db(),
      ]);
      const facts = await latestText<FactSheet>(d, job.id, 'fact_sheet');
      if (!facts || !rows.draft) return [...lineIds, ...frames.map((f) => f.id)].map((id) => ({ line_id: id, why: 'the fact sheet is missing, so the line could not be checked' }));
      const draft = { ...rows.draft, rungs: rows.draft.rungs.map((g) => ({ ...g, lines: g.lines.filter((l) => lineIds.includes(l.id)) })).filter((g) => g.lines.length) };
      // A frame's own code's words go in as lines of their own, with the frame's facts.
      const sample = rows.draft.rungs.flatMap((g) => g.lines)[0];
      if (frames.length && sample) draft.rungs.push({ ...rows.draft.rungs[0]!, id: 'frame-code', lines: frames.map((f) => ({ ...sample, id: f.id, text: f.text, on_screen: null, fact_ids: f.fact_ids })) } as never);
      const out = await checkFacts(new RecordingDramaJevRunner(liveJevTransport, d, { mode: 'production', jobId: job.id }), { draft, facts });
      return out.unsupported.map((u) => ({ line_id: u.line_id, why: u.why }));
    },

    async frames({ projectDir, video, sheet, atMs }) {
      if (atMs != null && projectDir) {
        const local = path.join(projectDir, 'renders', 'video.mp4');
        if (fs.existsSync(local)) {
          const out = path.join(projectDir, 'renders', `at-${Math.round(atMs)}-${Date.now()}.png`);
          const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', (atMs / 1000).toFixed(3), '-i', local, '-frames:v', '1', out]);
          if (r.status === 0 && fs.existsSync(out)) return [out];
        }
      }
      const { signArtifact } = await import('@/lib/explainers/storage');
      if (sheet) return [await signArtifact(sheet.path)];
      if (!video) return [];
      // No contact sheet: a still from the video, never the video itself (the model cannot read an .mp4 as a
      // picture and the whole request fails; same as Explainers, audit 2026-12-13 A2).
      const url = await signArtifact(video.path);
      const still = path.join(os.tmpdir(), `drama-still-${randomUUID()}.png`);
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', ((atMs ?? 1000) / 1000).toFixed(3), '-i', url, '-frames:v', '1', still]);
      return r.status === 0 && fs.existsSync(still) ? [still] : [];
    },

    unscheduleJob: async (d, jobId) => (await import('@/lib/reel-ai-drama/publish/schedule')).unscheduleDramaJob(d, jobId),
    perReelCapUsd: async () => (await import('@/lib/reel-ai-drama/requests')).dramaRunCostUsd(await db()),
  };
}
