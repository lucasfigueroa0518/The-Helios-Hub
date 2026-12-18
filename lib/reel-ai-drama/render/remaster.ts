/**
 * The shared steps of the Reel AI Drama remaster scripts (Lucas, 2026-12-17): scripts/reel_ai_drama_remaster.ts (a saved
 * project re-rendered), scripts/reel_ai_drama_remaster_video.ts (the stored picture kept, the energy layer drawn around it)
 * and scripts/reel_ai_drama_remaster_bare.ts (the same, for a reel whose project is gone). No model, never the database or
 * the bucket.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { HYPERFRAMES_ENV, EXPLAINERS_DIR } from '@/lib/explainers/render/workspace';
import { KIT_DIR } from '@/lib/reel-ai-drama/render/workspace';
import { hookModule, plainBlueprint } from '@/lib/reel-ai-drama/render/compile';
import { hookScore, planHook } from '@/explainers/reel-ai-drama/kit/hooks/plan.js';
import { cueAt } from '@/explainers/reel-ai-drama/kit/components/moves.js';
import { prepareSources, premix, duckEnvelope, layerFrame, TRACK } from '@/explainers/reel-ai-drama/kit/energy.mjs';
import { ENV_RATE } from '@/explainers/reel-ai-drama/kit/music.mjs';
import type { Blueprint, HookChoice } from '@/lib/reel-ai-drama/types';

export const SFX_DIR = path.join(EXPLAINERS_DIR, 'design', 'sfx');
export const RUNTIME_MODULES = path.join(process.cwd(), 'explainers', 'runtime', 'node_modules');
export const HF_BIN = path.join(RUNTIME_MODULES, '.bin', 'hyperframes');
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function run(cmd: string, args: string[], o: { cwd?: string } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...HYPERFRAMES_ENV }, ...o });
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(' ')} exited ${r.status}: ${(r.stderr || r.stdout || '').slice(-800)}`);
  return r;
}
export const durationOf = (f: string) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout.trim());

/** Whole-picture changes in a video (seconds), ffmpeg's scene score. */
export function sceneCuts(video: string, threshold = 0.3): number[] {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-vf', `select='gt(scene,${threshold})',showinfo`, '-an', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return [...String(r.stderr).matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
}

/** Every frame's scene score, as ffmpeg's metadata print (parse with bare.ts parseSceneScores). */
export function sceneScoreLog(video: string, out: string): string {
  spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-vf', `select='gte(scene,0)',metadata=print:key=lavfi.scene_score:file=${out}`, '-an', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
}

/** A mono 11025 Hz decode for the beat grid. */
export function decodeMono(file: string, rate = 11025): Float32Array | null {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0 || !r.stdout?.length) return null;
  const b = r.stdout as Buffer;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
}

const yearIn = (s?: string | null) => { const m = /\b(19|20)\d{2}\b/.exec(String(s ?? '')); return m ? Number(m[0]) : null; };

/**
 * Frame 1 of the project at `p` rendered from a HookChoice, as compile.ts writes a hook frame (its module and events), on
 * the frame's paced timing. `blueprint`: the frame's own (compile.ts passes the plan's); without one, a plain blueprint of
 * the hook's pictures. Returns the planner's reports.
 */
export function writeHookFrame(p: string, hook: HookChoice, { blueprint = null, log = () => {} }: { blueprint?: Blueprint | null; log?: (s: string) => void } = {}): string[] {
  const frames = path.join(p, 'assets', 'frames');
  const id = fs.readdirSync(frames).find((f) => /^0*1-.*\.js$/.test(f) && !f.endsWith('.energy.js'))?.replace(/\.js$/, '')
    ?? fs.readdirSync(path.join(p, 'assets', 'timing')).find((f) => /^0*1-.*\.json$/.test(f))?.replace(/\.json$/, '');
  if (!id) throw new Error('no frame 1 in the project');
  const timing = JSON.parse(fs.readFileSync(path.join(p, 'assets', 'timing', `${id}.json`), 'utf8')) as { duration: number; words: { text: string; start: number; end: number }[] };
  const inventory = JSON.parse(fs.readFileSync(path.join(p, 'assets', 'inventory.json'), 'utf8')) as { assets: { id: string; date_taken?: string | null; date_confidence?: string }[] };
  const media = Object.fromEntries(inventory.assets.map((a) => [a.id, a]));
  const years = Object.fromEntries(inventory.assets.flatMap((a) => { const y = a.date_confidence === 'unknown' ? null : yearIn(a.date_taken); return y === null ? [] : [[a.id, y]]; }));
  const plan1 = planHook(hook, { media, words: timing.words as never[], duration: timing.duration, cueAt, years });
  const reports = (plan1.reports ?? []) as string[];
  for (const r of reports) log(`hook: ${r}`);
  const board = fs.readFileSync(path.join(p, 'STORYBOARD.md'), 'utf8');
  const treatment = (/^##\s+Frame\s+1\b[\s\S]*?^-\s+treatment:\s*(\S+)/m.exec(board)?.[1] ?? 'photo').toLowerCase();
  const bp = blueprint ?? plainBlueprint({ asset_ids: hook.beats.map((b) => b.asset) });
  fs.mkdirSync(frames, { recursive: true });
  fs.writeFileSync(path.join(frames, `${id}.js`), hookModule({ treatment, hook, years: Object.fromEntries(hook.beats.flatMap((b) => (years[b.asset] != null ? [[b.asset, years[b.asset]]] : []))), frame: { treatment, blueprint: bp, known_names: [] } }));
  fs.writeFileSync(path.join(frames, `${id}.events.json`), `${JSON.stringify(hookScore(plan1), null, 1)}\n`);
  log(`hook: frame 1 (${id}) is the ${hook.id} hook`);
  return reports;
}

/**
 * The energy layer's sounds for a finished video: premixed in render time (energy.mjs), ducked SFX_DUCK_DB under every
 * word, then sped to the reel's speed. Writes <work>/energy-at-speed.wav and returns it.
 */
export function energySoundTrack({ work, sounds, speech, total, speed }: { work: string; sounds: { src: string; t: number; kind?: string }[]; speech: { start: number; end: number }[]; total: number; speed: number }): { wav: string; problems: string[] } {
  const sfxRoot = path.join(work, 'sfx-root');
  fs.mkdirSync(path.join(sfxRoot, 'assets', 'sfx'), { recursive: true });
  fs.rmSync(path.join(sfxRoot, 'assets', 'sfx-library'), { force: true });
  fs.symlinkSync(SFX_DIR, path.join(sfxRoot, 'assets', 'sfx-library'), 'dir');
  const { files, problems } = prepareSources(sfxRoot) as { files: Record<string, string>; problems: string[] };
  const mixed = premix(sfxRoot, sounds, files, total) as { ok: boolean; error?: string };
  if (!mixed.ok) throw new Error(`premix: ${mixed.error}`);
  const raw = path.join(sfxRoot, TRACK);
  const env = duckEnvelope({ speech, total, rate: ENV_RATE }) as Float32Array;
  const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', raw, '-ac', '2', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 }).stdout as Buffer;
  const x = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
  for (let i = 0; i < x.length; i++) {
    const t = Math.floor(i / 2) / 48000;
    x[i] *= env[Math.min(env.length - 1, Math.floor(t * ENV_RATE))] ?? 1;
  }
  const duckedRaw = path.join(work, 'energy.f32');
  fs.writeFileSync(duckedRaw, Buffer.from(x.buffer));
  const wav = path.join(work, 'energy-at-speed.wav');
  run('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', duckedRaw, '-af', `atempo=${speed}`, wav]);
  return { wav, problems };
}

/**
 * The energy layer drawn around a finished video (energy.js energyLayer in a HyperFrames page), so the whole frame
 * (picture and words as one) scales, nudges and takes the light. `clock`: render seconds; `scores`: planEnergy's frames.
 * Frame 1 and the close keep no layer. Renders <work>/page/renders/picture.mp4 and returns it.
 */
export function energyPicture({ work, stored, dur, clock, scores, speed }: { work: string; stored: string; dur: number; clock: { id: string; start: number; duration: number; fields?: unknown }[]; scores: Record<string, unknown>; speed: number }): string {
  const S = speed;
  const p = path.join(work, 'page');
  fs.rmSync(p, { recursive: true, force: true });
  fs.mkdirSync(path.join(p, 'assets'), { recursive: true });
  fs.copyFileSync(path.join(KIT_DIR, 'energy.js'), path.join(p, 'assets', 'energy.js'));
  fs.copyFileSync(stored, path.join(p, 'assets', 'source.mp4'));
  fs.symlinkSync(RUNTIME_MODULES, path.join(p, 'node_modules'), 'dir');
  // each layered frame's span in video seconds, with its score (frame-local render seconds)
  const segs = clock.map((f, i) => ({ id: f.id, start: r3(f.start / S), end: r3((f.start + f.duration) / S), from: f.start, S: layerFrame(f, i) ? scores[f.id] ?? null : null }));
  fs.writeFileSync(path.join(p, 'assets', 'segments.js'), `export default ${JSON.stringify(segs)};\n`);
  fs.writeFileSync(path.join(p, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=1080, height=1920" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#000}#root{position:relative;width:1080px;height:1920px;overflow:hidden;background:#000}.host{position:absolute;inset:0}</style>
</head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${r3(dur)}" data-width="1080" data-height="1920">
  <div id="host" class="host"><video id="v0" src="assets/source.mp4" data-start="0" data-duration="${r3(dur)}" data-track-index="0" muted playsinline style="position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover"></video></div>
  <script type="module">
    import { energyLayer } from './assets/energy.js';
    import SEGS from './assets/segments.js';
    const host = document.getElementById('host');
    // one layer per scored frame, all on the one host; only the frame playing draws
    const layers = SEGS.map((s) => (s.S ? energyLayer(host, s.S) : null));
    const overs = [...document.querySelectorAll('[data-energy]')];
    const speed = ${S};
    const draw = (t) => {
      const i = SEGS.findIndex((s) => t >= s.start && t < s.end);
      const k = i < 0 ? SEGS.length - 1 : i;
      overs.forEach((o) => { o.style.display = 'none'; });
      host.style.transform = '';
      const render = layers[k];
      if (!render) return;
      const li = layers.slice(0, k + 1).filter(Boolean).length - 1;
      overs[overs.length - 1 - li].style.display = '';
      render(t * speed - SEGS[k].from);
    };
    const clock = { t: 0 };
    const tl = gsap.timeline({ paused: true });
    tl.fromTo(clock, { t: 0 }, { t: ${r3(dur)}, duration: ${r3(dur)}, ease: 'none', onUpdate: () => draw(clock.t) }, 0);
    draw(0);
    window.__timelines = window.__timelines || {};
    window.__timelines['main'] = tl;
  </script>
</div></body></html>
`);
  fs.mkdirSync(path.join(p, 'renders'), { recursive: true });
  run(HF_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', 'renders/picture.mp4'], { cwd: p });
  return path.join(p, 'renders', 'picture.mp4');
}
