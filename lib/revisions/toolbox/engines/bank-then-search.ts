/**
 * The one photo route for revisions: the photo bank first, then a targeted search of the free archives
 * (Wikimedia Commons, then NASA; lib/photos/archive.ts). Lifted from Wild Card's findArchive so every post type
 * finds a revision's photo the same way. Free: nothing here is paid, and nothing is downloaded.
 *
 * `null` is a miss: the agent is told no photo was found for the words used, so its next try can change them.
 * Tests pass `deps` with a stub bank and fetch; the live deps load only inside liveBankSearchDeps.
 */
import type { ArchiveFind, PhotoDeps } from '@/lib/photos/types';

export type BankThenSearchHit = { url: string; credit: string; source: 'bank' | 'commons' | 'nasa'; /** The photo's size when its source gave one (a slide's layout reads it). */ width?: number; height?: number };

type Need = { what: string; query?: string; kind?: string; size: { width: number; height: number }; deps: PhotoDeps };
/** A photo shorter than a third of the slot's height would be stretched too far. */
const floorFor = (size: { height: number }) => Math.round(size.height / 3);

/** The words searched: the person's query, else what the photo is for (the part's own words). */
export const searchWords = (o: { what: string; query?: string }) => (o.query?.trim() || o.what.trim()).replace(/\s+/g, ' ').slice(0, 200);

/** Every find, ranked (the bank first), with the trace of steps. The wild card picker chooses among these by vision. */
export async function searchBankThenArchives(o: Omit<Need, 'size'> & { size?: Need['size']; limit: number; exclude?: ReadonlySet<string> }): Promise<{ finds: ArchiveFind[]; trace: string[]; words: string }> {
  const [{ findPhotos }, { PHOTO_PROFILES }] = await Promise.all([import('@/lib/photos/find'), import('@/lib/photos/profiles')]);
  const words = searchWords(o);
  if (!words) return { finds: [], trace: ['no words to search from'], words };
  // The carousel profile's floors, open or government licences, the archives path (bank, Commons, NASA).
  const base = PHOTO_PROFILES.carousel;
  const profile = { ...base, minHeight: o.size ? floorFor(o.size) : base.minHeight, licence: 'open_or_government' as const, sources: 'archives' as const };
  const need = { id: 'revision', headline: o.what, brief: o.what, copy: '', query: words, kind: o.kind ?? 'thematic', subjects: [], storyUrls: [], sourceName: null, storyDate: null, specificity: 'aesthetic' as const };
  const got = await findPhotos([need], profile, o.deps, { exclude: o.exclude ?? new Set(), budget: { usd: 0, capUsd: 0 }, limit: o.limit });
  return { finds: got.found?.[0] ?? [], trace: got.traces[0] ?? [], words };
}

/** The one photo for a part: bank, then Commons, then NASA. Null when nothing fits. */
export async function findBankThenSearch(o: Need & { exclude?: ReadonlySet<string> }): Promise<BankThenSearchHit | null> {
  const { finds } = await searchBankThenArchives({ ...o, limit: 1 });
  const f = finds[0];
  return f ? { url: f.imageUrl, credit: [f.credit, f.licence].filter(Boolean).join(' · '), source: f.source, ...(f.width > 0 && f.height > 0 ? { width: f.width, height: f.height } : {}) } : null;
}

/** The live deps: the hub's photo bank (read-only statements) and global fetch. Loads only on first use. */
export async function liveBankSearchDeps(env: NodeJS.ProcessEnv = process.env, http: typeof fetch = fetch, o: { used?: boolean } = {}): Promise<PhotoDeps> {
  let bank: import('@/lib/media-library/reader').BankReader | null = null;
  if (env.DATABASE_URL) {
    const { createBankReader } = await import('@/lib/media-library/reader');
    const { selectOnly } = await import('@/lib/wild-card/generator/lookups');
    const { liveHubQuery } = await import('@/lib/social-hub/db');
    bank = createBankReader({ query: selectOnly(liveHubQuery) });
  }
  // A photo published by any post in the last 20 days is refused (the used-photo ledger), for revisions.
  const used = o.used ? (await import('@/lib/photos/used-guard')).liveUsedLedger(env) : undefined;
  return { now: () => new Date(), fetch: http, bank, ...(used ? { used } : {}) };
}

/** The route as the kits call it: the live deps unless a test hands in its own. */
export type PhotoRoute = (o: Omit<Need, 'deps'> & { exclude?: ReadonlySet<string> }) => Promise<BankThenSearchHit | null>;
export const livePhotoRoute: PhotoRoute = async (o) => findBankThenSearch({ ...o, deps: await liveBankSearchDeps(process.env, fetch, { used: true }) });
