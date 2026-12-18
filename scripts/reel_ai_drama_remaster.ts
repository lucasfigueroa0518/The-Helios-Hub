/**
 * Remaster a made Reel AI Drama reel from its saved project folder with the current system (Lucas, 2026-12-17). No
 * model. It applies exactly what a new reel gets, nothing per reel:
 *
 *   - this checkout's kit (assets/kit) and SFX library under the saved frames, voice, music and storyboard;
 *   - frame 1 (optional --hook <hook.json>, a HookChoice): rendered by the hook system as compile.ts writes it (its
 *     module and events); without it, frame 1 stays as it was;
 *   - the rest-of-reel energy layer (kit/energy.mjs) inside the kit's assemble (pace, mount, measure, music kept,
 *     energy, sound, captions, index, transitions);
 *   - a full render, mastered to -13 LUFS (lib/reels/loudness.ts, as renderVideo does), then the reel speed (1.1×), as the
 *     worker stores it; plus the voice check (voice over bed, the hook lab's vcheck).
 *
 *   npx tsx scripts/reel_ai_drama_remaster.ts <saved project> --out <dir> [--hook hook.json] [--no-render]
 *
 * Writes <out>/project (the remastered project) and <out>/reel.mp4. Never touches the saved project, the database or
 * the bucket.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { HYPERFRAMES_ENV, HYPERFRAMES_BIN, RUNTIME_DIR, EXPLAINERS_DIR } from '@/lib/explainers/render/workspace';
import { speedUpReel } from '@/lib/explainers/reel-speed';
import { DRAMA_REEL_SPEED } from '@/lib/reel-ai-drama/reel-speed';
import { KIT_DIR } from '@/lib/reel-ai-drama/render/workspace';
import { localizeGsap } from '@/lib/reel-ai-drama/render/video';
import { masterLoudness, parseMeasured, measureArgs } from '@/lib/reels/loudness';
import { voiceOverBed } from '@/lib/reel-ai-drama/render/energy';
import { writeHookFrame } from '@/lib/reel-ai-drama/render/remaster';
import type { HookChoice } from '@/lib/reel-ai-drama/types';

const KIT_EXCLUDE = /(^|[\\/])(gallery\.(html|mjs)|maps|fonts)([\\/]|$)/;
const SFX_DIR = path.join(EXPLAINERS_DIR, 'design', 'sfx');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const log = (s: string) => console.log(s);

function step(label: string, cmd: string, args: string[], cwd: string, { quiet = false } = {}): string {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...HYPERFRAMES_ENV }, encoding: 'utf8', maxBuffer: 1 << 28 });
  log(`${label}: exit ${r.status} (${Math.round((Date.now() - t0) / 1000)}s)`);
  if (r.status !== 0 && !quiet) log((r.stderr || r.stdout || '').slice(-1200));
  return r.stdout ?? '';
}

/** Frame 1 rendered from a HookChoice, as compile.ts writes a hook frame (render/remaster.ts writeHookFrame). */
function writeHook(p: string, file: string): void {
  writeHookFrame(p, JSON.parse(fs.readFileSync(file, 'utf8')) as HookChoice, { log });
}

(async () => {
  const saved = path.resolve(process.argv[2] ?? '');
  const outArg = arg('--out');
  if (!fs.existsSync(path.join(saved, 'STORYBOARD.md')) || !outArg) throw new Error('usage: reel_ai_drama_remaster.ts <saved project> --out <dir> [--hook hook.json] [--no-render]');
  const out = path.resolve(outArg);
  const p = path.join(out, 'project');
  fs.rmSync(p, { recursive: true, force: true });
  fs.mkdirSync(p, { recursive: true });

  // ── the project, with this checkout's kit and library ─────────────────────────────────────────
  const skip = new Set(['renders', 'node_modules', 'capture', path.join('assets', 'kit'), path.join('assets', 'sfx-library')].map((d) => path.join(saved, d)));
  fs.cpSync(saved, p, { recursive: true, dereference: false, filter: (src) => !skip.has(src) });
  fs.cpSync(KIT_DIR, path.join(p, 'assets', 'kit'), { recursive: true, filter: (src) => !KIT_EXCLUDE.test(path.relative(KIT_DIR, src)) });
  fs.symlinkSync(path.join(RUNTIME_DIR, 'node_modules'), path.join(p, 'node_modules'), 'dir');
  fs.symlinkSync(SFX_DIR, path.join(p, 'assets', 'sfx-library'), 'dir');
  for (const f of fs.readdirSync(path.join(p, 'assets', 'frames'))) if (f.endsWith('.energy.js')) fs.rmSync(path.join(p, 'assets', 'frames', f));

  const hook = arg('--hook');
  if (hook) writeHook(p, path.resolve(hook));

  // ── the kit's assemble (energy included), then its checks ─────────────────────────────────────
  const kit = (f: string) => path.join('assets', 'kit', f);
  const asm = step('assemble', process.execPath, [kit('assemble.mjs')], p);
  try {
    const j = JSON.parse(asm.slice(asm.indexOf('{'))) as { ok: boolean; done: string[]; errors: string[]; warnings?: string[] };
    for (const d of j.done) log(`  ${d}`);
    for (const e of j.errors) log(`  error: ${e}`);
    for (const w of j.warnings ?? []) log(`  warning: ${w}`);
  } catch {
    log(asm.slice(-1500));
  }
  const energy = JSON.parse(fs.readFileSync(path.join(p, 'assets', 'energy.json'), 'utf8')) as { bpm: number; turns: number[]; reset: number; reveal: number; sources: unknown; sounds: { kind: string }[] };
  log(`energy: bpm ${energy.bpm}, turns ${JSON.stringify(energy.turns)}, reset ${energy.reset}, reveal ${energy.reveal}, sources ${JSON.stringify(energy.sources)}, ${energy.sounds.length} sounds`);
  for (const check of ['try', 'bounds', 'screen']) {
    const o = step(check, process.execPath, [kit(`${check}.mjs`), ...(check === 'try' ? [] : ['all'])], p, { quiet: true });
    const errs = (() => { try { return (JSON.parse(o.slice(o.indexOf('{'))) as { errors?: string[] }).errors ?? []; } catch { return []; } })();
    if (errs.length) log(`  ${check}: ${errs.length} problems, e.g. ${errs.slice(0, 3).join(' | ')}`);
  }
  const v = voiceOverBed(p);
  const say = (label: string, x: { median: number; worst10: number; worst: number; windows: number; ok: boolean; worstAt: string[] } | null) =>
    log(x ? `voice over bed, ${label}: median ${x.median} dB, worst 10% ${x.worst10} dB, worst ${x.worst} dB over ${x.windows} windows (${x.ok ? 'ok' : 'BELOW the floor'}); worst at ${x.worstAt.join(' ')}` : `voice over bed, ${label}: could not measure`);
  say('whole reel', v);
  say('frame 1', v?.hook ?? null);
  say('body', v?.body ?? null);
  if (process.argv.includes('--no-render')) return;

  // ── the render, the master and the speed, as the worker stores the reel ───────────────────────
  fs.mkdirSync(path.join(p, 'renders'), { recursive: true });
  localizeGsap(p);
  step('render', HYPERFRAMES_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', 'renders/video.mp4'], p);
  const video = path.join(p, 'renders', 'video.mp4');
  if (!fs.existsSync(video)) throw new Error('the render left no video');
  log(`master: ${masterLoudness(video) ? 'mastered' : 'NOT mastered'}`);
  const fast = speedUpReel(video, undefined, DRAMA_REEL_SPEED);
  fs.copyFileSync(fast, path.join(out, 'reel.mp4'));
  const m = spawnSync('ffmpeg', measureArgs(path.join(out, 'reel.mp4')), { encoding: 'utf8' });
  const got = parseMeasured(`${m.stderr}\n${m.stdout}`);
  log(`loudness of reel.mp4: ${got?.input_i ?? '?'} LUFS, true peak ${got?.input_tp ?? '?'} dBTP`);
  log(`done ${path.join(out, 'reel.mp4')}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
