/**
 * Text on screen kit: making media (paid) and composing the reel (free).
 *
 * makeMedia runs the reel's own visual pipeline steps with every paid call injected (scene writer →
 * image model → band check → words on the still; motion writer → video model), stores the results under
 * NEW keys and records them in the draft. composeReel lays the words, the opening hook and its sound over
 * a clean clip: the old path's relayPlate when the reel uses the house plate and the effect's own sound,
 * the same steps with a custom plate (G6), a hand-edited HTML plate (edit_html) or another sound otherwise.
 * Nothing fails open: a reel without the words, hook or sound a person asked for is an error.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import type { ColorProfile } from '@/lib/reels/visual/color';
import type { BackgroundQa } from '@/lib/reels/visual/engine';
import type { Hook, HookTiming } from '@/lib/reels/visual/hook';
import { parseMotionPrompt, type MotionPrompt } from '@/lib/reels/visual/motion-prompt';
import type { VisualCategory } from '@/lib/reels/visual/scene';
import type { Query } from '@/lib/social/store/pg';

import type { Metered } from '../../descriptions/carousels';
import type { TextOnScreenDeps } from '../../descriptions/text-on-screen';
import { relayPlate } from '../../text-on-screen-plate';
import type { HtmlDesigner, Metered as ToolboxMetered } from '../../toolbox';
import { htmlText } from '../../toolbox/engines/designer';

import { effective, type Draft, type HookSound, type MadeStill, type PlateDesign, type Reel } from './recipe';
import type { ReelStore } from './store';

/** Prices (the old path's figures; lib/revisions/descriptions/text-on-screen.ts). */
import { TEXT_ON_SCREEN_IMAGE_ESTIMATE_USD, TEXT_ON_SCREEN_KLING_USD, TEXT_ON_SCREEN_WRITER_ESTIMATE_USD } from '../../descriptions/text-on-screen';
export const IMAGE_USD = TEXT_ON_SCREEN_IMAGE_ESTIMATE_USD;
export const CLIP_USD = TEXT_ON_SCREEN_KLING_USD;
export const WRITER_USD = TEXT_ON_SCREEN_WRITER_ESTIMATE_USD;
/**
 * One copy-writer call (Sonnet, the cached copy skill and the idea's sources, a few thousand output
 * tokens). Metered at the real price from the response; this figure is only the estimate.
 * PLACEHOLDER: NEEDS TOMMY'S CONFIRMATION.
 */
export const COPY_WRITER_USD = 0.08;

export type RewriteOut = {
  onScreenCopies: string[];
  caption: string;
  callToAction: string;
  viewerStake: string;
  builderRead: string;
  hashtags: string[];
};

export type KitDeps = {
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: import('../../toolbox/engines/bank-then-search').PhotoRoute;
  /** The old path's deps: storage, text engine, ffmpeg, writers, image model, video model, unschedule. Reused as is. */
  media: TextOnScreenDeps;
  store: ReelStore;
  /** The text engine with a custom plate spec: a transparent plate at the clip's size. */
  customPlate: (copy: string, width: number, height: number, profile: ColorProfile, cue: string | null, design: PlateDesign) => Promise<{ png: Buffer; lines: string[]; warnings: string[] }>;
  /** The text engine with a custom plate spec over a still; ok:false = the words do not fit. */
  customFrame: (png: Buffer, copy: string, profile: ColorProfile, cue: string | null, design: PlateDesign) => Promise<{ ok: true; png: Buffer; lines: string[]; warnings: string[] } | { ok: false; error: string }>;
  /** The hand-edited plate's HTML as a transparent PNG at the clip's size (html-plate.ts htmlPlatePng). Free. */
  htmlPlate: (html: string, width: number, height: number) => Promise<Buffer>;
  /** The hand-edited plate's HTML over a still, at the still's size (html-plate.ts htmlOverStill). Free. */
  htmlFrame: (png: Buffer, html: string) => Promise<Buffer>;
  /** edit_html's designer for a brief (one design call). Charges `m`. */
  designHtml: HtmlDesigner;
  /** ONE copy-writer call with the person's brief as its own note. Charges `meter`. */
  rewrite: (q: Query, input: { reel: Reel; brief: string; part: 'words' | 'caption' }, meter: Metered) => Promise<RewriteOut>;
  /** A supplied image's bytes (G1). */
  fetchImage: (url: string) => Promise<Buffer>;
  /** Fit a supplied image to the reel's 9:16 frame (1152×2048 PNG, cover crop). */
  toVertical: (image: Buffer) => Promise<Buffer>;
  /** A signed https link to a stored object. */
  signUrl: (key: string) => Promise<string>;
  /** One frame of a stored video at `atMs`, written to `toPath` (PNG). */
  grabFrame: (videoKey: string, atMs: number, toPath: string) => Promise<void>;
  newId?: () => string;
};

export const newRevId = (deps: KitDeps) => (deps.newId ?? (() => randomUUID().replace(/-/g, '').slice(0, 10)))();

/** Words over a still: the hand-edited HTML plate, the custom one or the house plate. */
export async function frameWith(deps: KitDeps, png: Buffer, copy: string, grade: ColorProfile, cue: string | null, plate: PlateDesign | null, html: string | null = null) {
  if (html) return { ok: true as const, png: await deps.htmlFrame(png, html), lines: [htmlText(html)], warnings: [] as string[] };
  return plate && Object.keys(plate).length ? deps.customFrame(png, copy, grade, cue, plate) : deps.media.renderText(png, copy, grade, cue);
}

export type ComposeInput = {
  clip: string;
  copy: string;
  workDir: string;
  profile: ColorProfile;
  cue: string | null;
  hook: Hook | null;
  timing: HookTiming;
  hookSound: HookSound;
  plate: PlateDesign | null;
  /** The hand-edited plate's HTML: drawn by the browser in place of the text engine. */
  html?: string | null;
};

/** The words, the hook and its sound over a clean clip (G3: a words change re-composes the hook and its sound). */
export async function composeReel(deps: KitDeps, input: ComposeInput): Promise<{ videoPath: string; lines: string[]; warnings: string[]; sfx: string | null }> {
  const custom = !!input.plate && Object.keys(input.plate).length > 0;
  const hand = input.html ?? null;
  if (!hand && !custom && input.hookSound === 'auto') {
    const out = await relayPlate(deps.media.plate, { storedClipPath: input.clip, newCopy: input.copy, workDir: input.workDir, profile: input.profile, fullStoryCue: input.cue, hook: input.hook, timing: input.timing });
    return { videoPath: out.videoPath, lines: out.lines, warnings: out.warnings, sfx: out.sfx };
  }
  const [{ hookSfxPlan }, { SFX_FPS }] = await Promise.all([import('@/lib/reels/sfx/manifest'), import('@/lib/reels/sfx/frame-map')]);
  const p = deps.media.plate;
  const shape = await p.probeVideo(input.clip);
  // The plate alone changes; the hook, its timing and its sound below are the same for every plate.
  const plate = hand
    ? { png: await deps.htmlPlate(hand, shape.width, shape.height), lines: [htmlText(hand)], warnings: [] as string[] }
    : custom
    ? await deps.customPlate(input.copy, shape.width, shape.height, input.profile, input.cue, input.plate!)
    : await p.renderTextPlate(input.copy, shape.width, shape.height, input.profile, input.cue);
  const platePath = path.join(input.workDir, 'kit-plate.png');
  await p.writeFile(platePath, plate.png);
  const outPath = path.join(input.workDir, 'kit-reel.mp4');
  if (input.hook) await p.overlayPlate(input.clip, platePath, outPath, { hook: input.hook, clip: shape, timing: input.timing });
  else await p.overlayStillPlate(input.clip, platePath, outPath);
  const warnings = [...plate.warnings];
  const soundOf: Hook | null = input.hookSound === 'none' ? null : input.hookSound === 'auto' ? input.hook : input.hookSound;
  const plan = hookSfxPlan(soundOf, shape.fps, input.timing, SFX_FPS);
  if (plan.file === null) {
    if (plan.notice) throw new Error(plan.notice);
    return { videoPath: outPath, lines: plate.lines, warnings, sfx: null };
  }
  const soundPath = path.join(input.workDir, 'kit-sfx.mp4');
  await p.muxHookSfx(outPath, path.join(p.sfxDir, plan.file), soundPath);
  return { videoPath: soundPath, lines: plate.lines, warnings, sfx: plan.file };
}

/**
 * Makes what the draft needs, stores it under new keys and returns the new draft (not saved here).
 * image: a new still (from `supplied`, or the scene writer with `sceneHint`, or the effective scene).
 * clip:  a new clean clip from the (new or stored) still: the draft's motion prompt word for word, or the
 *        motion writer (with `motionHint`).
 */
export async function makeMedia(
  deps: KitDeps,
  q: Query,
  r: Reel,
  m: ToolboxMetered,
  opts: { image: boolean; clip: boolean; sceneHint?: string | null; motionHint?: string | null; supplied?: { png: Buffer; from: string } },
): Promise<Draft> {
  const e = effective(r);
  const draft: Draft = { ...r.draft, made: { ...(r.draft.made ?? {}) } };
  let still: MadeStill | undefined = draft.made!.still;
  if (opts.image || opts.supplied) {
    let scene = e.scene;
    let png: Buffer;
    let imagePrompt: string | null = null;
    let usd = 0;
    if (opts.supplied) {
      png = opts.supplied.png;
      scene = `A supplied image (${opts.supplied.from})`;
    } else {
      if (opts.sceneHint) {
        const written = await deps.media.writeScene(
          { story: r.still.story ?? '', category: (r.still.category ?? 'storytelling') as VisualCategory, onScreenText: e.onScreenCopy, recentScenes: await deps.store.recentScenes(q, r), profile: e.grade, hint: opts.sceneHint },
          m,
        );
        if (!written?.trim()) throw new Error('The scene writer returned no new background description.');
        scene = written.trim();
      }
      if (!scene.trim()) throw new Error('This reel has no scene to draw.');
      const { assembleImagePrompt } = await import('@/lib/reels/visual/blocks');
      imagePrompt = assembleImagePrompt(scene, e.grade);
      const spentBefore = m.spent;
      png = (await deps.media.generateBackground(imagePrompt, m)).png;
      usd = m.spent - spentBefore;
    }
    const warnings: string[] = [];
    let qa: BackgroundQa | null = null;
    try {
      qa = await deps.media.checkBackground(png, e.grade);
      if (!qa.pass) warnings.push(`Background check: ${qa.reasons.join('; ') || 'failed the band check'}. Kept anyway.`);
    } catch (err) {
      warnings.push(`Background check did not run: ${err instanceof Error ? err.message : String(err)}`);
    }
    const fit = await frameWith(deps, png, e.onScreenCopy, e.grade, e.fullStoryCue, e.plate, e.plateHtml);
    if (!fit.ok) throw new Error(`The words do not fit this background (${fit.error}).`);
    const id = randomUUID();
    const backgroundPath = `${id}/background.png`;
    const framePath = `${id}/frame.png`;
    await deps.media.storeBuffer(backgroundPath, png, 'image/png');
    await deps.media.storeBuffer(framePath, fit.png, 'image/png');
    const { VISUAL_IMAGE_MODEL } = await import('@/lib/reels/config');
    still = {
      visualJobId: id,
      scene,
      grade: e.grade,
      imagePrompt,
      backgroundPath,
      framePath,
      qa,
      render: { lines: fit.lines, details: null, model: opts.supplied ? 'supplied' : VISUAL_IMAGE_MODEL, colorProfile: e.grade, ...(opts.supplied ? { suppliedFrom: opts.supplied.from } : {}) },
      warnings: [...warnings, ...fit.warnings],
      usd,
      suppliedFrom: opts.supplied?.from ?? null,
    };
    draft.made!.still = still;
    draft.scene = scene;
    delete draft.made!.clip; // a clip from the old still no longer fits
  }
  if (opts.clip || opts.image || opts.supplied) {
    const bgKey = still?.backgroundPath ?? r.still.backgroundPath;
    if (!bgKey) throw new Error('This reel has no stored background image.');
    const scene = still?.scene ?? e.scene;
    let motion: MotionPrompt;
    if (Object.prototype.hasOwnProperty.call(r.draft, 'kling') && !opts.motionHint) motion = parseMotionPrompt(e.kling, e.grade);
    else {
      const png = await deps.media.readObject(bgKey);
      motion = await deps.media.writeMotion({ png, scene, story: r.still.story ?? '', onScreenCopy: e.onScreenCopy, profile: e.grade, hint: opts.motionHint ?? null }, m);
    }
    m.spend(CLIP_USD);
    const clip = await deps.media.kling({ prompt: motion.text, backgroundKey: bgKey, profile: e.grade }, m);
    const id = newRevId(deps);
    const rawKey = `${r.videoId}/raw.rev${id}.mp4`;
    await deps.media.storeBuffer(rawKey, clip.bytes, 'video/mp4');
    draft.made!.clip = { id, rawKey, motion, higgsfieldJobId: clip.jobId, forStill: still?.visualJobId ?? null };
    draft.kling = motion.text;
  }
  delete draft.needs;
  return draft;
}
