/**
 * Remaster a made Reel AI Drama reel on its finished video (Lucas, 2026-12-17, after pilot 1 broke the body by running
 * old frames on today's kit): the stored picture is kept exactly as it is, as the Explainers video remaster does. No model.
 *
 *   1. the opening: frame 1 of a hook render (scripts/reel_ai_drama_remaster.ts --hook, today's hook system) replaces
 *      frame 1 of the stored reel, picture and sound, cut where the voice's frame 2 starts in both;
 *   2. the rest-of-reel energy layer (kit/energy.mjs planEnergy, kit/energy.js energyLayer) planned from the saved
 *      project's own clock, voice, music bed and acts, with the cuts measured in the stored video; drawn around the
 *      finished video, so the whole frame (picture and words as one) scales, nudges and takes the light, never wider than
 *      the frame; frame 1 and the close keep no layer, as in a new reel;
 *   3. the layer's sounds (premixed as energy.mjs does, ducked 9 dB under every word) mixed over the reel's own mix, so
 *      nothing it had is lost; then -13 LUFS. The bed's beat pump can't be applied to a finished mix and is left out.
 * The stored reel is already at reel speed (1.1×): render times are divided by it, nothing is sped again.
 *
 *   npx tsx scripts/reel_ai_drama_remaster_video.ts --project <saved project> --video <stored.mp4> --hook <remaster out dir> --out <dir>
 *
 * Writes <out>/reel.mp4 and <out>/work. Never touches the saved project, the database or the bucket.
 */
import fs from 'node:fs';
import path from 'node:path';

import { masterLoudness } from '@/lib/reels/loudness';
import { DRAMA_REEL_SPEED } from '@/lib/reel-ai-drama/reel-speed';
import { planEnergy, beatGrid, musicSections } from '@/explainers/reel-ai-drama/kit/energy.mjs';
import { frameClock, readCues, speechIntervals } from '@/explainers/reel-ai-drama/kit/sound.mjs';
import { decodeMono, durationOf, energyPicture, energySoundTrack, run, sceneCuts } from '@/lib/reel-ai-drama/render/remaster';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const readJson = <T,>(f: string, d: T): T => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) as T; } catch { return d; } };

(async () => {
  const saved = path.resolve(arg('--project') ?? '');
  const stored = path.resolve(arg('--video') ?? '');
  const hookDir = arg('--hook') ? path.resolve(arg('--hook')!) : null;
  const out = path.resolve(arg('--out') ?? '');
  if (!fs.existsSync(path.join(saved, 'STORYBOARD.md')) || !fs.existsSync(stored) || !arg('--out')) {
    console.error('usage: --project <saved project> --video <stored.mp4> [--hook <remaster out dir>] --out <dir>');
    process.exit(2);
  }
  const S = DRAMA_REEL_SPEED;
  const work = path.join(out, 'work');
  fs.mkdirSync(work, { recursive: true });
  const log = (m: string) => console.log(m);

  // ── the saved project's own clock (render seconds) and where it sits in the stored video ─────
  const clock = frameClock(saved) as { number: number; id: string; start: number; duration: number; fields?: unknown; words: unknown[] }[];
  const total = r3(clock.reduce((n, f) => n + f.duration, 0));
  const dur = durationOf(stored);
  log(`clock ${clock.length} frames, ${total}s render = ${r3(total / S)}s at speed; stored video ${r3(dur)}s`);
  const cutsStored = sceneCuts(stored);
  // the stored video's cuts, in render seconds, per frame (frame seconds) — the measured arrivals
  const cuts: Record<string, number[]> = {};
  for (const c of cutsStored) {
    const t = c * S;
    const f = [...clock].reverse().find((x) => t >= x.start - 1e-6);
    if (f) (cuts[f.id] ??= []).push(r3(t - f.start));
  }
  const near = clock.slice(1).map((f) => {
    const at = f.start / S;
    const d = Math.min(...cutsStored.map((c) => Math.abs(c - at)));
    return r3(d);
  });
  log(`frame starts vs nearest stored cut (s): ${near.join(' ')}`);

  // ── the plan: the layer as a new reel gets it, from the saved project's voice, bed and acts ──────
  const meta = readJson<{ voices?: unknown[]; bgm?: { path?: string; unpumped?: string } }>(path.join(saved, 'audio_meta.json'), {});
  const speech = speechIntervals(clock, meta.voices) as { start: number; end: number }[];
  const cues = readCues(saved, clock as Parameters<typeof readCues>[1]);
  const acts = readJson(path.join(saved, 'assets', 'acts.json'), null);
  let beats: number[] = [];
  const bed = meta.bgm?.unpumped ?? meta.bgm?.path;
  if (bed && fs.existsSync(path.join(saved, bed))) {
    const x = decodeMono(path.join(saved, bed));
    if (x) ({ beats } = beatGrid(x, 11025, musicSections(cues, total)));
  }
  const plan = planEnergy({ clock, cuts, beats, speech, cues, acts, total, speed: S }) as { sounds: { src: string; t: number; kind?: string }[]; frames: Record<string, unknown>; turns: number[]; reset: number | null; reveal: number | null };
  fs.writeFileSync(path.join(work, 'energy.json'), JSON.stringify({ total, beats: beats.length, ...plan }, null, 1));
  const kinds: Record<string, number> = {};
  for (const s of plan.sounds) kinds[s.kind ?? s.src] = (kinds[s.kind ?? s.src] ?? 0) + 1;
  log(`energy: ${plan.sounds.length} sounds ${JSON.stringify(kinds)}, turns ${JSON.stringify(plan.turns)}, reset ${plan.reset}, reveal ${plan.reveal}, ${Object.keys(plan.frames).length} frames with picture`);

  // ── the layer's sounds: premixed in render time, ducked under every word, then to reel speed ─────
  const { wav: layerWav, problems } = energySoundTrack({ work, sounds: plan.sounds, speech, total, speed: S });
  if (problems.length) log(`sources: ${problems.join('; ')}`);

  // ── the picture: the layer around the finished video ─────────────────────────────────────────
  log('render: the picture layer…');
  const picture = energyPicture({ work, stored, dur, clock, scores: plan.frames, speed: S });

  // ── the body: the layered picture with the stored mix and the layer's sounds ─────────────────
  const body = path.join(work, 'body.mp4');
  run('ffmpeg', ['-y', '-v', 'error', '-i', picture, '-i', stored, '-i', layerWav, '-filter_complex',
    '[1:a]aformat=sample_rates=48000:channel_layouts=stereo[s];[2:a]aformat=sample_rates=48000:channel_layouts=stereo[e];[s][e]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95[a]',
    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-shortest', body]);

  // ── the opening: frame 1 of the hook render, cut where frame 2 starts ──────────────────────
  let reel = path.join(out, 'reel.mp4');
  if (hookDir) {
    const hookClock = frameClock(path.join(hookDir, 'project')) as { start: number }[];
    const cutHook = r3((hookClock[1]?.start ?? 0) / S);
    const cutBody = r3((clock[1]?.start ?? 0) / S);
    log(`opening: hook render's frame 1 ends at ${cutHook}s, the stored reel's at ${cutBody}s`);
    const fade = 0.06;
    run('ffmpeg', ['-y', '-v', 'error', '-i', path.join(hookDir, 'reel.mp4'), '-i', body, '-filter_complex',
      `[0:v]trim=0:${cutHook},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v0];[1:v]trim=${cutBody},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v1];` +
      `[0:a]atrim=0:${r3(cutHook + fade)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[a0];[1:a]atrim=${r3(Math.max(0, cutBody - fade))},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[a1];` +
      `[v0][v1]concat=n=2:v=1:a=0[v];[a0][a1]acrossfade=d=${fade}:c1=tri:c2=tri[a]`,
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', reel]);
  } else fs.copyFileSync(body, reel);
  const mastered = masterLoudness(reel);
  log(`master: ${mastered}`);
  log(`done ${reel}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
