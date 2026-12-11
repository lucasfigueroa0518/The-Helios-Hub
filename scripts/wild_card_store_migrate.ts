/**
 * Wild Card · one-time store move: the laptop store (`pools.json`) and its card archive
 * (`card-archive.jsonl` beside it) into the wild_card tables (planning/Wild Card/hub-contract.md §A,
 * ideator.md decision 17).
 *
 * Dry run by default: reads the files and prints what would be written; no database connection.
 * --apply writes, and refuses when wild_card.trend_state already holds a store (run it once).
 *
 * Usage (from the repo root):
 *   npx tsx scripts/wild_card_store_migrate.ts                         dry run, .wild-card/pools.json
 *   npx tsx scripts/wild_card_store_migrate.ts --store <pools.json>    another store file
 *   npx tsx scripts/wild_card_store_migrate.ts --apply                 writes (Lucas runs it)
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { appendCardArchive, saveTrendStore } from '@/lib/wild-card/db/store';
import type { Q } from '@/lib/wild-card/db/types';
import { archivePath, readArchive } from '@/lib/wild-card/ideator/pool';
import type { ArchivedCard } from '@/lib/wild-card/ideator/types';
import { loadStore, type TrendStore } from '@/lib/wild-card/trend/store';

/** What the move writes: the store as is, and the archive minus cards that are back in the pool. */
export function migrationPlan(store: TrendStore, archive: ArchivedCard[]): { store: TrendStore; archive: ArchivedCard[]; skippedInPool: number } {
  const inPool = new Set(store.cardPool.map((c) => c.postId));
  const left = archive.filter((a) => !inPool.has(a.postId));
  return { store, archive: left, skippedInPool: archive.length - left.length };
}

export function describePlan(p: ReturnType<typeof migrationPlan>): string[] {
  const s = p.store;
  const lanes = Object.entries(s.pools);
  const posts = new Set(p.archive.map((a) => a.postId));
  return [
    `trend_state: ${lanes.length} lanes (${lanes.reduce((n, [, e]) => n + e.length, 0)} pool entries), ${Object.keys(s.seen).length} seen, ${Object.keys(s.followers).length} followers, ${Object.keys(s.waiting).length} waiting`,
    `cards in the pool: ${s.cardPool.length}`,
    `archive: ${p.archive.length} lines → ${posts.size} rows (newest leave per post); ${p.skippedInPool} lines skipped (card back in the pool)`,
    `brief_log: ${s.briefLog.length} entries`,
  ];
}

/** Writes the archive first (cards that left), then the store (the pool wins for any card in it). */
export async function applyMigration(q: Q, p: ReturnType<typeof migrationPlan>): Promise<void> {
  const { rows } = await q(`SELECT count(*)::int AS n FROM wild_card.trend_state`);
  if (Number(rows[0]?.n ?? 0) > 0) throw new Error('wild_card.trend_state already holds a store; the move runs once. Nothing written.');
  await appendCardArchive(q, p.archive);
  await saveTrendStore(q, p.store);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { store: { type: 'string' }, apply: { type: 'boolean', default: false } } });
  const storePath = path.resolve(values.store ?? '.wild-card/pools.json');
  if (!existsSync(storePath)) throw new Error(`No store at ${storePath}`);
  const plan = migrationPlan(await loadStore(storePath), await readArchive(archivePath(storePath)));
  console.log(`Store: ${storePath}`);
  for (const line of describePlan(plan)) console.log(`  ${line}`);
  if (!values.apply) {
    console.log('Dry run: nothing written. Add --apply to write.');
    return;
  }
  const { loadEnvConfig } = await import('@next/env');
  loadEnvConfig(process.cwd());
  const { dbQuery, closeDbPool } = await import('@/lib/db');
  const q: Q = (text, params) => dbQuery(text, params as unknown[] | undefined);
  try {
    await applyMigration(q, plan);
    console.log('Written to wild_card.trend_state, wild_card.cards and wild_card.brief_log.');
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
