import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';
import { image, type Questions, type RequestOptions, type SystemOneRequest, type SystemOneResult } from '@typesafe-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { priceAnthropicUsage, usageBucketsFromMessage } from '@/lib/anthropic-pricing';
import {
  FRAME_VISION_BOX_MODEL,
  FRAME_VISION_CHECKS,
  FRAME_VISION_CONTEXT,
  FRAME_VISION_FAIL_AT,
  FRAME_VISION_KINDS,
  FRAME_VISION_LABEL,
  FRAME_VISION_QUESTIONS,
  FRAME_VISION_WHERE,
  type FrameVisionKind,
} from '@/lib/explainers/jev/questions/frame-vision';
import { PICTURE_CHECK_QUESTIONS, PICTURE_CHECK_VIEWER } from '@/lib/explainers/render/agent';
import type { LintViolation } from '@/lib/explainers/types';
import { JEV_MODEL } from '@/lib/reels/config';
import { jevUsd } from '@/lib/reels/jev/runner';

import { parseFrames } from '../../../explainers/world-kit/frames.mjs';

/**
 * The cheap picture check (cost fix 2026-10-28): every frame's stills, downsized and tiled into one or
 * two contact grids, sent in ONE vision call (picture_check_model, Haiku by default) instead of an
 * agent session. Risk is scored in code from what is already known; a risky frame gets large tiles, a
 * quiet one small tiles, and every frame is still seen. The reply keeps the checker's schema, so
 * job.ts pictureCheckViolations is unchanged.
 */

export type ManifestFrame = { id: string; number: number; look?: string; voiceover?: string; stills: { t: number; file: string; shot?: number }[] };

/** Code's risk score for one frame: breakage left, many shots, things near the edges, a look change. */
export function frameRisk(frame: ManifestFrame, breakage: LintViolation[]): number {
  const mine = breakage.filter((v) => v.frame === frame.number);
  let score = 0;
  if (mine.length) score += 2;
  if (mine.some((v) => /framing|safe|text|label|bounds|face_cut|objects/.test(v.rule))) score += 1;
  const shots = new Set(frame.stills.map((s) => s.shot ?? s.t)).size;
  if (shots >= 4) score += 1;
  if (frame.look === 'blend') score += 1;
  return score;
}

export const RISKY_AT = 2;

/**
 * Whether a frame the picture checker flagged gets the picture fix round: not when it passes every
 * code check (no breakage left for it) and its risk is low (under RISKY_AT). Its picture notes still
 * ship as warnings.
 */
export function pictureFixNeeded(frame: ManifestFrame, breakage: LintViolation[]): boolean {
  if (breakage.some((v) => v.frame === frame.number)) return true;
  return frameRisk(frame, breakage) >= RISKY_AT;
}

/**
 * The picture check's own trigger (Lucas, 2026-12-01: a frame "should be sent to the fix rounds when it's a picture
 * check flag, something vanishing, or two or more kinds of problems"; capped at the 2 worst per reel). Of the flagged
 * frames the gate above skipped: the ones with something vanishing or two or more kinds of problem, most kinds first,
 * at most `max`. A frame's problems are pictureFailures' lines, one per kind.
 */
export const PICTURE_EXTRA_FIX_MAX = 2;
export function pictureFixExtras<F extends { id: string; problems: string[] }>(skipped: F[], max = PICTURE_EXTRA_FIX_MAX): F[] {
  const vanished = (f: F) => f.problems.some((p) => p.startsWith('appears or vanishes'));
  return skipped
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => vanished(f) || f.problems.length >= 2)
    .sort((a, b) => b.f.problems.length - a.f.problems.length || a.i - b.i)
    .slice(0, max)
    .map(({ f }) => f);
}
/** Tile sizes (portrait 9:16). The grid's long edge stays under the vision downscale (1568px). */
export const TILE = { small: { w: 216, h: 384 }, large: { w: 324, h: 576 } } as const;
export const GRID_MAX = 1560; // the API downsizes past ~1568 px, so larger tiles mean more grids, not bigger ones
const GAP = 6;
const HEAD = 26;

export type GridItem = { file: string; label: string; x: number; y: number; w: number; h: number };
export type Grid = { width: number; height: number; items: GridItem[]; heads: { text: string; x: number; y: number }[] };

/** Pure layout: one block per frame (a header, then its tiles wrapping at GRID_MAX), stacked; a new grid when one is full. */
export function gridLayout(frames: { id: string; size: 'small' | 'large'; tiles: { file: string; label: string }[] }[]): Grid[] {
  const grids: Grid[] = [];
  let cur: Grid = { width: 0, height: 0, items: [], heads: [] };
  for (const f of frames) {
    const { w, h } = TILE[f.size];
    const perRow = Math.max(1, Math.floor((GRID_MAX + GAP) / (w + GAP)));
    const rows = Math.max(1, Math.ceil(f.tiles.length / perRow));
    const blockH = HEAD + rows * (h + GAP);
    if (cur.items.length && cur.height + blockH > GRID_MAX) {
      grids.push(cur);
      cur = { width: 0, height: 0, items: [], heads: [] };
    }
    const top = cur.height;
    cur.heads.push({ text: f.id, x: 4, y: top + HEAD - 7 });
    f.tiles.forEach((t, i) => {
      const x = (i % perRow) * (w + GAP);
      const y = top + HEAD + Math.floor(i / perRow) * (h + GAP);
      cur.items.push({ file: t.file, label: t.label, x, y, w, h });
      cur.width = Math.max(cur.width, x + w);
    });
    cur.height = top + blockH;
  }
  if (cur.items.length) grids.push(cur);
  return grids;
}

/** The frames as grid input: risk sets each frame's tile size; every still is labelled `<id> <t>s`. */
export function gridFrames(frames: ManifestFrame[], breakage: LintViolation[]) {
  return frames.map((f) => ({
    id: f.id,
    size: (frameRisk(f, breakage) >= RISKY_AT ? 'large' : 'small') as 'small' | 'large',
    tiles: f.stills.map((s) => ({ file: s.file, label: `${f.id} ${s.t.toFixed(2)}s` })),
  }));
}

const esc = (v: string) => v.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

/** Render the grids to JPEGs with sharp (missing stills are skipped). */
export async function renderGrids(projectDir: string, grids: Grid[]): Promise<Buffer[]> {
  const sharp = (await import('sharp')).default;
  const out: Buffer[] = [];
  for (const g of grids) {
    const layers: { input: Buffer; left: number; top: number }[] = [];
    for (const it of g.items) {
      const file = path.join(projectDir, it.file);
      if (!fs.existsSync(file)) continue;
      layers.push({ input: await sharp(file).resize(it.w, it.h, { fit: 'contain', background: '#ffffff' }).toBuffer(), left: it.x, top: it.y });
    }
    const labels = [
      ...g.heads.map((hd) => `<text x="${hd.x}" y="${hd.y}" font-size="18" font-family="sans-serif" font-weight="700" fill="#111">${esc(hd.text)}</text>`),
      ...g.items.map((it) => `<rect x="${it.x}" y="${it.y}" width="${Math.min(it.w, 96)}" height="18" fill="#000" fill-opacity="0.65"/><text x="${it.x + 3}" y="${it.y + 14}" font-size="13" font-family="sans-serif" fill="#fff">${esc(it.label.split(' ').at(-1)!)}</text>`),
    ];
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}">${labels.join('')}</svg>`), left: 0, top: 0 });
    out.push(await sharp({ create: { width: Math.max(1, g.width), height: Math.max(1, g.height), channels: 3, background: '#f2f2f2' } }).composite(layers).jpeg({ quality: 80 }).toBuffer());
  }
  return out;
}

/** What the grid check adds to the checker's questions (Lucas's MCP review, 2026-10-28). */
export const PICTURE_GRID_EXTRA =
  'Also, per frame, add three lists to its JSON: "disconnected": every cable, wire or plug whose end is not seated in a port or device, and every device whose parts are not joined (a screen detached from its base, a base hovering over its surface); "vanished": every object that is in one still of a place and missing from another still of the same place without being shown leaving, or that appears without being shown arriving (between which times); "overlaps": every caption-free text, label or card that covers or collides with an object, icon, number or button, or a subject cut off by the frame edge. Use [] when there is none.';

export const GRID_INTRO =
  'Each image is a contact grid: every frame is a block headed by its id, its stills in play order left to right (the time in each corner), the first of each shot just after a cut. Read each block as one sequence of consecutive moments of that frame.';

/**
 * The vision call's output cap. 4,000 was hit on every call in the hx8 renders (2026-11-17): the
 * model's thinking used it up before any JSON, so the check fell back to the slower agent. The JSON
 * itself is ~3–5k tokens for eight frames; the rest is room to think.
 */
export const PICTURE_GRID_MAX_TOKENS = 16000;

/** The one vision call's request: the instructions are the cached prefix; the grids and lines follow. */
export function pictureGridParams(model: string, frames: ManifestFrame[], jpegs: Buffer[]): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: PICTURE_GRID_MAX_TOKENS,
    system: cachedSystemText([PICTURE_CHECK_VIEWER, GRID_INTRO, PICTURE_CHECK_QUESTIONS, PICTURE_GRID_EXTRA].join(' ')),
    messages: [
      {
        role: 'user',
        content: [
          ...jpegs.flatMap((b, i) => [
            { type: 'text' as const, text: `Grid ${i + 1}:` },
            { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: b.toString('base64') } },
          ]),
          { type: 'text' as const, text: ['The line heard over each frame, in play order:', ...frames.map((f) => `- ${f.id} (stills ${f.stills.map((s) => `${s.t.toFixed(2)}s`).join(', ')}): "${f.voiceover ?? ''}"`)].join('\n') },
        ],
      },
    ],
  };
}

/** A swappable vision model (tests stub it): request in, reply text, usage and USD out. */
export type PictureVision = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<{ text: string; model: string; usage: unknown; usd: number }>;

export function anthropicPictureVision(client: Anthropic): PictureVision {
  return async (params) => {
    // streamed: a long reply on a non-streaming call can hit the SDK's request timeout
    const message = await client.messages.stream(params).finalMessage();
    const text = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
    if (message.stop_reason === 'max_tokens' && !text.includes('{')) throw new Error(`the vision reply hit max_tokens (${params.max_tokens}) before any JSON`);
    const usd = Number(priceAnthropicUsage(usageBucketsFromMessage({ usage: message.usage }, '1h'), { modelId: message.model }).costUsd);
    return { text, model: message.model, usage: message.usage, usd };
  };
}

// ── The picture net: Jev vision on the rendered reel (visual audit 2026-12-01, BUILD-CONTRACT.md § C) ─────────────
//
// After the render, code samples stills of the video where errors live (each shot's start once it settles and its
// end, ±3 frames around every cut, the shot's cue words, and the middle of every blip the transient scan finds),
// asks Jev the frame-vision yes/no questions on each (one call a still), and applies its own thresholds. A glaring
// finding in a builder's frame sends that frame to its builder (no risk gate, no cap); a finding the re-check repeats
// gets one more round (two at most). Code-owned frames (the opener, the hand-off, the close) are flagged, never sent
// to a builder. Nothing here blocks: what is left ships and is flagged on delivery. job.ts runPictureNet drives it.

/** The scan's picture: the rendered video at this size, in grey levels (one byte a pixel), at the reel's 30 fps. */
export const NET_SCAN = { width: 108, height: 192, fps: 30 } as const;
/** A pixel changed when its grey level moves by more than this (as build.ts TRANSIENT_LEVEL). */
const BLIP_LEVEL = 24;
/** A jump: more than this share of the pixels changed from one frame to the next. */
const BLIP_JUMP = 0.004;
/** The frames either side of a blip match: their change is under this share of the jump. */
const BLIP_BRIDGE = 0.35;
/** Blips up to this many frames long (the audit's ghost bleed-throughs and swaps ran 2–8 frames). */
export const BLIP_MAX_LEN = 8;
/** A hard cut: more than this share of the pixels changes in one frame. */
export const CUT_SHARE = 0.3;

export type Blip = { t: number; frame: number; len: number; jump: number; bridge: number };
export type GrayVideo = { gray: Uint8Array; size: number; fps: number };

/** The share of pixels that changed between each frame and the one before it (index 0 is 0). Pure. */
export function frameDiffs(gray: Uint8Array, size: number): Float32Array {
  const count = size > 0 ? Math.floor(gray.length / size) : 0;
  const out = new Float32Array(count);
  for (let i = 1; i < count; i++) out[i] = pairDiff(gray, size, i - 1, i);
  return out;
}

function pairDiff(gray: Uint8Array, size: number, a: number, b: number): number {
  let c = 0;
  const A = a * size;
  const B = b * size;
  for (let k = 0; k < size; k++) if (Math.abs(gray[A + k] - gray[B + k]) > BLIP_LEVEL) c++;
  return c / size;
}

/**
 * Runs of 1–`maxLen` frames that differ from both neighbours while the neighbours match each other (a thing
 * popping, a hidden layer bleeding through, a blank frame, a state flash). A blip is a held state: the frames
 * inside the run match each other, and both jumps stand out from the motion just before and after it, so
 * ordinary back-and-forth motion (a shake, a tremble, a sway, whose turning points also have matching
 * neighbours) is never one. Pure. Hits within `maxLen` frames of each other keep the biggest jump. Widens
 * build.ts findTransients (1–3 frames), which job.ts no longer calls.
 */
export function findBlips(gray: Uint8Array, size: number, fps: number = NET_SCAN.fps, maxLen: number = BLIP_MAX_LEN): Blip[] {
  const d = frameDiffs(gray, size);
  const count = d.length;
  const hits: Blip[] = [];
  for (let len = 1; len <= maxLen; len++) {
    for (let i = 1; i + len < count; i++) {
      const jumpIn = d[i];
      if (jumpIn <= BLIP_JUMP) continue;
      const jumpOut = d[i + len];
      if (jumpOut <= BLIP_JUMP) continue;
      const small = Math.min(jumpIn, jumpOut) * BLIP_BRIDGE;
      // the motion around the run (before it, after it) and inside it stays small next to the jumps
      if (i - 1 >= 1 && d[i - 1] >= small) continue;
      if (i + len + 1 < count && d[i + len + 1] >= small) continue;
      let held = true;
      for (let k = i + 1; k < i + len && held; k++) held = d[k] < small;
      if (!held) continue;
      const bridge = pairDiff(gray, size, i - 1, i + len);
      if (bridge < small) {
        hits.push({ t: Math.round((i / fps) * 1000) / 1000, frame: i, len, jump: Math.round(jumpIn * 1e4) / 1e4, bridge: Math.round(bridge * 1e4) / 1e4 });
      }
    }
  }
  hits.sort((a, b) => a.frame - b.frame);
  const keep: Blip[] = [];
  for (const h of hits) {
    const last = keep[keep.length - 1];
    if (last && h.frame - last.frame <= maxLen) {
      if (h.jump > last.jump) keep[keep.length - 1] = h;
    } else keep.push(h);
  }
  return keep;
}

/** The hard cuts in the video: reel seconds of the first frame after each one-frame change over CUT_SHARE. Pure. */
export function findCuts(gray: Uint8Array, size: number, fps: number = NET_SCAN.fps): number[] {
  const d = frameDiffs(gray, size);
  const out: number[] = [];
  let last = -Infinity;
  for (let i = 1; i < d.length; i++) {
    if (d[i] <= CUT_SHARE) continue;
    if (i - last > 3) out.push(Math.round((i / fps) * 1000) / 1000);
    last = i;
  }
  return out;
}

/** The rendered video in grey at NET_SCAN, or null when ffmpeg is missing or fails (never throws). */
export function decodeGray(video: string): GrayVideo | null {
  try {
    const { width, height, fps } = NET_SCAN;
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=${fps},scale=${width}:${height}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30, timeout: 180_000 });
    if (r.status !== 0 || !r.stdout?.length) return null;
    return { gray: new Uint8Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length), size: width * height, fps };
  } catch {
    return null;
  }
}

/** Frames built by code, never by a builder (build.ts CODE_FRAMES): the opener, the hand-off, the close. */
export const CODE_OWNED_FRAMES: readonly number[] = [1, 3, 8];

export type NetShot = { start: number | null; cueEnd: number | null; what: string };
export type NetFrame = { id: string; number: number; start: number; duration: number; look: string; voiceover: string; codeOwned: boolean; shots: NetShot[] };

const words = (v: string) => v.toLowerCase().replace(/[’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** A storyboard frame block's shot lines (`- shots:` then indented `- ` items), in order. Pure. */
export function storyboardShots(storyboard: string): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const heads = [...storyboard.matchAll(/^##\s+Frame\s+(\d+)\b.*$/gm)];
  heads.forEach((m, i) => {
    const block = storyboard.slice(m.index! + m[0].length, i + 1 < heads.length ? heads[i + 1].index : storyboard.length);
    const lines = block.split(/\r?\n/);
    const k = lines.findIndex((l) => /^\s*-\s+shots:\s*$/i.test(l));
    if (k < 0) return;
    const shots: string[] = [];
    for (const l of lines.slice(k + 1)) {
      const item = /^\s{2,}-\s+(.*)$/.exec(l);
      if (!item) break;
      shots.push(item[1].trim());
    }
    out.set(Number(m[1]), shots);
  });
  return out;
}

/**
 * One shot line's start in the frame: `at <n>s`, or its cue (`on "<words>"`) found in the frame's word timings
 * at or after `from` (the previous shot's cue); null when neither is found. Pure.
 */
export function shotTiming(line: string, timing: { text: string; start: number; end: number }[], from = 0): NetShot & { next: number } {
  const parts = line.split(/\s+[—–]\s+/);
  const what = parts.slice(0, 2).join(' — ');
  const at = parts.map((p) => /^at\s+(\d+(?:\.\d+)?)\s*s?\b/i.exec(p.trim())).find(Boolean);
  if (at) return { start: Number(at[1]), cueEnd: null, what, next: from };
  const cue = parts.map((p) => /^on\s+["“](.+?)["”]/i.exec(p.trim())).find(Boolean);
  if (!cue) return { start: null, cueEnd: null, what, next: from };
  const want = words(cue[1]);
  const have = timing.map((w) => words(w.text).join(''));
  for (let i = from; want.length && i + want.length <= have.length; i++) {
    if (want.every((w, j) => have[i + j] === w)) return { start: timing[i].start, cueEnd: timing[i + want.length - 1].end, what, next: i + 1 };
  }
  return { start: null, cueEnd: null, what, next: from };
}

/** SNAP_SHOT_OFFSET: snap.mjs sequences takes a shot's first still this long after the shot starts. */
const SNAP_SHOT_OFFSET = 0.15;

/**
 * The shot starts the built frames really use, from snap.mjs sequences' manifest (written by the picture check
 * before the render): per frame id, shot number → seconds into the frame. A shot whose only still is the frame's
 * last moment is left out (that still is not its start). Empty when there is no manifest.
 */
export function manifestShotStarts(projectDir: string): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  try {
    const m = JSON.parse(fs.readFileSync(path.join(projectDir, '.hyperframes', 'sequences', 'manifest.json'), 'utf8')) as { frames?: { id?: string; stills?: { t?: number; shot?: number | null }[] }[] };
    for (const f of m.frames ?? []) {
      if (!f.id || !Array.isArray(f.stills) || !f.stills.length) continue;
      const lastT = Math.max(...f.stills.map((x) => Number(x.t) || 0));
      const starts = new Map<number, number>();
      for (const st of f.stills) {
        const n = Number(st.shot);
        const t = Number(st.t);
        if (!Number.isInteger(n) || n < 1 || !Number.isFinite(t)) continue;
        if (n > 1 && t >= lastT && f.stills.filter((x) => x.shot === n).length === 1 && f.stills.length > 1) continue;
        const at = n === 1 ? 0 : Math.max(0, t - SNAP_SHOT_OFFSET);
        if (!starts.has(n) || at < starts.get(n)!) starts.set(n, at);
      }
      out.set(f.id, starts);
    }
  } catch {
    // no manifest: the cue words and the video's cuts time the shots
  }
  return out;
}

/**
 * The reel's frames for the net: storyboard order and lengths, the line, and the shots, timed by the built frames'
 * own shot starts (the picture check's manifest) where known, else by their cue words in the frame's word timings.
 */
export function netFrames(projectDir: string): NetFrame[] {
  const file = path.join(projectDir, 'STORYBOARD.md');
  if (!fs.existsSync(file)) return [];
  const storyboard = fs.readFileSync(file, 'utf8');
  const shotLines = storyboardShots(storyboard);
  const built = manifestShotStarts(projectDir);
  let start = 0;
  return (parseFrames(storyboard) as { number: number; id: string; duration: number; fields: Record<string, string> }[]).map((f) => {
    const duration = Number.isFinite(f.duration) && f.duration > 0 ? f.duration : 0;
    let timing: { text: string; start: number; end: number }[] = [];
    try {
      const t = JSON.parse(fs.readFileSync(path.join(projectDir, 'assets', 'timing', `${f.id}.json`), 'utf8')) as { words?: unknown };
      if (Array.isArray(t.words)) timing = t.words.filter((w): w is { text: string; start: number; end: number } => typeof w?.text === 'string' && Number.isFinite(w?.start) && Number.isFinite(w?.end));
    } catch {
      // no word timings: the shots fall back to the cuts the video shows
    }
    let from = 0;
    const shots: NetShot[] = (shotLines.get(f.number) ?? []).map((line) => {
      const s = shotTiming(line, timing, from);
      from = s.next;
      return { start: s.start, cueEnd: s.cueEnd, what: s.what };
    });
    for (const [n, at] of built.get(f.id) ?? []) {
      if (n - 1 < shots.length) shots[n - 1] = { ...shots[n - 1], start: at };
      else shots[n - 1] = { start: at, cueEnd: null, what: '' };
    }
    for (let i = 0; i < shots.length; i++) shots[i] ??= { start: null, cueEnd: null, what: '' };
    const out: NetFrame = {
      id: f.id,
      number: f.number,
      start,
      duration,
      look: String(f.fields.look ?? '').trim().toLowerCase(),
      voiceover: String(f.fields.voiceover ?? '').trim().replace(/^["“]|["”]$/g, ''),
      codeOwned: CODE_OWNED_FRAMES.includes(f.number),
      shots,
    };
    start += duration;
    return out;
  });
}

export type StillWhy = 'blip' | 'before_cut' | 'after_cut' | 'settle' | 'end' | 'cue';
export type NetStill = { frame: string; number: number; t: number; local: number; why: StillWhy; file?: string };

/** Where the net looks: settle after a shot starts, gap before its end, ±frames around a cut, after a cue, cap per frame. */
export const NET_SAMPLING = { settle: 0.4, endGap: 2 / 30, cutFrames: 3, cueAfter: 0.15, maxPerFrame: 20 } as const;
/** Sampling priority when a frame is over its cap: where the glaring errors live first. */
const WHY_ORDER: StillWhy[] = ['blip', 'before_cut', 'after_cut', 'settle', 'end', 'cue'];

/**
 * The stills to check (pure): per frame, each shot's start once it settles and its end, ±NET_SAMPLING.cutFrames
 * frames around every hard cut (frame joins and the cuts the video shows; a timed shot start that the video does
 * not cut on is a recompose, a short cross-fade, sampled only once it settles), the moment after each
 * shot's cue words, and the middle of each blip; deduped within 1.5 frames, capped per frame by priority, in time
 * order. `only` keeps the stills of those frame ids (a re-check).
 */
export function sampleStills(frames: NetFrame[], cuts: number[], blips: Blip[], { fps = NET_SCAN.fps, only }: { fps?: number; only?: Set<string> } = {}): NetStill[] {
  const total = frames.reduce((s, f) => s + f.duration, 0);
  if (!(total > 0)) return [];
  const last = total - 1 / fps;
  const frameAt = (t: number) => frames.find((f) => t >= f.start && t < f.start + f.duration) ?? frames.at(-1)!;
  const raw: { t: number; why: StillWhy }[] = [];
  for (const b of blips) raw.push({ t: b.t + (b.len / 2) / fps, why: 'blip' });
  const cutTimes: number[] = [...cuts];
  for (const f of frames) {
    if (f.start > 0) cutTimes.push(f.start);
    const starts = f.shots.map((s) => s.start).filter((s): s is number => s != null && s >= 0 && s < f.duration);
    // the video's own cuts inside this frame split its shots too
    for (const c of cuts) if (c > f.start && c < f.start + f.duration) starts.push(c - f.start);
    const edges = [...new Set([0, ...starts].map((s) => Math.round(s * fps) / fps))].sort((a, b) => a - b);
    edges.forEach((s, i) => {
      const e = i + 1 < edges.length ? edges[i + 1] : f.duration;
      const settle = s + Math.min(NET_SAMPLING.settle, (e - s) / 2);
      raw.push({ t: f.start + settle, why: 'settle' });
      const end = e - NET_SAMPLING.endGap;
      if (end > settle + 0.1) raw.push({ t: f.start + end, why: 'end' });
    });
    for (const s of f.shots) if (s.cueEnd != null && s.cueEnd < f.duration) raw.push({ t: f.start + s.cueEnd + NET_SAMPLING.cueAfter, why: 'cue' });
  }
  for (const c of cutTimes) {
    raw.push({ t: c - NET_SAMPLING.cutFrames / fps, why: 'before_cut' });
    raw.push({ t: c + NET_SAMPLING.cutFrames / fps, why: 'after_cut' });
  }
  const byFrame = new Map<string, NetStill[]>();
  const ranked = raw
    .map((r) => ({ ...r, t: Math.round(Math.min(last, Math.max(0, r.t)) * 1000) / 1000 }))
    .sort((a, b) => WHY_ORDER.indexOf(a.why) - WHY_ORDER.indexOf(b.why) || a.t - b.t);
  for (const r of ranked) {
    const f = frameAt(r.t);
    if (only && !only.has(f.id)) continue;
    const list = byFrame.get(f.id) ?? [];
    if (list.length >= NET_SAMPLING.maxPerFrame || list.some((s) => Math.abs(s.t - r.t) < 1.5 / fps)) continue;
    list.push({ frame: f.id, number: f.number, t: r.t, local: Math.round((r.t - f.start) * 1000) / 1000, why: r.why });
    byFrame.set(f.id, list);
  }
  return [...byFrame.values()].flat().sort((a, b) => a.t - b.t);
}

/** The size of the stills Jev sees: Jev rejects images whose long side is over 1024 (lib/stories/roa/screen.ts). */
export const NET_STILL = { width: 576, height: 1024 } as const;

/** Each still as a JPEG at NET_STILL from the video (ffmpeg), under `dir`; the stills it could make, with `file`. */
export async function extractStills(video: string, stills: NetStill[], dir: string): Promise<NetStill[]> {
  fs.mkdirSync(dir, { recursive: true });
  const out: NetStill[] = [];
  for (const s of stills) {
    const file = path.join(dir, `${s.frame || 'reel'}-${s.local.toFixed(3)}.jpg`);
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', s.t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${NET_STILL.width}:${NET_STILL.height}`, '-q:v', '3', file], { timeout: 60_000 });
    if (r.status === 0 && fs.existsSync(file)) out.push({ ...s, file });
  }
  return out;
}

/** The Jev client's one call (TypeSafeClient.systemOne, with the images header); tests pass a stub. */
export type FrameVisionJev = {
  systemOne<const Q extends Questions>(request: SystemOneRequest<Q>, options?: RequestOptions): PromiseLike<SystemOneResult<Q>>;
};
/** Jev takes images only with this experimental header (lib/stories/roa/screen.ts, lib/video-finder/band.ts). */
export const JEV_IMAGES_HEADER = { 'TypeSafe-Danger-Zone-Images': 'true' } as const;

/** The live client, built on the first call (TYPESAFE_API_KEY), so importing this module never needs the key. */
export function liveFrameVision(): FrameVisionJev {
  let client: FrameVisionJev | null = null;
  return {
    async systemOne(request, options) {
      if (!client) {
        const { TypeSafeClient } = await import('@typesafe-ai/sdk');
        client = new TypeSafeClient({ defaultModel: JEV_MODEL, defaultHeaders: { ...JEV_IMAGES_HEADER } }) as unknown as FrameVisionJev;
      }
      return client.systemOne(request, { ...options, headers: { ...JEV_IMAGES_HEADER, ...options?.headers } });
    },
  };
}

/** One Jev call's telemetry, for the jev log and the cost ledger (job.ts records it). */
export type FrameVisionCall = { call: 'check' | 'where'; frame: string; t: number; model: string; answers: unknown; inputTokens: number; outputTokens: number; usd: number };

export type StillVerdict = { still: NetStill; p: Record<FrameVisionKind, number> };

const clamp01 = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : Number.NaN);

/** The kinds a still fails, by code's thresholds (a "partly" or "unclear" answer fails). */
export function visionFails(p: Record<FrameVisionKind, number>): FrameVisionKind[] {
  return FRAME_VISION_KINDS.filter((k) => Number.isFinite(p[k]) && p[k] >= FRAME_VISION_FAIL_AT[k]);
}

/** The shot on screen at `local` seconds into a frame: the last timed shot started by then, else the first. */
function shotAt(f: NetFrame | undefined, local: number): string {
  if (!f?.shots.length) return '';
  let pick = f.shots[0];
  for (const s of f.shots) if (s.start != null && s.start <= local + 1e-6) pick = s;
  return pick.what;
}

/** Run `fn` over `items`, `limit` at a time, in order. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

export const NET_CONCURRENCY = 8;

/**
 * Jev on every still (one call each: the image, the frame's line and the shot, the nine questions). A call that
 * fails is counted and skipped (the net never blocks); `record` gets each answered call.
 */
export async function askStills(
  jev: FrameVisionJev,
  stills: NetStill[],
  frames: NetFrame[],
  record: (c: FrameVisionCall) => Promise<void>,
): Promise<{ verdicts: StillVerdict[]; failed: number }> {
  const byId = new Map(frames.map((f) => [f.id, f]));
  let failed = 0;
  const verdicts = await pool(stills, NET_CONCURRENCY, async (s): Promise<StillVerdict | null> => {
    try {
      const f = byId.get(s.frame);
      const res = await jev.systemOne({ state: { context: FRAME_VISION_CONTEXT, line: f?.voiceover ?? '', shot: shotAt(f, s.local), image: image(fs.readFileSync(s.file!)) }, questions: FRAME_VISION_CHECKS }, { headers: { ...JEV_IMAGES_HEADER } });
      const answers = res.answers as Record<string, { noul?: unknown }>;
      const p = Object.fromEntries(FRAME_VISION_KINDS.map((k) => [k, clamp01(answers[k]?.noul)])) as Record<FrameVisionKind, number>;
      const inputTokens = Number(res.usage?.input_tokens ?? 0) || 0;
      await record({ call: 'check', frame: s.frame, t: s.t, model: res.model, answers: p, inputTokens, outputTokens: Number(res.usage?.output_tokens ?? 0) || 0, usd: jevUsd(inputTokens) });
      return { still: s, p };
    } catch {
      failed += 1;
      return null;
    }
  });
  return { verdicts: verdicts.filter((v): v is StillVerdict => v != null), failed };
}

export type NetBox = { left: number; right: number; top: number; bottom: number };
export type NetFinding = {
  frame: string;
  number: number;
  kind: FrameVisionKind | 'blip';
  /** The highest probability of yes among the stills that failed (1 for a blip). */
  p: number;
  /** Seconds into the frame of each still (or blip) that showed it. */
  times: number[];
  /** The still that showed it most clearly (the fix brief points at it). */
  worst?: { local: number; file?: string };
  box?: NetBox;
  /** A blip's length in video frames. */
  len?: number;
  /** Whether a builder can be sent to fix it: not in a code-owned frame, not a blip on a frame join. */
  fixable: boolean;
};

/** The frame a reel time falls in, and the time into it. */
function frameOfTime(frames: NetFrame[], t: number): { f: NetFrame; local: number } | null {
  const f = frames.find((x) => t >= x.start && t < x.start + x.duration) ?? null;
  return f ? { f, local: Math.round((t - f.start) * 1000) / 1000 } : null;
}

/** The findings (pure): per frame and kind, the stills that failed it; per blip, where it falls. */
export function netFindings(frames: NetFrame[], verdicts: StillVerdict[], blips: Blip[], fps: number = NET_SCAN.fps): NetFinding[] {
  const byId = new Map(frames.map((f) => [f.id, f]));
  const out = new Map<string, NetFinding>();
  for (const v of verdicts) {
    const f = byId.get(v.still.frame);
    if (!f) continue;
    for (const kind of visionFails(v.p)) {
      const key = `${f.id}|${kind}`;
      const cur = out.get(key) ?? { frame: f.id, number: f.number, kind, p: 0, times: [], fixable: !f.codeOwned };
      cur.times.push(v.still.local);
      if (v.p[kind] > cur.p) {
        cur.p = v.p[kind];
        cur.worst = { local: v.still.local, file: v.still.file };
      }
      out.set(key, cur);
    }
  }
  const list = [...out.values()];
  for (const b of blips) {
    const at = frameOfTime(frames, b.t);
    if (!at) continue;
    // a blip touching a frame join belongs to the joins (code's layers), not to one builder's frame
    const onJoin = at.local < 2 / fps || at.local + (b.len + 1) / fps > at.f.duration;
    list.push({ frame: at.f.id, number: at.f.number, kind: 'blip', p: 1, times: [at.local], len: b.len, fixable: !at.f.codeOwned && !onJoin });
  }
  const blipLast = (f: NetFinding) => (f.kind === 'blip' ? 1 : 0);
  return list.sort((a, b) => a.number - b.number || blipLast(a) - blipLast(b) || b.p - a.p);
}

/** Where on the still a box lies, in words a builder can use. */
export function boxWords(b: NetBox): string {
  const pc = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100);
  return `around ${pc(Math.min(b.left, b.right))}–${pc(Math.max(b.left, b.right))}% across, ${pc(Math.min(b.top, b.bottom))}–${pc(Math.max(b.top, b.bottom))}% down`;
}

/** Locate a frame's worst still finding with Jev's box (model jev-preview); fails open (no box). */
export async function locateWorst(jev: FrameVisionJev, finding: NetFinding, record: (c: FrameVisionCall) => Promise<void>): Promise<NetBox | null> {
  if (finding.kind === 'blip' || !finding.worst?.file) return null;
  try {
    const res = await jev.systemOne({ state: { context: FRAME_VISION_CONTEXT, find: FRAME_VISION_QUESTIONS[finding.kind].yes, image: image(fs.readFileSync(finding.worst.file)) }, questions: FRAME_VISION_WHERE, model: FRAME_VISION_BOX_MODEL }, { headers: { ...JEV_IMAGES_HEADER } });
    const inputTokens = Number(res.usage?.input_tokens ?? 0) || 0;
    await record({ call: 'where', frame: finding.frame, t: finding.worst.local, model: res.model, answers: res.answers, inputTokens, outputTokens: Number(res.usage?.output_tokens ?? 0) || 0, usd: jevUsd(inputTokens) });
    const b = (res.answers as { where?: { box?: Partial<NetBox> } }).where?.box;
    const v = [b?.left, b?.right, b?.top, b?.bottom].map(clamp01);
    return v.some((x) => Number.isNaN(x)) ? null : { left: v[0], right: v[1], top: v[2], bottom: v[3] };
  } catch {
    return null;
  }
}

const secs = (times: number[]) => [...new Set(times.map((t) => t.toFixed(2)))].slice(0, 6).map((t) => `${t}s`).join(', ');

/** One finding in plain words: what, when (seconds into the frame), and where when Jev located it. */
export function findingText(f: NetFinding): string {
  if (f.kind === 'blip') return `a flash: the picture changes for ${f.len ?? 1} video frame${(f.len ?? 1) > 1 ? 's' : ''} and back at ${secs(f.times)}, too short to be motion (a pop, a gap or a hidden layer showing through)`;
  const where = f.box ? `; ${boxWords(f.box)}` : '';
  const still = f.worst?.file ? `; a still: ${f.worst.file}` : '';
  return `${FRAME_VISION_LABEL[f.kind]}: ${FRAME_VISION_QUESTIONS[f.kind].yes}, at ${secs(f.times)}${where}${still}`;
}

/** A builder's brief for one frame the net failed (round 2 says the first fix did not clear it). */
export function netFixPrompt(f: { id: string; findings: NetFinding[] }, round: number): string {
  return [
    `Read .hyperframes/frame-packets/_role.md and your packet .hyperframes/frame-packets/${f.id}.md. Your frame ${f.id} is already built (assets/frames/${f.id}.js). The rendered reel was checked still by still, and a viewer would see these glaring errors in your frame (times are seconds into your frame; still paths are relative to the project):`,
    ...f.findings.map((x) => `- ${f.id}: ${findingText(x)}`),
    ...(round > 1 ? ['Your last fix did not clear these: they are still in the new render. Change what causes them, not only the moment listed.'] : []),
    'Fix only these, in your own files, then look and self-check as your instructions say. Do not run the picture check and do not render: the worker does both.',
  ].join('\n');
}

/** What the net leaves on the reel: one warning per finding still there (`picture:<kind>`, a blip `breakage:transient`). */
export function netViolations(findings: NetFinding[]): LintViolation[] {
  return findings.map((f) => ({
    source: f.kind === 'blip' ? ('hyperframes' as const) : ('storyboard' as const),
    rule: f.kind === 'blip' ? 'breakage:transient' : `picture:${f.kind}`,
    frame: f.number,
    severity: 'warning' as const,
    detail: `${f.frame}: ${findingText({ ...f, worst: undefined })}${f.fixable ? '' : f.kind === 'blip' ? ' (on a frame join or in a code-owned frame: flagged, never sent to a builder)' : ' (a code-owned frame: flagged, never sent to a builder)'}`,
  }));
}

/** The frames a net pass sends to a builder: fixable findings grouped by frame, in frame order. */
export function netFixFrames(findings: NetFinding[]): { id: string; number: number; findings: NetFinding[] }[] {
  const by = new Map<string, { id: string; number: number; findings: NetFinding[] }>();
  for (const f of findings.filter((x) => x.fixable)) {
    const cur = by.get(f.frame) ?? { id: f.frame, number: f.number, findings: [] };
    cur.findings.push(f);
    by.set(f.frame, cur);
  }
  return [...by.values()].sort((a, b) => a.number - b.number);
}

/** Up to NET_MAX_ROUNDS fix rounds: the first on any glaring finding, the second only when the re-check repeats one. */
export const NET_MAX_ROUNDS = 2;
/** A frame goes to a second round when the re-check finds again a kind the first round was sent to fix. */
export function repeated(before: NetFinding[], after: NetFinding[]): NetFinding[] {
  const sent = new Set(before.filter((f) => f.fixable).map((f) => `${f.frame}|${f.kind}`));
  return after.filter((f) => f.fixable && sent.has(`${f.frame}|${f.kind}`));
}

export type NetPass = { findings: NetFinding[]; stills: number; calls: number; failedCalls: number; blips: Blip[]; cuts: number[] };

/**
 * One pass of the net over the rendered video: decode in grey, blips and cuts, sample, extract, ask Jev (when
 * there is a client), findings, and a box for each fixable frame's worst finding. `only` limits the stills (not
 * the blip scan) to those frames. Never throws for a missing ffmpeg: a pass with no decode returns no findings.
 */
export async function netPass(o: {
  video: string;
  projectDir: string;
  frames: NetFrame[];
  jev: FrameVisionJev | null;
  record: (c: FrameVisionCall) => Promise<void>;
  only?: Set<string>;
  decode?: (video: string) => GrayVideo | null;
  extract?: (video: string, stills: NetStill[], dir: string) => Promise<NetStill[]>;
  round?: number;
}): Promise<NetPass> {
  const g = (o.decode ?? decodeGray)(o.video);
  const blips = g ? findBlips(g.gray, g.size, g.fps) : [];
  const cuts = g ? findCuts(g.gray, g.size, g.fps) : [];
  if (!o.jev || !o.frames.length) return { findings: netFindings(o.frames, [], blips), stills: 0, calls: 0, failedCalls: 0, blips, cuts };
  const planned = sampleStills(o.frames, cuts, blips, { fps: g?.fps ?? NET_SCAN.fps, only: o.only });
  const dir = path.join(o.projectDir, '.hyperframes', 'vision', `pass-${o.round ?? 0}`);
  const made = await (o.extract ?? extractStills)(o.video, planned, dir);
  const asked = await askStills(o.jev, made.map((s) => ({ ...s, file: s.file && path.isAbsolute(s.file) ? s.file : path.join(o.projectDir, s.file ?? '') })), o.frames, o.record);
  // the brief shows paths relative to the project
  for (const v of asked.verdicts) if (v.still.file) v.still.file = path.relative(o.projectDir, v.still.file);
  const findings = netFindings(o.frames, asked.verdicts, blips).filter((f) => !o.only || o.only.has(f.frame) || f.kind === 'blip');
  // one box per frame a builder will get: its worst still finding
  const worst = new Map<string, NetFinding>();
  for (const f of findings) if (f.fixable && f.kind !== 'blip' && (!worst.has(f.frame) || f.p > worst.get(f.frame)!.p)) worst.set(f.frame, f);
  let boxes = 0;
  for (const f of worst.values()) {
    const abs = f.worst?.file ? { ...f, worst: { ...f.worst, file: path.join(o.projectDir, f.worst.file) } } : f;
    const b = await locateWorst(o.jev, abs, o.record);
    if (b) f.box = b;
    boxes += 1;
  }
  return { findings, stills: made.length, calls: made.length + boxes, failedCalls: asked.failed, blips, cuts };
}
