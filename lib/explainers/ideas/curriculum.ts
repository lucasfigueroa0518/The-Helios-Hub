import { normalizeTerm } from '@/lib/explainers/ideas/coverage';
import { type SyllabusTopic } from '@/lib/explainers/ideas/syllabus';
import { SYLLABUS_V4 } from '@/lib/explainers/ideas/front/syllabus-v4';

/**
 * The curriculum (Lucas, 2026-11-21): the fixed syllabus (syllabus.ts) in teaching order. The nightly idea cycle asks
 * it for the next topics to write, fundamentals first; the generator writes one idea per assigned topic from its term. Scores stay quality gates; `rank` decides the order (topics.syllabus_rank, POOL_ORDER_BY). Pure: no
 * database, no model.
 *
 * Teaching order is the file's AI topics and its CS topics, each in file order, woven together so CS topics come
 * evenly through the run at the syllabus's own CS share (about 1 in 3, 2026-11-22), never a long stretch of one kind
 * (the file groups CS into its own level and units). A topic still never comes before one it requires.
 */

/** A syllabus topic (term, kind, requires, aka) with its place in the curriculum. */
export type CurriculumTopic = SyllabusTopic & {
  /** Position in the teaching order, 0-based. */
  rank: number;
  level: number;
  levelName: string;
  unitId: string;
  unitName: string;
};

type Placed = Omit<CurriculumTopic, 'rank'>;

/** The file's topics woven into teaching order (see the file note). Exported for its test. */
export function weave(topics: readonly Placed[]): Placed[] {
  const queues = { ai: topics.filter((t) => t.kind !== 'cs'), cs: topics.filter((t) => t.kind === 'cs') };
  const share = queues.cs.length / Math.max(1, topics.length);
  const byTerm = new Map(topics.map((t) => [t.term.toLowerCase(), t]));
  const done = new Set<string>();
  const out: Placed[] = [];
  let cs = 0;
  // a topic goes in after whatever it requires that isn't in yet (pulled forward, its own prerequisites first)
  const place = (t: Placed) => {
    if (done.has(t.term.toLowerCase())) return;
    done.add(t.term.toLowerCase());
    for (const r of t.requires) {
      const need = byTerm.get(r.toLowerCase());
      if (need) place(need);
    }
    const q = queues[t.kind === 'cs' ? 'cs' : 'ai'];
    q.splice(q.indexOf(t), 1);
    if (t.kind === 'cs') cs++;
    out.push(t);
  };
  while (queues.ai.length || queues.cs.length) {
    // AI leads (the audience comes for AI, EX4-191); CS keeps its share from the second topic on
    const kind = queues.cs.length && (!queues.ai.length || cs < share * out.length) ? 'cs' : 'ai';
    place(queues[kind][0]!);
  }
  return out;
}

// ── Posting order v4 (promoted from explainers/lab/order-v4.ts 2026-12-02, verbatim; planning/Explainer Reels/
// syllabus-v4-review.md § E, approved 2026-12-01). The live curriculum is syllabus v4 dealt by weaveDealt; `weave`
// above stays for its test and the lab's comparison.
// Rule v2 (the weave above pulls each kind in its own file order, so the cs-only privacy level lands in the first 30
// posts, ahead of Using AI well): levels overlap instead. Each level's topics spread evenly over a span STRETCH times
// its own length, centred where it sits in the file, so neighbouring levels mix and the levels still advance in
// order. Inside a level the units take turns. Then a topic is pulled ahead of anything it requires, and a back-to-back
// pair of one unit swaps with the next post from another unit.
export const STRETCH = 2;
export function weaveLevels(topics: readonly Placed[], stretch = STRETCH): Placed[] {
  const N = topics.length;
  const levels = [...new Set(topics.map((t) => t.level))];
  const target = new Map<Placed, number>();
  let c = 0;
  for (const lv of levels) {
    const mine = topics.filter((t) => t.level === lv);
    const units = [...new Set(mine.map((t) => t.unitId))].map((u) => mine.filter((t) => t.unitId === u));
    const turns: Placed[] = [];
    for (let i = 0; turns.length < mine.length; i++) for (const u of units) if (u[i]) turns.push(u[i]);
    const n = mine.length;
    const lo = Math.max(0, c - ((stretch - 1) * n) / 2), hi = Math.min(N, c + n + ((stretch - 1) * n) / 2);
    turns.forEach((t, i) => target.set(t, lo + ((i + 0.5) * (hi - lo)) / n));
    c += n;
  }
  const sorted = [...topics].sort((a, b) => target.get(a)! - target.get(b)!);
  const byTerm = new Map(topics.map((t) => [t.term.toLowerCase(), t]));
  const done = new Set<string>(); const out: Placed[] = [];
  const place = (t: Placed) => { if (done.has(t.term.toLowerCase())) return; done.add(t.term.toLowerCase()); for (const r of t.requires) { const need = byTerm.get(r.toLowerCase()); if (need) place(need); } out.push(t); };
  for (const t of sorted) place(t);
  const before = (a: Placed, b: Placed) => b.requires.some((r) => r.toLowerCase() === a.term.toLowerCase());
  for (let i = 1; i < out.length; i++) {
    if (out[i].unitId !== out[i - 1].unitId) continue;
    const j = out.findIndex((t, k) => k > i && t.unitId !== out[i].unitId && !out.slice(i, k).some((x) => before(x, t)) && t.unitId !== out[i - 1].unitId);
    if (j > 0 && j - i <= 3 && !out.slice(i, j).some((x) => before(x, out[j]))) { const [t] = out.splice(j, 1); out.splice(i, 0, t); }
  }
  return out;
}

// Rule v3: v2's overlapping levels set each topic's place, then the posts are dealt one at a time: the earliest-placed
// topic among the next LOOK whose prerequisites are out, whose unit is not among the last GAP3 posts, and that keeps
// any 10 posts to at most MAX_UNIT of one unit and MAX_CS computer-science topics. None fits: the earliest ready one.
export const LOOK = 25, GAP3 = 3, MAX_UNIT = 3, MAX_CS = 6;
export function weaveDealt(topics: readonly Placed[], stretch = STRETCH): Placed[] {
  const queue = weaveLevels(topics, stretch);
  const names = new Set(topics.map((t) => t.term.toLowerCase()));
  const out: Placed[] = []; const done = new Set<string>();
  const ready = (t: Placed) => t.requires.every((r) => !names.has(r.toLowerCase()) || done.has(r.toLowerCase()));
  while (queue.length) {
    const last10 = out.slice(-9);
    const fits = (t: Placed) => ready(t) && !out.slice(-GAP3).some((x) => x.unitId === t.unitId)
      && last10.filter((x) => x.unitId === t.unitId).length < MAX_UNIT
      && (t.kind !== 'cs' || last10.filter((x) => x.kind === 'cs').length < MAX_CS);
    const look = queue.slice(0, LOOK);
    const t = look.find(fits) ?? queue.find(ready)!;
    queue.splice(queue.indexOf(t), 1); done.add(t.term.toLowerCase()); out.push(t);
  }
  return out;
}

/** Syllabus v4 (front/syllabus-v4.ts) in posting order v4. unitId is level-qualified, as in the lab's weave. */
export const CURRICULUM: readonly CurriculumTopic[] = weaveDealt(
  SYLLABUS_V4.flatMap((level) =>
    level.units.flatMap((unit) =>
      unit.topics.map((topic) => ({ ...topic, level: level.level, levelName: level.name, unitId: `${level.level}:${unit.id}`, unitName: unit.name })),
    ),
  ),
).map((topic, rank) => ({ ...topic, rank }));

export const LEVEL_COUNT = SYLLABUS_V4.length;

/** A term as typed: lowercase, trimmed, inner whitespace collapsed. */
function termKey(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, ' ');
}

const BY_KEY = new Map<string, CurriculumTopic>();
for (const topic of CURRICULUM) for (const name of [topic.term, ...(topic.aka ?? [])]) BY_KEY.set(termKey(name), topic);

/**
 * The looser key (normalizeTerm: punctuation and simple plurals gone, so "embeddings" or "fine tuning" still match),
 * kept only where it names one topic.
 */
const BY_NORMAL = new Map<string, CurriculumTopic | null>();
for (const topic of CURRICULUM) {
  for (const name of [topic.term, ...(topic.aka ?? [])]) {
    const key = normalizeTerm(name);
    if (!key) continue;
    const seen = BY_NORMAL.get(key);
    BY_NORMAL.set(key, seen === undefined || seen?.rank === topic.rank ? topic : null);
  }
}

/** The syllabus topic a term names (its term or any aka, case- and whitespace-insensitive); null when none does. */
export function syllabusEntry(term: unknown): CurriculumTopic | null {
  if (typeof term !== 'string' || !term.trim()) return null;
  return BY_KEY.get(termKey(term)) ?? BY_NORMAL.get(normalizeTerm(term)) ?? null;
}

/** The syllabus rank a topic's term gets on insert (topics.syllabus_rank); null off the syllabus. */
export function syllabusRank(term: unknown): number | null {
  return syllabusEntry(term)?.rank ?? null;
}

/** The level of a stored rank, for the hub's "Level N" label; null when the rank is not on the syllabus. */
export function levelOfRank(rank: number | null | undefined): number | null {
  return rank == null ? null : CURRICULUM[rank]?.level ?? null;
}

/**
 * The ideas the pool keeps waiting (Lucas, 2026-11-24: always 10). Each night's refill writes what the pool is short
 * of it, in as many calls as that takes, so the pool is back at 10 every morning and no idea is written only to be cut.
 */
export const POOL_TARGET = 10;

/** How many ideas tonight's refill writes: what `waiting` is short of POOL_TARGET, at most `max`. */
export function refillCount(waiting: number, max: number = POOL_TARGET): number {
  return Math.max(0, Math.min(max, POOL_TARGET - waiting));
}

/** One existing explainers topic as the curriculum sees it. */
export type TopicTermState = { term: string | null; status: string; duplicateOf?: string | null; syllabusRank?: number | null };

/** After this many failed tries a term is passed over, so one topic that keeps failing the gates can't stall the curriculum. */
export const MAX_FAILED_TRIES = 2;

/**
 * A failed try: rejected (a gate, a duplicate, a dropped analogy), or displaced as the loser of a duplicate
 * head-to-head. A topic displaced only by the pool cut (no duplicate_of) is not a failure; its term is free again.
 */
function failedTry(t: TopicTermState): boolean {
  return t.status === 'rejected' || (t.status === 'displaced' && t.duplicateOf != null);
}

/**
 * The first `n` syllabus topics, in file order, that are not taken. A term is taken when a syllabus idea (one with a
 * syllabus_rank) has it (or an aka) in any status but rejected or displaced, when a made reel has it, or when syllabus
 * ideas for it have failed MAX_FAILED_TRIES times; `skipped` is the latter, for the cycle to log.
 */
export function nextSyllabusTopics(
  state: readonly TopicTermState[],
  n: number,
): { topics: CurriculumTopic[]; skipped: CurriculumTopic[] } {
  const live = new Set<number>();
  const failures = new Map<number, number>();
  for (const t of state) {
    const entry = syllabusEntry(t.term);
    if (!entry) continue;
    // Only syllabus ideas (they carry a rank) and made reels count (Lucas, 2026-11-22: the whole content type runs on
    // the syllabus). An idea from before the curriculum, unmade, takes nothing: it is archived, and the syllabus
    // writes the topic fresh with its angle. A made reel still takes its topic, so no concept is taught twice.
    if (t.syllabusRank == null && t.status !== 'rendered') continue;
    if (t.status === 'rejected' || t.status === 'displaced') {
      if (failedTry(t)) failures.set(entry.rank, (failures.get(entry.rank) ?? 0) + 1);
    } else live.add(entry.rank);
  }
  const topics: CurriculumTopic[] = [];
  const skipped: CurriculumTopic[] = [];
  for (const topic of CURRICULUM) {
    if (topics.length >= n) break;
    if (live.has(topic.rank)) continue;
    if ((failures.get(topic.rank) ?? 0) >= MAX_FAILED_TRIES) skipped.push(topic);
    else topics.push(topic);
  }
  return { topics, skipped };
}

/**
 * The generator's ideas held to their assignment: each kept idea names one assigned topic (its term or an aka) and
 * carries that topic's exact term; an idea naming no assigned topic, or one already written, is dropped. Dropped
 * topics stay untaken, so the next night assigns them again.
 */
export function matchAssigned<T extends { term: string }>(
  ideas: readonly T[],
  assigned: readonly CurriculumTopic[],
): { kept: T[]; dropped: T[] } {
  const open = new Map(assigned.map((t) => [t.rank, t]));
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const idea of ideas) {
    const topic = open.get(syllabusEntry(idea.term)?.rank ?? -1);
    if (!topic) {
      dropped.push(idea);
      continue;
    }
    open.delete(topic.rank);
    kept.push({ ...idea, term: topic.term });
  }
  return { kept, dropped };
}
