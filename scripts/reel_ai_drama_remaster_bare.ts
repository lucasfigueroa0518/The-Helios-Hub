/**
 * Remaster a made Reel AI Drama reel whose render project is gone (Lucas, 2026-12-17), from its export alone
 * (.explainers-local/reel-ai-drama/bare/<job>/: stored.mp4, plan.json, inventory.json, media/, SCRIPT.md, words.json). The
 * "video mode" of scripts/reel_ai_drama_remaster_video.ts, with the frame clock rebuilt from the export. No model.
 *
 *   1. the frame clock (render/bare.ts bareClock): each frame from its first word (SCRIPT.md's words timed by Whisper's
 *      words.json), snapped to the cut nearest before it in the stored video's scene scores;
 *   2. frame 1: the hook (scripts/reel_ai_drama_pick_hook.ts --bare) rendered alone, as compile.ts writes a hook frame,
 *      on a one-frame project scaffolded as a new reel's (applyOverlay, writeProjectFiles, the kit's pace and assemble with
 *      captions, sound and the two-band duck under the voice), at 1× with the words ×1.1, then sped to 1.1×. Its voice
 *      track renders silent: what it adds is its picture, its captions and its own sounds;
 *   3. the body: the energy layer drawn around the stored picture and its sounds mixed over the stored mix, as
 *      remaster_video does, planned on the rebuilt clock. Acts and the designer's cues are gone: turns come from the plan's
 *      `music: change` frames, the reveal from `music: drop`; no music beat (no bed stem), so no beat thumps and no pump;
 *   4. one continuous audio track (the stored mix, the hook's sounds over frame 1, the layer's over the body), the
 *      picture spliced at frame 2's start, mastered to -13 LUFS; the voice check, contact sheets, a before/after and card.md.
 *
 *   npx tsx scripts/reel_ai_drama_remaster_bare.ts --bare <export dir> --hook hook.json --out <dir> [--no-render] [--reuse] [--hook-only]
 *
 * `--reuse` keeps the last run's frame-1 and picture-layer renders in <out>/work (only when the clock and hook are unchanged).
 *
 * Writes <out>/reel.mp4, <out>/card.md, <out>/before-after.mp4, <out>/sheet-open.jpg, <out>/sheet-join.jpg and <out>/work.
 * Never touches the export, the database or the bucket.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { EXPLAINERS_DIR, RUNTIME_DIR } from '@/lib/explainers/render/workspace';
import { speedUpReel } from '@/lib/explainers/reel-speed';
import { DRAMA_REEL_SPEED } from '@/lib/reel-ai-drama/reel-speed';
import { applyOverlay, buildFrameWith } from '@/lib/reel-ai-drama/render/workspace';
import { localizeGsap } from '@/lib/reel-ai-drama/render/video';
import { normalBlueprint } from '@/lib/reel-ai-drama/render/compile';
import { voiceOverBed, type VoiceStats } from '@/lib/reel-ai-drama/render/energy';
import { masterLoudness, measureArgs, parseMeasured } from '@/lib/reels/loudness';
import { spawnRunner } from '@/lib/reel-ai-drama/render/runner';
import { bareClock, cutsByFrame, parseSceneScores, presentInventory, renderClock, renderSpeech, scriptVoices, type BareFrame, type PlanFrameLike, type Word } from '@/lib/reel-ai-drama/render/bare';
import { durationOf, energyPicture, energySoundTrack, HF_BIN, run, sceneScoreLog, SFX_DIR, writeHookFrame } from '@/lib/reel-ai-drama/render/remaster';
import { writeProjectFiles } from '@/explainers/reel-ai-drama/kit/project-files.mjs';
import { planEnergy, soundCounts } from '@/explainers/reel-ai-drama/kit/energy.mjs';
import type { Blueprint, HookChoice, VisualsInventory } from '@/lib/reel-ai-drama/types';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const S = DRAMA_REEL_SPEED;
const card: string[] = [];
const log = (m: string) => console.log(m);

type PlanFrame = PlanFrameLike & { asset_ids?: string[]; blueprint?: Partial<Blueprint> | null; on_screen?: string | null };

/** The one-frame project frame 1 renders in, scaffolded as a new reel's (applyOverlay: kit, fonts, preset, captions skin). */
function scaffold(p: string, { bare, f1, voice, words, d1, inventory, makes }: { bare: string; f1: PlanFrame; voice: string; words: Word[]; d1: number; inventory: VisualsInventory; makes: unknown[] }): void {
  fs.rmSync(p, { recursive: true, force: true });
  fs.mkdirSync(path.join(p, 'assets', 'sfx'), { recursive: true });
  fs.cpSync(path.join(EXPLAINERS_DIR, 'hyperframes-skills', 'faceless-explainer', 'scripts'), path.join(p, '.claude', 'skills', 'faceless-explainer', 'scripts'), { recursive: true, filter: (s) => !/\.test\.mjs$/.test(s) });
  fs.writeFileSync(path.join(p, 'hyperframes.json'), `${JSON.stringify({ $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', registry: 'https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry', paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: true } }, null, 2)}\n`);
  fs.writeFileSync(path.join(p, 'package.json'), `${JSON.stringify({ name: 'project', private: true, type: 'module' }, null, 2)}\n`);
  fs.writeFileSync(path.join(p, 'meta.json'), `${JSON.stringify({ id: 'project', name: 'project' }, null, 2)}\n`);
  fs.symlinkSync(path.join(RUNTIME_DIR, 'node_modules'), path.join(p, 'node_modules'), 'dir');
  fs.symlinkSync(SFX_DIR, path.join(p, 'assets', 'sfx-library'), 'dir');
  applyOverlay(p, { buildFrame: buildFrameWith(spawnRunner) });
  // SCRIPT.md, STORYBOARD.md, media, inventory, lines from the plan's frame 1 alone (its whole voice on its first line)
  const line = f1.line_ids?.[0] ?? 'L1';
  const draft = { title: fs.readFileSync(path.join(bare, 'title.txt'), 'utf8').trim(), engine: '', close_question: null, rungs: [{ id: 'R1', purpose: '', lines: [{ id: line, text: voice, on_screen: null, pause_after: 0, fact_ids: [] }] }] };
  const wrote = writeProjectFiles(p, { draft, plan: { frames: [{ ...f1, n: 1, line_ids: [line] }], makes }, inventory, mediaRoot: bare as never }) as { problems: string[] };
  for (const pr of wrote.problems) log(`project: ${pr}`);
  // frame 1 only (the writer adds a close) and no hold after the voice: the frame is exactly the stored frame 1's length
  const board = fs.readFileSync(path.join(p, 'STORYBOARD.md'), 'utf8');
  fs.writeFileSync(path.join(p, 'STORYBOARD.md'), board.replace(/\n## Frame 2\b[\s\S]*$/, '\n').replace(/^(- duration: .*)$/m, '$1\n- hold: 0s'));
  // the voice: the stored frame 1's own audio at 1×, its words ×speed
  const wav = path.join(p, 'assets', 'voice', '01.wav');
  fs.mkdirSync(path.dirname(wav), { recursive: true });
  run('ffmpeg', ['-y', '-v', 'error', '-t', String(r3(d1 / S)), '-i', path.join(bare, 'stored.mp4'), '-vn', '-af', `atempo=${r3(1 / S)},apad=whole_dur=${d1},atrim=0:${d1}`, '-ar', '48000', '-ac', '2', wav]);
  fs.writeFileSync(path.join(p, 'audio_meta.json'), `${JSON.stringify({ bgm: null, bgm_pending: false, voices: [{ frame: 1, path: 'assets/voice/01.wav', duration_s: d1, words: words.map((w, i) => ({ id: `w${i}`, ...w })) }], sfx: [] }, null, 1)}\n`);
}

/** A frame-accurate contact sheet of [from, to] (decoded from the start: no input seeking), left to right, row by row. */
function sheet(video: string, from: number, to: number, fps: number, cols: number, out: string): void {
  const n = Math.ceil((to - from) * fps);
  const rows = Math.ceil(n / cols);
  run('ffmpeg', ['-y', '-v', 'error', '-i', video, '-vf', `trim=${from}:${to},setpts=PTS-STARTPTS,fps=${fps},scale=216:384,tile=${cols}x${rows}`, '-frames:v', '1', out]);
}

const say = (x: VoiceStats | null | undefined) => (x ? `median ${x.median} dB, worst 10% ${x.worst10} dB, worst ${x.worst} dB over ${x.windows} windows (${x.ok ? 'ok' : 'BELOW the floor'})` : 'could not measure');

(async () => {
  const bare = path.resolve(arg('--bare') ?? '');
  const hookFile = arg('--hook') ? path.resolve(arg('--hook')!) : null;
  const outArg = arg('--out');
  if (!fs.existsSync(path.join(bare, 'stored.mp4')) || !fs.existsSync(path.join(bare, 'words.json')) || !hookFile || !outArg) {
    console.error('usage: reel_ai_drama_remaster_bare.ts --bare <export dir> --hook hook.json --out <dir> [--no-render]');
    process.exit(2);
  }
  const out = path.resolve(outArg);
  const work = path.join(out, 'work');
  fs.mkdirSync(work, { recursive: true });
  const stored = path.join(bare, 'stored.mp4');
  const job = path.basename(bare);
  const plan = JSON.parse(fs.readFileSync(path.join(bare, 'plan.json'), 'utf8')) as { frames: PlanFrame[]; makes?: unknown[]; hook?: HookChoice | null };
  const heard = (JSON.parse(fs.readFileSync(path.join(bare, 'words.json'), 'utf8')) as { words: Word[] }).words;
  const voices = scriptVoices(fs.readFileSync(path.join(bare, 'SCRIPT.md'), 'utf8'));
  const inventory = presentInventory(JSON.parse(fs.readFileSync(path.join(bare, 'inventory.json'), 'utf8')) as VisualsInventory, fs.readdirSync(path.join(bare, 'media')));
  const hook = JSON.parse(fs.readFileSync(hookFile, 'utf8')) as HookChoice;
  const dur = durationOf(stored);
  card.push(`# Remaster (video only, from the export): ${fs.readFileSync(path.join(bare, 'title.txt'), 'utf8').trim()}`, '', `Job ${job}. Stored reel ${r3(dur)} s at ${S}×. ${inventory.assets.length} pictures back in media/.`, '');

  // ── 1. the frame clock ───────────────────────────────────────────────────────────────────────
  const scores = parseSceneScores(sceneScoreLog(stored, path.join(work, 'scene-scores.txt')));
  const { frames, problems } = bareClock({ frames: plan.frames, voices, heard, scores, duration: dur });
  fs.writeFileSync(path.join(work, 'clock.json'), JSON.stringify(frames, null, 1));
  log(`clock: ${frames.map((f) => `${f.n}@${f.start}${f.cut == null ? '?' : ''}`).join(' ')}`);
  for (const pr of problems) log(`clock: ${pr}`);
  card.push('## Frame clock', '', `${frames.length} of ${plan.frames.length} frames placed, ${frames.filter((f) => f.cut != null).length} on a measured cut.`, '', '| frame | name | start (s) | on a cut |', '|---|---|---|---|', ...frames.map((f) => `| ${f.n} | ${f.name} | ${f.start} | ${f.cut == null ? 'no' : 'yes'} |`), '', ...(problems.length ? ['Could not place:', ...problems.map((p) => `- ${p}`), ''] : []));
  const f2 = frames[1];
  if (!f2) throw new Error('the clock found no frame 2');
  const cut = f2.start;
  const d1 = r3(cut * S);
  const rclock = renderClock(frames, S);
  const words1 = rclock[0]!.words;
  log(`frame 1: ${r3(cut)} s stored = ${d1} s render; words ${words1.map((w) => `${w.text}@${w.start}`).join(' ')}`);

  // ── 2. frame 1: the hook alone, as a new reel renders it ──────────────────────────────────────
  const f1 = [...plan.frames].sort((a, b) => Number(a.n) - Number(b.n))[0]!;
  const hp = path.join(work, 'hook', 'project');
  // --reuse: keep the last run's two renders (frame 1, the picture layer) when they exist; everything else is redone
  const reuse = process.argv.includes('--reuse');
  const prevHook = path.join(work, 'hook-render.prev.mp4');
  if (reuse && fs.existsSync(path.join(hp, 'renders', 'video.mp4'))) fs.renameSync(path.join(hp, 'renders', 'video.mp4'), prevHook);
  scaffold(hp, { bare, f1, voice: voices.get(Number(f1.n)) ?? '', words: words1, d1, inventory, makes: plan.makes ?? [] });
  const paced = spawnSync(process.execPath, [path.join('assets', 'kit', 'pace.mjs')], { cwd: hp, encoding: 'utf8' });
  if (paced.status !== 0) throw new Error(`pace: ${(paced.stderr || paced.stdout).slice(-600)}`);
  const present = new Set(inventory.assets.map((a) => a.id));
  const own = normalBlueprint(f1.blueprint ?? null);
  const blueprint = own && own.pieces.every((pc) => !pc.asset || present.has(pc.asset)) ? own : null;
  const reports = writeHookFrame(hp, hook, { blueprint, log });
  const asm = spawnSync(process.execPath, [path.join('assets', 'kit', 'assemble.mjs'), '--no-music'], { cwd: hp, encoding: 'utf8', maxBuffer: 1 << 26 });
  const assembled = (() => { try { return JSON.parse(asm.stdout.slice(asm.stdout.indexOf('{'))) as { ok: boolean; done: string[]; errors: string[]; warnings?: string[] }; } catch { return null; } })();
  if (!assembled) throw new Error(`assemble: ${(asm.stderr || asm.stdout).slice(-800)}`);
  for (const d of assembled.done) log(`  ${d}`);
  for (const e of assembled.errors) log(`  error: ${e}`);
  for (const w of assembled.warnings ?? []) log(`  warning: ${w}`);
  const timingFile = fs.readdirSync(path.join(hp, 'assets', 'timing')).find((f) => /^01-.*\.json$/.test(f))!;
  const timing = JSON.parse(fs.readFileSync(path.join(hp, 'assets', 'timing', timingFile), 'utf8')) as { duration: number; words: Word[] };
  const moved = timing.words.length !== words1.length || timing.words.some((w, i) => Math.abs(w.start - words1[i]!.start) > 0.02);
  if (Math.abs(timing.duration - d1) > 0.02 || moved) throw new Error(`pace changed frame 1 (${timing.duration} s vs ${d1} s${moved ? ', words moved' : ''})`);
  const meta = JSON.parse(fs.readFileSync(path.join(hp, 'audio_meta.json'), 'utf8')) as { sfx?: { role?: string; file: string; unducked?: string }[] };
  const hookSounds = (meta.sfx ?? []).map((s) => `${s.role ?? 'sfx'} ${path.basename(s.file)}`);
  const events = JSON.parse(fs.readFileSync(path.join(hp, 'assets', 'frames', `${timingFile.replace(/\.json$/, '')}.events.json`), 'utf8')) as unknown[];
  log(`hook: ${events.length} sound events planned; tracks ${hookSounds.join(', ')}`);
  card.push('## Frame 1', '', `The ${hook.id} hook (${hook.beats.map((b) => `${b.asset} on “${b.on}”`).join(', ')}; charged “${hook.charged}”), replacing the old ${plan.hook?.id ?? 'frame 1'}. Rendered alone at 1× on the stored frame 1's words ×${S} (${d1} s), then sped to ${S}×; captions are today's caption skin, built from the script's words. ${blueprint ? 'Its own blueprint from the plan behind it.' : 'A plain blueprint of the hook\'s pictures behind it (the plan\'s names a picture that is gone).'}`, '', `Sound: the stored frame 1's own audio (voice, music, its old sounds) runs on underneath, so the music carries into frame 2; the hook's ${events.length} planned sound events (every one placed, from the hook system's own sound bank, as in a new reel) are mixed over it, ducked two-band under the words (energy.mjs duckMix).`, '', ...(reports.length ? ['Hook planner notes:', ...reports.map((r) => `- ${r}`), ''] : []), ...(assembled.errors.length ? ['Assemble errors:', ...assembled.errors.map((e) => `- ${e}`), ''] : []));
  if (process.argv.includes('--no-render')) { fs.writeFileSync(path.join(out, 'card.md'), `${card.join('\n')}\n`); return; }
  // the voice track renders silent: its sound is the stored reel's own, mixed below
  const wav = path.join(hp, 'assets', 'voice', '01.wav');
  run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${d1}`, `${wav}.silent.wav`]);
  fs.renameSync(`${wav}.silent.wav`, wav);
  fs.mkdirSync(path.join(hp, 'renders'), { recursive: true });
  localizeGsap(hp);
  if (reuse && fs.existsSync(prevHook)) fs.renameSync(prevHook, path.join(hp, 'renders', 'video.mp4'));
  else {
    log('render: frame 1…');
    run(HF_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', 'renders/video.mp4'], { cwd: hp });
  }
  const hookFast = speedUpReel(path.join(hp, 'renders', 'video.mp4'), undefined, S);
  // --hook-only: a preview of the opening alone (frame 1 and the first 1.5 s of the stored frame 2), its own audio over the
  // stored mix, no body layer and no master. For judging a hook quickly; never a reel to ship.
  if (process.argv.includes('--hook-only')) {
    const preview = path.join(out, 'hook.mp4');
    const tail = cut + 1.5;
    run('ffmpeg', ['-y', '-v', 'error', '-i', hookFast, '-i', stored, '-filter_complex',
      `[0:v]trim=0:${r3(cut)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v0];[1:v]trim=${r3(cut)}:${r3(tail)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v1];[v0][v1]concat=n=2:v=1:a=0[v];` +
      `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${r3(cut)},apad[h];[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${r3(tail)}[s];[s][h]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95[a]`,
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-c:a', 'aac', '-b:a', '192k', preview]);
    log(`hook preview: ${preview}`);
    fs.writeFileSync(path.join(out, 'card.md'), `${card.join('\n')}\n`);
    return;
  }

  // ── 3. the body: the energy layer around the stored picture ────────────────────────────────────
  const total = r3(rclock.reduce((n, f) => n + f.duration, 0));
  const speech = renderSpeech(rclock);
  const cuts = cutsByFrame(rclock, scores.filter((x) => x.s > 0.3).map((x) => x.t), S);
  const energy = planEnergy({ clock: rclock, cuts, beats: [], speech, cues: null, acts: null, total, speed: S }) as { sounds: { src: string; t: number; kind?: string }[]; frames: Record<string, unknown>; turns: number[]; reset: number | null; reveal: number | null; sources: unknown };
  fs.writeFileSync(path.join(work, 'energy.json'), JSON.stringify({ total, ...energy }, null, 1));
  const counts = soundCounts(energy.sounds) as Record<string, number>;
  log(`energy: ${energy.sounds.length} sounds ${JSON.stringify(counts)}, turns ${JSON.stringify(energy.turns)}, reset ${energy.reset}, reveal ${energy.reveal}`);
  const { wav: layerWav, problems: srcProblems } = energySoundTrack({ work, sounds: energy.sounds, speech, total, speed: S });
  for (const pr of srcProblems) log(`sources: ${pr}`);
  const lastPicture = path.join(work, 'page', 'renders', 'picture.mp4');
  const picture = reuse && fs.existsSync(lastPicture) ? lastPicture : (log('render: the picture layer…'), energyPicture({ work, stored, dur, clock: rclock, scores: energy.frames, speed: S }));
  const turnFrom = plan.frames.some((f) => String(f.music ?? '').startsWith('change')) ? 'the plan\'s `music: change` frames' : 'nothing (no `music: change` frame in the plan)';
  card.push('## The body', '', `The stored picture untouched, the energy layer drawn around it on ${Object.keys(energy.frames).length} frames (not frame 1, not the close). ${energy.sounds.length} layer sounds (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}), premixed, ducked 9 dB under every word and mixed over the stored mix.`, '', `Turns ${JSON.stringify(energy.turns.map((t) => r3(t / S)))} s (from ${turnFrom}); reset ${energy.reset == null ? 'none' : `${r3(energy.reset / S)} s`}; reveal ${energy.reveal == null ? 'none' : `${r3(energy.reveal / S)} s`}.`, '', 'Left out, honestly: the writer\'s acts (not in the export; turns come from the plan\'s music marks instead), the sound designer\'s cues (no sound_cues.json: no designed-hit check, no quiet windows), and the music beat (the bed is mixed into the stored audio): no beat thumps and no beat pump.', '', ...(srcProblems.length ? ['Sound sources:', ...srcProblems.map((p) => `- ${p}`), ''] : []));

  // ── 4. splice, one audio track, master ─────────────────────────────────────────────────────────
  const reel = path.join(out, 'reel.mp4');
  const fade = 0.04;
  run('ffmpeg', ['-y', '-v', 'error', '-i', hookFast, '-i', picture, '-i', stored, '-i', layerWav, '-filter_complex',
    `[0:v]trim=0:${r3(cut)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v0];[1:v]trim=${r3(cut)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v1];[v0][v1]concat=n=2:v=1:a=0[v];` +
    `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${r3(cut)},afade=t=out:st=${r3(cut - fade)}:d=${fade},apad[h];` +
    '[2:a]aformat=sample_rates=48000:channel_layouts=stereo[s];[3:a]aformat=sample_rates=48000:channel_layouts=stereo[e];' +
    '[s][h][e]amix=inputs=3:normalize=0:duration=first,alimiter=limit=0.95[a]',
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', reel]);
  log(`master: ${masterLoudness(reel)}`);
  const m = spawnSync('ffmpeg', measureArgs(reel), { encoding: 'utf8' });
  const lufs = parseMeasured(`${m.stderr}\n${m.stdout}`);
  log(`loudness of reel.mp4: ${lufs?.input_i ?? '?'} LUFS, true peak ${lufs?.input_tp ?? '?'} dBTP`);

  // ── the voice check: the stored mix in the word windows over what this adds ───────────────────
  const vc = path.join(work, 'vcheck');
  fs.rmSync(vc, { recursive: true, force: true });
  fs.mkdirSync(vc, { recursive: true });
  // the stored mix, silent outside the word windows (±30 ms)
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', stored, '-vn', '-ac', '2', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 }).stdout as Buffer;
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const on = new Uint8Array(Math.ceil(x.length / 2));
  for (const w of heard) for (let i = Math.max(0, Math.floor((w.start - 0.03) * 48000)); i < Math.min(on.length, Math.ceil((w.end + 0.03) * 48000)); i++) on[i] = 1;
  for (let i = 0; i < x.length; i++) if (!on[i >> 1]) x[i] = 0;
  fs.writeFileSync(path.join(vc, 'voice.f32'), Buffer.from(x.buffer));
  run('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', path.join(vc, 'voice.f32'), path.join(vc, 'voice.wav')]);
  run('ffmpeg', ['-y', '-v', 'error', '-i', hookFast, '-i', layerWav, '-filter_complex', `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${r3(cut)},apad[h];[1:a]aformat=sample_rates=48000:channel_layouts=stereo[e];[e][h]amix=inputs=2:normalize=0:duration=first[a]`, '-map', '[a]', path.join(vc, 'added.wav')]);
  fs.writeFileSync(path.join(vc, 'STORYBOARD.md'), frames.map((f: BareFrame) => `## Frame ${f.n} — ${f.name}\n\n- duration: ${r3(f.end - f.start)}s\n- treatment: ${f.treatment}\n`).join('\n'));
  fs.writeFileSync(path.join(vc, 'audio_meta.json'), JSON.stringify({ bgm: null, voices: [{ frame: 1, path: 'voice.wav' }], sfx: [{ frame: 1, file: 'added.wav', volume: 1 }] }));
  const v = voiceOverBed(vc);
  log(`voice over the added sounds, frame 1: ${say(v?.hook)}`);
  log(`voice over the added sounds, body: ${say(v?.body)}`);
  card.push('## Checks', '', `Loudness: ${lufs?.input_i ?? '?'} LUFS integrated, true peak ${lufs?.input_tp ?? '?'} dBTP (target -13).`, '', 'Voice over what this adds (voiceOverBed and its floor: median ≥ 20 dB, worst 10% ≥ 12 dB). The export has no voice stem, so "voice" is the stored mix inside the word windows and "bed" is only the added sound (the hook\'s, the layer\'s), counted over the 0.1 s windows where something was added; the stored reel\'s own music and old sounds are not in the bed:', '', `- frame 1: ${say(v?.hook)}${v?.hook ? `; worst at ${v.hook.worstAt.join(' ')}` : ''}`, `- body: ${say(v?.body)}${v?.body ? `; worst at ${v.body.worstAt.join(' ')}` : ''}`, '');

  // ── contact sheets, before/after, card ────────────────────────────────────────────────────────
  sheet(reel, 0, 8, 5, 8, path.join(out, 'sheet-open.jpg'));
  sheet(reel, Math.max(0, cut - 1), cut + 1, 15, 10, path.join(out, 'sheet-join.jpg'));
  run('ffmpeg', ['-y', '-v', 'error', '-i', stored, '-i', reel, '-filter_complex', '[0:v]scale=540:960,setsar=1[a];[1:v]scale=540:960,setsar=1[b];[a][b]hstack=inputs=2[v];[0:a][1:a]amerge=inputs=2,pan=stereo|c0=c0|c1=c2[au]', '-map', '[v]', '-map', '[au]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', '-shortest', path.join(out, 'before-after.mp4')]);
  card.push('## Files', '', '- reel.mp4: the remaster', '- before-after.mp4: stored (left, left ear) and remaster (right, right ear)', `- sheet-open.jpg: 0–8 s at 5 fps; sheet-join.jpg: ${r3(Math.max(0, cut - 1))}–${r3(cut + 1)} s at 15 fps (the splice at ${r3(cut)} s)`, '');
  fs.writeFileSync(path.join(out, 'card.md'), `${card.join('\n')}\n`);
  log(`done ${reel}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
