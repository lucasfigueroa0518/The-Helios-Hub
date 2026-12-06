/**
 * "Real or AI?" web game days (the website's docs/real-or-ai/HUB-HANDOFF.md): five pool images a day, played at
 * heliosgroup.ai/free-tools/real-or-ai. Copies the trivia game's flow (lib/stories/trivia/game-days.ts):
 *
 *   launch   stories.settings 'roa_game_launch' { date }: Day 1's New York date. Nothing is built before it is set.
 *   build    tomorrow's day from 3:30 (after the 3:00 candidate run), today's while it is the launch day or a day
 *            under way still short. Five slots, each drawn real or AI on its own (§4.4: a day is never balanced), the
 *            odds leaning toward the truth the last ROA_BALANCE_DAYS days were short of, within 20–80% (drawGameTruths;
 *            2026-12-06, Tommy: the game is 50/50 real and AI over time, and a slot is never a sure thing);
 *            each slot takes the hardest open pool row of its truth, a new subject while one is left, never both
 *            halves of a twin pair (§4.2). A row is never taken when it is in a posted or waiting Story, the used-photo
 *            ledger (published or held), another game day, or was pulled from one; nor when its reveal would fail the
 *            website's checks. Each pick gets a game copy (game-image.ts) and a random id. The day is all or nothing:
 *            fewer than five eligible rows builds nothing, logs 'short' and alerts (the worker); it retries hourly.
 *   reserve  the five pool rows are marked used (stories.pool used_at) as soon as the day is built, so the Stories
 *            never pick them (openPool reads only unused rows). They stay used: a game image never goes to a Story.
 *   pull     a person drops one draft image until 11 pm; its row goes back to the Story pool (it was never shown)
 *            and the next pass fills the slot with a new draw.
 *   lock     a full draft locks at 11 pm New York the night before (a day already under way locks as soon as it is
 *            full). Only locked days are exported, and a locked day never changes. A past draft still short is missed.
 *   live     once a locked day's date starts, its images go into the used-photo ledger (recordUsedPhotos, vertical
 *            real_or_ai): "used" means published. Until then lib/photos/pending.ts holds them like a built Story's.
 *   export   locked days in the website's contract (game-contract.ts), oldest first, at most 60 a call.
 *
 * No model is called anywhere here: the game spends nothing but storage. Nothing is swept (CLAUDE.md rule 2): the
 * reads are this series' pool, its sets, the game's own rows and the ledger.
 */
import { exportAuthorized } from '@/lib/stories/trivia/export-auth';
import { revealCopy } from '@/lib/stories/build/real-or-ai';
import type { Queryable, StoriesDb } from '@/lib/stories/db';
import { openPool } from '@/lib/stories/pool';
import { nyDate } from '@/lib/stories/repository';
import { STORIES_BUCKET } from '@/lib/stories/storage';
import { EMPTY_LEDGER, usedMatch, type UsedLedger } from '@/lib/photos/used-match';
import type { Query } from '@/lib/social/store/pg';

import { roaDayProblems, revealProblems, ROA_GAME_SIZE, type HubRoaDay, type HubRoaExport, type RoaReveal } from './game-contract';
import { boxCentre, gameBox, gameCopy, gameImageId, gameObjectPath, type GameBox, type RoaGameStore } from './game-image';
import { readRoaHistory } from './history';
import { ROA_SERIES, roaPoolKey, type Provenance, type RoaPoolPayload, type Subject, type TellBox, type Truth } from './types';
import { bareImageKey, candidateProblems } from './validate';

export { ROA_GAME_SIZE };

/** stories.settings key holding `{ date: 'YYYY-MM-DD' }`: the New York date of the game's Day 1. */
export const ROA_GAME_LAUNCH_KEY = 'roa_game_launch';
/** Tomorrow's day is built after the 3:00 candidate run. */
export const ROA_GAME_BUILD_AFTER = '03:30';
/** The day locks at 11 pm New York the night before it goes live. */
export const ROA_GAME_LOCK_AT = '23:00';
/** The export returns at most this many days a call. */
export const ROA_EXPORT_MAX_DAYS = 60;
/** A day the pool could not fill is tried again after this long (new images come from the 3:00 run). */
export const ROA_SHORT_RETRY_MS = 60 * 60_000;
/** The supply check (§4.1): images that reached the pool after screening, a day, over this many days. */
export const ROA_SUPPLY_DAYS = 14;
/** Under this many a day, the pool runs down: raise ROA_POOLED_TARGET. */
export const ROA_SUPPLY_LOW = 6;
/** Game days the real/AI draw looks back on to stay 50/50 (2026-12-06). */
export const ROA_BALANCE_DAYS = 7;
/** The draw's real odds never leave this band, so no slot is a sure thing. */
export const ROA_ODDS_MIN = 0.2;
export const ROA_ODDS_MAX = 0.8;

/**
 * The real odds for the next slot, from what the game showed before it: 50% when it is even, leaning toward the truth it
 * is short of by 10 points per image, within ROA_ODDS_MIN..ROA_ODDS_MAX.
 */
export function realOdds(seen: Record<Truth, number>): number {
  const short = (seen.real + seen.ai) / 2 - seen.real;
  return Math.min(ROA_ODDS_MAX, Math.max(ROA_ODDS_MIN, 0.5 + short / 10));
}

/** Draw the open slots' truths one by one, each counted toward the next slot's odds. */
export function drawGameTruths(n: number, seen: Record<Truth, number>, rand: () => number): Truth[] {
  const count = { ...seen };
  return Array.from({ length: n }, () => {
    const t: Truth = rand() < realOdds(count) ? 'real' : 'ai';
    count[t]++;
    return t;
  });
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** One game image as stored on its day (play order). `key` and `provenance` stay here; the export never sends them. */
export type RoaGameImage = {
  id: string;
  position: number;
  /** The pool key (`roa:<imageKey>`): traceable here, never exported. */
  key: string;
  truth: Truth;
  subject: Subject;
  twinOf: string | null;
  difficulty: number;
  image: { url: string; width: number; height: number; focus?: { x: number; y: number }; subject?: GameBox; path: string; bytes: number; quality: number };
  reveal: RoaReveal;
  provenance: Provenance;
  /** The pool's own file (`roa/candidates/<imageKey>.jpg`, stories bucket): the ledger's key for it. */
  storagePath: string;
};

export type RoaGameLog = { at: string; kind: 'build' | 'short' | 'skip' | 'pull' | 'lock' | 'missed' | 'live' | 'note'; key?: string; detail: string };

export type RoaGameDayRow = {
  day_number: number;
  ny_date: string;
  status: 'draft' | 'locked';
  images: RoaGameImage[];
  log: RoaGameLog[];
  built_at: string | null;
  locked_at: string | null;
  live_at: string | null;
};

export const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Day 1 is the launch date; each New York date after it is the next day (a missed date keeps its number unused). */
export const dayNumberOf = (launch: string, date: string): number => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${launch}T12:00:00Z`)) / 86_400_000) + 1;
const nyClock = (at: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/* ── Launch date ─────────────────────────────────────────────────────── */

export async function readRoaLaunch(db: Queryable): Promise<string | null> {
  const { rows } = await db.query<{ value: { date?: string } | null }>(`SELECT value FROM stories.settings WHERE key = $1`, [ROA_GAME_LAUNCH_KEY]);
  const d = rows[0]?.value?.date;
  return typeof d === 'string' && ISO.test(d) ? d : null;
}

/**
 * Set Day 1's date (null: off). Refused once a day has locked (its number is final and the site may have imported it).
 * Drafts were numbered from the old date: their rows go back to the Story pool and the drafts are deleted.
 */
export async function saveRoaLaunch(db: Queryable, date: string | null, by?: string): Promise<string | null> {
  if (date !== null && !ISO.test(date)) throw new Error('launch date must be YYYY-MM-DD');
  const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM stories.roa_game_days WHERE status = 'locked'`);
  if ((rows[0]?.n ?? 0) > 0) throw new Error('a game day has already locked; the launch date can no longer change');
  const drafts = await readRoaDays(db, { status: 'draft' });
  await release(db, drafts.flatMap((d) => d.images.map((i) => i.key)));
  await db.query(`DELETE FROM stories.roa_game_days WHERE status = 'draft'`);
  if (date === null) await db.query(`DELETE FROM stories.settings WHERE key = $1`, [ROA_GAME_LAUNCH_KEY]);
  else await db.query(
    `INSERT INTO stories.settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [ROA_GAME_LAUNCH_KEY, JSON.stringify({ date, by: by ?? null, at: new Date().toISOString() })],
  );
  return date;
}

/* ── Rows ────────────────────────────────────────────────────────────── */

const rowSql = `SELECT day_number, to_char(ny_date, 'YYYY-MM-DD') AS ny_date, status, images, log, built_at, locked_at, live_at FROM stories.roa_game_days`;

export async function readRoaDay(db: Queryable, date: string): Promise<RoaGameDayRow | null> {
  const { rows } = await db.query<RoaGameDayRow>(`${rowSql} WHERE ny_date = $1::date`, [date]);
  return rows[0] ?? null;
}

export async function readRoaDays(db: Queryable, opts: { from?: string; status?: 'draft' | 'locked' } = {}): Promise<RoaGameDayRow[]> {
  const { rows } = await db.query<RoaGameDayRow>(
    `${rowSql} WHERE ($1::date IS NULL OR ny_date >= $1::date) AND ($2::text IS NULL OR status = $2) ORDER BY ny_date`,
    [opts.from ?? null, opts.status ?? null],
  );
  return rows;
}

async function saveDraft(db: Queryable, d: Pick<RoaGameDayRow, 'day_number' | 'ny_date' | 'images' | 'log'>): Promise<void> {
  await db.query(
    `INSERT INTO stories.roa_game_days (day_number, ny_date, status, images, log, built_at)
     VALUES ($1, $2::date, 'draft', $3::jsonb, $4::jsonb, now())
     ON CONFLICT (ny_date) DO UPDATE SET images = EXCLUDED.images, log = EXCLUDED.log, built_at = now()
      WHERE stories.roa_game_days.status = 'draft'`,
    [d.day_number, d.ny_date, JSON.stringify(d.images), JSON.stringify(d.log.slice(-200))],
  );
}

/** Reserve: a game day's rows are used, so the Stories (openPool: unused rows only) never pick them. */
async function reserve(db: Queryable, keys: string[], at: Date): Promise<void> {
  if (keys.length) await db.query(`UPDATE stories.pool SET used_at = $3::timestamptz WHERE series = $1 AND key = ANY($2::text[]) AND used_at IS NULL`, [ROA_SERIES, keys, at.toISOString()]);
}
/** Back to the Story pool: only rows no player has seen (a pulled draft image, a launch reset). */
async function release(db: Queryable, keys: string[]): Promise<void> {
  if (keys.length) await db.query(`UPDATE stories.pool SET used_at = NULL WHERE series = $1 AND key = ANY($2::text[])`, [ROA_SERIES, keys]);
}

/** Image keys every other game day holds (any status), plus every key pulled from any day: never offered again. */
/** The truths the game showed on the ROA_BALANCE_DAYS days before `date` (built days, as they stand). */
async function recentTruths(db: Queryable, date: string): Promise<Record<Truth, number>> {
  const { rows } = await db.query<{ truth: string; n: string | number }>(
    `SELECT im->>'truth' AS truth, count(*) AS n FROM stories.roa_game_days d, jsonb_array_elements(d.images) im
      WHERE d.ny_date < $1::date AND d.ny_date >= $1::date - $2::int GROUP BY 1`,
    [date, ROA_BALANCE_DAYS],
  );
  const seen: Record<Truth, number> = { real: 0, ai: 0 };
  for (const r of rows) if (r.truth === 'real' || r.truth === 'ai') seen[r.truth] += Number(r.n);
  return seen;
}

async function gameKeys(db: Queryable, except: string): Promise<Set<string>> {
  const { rows } = await db.query<{ key: string | null }>(
    `SELECT im->>'key' AS key FROM stories.roa_game_days d, jsonb_array_elements(d.images) im WHERE d.ny_date <> $1::date
     UNION
     SELECT l->>'key' AS key FROM stories.roa_game_days d, jsonb_array_elements(d.log) l WHERE l->>'kind' = 'pull'`,
    [except],
  );
  return new Set(rows.map((r) => r.key).filter((k): k is string => !!k).map(bareImageKey));
}

/* ── The reveal ──────────────────────────────────────────────────────── */

/**
 * The reveal the website shows for a pool image: exactly the reveal Story frame's copy (revealCopy, which uses
 * receiptOf / originOf), minus the photo and the round. The same code, so the two never drift apart.
 */
export function revealOf(p: RoaPoolPayload): RoaReveal {
  const r = revealCopy(p, 1, { src: '', credit: '', kind: 'scene' });
  return {
    payoff: r.payoff,
    ...(r.payoff === 'effort' && r.line ? { line: r.line } : {}),
    ...(r.payoff === 'prompt' && r.prompt ? { prompt: r.prompt } : {}),
    ...((r.payoff === 'camera' || r.payoff === 'origin') && r.receipt ? { receipt: { head: r.receipt.head, rows: [...r.receipt.rows] } } : {}),
    proof: r.proof,
  };
}

/* ── Choosing (pure) ─────────────────────────────────────────────────── */

/** What a day already holds, for the twin and subject rules. */
export type KeptImage = { imageKey: string; subject: string; twinOf: string | null };

export type GameChoice = { picks: RoaPoolPayload[]; truths: Truth[]; skipped: Array<{ key: string; why: string }>; log: string[] };

/**
 * Choose one pool row per slot. `truths` are the slots' draws (drawGameTruths, made by the caller). Each slot takes the
 * hardest row of its truth that `problemOf` passes, on a subject the day does not have yet while one is left, never
 * the twin of an image the day holds. A truth the pool cannot fill takes the other one (logged); a slot neither can
 * fill ends the choice short. Rows `problemOf` fails come back as skipped and are not asked again.
 */
export function chooseGameImages(pool: readonly RoaPoolPayload[], truths: readonly Truth[], problemOf: (p: RoaPoolPayload) => string | null, kept: readonly KeptImage[] = []): GameChoice {
  const order = [...pool].sort((a, b) => b.screen.difficulty - a.screen.difficulty || a.c.imageKey.localeCompare(b.c.imageKey));
  const held: KeptImage[] = [...kept];
  const verdict = new Map<string, string | null>();
  const skipped: GameChoice['skipped'] = [];
  const picks: RoaPoolPayload[] = [];
  const out: Truth[] = [];
  const log: string[] = [];
  const twins = (p: RoaPoolPayload, k: KeptImage) => p.c.twinOf === k.imageKey || k.twinOf === p.c.imageKey;
  const ok = (p: RoaPoolPayload) => {
    if (!verdict.has(p.c.imageKey)) {
      const why = problemOf(p);
      verdict.set(p.c.imageKey, why);
      if (why) skipped.push({ key: roaPoolKey(p.c.imageKey), why });
    }
    return verdict.get(p.c.imageKey) === null;
  };
  const take = (truth: Truth, newSubject: boolean): RoaPoolPayload | null => {
    for (const p of order) {
      if (p.c.truth !== truth || held.some((k) => k.imageKey === p.c.imageKey || twins(p, k))) continue;
      if (newSubject && held.some((k) => k.subject === p.c.subject)) continue;
      if (ok(p)) return p;
    }
    return null;
  };
  for (const [i, truth] of truths.entries()) {
    const other: Truth = truth === 'real' ? 'ai' : 'real';
    let p = take(truth, true) ?? take(truth, false);
    let got = truth;
    if (!p) {
      p = take(other, true) ?? take(other, false);
      if (p) {
        got = other;
        log.push(`slot ${i + 1}: no ${truth} image left, took ${other}`);
      }
    }
    if (!p) break;
    picks.push(p);
    out.push(got);
    held.push({ imageKey: p.c.imageKey, subject: p.c.subject, twinOf: p.c.twinOf ?? null });
  }
  return { picks, truths: out, skipped, log };
}

/* ── Build ───────────────────────────────────────────────────────────── */

export type RoaGameBuildDeps = {
  /** The stories database: the pool, the sets and the game's rows. */
  db: StoriesDb;
  now: Date;
  /** The shared database the used-photo ledger lives in (default `db`). */
  sourceDb?: Queryable;
  /** The used-photo ledger, published and held (default readUsedLedger on sourceDb). */
  used?: () => Promise<UsedLedger>;
  /** Truth draws (tests pass a seeded one). */
  rand?: () => number;
  /** A stored candidate's bytes (default: the stories bucket). */
  download?: (storagePath: string) => Promise<Buffer>;
  /** Where game copies go (default: the public roa-game bucket). */
  store?: RoaGameStore;
  newId?: () => string;
  newPath?: () => string;
  /** The main subject's box in an image, from the vision model (default: Jev's subject call; tests stub it). */
  subjectOf?: SubjectOf;
  log?: (line: string) => void;
};

export type SubjectOf = (jpeg: Buffer, imageKey: string) => Promise<TellBox | null>;

/** Jev's subject call, for rows screened before it existed and for reframing a game copy. Null on no answer. */
export function liveSubjectOf(db: StoriesDb): SubjectOf {
  return async (jpeg, imageKey) => {
    const { askSubjectBox, liveRoaVisionTransport } = await import('./screen');
    return askSubjectBox({ db, vision: liveRoaVisionTransport }, { jpeg, imageKey });
  };
}

export type RoaGameBuildResult =
  | { date: string; dayNumber: number; images: number; real: number; added: number }
  | { date: string; short: string; eligible: number }
  | { skipped: string };

/** How many copy rounds a build tries when an image cannot be copied (each round redraws only the failed slots' rows). */
const COPY_ROUNDS = 3;

/** The day the builder works on now, or null: today while it is the launch day or a day under way, then tomorrow after 3:30. */
export async function roaDayToBuild(db: Queryable, launch: string, now: Date): Promise<string | null> {
  const today = nyDate(now);
  const tomorrow = addDays(today, 1);
  for (const date of [today, tomorrow]) {
    if (date < launch) continue;
    if (date === tomorrow && nyClock(now) < ROA_GAME_BUILD_AFTER) continue;
    const row = await readRoaDay(db, date);
    if (row?.status === 'locked') continue;
    if (row && row.images.length >= ROA_GAME_SIZE) continue;
    if (date === today && date !== launch && !row) continue; // a day never started is not built on the day itself
    const short = [...(row?.log ?? [])].reverse().find((l) => l.kind === 'short');
    if (short && now.getTime() - Date.parse(short.at) < ROA_SHORT_RETRY_MS) continue;
    return date;
  }
  return null;
}

export async function buildRoaGameDay(deps: RoaGameBuildDeps, date: string, launch: string): Promise<RoaGameBuildResult> {
  const { db, now } = deps;
  const stamp = now.toISOString();
  const existing = await readRoaDay(db, date);
  if (existing?.status === 'locked') return { skipped: `${date} is locked` };
  const kept = [...(existing?.images ?? [])].sort((a, b) => a.position - b.position);
  if (kept.length >= ROA_GAME_SIZE) return { skipped: `${date} is full` };
  const dayNumber = existing?.day_number ?? dayNumberOf(launch, date);
  const log: RoaGameLog[] = [...(existing?.log ?? [])];

  // What is off limits: posted or waiting Stories, other game days and pulls, the ledger (published and held).
  const pool = (await openPool(db, ROA_SERIES)).roa ?? [];
  const storyUsed = (await readRoaHistory(db)).usedKeys;
  const gameUsed = await gameKeys(db, date);
  let ledger: UsedLedger = EMPTY_LEDGER;
  try {
    const src = deps.sourceDb ?? db;
    ledger = await (deps.used ?? (async () => (await import('@/lib/photos/used')).readUsedLedger((t, p) => src.query(t, p) as never, now)))();
  } catch (err) {
    log.push({ at: stamp, kind: 'note', detail: `used-photo ledger not read (${msg(err)}): the series' own history only` });
  }
  const failedCopy = new Map<string, string>();
  const problemOf = (p: RoaPoolPayload): string | null => {
    const key = p.c.imageKey;
    if (failedCopy.has(key)) return failedCopy.get(key)!;
    if (gameUsed.has(key)) return 'already on a game day, or pulled from one';
    const cp = candidateProblems(p.c, { used: storyUsed });
    if (cp.length) return cp.join('; ');
    const prov = p.c.provenance;
    const src = 'src' in prov && typeof prov.src === 'string' ? prov.src : null;
    const hit = (src ? usedMatch(ledger, { url: src }) : null) ?? usedMatch(ledger, { url: `storage:${STORIES_BUCKET}/${p.c.storagePath}` });
    if (hit) return `used-photo ledger: ${hit}`;
    const rp = revealProblems(p.c.truth, revealOf(p));
    return rp.length ? `reveal: ${rp.join('; ')}` : null;
  };

  // The open slots, each drawn real or AI on its own (never balanced within a day, §4.4), the odds leaning toward the
  // truth the last week (and this day's kept images) were short of.
  const taken = new Set(kept.map((k) => k.position));
  const slots = Array.from({ length: ROA_GAME_SIZE }, (_, i) => i + 1).filter((n) => !taken.has(n));
  const rand = deps.rand ?? Math.random;
  const seen = await recentTruths(db, date);
  for (const k of kept) if (k.truth === 'real' || k.truth === 'ai') seen[k.truth]++;
  const truths = drawGameTruths(slots.length, seen, rand);
  const keptShape: KeptImage[] = kept.map((k) => ({ imageKey: bareImageKey(k.key), subject: k.subject, twinOf: k.twinOf }));

  let download = deps.download;
  if (!download) {
    const { createStoriesStorage } = await import('@/lib/stories/storage');
    const s = createStoriesStorage();
    download = (path: string) => s.download(path);
  }
  let store = deps.store;
  if (!store) store = (await import('./game-image')).createRoaGameStore();
  const copies = new Map<string, RoaGameImage>();
  const makeCopy = async (p: RoaPoolPayload): Promise<RoaGameImage> => {
    const src = await download!(p.c.storagePath);
    // Every game image is framed on a vision box: a row screened before RA-28 has none, so it is asked for here.
    const box = p.screen.subjectBox ?? (await (deps.subjectOf ?? liveSubjectOf(deps.db as StoriesDb))(src, p.c.imageKey));
    const copy = await gameCopy(src, box ?? null);
    const path = (deps.newPath ?? gameObjectPath)();
    await store!.upload(path, copy.jpeg);
    return {
      id: (deps.newId ?? gameImageId)(),
      position: 0,
      key: roaPoolKey(p.c.imageKey),
      truth: p.c.truth,
      subject: p.c.subject,
      twinOf: p.c.twinOf ?? null,
      difficulty: p.screen.difficulty,
      image: { url: store!.url(path), width: copy.width, height: copy.height, focus: copy.focus, ...(copy.subject ? { subject: copy.subject } : {}), path, bytes: copy.jpeg.length, quality: copy.quality },
      reveal: revealOf(p),
      provenance: p.c.provenance,
      storagePath: p.c.storagePath,
    };
  };

  let choice = chooseGameImages(pool, truths, problemOf, keptShape);
  for (let round = 1; round <= COPY_ROUNDS && choice.picks.length === slots.length; round++) {
    let failed = false;
    for (const p of choice.picks) {
      if (copies.has(p.c.imageKey)) continue;
      try {
        copies.set(p.c.imageKey, await makeCopy(p));
      } catch (err) {
        failed = true;
        failedCopy.set(p.c.imageKey, `game copy failed: ${msg(err).slice(0, 200)}`);
      }
    }
    if (!failed) break;
    choice = chooseGameImages(pool, truths, problemOf, keptShape);
  }
  const loggedSkips = new Set(log.filter((l) => l.kind === 'skip').map((l) => l.key));
  for (const s of choice.skipped) if (!loggedSkips.has(s.key)) log.push({ at: stamp, kind: 'skip', key: s.key, detail: s.why.slice(0, 300) });
  for (const line of choice.log) log.push({ at: stamp, kind: 'note', detail: line });
  const allCopied = choice.picks.length === slots.length && choice.picks.every((p) => copies.has(p.c.imageKey));
  const used = new Set(allCopied ? choice.picks.map((p) => p.c.imageKey) : []);
  const orphans = [...copies.entries()].filter(([k]) => !used.has(k)).map(([, im]) => im.image.path);
  if (orphans.length) await store.remove(orphans).catch(() => undefined);

  if (!allCopied) {
    const eligible = kept.length + choice.picks.filter((p) => !failedCopy.has(p.c.imageKey)).length;
    const short = `only ${eligible} of ${ROA_GAME_SIZE} eligible images; no game day built (the pool has ${pool.length} open rows)`;
    log.push({ at: stamp, kind: 'short', detail: short });
    await saveDraft(db, { day_number: dayNumber, ny_date: date, images: kept, log });
    return { date, short, eligible };
  }
  const added = choice.picks.map((p, i) => ({ ...copies.get(p.c.imageKey)!, position: slots[i]! }));
  const images = [...kept, ...added].sort((a, b) => a.position - b.position);
  log.push({ at: stamp, kind: 'build', detail: `${added.length} added (${added.map((a) => `${a.position}:${a.truth}`).join(', ')})` });
  await saveDraft(db, { day_number: dayNumber, ny_date: date, images, log });
  await reserve(db, added.map((a) => a.key), now);
  return { date, dayNumber, images: images.length, real: images.filter((i) => i.truth === 'real').length, added: added.length };
}

/* ── Pull ────────────────────────────────────────────────────────────── */

/** A person drops one draft image: its row goes back to the Story pool, and the builder fills the slot on its next pass. */
export async function pullRoaImage(db: Queryable, date: string, id: string, by: string | null, now: Date = new Date(), store?: Pick<RoaGameStore, 'remove'>): Promise<RoaGameDayRow> {
  const d = await readRoaDay(db, date);
  if (!d) throw new Error(`no game day on ${date}`);
  if (d.status !== 'draft') throw new Error(`${date} is locked`);
  const im = d.images.find((x) => x.id === id);
  if (!im) throw new Error(`${id} is not in ${date}'s game`);
  const entry: RoaGameLog = { at: now.toISOString(), kind: 'pull', key: im.key, detail: `pulled position ${im.position}${by ? ` by ${by}` : ''}` };
  await db.query(
    `UPDATE stories.roa_game_days SET images = $2::jsonb, log = log || $3::jsonb WHERE ny_date = $1::date AND status = 'draft'`,
    [date, JSON.stringify(d.images.filter((x) => x.id !== id)), JSON.stringify([entry])],
  );
  await release(db, [im.key]);
  if (store) await store.remove([im.image.path]).catch(() => undefined);
  return (await readRoaDay(db, date))!;
}

/* ── Lock ────────────────────────────────────────────────────────────── */

/** Lock one full draft now (the worker's 11 pm rule, or a person locking a test day). False when it is not a full draft. */
/**
 * Reframe a built day (draft or locked; the website takes a corrected crop even on a played day): ask the vision model
 * for the main subject's box on each game copy as published, and set `subject` and `focus` (its centre). Nothing else
 * changes. An image with no answer keeps what it had.
 */
export async function reframeRoaDay(db: Queryable, date: string, now: Date, subjectOf: SubjectOf, fetchImage: (url: string) => Promise<Buffer>): Promise<{ framed: number; kept: number }> {
  const day = await readRoaDay(db, date);
  if (!day) throw new Error(`no game day for ${date}`);
  let framed = 0;
  const images: RoaGameImage[] = [];
  for (const im of day.images) {
    const b = await subjectOf(await fetchImage(im.image.url), im.key.slice(4));
    const subject = b ? gameBox(b.x, b.y, b.x + b.w, b.y + b.h) : null;
    if (subject) framed++;
    images.push(subject ? { ...im, image: { ...im.image, subject, focus: boxCentre(subject) } } : im);
  }
  const note = { at: now.toISOString(), kind: 'note', detail: `reframed: ${framed} of ${images.length} images got a subject box` };
  await db.query(`UPDATE stories.roa_game_days SET images = $2::jsonb, log = log || $3::jsonb WHERE ny_date = $1::date`, [date, JSON.stringify(images), JSON.stringify([note])]);
  return { framed, kept: images.length - framed };
}

export async function lockRoaDay(db: Queryable, date: string, now: Date): Promise<boolean> {
  const d = await readRoaDay(db, date);
  if (!d || d.status !== 'draft' || d.images.length !== ROA_GAME_SIZE) return false;
  const { rows } = await db.query<{ ny_date: string }>(
    `UPDATE stories.roa_game_days SET status = 'locked', locked_at = $2::timestamptz, log = log || $3::jsonb
      WHERE ny_date = $1::date AND status = 'draft' AND jsonb_array_length(images) = $4 RETURNING ny_date`,
    [date, now.toISOString(), JSON.stringify([{ at: now.toISOString(), kind: 'lock', detail: `locked with ${ROA_GAME_SIZE}` }]), ROA_GAME_SIZE],
  );
  if (rows.length) await reserve(db, d.images.map((i) => i.key), now); // used for good (already are)
  return rows.length > 0;
}

/** Lock every full draft whose time has come; a past draft still short is missed (logged once, its rows released). */
export async function lockRoaDue(db: Queryable, now: Date): Promise<{ locked: string[]; missed: string[] }> {
  const today = nyDate(now);
  const tomorrow = addDays(today, 1);
  const lockable = (date: string) => date <= today || (date === tomorrow && nyClock(now) >= ROA_GAME_LOCK_AT);
  const out = { locked: [] as string[], missed: [] as string[] };
  for (const d of await readRoaDays(db, { status: 'draft' })) {
    if (!lockable(d.ny_date)) continue;
    if (d.images.length === ROA_GAME_SIZE) {
      if (await lockRoaDay(db, d.ny_date, now)) out.locked.push(d.ny_date);
    } else if (d.ny_date < today && !d.log.some((l) => l.kind === 'missed')) {
      await release(db, d.images.map((i) => i.key));
      await db.query(
        `UPDATE stories.roa_game_days SET images = '[]'::jsonb, log = log || $2::jsonb WHERE ny_date = $1::date AND status = 'draft'`,
        [d.ny_date, JSON.stringify([{ at: now.toISOString(), kind: 'missed', detail: `only ${d.images.length} of ${ROA_GAME_SIZE} by its date; not exported` }])],
      );
      out.missed.push(d.ny_date);
    }
  }
  return out;
}

/* ── Live: the used-photo ledger ─────────────────────────────────────── */

export type GoLiveDeps = {
  /** Writes the ledger rows (default recordUsedPhotos on `query`). */
  record?: (entries: import('@/lib/photos/used-match').UsedPhotoEntry[]) => Promise<number>;
  /** Hashing for the ledger rows (default: read each photo; best effort). */
  hash?: import('@/lib/photos/published-posts').PhotoHashDeps;
};

/**
 * A locked day whose New York date has started is published: its images go into the used-photo ledger (vertical
 * real_or_ai, post `game-<date>`) once, and the day is marked live. Until then lib/photos/pending.ts holds them.
 */
export async function goLiveRoaDays(db: Queryable, query: Query, now: Date, deps: GoLiveDeps = {}): Promise<string[]> {
  const today = nyDate(now);
  const { rows } = await db.query<RoaGameDayRow>(`${rowSql} WHERE status = 'locked' AND live_at IS NULL AND ny_date <= $1::date ORDER BY ny_date`, [today]);
  const out: string[] = [];
  if (!rows.length) return out;
  const pp = await import('@/lib/photos/published-posts');
  const { recordUsedPhotos } = await import('@/lib/photos/used');
  const record = deps.record ?? ((entries) => recordUsedPhotos(query, entries));
  for (const d of rows) {
    const post = pp.roaGameCandidate({ nyDate: d.ny_date, builtAt: d.locked_at, images: d.images });
    const n = await record(pp.entriesFor({ ...post, photos: await pp.withHashes(post.photos, deps.hash ?? {}) }, now, null));
    await db.query(
      `UPDATE stories.roa_game_days SET live_at = $2::timestamptz, log = log || $3::jsonb WHERE ny_date = $1::date AND live_at IS NULL`,
      [d.ny_date, now.toISOString(), JSON.stringify([{ at: now.toISOString(), kind: 'live', detail: `${n} photos into the used-photo ledger` }])],
    );
    out.push(d.ny_date);
  }
  return out;
}

/* ── Export (the website's contract) ─────────────────────────────────── */

/** One locked day in the contract, or null when it would fail the website's checks (the site would skip it anyway). */
export function exportRoaDay(d: Pick<RoaGameDayRow, 'day_number' | 'ny_date' | 'images'>): HubRoaDay | null {
  if (d.images.length !== ROA_GAME_SIZE) return null;
  const day: HubRoaDay = {
    dayNumber: d.day_number,
    nyDate: d.ny_date,
    images: [...d.images].sort((a, b) => a.position - b.position).map((im) => ({
      id: im.id,
      position: im.position,
      image: { url: im.image.url, width: im.image.width, height: im.image.height, ...(im.image.focus ? { focus: { x: im.image.focus.x, y: im.image.focus.y } } : {}), ...(im.image.subject ? { subject: { x: im.image.subject.x, y: im.image.subject.y, w: im.image.subject.w, h: im.image.subject.h } } : {}) },
      truth: im.truth,
      reveal: {
        payoff: im.reveal.payoff,
        ...(im.reveal.line !== undefined ? { line: im.reveal.line } : {}),
        ...(im.reveal.prompt !== undefined ? { prompt: im.reveal.prompt } : {}),
        ...(im.reveal.receipt ? { receipt: { head: im.reveal.receipt.head, rows: [...im.reveal.receipt.rows] } } : {}),
        proof: im.reveal.proof,
      },
    })),
  };
  return roaDayProblems(day).length ? null : day;
}

/** Locked days after `after` (a New York date), oldest first, at most ROA_EXPORT_MAX_DAYS. */
export async function exportRoaDays(db: Queryable, after: string | null, limit = ROA_EXPORT_MAX_DAYS): Promise<HubRoaExport> {
  const { rows } = await db.query<RoaGameDayRow>(
    `${rowSql} WHERE status = 'locked' AND ($1::date IS NULL OR ny_date > $1::date) ORDER BY ny_date LIMIT $2`,
    [after, limit],
  );
  const days: HubRoaDay[] = [];
  for (const r of rows) {
    const day = exportRoaDay(r);
    if (day) days.push(day);
    else console.error(`roa-game export: ${r.ny_date} fails the website's checks; left out`);
  }
  return { days };
}

/** GET /api/public/real-or-ai-game/days, without Next: the status and body (the route wraps it; tests call it). */
export async function roaExportResponse(db: Queryable, authorization: string | null, after: string | null, token: string | undefined): Promise<{ status: number; body: unknown }> {
  if (!exportAuthorized(authorization, token)) return { status: 401, body: { error: 'Unauthorized' } };
  if (after !== null && !ISO.test(after)) return { status: 400, body: { error: 'after must be YYYY-MM-DD' } };
  return { status: 200, body: await exportRoaDays(db, after) };
}

/* ── Supply (§4.1) ───────────────────────────────────────────────────── */

export type RoaSupply = { from: string; to: string; days: number; reached: number; perDay: number; low: boolean };

/**
 * How many images a day reached the pool after screening, over the ROA_SUPPLY_DAYS pool days before `now`'s: rows the
 * daily run wrote (payload writtenOn) still in the pool, used or not, plus those the cap or a provenance check archived
 * later. One-box seeds are left out. `low` when under ROA_SUPPLY_LOW a day: raise ROA_POOLED_TARGET.
 */
export async function roaSupply(db: Queryable, now: Date, days = ROA_SUPPLY_DAYS): Promise<RoaSupply> {
  const to = nyDate(now);
  const from = addDays(to, -days);
  const where = `key LIKE 'roa:%' AND COALESCE(payload->>'seed', 'false') <> 'true' AND payload->>'writtenOn' >= $1 AND payload->>'writtenOn' < $2`;
  const pool = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM stories.pool WHERE series = '${ROA_SERIES}' AND ${where}`, [from, to]);
  const arch = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM stories.roa_archive WHERE reason <> 'screen' AND ${where}`, [from, to]);
  const reached = (pool.rows[0]?.n ?? 0) + (arch.rows[0]?.n ?? 0);
  const perDay = Number((reached / days).toFixed(2));
  return { from, to, days, reached, perDay, low: perDay < ROA_SUPPLY_LOW };
}
