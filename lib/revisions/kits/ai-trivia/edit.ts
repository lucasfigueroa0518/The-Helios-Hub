/**
 * AI Trivia's per-post edit layer (G4): what a revision may set on top of the trivia renderer's fixed clips, and the
 * ffmpeg pass that applies it to each rendered clip. The renderer (lib/stories/trivia/render) still draws both clips
 * with its own checks (fit, seam, the fixed show sound, delivery); this pass then
 *   - mixes the sound: the show sound at its level, a music bed from the sound library, sound effects at moments;
 *   - trims: the question clip may start later and the answer clip end sooner, so the seam (the question's last
 *     frame is the answer's first) always holds;
 *   - lays a custom design layer (the `design` tool's PNG) over a span of a clip.
 *
 * Times are on the show's one clock (ms): the question clip is 0–10,000, the answer clip 10,000–15,000.
 */
export const Q_MS = 10_000;
export const A_MS = 5_000;
export const SHOW_MS = Q_MS + A_MS;
/** The answer clip keeps at least the reveal and the answer line (the hit at +0.5 s, the line in by +0.95 s). */
export const MIN_ANSWER_MS = 1_500;
/** The question clip keeps at least the last three seconds (the 3-2-1 beeps). */
export const MIN_QUESTION_MS = 3_000;

export type Sfx = { id: string; file: string; at_ms: number; db: number };
export type TriviaEdit = {
  /** The show sound's level (0 = as made; -60 mutes it). */
  show_db?: number;
  music?: { id: string; file: string; start_ms: number; db: number } | null;
  sfx?: Sfx[];
  /** ms cut from the question clip's start. */
  question_start_ms?: number;
  /** ms cut from the answer clip's end. */
  answer_cut_ms?: number;
};

export const editOf = (payload: Record<string, unknown>): TriviaEdit => (payload.trivia_edit && typeof payload.trivia_edit === 'object' ? (payload.trivia_edit as TriviaEdit) : {});
export const hasSoundOrTrim = (e: TriviaEdit) => Boolean((e.show_db ?? 0) !== 0 || e.music || e.sfx?.length || e.question_start_ms || e.answer_cut_ms);

/** The clip's span on the show clock after the trims. */
export function span(role: 'question' | 'answer', e: TriviaEdit): { from: number; to: number } {
  if (role === 'question') return { from: e.question_start_ms ?? 0, to: Q_MS };
  return { from: Q_MS, to: SHOW_MS - (e.answer_cut_ms ?? 0) };
}

export type ClipJob = { role: 'question' | 'answer'; edit: TriviaEdit; overlay?: { from_ms?: number; to_ms?: number } | null };

/** True when the clip needs the pass at all. */
export const needsPass = (j: ClipJob) => hasSoundOrTrim(j.edit) || Boolean(j.overlay);

const sec = (ms: number) => (Math.round(ms) / 1000).toFixed(3);

/**
 * ffmpeg args for one clip. Inputs by name: `clip` (the rendered MP4), `overlay` (PNG) when there is one, `music`, and
 * `sfx<i>` for each effect inside the clip's span. Output `out.mp4`.
 */
export function clipArgs(j: ClipJob, files: Record<string, string>): string[] {
  const { from, to } = span(j.role, j.edit);
  const base = j.role === 'question' ? 0 : Q_MS;
  const startInClip = from - base;
  const len = to - from;
  const args = ['-y', '-v', 'error'];
  if (startInClip > 0) args.push('-ss', sec(startInClip));
  args.push('-i', files.clip!);
  const filters: string[] = [];
  const audio: string[] = [];
  let n = 1;
  // Video: the design layer over its span (clip-local seconds after the trim).
  let vOut = '0:v';
  if (j.overlay && files.overlay) {
    args.push('-loop', '1', '-i', files.overlay);
    const a = Math.max(0, (j.overlay.from_ms ?? from) - from);
    const b = Math.min(len, (j.overlay.to_ms ?? to) - from);
    filters.push(`[0:v][${n}:v]overlay=0:0:shortest=1:enable='between(t,${sec(a)},${sec(b)})'[v]`);
    vOut = '[v]';
    n++;
  }
  filters.push(`[0:a]volume=${j.edit.show_db ?? 0}dB[a0]`);
  audio.push('[a0]');
  const m = j.edit.music;
  if (m && files.music && m.start_ms < to) {
    const seek = Math.max(0, from - m.start_ms);
    const delay = Math.max(0, m.start_ms - from);
    args.push('-ss', sec(seek), '-i', files.music);
    filters.push(`[${n}:a]volume=${m.db}dB,adelay=${Math.round(delay)}|${Math.round(delay)}[a${n}]`);
    audio.push(`[a${n}]`);
    n++;
  }
  (j.edit.sfx ?? []).forEach((s, i) => {
    if (s.at_ms < from || s.at_ms >= to || !files[`sfx${i}`]) return;
    const delay = Math.round(s.at_ms - from);
    args.push('-i', files[`sfx${i}`]!);
    filters.push(`[${n}:a]volume=${s.db}dB,adelay=${delay}|${delay}[a${n}]`);
    audio.push(`[a${n}]`);
    n++;
  });
  filters.push(`${audio.join('')}amix=inputs=${audio.length}:normalize=0:duration=first,atrim=0:${sec(len)}[aout]`);
  args.push('-filter_complex', filters.join(';'));
  args.push('-map', vOut === '0:v' ? '0:v:0' : vOut, '-map', '[aout]');
  const reencode = vOut !== '0:v' || startInClip > 0;
  args.push(...(reencode ? ['-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30'] : ['-c:v', 'copy']));
  args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', sec(len), '-movflags', '+faststart', files['out.mp4']!);
  return args;
}

/** ffmpeg args for a fresh poster from the finished clip (clip 1 at 2.0 s, clip 2 at 0.9 s, as the renderer). */
export function posterArgs(role: 'question' | 'answer', e: TriviaEdit, files: Record<string, string>): string[] {
  const { from, to } = span(role, e);
  const want = role === 'question' ? 2000 : Q_MS + 900;
  const at = Math.min(Math.max(want - from, 0), Math.max(0, to - from - 100));
  return ['-y', '-v', 'error', '-ss', sec(at), '-i', files.in!, '-frames:v', '1', '-q:v', '2', files['poster.jpg']!];
}

/** What is wrong with the edit (hard: the clips can't be made with it). */
export function editProblems(e: TriviaEdit): string[] {
  const out: string[] = [];
  if ((e.question_start_ms ?? 0) < 0 || Q_MS - (e.question_start_ms ?? 0) < MIN_QUESTION_MS) out.push(`the question clip keeps at least its last ${MIN_QUESTION_MS / 1000} s (the countdown's 3-2-1)`);
  if ((e.answer_cut_ms ?? 0) < 0 || A_MS - (e.answer_cut_ms ?? 0) < MIN_ANSWER_MS) out.push(`the answer clip keeps at least ${MIN_ANSWER_MS / 1000} s (the reveal and the answer line)`);
  for (const s of e.sfx ?? []) if (!(s.at_ms >= 0 && s.at_ms < SHOW_MS)) out.push(`sound effect ${s.id} at ${s.at_ms} ms is outside the show (0 to ${SHOW_MS} ms)`);
  if (e.music && !(e.music.start_ms >= 0 && e.music.start_ms < SHOW_MS)) out.push(`the music starts at ${e.music.start_ms} ms, outside the show`);
  return out;
}
