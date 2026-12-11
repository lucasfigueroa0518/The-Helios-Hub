/**
 * Wild Card · starting backlog (hub-wiring.md decisions 19–22): Lucas's picks from the local post labs go
 * into the stock as WAITING posts (source 'backlog'); he approves, archives or revises each in the hub.
 * Evergreen unless a list line gives a good-until date. The money spent making them locally is used.
 *
 * Takes post folders (each holds post.json and frame-<n>.png, as the post lab writes them), as
 * arguments or one per line in --list <file> (a line may add a good-until date: `<folder> 2026-12-31`). Dry run by default: reads the folders and prints what
 * would be imported; no database, no bucket. --apply uploads each post's frames (PNG → JPEG, via
 * storePostFrames) and inserts its row. A post already imported (same engine post id) is skipped.
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_import_backlog.ts <folder> [<folder> ...]
 *   npx tsx scripts/wild_card_import_backlog.ts --list picks.txt
 *   npx tsx scripts/wild_card_import_backlog.ts --list picks.txt --apply     (Lucas runs it)
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { Post } from '@/lib/wild-card/generator/post-types';
import { insertPost, updatePost } from '@/lib/wild-card/db/posts';
import { ensureContentItem } from '@/lib/social-hub/spine';
import type { PostFormatHub, Q, WildCardPostRow } from '@/lib/wild-card/db/types';
import { storePostFrames } from '@/lib/wild-card/hub/frames';

export interface BacklogItem {
  folder: string;
  post: Post;
  format: PostFormatHub;
  /** Frame PNGs in frame order. */
  pngs: string[];
  /** ISO date from the list line; null = evergreen. */
  goodUntil?: string | null;
}

/** Reads one post folder; a failed post, a reel, or a missing frame is an error naming the folder. */
export async function readBacklogFolder(folder: string): Promise<BacklogItem> {
  const file = path.join(folder, 'post.json');
  const raw = JSON.parse(await readFile(file, 'utf8')) as Post & { failed?: boolean; error?: string };
  if (raw.failed) throw new Error(`${folder}: the post failed (${raw.error ?? 'no error saved'})`);
  const format = raw.charter?.glance?.format;
  if (format !== 'photo' && format !== 'carousel') throw new Error(`${folder}: format ${String(format)} is not photo or carousel`);
  const rendered = [...(raw.composed?.rendered ?? [])].sort((a, b) => a.n - b.n);
  if (!rendered.length) throw new Error(`${folder}: no rendered frames`);
  // The folder's own frame-<n>.png first (folders move); the absolute path the lab wrote second.
  const pngs = rendered.map((r) => {
    const local = path.join(folder, `frame-${r.n}.png`);
    if (existsSync(local)) return local;
    if (r.png && existsSync(r.png)) return r.png;
    throw new Error(`${folder}: frame ${r.n} is missing`);
  });
  if (format === 'photo' && pngs.length !== 1) throw new Error(`${folder}: a photo post has ${pngs.length} frames`);
  return { folder, post: raw, format, pngs };
}

/** The row an imported post gets (frames filled after upload). Its local cost was spent before the hub, so cost_usd is 0. */
export function backlogRow(item: BacklogItem, frames: WildCardPostRow['frames'], _now: Date, goodUntil: string | null = null): Omit<WildCardPostRow, 'id' | 'createdAt'> {
  return {
    ideaId: null,
    seedId: null,
    source: 'backlog',
    format: item.format,
    brief: null,
    post: item.post,
    caption: item.post.caption,
    frames,
    goodUntil,
    reviewState: 'waiting',
    archiveReason: null,
    approvedAt: null,
    archivedAt: null,
    postedAt: null,
    contentItemId: null,
    costUsd: 0,
  };
}

export const ALREADY_IMPORTED_SQL = `SELECT id::text AS id FROM wild_card.posts WHERE source = 'backlog' AND post->>'id' = $1 LIMIT 1`;

/** Uploads and inserts one item; returns the new post id, or null when it was already imported. */
export async function importItem(
  q: Q,
  item: BacklogItem,
  deps: { storeFrames: typeof storePostFrames; now: () => Date; newId: () => string; ensureItem?: (postId: string) => Promise<string>; spine?: boolean } = { storeFrames: storePostFrames, now: () => new Date(), newId: randomUUID },
): Promise<string | null> {
  const { rows } = await q(ALREADY_IMPORTED_SQL, [item.post.id]);
  if (rows.length) return null;
  const id = deps.newId();
  const frames = await deps.storeFrames(id, item.pngs);
  const postId = await insertPost(q, backlogRow(item, frames, deps.now(), item.goodUntil ?? null), id);
  // On the spine like every made post (the night does the same), so the pool and the slots see it. --no-spine (an
  // import before the hub code that knows wild_card is live) leaves it off: approve and the fill put it on the spine
  // themselves (wildCardItemId), so nothing is lost.
  if (deps.spine === false) return postId;
  const ensureItem = deps.ensureItem ?? ((postId: string) => ensureContentItem(q, { vertical: 'wild_card', format: 'feed', nativeRef: postId, ideaRef: null }));
  const itemId = await ensureItem(postId);
  await updatePost(q, postId, { contentItemId: itemId });
  return postId;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { list: { type: 'string' }, apply: { type: 'boolean', default: false }, 'no-spine': { type: 'boolean', default: false } } });
  const listed = values.list ? (await readFile(values.list, 'utf8')).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  const dates = new Map<string, string>();
  const listFolders = listed.map((l) => {
    const m = l.match(/^(.*?)\s+(\d{4}-\d{2}-\d{2})$/);
    if (!m) return l;
    dates.set(path.resolve(m[1]), m[2]);
    return m[1];
  });
  const folders = [...new Set([...listFolders, ...positionals].map((f) => path.resolve(f)))];
  if (!folders.length) throw new Error('Give post folders as arguments or --list <file>.');

  const items: BacklogItem[] = [];
  const problems: string[] = [];
  for (const f of folders) {
    try {
      items.push({ ...(await readBacklogFolder(f)), goodUntil: dates.get(f) ?? null });
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }
  for (const it of items) console.log(`  ${it.format.padEnd(8)} ${it.pngs.length} frame(s)  ${it.goodUntil ? `until ${it.goodUntil}` : 'evergreen'}  ${it.post.id}  "${it.post.caption.slice(0, 60).replace(/\s+/g, ' ')}…"`);
  for (const p of problems) console.log(`  SKIP ${p}`);
  console.log(`${items.length} post(s) ready, ${problems.length} skipped.`);
  if (!values.apply) {
    console.log('Dry run: nothing uploaded or written. Add --apply to import them as waiting posts for Lucas to review.');
    return;
  }

  const { loadEnvConfig } = await import('@next/env');
  loadEnvConfig(process.cwd());
  const { dbQuery, closeDbPool } = await import('@/lib/db');
  const q: Q = (text, params) => dbQuery(text, params as unknown[] | undefined);
  try {
    for (const it of items) {
      const id = await importItem(q, it, { storeFrames: storePostFrames, now: () => new Date(), newId: randomUUID, spine: !values['no-spine'] });
      console.log(id ? `  imported ${it.post.id} → ${id}` : `  already imported ${it.post.id}`);
    }
  } finally {
    await closeDbPool();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
