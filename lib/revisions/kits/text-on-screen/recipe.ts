/**
 * Text on screen kit (the `reels` vertical): the recipe, its view and its pure helpers.
 *
 * One reel = one background still (scene prompt → image model, in one of four grades), the words laid
 * over it by the text engine, one silent 10 s clip made from the still (motion prompt → video model),
 * the opening hook stamped on the clip with its sound, an Instagram caption and hashtags, and a song
 * Instagram attaches at publish (choice + two volumes; it always plays from its start).
 *
 * The recipe holds the COMMITTED values (what the stored video shows) plus a `draft`: changes that need
 * a render before the video shows them (words, cue, hook, scene, grade, motion, plate design) and media
 * already made for them. `effective()` overlays the draft; the view and the checks read it. `render`
 * commits the draft in one guarded write, so the stored words never disagree with the stored video.
 */
import type { ColorProfile } from '@/lib/reels/visual/color';
import { HOOK_TIMING_IDS, HOOKS, type Hook, type HookTiming } from '@/lib/reels/visual/hook';
import type { MotionPrompt } from '@/lib/reels/visual/motion-prompt';
import type { BackgroundQa } from '@/lib/reels/visual/engine';

export type Source = { name: string; url: string };
/** Which sound plays under the opening effect: the effect's own, none, or another effect's sound (same timing). */
export type HookSound = 'auto' | 'none' | Hook;
export const HOOK_SOUNDS: readonly HookSound[] = ['auto', 'none', ...HOOKS];

/** A custom text plate (G6): text engine settings that differ from the house plate. Every key optional. */
export type PlateDesign = {
  /** Vertical center of the word block, as a share of the frame height. */
  center_y?: number;
  font_px?: number;
  line_height?: number;
  text_width_px?: number;
  max_lines?: number;
  max_chars_per_line?: number;
  fill?: string;
  stroke?: string;
  stroke_px?: number;
};
export const PLATE_LIMITS = {
  center_y: [0.12, 0.88],
  font_px: [36, 110],
  line_height: [1, 1.8],
  text_width_px: [480, 1000],
  max_lines: [1, 6],
  max_chars_per_line: [10, 40],
  stroke_px: [1, 8],
} as const;
/** The house plate (helios_text_engine/spec.json): its checked band sits around this center. */
export const HOUSE_CENTER_Y = 0.46;
/** The band the background check keeps clear (spec band 30–62 %). Words outside it sit on unchecked picture. */
export const CHECKED_BAND = [0.3, 0.62] as const;

/** A still made by `generate` or `find` and not committed yet (stored under new keys). */
export type MadeStill = {
  visualJobId: string;
  scene: string;
  grade: ColorProfile;
  imagePrompt: string | null;
  backgroundPath: string;
  framePath: string;
  qa: BackgroundQa | null;
  render: Record<string, unknown>;
  warnings: string[];
  usd: number;
  /** A still the person supplied (G1): its link, kept as the credit. */
  suppliedFrom?: string | null;
};
/** A clean clip (no words, no hook) made from the still and not committed yet. */
export type MadeClip = { id: string; rawKey: string; motion: MotionPrompt; higgsfieldJobId: string | null; forStill: string | null };

export type Draft = {
  onScreenCopy?: string;
  fullStoryCue?: string | null;
  scene?: string;
  grade?: ColorProfile;
  /** The block the video model receives (motion prompt), set word for word. */
  kling?: string;
  hook?: Hook | null;
  timing?: HookTiming;
  hookSound?: HookSound;
  /** null = back to the house plate. */
  plate?: PlateDesign | null;
  /** The hand-edited plate's HTML (edit_html); null = back to the engine's plate. */
  plateHtml?: string | null;
  made?: { still?: MadeStill; clip?: MadeClip };
  /** What render still has to make because `set` changed a prompt or the grade (B tools never call a model). */
  needs?: { image?: boolean; clip?: boolean };
};

export type Reel = {
  videoId: string;
  postIdeaId: string;
  slateId: string | null;
  bucket: string | null;
  framework: string | null;
  copyStatus: string | null;
  videoStatus: string;
  words: { onScreenCopy: string; fullStoryCue: string | null };
  caption: { text: string; callToAction: string; viewerStake: string; builderRead: string; hashtags: string[]; sources: Source[] };
  still: {
    visualJobId: string | null;
    scene: string;
    grade: ColorProfile;
    category: string | null;
    story: string | null;
    backgroundPath: string | null;
    framePath: string | null;
    imagePrompt: string | null;
    render: Record<string, unknown>;
  };
  motion: { record: string | null; kling: string; hook: Hook | null; routed: Hook | null; timing: HookTiming };
  video: { path: string | null; higgsfieldJobId: string | null };
  hookSound: HookSound;
  plate: PlateDesign | null;
  /** The plate as HTML (drawn by the browser in place of the text engine) once edit_html has changed it. */
  plateHtml: string | null;
  /** Elements edit_html has changed ('plate'): their HTML is the master copy. Undo restores it with the rest. */
  handEdited: string[];
  music: { pickId: string | null; audioId: string | null; title: string | null; artist: string | null };
  /** Instagram's two volumes for this reel (0–100). null = the house mix setting. */
  mix: { song: number | null; clip: number | null };
  /** G7: the cover Instagram shows. A frame of the clip, and/or an image link. */
  cover: { atMs: number | null; url: string | null };
  draft: Draft;
};

/** The reel as it will look after render: committed values with the draft laid over them. */
export type Effective = {
  onScreenCopy: string;
  fullStoryCue: string | null;
  scene: string;
  grade: ColorProfile;
  kling: string;
  hook: Hook | null;
  timing: HookTiming;
  hookSound: HookSound;
  plate: PlateDesign | null;
  plateHtml: string | null;
};

const has = <K extends keyof Draft>(d: Draft, k: K) => Object.prototype.hasOwnProperty.call(d, k);

export function effective(r: Reel): Effective {
  const d = r.draft ?? {};
  return {
    onScreenCopy: has(d, 'onScreenCopy') ? d.onScreenCopy! : r.words.onScreenCopy,
    fullStoryCue: has(d, 'fullStoryCue') ? (d.fullStoryCue ?? null) : r.words.fullStoryCue,
    scene: has(d, 'scene') ? d.scene! : r.still.scene,
    grade: has(d, 'grade') ? d.grade! : r.still.grade,
    kling: has(d, 'kling') ? d.kling! : r.motion.kling,
    hook: has(d, 'hook') ? (d.hook ?? null) : r.motion.hook,
    timing: has(d, 'timing') ? d.timing! : r.motion.timing,
    hookSound: has(d, 'hookSound') ? d.hookSound! : r.hookSound,
    plate: has(d, 'plate') ? (d.plate ?? null) : r.plate,
    plateHtml: has(d, 'plateHtml') ? (d.plateHtml ?? null) : (r.plateHtml ?? null),
  };
}

/** True when the draft holds anything render still has to show. */
export function hasDraft(d: Draft | null | undefined): boolean {
  return !!d && Object.keys(d).length > 0;
}

/** What `video_jobs.motion_prompt` records: the hook lines, then the motion lines, then the block the video model got. */
export function readRecord(text: string | null): { hook: Hook | null; routed: Hook | null; timing: HookTiming; kling: string } {
  const s = text ?? '';
  const pick = <T extends string>(re: RegExp, allowed: readonly T[]): T | null => {
    const v = re.exec(s)?.[1];
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : null;
  };
  const hook = pick(/^Hook: (\S+)$/m, HOOKS);
  const lines = s.split('\n');
  const at = lines.findIndex((l) => l.startsWith('Camera:'));
  return {
    hook,
    routed: pick(/^Routed hook: (\S+)$/m, HOOKS) ?? hook,
    timing: pick(/^Hook timing: (\S+)$/m, HOOK_TIMING_IDS) ?? 'double',
    kling: at >= 0 ? lines.slice(at).join('\n') : '',
  };
}

/** The record with new hook lines and the rest kept (a re-composed hook over the same clip). */
export function withHookLines(record: string | null, hook: Hook | null, timing: HookTiming, sfx: string | null): string {
  const rest = (record ?? '').split('\n').filter((l) => !/^(Hook|Routed hook|Hook timing|Hook SFX):/.test(l));
  return [`Hook: ${hook ?? 'none'}`, `Hook timing: ${timing}`, `Hook SFX: ${sfx ?? 'none'}`, ...rest].join('\n');
}

export function filesOf(r: Reel): string[] {
  const raw = r.video.path ? rawKeyFor(r.video.path) : null;
  return [r.video.path, r.still.framePath, r.still.backgroundPath, raw].filter((f): f is string => !!f);
}

/** The clean clip kept beside a reel (same rule as the old path's rawKeyFor). */
export function rawKeyFor(videoPath: string): string | null {
  const plain = /^(.*)\/reel\.mp4$/.exec(videoPath);
  if (plain) return `${plain[1]}/raw.mp4`;
  const m = /^(.*)\/reel\.rev([^/]+)\.mp4$/.exec(videoPath);
  return m ? `${m[1]}/raw.rev${m[2]}.mp4` : null;
}

/**
 * The recipe's content, without row ids that a restore re-creates (a restored still is a COPY of the
 * old frame row, so the idea's newest frame row is the restored one; a restored song is a new pick
 * row naming the same song). Two recipes with the same key show the same reel.
 */
export function recipeKey(r: Reel): string {
  const { still, music, ...rest } = r;
  const { visualJobId: _v, ...stillContent } = still;
  const { pickId: _p, ...song } = music;
  return JSON.stringify(sortKeys({ ...rest, still: stillContent, music: song }));
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  }
  return v;
}

// ---- plate design (G6) ----

const HEX = /^#[0-9a-f]{6}$/i;

/** Validates a plate design; returns the cleaned design or the problems. `{}` = the house plate. */
export function parsePlateDesign(input: unknown): { ok: true; design: PlateDesign } | { ok: false; problems: string[] } {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, problems: ['the brief is not a JSON object of plate settings'] };
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, problems: ['the brief is not a JSON object of plate settings'] };
  const out: PlateDesign = {};
  const problems: string[] = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k === 'fill' || k === 'stroke') {
      if (typeof v === 'string' && HEX.test(v)) out[k] = v.toLowerCase();
      else problems.push(`${k} must be a #rrggbb color`);
      continue;
    }
    if (k in PLATE_LIMITS) {
      const [lo, hi] = PLATE_LIMITS[k as keyof typeof PLATE_LIMITS];
      const n = typeof v === 'number' ? v : Number(v);
      const whole = k === 'max_lines' || k === 'max_chars_per_line' || k === 'font_px' || k === 'text_width_px' || k === 'stroke_px';
      if (!Number.isFinite(n) || n < lo || n > hi || (whole && !Number.isInteger(n))) problems.push(`${k} must be ${whole ? 'a whole number ' : ''}from ${lo} to ${hi}`);
      else (out as Record<string, number>)[k] = n;
      continue;
    }
    problems.push(`${k} is not a plate setting (${[...Object.keys(PLATE_LIMITS), 'fill', 'stroke'].join(', ')})`);
  }
  return problems.length ? { ok: false, problems } : { ok: true, design: out };
}

/** The text engine spec for a design: the house spec with the design's values laid over it. Font and emoji paths made absolute. */
export function plateSpec(base: Record<string, unknown>, design: PlateDesign, engineDir: string, profile: ColorProfile): Record<string, unknown> {
  const spec = JSON.parse(JSON.stringify(base)) as {
    typography: Record<string, unknown>;
    layout: Record<string, unknown>;
    line_breaks: Record<string, unknown>;
    full_story: Record<string, unknown>;
    color_profiles: Record<string, Record<string, unknown>>;
  } & Record<string, unknown>;
  const abs = (p: unknown) => (typeof p === 'string' && !p.startsWith('/') ? `${engineDir}/${p}` : p);
  spec.typography.font_file = abs(spec.typography.font_file);
  spec.full_story.emoji_file = abs(spec.full_story.emoji_file);
  if (design.font_px !== undefined) {
    spec.typography.font_size_px = design.font_px;
    spec.typography.min_font_size_px = Math.min(Number(spec.typography.min_font_size_px), design.font_px);
  }
  if (design.line_height !== undefined) spec.typography.line_height_multiplier = design.line_height;
  if (design.stroke_px !== undefined) spec.typography.stroke_width_px = design.stroke_px;
  if (design.center_y !== undefined) spec.layout.block_center_y_ratio = design.center_y;
  if (design.text_width_px !== undefined) spec.layout.max_text_width_px = design.text_width_px;
  if (design.max_lines !== undefined) spec.line_breaks.max_lines = design.max_lines;
  if (design.max_chars_per_line !== undefined) spec.line_breaks.max_chars_per_line = design.max_chars_per_line;
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const block = spec.color_profiles[profile];
  if (block && design.fill) block.fill_rgb = rgb(design.fill);
  if (block && design.stroke) block.stroke_rgb = rgb(design.stroke);
  return spec;
}
