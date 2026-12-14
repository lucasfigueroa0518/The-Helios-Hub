/**
 * What the three Stories kits call outside their own code: the renderers, storage, and every model or paid step
 * (each takes the `Metered` wrapper and charges it as it pays). Tests stub all of it; live.ts wires the real pieces
 * lazily, so loading a kit loads no renderer, storage client or model client.
 */
import type { Query } from '@/lib/social/store/pg';
import type { PhotoStory } from '@/lib/news-photos/candidates';
import type { Frame, Photo, StoryVideo } from '@/lib/stories/render/types';
import type { RoaPoolPayload, RoaRound, Truth } from '@/lib/stories/roa/types';
import type { CritterDirection } from '@/lib/stories/trivia/render/critter';
import type { FactCheck, TriviaPoolPayload } from '@/lib/stories/trivia/types';

import type { Metered } from '@/lib/revisions/descriptions/carousels';
import type { HtmlDesignInput } from '@/lib/revisions/toolbox/tools/edit_html';
import type { TriviaOwn } from '@/lib/revisions/kits/ai-trivia/repeats';

export type { Metered };

/** A Morning Download story as the writer and fact check see it: the source's headline, its text and the build's angle. */
export type MdSource = { key: string; headline: string; text: string; angle: string };
/** A story the build passed over (stories.candidates, chosen = false) or a link the person gave. */
export type MdIdea = { key: string; headline: string; url: string; source: string };
/** AI Trivia copy as the writer and the check see it. */
export type TriviaText = { question: string; options: Array<{ letter: 'A' | 'B' | 'C' | 'D'; text: string }>; correct: 'A' | 'B' | 'C' | 'D'; answerLine: string; sources: string[] };
export type SoundEntry = { id: string; file: string; tags: string[]; duration: number };
export type Clip = { role: 'question' | 'answer'; mp4: Buffer; poster: Buffer };

export type StoriesKitDeps = {
  // ── Render and files (no model, no cost) ──
  /** Draw one frame (its own code checks run: fonts, images, fit, bounds, safe zones, contrast). `overlay` is laid on top. */
  renderStill(frame: Frame, overlay?: Buffer | null): Promise<{ jpeg: Buffer; problems: string[] }>;
  /** A Morning Download band-clip frame's MP4 from its layers and its stored clip (render-stage composeStoryFrameVideo). `over`: a PNG that replaces the frame's top layer (a hand-edited frame's HTML). */
  composeStoryVideo(frame: Frame, over?: Buffer): Promise<Buffer>;
  /** AI Trivia's two clips (lib/stories/trivia/render renderTriviaClips: fit, seam, fixed sound, delivery checks). */
  renderTrivia(frames: Frame[]): Promise<{ clips: Clip[]; seamNote?: string }>;
  /** Run ffmpeg with these inputs (name → bytes); `output` is a file name with its extension (out.mp4, poster.jpg); returns its bytes. */
  ffmpeg(args: (files: Record<string, string>) => string[], inputs: Record<string, Buffer>, output: string): Promise<Buffer>;
  /** HTML (1080×1920) to a PNG: a transparent page, or with `opaque` a full frame on its own background (a hand-edited frame; the Stories fonts and local photos load). */
  htmlToPng(html: string, opts?: { opaque?: boolean }): Promise<Buffer>;
  upload(path: string, body: Buffer, type: string): Promise<void>;
  sign(path: string): Promise<string>;
  download(path: string): Promise<Buffer>;
  /** A short id for a new file key. */
  newId(): string;
  /** The type's own un-approve (repository unscheduleSet). */
  unschedule(q: Query, setId: string): Promise<{ ok: boolean; note: string }>;

  // ── Custom design (D5, D6): one model call that writes the layer's HTML from the design system ──
  design(input: { brief: string; guide: string; size: { w: number; h: number }; words: string; image?: string | null }, m: Metered): Promise<{ html: string }>;

  /** edit_html's designer: one model call that changes a frame's current HTML (or redraws it from the brief). Keeps every placeholder. */
  designHtml(input: HtmlDesignInput, m: Metered): Promise<{ html: string }>;

  // ── Morning Download ──
  /** Photo URLs published in the last 20 days (CI-32 ledger). Free. */
  heldPhotos(q: Query): Promise<Set<string>>;
  /** The story's article text (its stories.pool entry, else the page). Free. */
  sourceText(q: Query, story: { key: string; url: string }): Promise<{ text: string; headline: string | null } | null>;
  /** The news writer's Haiku fact check of `words` against the article. */
  factCheck(input: { setId: string; story: MdSource; words: string }, m: Metered): Promise<{ ok: boolean; why: string }>;
  /** One news-writer run (writeStories('md')) for the story; `instruction` rides along. The frame line, or why it was dropped. */
  rewrite(input: { setId: string; story: MdSource; instruction: string }, m: Metered): Promise<{ headline: string } | { dropped: string }>;
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: import('../../toolbox/engines/bank-then-search').PhotoRoute;
  /** An AI-made image, only when the person asks (generate). Default: the live maker; tests stub it. */
  makeImage?: import('../../toolbox/engines/made-image').ImageMaker;
  /** One news photo finder run, band-fitted and stored as the build does (swap_item still uses it); never a photo in `exclude`. */
  findPhoto(input: { setId: string; story: PhotoStory; hint?: string; exclude: ReadonlySet<string> }, m: Metered): Promise<{ photo: Photo | null; log: string[] }>;
  /** A photo the person gave (a link or an upload): fetched, size-checked, band-fitted and stored like a found one. */
  photoFromUrl(input: { setId: string; storyKey: string; url: string; credit: string }, m: Metered): Promise<{ photo: Photo | null; why?: string }>;
  /** The video finder for one story, the clip fitted to the band and stored (lib/stories/video.ts). `url`: that clip. */
  findClip(input: { setId: string; story: { key: string; headline: string; url: string; text: string }; url?: string; exclude: ReadonlySet<string> }, m: Metered): Promise<{ video: StoryVideo; poster: Photo } | null>;
  /** The stories the build passed over for this set, best first (stories.candidates, chosen = false). Free. */
  passedOver(q: Query, setId: string): Promise<MdIdea[]>;

  // ── AI Trivia ──
  /**
   * trivia-check@5 (web search) on the copy, with the earlier questions it must not repeat. `own` is this set's own
   * questions (its pool keys and cell): they are left out of the earlier list, so a set never repeats itself.
   */
  triviaCheck(q: Query, input: { setId: string; text: TriviaText; own: TriviaOwn }, m: Metered): Promise<FactCheck>;
  /** trivia-shorten@1 (the series' rewrite prompt) with the brief as the one thing to change. */
  triviaRewrite(input: { setId: string; text: TriviaText; brief: string }, m: Metered): Promise<TriviaText | null>;
  /** trivia-direct@1: the critter's look and moods for the question. */
  triviaDirect(input: { setId: string; text: TriviaText }, m: Metered): Promise<CritterDirection>;
  /** Open AI Trivia pool questions, best first. Free. */
  triviaPool(q: Query): Promise<TriviaPoolPayload[]>;
  /** A sound library file's bytes. */
  readSound(file: string): Promise<Buffer>;
  /** The Stories sound library (explainers/design/sfx catalog). Free. */
  soundLibrary(): Promise<SoundEntry[]>;

  // ── Real or AI? ──
  /** Open Real or AI? pool images, hardest first, and the keys used by posted sets (other than this one). Free. */
  roaPool(q: Query, setId: string): Promise<{ pool: RoaPoolPayload[]; used: Set<string> }>;
  /** The round image's crop and subject rect (roa/layout.ts) and a URL the renderer can fetch. Free. */
  roaPhoto(p: RoaPoolPayload): Promise<{ photo: Photo; subject?: { top: number; bottom: number; left: number; right: number } }>;
  /** roa-reveal (the series' reveal writer, with the image) for a new effort line; `brief` rides along as a note. */
  roaLine(input: { setId: string; p: RoaPoolPayload; brief: string }, m: Metered): Promise<{ line: string } | { none: string }>;
  /**
   * When the pool has no open image of a round's drawn truth: one image of that truth made the way the daily run makes
   * one (daily.ts runRoaSpec): real, the photo finder (photo bank, then Wikimedia Commons and NASA; free, with licence and
   * credit in its provenance, never a used photo); AI, the series' image model (paid, charged to `m`). Either way it is
   * screened, gets its reveal and is pooled. `like` is the round being replaced (its subject and words), `topic` the
   * person's words. Returns the pooled payload, or null, and what was tried. Optional: without it a swap uses the pool only.
   */
  roaMake?(q: Query, input: { setId: string; truth: Truth; like: RoaRound; topic?: string }, m: Metered): Promise<{ p: RoaPoolPayload | null; tried: string }>;
  /** Mark pool rows used (true) or open again (false). */
  markPool(q: Query, series: 'ai_trivia' | 'real_or_ai', keys: string[], used: boolean): Promise<void>;
  /** A fair coin for a new round's truth (Real or AI? draws each round 50/50). */
  rand(): number;
};
