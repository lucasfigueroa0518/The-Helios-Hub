/**
 * Remaster a made Explainers reel from its project folder with the current system (Lucas, 2026-12-17):
 * no model, except what was already scored. It applies exactly what a new reel gets, nothing per reel:
 *
 *   - frame 2 (optional --frame2 <dir>): the definition scene rebuilt with the hook score (its
 *     02-define.js and 02-define.events.json), and the director's score (--score raw-score.json, the
 *     planner's raw output), resolved onto the frame's paced words;
 *   - the energy layer on every frame (layer.mjs: frame 2 from the director's score, every other frame
 *     from its own events and shots, spots from sync.mjs's motion measurement), its sounds mixed with
 *     the frames' (sound.mjs);
 *   - a full render, then the finish (finish.ts: the AI Lesson card cut out, the hook sound, -13 LUFS)
 *     and the reel speed (1.15x), as the worker stores it.
 *
 *   npx tsx --env-file=.env.local scripts/explainers_remaster.ts <saved project> --out <dir>
 *     [--frame2 <dir>] [--score raw-score.json] [--seq n] [--force]
 *
 * It refuses a folder that no longer makes the posted reel (remaster-source.ts: a folder marked
 * .not-the-posted-folder, or a frame drawing another ground than its storyboard row); --force remasters
 * it anyway.
 *
 * Writes <out>/project (the remastered project) and <out>/reel.mp4. Never touches the saved project,
 * the database or the bucket.
 */
import { BED_VOLUME } from '../explainers/world-kit/music.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { EXCLUDED_SKILL_FILES, EXPLAINERS_DIR, HYPERFRAMES_ENV, LINT_DIR, SKILL_OVERRIDES_DIR, VENDORED_SKILLS, WORLD_KIT_DIR, writeKitReference } from '@/lib/explainers/render/workspace';
import { finishExplainerVideo } from '@/lib/explainers/render/finish';
import { speedUpReel } from '@/lib/explainers/reel-speed';
import { remasterSourceProblems } from '@/lib/explainers/remaster-source';
import { resolveScore } from '../explainers/world-kit/hook-plan.mjs';
import { SFX_DIR } from '../explainers/design/sfx/library.mjs';

const ID = '02-define';
const RUNTIME = process.env.HOOK_RUNTIME ?? path.join(EXPLAINERS_DIR, 'runtime', 'node_modules');
const HF_BIN = path.join(RUNTIME, '.bin', 'hyperframes');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const copy = (from: string, to: string, filter?: (src: string) => boolean) => fs.cpSync(from, to, { recursive: true, dereference: true, filter: filter ?? (() => true) });
const step = (label: string, cmd: string, args: string[], cwd: string) => {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...HYPERFRAMES_ENV }, encoding: 'utf8', maxBuffer: 1 << 28 });
  const tail = (r.stdout || '').trim().slice(-400);
  console.log(`${label}: exit ${r.status} (${Math.round((Date.now() - t0) / 1000)}s)${r.status ? `\n${(r.stderr || '').slice(-800)}` : ''}${label === 'layer' || label === 'sound' ? `\n  ${tail.replace(/\n/g, ' ').slice(0, 400)}` : ''}`);
  if (r.status !== 0 && label !== 'sound') throw new Error(`${label} failed`);
};

(async () => {
  const saved = path.resolve(process.argv[2]!);
  const out = path.resolve(arg('--out')!);
  const p = path.join(out, 'project');
  fs.rmSync(p, { recursive: true, force: true });
  fs.mkdirSync(p, { recursive: true });

  // ── the project, with this checkout's kit and skills ───────────────────────────────────────
  const skip = new Set(['renders', 'snapshots', 'node_modules', '.claude', path.join('assets', 'sfx-library'), path.join('assets', 'kit'), path.join(LINT_DIR, 'world-kit')].map((d) => path.join(saved, d)));
  copy(saved, p, (src) => !skip.has(src) && fs.existsSync(src));
  copy(WORLD_KIT_DIR, path.join(p, 'assets', 'kit'));
  writeKitReference(path.join(p, 'assets', 'kit'));
  copy(WORLD_KIT_DIR, path.join(p, LINT_DIR, 'world-kit'));
  const skills = path.join(p, '.claude', 'skills');
  for (const name of VENDORED_SKILLS) copy(path.join(EXPLAINERS_DIR, 'hyperframes-skills', name), path.join(skills, name), (src) => !/\.test\.mjs$/.test(src));
  copy(SKILL_OVERRIDES_DIR, skills);
  for (const file of EXCLUDED_SKILL_FILES) fs.rmSync(path.join(skills, file), { force: true });
  fs.symlinkSync(RUNTIME, path.join(p, 'node_modules'), 'dir');
  fs.symlinkSync(SFX_DIR, path.join(p, 'assets', 'sfx-library'), 'dir');
  // only a folder that still makes the posted reel (checked against this checkout's kit, as it renders)
  const problems = await remasterSourceProblems(p);
  if (problems.length) {
    console.log(`not the posted reel:\n  ${problems.join('\n  ')}`);
    if (!process.argv.includes('--force')) throw new Error('refused: this folder does not make the posted reel (--force remasters it anyway)');
  }
  fs.rmSync(path.join(p, '.hyperframes', 'motion.json'), { force: true });
  // the music at today's bed level (music.mjs BED_VOLUME), whatever level the reel was made with
  const metaFile = path.join(p, 'audio_meta.json');
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  if (meta.bgm) { meta.bgm.volume = BED_VOLUME; fs.writeFileSync(metaFile, `${JSON.stringify(meta, null, 1)}\n`); }

  // ── frame 2: the rebuilt scene and the director's score ────────────────────────────────────
  const frames = path.join(p, 'assets', 'frames');
  const frame2 = arg('--frame2');
  if (frame2) for (const ext of ['js', 'events.json']) fs.copyFileSync(path.join(frame2, `${ID}.${ext}`), path.join(frames, `${ID}.${ext}`));
  if (arg('--score')) {
    const timing = JSON.parse(fs.readFileSync(path.join(p, 'assets', 'timing', `${ID}.json`), 'utf8')) as { duration: number; words: { text: string; start: number; end: number }[] };
    const { score, problems } = resolveScore(JSON.parse(fs.readFileSync(arg('--score')!, 'utf8')), { words: timing.words, dur: timing.duration });
    if (problems.length) console.log(`score problems (kept, as the job would after its fix round): ${problems.join(' | ')}`);
    fs.writeFileSync(path.join(frames, `${ID}.score.json`), JSON.stringify(score, null, 1));
  }

  // ── the layer, mounted and mixed; the index; a full render ─────────────────────────────────
  const kit = (f: string) => path.join('assets', 'kit', f);
  step('sync', process.execPath, [kit('sync.mjs')], p);
  step('layer', process.execPath, [kit('layer.mjs')], p);
  step('mount', process.execPath, [kit('mount.mjs')], p);
  step('sound', process.execPath, [kit('sound.mjs')], p);
  const scripts = path.join(p, '.claude', 'skills', 'faceless-explainer', 'scripts');
  step('assemble', process.execPath, [path.join(scripts, 'assemble-index.mjs'), '--storyboard', './STORYBOARD.md', '--hyperframes', '.'], p);
  step('transitions', process.execPath, [path.join(scripts, 'transitions.mjs'), 'inject', '--storyboard', './STORYBOARD.md', '--hyperframes', '.'], p);
  fs.mkdirSync(path.join(p, 'renders'), { recursive: true });
  step('render', HF_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', 'renders/video.mp4'], p);

  // ── the finish and the speed, as the worker stores the reel ────────────────────────────────
  const seq = arg('--seq') != null ? Number(arg('--seq')) : null;
  const fin = finishExplainerVideo(p, { seq });
  console.log(`finish: cut ${JSON.stringify(fin.cut)}, hook ${fin.hook}, mastered ${fin.mastered}${fin.warnings.length ? `, warnings: ${fin.warnings.join('; ')}` : ''}`);
  const fast = speedUpReel(path.join(p, 'renders', 'video.mp4'));
  fs.copyFileSync(fast, path.join(out, 'reel.mp4'));
  console.log(`done ${path.join(out, 'reel.mp4')}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
