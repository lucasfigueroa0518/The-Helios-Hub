/**
 * Remastering a Reel AI Drama reel whose render project is gone (Lucas, 2026-12-17): all that is left is the export in
 * `.explainers-local/reel-ai-drama/bare/<job>/` (stored.mp4, plan.json, inventory.json, media/, SCRIPT.md, words.json:
 * Whisper word timings on the stored video's own 1.1× timeline). These are the pure parts of
 * scripts/reel_ai_drama_remaster_bare.ts and of `reel_ai_drama_pick_hook.ts --bare`: the voice per frame from SCRIPT.md,
 * the script's own words timed by Whisper, the frame clock (each frame from its first word, snapped to a real cut), the
 * render-time clock the energy layer plans on, and the inventory cut down to the pictures that came back.
 */
import path from 'node:path';

import { slug } from '@/explainers/reel-ai-drama/kit/project-files.mjs';
import type { VisualsInventory } from '@/lib/reel-ai-drama/types';

export type Word = { text: string; start: number; end: number };
export type PlanFrameLike = { n: number; name?: string | null; treatment?: string | null; music?: string | null; line_ids?: string[] | null };

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** The spoken text of each voiced frame in SCRIPT.md (`## … (Frame N)` then its 4-space block), by frame number. Pure. */
export function scriptVoices(scriptMd: string): Map<number, string> {
  const out = new Map<number, string>();
  let frame: number | null = null;
  for (const line of String(scriptMd).split(/\r?\n/)) {
    const h = /^##\s.*\(Frame\s+(\d+)\)\s*$/.exec(line);
    if (h) { frame = Number(h[1]); continue; }
    if (/^##\s/.test(line)) { frame = null; continue; }
    if (frame != null && /^ {4}\S/.test(line)) out.set(frame, `${out.get(frame) ?? ''} ${line.trim()}`.trim());
  }
  return out;
}

/** A word's spoken parts as keys: "spin-out" → ["spin", "out"], "$5" → ["5"], "Google's" → ["googles"]. Pure. */
export function wordKeys(text: string): string[] {
  return String(text ?? '').toLowerCase().split(/[-–—/]+/).map((s) => s.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return d[b.length]!;
}

/** 0 for the same word, 0.4 for a near miss (Whisper's "Dennis" for "Demis"), 1 for a different word. Pure. */
function cost(a: string, b: string): number {
  if (a === b) return 0;
  const n = Math.max(a.length, b.length);
  return n >= 4 && editDistance(a, b) <= Math.max(1, Math.floor(n / 3)) ? 0.4 : 1;
}

/**
 * The script's own words, timed by what Whisper heard. A global alignment of the script's word parts against the heard
 * words (a different word costs 1, a skipped one 0.7), so a misheard word ("3" for "free") keeps the script's text and the
 * heard timing. A script word nothing was matched to shares the gap between its timed neighbours. Pure.
 */
export function alignWords(script: string, heard: readonly Word[]): Word[] {
  const tokens = String(script ?? '').split(/\s+/).filter(Boolean);
  const parts: { tok: number; key: string }[] = [];
  tokens.forEach((t, tok) => { const ks = wordKeys(t); (ks.length ? ks : ['']).forEach((key) => parts.push({ tok, key })); });
  const hk = heard.map((w) => wordKeys(w.text).join(''));
  const n = parts.length;
  const m = hk.length;
  const GAP = 0.7;
  const D = Array.from({ length: n + 1 }, (_, i) => new Float64Array(m + 1).fill(0).map((_, j) => (i === 0 ? j * GAP : j === 0 ? i * GAP : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    D[i]![j] = Math.min(D[i - 1]![j - 1]! + cost(parts[i - 1]!.key, hk[j - 1]!), D[i - 1]![j]! + GAP, D[i]![j - 1]! + GAP);
  }
  const match: (number | null)[] = new Array(n).fill(null);
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (i > 0 && j > 0 && Math.abs(D[i]![j]! - (D[i - 1]![j - 1]! + cost(parts[i - 1]!.key, hk[j - 1]!))) < 1e-9) { match[i - 1] = j - 1; i--; j--; }
    else if (i > 0 && Math.abs(D[i]![j]! - (D[i - 1]![j]! + GAP)) < 1e-9) i--;
    else j--;
  }
  const timed: (Word | null)[] = tokens.map((text, tok) => {
    const hits = parts.map((p, i) => (p.tok === tok ? match[i] : null)).filter((x): x is number => x != null);
    if (!hits.length) return null;
    return { text, start: heard[Math.min(...hits)]!.start, end: heard[Math.max(...hits)]!.end };
  });
  // the untimed share the gap between their timed neighbours
  for (let i = 0; i < timed.length;) {
    if (timed[i]) { i++; continue; }
    let k = i;
    while (k < timed.length && !timed[k]) k++;
    const from = i > 0 ? timed[i - 1]!.end : (timed[k]?.start ?? 0);
    const to = k < timed.length ? timed[k]!.start : Math.max(from, heard.at(-1)?.end ?? from);
    const step = Math.max(0, to - from) / (k - i);
    for (let x = i; x < k; x++) timed[x] = { text: tokens[x]!, start: r3(from + step * (x - i)), end: r3(from + step * (x - i + 1)) };
    i = k;
  }
  return timed as Word[];
}

export type BareFrame = { n: number; id: string; name: string; treatment: string; music: string; start: number; end: number; words: Word[]; cut: number | null };
/** One decoded frame's ffmpeg scene score (0–1): how much of the picture changed since the frame before. */
export type SceneScore = { t: number; s: number };

/** How far before / after a frame's first word its cut may sit (stored seconds; the close's fade may land later), and the
 *  voice's usual lead after a cut. */
export const CUT_BEFORE = 0.6;
export const CUT_AFTER = 0.4;
export const CLOSE_AFTER = 0.5;
export const VOICE_LEAD = 0.05;
/** A cut: a local peak of the scene score at least this high. A dissolve's start: the run of samples above FADE_SCORE before it. */
export const CUT_SCORE = 0.15;
export const FADE_SCORE = 0.05;
/** Inside a frame's narrow window, with no cut at CUT_SCORE, a peak this high is still its cut (two similar pictures). */
export const WEAK_CUT = 0.08;

/** The cuts in a run of scene scores: local peaks at CUT_SCORE or more, each moved back to the start of a dissolve run
 *  (at most a second of it). Pure. */
export function cutsFromScores(scores: readonly SceneScore[], min = CUT_SCORE): number[] {
  const out: number[] = [];
  scores.forEach((x, i) => {
    if (x.s < min || x.s < (scores[i - 1]?.s ?? 0) || x.s < (scores[i + 1]?.s ?? 0)) return;
    // back over the dissolve before it (one quiet sample inside it is still the dissolve)
    let k = i;
    while (k > i - 30) {
      if (k > 0 && scores[k - 1]!.s >= FADE_SCORE) k--;
      else if (k > 1 && scores[k - 2]!.s >= FADE_SCORE) k -= 2;
      else break;
    }
    out.push(r3(scores[k]!.t));
  });
  return [...new Set(out)];
}

/**
 * The frame clock of a stored reel, in its own (1.1×) seconds: frame 1 at 0; every later frame at its first word, snapped
 * to the cut (cutsFromScores) nearest just before it (CUT_BEFORE before to CUT_AFTER after the word, a cut after the word
 * counting double; CLOSE_AFTER for the close's fade-in; a WEAK_CUT peak when there is no clear one; the voice usually starts
 * VOICE_LEAD after the cut). A frame with no cut there starts just before its
 * first word and is reported; a frame with no words is reported and folded into the frame before. `voices`: scriptVoices;
 * `heard`: words.json; `scores`: the stored video's scene scores; `duration`: its length. Pure.
 */
export function bareClock({ frames, voices, heard, scores, duration }: { frames: readonly PlanFrameLike[]; voices: Map<number, string>; heard: readonly Word[]; scores: readonly SceneScore[]; duration: number }): { frames: BareFrame[]; problems: string[] } {
  const problems: string[] = [];
  const cuts = cutsFromScores(scores);
  const weak = cutsFromScores(scores, WEAK_CUT);
  const ordered = [...frames].sort((a, b) => Number(a.n) - Number(b.n));
  const script = ordered.map((f) => voices.get(Number(f.n)) ?? '');
  const all = alignWords(script.join(' '), heard);
  const out: BareFrame[] = [];
  let at = 0;
  ordered.forEach((f, i) => {
    const count = script[i]!.split(/\s+/).filter(Boolean).length;
    const words = all.slice(at, at + count);
    at += count;
    const close = String(f.treatment ?? '').toLowerCase() === 'close';
    const base = { n: Number(f.n), id: `${pad2(Number(f.n))}-${slug(f.name)}`, name: String(f.name ?? ''), treatment: String(f.treatment ?? 'photo').toLowerCase(), music: String(f.music ?? 'hold').toLowerCase(), words };
    if (i === 0) { out.push({ ...base, start: 0, end: duration, cut: 0 }); return; }
    const prev = out.at(-1)!;
    const prevEnd = prev.words.at(-1)?.end ?? prev.start;
    if (!words.length) {
      const c = close ? cuts.filter((x) => x > prevEnd - 0.15 && x < prevEnd + 1.5)[0] : undefined;
      if (c != null) { out.push({ ...base, start: r3(c), end: duration, cut: r3(c) }); return; }
      problems.push(`frame ${f.n} (${f.name}): no words to place it by, so it is folded into frame ${prev.n}`);
      return;
    }
    const w0 = words[0]!.start;
    const lo = Math.max(prev.start + 0.3, prevEnd - 0.15, w0 - CUT_BEFORE);
    const hi = w0 + (close ? CLOSE_AFTER : CUT_AFTER);
    // Whisper often starts a word early, so a cut just after it can be the frame's; one before it still counts double
    const miss = (c: number) => (c > w0 ? 2 : 1) * Math.abs(c - (w0 - VOICE_LEAD));
    const inWindow = (list: number[]) => list.filter((c) => c >= lo && c <= hi).sort((a, b) => miss(a) - miss(b))[0];
    const near = inWindow(cuts) ?? inWindow(weak);
    if (near != null) out.push({ ...base, start: r3(near), end: duration, cut: r3(near) });
    else {
      const start = r3(Math.max(prev.start + 0.3, Math.min(prevEnd, w0), w0 - VOICE_LEAD));
      problems.push(`frame ${f.n} (${f.name}): no cut within ${CUT_BEFORE}s before to ${r3(hi - w0)}s after its first word (${r3(w0)}s), so it starts at ${start}s`);
      out.push({ ...base, start, end: duration, cut: null });
    }
  });
  for (let i = 0; i < out.length - 1; i++) out[i]!.end = out[i + 1]!.start;
  return { frames: out, problems };
}

export type ClockFrame = { number: number; id: string; name: string; start: number; duration: number; fields: Record<string, string>; words: Word[] };

/**
 * The bare clock on the 1× render timeline the kit plans on (frameClock's shape): starts and durations times `speed`, each
 * frame's words frame-relative, and the storyboard fields the energy layer reads (treatment, music). Pure.
 */
export function renderClock(frames: readonly BareFrame[], speed: number): ClockFrame[] {
  return frames.map((f) => ({
    number: f.n,
    id: f.id,
    name: f.name,
    start: r3(f.start * speed),
    duration: r3((f.end - f.start) * speed),
    fields: { treatment: f.treatment, music: f.music },
    words: f.words.map((w) => ({ text: w.text, start: r3(Math.max(0, w.start - f.start) * speed), end: r3(Math.max(0, w.end - f.start) * speed) })),
  }));
}

/** Every word of the clock as a speech interval in render seconds (speechIntervals' shape). Pure. */
export function renderSpeech(clock: readonly ClockFrame[]): { start: number; end: number }[] {
  return clock.flatMap((f) => f.words.map((w) => ({ start: r3(f.start + w.start), end: r3(f.start + w.end) })));
}

/** The cuts of the stored video inside each frame, frame seconds on the render timeline (remaster_video's `cuts`). Pure. */
export function cutsByFrame(clock: readonly ClockFrame[], storedCuts: readonly number[], speed: number): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const c of storedCuts) {
    const t = c * speed;
    const f = [...clock].reverse().find((x) => t >= x.start - 1e-6);
    if (f) (out[f.id] ??= []).push(r3(t - f.start));
  }
  return out;
}

/** The inventory with only the pictures whose file came back into media/ (`files`: media/'s names). Pure. */
export function presentInventory<T extends Pick<VisualsInventory, 'assets'>>(inventory: T, files: readonly string[]): T {
  const have = new Set(files);
  return { ...inventory, assets: inventory.assets.filter((a) => Boolean(a.file) && have.has(path.basename(String(a.file)))) };
}

/** ffmpeg `metadata=print` output of `select='gte(scene,0)'` → each frame's { t, s }. Pure. */
export function parseSceneScores(text: string): SceneScore[] {
  const out: SceneScore[] = [];
  let t: number | null = null;
  for (const line of String(text).split('\n')) {
    const pts = /pts_time:([\d.]+)/.exec(line);
    if (pts) t = Number(pts[1]);
    const sc = /scene_score=([\d.]+)/.exec(line);
    if (sc && t != null) out.push({ t, s: Number(sc[1]) });
  }
  return out;
}
