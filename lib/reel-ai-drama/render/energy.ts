/**
 * The rest-of-reel energy layer's TypeScript glue (the layer itself: explainers/reel-ai-drama/kit/energy.mjs + energy.js).
 *
 *   writeActs     the frame ↔ rung map the layer's act turns and reveal come from (assets/acts.json), written from the
 *                 draft when the sound designer runs, so the project records it.
 *   voiceOverBed  the voice check (the hook lab's vcheck): in 0.1 s windows where the voice speaks, how many dB the voice
 *                 band (300 Hz–5 kHz) sits above everything else, mixed from audio_meta.json as the render mixes it.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { peakRungId, type WriterDraft } from '@/lib/reel-ai-drama/types';
import { frameSpans } from '@/lib/reel-ai-drama/render/video';

export const ACTS_FILE = path.join('assets', 'acts.json');

export type Acts = { rungs: { id: string; frame: number }[]; peak_frame: number | null; landing_frame: number | null };

type ClockLike = { number: number; fields: Record<string, string | undefined> };

/** Each rung's first frame (by the frames' `lines:`), the peak's and the landing's. Pure. */
export function actsOf(draft: Pick<WriterDraft, 'rungs' | 'peak_rung_id' | 'turn_rung_id' | 'landing_rung_id'>, clock: readonly ClockLike[]): Acts {
  const linesOf = (f: ClockLike) => String(f.fields.lines ?? '').split(/[,\s]+/).filter(Boolean);
  const firstFrame = (ids: Set<string>) => clock.find((f) => linesOf(f).some((l) => ids.has(l)))?.number ?? null;
  const rungs: Acts['rungs'] = [];
  for (const r of draft.rungs ?? []) {
    const frame = firstFrame(new Set(r.lines.map((l) => l.id)));
    if (frame != null && !rungs.some((x) => x.frame === frame)) rungs.push({ id: r.id, frame });
  }
  rungs.sort((a, b) => a.frame - b.frame);
  const frameOf = (id: string) => rungs.find((r) => r.id === id)?.frame ?? null;
  return { rungs, peak_frame: frameOf(peakRungId(draft)), landing_frame: frameOf(draft.landing_rung_id) };
}

/** Write assets/acts.json. Never throws: the layer falls back to the music cues without it. */
export function writeActs(projectDir: string, draft: WriterDraft, clock: readonly ClockLike[]): void {
  try {
    fs.writeFileSync(path.join(projectDir, ACTS_FILE), `${JSON.stringify(actsOf(draft, clock), null, 1)}\n`);
  } catch {
    // the layer reads the music cues instead
  }
}

/** The lab's floor for a clear voice: the median window and the worst 10%. */
export const VOICE_OVER_BED = { median: 20, worst10: 12 } as const;

type Meta = {
  bgm?: { path: string; volume?: number } | null;
  voices?: { frame: number; path: string; lead_s?: number }[];
  sfx?: { frame: number; file: string; offset_s?: number; volume?: number }[];
};

/** RMS (dB) of the voice band per 0.1 s of a file. */
function bandRms(file: string): number[] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=300,highpass=f=300,highpass=f=300,lowpass=f=5000,asetnsamples=4800,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return String(r.stdout ?? '').split('\n').filter((l) => l.includes('RMS_level')).map((l) => parseFloat(l.split('=')[1]));
}

/** Mix inputs ({ file, at, volume }) into one 48 kHz stereo wav of `total` seconds. */
function mixStem(inputs: { file: string; at: number; volume: number }[], total: number, out: string): boolean {
  if (!inputs.length) {
    return spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${total}`, out]).status === 0;
  }
  const parts = inputs.map((x, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${x.volume},adelay=${Math.max(0, Math.round(x.at * 1000))}:all=1[a${i}]`);
  parts.push(`${inputs.map((_, i) => `[a${i}]`).join('')}amix=inputs=${inputs.length}:normalize=0:duration=longest,apad=whole_dur=${total},atrim=0:${total}[out]`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs.flatMap((x) => ['-i', x.file]), '-filter_complex', parts.join(';'), '-map', '[out]', out], { encoding: 'utf8' });
  return r.status === 0;
}

export type VoiceStats = { windows: number; median: number; worst10: number; worst: number; ok: boolean; worstAt: string[] };
/** The whole reel, and its two parts: frame 1 (the hook) and the body after it. */
export type VoiceCheck = VoiceStats & { hook: VoiceStats | null; body: VoiceStats | null };

/** The stats of the speech windows ({ t, d }). Pure. */
export function voiceStats(rows: { t: number; d: number }[]): VoiceStats | null {
  if (!rows.length) return null;
  const d = rows.map((r) => r.d).sort((a, c) => a - c);
  const q = (p: number) => Math.round(d[Math.floor(p * (d.length - 1))] * 10) / 10;
  const median = q(0.5);
  const worst10 = q(0.1);
  return {
    windows: d.length, median, worst10, worst: q(0),
    ok: median >= VOICE_OVER_BED.median && worst10 >= VOICE_OVER_BED.worst10,
    worstAt: [...rows].sort((a, c) => a.d - c.d).slice(0, 5).map((r) => `${r.t.toFixed(1)}s:${r.d.toFixed(1)}`),
  };
}

/** Voice over bed, from the project's audio_meta.json and STORYBOARD.md (the render's mix, before mastering). */
export function voiceOverBed(projectDir: string, { tmp = path.join(projectDir, 'renders') }: { tmp?: string } = {}): VoiceCheck | null {
  const meta = JSON.parse(fs.readFileSync(path.join(projectDir, 'audio_meta.json'), 'utf8')) as Meta;
  const spans = frameSpans(fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8'));
  const total = spans.at(-1)?.end ?? 0;
  const startOf = (n: number) => spans.find((s) => s.number === Number(n))?.start ?? 0;
  const abs = (f: string) => path.join(projectDir, f);
  const voice = (meta.voices ?? []).filter((v) => fs.existsSync(abs(v.path))).map((v) => ({ file: abs(v.path), at: startOf(v.frame) + (v.lead_s ?? 0), volume: 1 }));
  const bed = [
    ...(meta.bgm?.path && fs.existsSync(abs(meta.bgm.path)) ? [{ file: abs(meta.bgm.path), at: 0, volume: meta.bgm.volume ?? 0.31 }] : []),
    ...(meta.sfx ?? []).filter((s) => fs.existsSync(abs(s.file))).map((s) => ({ file: abs(s.file), at: startOf(s.frame) + (s.offset_s ?? 0), volume: s.volume ?? 1 })),
  ];
  fs.mkdirSync(tmp, { recursive: true });
  const vf = path.join(tmp, 'vcheck.voice.wav');
  const bf = path.join(tmp, 'vcheck.bed.wav');
  if (!mixStem(voice, total, vf) || !mixStem(bed, total, bf)) return null;
  const v = bandRms(vf);
  const b = bandRms(bf);
  fs.rmSync(vf, { force: true });
  fs.rmSync(bf, { force: true });
  const rows = v.map((x, i) => ({ t: i / 10, d: x - b[i], x })).filter((r) => r.x > -32 && Number.isFinite(r.d));
  const all = voiceStats(rows);
  if (!all) return null;
  const hookEnd = spans[0]?.end ?? 0;
  return { ...all, hook: voiceStats(rows.filter((r) => r.t < hookEnd)), body: voiceStats(rows.filter((r) => r.t >= hookEnd)) };
}
