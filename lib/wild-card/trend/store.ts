/**
 * The Trend node's small persisted state: one JSON file whose path the runner passes in
 * (e.g. `.wild-card/pools.json`). No database.
 *
 * - pools: each ScrapeCreators lane's rolling 30-day baseline (by post time).
 * - seen: posts already scored, by the night they were scored, so none is scored twice.
 * - followers: Business Discovery follower lookups for search owners (refreshed after 7 days).
 * - waiting: posts under 24 h old, carried to the next night in case the search doesn't return them.
 * - cardPool: the ideator's best cards (lib/wild-card/ideator/pool.ts; leavers go to card-archive.jsonl).
 * - briefLog: Wild Card's own recent briefs (30 days), for the critic's overlap list.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { BriefLogEntry, PoolCard } from '@/lib/wild-card/ideator/types';

import type { Post } from './types';

export interface PoolEntry {
  id: string;
  username: string;
  takenAt: string;
  likes: number | null;
  comments: number | null;
  followers: number | null;
  /** ISO time this entry's numbers were last read. */
  lastSeen: string;
}

export interface FollowerCacheEntry {
  followers: number | null;
  kind: 'professional' | 'personal';
  at: string;
}

export interface WaitingEntry {
  post: Post;
  since: string;
}

export interface TrendStore {
  version: 1;
  pools: Record<string, PoolEntry[]>;
  /** postId → night (YYYY-MM-DD) it was scored. */
  seen: Record<string, string>;
  followers: Record<string, FollowerCacheEntry>;
  waiting: Record<string, WaitingEntry>;
  /** The ideator's card pool, kept by pool.ts (upkeep, admission, thumbs). Old files load with []. */
  cardPool: PoolCard[];
  /** Wild Card's own briefs from the last BRIEF_LOG_DAYS. Old files load with []. */
  briefLog: BriefLogEntry[];
}

const DAY = 86_400_000;
export const POOL_DAYS = 30;
export const SEEN_DAYS = 60;
export const FOLLOWERS_TTL_DAYS = 7;
export const WAITING_MAX_DAYS = 3;

export function emptyStore(): TrendStore {
  return { version: 1, pools: {}, seen: {}, followers: {}, waiting: {}, cardPool: [], briefLog: [] };
}

/** A missing file is an empty store; a corrupt one throws (never silently reset the pools). */
export async function loadStore(file: string): Promise<TrendStore> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyStore();
    throw e;
  }
  const parsed = JSON.parse(text) as Partial<TrendStore>;
  // Files written before the card pool lack cardPool and briefLog; emptyStore() fills them with [].
  return { ...emptyStore(), ...parsed, version: 1 };
}

/** Atomic write: temp file then rename. */
export async function saveStore(file: string, store: TrendStore): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 1));
  await rename(tmp, file);
}

/** The night a run belongs to (UTC date). Runners may pass their own. */
export function nightOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** True when the post was scored on an earlier night (a same-night re-run doesn't count). */
export function seenBefore(store: TrendStore, id: string, night: string): boolean {
  const at = store.seen[id];
  return at !== undefined && at !== night;
}

export function markSeen(store: TrendStore, ids: Iterable<string>, night: string): void {
  for (const id of ids) {
    if (!store.seen[id]) store.seen[id] = night;
    delete store.waiting[id];
  }
}

export function rememberWaiting(store: TrendStore, posts: Iterable<Post>, now: Date): void {
  for (const p of posts) {
    if (!store.waiting[p.id]) store.waiting[p.id] = { post: p, since: now.toISOString() };
    else store.waiting[p.id].post = p;
  }
}

/** Adds (or refreshes) tonight's lane posts in that lane's pool. */
export function addToPool(store: TrendStore, lane: string, posts: readonly Post[], now: Date): void {
  const pool = (store.pools[lane] ??= []);
  const byId = new Map(pool.map((e, i) => [e.id, i]));
  for (const p of posts) {
    const entry: PoolEntry = {
      id: p.id,
      username: p.username,
      takenAt: p.takenAt,
      likes: p.likes,
      comments: p.comments,
      followers: p.followers,
      lastSeen: now.toISOString(),
    };
    const i = byId.get(p.id);
    if (i === undefined) {
      byId.set(p.id, pool.length);
      pool.push(entry);
    } else pool[i] = entry;
  }
}

/** Drops pool posts older than 30 days, old seen marks, stale follower lookups and old waiters. */
export function pruneStore(store: TrendStore, now: Date): void {
  const t = now.getTime();
  for (const [lane, pool] of Object.entries(store.pools)) {
    store.pools[lane] = pool.filter((e) => t - Date.parse(e.takenAt) <= POOL_DAYS * DAY);
    if (!store.pools[lane].length) delete store.pools[lane];
  }
  for (const [id, night] of Object.entries(store.seen)) {
    if (t - Date.parse(`${night}T00:00:00Z`) > SEEN_DAYS * DAY) delete store.seen[id];
  }
  for (const [u, f] of Object.entries(store.followers)) {
    if (t - Date.parse(f.at) > FOLLOWERS_TTL_DAYS * DAY) delete store.followers[u];
  }
  for (const [id, w] of Object.entries(store.waiting)) {
    if (t - Date.parse(w.since) > WAITING_MAX_DAYS * DAY) delete store.waiting[id];
  }
}
