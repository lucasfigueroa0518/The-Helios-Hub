/**
 * The Wild Card kit's live makers, built on the Wild Card worker only (scripts/wild_card_worker.ts claims every
 * wild_card revision): Lucas's live engine (lib/wild-card/hub/deps.ts liveEngine, the object revisePost gets), the
 * Wild Card Messages client, the worker's data folder and the seed cap per maker call. The kit loads this file with
 * webpackIgnore, so the web app never bundles the generator (Playwright, react-dom/server).
 */
import path from 'node:path';

import type { Query } from '@/lib/social/store/pg';
import type { Q } from '@/lib/wild-card/db/types';
import type { MessagesCreate } from '@/lib/wild-card/trend/llm';

import type { WildCardSteps } from '../wild-card';
import { createWildCardSteps } from './steps';

let create: MessagesCreate | null = null;

/** As the Wild Card worker builds it: the project key from .env.local on a laptop, else the VM's worker.env. */
async function liveCreate(): Promise<MessagesCreate> {
  if (create) return create;
  const { fromEnvFile, liveCreate: fromFile } = await import('@/lib/wild-card/live-client');
  if (fromEnvFile('ANTHROPIC_API_KEY')) return (create = fromFile());
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set on this worker');
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const client = newAnthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com' });
  return (create = (params) => client.messages.stream(params).finalMessage());
}

export async function liveWildCardSteps(q: Query): Promise<WildCardSteps> {
  const wq = q as unknown as Q;
  const [{ liveEngine, dbHub }, { readSettings }, { cardOf }, { cardImages }] = await Promise.all([
    import('@/lib/wild-card/hub/deps'),
    import('@/lib/wild-card/db/settings'),
    import('@/lib/wild-card/hub/make'),
    import('@/lib/wild-card/ideator/lookups'),
  ]);
  const settings = await readSettings(wq);
  const db = dbHub(wq);
  const rootDir = process.cwd();
  return createWildCardSteps({
    engine: await liveEngine(),
    create: await liveCreate(),
    dataDir: path.resolve(process.env.WILD_CARD_DATA_DIR?.trim() || '.wild-card'),
    rootDir,
    capUsd: settings.seedCapUsd,
    // The inspiring post's slides, when its card is still on this machine (as revisePost reads them).
    async inspiring(post) {
      const card = cardOf(await db.loadTrendStore(), await db.readCardArchive(), post.cardPostId);
      return card ? (await cardImages(card, { rootDir })).images : [];
    },
  });
}
