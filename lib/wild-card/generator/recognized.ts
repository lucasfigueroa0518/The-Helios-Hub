/**
 * Recognized images (build-2-contract.md §3, generator.md G32): any image an original relies on
 * because viewers recognize it (a known meme, a reaction image, an iconic picture) is found once by
 * its common name and kept in a shared bank every later post reuses. It is never the original's own
 * file.
 *
 * Files live under `.wild-card/recognized/` (gitignored): `bank.json` (RecognizedEntry[]),
 * `files/<slug>.<ext>` and `wanted.json` (the names no run could find, for Lucas to drop a file for).
 *
 * Lookup, for one name:
 * 1. A bank entry by slug, with its file on disk, wins.
 * 2. A file Lucas dropped at `files/<slug>.*` with no bank entry is adopted (sourceUrl 'dropped').
 * 3. Otherwise a web image search by name: at most RECOGNIZED_MAX_CANDIDATES downloaded, those large
 *    enough kept, and one vision call (cached system) picks the one that is the same image as the
 *    original's slide (the factor's `slide`, when there is one) and clean. That one is banked.
 * 4. None passes: the name goes on the wanted list and the row takes its fallback.
 *
 * Writes go through one in-process queue, so posts made in parallel never lose a bank entry.
 */
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { TEMPLATE_CATALOG } from '@/lib/memes/catalog';
import { BANNED_TEMPLATES } from '@/lib/memes/gate';

import { fallbackAsset, imageSize, safeName, savePicture, visionJpeg, type PictureCtx, type PictureDeps, type PictureSpend } from './images';
import type { MadeAsset, RecognizedEntry } from './post-types';
import type { AssetRow } from './types';

export const RECOGNIZED_DIR = path.join('.wild-card', 'recognized');
/** Candidates downloaded from one web search. */
export const RECOGNIZED_MAX_CANDIDATES = 6;
/** A copy's shorter side must be at least this many pixels to fill a feed picture. */
export const RECOGNIZED_MIN_SHORT_SIDE = 400;

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

/** Lowercase, hyphenated name: the bank key. */
export function recognizedSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The bank's folder. Under the app folder (root = cwd) it follows WILD_CARD_DATA_DIR when set (the
 * worker's media dir: <dataDir>/recognized), else .wild-card/recognized as before. Any other root (a
 * stub run's lab folder, a test's temp folder) keeps its own bank at root/.wild-card/recognized.
 */
export function recognizedDir(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const data = env.WILD_CARD_DATA_DIR?.trim();
  if (data && path.resolve(root) === path.resolve(process.cwd())) return path.join(path.resolve(data), 'recognized');
  return path.join(root, RECOGNIZED_DIR);
}

const dirOf = (root: string) => recognizedDir(root);
const bankPath = (root: string) => path.join(dirOf(root), 'bank.json');
const wantedPath = (root: string) => path.join(dirOf(root), 'wanted.json');
const filesDir = (root: string) => path.join(dirOf(root), 'files');

async function readJson<T>(file: string, empty: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return empty;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

export async function readRecognizedBank(root: string = process.cwd()): Promise<RecognizedEntry[]> {
  const rows = await readJson<unknown>(bankPath(root), []);
  return Array.isArray(rows) ? (rows as RecognizedEntry[]) : [];
}

export async function readWanted(root: string = process.cwd()): Promise<string[]> {
  const rows = await readJson<unknown>(wantedPath(root), []);
  return Array.isArray(rows) ? rows.filter((r): r is string => typeof r === 'string') : [];
}

/** Where Lucas drops a file for a wanted name (any image extension). */
export function dropPathFor(name: string, root: string = process.cwd()): string {
  return path.join(filesDir(root), `${recognizedSlug(name)}.png`);
}

let queue: Promise<unknown> = Promise.resolve();
/** Run `fn` after every earlier bank write has finished. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

async function exists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

async function droppedFile(root: string, slug: string): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(filesDir(root));
  } catch {
    return null;
  }
  const hit = names.find((f) => path.basename(f, path.extname(f)) === slug && IMAGE_EXT.has(path.extname(f).toLowerCase()));
  return hit ? path.join(filesDir(root), hit) : null;
}

async function sizeOf(file: string): Promise<{ width: number; height: number }> {
  const bytes = await readFile(file);
  const size = imageSize(bytes, path.extname(file).toLowerCase());
  if (size) return size;
  const sharp = (await import('sharp')).default;
  const m = await sharp(bytes).metadata();
  return { width: m.width ?? 0, height: m.height ?? 0 };
}

async function addEntry(root: string, entry: RecognizedEntry): Promise<void> {
  const bank = (await readRecognizedBank(root)).filter((e) => e.slug !== entry.slug);
  await writeJson(bankPath(root), [...bank, entry]);
  const wanted = await readWanted(root);
  if (wanted.some((w) => recognizedSlug(w) === entry.slug)) await writeJson(wantedPath(root), wanted.filter((w) => recognizedSlug(w) !== entry.slug));
}

async function addWanted(root: string, name: string): Promise<void> {
  // The folder the note's drop path points at exists, ready for a file.
  await mkdir(filesDir(root), { recursive: true });
  const wanted = await readWanted(root);
  if (wanted.some((w) => recognizedSlug(w) === recognizedSlug(name))) return;
  await writeJson(wantedPath(root), [...wanted, name]);
}

/** Remove a bank entry and its file (Lucas's "strike" on the review page). False when there was none. */
export function strikeRecognized(slug: string, root: string = process.cwd()): Promise<boolean> {
  return serial(async () => {
    const bank = await readRecognizedBank(root);
    const hit = bank.find((e) => e.slug === slug);
    if (!hit) return false;
    await writeJson(bankPath(root), bank.filter((e) => e.slug !== slug));
    await rm(hit.file, { force: true });
    return true;
  });
}

export type RecognizedLookup =
  | { entry: RecognizedEntry; from: 'bank' | 'dropped' | 'search'; costUsd: number; note: string }
  | { entry: null; costUsd: number; note: string };

/** One name through the four steps above. Never throws; a miss puts the name on the wanted list. */
export function findRecognized(o: { name: string; root: string; postId: string | null; original: string | null; pictures: PictureDeps; spend: PictureSpend; now?: () => Date }): Promise<RecognizedLookup> {
  return serial(() => lookup(o));
}

async function lookup(o: { name: string; root: string; postId: string | null; original: string | null; pictures: PictureDeps; spend: PictureSpend; now?: () => Date }): Promise<RecognizedLookup> {
  const name = o.name.trim();
  const slug = recognizedSlug(name);
  const now = (o.now ?? (() => new Date()))().toISOString();
  if (!slug) return { entry: null, costUsd: 0, note: 'the row names no recognized image' };

  // 1. The bank.
  const hit = (await readRecognizedBank(o.root)).find((e) => e.slug === slug);
  if (hit && (await exists(hit.file))) return { entry: hit, from: 'bank', costUsd: 0, note: `recognized image bank: ${hit.name}` };

  // 2. A dropped file.
  const dropped = await droppedFile(o.root, slug);
  if (dropped) {
    const size = await sizeOf(dropped).catch(() => ({ width: 0, height: 0 }));
    const entry: RecognizedEntry = { name, slug, file: dropped, sourceUrl: 'dropped', fromPost: o.postId, addedAt: now, ...size };
    await addEntry(o.root, entry);
    return { entry, from: 'dropped', costUsd: 0, note: `recognized image bank: ${name} (a file Lucas dropped, adopted)` };
  }

  // 3. A web search by name, checked by vision.
  const miss = async (why: string, costUsd: number): Promise<RecognizedLookup> => {
    await addWanted(o.root, name);
    return { entry: null, costUsd, note: `"${name}" was not found (${why}); it is on the wanted list: drop a file at ${dropPathFor(name, o.root)}` };
  };
  let cost = 0;
  if (!o.spend.allows(o.pictures.estimates.search + o.pictures.estimates.vision)) return miss(o.spend.note, 0);
  let urls: string[];
  try {
    const found = await o.pictures.searchImages({ query: name, limit: RECOGNIZED_MAX_CANDIDATES });
    o.spend.add(found.costUsd);
    cost += found.costUsd;
    urls = found.candidates.map((c) => c.url).slice(0, RECOGNIZED_MAX_CANDIDATES);
  } catch (err) {
    return miss(`the image search failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`, cost);
  }
  const kept: { url: string; bytes: Buffer; jpeg: Buffer }[] = [];
  for (const url of urls) {
    const bytes = await o.pictures.download(url);
    if (!bytes) continue;
    let size: { width: number; height: number } | null = imageSize(bytes);
    if (!size) {
      try {
        const m = await (await import('sharp')).default(bytes).metadata();
        size = m.width && m.height ? { width: m.width, height: m.height } : null;
      } catch {
        size = null;
      }
    }
    if (!size || Math.min(size.width, size.height) < RECOGNIZED_MIN_SHORT_SIDE) continue;
    const jpeg = await visionJpeg(bytes);
    if (jpeg) kept.push({ url, bytes, jpeg });
  }
  if (!kept.length) return miss(`no search result was large enough (${RECOGNIZED_MIN_SHORT_SIDE}px on its short side) of ${urls.length}`, cost);
  let original: Buffer | null = null;
  if (o.original) {
    const raw = await readFile(o.original).catch(() => null);
    original = raw ? await visionJpeg(raw) : null;
  }
  let pick;
  try {
    pick = await o.pictures.checkRecognized({ name, original, candidates: kept.map((k) => k.jpeg) });
  } catch (err) {
    return miss(`the vision check failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`, cost);
  }
  o.spend.add(pick.costUsd);
  cost += pick.costUsd;
  const best = pick.best === null ? null : kept[pick.best];
  if (!best) return miss(`none of ${kept.length} copies is the same clean image: ${pick.note}`, cost);
  const saved = await savePicture(filesDir(o.root), slug, best.bytes);
  if (!saved) return miss('the chosen copy could not be saved', cost);
  const entry: RecognizedEntry = { name, slug, file: saved.file, sourceUrl: best.url, fromPost: o.postId, addedAt: now, width: saved.width, height: saved.height };
  await addEntry(o.root, entry);
  return { entry, from: 'search', costUsd: cost, note: `recognized image found by search and checked by vision: ${pick.note}` };
}

/** The original's slide a recognized image rests on: the factor naming it, its 1-based slide. */
export function originalSlideFor(ctx: Pick<PictureCtx, 'charter' | 'originalSlides'>, name: string): string | null {
  const slug = recognizedSlug(name);
  const factor = ctx.charter.glance.factors.find((f) => f.recognized && recognizedSlug(f.recognized) === slug);
  if (!factor || factor.slide < 1) return null;
  return ctx.originalSlides[factor.slide - 1] ?? null;
}

/** A blend input that names a recognized image ("recognized:<slug>", or the slug or name of a bank entry): its file. */
export async function recognizedFileFor(root: string, ref: string): Promise<string | null> {
  const slug = recognizedSlug(ref.replace(/^recognized:\s*/i, ''));
  if (!slug) return null;
  const hit = (await readRecognizedBank(root)).find((e) => e.slug === slug);
  return hit && (await exists(hit.file)) ? hit.file : null;
}

/** The asset route: the bank's copy put into the post folder; a miss takes the row's fallback. */
/** A recognized image that is a meme template Lucas banned (lib/memes/gate.ts) is banned here too: its reason, else null. */
export function bannedRecognized(name: string): string | null {
  const n = name.trim().toLowerCase();
  const t = TEMPLATE_CATALOG.find((x) => BANNED_TEMPLATES[x.id] && [x.id, x.name, x.family].some((k) => k && k.toLowerCase() === n));
  return t ? BANNED_TEMPLATES[t.id]! : null;
}

export async function recognizedPicture(ctx: PictureCtx, row: AssetRow): Promise<{ asset: MadeAsset; added: RecognizedEntry | null; wanted: string | null }> {
  const name = row.how.trim();
  const banned = bannedRecognized(name);
  if (banned) return { asset: fallbackAsset(row, `${name} is ${banned}`), added: null, wanted: null };
  const r = await findRecognized({ name, root: ctx.bankRoot ?? ctx.root, postId: ctx.postId, original: originalSlideFor(ctx, name), pictures: ctx.pictures, spend: ctx.spend });
  if (!r.entry) return { asset: fallbackAsset(row, r.note, r.costUsd), added: null, wanted: name };
  const dir = path.join(ctx.outDir, 'assets');
  await mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${safeName(row.element)}${path.extname(r.entry.file).toLowerCase()}`);
  await copyFile(r.entry.file, dest);
  return {
    asset: {
      element: row.element,
      tool: row.tool,
      status: 'ready',
      file: dest,
      width: r.entry.width || null,
      height: r.entry.height || null,
      note: r.note,
      frame: null,
      source: r.entry.sourceUrl === 'dropped' ? `recognized bank: ${r.entry.slug} (dropped)` : r.entry.sourceUrl,
      costUsd: r.costUsd,
    },
    added: r.from === 'bank' ? null : r.entry,
    wanted: null,
  };
}
