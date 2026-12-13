/**
 * The ideator's card pool (planning/Wild Card/ideator.md §The card pool; names and behaviour:
 * ideator-contract.md §Builder A). The best POOL_SIZE cards are the only cards the ideator reads.
 *
 * - Strength is Haiku's usefulness for the post, recomputed every night from the stored answers at
 *   the card's current age, gates included (rank.ts does all the scoring; nothing new here).
 * - A new post gets a card only by beating the weakest card (while there is room, passing the gates
 *   is enough): at most MAX_NEW_CARDS_PER_NIGHT a night, at most MAX_POOL_CARDS_PER_PAGE per page.
 * - Thumbs-up cards sit outside the cap and the page limit and are never pushed out.
 * - Cards that leave (beaten, moment passed, gated, used, thumbs-down) are archived to
 *   card-archive.jsonl beside the trend store, never deleted.
 *
 * Pure except the archive file helpers. Code here only enforces yes/no rules: the cap, the page
 * limit, "stronger than the weakest", a gate passing or not.
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { JudgeInput } from '@/lib/wild-card/trend/judge/post';
import { bucketValues, evaluateGates, usefulness } from '@/lib/wild-card/trend/rank';
import type { InterpretCard, Judgement } from '@/lib/wild-card/trend/types';

import {
  BRIEF_LOG_DAYS,
  DONT_COPY_SHOWN,
  MAX_NEW_CARDS_PER_NIGHT,
  MAX_POOL_CARDS_PER_PAGE,
  POOL_SIZE,
  type AdmissionPlan,
  type ArchivedCard,
  type BriefLogEntry,
  type Candidate,
  type LeaveReason,
  type PoolCard,
} from './types';

const DAY = 86_400_000;

export interface AdmissionOptions {
  /** Capped cards the pool holds (default POOL_SIZE). */
  size?: number;
  /** New cards a night (default MAX_NEW_CARDS_PER_NIGHT). */
  maxNew?: number;
  /** Capped cards per page across the pool (default MAX_POOL_CARDS_PER_PAGE). */
  maxPerPage?: number;
}

// ---------- strength ----------

/**
 * A post's age in days at `now`, rounded to 0.1 exactly as facts.ts rounds the judge's fact sheet,
 * so a card's strength on the night it is admitted equals tonight's usefulness from rank.
 */
export function ageDaysAt(takenAt: string, now: Date): number {
  return Math.round(((now.getTime() - Date.parse(takenAt)) / DAY) * 10) / 10;
}

/** overall_useful as rankJudgements reads it: a missing or non-numeric answer counts as 1. */
function overallUseful(j: Judgement): number {
  const v = j.answers.overall_useful;
  return typeof v === 'number' && Number.isFinite(v) ? v : 1;
}

/**
 * The card's strength and gates at its age on `now`: evaluateGates, bucketValues and usefulness from
 * rank.ts, applied exactly as rank applies them (weak gates included).
 */
export function strengthAt(c: Pick<PoolCard, 'judgement' | 'input'>, now: Date): { strength: number; failedGate: string | null; ageDays: number } {
  const ageDays = ageDaysAt(c.input.post.takenAt, now);
  const { failedGate } = evaluateGates(c.judgement, { format: c.input.facts.format, ageDays });
  const strength = usefulness(overallUseful(c.judgement), bucketValues(c.judgement, ageDays));
  return { strength, failedGate, ageDays };
}

/** Strongest first; ties by postId so every run orders the same way. The weakest is last. */
function strongestFirst(a: Pick<PoolCard, 'postId' | 'strength'>, b: Pick<PoolCard, 'postId' | 'strength'>): number {
  return b.strength - a.strength || a.postId.localeCompare(b.postId);
}

/** The page a card counts against for the per-page limit (lower-cased username, as Candidate.page). */
function pageOf(c: Pick<PoolCard, 'input'>): string {
  return c.input.post.username.toLowerCase();
}

// ---------- cards in and out ----------

export function newPoolCard(a: { input: JudgeInput; runDir: string; judgement: Judgement; questionSet: string; card: InterpretCard; now: Date }): PoolCard {
  if (a.judgement.postId !== a.input.post.id) throw new Error(`newPoolCard: judgement is for ${a.judgement.postId}, input for ${a.input.post.id}`);
  const at = a.now.toISOString();
  return {
    postId: a.input.post.id,
    input: a.input,
    runDir: a.runDir,
    judgement: a.judgement,
    questionSet: a.questionSet,
    card: a.card,
    strength: strengthAt(a, a.now).strength,
    addedAt: at,
    rescoredAt: at,
    thumb: null,
    note: null,
  };
}

export function toArchived(c: PoolCard, reason: LeaveReason, now: Date, briefId: string | null = null): ArchivedCard {
  return { ...asPoolCard(c), leftAt: now.toISOString(), reason, briefId };
}

/** Just the PoolCard fields (drops leftAt / reason / briefId from an archived copy). */
function asPoolCard(c: PoolCard): PoolCard {
  return {
    postId: c.postId,
    input: c.input,
    runDir: c.runDir,
    judgement: c.judgement,
    questionSet: c.questionSet,
    card: c.card,
    strength: c.strength,
    addedAt: c.addedAt,
    rescoredAt: c.rescoredAt,
    thumb: c.thumb,
    note: c.note,
  };
}

/** The newest archived copy of a post (latest leftAt; on a tie, the later line). */
function newestArchived(archive: readonly ArchivedCard[], postId: string): ArchivedCard | null {
  let best: ArchivedCard | null = null;
  for (const a of archive) {
    if (a.postId === postId && (!best || Date.parse(a.leftAt) >= Date.parse(best.leftAt))) best = a;
  }
  return best;
}

// ---------- nightly upkeep ----------

/**
 * Re-score every card at today's age. A card judged under another question set is stale: kept as is
 * (not re-scored, never removed here) and listed, until the runner re-judges it. A failed gate removes
 * a card (pop_moment → 'moment-passed', any other → 'gated'); thumbs-up cards never leave through
 * upkeep. Then, if the capped cards (thumb ≠ 'up', stale ones included) exceed POOL_SIZE, the weakest
 * re-scored capped cards leave as 'beaten'. Returns the pool strongest first.
 */
export function upkeep(pool: PoolCard[], now: Date, questionSet: string): { pool: PoolCard[]; left: ArchivedCard[]; stale: string[] } {
  const kept: PoolCard[] = [];
  const left: ArchivedCard[] = [];
  const stale: string[] = [];
  for (const c of pool) {
    if (c.questionSet !== questionSet) {
      kept.push(c);
      stale.push(c.postId);
      continue;
    }
    const s = strengthAt(c, now);
    const rescored: PoolCard = { ...c, strength: s.strength, rescoredAt: now.toISOString() };
    if (s.failedGate && c.thumb !== 'up') {
      left.push(toArchived(rescored, s.failedGate === 'pop_moment' ? 'moment-passed' : 'gated', now));
      continue;
    }
    kept.push(rescored);
  }

  // Trim to the cap. Stale strengths aren't comparable with tonight's, so only re-scored cards go.
  const staleIds = new Set(stale);
  const capped = kept.filter((c) => c.thumb !== 'up');
  const over = capped.length - POOL_SIZE;
  const out = new Set<string>();
  if (over > 0) {
    const trimmable = capped.filter((c) => !staleIds.has(c.postId)).sort(strongestFirst);
    for (const c of trimmable.slice(Math.max(0, trimmable.length - over))) out.add(c.postId);
  }
  for (const c of kept) if (out.has(c.postId)) left.push(toArchived(c, 'beaten', now));
  return { pool: kept.filter((c) => !out.has(c.postId)).sort(strongestFirst), left, stale };
}

// ---------- admission ----------

interface Slot {
  postId: string;
  page: string;
  strength: number;
  /** False for thumbs-up cards: outside the cap and the page limit, never evicted. */
  capped: boolean;
}

function weakest(slots: Slot[]): Slot {
  return [...slots].sort(strongestFirst)[slots.length - 1]!;
}

/**
 * Which of tonight's gate-passing, main-lane posts get a card, and which cards they push out.
 * Candidates go strongest first (ties: postId). In the pool → 'in-pool'; archived → 'archived';
 * MAX_NEW reached → 'nightly-limit'. If its page already holds maxPerPage capped cards it must beat
 * that page's weakest (and evicts it); otherwise it is admitted while the capped cards number fewer
 * than `size`, and once full it must beat the weakest capped card (and evicts it). Not stronger →
 * 'not-stronger'. Admitted posts join the working pool with strength = usefulness.
 *
 * Because candidates go strongest first and "beat" means strictly stronger, a later candidate can
 * never evict a card admitted earlier tonight: every eviction is a card already in the pool.
 */
export function planAdmission(pool: PoolCard[], candidates: Candidate[], archivedIds: ReadonlySet<string>, opts: AdmissionOptions = {}): AdmissionPlan {
  const size = opts.size ?? POOL_SIZE;
  const maxNew = opts.maxNew ?? MAX_NEW_CARDS_PER_NIGHT;
  const maxPerPage = opts.maxPerPage ?? MAX_POOL_CARDS_PER_PAGE;
  const working: Slot[] = pool.map((c) => ({ postId: c.postId, page: pageOf(c), strength: c.strength, capped: c.thumb !== 'up' }));
  const seen = new Set(pool.map((c) => c.postId));
  const plan: AdmissionPlan = { admit: [], evict: [], passed: [] };

  const ordered = [...candidates].sort((a, b) => b.usefulness - a.usefulness || a.postId.localeCompare(b.postId));
  for (const cand of ordered) {
    if (seen.has(cand.postId)) {
      plan.passed.push({ postId: cand.postId, why: 'in-pool' });
      continue;
    }
    if (archivedIds.has(cand.postId)) {
      plan.passed.push({ postId: cand.postId, why: 'archived' });
      continue;
    }
    if (plan.admit.length >= maxNew) {
      plan.passed.push({ postId: cand.postId, why: 'nightly-limit' });
      continue;
    }

    const capped = working.filter((s) => s.capped);
    const onPage = capped.filter((s) => s.page === cand.page);
    const pageFull = onPage.length >= maxPerPage;
    const poolFull = capped.length >= size;
    // A full page is checked first: the post must beat that page's weakest, whatever room is left.
    const rivals = pageFull ? onPage : poolFull ? capped : [];
    const victim = rivals.length ? weakest(rivals) : null;
    if ((pageFull || poolFull) && !(victim && cand.usefulness > victim.strength)) {
      plan.passed.push({ postId: cand.postId, why: 'not-stronger' });
      continue;
    }

    if (victim) {
      working.splice(working.indexOf(victim), 1);
      plan.evict.push({ postId: victim.postId, by: cand.postId });
    }
    working.push({ postId: cand.postId, page: cand.page, strength: cand.usefulness, capped: true });
    seen.add(cand.postId);
    plan.admit.push(cand.postId);
  }
  return plan;
}

/**
 * The same rule over the cards actually written tonight (strength = the card's own). An admitted post
 * whose card failed is simply absent, so the eviction it was planned to make doesn't happen. Evicted
 * cards leave as 'beaten'; `skipped` lists entries the rule turned away. Returns the pool strongest first.
 */
export function admitCards(pool: PoolCard[], entries: PoolCard[], now: Date, opts: AdmissionOptions = {}): { pool: PoolCard[]; left: ArchivedCard[]; skipped: string[] } {
  const byId = new Map(entries.map((e) => [e.postId, e]));
  const candidates: Candidate[] = entries.map((e) => ({ postId: e.postId, page: pageOf(e), usefulness: e.strength }));
  const plan = planAdmission(pool, candidates, new Set(), opts);
  const evicted = new Set(plan.evict.map((e) => e.postId));
  const left = pool.filter((c) => evicted.has(c.postId)).map((c) => toArchived(c, 'beaten', now));
  const next = [...pool.filter((c) => !evicted.has(c.postId)), ...plan.admit.map((id) => byId.get(id)!)].sort(strongestFirst);
  return { pool: next, left, skipped: plan.passed.map((p) => p.postId) };
}

// ---------- used and thumbs ----------

/** Tonight's brief was built on this card: it leaves as 'used'. Not in the pool → nothing changes. */
export function markUsed(pool: PoolCard[], postId: string, briefId: string, now: Date): { pool: PoolCard[]; left: ArchivedCard | null } {
  const c = pool.find((x) => x.postId === postId);
  if (!c) return { pool, left: null };
  return { pool: pool.filter((x) => x.postId !== postId), left: toArchived(c, 'used', now, briefId) };
}

/**
 * Lucas's thumb. Up: marks the pool card (and its note), or restores the newest archived copy into the
 * pool with a thumbs-up (`restored: true`). Down: the pool card leaves as 'thumbs-down'; a card that
 * already left gets a thumbs-down copy in the archive so it shows under "Don't copy". A null note keeps
 * the card's existing note. An id in neither the pool nor the archive throws.
 */
export function applyThumb(
  pool: PoolCard[],
  archive: ArchivedCard[],
  postId: string,
  thumb: 'up' | 'down',
  note: string | null,
  now: Date,
): { pool: PoolCard[]; left: ArchivedCard | null; restored: boolean } {
  const inPool = pool.find((c) => c.postId === postId) ?? null;
  const archived = inPool ? null : newestArchived(archive, postId);
  if (!inPool && !archived) throw new Error(`No card ${postId} in the pool or the archive.`);

  if (thumb === 'up') {
    if (inPool) {
      return { pool: pool.map((c) => (c.postId === postId ? { ...c, thumb: 'up' as const, note: note ?? c.note } : c)), left: null, restored: false };
    }
    const back = asPoolCard(archived!);
    const restored: PoolCard = { ...back, thumb: 'up', note: note ?? back.note };
    return { pool: [...pool, restored].sort(strongestFirst), left: null, restored: true };
  }

  const card = inPool ?? asPoolCard(archived!);
  const left = toArchived({ ...card, thumb: null, note: note ?? card.note }, 'thumbs-down', now);
  return { pool: inPool ? pool.filter((c) => c.postId !== postId) : pool, left, restored: false };
}

/**
 * The brainstormer's "Don't copy" list: posts whose newest archive record is a thumbs-down and that
 * aren't back in the pool, newest first, at most DONT_COPY_SHOWN. (Newest record, so a card later
 * restored by a thumbs-up and then used or beaten no longer counts as disliked.)
 */
export function dontCopyFrom(archive: ArchivedCard[], pool: PoolCard[]): ArchivedCard[] {
  const inPool = new Set(pool.map((c) => c.postId));
  const newest = new Map<string, ArchivedCard>();
  for (const a of archive) {
    const prev = newest.get(a.postId);
    if (!prev || Date.parse(a.leftAt) >= Date.parse(prev.leftAt)) newest.set(a.postId, a);
  }
  return [...newest.values()]
    .filter((a) => a.reason === 'thumbs-down' && !inPool.has(a.postId))
    .sort((a, b) => Date.parse(b.leftAt) - Date.parse(a.leftAt) || a.postId.localeCompare(b.postId))
    .slice(0, DONT_COPY_SHOWN);
}

// ---------- brief log ----------

/** Appends tonight's brief (replacing one with the same id, so a re-run doesn't double it) and drops nights older than BRIEF_LOG_DAYS. */
export function addBriefLog(log: BriefLogEntry[], entry: BriefLogEntry, now: Date): BriefLogEntry[] {
  const cutoff = now.getTime() - BRIEF_LOG_DAYS * DAY;
  return [...log.filter((e) => e.id !== entry.id), entry].filter((e) => Date.parse(`${e.night}T00:00:00Z`) >= cutoff);
}

// ---------- the archive file ----------

/** card-archive.jsonl beside the trend store. */
export function archivePath(storePath: string): string {
  return path.join(path.dirname(storePath), 'card-archive.jsonl');
}

/**
 * One JSON line per card, appended. The only rewrite: a torn final line (a write cut short, so no
 * newline after it) held no whole card and is dropped before the append.
 */
export async function appendArchive(file: string, cards: ArchivedCard[]): Promise<void> {
  if (!cards.length) return;
  await mkdir(path.dirname(file), { recursive: true });
  const body = `${cards.map((c) => JSON.stringify(c)).join('\n')}\n`;
  const cur = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return '';
    throw e;
  });
  if (cur && !cur.endsWith('\n')) await writeFile(file, cur.slice(0, cur.lastIndexOf('\n') + 1) + body, 'utf8');
  else await appendFile(file, body, 'utf8');
}

/**
 * A missing file is an empty archive. A corrupt line throws (never silently lose history), except a
 * torn final line with no newline after it, which held no whole card.
 */
export async function readArchive(file: string): Promise<ArchivedCard[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  const cards: ArchivedCard[] = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    try {
      cards.push(JSON.parse(line) as ArchivedCard);
    } catch {
      if (i === lines.length - 1) return;
      throw new Error(`${file}: line ${i + 1} is not valid JSON`);
    }
  });
  return cards;
}
