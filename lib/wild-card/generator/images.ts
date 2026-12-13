/**
 * Pictures for Wild Card posts (build-2-contract.md §3, generator.md G23, G32, G34): the paid and
 * found picture routes the asset makers take, and PictureDeps, the one seam every live call goes
 * through so tests and stub runs never reach a network or a paid service.
 *
 * Routes, by the asset row's tool:
 * - AI image generation, no inputs: generated from the row's `how` (the full prompt) at the frame's
 *   aspect, with no words in the picture.
 * - AI image generation with inputs: blended by the photo-edit model (lib/lfd/cover/fal-image.ts).
 *   Inputs resolve first: an element name → that element's made file; a recognized bank ref → its
 *   file; a path or bank ref → the file; a URL → downloaded.
 * - Verified photo finder (lib/social/photos): people, companies, products; identity is the finder's
 *   own (Wikidata), so it is tried as a person, then a company, then a product.
 * - Photo bank and shared finder (lib/photos): the bank reader plus open archives; the best
 *   candidate is picked by a vision call against the element's `what`.
 * - News photo finder (lib/news-photos): one real press photo for the story whose link (and
 *   headline, the rest of `how`) the row gives. Licence unknown: used once, never banked.
 * - Page and post screenshots (lib/reel-ai-drama/harvest/screens.ts): a live capture of the link
 *   in `how`, cropped to the headline's block when `how` says "headline". Free.
 *
 * Every paid call (a picture made, a vision pick, a search, a news photo find) adds to the post's
 * spend; a row whose next paid call would pass MAX_IMAGE_USD_PER_POST takes its fallback, with the note.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import type { WriterCreate } from '@/lib/stories/writer';
import { addToTally, assertUnderCap, claudeCostUsd, imageBlock, RUN_CACHE_TTL, structuredText, totalInputTokens, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';

import { FRAME_H, FRAME_W, MAX_IMAGE_USD_PER_POST, type MadeAsset } from './post-types';
import type { AssetRow, Charter } from './types';

// ---------- the seam ----------

/** One picture a finder offers, before it is downloaded. */
export interface FoundCandidate {
  url: string;
  /** Tried in order when `url` fails. */
  alt?: string[];
  /** Short credit line (author · licence · source), '' when none. */
  credit: string;
  /** Which finder lane it came from, for the note. */
  lane: string;
  title: string;
}

export interface FinderResult {
  candidates: FoundCandidate[];
  costUsd: number;
  /** One line on what the finder did (shown in the asset note on a miss). */
  note: string;
}

/** A vision call's answer: the best candidate's 0-based index, or null when none will do. */
export interface VisionPick {
  best: number | null;
  note: string;
  costUsd: number;
}

/** Every live call the picture routes make. Built by livePictureDeps; stubPictureDeps for tests and stub runs. */
export interface PictureDeps {
  /** 'live' or 'stub', for notes. */
  label: string;
  /** A new picture from a prompt (AI image generation). PNG bytes. */
  generate(o: { prompt: string; width: number; height: number }): Promise<{ bytes: Buffer; costUsd: number; model: string }>;
  /** One new picture blended from input files by the photo-edit model. */
  blend(o: { prompt: string; files: string[]; width: number; height: number }): Promise<{ bytes: Buffer; costUsd: number; model: string }>;
  /** The verified photo finder: ranked photos of a named person, company or product. */
  findVerified(o: { query: string }): Promise<FinderResult>;
  /** The photo bank and the open archives: ranked photos for a query. */
  findArchive(o: { query: string; what: string; limit: number }): Promise<FinderResult>;
  /** Web image search by name (recognized images). */
  searchImages(o: { query: string; limit: number }): Promise<FinderResult>;
  /** The bytes at a URL; null when it can't be read. */
  download(url: string): Promise<Buffer | null>;
  /** Vision: the candidate that best shows `what` (a model call). */
  pickPicture(o: { what: string; candidates: Buffer[] }): Promise<VisionPick>;
  /** Vision: the candidate that is the same image as the original's slide (or the image known by that name), clean. */
  checkRecognized(o: { name: string; original: Buffer | null; candidates: Buffer[] }): Promise<VisionPick>;
  /** The news photo finder: the story's best real photo, or null with a short reason in `note`. Paid on a miss too. */
  findNews(o: { headline: string; url: string }): Promise<{ photo: { src: string; credit: string; bytes: Buffer } | null; costUsd: number; note: string }>;
  /** A live capture of a page to `out` (PNG); `problem` when what loaded is not the page (an HTTP error, a bot wall). Free. */
  screenshot(o: { url: string; crop: 'headline' | null; out: string }): Promise<{ file: string; width: number; height: number; title: string; problem?: string }>;
  /** What one call is expected to cost, checked against the post's spend before it is made. */
  estimates: { generate: number; blend: number; vision: number; search: number; news: number };
}

// ---------- spend ----------

/** One post's picture spend, against MAX_IMAGE_USD_PER_POST. */
export class PictureSpend {
  usd = 0;
  constructor(readonly capUsd: number = MAX_IMAGE_USD_PER_POST) {}
  allows(estimateUsd: number): boolean {
    return this.usd + estimateUsd <= this.capUsd + 1e-9;
  }
  add(usd: number): void {
    this.usd += Math.max(0, usd);
  }
  get note(): string {
    return `the post's picture budget ($${this.capUsd.toFixed(2)}) would be passed ($${this.usd.toFixed(2)} spent)`;
  }
}

// ---------- shared helpers (assets.ts and critters.ts use them too) ----------

/** What every route needs. `made` holds the files made so far, by element (inputs of a blend read it). */
export interface PictureCtx {
  root: string;
  /** Where the recognized-image bank lives (default: root). A stub run points it at its own lab folder so stand-ins never reach the real bank. */
  bankRoot?: string;
  outDir: string;
  charter: Charter;
  postId: string;
  originalSlides: string[];
  pictures: PictureDeps;
  spend: PictureSpend;
  made: Map<string, MadeAsset[]>;
}

export const safeName = (s: string) => s.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'asset';

const base = (row: AssetRow) => ({ element: row.element, tool: row.tool, frame: null, source: null, costUsd: 0 });

export const fallbackAsset = (row: AssetRow, note: string, costUsd = 0): MadeAsset => ({ ...base(row), status: 'fallback', file: null, width: null, height: null, note, costUsd });
export const composerAsset = (row: AssetRow, note: string): MadeAsset => ({ ...base(row), status: 'composer', file: null, width: null, height: null, note });

/** Width and height of a PNG, JPEG, GIF, WebP or SVG; null when the bytes don't say. */
export function imageSize(bytes: Uint8Array, ext = ''): { width: number; height: number } | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 10 && b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length >= 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = b[i + 1]!;
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  if (ext === '.svg' || b.toString('utf8', 0, Math.min(b.length, 512)).includes('<svg')) {
    const head = b.toString('utf8', 0, Math.min(b.length, 4096));
    const w = /<svg[^>]*\swidth="([\d.]+)/.exec(head);
    const h = /<svg[^>]*\sheight="([\d.]+)/.exec(head);
    if (w && h) return { width: Math.round(Number(w[1])), height: Math.round(Number(h[1])) };
    const vb = /viewBox="[\d.\-]+[ ,]+[\d.\-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/.exec(head);
    if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
  }
  return null;
}

/** The raster extension the bytes really are; null for anything Chrome can't show as is. */
export function rasterExt(bytes: Uint8Array): '.png' | '.jpg' | '.gif' | '.webp' | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return '.png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return '.gif';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return '.webp';
  return null;
}

/**
 * Write picture bytes to `dir/<name>.<ext>`: kept as they are when Chrome can show them, else
 * converted to PNG. Null when the bytes are not a picture.
 */
export async function savePicture(dir: string, name: string, bytes: Buffer): Promise<{ file: string; width: number; height: number } | null> {
  await mkdir(dir, { recursive: true });
  let out = bytes;
  let ext = rasterExt(bytes);
  if (!ext) {
    try {
      const sharp = (await import('sharp')).default;
      out = await sharp(bytes).png().toBuffer();
      ext = '.png';
    } catch {
      return null;
    }
  }
  let size = imageSize(out, ext);
  if (!size) {
    try {
      const sharp = (await import('sharp')).default;
      const m = await sharp(out).metadata();
      if (m.width && m.height) size = { width: m.width, height: m.height };
    } catch {
      return null;
    }
  }
  if (!size) return null;
  const file = path.join(dir, `${safeName(name)}${ext}`);
  await writeFile(file, out);
  return { file, ...size };
}

/** A picture as a vision input: upright, flattened on white, at most 1024 px, JPEG. Null when unreadable. */
export async function visionJpeg(bytes: Buffer): Promise<Buffer | null> {
  try {
    const sharp = (await import('sharp')).default;
    return await sharp(bytes).rotate().flatten({ background: '#ffffff' }).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    return null;
  }
}

/** The element's line on the first frame it appears on (what it must show); '' when it is on none. */
export function elementWhat(charter: Charter, element: string): string {
  for (const f of charter.frames.frames) {
    const el = f.elements.find((e) => e.name === element);
    if (el) return el.what;
  }
  return '';
}

const errLine = (err: unknown) => (err instanceof Error ? err.message.split('\n')[0]! : String(err)).slice(0, 200);

// ---------- the routes ----------

/** Generated pictures fill the frame's aspect: 1088×1360 is 4:5 like 1080×1350, both edges multiples of 16. */
export const PICTURE_W = 1088;
export const PICTURE_H = Math.round((PICTURE_W * FRAME_H) / FRAME_W / 16) * 16;
/** The photo-edit model takes at most this many inputs (FAL_MAX_REFERENCES). */
export const MAX_BLEND_INPUTS = 6;
/** Candidates the photo bank route downloads for the vision pick. */
export const ARCHIVE_CANDIDATES = 4;

/** Said after every generated picture's prompt (the post's words are set over it by the composer). */
export const NO_WORDS_LINE = 'No words, letters or numbers anywhere in the picture.';

/** Said after every blend's prompt: its inputs may carry letters (a logo's wordmark), which stay as given. */
export const BLEND_WORDS_LINE = 'Add no words, letters or numbers of your own; keep any the given images hold exactly as they are.';

const promptOf = (how: string) => `${how.trim()}\n\n${NO_WORDS_LINE}`;
const blendPromptOf = (how: string) => `${how.trim()}\n\n${BLEND_WORDS_LINE}`;

/** A paid picture this post already made in an earlier attempt (same folder, same element): reused, never paid twice. */
async function madeBefore(ctx: PictureCtx, row: AssetRow): Promise<MadeAsset | null> {
  const dir = path.join(ctx.outDir, 'assets');
  const names = await readdir(dir).catch(() => [] as string[]);
  const hit = names.find((n) => path.parse(n).name === safeName(row.element));
  if (!hit) return null;
  const file = path.join(dir, hit);
  const size = imageSize(await readFile(file), path.extname(hit).toLowerCase());
  if (!size) return null;
  return { ...base(row), status: 'ready', file, ...size, note: 'reused the picture this post made in an earlier attempt (not paid again)', costUsd: 0 };
}

/** AI image generation, no inputs: one picture from the row's prompt at the frame's aspect. */
export async function generatedPicture(ctx: PictureCtx, row: AssetRow): Promise<MadeAsset> {
  if (row.inputs.length) return blendedPicture(ctx, row);
  const again = await madeBefore(ctx, row);
  if (again) return again;
  if (!row.how.trim()) return fallbackAsset(row, 'the row gives no prompt to generate from');
  if (!ctx.spend.allows(ctx.pictures.estimates.generate)) return fallbackAsset(row, ctx.spend.note);
  let made: Awaited<ReturnType<PictureDeps['generate']>>;
  try {
    made = await ctx.pictures.generate({ prompt: promptOf(row.how), width: PICTURE_W, height: PICTURE_H });
  } catch (err) {
    return fallbackAsset(row, `the picture was not generated (${errLine(err)})`);
  }
  ctx.spend.add(made.costUsd);
  const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, made.bytes);
  if (!saved) return fallbackAsset(row, 'the generated picture could not be read', made.costUsd);
  return { ...base(row), status: 'ready', ...saved, note: `generated by ${made.model} at ${PICTURE_W}×${PICTURE_H} from the row's prompt`, costUsd: made.costUsd };
}

const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());

/** One blend input as a file: an element's made file, a recognized bank entry, a path, or a URL. */
async function resolveInput(ctx: PictureCtx, input: string, i: number, recognizedFile: (ref: string) => Promise<string | null>): Promise<string | null> {
  const ref = input.trim();
  const made = ctx.made.get(ref)?.find((a) => a.status === 'ready' && a.file);
  if (made?.file) return made.file;
  const bankFile = await recognizedFile(ref);
  if (bankFile) return bankFile;
  if (isUrl(ref)) {
    const bytes = await ctx.pictures.download(ref);
    if (!bytes) return null;
    const saved = await savePicture(path.join(ctx.outDir, 'assets', 'inputs'), `input-${i + 1}`, bytes);
    return saved?.file ?? null;
  }
  for (const p of [ref, path.join(ctx.root, ref)]) {
    try {
      if (path.isAbsolute(p) && (await stat(p)).isFile()) return p;
    } catch {
      // not a file here
    }
  }
  return null;
}

/** AI image generation with inputs: the inputs blended into one new picture by the photo-edit model. */
export async function blendedPicture(ctx: PictureCtx, row: AssetRow, recognizedFile: (ref: string) => Promise<string | null> = async () => null): Promise<MadeAsset> {
  if (row.inputs.length > MAX_BLEND_INPUTS) return fallbackAsset(row, `a blend takes at most ${MAX_BLEND_INPUTS} inputs; the row names ${row.inputs.length}`);
  const again = await madeBefore(ctx, row);
  if (again) return again;
  const files: string[] = [];
  for (const [i, input] of row.inputs.entries()) {
    const file = await resolveInput(ctx, input, i, recognizedFile);
    if (!file) return fallbackAsset(row, `the blend's input "${input}" could not be found (no made element, bank file, path or URL by that name)`);
    files.push(file);
  }
  if (!ctx.spend.allows(ctx.pictures.estimates.blend)) return fallbackAsset(row, ctx.spend.note);
  let made: Awaited<ReturnType<PictureDeps['blend']>>;
  try {
    made = await ctx.pictures.blend({ prompt: blendPromptOf(row.how), files, width: PICTURE_W, height: PICTURE_H });
  } catch (err) {
    return fallbackAsset(row, `the blend was not made (${errLine(err)})`);
  }
  ctx.spend.add(made.costUsd);
  const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, made.bytes);
  if (!saved) return fallbackAsset(row, 'the blended picture could not be read', made.costUsd);
  return { ...base(row), status: 'ready', ...saved, note: `blended by ${made.model} from ${row.inputs.join(', ')}`, source: `blend of ${files.map((f) => path.basename(f)).join(', ')}`, costUsd: made.costUsd };
}

/** The first candidate that downloads and reads as a picture, saved as the element's file. */
async function firstThatLoads(ctx: PictureCtx, row: AssetRow, cands: FoundCandidate[]): Promise<{ cand: FoundCandidate; url: string; saved: { file: string; width: number; height: number } } | null> {
  for (const cand of cands) {
    for (const url of [cand.url, ...(cand.alt ?? [])]) {
      const bytes = await ctx.pictures.download(url);
      if (!bytes) continue;
      const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, bytes);
      if (saved) return { cand, url, saved };
    }
  }
  return null;
}

/** The verified photo finder: the first ranked photo that loads (identity is the finder's own check). */
export async function verifiedPhoto(ctx: PictureCtx, row: AssetRow): Promise<MadeAsset> {
  let found: FinderResult;
  try {
    found = await ctx.pictures.findVerified({ query: row.how.trim() });
  } catch (err) {
    return fallbackAsset(row, `the verified photo finder failed (${errLine(err)})`);
  }
  ctx.spend.add(found.costUsd);
  if (!found.candidates.length) return fallbackAsset(row, `the verified photo finder found no photo for "${row.how.trim()}" (${found.note})`, found.costUsd);
  const got = await firstThatLoads(ctx, row, found.candidates);
  if (!got) return fallbackAsset(row, `none of the verified photo finder's ${found.candidates.length} photos could be downloaded`, found.costUsd);
  return { ...base(row), status: 'ready', ...got.saved, note: `verified photo finder (${got.cand.lane}): ${got.cand.title || 'photo'}${got.cand.credit ? `; credit "${got.cand.credit}"` : ''}`, source: got.url, costUsd: found.costUsd };
}

/** The photo bank and the open archives: up to ARCHIVE_CANDIDATES candidates, the best picked by vision against the element's line. */
export async function archivePhoto(ctx: PictureCtx, row: AssetRow): Promise<MadeAsset> {
  const what = elementWhat(ctx.charter, row.element) || row.how;
  let found: FinderResult;
  try {
    found = await ctx.pictures.findArchive({ query: row.how.trim(), what, limit: ARCHIVE_CANDIDATES });
  } catch (err) {
    return fallbackAsset(row, `the photo bank and archives failed (${errLine(err)})`);
  }
  let cost = found.costUsd;
  ctx.spend.add(found.costUsd);
  const loaded: { cand: FoundCandidate; url: string; bytes: Buffer; jpeg: Buffer }[] = [];
  for (const cand of found.candidates.slice(0, ARCHIVE_CANDIDATES)) {
    for (const url of [cand.url, ...(cand.alt ?? [])]) {
      const bytes = await ctx.pictures.download(url);
      const jpeg = bytes ? await visionJpeg(bytes) : null;
      if (bytes && jpeg) {
        loaded.push({ cand, url, bytes, jpeg });
        break;
      }
    }
  }
  if (!loaded.length) return fallbackAsset(row, `the photo bank and archives found no photo for "${row.how.trim()}" (${found.note})`, cost);
  if (!ctx.spend.allows(ctx.pictures.estimates.vision)) return fallbackAsset(row, ctx.spend.note, cost);
  let pick: VisionPick;
  try {
    pick = await ctx.pictures.pickPicture({ what, candidates: loaded.map((l) => l.jpeg) });
  } catch (err) {
    return fallbackAsset(row, `the vision pick failed (${errLine(err)})`, cost);
  }
  ctx.spend.add(pick.costUsd);
  cost += pick.costUsd;
  const best = pick.best === null ? null : loaded[pick.best];
  if (!best) return fallbackAsset(row, `none of the ${loaded.length} photos shows "${what}" (vision: ${pick.note})`, cost);
  const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, best.bytes);
  if (!saved) return fallbackAsset(row, 'the picked photo could not be saved', cost);
  return { ...base(row), status: 'ready', ...saved, note: `photo bank and archives (${best.cand.lane}), picked by vision from ${loaded.length}: ${pick.note}${best.cand.credit ? `; credit "${best.cand.credit}"` : ''}`, source: best.url, costUsd: cost };
}

/** The first http(s) link in `how`, without the sentence punctuation or unmatched bracket after it; null when there is none. */
export function firstLink(how: string): string | null {
  let url = /https?:\/\/[^\s<>"'`]+/i.exec(how)?.[0];
  if (!url) return null;
  const count = (c: string) => url!.split(c).length - 1;
  for (;;) {
    const last = url[url.length - 1]!;
    const unmatched = (last === ')' && count('(') < count(')')) || (last === ']' && count('[') < count(']'));
    if (!/[.,;:!?]/.test(last) && !unmatched) break;
    url = url.slice(0, -1);
  }
  return /^https?:\/\/[^/\s]/i.test(url) ? url : null;
}

/** `how` with its link taken out: the words around it, tidied ('' when there are none). */
const withoutLink = (how: string, url: string) =>
  how
    .replace(url, ' ')
    .replace(/\(\s*\)|\[\s*\]|<\s*>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:|–—-]+|[\s.,;:|–—-]+$/g, '');

/** The news photo finder: the best real photo for the story at the link in `how` (the rest of `how` is its headline). */
export async function newsPhoto(ctx: PictureCtx, row: AssetRow): Promise<MadeAsset> {
  const url = firstLink(row.how);
  if (!url) return fallbackAsset(row, "a news photo row needs the story's link in how");
  const again = await madeBefore(ctx, row);
  if (again) return again;
  const headline = withoutLink(row.how, url) || row.element;
  if (!ctx.spend.allows(ctx.pictures.estimates.news)) return fallbackAsset(row, ctx.spend.note);
  let found: Awaited<ReturnType<PictureDeps['findNews']>>;
  try {
    found = await ctx.pictures.findNews({ headline, url });
  } catch (err) {
    return fallbackAsset(row, `the news photo finder failed (${errLine(err)})`);
  }
  ctx.spend.add(found.costUsd);
  if (!found.photo) return fallbackAsset(row, `the news photo finder found no photo for "${headline}" (${found.note})`, found.costUsd);
  const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, found.photo.bytes);
  if (!saved) return fallbackAsset(row, 'the news photo could not be read', found.costUsd);
  return { ...base(row), status: 'ready', ...saved, note: `news photo finder: ${found.photo.credit}; licence unknown, used once, never banked`, source: found.photo.src, costUsd: found.costUsd };
}

/** Page and post screenshots: a live capture of the link in `how`, cropped to the headline's block when `how` says "headline". Free. */
export async function pageScreenshot(ctx: PictureCtx, row: AssetRow): Promise<MadeAsset> {
  const url = firstLink(row.how);
  if (!url) return fallbackAsset(row, "a screenshot row needs the page's link in how");
  // The words around the link decide the crop, so a link like /headline-news/ doesn't.
  const crop = /\bheadline\b/i.test(withoutLink(row.how, url)) ? 'headline' : null;
  const out = path.join(ctx.outDir, 'assets', `${safeName(row.element)}.png`);
  let shot: Awaited<ReturnType<PictureDeps['screenshot']>>;
  try {
    shot = await ctx.pictures.screenshot({ url, crop, out });
  } catch (err) {
    return fallbackAsset(row, `the screenshot of ${url} failed (${errLine(err)})`);
  }
  if (shot.problem) {
    // An error page or a bot wall: its file must not pass for this element's picture in a later attempt.
    await rm(out, { force: true }).catch(() => undefined);
    return fallbackAsset(row, `the screenshot of ${url} is not the page (${shot.problem})`);
  }
  const at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return { ...base(row), status: 'ready', file: shot.file, width: shot.width, height: shot.height, note: `screenshot of ${shot.title}, captured ${at}`, source: url, costUsd: 0 };
}

// ---------- vision calls ----------

export const PICTURE_VISION_MODEL = 'claude-sonnet-5-5';
const VISION_MAX_TOKENS = 1_500;

export const PICK_SYSTEM = `You pick the picture for one element of an Instagram post. You get the line that says what the element must show, then the candidate pictures, numbered from 1 in the order shown.

- Pick the candidate that shows what the line asks for most clearly, at a size and framing a phone screen can read.
- A candidate with added captions, a watermark or a border that isn't part of the photo is not usable.
- When no candidate shows it, answer 0.

Answer with the number of the best candidate (0 for none) and one short line saying why.`;

export const RECOGNIZED_SYSTEM = `You check copies of a recognized image: a known meme, reaction image or iconic picture that viewers know by its common name. You get the name, then the slide of the original post that uses it when there is one, then the candidates, numbered from 1 in the order shown.

For each candidate decide:
- same: it is the same image as the one on the original's slide (the same photo or drawing, not a look-alike, a remake or another frame of it; a different crop or size is still the same image). With no slide, it is the image people know by that name.
- clean: it carries nothing added to the image itself: no captions or text laid over it, no watermark, no border, no other pictures beside it.

Then name the best candidate that is both same and clean (0 when none is), and say why in one short line.`;

const PICK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['best', 'why'],
  properties: { best: { type: 'integer', description: '1-based number of the best candidate; 0 for none.' }, why: { type: 'string' } },
};

const RECOGNIZED_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates', 'best', 'why'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'same', 'clean', 'note'],
        properties: { n: { type: 'integer' }, same: { type: 'boolean' }, clean: { type: 'boolean' }, note: { type: 'string' } },
      },
    },
    best: { type: 'integer', description: '1-based number of the best candidate that is same and clean; 0 for none.' },
    why: { type: 'string' },
  },
};

/** One structured vision call: the static system cached, the images and the per-request text after it. */
async function visionCall(o: { create: MessagesCreate; model: string; system: string; user: Anthropic.ContentBlockParam[]; schema: Record<string, unknown>; tally?: SpendTally; capUsd?: number; label: string }): Promise<{ json: unknown; costUsd: number }> {
  assertUnderCap(o.tally, o.capUsd, o.label);
  // SDK 0.65 does not type output_config; the API accepts format here.
  const request = {
    model: o.model,
    max_tokens: VISION_MAX_TOKENS,
    system: cachedSystemText(o.system, RUN_CACHE_TTL),
    messages: [{ role: 'user', content: o.user }],
    output_config: { format: { type: 'json_schema', schema: o.schema } },
  } as unknown as Anthropic.MessageCreateParamsNonStreaming;
  const message = await o.create(request);
  const costUsd = claudeCostUsd(o.model, message.usage, RUN_CACHE_TTL);
  addToTally(o.tally, totalInputTokens(message.usage), message.usage.output_tokens ?? 0, costUsd);
  return { json: JSON.parse(structuredText(message)), costUsd };
}

const numbered = (images: Buffer[]): Anthropic.ContentBlockParam[] => images.flatMap((b, i) => [{ type: 'text' as const, text: `Candidate ${i + 1}:` }, imageBlock(b)]);

/** The 0-based index a 1-based answer names, or null for 0 or out of range. */
const indexOf = (n: unknown, count: number): number | null => (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : null);

export async function livePickPicture(o: { create: MessagesCreate; tally?: SpendTally; capUsd?: number; model?: string }, req: { what: string; candidates: Buffer[] }): Promise<VisionPick> {
  const { json, costUsd } = await visionCall({
    create: o.create,
    model: o.model ?? PICTURE_VISION_MODEL,
    system: PICK_SYSTEM,
    user: [{ type: 'text', text: `What the element must show: ${req.what}` }, ...numbered(req.candidates)],
    schema: PICK_SCHEMA,
    tally: o.tally,
    capUsd: o.capUsd,
    label: 'Picture pick',
  });
  const j = json as { best?: unknown; why?: unknown };
  return { best: indexOf(j.best, req.candidates.length), note: String(j.why ?? '').trim(), costUsd };
}

export async function liveCheckRecognized(o: { create: MessagesCreate; tally?: SpendTally; capUsd?: number; model?: string }, req: { name: string; original: Buffer | null; candidates: Buffer[] }): Promise<VisionPick> {
  const { json, costUsd } = await visionCall({
    create: o.create,
    model: o.model ?? PICTURE_VISION_MODEL,
    system: RECOGNIZED_SYSTEM,
    user: [
      { type: 'text', text: `The recognized image: ${req.name}` },
      ...(req.original ? [{ type: 'text' as const, text: "The original post's slide:" }, imageBlock(req.original)] : [{ type: 'text' as const, text: 'No slide of the original is given.' }]),
      ...numbered(req.candidates),
    ],
    schema: RECOGNIZED_SCHEMA,
    tally: o.tally,
    capUsd: o.capUsd,
    label: 'Recognized image check',
  });
  const j = json as { best?: unknown; why?: unknown; candidates?: { n?: unknown; same?: unknown; clean?: unknown }[] };
  let best = indexOf(j.best, req.candidates.length);
  // Code holds the model to its own verdicts: the best must be judged both same and clean.
  const verdict = best === null ? undefined : (j.candidates ?? []).find((c) => c.n === best! + 1);
  if (best !== null && !(verdict?.same === true && verdict.clean === true)) best = null;
  return { best, note: String(j.why ?? '').trim(), costUsd };
}

// ---------- live deps ----------

/** fal's photo-edit queue (lib/lfd/cover/fal-image.ts), at a portrait size for the feed frame. */
async function falBlend(apiKey: string, http: typeof fetch, prompt: string, files: string[]): Promise<{ bytes: Buffer; costUsd: number; model: string }> {
  const fal = await import('@/lib/lfd/cover/fal-image');
  const images = await Promise.all(files.map(async (f) => fal.referenceDataUri(await readFile(f))));
  const falImage = { apiKey, fetch: (input: string, init?: RequestInit) => http(input, init) };
  const body = { ...fal.falCoverInput(prompt, images), image_size: 'portrait_4_3' };
  const res = await http(`https://queue.fal.run/${fal.FAL_COVER_MODEL}`, { method: 'POST', headers: { authorization: `Key ${apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const queued = (await res.json().catch(() => null)) as { request_id?: string; status_url?: string; response_url?: string } | null;
  if (!res.ok || !queued?.request_id) throw new Error(`fal rejected the blend (${res.status})`);
  const requestUrl = `https://queue.fal.run/${fal.FAL_COVER_MODEL}/requests/${queued.request_id}`;
  const url = await fal.waitForImage(falImage, { statusUrl: queued.status_url ?? `${requestUrl}/status`, responseUrl: queued.response_url ?? requestUrl });
  const out = await http(url);
  if (!out.ok) throw new Error(`the blend's result could not be downloaded (${out.status})`);
  return { bytes: Buffer.from(await out.arrayBuffer()), costUsd: fal.FAL_COVER_IMAGE_USD, model: fal.FAL_COVER_MODEL };
}

/**
 * The live picture deps. Every network module loads only inside a call, so building these costs
 * nothing and tests never reach them. `create` is make-post's Anthropic create (the vision picks,
 * and the news photo finder's Haiku brief and AI check); OPENAI_API_KEY generates, FAL_API_KEY
 * blends, SERPER_API_KEY searches, TYPESAFE_API_KEY grades news photos (Jev); the photo bank is
 * read through its own reader with SELECT-only statements. Screenshots run a local headless Chromium.
 */
export function livePictureDeps(o: { create: MessagesCreate; tally?: SpendTally; capUsd?: number; env?: NodeJS.ProcessEnv; http?: typeof fetch; model?: string }): PictureDeps {
  const env = o.env ?? process.env;
  const http = o.http ?? fetch;
  return {
    label: 'live',
    // news: one Serper search ($0.001), Jev grades of up to 9 candidates (~$0.0001 each at $0.042/MTok input),
    // a Haiku brief (~$0.001) and 1-3 Haiku AI checks on the pick (~$0.002 each): ~$0.005 typical, ~$0.01 at most.
    estimates: { generate: 0.07, blend: 0.1, vision: 0.03, search: 0.001, news: 0.01 },
    async generate({ prompt, width, height }) {
      const { generateMakeImage, MAKE_MODEL } = await import('@/lib/reel-ai-drama/render/make');
      const r = await generateMakeImage({ prompt, size: `${width}x${height}` });
      return { bytes: r.png, costUsd: r.usage.usd, model: MAKE_MODEL };
    },
    async blend({ prompt, files }) {
      const key = env.FAL_API_KEY?.trim();
      if (!key) throw new Error('FAL_API_KEY is not set');
      return falBlend(key, http, prompt, files);
    },
    async findVerified({ query }) {
      const { newSearchContext, searchVisual } = await import('@/lib/social/photos/find');
      const { minimalBrief } = await import('@/lib/stories/photos');
      const { createJevAsk } = await import('@/lib/social/jev/client');
      const jev = createJevAsk();
      const steps: string[] = [];
      for (const kind of ['person', 'company', 'product'] as const) {
        const subjects = kind === 'person' ? [{ name: query, type: 'person' as const }] : kind === 'company' ? [{ name: query, type: 'organization' as const }] : [];
        const ctx = newSearchContext(minimalBrief({ kind, query, subjects, storyDate: null, sourceUrls: [], exclude: new Set() }), []);
        const r = await searchVisual({ kind, query }, ctx, { jev, http });
        steps.push(`${kind}: ${r.candidates.length}`);
        if (r.candidates.length) {
          return {
            candidates: r.candidates.map((c) => ({ url: c.url, credit: c.credit, lane: `${kind}, ${c.lane}`, title: c.title || c.subject || '' })),
            costUsd: 0,
            note: steps.join('; '),
          };
        }
      }
      return { candidates: [], costUsd: 0, note: steps.join('; ') };
    },
    async findArchive({ query, what, limit }) {
      const { findPhotos } = await import('@/lib/photos/find');
      const { PHOTO_PROFILES } = await import('@/lib/photos/profiles');
      let bank: import('@/lib/media-library/reader').BankReader | null = null;
      if (env.DATABASE_URL) {
        const { createBankReader } = await import('@/lib/media-library/reader');
        const { selectOnly } = await import('./lookups');
        const { liveHubQuery } = await import('@/lib/social-hub/db');
        bank = createBankReader({ query: selectOnly(liveHubQuery) });
      }
      const profile = { ...PHOTO_PROFILES.carousel, licence: 'open_or_government' as const, sources: 'archives' as const };
      const need = { id: 'wild-card', headline: what, brief: what, copy: '', query, kind: 'thematic', subjects: [], storyUrls: [], sourceName: null, storyDate: null, specificity: 'aesthetic' as const };
      const got = await findPhotos([need], profile, { now: () => new Date(), fetch: http, bank }, { exclude: new Set(), budget: { usd: 0, capUsd: 0 }, limit });
      const finds = got.found?.[0] ?? [];
      return {
        candidates: finds.map((f) => ({ url: f.imageUrl, alt: f.alt, credit: [f.credit, f.licence].filter(Boolean).join(' · '), lane: f.source, title: f.title ?? '' })),
        costUsd: 0,
        note: (got.traces[0] ?? []).slice(-2).join('; ') || 'no trace',
      };
    },
    async searchImages({ query, limit }) {
      const key = env.SERPER_API_KEY?.trim();
      if (!key) throw new Error('SERPER_API_KEY is not set');
      const { serperImages, SERPER_USD } = await import('@/lib/news-photos/candidates');
      const urls = (await serperImages(key, http)(query)).slice(0, limit);
      return { candidates: urls.map((url) => ({ url, credit: '', lane: 'web search', title: '' })), costUsd: SERPER_USD, note: `${urls.length} results` };
    },
    async download(url) {
      const { fetchImageLive } = await import('@/lib/news-photos/candidates');
      return fetchImageLive(http)(url);
    },
    pickPicture: (req) => livePickPicture(o, req),
    checkRecognized: (req) => liveCheckRecognized(o, req),
    async findNews({ headline, url }) {
      const [{ TypeSafeClient }, np] = await Promise.all([import('@typesafe-ai/sdk'), import('@/lib/news-photos')]);
      const jev = new TypeSafeClient({ defaultHeaders: { 'TypeSafe-Danger-Zone-Images': 'true' } }) as unknown as import('@/lib/news-photos').PhotoJev;
      const key = env.SERPER_API_KEY?.trim();
      const fetchImage = np.fetchImageLive(http);
      // The finder's own Haiku calls (cached system and tool, lib/news-photos/brief.ts) through make-post's create.
      const create: WriterCreate = (params) => o.create(params as unknown as Anthropic.MessageCreateParamsNonStreaming);
      // No used-photo ledger: Wild Card uses each news photo once and never banks it.
      const r = await np.findStoryPhoto({ id: 'wild-card', headline, text: '', url, duplicateUrls: [] }, { create, jev, serper: key ? np.serperImages(key, http) : null, fetchImage, readPage: np.readPageImages() });
      if (!r.pick || r.tier === 'none') return { photo: null, costUsd: r.costUsd, note: [`tier ${r.tier}`, ...r.log.slice(-2).map((l) => l.slice(0, 160))].join('; ') };
      // The full-size original, as the photo band takes it (bandPhotoFor); the pick's graded copy (at most 1024 px) when it won't load again.
      const bytes = (await fetchImage(r.pick.src)) ?? r.pick.jpeg;
      return { photo: { src: r.pick.src, credit: r.pick.credit, bytes }, costUsd: r.costUsd, note: `tier ${r.tier}` };
    },
    async screenshot({ url, crop, out }) {
      const { playwrightScreenshot } = await import('@/lib/reel-ai-drama/harvest/screens');
      const capture = playwrightScreenshot();
      try {
        const shot = await capture.screenshot(url, { out, phrases: [], ...(crop ? { crop } : {}) });
        return { file: shot.file, width: shot.width, height: shot.height, title: shot.title, ...(shot.problem ? { problem: shot.problem } : {}) };
      } finally {
        await capture.close().catch(() => undefined);
      }
    },
  };
}

// ---------- stub deps ----------

export interface StubPictureOptions {
  /** What each paid call (generate, blend, vision, a news photo find) costs; 0 by default. */
  usdPerCall?: number;
  /** False: the vision calls pick none. */
  visionPicks?: boolean;
  /** True: every finder and search comes back empty (the news photo finder too). */
  findNothing?: boolean;
  /** Set: every screenshot comes back with this problem (an error page, a bot wall). */
  pageProblem?: string;
}

/** A plain PNG of one colour (sharp, in memory): the stub's "picture". */
export async function stubPng(width: number, height: number, rgb: [number, number, number]): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  return sharp({ create: { width, height, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();
}

/** Offline picture deps: plain PNGs, canned finds and captures, vision picks the first candidate. Nothing leaves the process. */
export function stubPictureDeps(opt: StubPictureOptions = {}): PictureDeps {
  const usd = opt.usdPerCall ?? 0;
  const picks = opt.visionPicks !== false;
  const empty = opt.findNothing === true;
  const found = (lane: string, n: number, slug: string): FinderResult => ({
    candidates: empty ? [] : Array.from({ length: n }, (_, i) => ({ url: `stub://${lane}/${slug}/${i + 1}`, credit: 'Stub credit', lane, title: `${slug} ${i + 1}` })),
    costUsd: 0,
    note: empty ? 'the stub finds nothing' : `${n} stub results`,
  });
  const slug = (s: string) => safeName(s.toLowerCase()).slice(0, 40);
  return {
    label: 'stub',
    estimates: { generate: usd, blend: usd, vision: usd, search: 0, news: usd },
    findNews: async ({ headline }) =>
      empty
        ? { photo: null, costUsd: usd, note: 'tier none; the stub finds nothing' }
        : { photo: { src: `stub://news/${slug(headline)}`, credit: 'Stub credit', bytes: await stubPng(1200, 800, [40, 70, 110]) }, costUsd: usd, note: 'tier good' },
    // A 1080×1920 page like the live capture's, or a 1080×480 headline block when cropped.
    screenshot: async ({ url, crop, out }) => {
      const [width, height] = crop === 'headline' ? [1080, 480] : [1080, 1920];
      await mkdir(path.dirname(out), { recursive: true });
      await writeFile(out, await stubPng(width, height, [240, 240, 240]));
      return { file: out, width, height, title: `Stub page: ${url}`, ...(opt.pageProblem ? { problem: opt.pageProblem } : {}) };
    },
    generate: async ({ width, height }) => ({ bytes: await stubPng(width, height, [255, 94, 26]), costUsd: usd, model: 'stub-image' }),
    blend: async ({ width, height }) => ({ bytes: await stubPng(width, height, [19, 133, 16]), costUsd: usd, model: 'stub-edit' }),
    findVerified: async ({ query }) => found('verified', 2, slug(query)),
    findArchive: async ({ query, limit }) => found('archive', Math.min(limit, 3), slug(query)),
    searchImages: async ({ query, limit }) => found('search', Math.min(limit, 3), slug(query)),
    download: async (url) => (url.startsWith('stub://') ? stubPng(800, 800, [128, 128, 128]) : null),
    pickPicture: async ({ candidates }) => ({ best: picks && candidates.length ? 0 : null, note: picks ? 'the stub picks the first' : 'the stub picks none', costUsd: usd }),
    checkRecognized: async ({ candidates }) => ({ best: picks && candidates.length ? 0 : null, note: picks ? 'the stub passes the first' : 'the stub passes none', costUsd: usd }),
  };
}
