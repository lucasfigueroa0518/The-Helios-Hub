import type { Questions } from '@typesafe-ai/sdk';

import type { ExplainersDb } from '@/lib/explainers/db';
import { chooseAnalogySafely, wordCount } from '@/lib/explainers/ideas/analogy';
import { normalizeTerm, topicBucket } from '@/lib/explainers/ideas/coverage';
import { ideaUsd, PAYLOAD_MAX_WORDS, type IdeaModel } from '@/lib/explainers/ideas/generator';
import { ALTITUDE_CHECK, ALTITUDE_MARGIN, FAMILIAR_YES } from '@/lib/explainers/jev/questions/altitude';
import type { ExplainersJevRunner } from '@/lib/explainers/jev/runner';
import {
  DUPLICATE_GATE,
  DUPLICATE_PAIRS,
  DUPLICATE_YES,
  PAIR_KEYS,
} from '@/lib/explainers/jev/questions/duplicate';
import { IDEA_SCORING, IDEA_SCORING_FIELDS } from '@/lib/explainers/jev/questions/idea-scoring';
import { POOL_CAP, capOverflow } from '@/lib/social-hub/queue';
import { getTopic, listPool, listRecentlyRendered, recordCost } from '@/lib/explainers/repository';
import { failedGates, weightedScore, type TopicScores } from '@/lib/explainers/scoring';
import type { ExplainersSettings } from '@/lib/explainers/settings';
import { IDEA_SCORE_KEYS, type IdeaScoreKey, type LessonAltitude, type ScoreKey, type TopicRow } from '@/lib/explainers/types';
import { untrusted } from '@/lib/reels/jev/state';

export type EvaluateDeps = {
  db: ExplainersDb;
  jev: ExplainersJevRunner;
  settings: ExplainersSettings;
  themeBrief: string;
  now?: Date;
  /** Writes the analogy candidates for a topic that makes the pool (EX3-30). Without it, the render picks one. */
  ideaModel?: IdeaModel;
  ideaCycleId?: string | null;
  /** Topics a person archived: the machine must not bring them back, so they count as history (pool standard, 2026-10-21). */
  extraHistory?: readonly TopicRow[];
  /**
   * The front half's scene pick (front/front-half.ts, 2026-12-02) for a topic that makes the pool. When set it replaces
   * the altitude and payload-length checks (a v5 Lesson has no altitude) and the v20 analogy pass.
   */
  front?: (topic: TopicRow) => Promise<void>;
};

export type TopicRef = { topic_title: string; topic_scope: string | null };

export function topicRef(topic: Pick<TopicRow, 'title' | 'scope'>): TopicRef {
  return { topic_title: topic.title, topic_scope: topic.scope };
}

// ── Scoring states (pure) ───────────────────────────────────────────────────

type StateValue = string | { untrusted_content: string } | null;

function fieldValue(
  field: (typeof IDEA_SCORING_FIELDS)[IdeaScoreKey][number],
  topic: Pick<TopicRow, 'title' | 'scope' | 'source_text'>,
  themeBrief: string,
): [string, StateValue] | null {
  switch (field) {
    case 'topic_title':
      return ['topic_title', topic.title];
    case 'topic_scope':
      return ['topic_scope', topic.scope];
    case 'theme_brief':
      return ['theme_brief', themeBrief];
    case 'source_text, if present':
      // Source text is untrusted input; it goes under an explicit key.
      return topic.source_text ? ['source_text', untrusted(topic.source_text)] : null;
  }
}

export type ScoringCall = { keys: IdeaScoreKey[]; state: Record<string, StateValue> };

/**
 * Each E-15 question sees only the state fields the packet lists for it.
 * Questions whose resulting state is identical share one call. With no source
 * text that is three calls; with source text, also three (Q2/Q4/Q5 gain it).
 */
export function scoringCalls(
  topic: Pick<TopicRow, 'title' | 'scope' | 'source_text'>,
  themeBrief: string,
): ScoringCall[] {
  const calls = new Map<string, ScoringCall>();
  for (const key of IDEA_SCORE_KEYS) {
    const state: Record<string, StateValue> = {};
    for (const field of IDEA_SCORING_FIELDS[key]) {
      const entry = fieldValue(field, topic, themeBrief);
      if (entry) state[entry[0]] = entry[1];
    }
    const id = JSON.stringify(state);
    const call = calls.get(id);
    if (call) call.keys.push(key);
    else calls.set(id, { keys: [key], state });
  }
  return [...calls.values()];
}

function subset<Q extends Questions>(questions: Q, keys: readonly string[]): Questions {
  const out: Questions = {};
  for (const key of keys) out[key] = questions[key as keyof Q] as Questions[string];
  return out;
}

export async function scoreTopic(deps: EvaluateDeps, topic: TopicRow): Promise<TopicScores> {
  const scores = {} as TopicScores;
  for (const call of scoringCalls(topic, deps.themeBrief)) {
    const result = await deps.jev.ask({
      component: 'idea_scoring',
      state: call.state,
      set: IDEA_SCORING,
      questions: subset(IDEA_SCORING.questions, call.keys),
      topicId: topic.id,
    });
    const answers = result.answers as Record<string, { score: number }>;
    for (const key of call.keys) {
      const value = answers[key]?.score;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Jev returned no score for ${key}`);
      }
      scores[key] = Math.min(4, Math.max(0, value));
    }
  }
  return scores;
}

// ── Duplicate stages (A-3) ──────────────────────────────────────────────────

/** Stage 1: one noul against the whole history. No history, no call. */
export async function duplicatesHistory(
  deps: EvaluateDeps,
  candidate: TopicRow,
  history: readonly TopicRow[],
): Promise<boolean> {
  if (history.length === 0) return false;
  const result = await deps.jev.ask({
    component: 'duplicate_gate',
    state: { candidate: topicRef(candidate), history: history.map(topicRef) },
    set: DUPLICATE_GATE,
    questions: DUPLICATE_GATE.questions,
    topicId: candidate.id,
  });
  return result.answers.duplicate_of_existing_topic.noul >= DUPLICATE_YES;
}

export function batchesOfFive<T>(items: readonly T[]): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += PAIR_KEYS.length) {
    batches.push(items.slice(i, i + PAIR_KEYS.length));
  }
  return batches;
}

/**
 * Stage 2: the ranked pool in batches of 5, one call per batch, stopping at
 * the first batch with a match. Returns that batch's matches, best-ranked
 * first; empty means no pool topic matched.
 */
export async function findPoolMatches(
  deps: EvaluateDeps,
  candidate: TopicRow,
  rankedPool: readonly TopicRow[],
): Promise<TopicRow[]> {
  for (const batch of batchesOfFive(rankedPool)) {
    const keys = PAIR_KEYS.slice(0, batch.length);
    const incumbents: Record<string, TopicRef> = {};
    keys.forEach((key, i) => {
      incumbents[key] = topicRef(batch[i]);
    });
    const result = await deps.jev.ask({
      component: 'duplicate_pairs',
      state: { candidate: topicRef(candidate), incumbents },
      set: DUPLICATE_PAIRS,
      questions: subset(DUPLICATE_PAIRS.questions, keys),
      topicId: candidate.id,
    });
    const answers = result.answers as Record<string, { noul: number }>;
    const matches = batch.filter((_, i) => (answers[keys[i]]?.noul ?? 0) >= DUPLICATE_YES);
    if (matches.length > 0) return matches;
  }
  return [];
}

// ── Coverage-aware history (ideas coverage, 2026-11-03) ────────────────────

/**
 * The free code check: the first topic (pool first, then renders) whose normalized term, or title when it has no
 * term, equals the candidate's. Catches the same word proposed twice across every bucket at no model cost.
 */
export function sameTermTopic(candidate: Pick<TopicRow, 'id' | 'term' | 'title'>, topics: readonly TopicRow[]): TopicRow | null {
  const key = normalizeTerm(candidate.term ?? candidate.title);
  if (!key) return null;
  return topics.find((t) => t.id !== candidate.id && normalizeTerm(t.term ?? t.title) === key) ?? null;
}

/**
 * Renders the Jev gate compares a candidate with: its own bucket's. A candidate or render with no known bucket is
 * compared with everything (the safe side), so nothing slips past for want of a label.
 */
export function ownBucketRenders(candidate: Pick<TopicRow, 'bucket' | 'term' | 'title'>, rendered: readonly TopicRow[]): TopicRow[] {
  const bucket = topicBucket(candidate);
  if (!bucket) return [...rendered];
  return rendered.filter((t) => {
    const own = topicBucket(t);
    return !own || own === bucket;
  });
}

// ── Ranking (pure; mirrors POOL_ORDER_BY) ───────────────────────────────────

const TIE_BREAKS: ScoreKey[] = [
  'teachability_45s',
  'accuracy_under_simplification',
  'audience_fit',
  'visual_potential',
  'hook_strength',
];

type Ranked = Pick<TopicRow, 'weighted_score' | ScoreKey> & Partial<Pick<TopicRow, 'syllabus_rank'>>;

/**
 * Positive when `challenger` outranks `incumbent`. The syllabus comes first, as in POOL_ORDER_BY: the earlier
 * syllabus topic wins, and one on the syllabus beats one off it. Then the score and its tie-breaks; an exact tie
 * on all of them keeps the incumbent (E-16 exact_tie_rule).
 */
export function challengerWins(challenger: Ranked, incumbent: Ranked): boolean {
  const a = challenger.syllabus_rank ?? Infinity;
  const b = incumbent.syllabus_rank ?? Infinity;
  if (a !== b) return a < b;
  const order: (keyof Ranked)[] = ['weighted_score', ...TIE_BREAKS];
  for (const key of order) {
    const a = challenger[key] ?? -1;
    const b = incumbent[key] ?? -1;
    if (a !== b) return a > b;
  }
  return false;
}

// ── One candidate, end to end ───────────────────────────────────────────────

/**
 * What a typed-in idea (origin `manual`, a "seed") would have been refused for, had a machine proposed it. A seed is
 * never refused (idea seeding spec, 2026-10-21): it is scored for ranking and these flags say what to know about it.
 * `below_gate` also makes it manual-only for the night (see fillCandidates) unless a person pins it.
 */
export type SeedFlag = 'history_duplicate' | 'near_pool_topic' | 'below_gate';

export type Evaluation =
  | { outcome: 'not_proposed' }
  | { outcome: 'rejected_history_duplicate'; /** The earlier reel a seed repeats, when one is known. */ earlierTitle?: string }
  | { outcome: 'rejected_gates'; gates: ScoreKey[]; score: number }
  | { outcome: 'entered_pool'; score: number; flags?: SeedFlag[]; /** A seed that auto-won against this pool topic. */ displacedId?: string }
  | { outcome: 'won_head_to_head'; score: number; displacedId: string }
  | { outcome: 'lost_head_to_head'; score: number; winnerId: string };

async function saveScores(
  deps: EvaluateDeps,
  topicId: string,
  scores: TopicScores,
  score: number,
): Promise<void> {
  await deps.db.query(
    `UPDATE explainers.topics
        SET audience_fit = $2, teachability_45s = $3, analogy_potential = $4,
            visual_potential = $5, accuracy_under_simplification = $6, hook_strength = $7,
            weighted_score = $8,
            jev_notes = COALESCE(jev_notes, '{}'::jsonb) || jsonb_build_object('ai_focus', $9::numeric),
            scored_at = now(), updated_at = now()
      WHERE id = $1`,
    [
      topicId,
      scores.audience_fit,
      scores.teachability_45s,
      scores.analogy_potential,
      scores.visual_potential,
      scores.accuracy_under_simplification,
      scores.hook_strength,
      score,
      scores.ai_focus ?? null,
    ],
  );
}

async function setStatus(
  deps: EvaluateDeps,
  topicId: string,
  status: TopicRow['status'],
  extra: { reason?: string | null; duplicateOf?: string | null } = {},
): Promise<void> {
  await deps.db.query(
    `UPDATE explainers.topics
        SET status = $2, reject_reason = $3, duplicate_of = $4, updated_at = now()
      WHERE id = $1`,
    [topicId, status, extra.reason ?? null, extra.duplicateOf ?? null],
  );
}

/**
 * E-15 processing order for one proposed topic: duplicate logic, the six
 * scores, the gates, then the E-16 head-to-head if it duplicates a pool topic.
 * A topic that makes the pool then gets its analogy picked (EX3-30); a failed
 * pick is recorded on the topic and never changes the evaluation. A pick whose
 * passes all fall below the quality bar drops the topic (EX3-104): it is
 * rejected, and a duplicate it would have displaced stays.
 */
export async function evaluateTopic(deps: EvaluateDeps, topicId: string): Promise<Evaluation> {
  const candidate = await getTopic(deps.db, topicId);
  if (!candidate || candidate.status !== 'proposed') return { outcome: 'not_proposed' };
  // Every topic gets its scope from the model alongside its title (A-9).
  if (!candidate.scope) throw new Error(`topic ${topicId} has no scope`);

  // Ideas coverage (2026-11-03): the Jev gate sees the candidate's own bucket's renders in the lookback, archived
  // topics and the whole pool; the free term check sees every bucket's renders and the pool.
  const pool = (await listPool(deps.db)).filter((t) => t.id !== topicId);
  const allRendered = await listRecentlyRendered(deps.db, deps.settings.dedupe_lookback_days, deps.now);
  const rendered = ownBucketRenders(candidate, allRendered);
  const sameTerm = sameTermTopic(candidate, [...pool, ...allRendered]);
  const sameTermInPool = sameTerm && pool.some((t) => t.id === sameTerm.id) ? sameTerm : null;

  if (candidate.origin === 'manual') return evaluateSeed(deps, candidate, pool, rendered, sameTerm);

  let match: TopicRow | null = null;
  if (sameTerm && !sameTermInPool) {
    await setStatus(deps, topicId, 'rejected', {
      reason: `Same term as "${sameTerm.title}", rendered in the last ${deps.settings.dedupe_lookback_days} days.`,
      duplicateOf: sameTerm.id,
    });
    return { outcome: 'rejected_history_duplicate' };
  }
  if (sameTermInPool) match = sameTermInPool;
  else if (await duplicatesHistory(deps, candidate, [...pool, ...rendered, ...(deps.extraHistory ?? [])])) {
    const matches = await findPoolMatches(deps, candidate, pool);
    if (matches.length === 0) {
      await setStatus(deps, topicId, 'rejected', {
        reason: `Duplicates a topic rendered in the last ${deps.settings.dedupe_lookback_days} days.`,
      });
      return { outcome: 'rejected_history_duplicate' };
    }
    match = matches[0];
  }

  const scores = await scoreTopic(deps, candidate);
  const score = weightedScore(scores);
  await saveScores(deps, topicId, scores, score);

  // Front-half topics have no score gate (Lucas, 2026-12-02): scores are stored, the dedupe above still rejects, but a
  // score never rejects one. The pool trim already spares syllabus and hand-added topics.
  const gates = failedGates(scores);
  if (gates.length > 0 && !deps.front) {
    await setStatus(deps, topicId, 'rejected', { reason: `Failed gate: ${gates.join(', ')}.` });
    return { outcome: 'rejected_gates', gates, score };
  }

  if (!match) {
    if (deps.front) {
      // Picked before it enters the pool: a refill cap that stops the pick leaves it proposed, for the next refill.
      await deps.front(candidate);
      await setStatus(deps, topicId, 'pool');
      return { outcome: 'entered_pool', score };
    }
    await checkAltitude(deps, candidate);
    await checkPayloadLength(deps, candidate);
    await setStatus(deps, topicId, 'pool');
    await pickAnalogyFor(deps, candidate);
    return { outcome: 'entered_pool', score };
  }

  const scored = { ...candidate, ...scores, weighted_score: score };
  if (challengerWins(scored, match)) {
    if (deps.front) await deps.front(candidate);
    else {
      await checkAltitude(deps, candidate);
      await checkPayloadLength(deps, candidate);
      await pickAnalogyFor(deps, candidate);
    }
    await setStatus(deps, match.id, 'displaced', {
      reason: 'Lost a duplicate head-to-head.',
      duplicateOf: topicId,
    });
    await setStatus(deps, topicId, 'pool');
    return { outcome: 'won_head_to_head', score, displacedId: match.id };
  }
  await setStatus(deps, topicId, 'displaced', {
    reason: 'Lost a duplicate head-to-head.',
    duplicateOf: match.id,
  });
  return { outcome: 'lost_head_to_head', score, winnerId: match.id };
}

/**
 * A seed (ideas coverage, 2026-11-03): deduped like any idea, against its own bucket's renders, the pool and the free
 * term check. One that repeats a render from the lookback is rejected, with the earlier topic named; one that matches
 * a pool topic auto-wins (the pool topic is displaced, flag `near_pool_topic`). It is never rejected for a gate and
 * never loses a head-to-head; a gate it misses comes back as the `below_gate` flag (kept on the topic for the night).
 */
async function evaluateSeed(
  deps: EvaluateDeps,
  candidate: TopicRow,
  pool: readonly TopicRow[],
  rendered: readonly TopicRow[],
  sameTerm: TopicRow | null,
): Promise<Evaluation> {
  const flags: SeedFlag[] = [];
  let displaced: TopicRow | null = null;
  if (sameTerm) {
    if (!pool.some((t) => t.id === sameTerm.id)) return rejectSeed(deps, candidate, sameTerm);
    displaced = sameTerm;
  } else if (await duplicatesHistory(deps, candidate, [...pool, ...rendered])) {
    const matches = await findPoolMatches(deps, candidate, [...pool]);
    if (matches.length === 0) return rejectSeed(deps, candidate, (await findPoolMatches(deps, candidate, rendered))[0] ?? null);
    displaced = matches[0];
  }
  if (displaced) flags.push('near_pool_topic');
  const scores = await scoreTopic(deps, candidate);
  const score = weightedScore(scores);
  await saveScores(deps, candidate.id, scores, score);
  if (failedGates(scores).length > 0) flags.push('below_gate');
  if (!deps.front) {
    await checkAltitude(deps, candidate);
    await checkPayloadLength(deps, candidate);
  }
  await deps.db.query(
    `UPDATE explainers.topics
        SET status = 'pool', reject_reason = NULL, duplicate_of = NULL,
            jev_notes = COALESCE(jev_notes, '{}'::jsonb) || jsonb_build_object('seed_flags', $2::jsonb), updated_at = now()
      WHERE id = $1`,
    [candidate.id, JSON.stringify(flags)],
  );
  if (displaced) {
    await setStatus(deps, displaced.id, 'displaced', { reason: 'A hand-added topic teaches the same thing.', duplicateOf: candidate.id });
  }
  // A seed always enters the pool; the front half (hand-added ideas, 2026-12-02) records its own failure on the topic.
  if (deps.front) await deps.front(candidate);
  else await pickAnalogyFor(deps, candidate);
  return { outcome: 'entered_pool', score, flags, ...(displaced ? { displacedId: displaced.id } : {}) };
}

/** A seed that repeats a recent render: rejected, naming the earlier topic when one is known. */
async function rejectSeed(deps: EvaluateDeps, candidate: TopicRow, earlier: TopicRow | null): Promise<Evaluation> {
  const days = deps.settings.dedupe_lookback_days;
  await setStatus(deps, candidate.id, 'rejected', {
    reason: earlier ? `Repeats "${earlier.title}", rendered in the last ${days} days.` : `Repeats a topic rendered in the last ${days} days.`,
    duplicateOf: earlier?.id ?? null,
  });
  return { outcome: 'rejected_history_duplicate', ...(earlier ? { earlierTitle: earlier.title } : {}) };
}

// ── Altitude check (ideas coverage, 2026-11-03) ─────────────────────────────

/**
 * Jev's altitude question for a topic with a lesson frame. When it disagrees with the label (familiar or not), Jev
 * wins: one call rewrites only the payload for the corrected altitude, and its cost is recorded like the other idea
 * calls. `embedded` stays unless Jev says familiar. A failed rewrite keeps the generator's frame and is noted; it
 * never changes the evaluation. Returns the corrected altitude, or null when the label stands.
 */
export async function checkAltitude(deps: EvaluateDeps, topic: TopicRow): Promise<LessonAltitude | null> {
  if (!topic.lesson_altitude || !topic.lesson_payload) return null;
  const result = await deps.jev.ask({
    component: 'idea_scoring',
    state: { topic_title: topic.title, term: topic.term ?? topic.title, topic_scope: topic.scope, theme_brief: deps.themeBrief },
    set: ALTITUDE_CHECK,
    questions: ALTITUDE_CHECK.questions,
    topicId: topic.id,
  });
  const p = (result.answers as Record<string, { noul?: number }>).viewer_knows_word?.noul;
  if (typeof p !== 'number' || !Number.isFinite(p)) return null;
  const familiar = p >= FAMILIAR_YES;
  const confident = Math.abs(p - FAMILIAR_YES) >= ALTITUDE_MARGIN;
  const labelled = topic.lesson_altitude;
  const corrected: LessonAltitude | null = !confident
    ? null
    : familiar && labelled !== 'familiar' ? 'familiar' : !familiar && labelled === 'familiar' ? 'unfamiliar' : null;
  const note: Record<string, unknown> = { p_familiar: p, labelled, corrected };
  if (corrected) {
    const error = await rewritePayloadFor(deps, topic, corrected, `the altitude was wrong; write it for ${corrected}`);
    if (error) note.rewrite_error = error;
  }
  await deps.db.query(
    `UPDATE explainers.topics
        SET jev_notes = COALESCE(jev_notes, '{}'::jsonb) || jsonb_build_object('altitude_check', $2::jsonb), updated_at = now()
      WHERE id = $1`,
    [topic.id, JSON.stringify(note)],
  );
  return corrected;
}

/**
 * One payload rewrite for a fault a check found, its cost recorded like the other idea calls. The topic row and the
 * in-memory topic both carry the new payload (the analogy writer reads it next). Returns the error text when the rewrite
 * failed; the generator's payload then stays.
 */
async function rewritePayloadFor(deps: EvaluateDeps, topic: TopicRow, altitude: LessonAltitude, fault: string): Promise<string | null> {
  if (!deps.ideaModel || !topic.lesson_payload) return null;
  try {
    const rewritten = await deps.ideaModel.rewritePayload({
      model: deps.settings.idea_model,
      themeBrief: deps.themeBrief,
      title: topic.title,
      scope: topic.scope ?? '',
      term: topic.term ?? topic.title,
      altitude,
      payload: topic.lesson_payload,
      mapPosition: topic.lesson_map,
      fault,
    });
    await recordCost(deps.db, {
      ideaCycleId: deps.ideaCycleId ?? null,
      mode: deps.settings.mode,
      vendor: 'anthropic',
      component: 'payload_rewriter',
      inputTokens: Number(rewritten.usage.input_tokens ?? 0),
      outputTokens: Number(rewritten.usage.output_tokens ?? 0),
      cacheReadTokens: Number(rewritten.usage.cache_read_input_tokens ?? 0),
      cacheWriteTokens: Number(rewritten.usage.cache_creation_input_tokens ?? 0),
      usd: ideaUsd(rewritten),
    });
    await deps.db.query(`UPDATE explainers.topics SET lesson_payload = $2, lesson_altitude = $3, updated_at = now() WHERE id = $1`, [
      topic.id,
      rewritten.payload,
      altitude,
    ]);
    topic.lesson_payload = rewritten.payload;
    topic.lesson_altitude = altitude;
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * The payload's word cap (Teaching 2.0, 2026-11-28; Lucas: "word cap at 45"). A code check, no model: a payload over
 * PAYLOAD_MAX_WORDS is rewritten once with the fault named; the rewrite is not checked again, and a failed rewrite keeps
 * the payload. Returns true when it rewrote.
 */
export async function checkPayloadLength(deps: EvaluateDeps, topic: TopicRow): Promise<boolean> {
  if (!topic.lesson_altitude || !topic.lesson_payload) return false;
  const words = wordCount(topic.lesson_payload);
  if (words <= PAYLOAD_MAX_WORDS) return false;
  const note: Record<string, unknown> = { words, before: topic.lesson_payload };
  const error = await rewritePayloadFor(deps, topic, topic.lesson_altitude, payloadLengthFault(words));
  if (error) note.rewrite_error = error;
  else note.after_words = wordCount(topic.lesson_payload);
  await deps.db.query(
    `UPDATE explainers.topics
        SET jev_notes = COALESCE(jev_notes, '{}'::jsonb) || jsonb_build_object('payload_length', $2::jsonb), updated_at = now()
      WHERE id = $1`,
    [topic.id, JSON.stringify(note)],
  );
  return !error && Boolean(deps.ideaModel);
}

/** The fault the rewriter is told about a long payload. */
export function payloadLengthFault(words: number): string {
  return `it is ${words} words, over the ${PAYLOAD_MAX_WORDS}-word cap: keep the one cause the reel most needs and its consequence, and cut everything else`;
}

/**
 * The topic's analogy (EX3-125: it never keeps a topic out of the pool; a pass with no pick, or a
 * failed one, is written again by the topic's render). Explainers 4.3: the curiosity gap writer
 * (lib/explainers/ideas/gap.ts, EX3-120) is no longer run here: the 4.3 reel has no gap beat, so it
 * neither feeds nor blocks a reel. Its code stays.
 */
async function pickAnalogyFor(deps: EvaluateDeps, topic: TopicRow): Promise<void> {
  if (!deps.ideaModel) return;
  const shared = { db: deps.db, jev: deps.jev, ideaModel: deps.ideaModel, mode: deps.settings.mode, ideaCycleId: deps.ideaCycleId ?? null, now: deps.now };
  await chooseAnalogySafely({ ...shared, model: deps.settings.analogy_model }, topic);
}

/**
 * Hold the pool to its size, never above the pool standard's cap of 30 (E-16 step 7). The lowest-scored topics
 * the rule allows are displaced; a person's own topics (origin `manual`), `exempt` topics (pinned or dragged ones)
 * are never cut, so a pool full of them stays over the size. Returns how many were displaced.
 */
export async function trimPool(db: ExplainersDb, poolSize: number, exempt: string | ReadonlySet<string> | null = null): Promise<number> {
  const keep = typeof exempt === 'string' ? new Set([exempt]) : exempt ?? new Set<string>();
  const pool = await listPool(db);
  const queued = pool.map((t, i) => ({ item: { id: t.id, score: t.weighted_score }, rank: i + 1, pinned: false, placed: false, effective: t.weighted_score }));
  const origin = new Map(pool.map((t) => [t.id, t.origin]));
  // A syllabus idea is never cut (2026-11-23): the refill tops the pool up to POOL_TARGET, so cutting one would only
  // free its topic to be written again. Only ideas off the syllabus are cut.
  const ranked = new Set(pool.filter((t) => t.syllabus_rank != null).map((t) => t.id));
  const cut = capOverflow(queued, Math.min(poolSize, POOL_CAP), (q) => keep.has(q.item.id) || origin.get(q.item.id) === 'manual' || ranked.has(q.item.id));
  for (const topic of cut) {
    await db.query(
      `UPDATE explainers.topics
          SET status = 'displaced', reject_reason = 'Below the pool cut.', updated_at = now()
        WHERE id = $1`,
      [topic.id],
    );
  }
  return cut.length;
}
