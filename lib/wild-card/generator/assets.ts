/**
 * The asset makers (makers-contract.md §1 step 2, build-2-contract.md §3): code first, one MadeAsset
 * per charter asset row, or one per frame for an element drawn per frame (a critter's pose).
 *
 * Routes, by the row's tool (its capability):
 * - Durable asset: the file among the look notes' durableAssets that the row names (its path in
 *   `how`, else the best word match on path and what), copied into the post folder. A folder is
 *   searched for the image the row names; the critter reference folder routes to the critter scenes.
 *   A font is already in the frame kit ('composer').
 * - Feed slides and carousels, or the Wild Card frame kit: 'composer' (drawn in the frame's HTML).
 * - Explainers world kit: one finished critter scene per frame the element appears on, frames with the
 *   same scene sharing one file (critters.ts).
 * - Logo bank and cut-outs: the local manifests (lookups.ts), 'ready' when `how` finds a file.
 * - AI image generation: generated from `how`, or blended from `inputs` (images.ts).
 * - Verified photo finder; photo bank and shared finder (images.ts).
 * - Recognized images (recognized.ts).
 * - News photo finder: one press photo for the story the row links; page and post screenshots: a
 *   capture of the linked page (images.ts).
 * - Any other tool: 'fallback', "not wired yet".
 * - A row's fallback makes (G32) run in order when its own make finds nothing; the first that makes
 *   a file stands in, flagged.
 * - A seeded post's own pictures (MakePostOptions.seedImages) come first: a row that would find or
 *   make a picture (every route above but the durable assets, the banks, the critters, the frame
 *   kit, X cards and blends) is offered them by one vision pick against the element's line; a pick
 *   stands as the asset, and only a miss goes on to the row's own route. Each own picture is
 *   offered unused first, so the post uses all of them before it repeats one.
 *
 * Paid calls go through PictureDeps and add to the post's picture spend; past
 * MAX_IMAGE_USD_PER_POST a row takes its fallback, with the note. Blends run after every other row,
 * so an input that names another element finds its made file. Files land in outDir/assets.
 */
import { copyFile, mkdir, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import type { Browser } from 'playwright';

import { CAPABILITIES, LOOKS, type LookNote } from '@/lib/capabilities';

import { CRITTER_REFERENCE, critterStills } from './critters';
import { archivePhoto, blendedPicture, composerAsset, elementWhat, fallbackAsset, generatedPicture, imageSize, newsPhoto, pageScreenshot, PictureSpend, safeName, savePicture, verifiedPhoto, visionJpeg, type PictureCtx, type PictureDeps } from './images';
import { cutoutRows, logoRows, queryWords, rankByQuery } from './lookups';
import type { MadeAsset, RecognizedEntry } from './post-types';
import { recognizedFileFor, recognizedPicture } from './recognized';
import { closeBrowser, openBrowser } from './render';
import { stubXCardDeps, xPostCard } from './x-cards';
import { COMPOSER_TOOLS, DURABLE_ASSET_TOOL, type AssetRow, type Charter } from './types';

export { imageSize } from './images';

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const FONT_EXT = new Set(['.otf', '.ttf', '.woff', '.woff2']);

const toolName = (id: string) => CAPABILITIES.find((c) => c.id === id)?.name ?? id;
const isTool = (row: AssetRow, id: string) => row.tool.trim() === toolName(id) || row.tool.trim().toLowerCase().startsWith(toolName(id).split(' (')[0]!.toLowerCase());

// ---------- shared ----------

type Ctx = PictureCtx & { browser: () => Promise<Browser> };

async function copyReady(ctx: Ctx, row: AssetRow, src: string, note: string, source: string | null): Promise<MadeAsset> {
  const ext = path.extname(src).toLowerCase();
  const dir = path.join(ctx.outDir, 'assets');
  await mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${safeName(row.element)}${ext}`);
  await copyFile(src, dest);
  const size = imageSize(await readFile(dest), ext);
  return { element: row.element, tool: row.tool, status: 'ready', file: dest, width: size?.width ?? null, height: size?.height ?? null, note, frame: null, source, costUsd: 0 };
}

const norm = (p: string) => p.trim().replace(/^\.\//, '').replace(/\/+$/, '');

async function kindOf(file: string): Promise<'file' | 'dir' | null> {
  try {
    const s = await stat(file);
    return s.isDirectory() ? 'dir' : 'file';
  } catch {
    return null;
  }
}

// ---------- durable assets ----------

/** The look notes' durable asset the row names: its path inside `how`, else the best word match. */
export function findDurable(row: Pick<AssetRow, 'how' | 'element'>, looks: readonly LookNote[] = LOOKS): { path: string; what: string; look: string } | null {
  const all = looks.flatMap((l) => l.durableAssets.map((a) => ({ path: norm(a.path), what: a.what, look: l.id })));
  const how = row.how.toLowerCase();
  const exact = all.filter((a) => how.includes(a.path.toLowerCase())).sort((a, b) => b.path.length - a.path.length);
  if (exact[0]) return exact[0];
  return rankByQuery(all, (a) => `${a.path.replace(/[/._-]+/g, ' ')} ${a.what}`, `${row.how} ${row.element}`, 1)[0] ?? null;
}

async function durable(ctx: Ctx, row: AssetRow): Promise<MadeAsset[]> {
  const found = findDurable(row);
  if (!found) return [fallbackAsset(row, 'no durable asset in the look notes matches this row')];
  if (found.path === CRITTER_REFERENCE || found.path.startsWith(`${CRITTER_REFERENCE}/`)) return critterStills({ root: ctx.root, outDir: ctx.outDir, browser: ctx.browser, row, charter: ctx.charter });
  const abs = path.join(ctx.root, found.path);
  const kind = await kindOf(abs);
  if (!kind) return [fallbackAsset(row, `the durable asset ${found.path} (${found.look}) is not on disk`)];
  if (kind === 'dir') {
    const files = (await readdir(abs)).filter((f) => IMAGE_EXT.has(path.extname(f).toLowerCase()));
    const best = queryWords(row.how).length ? rankByQuery(files, (f) => f.replace(/[._-]+/g, ' '), row.how, 1)[0] : undefined;
    if (!best) return [fallbackAsset(row, `the durable asset ${found.path} is a folder and no image in it matches the row`)];
    return [await copyReady(ctx, row, path.join(abs, best), `${found.look} durable asset: ${found.path}/${best}`, `${found.path}/${best}`)];
  }
  const ext = path.extname(abs).toLowerCase();
  if (FONT_EXT.has(ext)) return [composerAsset(row, `the font ${found.path} is already loaded by the frame kit`)];
  if (!IMAGE_EXT.has(ext)) return [fallbackAsset(row, `the durable asset ${found.path} is not an image the frames can place`)];
  return [await copyReady(ctx, row, abs, `${found.look} durable asset: ${found.what}`, found.path)];
}

// ---------- banks ----------

async function bank(ctx: Ctx, row: AssetRow, rows: { title: string; ref: string }[], label: string): Promise<MadeAsset> {
  const hit = rows.find((r) => r.ref.trim());
  if (!hit) return fallbackAsset(row, `the ${label} has no file for "${row.how}"`);
  const abs = path.isAbsolute(hit.ref) ? hit.ref : path.join(ctx.root, hit.ref);
  if ((await kindOf(abs)) !== 'file') return fallbackAsset(row, `the ${label} lists ${hit.ref} but it is not on disk`);
  return copyReady(ctx, row, abs, `${label}: ${hit.title}`, hit.ref);
}

// ---------- the makers ----------

export interface AssetsResult {
  /** In row order; an element drawn per frame has one entry per frame (MadeAsset.frame set). */
  assets: MadeAsset[];
  /** Recognized images this post added to the shared bank, and names it could not find. */
  recognized: { added: RecognizedEntry[]; wanted: string[] };
  /** What the post's pictures cost (generation, blends, vision picks, searches). */
  costUsd: number;
}

const isBlend = (row: AssetRow) => isTool(row, 'ai-images') && row.inputs.length > 0;

/** The routes that find or make a picture: a seeded post's own pictures are offered to these rows first. */
export const OWN_PICTURE_TOOLS = ['ai-images', 'verified-photo-finder', 'photo-bank', 'news-photo-finder', 'page-screenshots', 'recognized-images'] as const;

/**
 * Frame-kit rows are offered them too (2026-12-10 remake: the architect set Lucas's uploaded game picture on the
 * frame kit, so the composer drew a cartoon in its place). The vision pick decides: a frame-kit row whose element no
 * own picture shows misses and is drawn as before.
 */
export const takesOwnPicture = (row: AssetRow): boolean =>
  row.tool.trim() !== DURABLE_ASSET_TOOL && !isBlend(row) && [...OWN_PICTURE_TOOLS, ...COMPOSER_TOOLS].some((id) => isTool(row, id));

/**
 * Lucas's uploads (seed-uploads.capability.ts): the row's how starts with the upload's number; that file is the asset,
 * as uploaded. No number, or one past the uploads, takes the row's fallback.
 */
async function seedUpload(ctx: Ctx, row: AssetRow, own: OwnPictures): Promise<MadeAsset> {
  const n = Number(row.how.trim().match(/^#?(\d+)\b/)?.[1] ?? NaN);
  const file = Number.isInteger(n) && n >= 1 ? own.files[n - 1] : undefined;
  if (!file) return fallbackAsset(row, own.files.length ? `Lucas's uploads: no upload ${Number.isNaN(n) ? '(the how names no number)' : n} of ${own.files.length}` : "Lucas's uploads: this post has no uploads");
  const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, await readFile(file));
  if (!saved) return fallbackAsset(row, `Lucas's upload ${n} could not be read`);
  own.used.add(n - 1);
  return { element: row.element, tool: row.tool, status: 'ready', ...saved, note: `Lucas's upload ${n} of ${own.files.length}, as uploaded`, frame: null, source: `seed:${path.basename(file)}`, costUsd: 0 };
}

/** A seeded post's own pictures, read once: the vision copies and which ones an asset already took. */
interface OwnPictures {
  files: string[];
  jpegs: Map<number, Buffer | null>;
  used: Set<number>;
  /** Elements the pick already found nothing for (a fallback make never pays for the same pick twice). */
  missed: Set<string>;
}

/**
 * One vision pick over the post's own pictures for this row's element (unused ones while any are
 * left). A pick becomes the asset; a miss returns what it cost and why, for the row's own route.
 */
async function ownPicture(ctx: Ctx, row: AssetRow, own: OwnPictures): Promise<{ asset: MadeAsset | null; costUsd: number; note: string }> {
  const none = { asset: null, costUsd: 0, note: '' };
  if (!own.files.length || own.missed.has(row.element) || !takesOwnPicture(row)) return none;
  const all = own.files.map((_, i) => i);
  const unused = all.filter((i) => !own.used.has(i));
  const offered: { i: number; jpeg: Buffer }[] = [];
  for (const i of unused.length ? unused : all) {
    if (!own.jpegs.has(i)) own.jpegs.set(i, await readFile(own.files[i]!).then((b) => visionJpeg(b)).catch(() => null));
    const jpeg = own.jpegs.get(i);
    if (jpeg) offered.push({ i, jpeg });
  }
  if (!offered.length) return none;
  if (!ctx.spend.allows(ctx.pictures.estimates.vision)) return { ...none, note: `the post's own pictures were not offered: ${ctx.spend.note}` };
  const what = elementWhat(ctx.charter, row.element) || row.how;
  let pick: Awaited<ReturnType<PictureDeps['pickPicture']>>;
  try {
    pick = await ctx.pictures.pickPicture({ what, candidates: offered.map((o) => o.jpeg) });
  } catch (err) {
    own.missed.add(row.element);
    return { ...none, note: `the vision pick over the post's own pictures failed (${err instanceof Error ? err.message.split('\n')[0] : String(err)})` };
  }
  ctx.spend.add(pick.costUsd);
  const chosen = pick.best === null ? null : offered[pick.best];
  if (!chosen) {
    own.missed.add(row.element);
    return { asset: null, costUsd: pick.costUsd, note: `none of the post's ${offered.length} own pictures shows it (vision: ${pick.note})` };
  }
  const saved = await savePicture(path.join(ctx.outDir, 'assets'), row.element, await readFile(own.files[chosen.i]!));
  if (!saved) return { asset: null, costUsd: pick.costUsd, note: `the post's own picture ${chosen.i + 1} could not be read` };
  own.used.add(chosen.i);
  const asset: MadeAsset = {
    element: row.element,
    tool: row.tool,
    status: 'ready',
    ...saved,
    note: `the post's own picture ${chosen.i + 1} of ${own.files.length}, from Lucas's seed, picked by vision: ${pick.note}`,
    frame: null,
    source: `seed:${path.basename(own.files[chosen.i]!)}`,
    costUsd: pick.costUsd,
  };
  return { asset, costUsd: pick.costUsd, note: '' };
}

/** Every row's MadeAssets, in row order. Files land in outDir/assets; nothing paid runs outside `pictures`. */
export async function makeAssets(o: {
  charter: Charter;
  outDir: string;
  root?: string;
  browser?: Browser;
  postId: string;
  /** The inspiring post's slides as local image files, in order (a factor's `slide` is 1-based into it). */
  originalSlides: string[];
  pictures: PictureDeps;
  /** The recognized-image bank's root (default: root). */
  bankRoot?: string;
  /** A seeded post's own pictures (local files): offered before any finder, search or generation. */
  seedImages?: readonly string[];
}): Promise<AssetsResult> {
  let own: Browser | null = null;
  const ctx: Ctx = {
    root: o.root ?? process.cwd(),
    bankRoot: o.bankRoot,
    outDir: path.resolve(o.outDir),
    charter: o.charter,
    postId: o.postId,
    originalSlides: o.originalSlides,
    pictures: o.pictures,
    spend: new PictureSpend(),
    made: new Map(),
    browser: async () => o.browser ?? (own ??= await openBrowser()),
  };
  const recognized: AssetsResult['recognized'] = { added: [], wanted: [] };
  const rows = o.charter.assets.rows;
  const byRow: MadeAsset[][] = rows.map(() => []);
  const ownPics: OwnPictures = { files: [...(o.seedImages ?? [])], jpegs: new Map(), used: new Set(), missed: new Set() };

  const route = async (row: AssetRow): Promise<MadeAsset[]> => {
    if (row.tool.trim() === DURABLE_ASSET_TOOL) return durable(ctx, row);
    if (COMPOSER_TOOLS.some((id) => isTool(row, id))) return [composerAsset(row, `drawn in the frame's HTML: ${row.how}`)];
    if (isTool(row, 'seed-uploads')) return [await seedUpload(ctx, row, ownPics)];
    if (isTool(row, 'explainers-world-kit')) return critterStills({ root: ctx.root, outDir: ctx.outDir, browser: ctx.browser, row, charter: ctx.charter });
    if (isTool(row, 'logo-bank')) return [await bank(ctx, row, logoRows(row.how, 5), 'logo bank')];
    if (isTool(row, 'cutouts-and-drawings')) return [await bank(ctx, row, cutoutRows(row.how, 5, ctx.root), 'cut-out bank')];
    if (isTool(row, 'ai-images')) return [row.inputs.length ? await blendedPicture(ctx, row, (ref) => recognizedFileFor(ctx.bankRoot ?? ctx.root, ref)) : await generatedPicture(ctx, row)];
    if (isTool(row, 'verified-photo-finder')) return [await verifiedPhoto(ctx, row)];
    if (isTool(row, 'photo-bank')) return [await archivePhoto(ctx, row)];
    if (isTool(row, 'news-photo-finder')) return [await newsPhoto(ctx, row)];
    if (isTool(row, 'page-screenshots')) return [await pageScreenshot(ctx, row)];
    if (isTool(row, 'x-post-cards')) return [await xPostCard({ row, outDir: ctx.outDir, browser: ctx.browser, deps: ctx.pictures.label === 'stub' ? stubXCardDeps() : undefined })];
    if (isTool(row, 'recognized-images')) {
      const r = await recognizedPicture(ctx, row);
      if (r.added) recognized.added.push(r.added);
      if (r.wanted) recognized.wanted.push(r.wanted);
      return [r.asset];
    }
    return [fallbackAsset(row, `${row.tool} is not wired yet`)];
  };

  // The post's own pictures first; a miss hands the row to its own route, carrying the pick's cost and why.
  const make = async (row: AssetRow): Promise<MadeAsset[]> => {
    const first = await ownPicture(ctx, row, ownPics);
    if (first.asset) return [first.asset];
    const made = await route(row);
    if (!first.note) return made;
    return made.map((m, i) => (i === 0 ? { ...m, costUsd: m.costUsd + first.costUsd, note: `${first.note}; then ${m.note}` } : m));
  };

  const tryMake = async (row: AssetRow): Promise<MadeAsset[]> => {
    try {
      return await make(row);
    } catch (err) {
      return [fallbackAsset(row, `the maker failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`)];
    }
  };

  try {
    // Blends last: their inputs may name elements other rows make.
    const order = [...rows.keys()].sort((a, b) => Number(isBlend(rows[a]!)) - Number(isBlend(rows[b]!)));
    for (const i of order) {
      const row = rows[i]!;
      let made = await tryMake(row);
      // G32: on a miss, the row's fallback makes in order; the first that makes a file stands in, flagged.
      for (const alt of row.fallbackMakes ?? []) {
        if (!made.every((m) => m.status === 'fallback')) break;
        const missed = made.map((m) => m.note).join('; ');
        const tried = await tryMake({ ...row, tool: alt.tool, how: alt.how, inputs: [], fallbackMakes: [] });
        made = tried.every((m) => m.status === 'fallback')
          ? made.map((m) => ({ ...m, note: `${m.note}; then ${alt.tool}: ${tried.map((t) => t.note).join('; ')}` }))
          : tried.map((m) => (m.status === 'fallback' ? m : { ...m, note: `stands in for ${row.tool} (${row.how}): ${m.note}`, standIn: `${row.tool} found nothing (${missed}), so ${alt.tool} made it` }));
      }
      byRow[i] = made;
      ctx.made.set(row.element, [...(ctx.made.get(row.element) ?? []), ...made]);
    }
  } finally {
    await closeBrowser(own);
  }
  const assets = byRow.flat();
  return { assets, recognized, costUsd: assets.reduce((s, a) => s + a.costUsd, 0) };
}
