/**
 * Rank (usability-judge.md §How code decides): from one judge's answers to the hard gates, the
 * bucket values, usefulness, the 15 picks and the "Ask us" lane. Pure: no I/O, no model calls.
 *
 * Code only measures and enforces truly yes-or-no rules here. The judgements themselves come from
 * the model; nothing below thresholds a fuzzy score except the fail-closed band on the gates.
 */
import { NONE_OF_THESE, SAME_TOPIC_P_KEY } from './judge/questions';
import type { FactSheet, GateResult, JudgeName, Judgement, Ranked, Rejection } from './types';

/** Gate answers in this band are unsure and count against the post (fail closed, gates only). */
export const UNSURE_LOW = 0.35;
export const UNSURE_HIGH = 0.65;
/** A pop-culture moment is alive only while the post riding it is this fresh. */
export const POP_MOMENT_MAX_AGE_DAYS = 7;
export const PICK_COUNT = 15;
export const MAX_PICKS_PER_PAGE = 3;
/** "Ask us": personal AND carried by circumstance, both high. */
export const ASK_US_PERSONAL_MIN = 0.65;
export const ASK_US_CIRCUMSTANCE_MIN = 7;

/** The gates in the order they are checked; the first non-pass one is the post's failedGate. */
export const GATE_ORDER = ['off_1', 'off_2', 'off_3', 'off_4', 'off_6', 'off_7', 'rights_repost', 'speaking', 'same_topic', 'pop_moment'] as const;

/**
 * Weak bars (Lucas, 2026-12-04): the private-person and reposting gates cut a post only on a
 * near-certain yes. Unsure, and a missing answer, pass.
 */
export const WEAK_GATES: ReadonlySet<string> = new Set(['off_4', 'rights_repost']);
export const WEAK_GATE_FAIL_AT = 0.95;

export function weakGateFromProbability(p: number | undefined): GateResult {
  return p !== undefined && Number.isFinite(p) && p >= WEAK_GATE_FAIL_AT ? 'fail' : 'pass';
}

/** A yes/no probability as a gate: below the band passes, inside is unsure, above fails. */
export function gateFromProbability(p: number | undefined): GateResult {
  if (p === undefined || !Number.isFinite(p)) return 'unsure';
  if (p < UNSURE_LOW) return 'pass';
  if (p <= UNSURE_HIGH) return 'unsure';
  return 'fail';
}

function num(j: Judgement, key: string): number | undefined {
  const v = j.answers[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export interface GateOutcome {
  gates: Record<string, GateResult>;
  failedGate: string | null;
}

/**
 * Apply the hard gates. A missing answer to an asked gate is unsure (fail closed). speaking is a gate
 * on reels only; same_topic only when it was asked; pop_moment only on posts older than 7 days.
 */
export function evaluateGates(j: Judgement, facts: Pick<FactSheet, 'format' | 'ageDays'>): GateOutcome {
  const gates: Record<string, GateResult> = {};
  for (const key of ['off_1', 'off_2', 'off_3', 'off_4', 'off_6', 'off_7', 'rights_repost']) {
    gates[key] = WEAK_GATES.has(key) ? weakGateFromProbability(num(j, key)) : gateFromProbability(num(j, key));
  }
  if (facts.format === 'reel') gates.speaking = gateFromProbability(num(j, 'speaking'));
  if ('same_topic' in j.answers) {
    const p = num(j, SAME_TOPIC_P_KEY);
    gates.same_topic = p !== undefined ? gateFromProbability(p) : j.answers.same_topic === NONE_OF_THESE ? 'pass' : 'fail';
  }
  if (facts.ageDays > POP_MOMENT_MAX_AGE_DAYS) gates.pop_moment = gateFromProbability(num(j, 'pop_moment'));
  const failedGate = GATE_ORDER.find((key) => gates[key] !== undefined && gates[key] !== 'pass') ?? null;
  return { gates, failedGate };
}

/**
 * Each bucket = how much it carried the post (carried/10) × P(we can take it) × P(we can make it).
 * Format takes the better of "the arrangement travels" and, for posts from the last 7 days,
 * "it rides a live pop-culture moment".
 */
export function bucketValues(j: Judgement, ageDays: number): Ranked['buckets'] {
  const v = (key: string) => num(j, key) ?? 0;
  const carried = (key: string) => Math.min(10, Math.max(0, v(key))) / 10;
  const takeFormat = Math.max(v('format_travels'), ageDays <= POP_MOMENT_MAX_AGE_DAYS ? v('pop_moment') : 0);
  return {
    content: carried('carried_content') * v('content_fits') * v('make_content'),
    format: carried('carried_format') * takeFormat * v('make_format'),
    taste: carried('carried_taste') * v('taste_ours') * v('make_taste'),
  };
}

/** Starting weights (usability-judge.md: 50/50); refit on Lucas's picks from the comparison page. */
export const USEFULNESS_WEIGHTS = { overall: 0.5, buckets: 0.5 } as const;

/**
 * usefulness = 0.5 × (overall_useful − 1) / 9 + 0.5 × min(1, content + format + taste)
 *
 * The one place the blend lives, so a refit changes only USEFULNESS_WEIGHTS (or this body). Both
 * halves run 0–1: overall_useful rescaled from 1–10, and the bucket sum capped at 1.
 */
export function usefulness(overallUseful: number, buckets: Ranked['buckets']): number {
  const overall = (Math.min(10, Math.max(1, overallUseful)) - 1) / 9;
  const sum = Math.min(1, buckets.content + buckets.format + buckets.taste);
  return USEFULNESS_WEIGHTS.overall * overall + USEFULNESS_WEIGHTS.buckets * sum;
}

export function isAskUs(j: Judgement): boolean {
  return (num(j, 'personal') ?? 0) >= ASK_US_PERSONAL_MIN && (num(j, 'carried_circumstance') ?? 0) >= ASK_US_CIRCUMSTANCE_MIN;
}

export interface RankResult {
  ranked: Ranked[];
  /** One per gated-out post (stage 'gates', reason = the failed gate). */
  rejections: Rejection[];
}

export interface RankOptions {
  pickCount?: number;
  maxPerPage?: number;
}

/**
 * Rank one judge's judgements. `facts` gives each post's page, format, age and score. Posts are
 * ranked within their lane (main, ask-us) by usefulness, the score breaking ties; the main lane's
 * top `pickCount` are picked, at most `maxPerPage` per page.
 */
export function rankJudgements(judge: JudgeName, judgements: Judgement[], facts: FactSheet[], opts: RankOptions = {}): RankResult {
  const pickCount = opts.pickCount ?? PICK_COUNT;
  const maxPerPage = opts.maxPerPage ?? MAX_PICKS_PER_PAGE;
  const factsById = new Map(facts.map((f) => [f.postId, f]));
  const ranked: Ranked[] = [];
  const rejections: Rejection[] = [];
  const scoreOf = new Map<string, number>();
  const pageOf = new Map<string, string>();

  for (const j of judgements.filter((x) => x.judge === judge)) {
    const f = factsById.get(j.postId);
    if (!f) throw new Error(`rank: no fact sheet for ${j.postId}`);
    scoreOf.set(j.postId, f.score);
    pageOf.set(j.postId, f.username.toLowerCase());
    const { gates, failedGate } = evaluateGates(j, f);
    const buckets = bucketValues(j, f.ageDays);
    const row: Ranked = {
      postId: j.postId,
      judge,
      gates,
      failedGate,
      buckets,
      usefulness: usefulness(num(j, 'overall_useful') ?? 1, buckets),
      rank: null,
      picked: false,
      lane: isAskUs(j) ? 'ask-us' : 'main',
    };
    ranked.push(row);
    if (failedGate) {
      let detail: string;
      if (failedGate === 'same_topic' && num(j, SAME_TOPIC_P_KEY) === undefined) {
        detail = `names "${String(j.answers.same_topic)}"`;
      } else {
        const p = num(j, failedGate === 'same_topic' ? SAME_TOPIC_P_KEY : failedGate);
        detail = `${gates[failedGate]} (${p === undefined ? 'no answer' : p.toFixed(2)})`;
        if (failedGate === 'pop_moment') detail += `, ${Math.floor(f.ageDays)} days old`;
      }
      rejections.push({ postId: j.postId, stage: 'gates', reason: failedGate, detail: `${judge}: ${detail}` });
    }
  }

  const byUsefulness = (a: Ranked, b: Ranked) =>
    b.usefulness - a.usefulness || (scoreOf.get(b.postId) ?? 0) - (scoreOf.get(a.postId) ?? 0) || a.postId.localeCompare(b.postId);

  for (const lane of ['main', 'ask-us'] as const) {
    const passing = ranked.filter((r) => !r.failedGate && r.lane === lane).sort(byUsefulness);
    const perPage = new Map<string, number>();
    let picked = 0;
    passing.forEach((r, i) => {
      r.rank = i + 1;
      if (lane !== 'main' || picked >= pickCount) return;
      const page = pageOf.get(r.postId) ?? '';
      const used = perPage.get(page) ?? 0;
      if (used >= maxPerPage) return;
      perPage.set(page, used + 1);
      r.picked = true;
      picked += 1;
    });
  }

  // Main lane by rank, then the Ask-us lane, then the gated-out posts.
  const laneOrder = (r: Ranked) => (r.rank === null ? 2 : r.lane === 'main' ? 0 : 1);
  ranked.sort((a, b) => laneOrder(a) - laneOrder(b) || (a.rank ?? 0) - (b.rank ?? 0) || byUsefulness(a, b));
  return { ranked, rejections };
}
