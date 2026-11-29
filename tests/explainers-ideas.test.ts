/**
 * M3 idea pipeline, offline. Jev and the idea generator are stubbed with canned
 * answers; the real runner, question sets, SQL, and pool logic all run.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type { EntryType, Questions, SystemOneResult } from '@typesafe-ai/sdk';

import type { ExplainersDb } from '@/lib/explainers/db';
import { analogyCheckProblems, analogyMarkdown, ANALOGY_GATE_MAX, cutFalseRows, cutRowMiss, leastBadAnalogy, MIN_TRUE_ROWS, compareScore, gateMisses, GOLDEN_HIDE_AT, normalizeAnalogyName, sameAnalogy, sentenceCount, topicAnalogy, wordCount } from '@/lib/explainers/ideas/analogy';
import { chooseGap, gapCheckProblems, gapMarkdown, gapMisses, gapTotal, MAX_GAP_PASSES, pickGap, topicGap, topicGapNote } from '@/lib/explainers/ideas/gap';
import { addAndEvaluateTopics, runIdeaCycle } from '@/lib/explainers/ideas/cycle';
import {
  batchesOfFive,
  challengerWins,
  scoringCalls,
} from '@/lib/explainers/ideas/evaluate';
import {
  ANALOGY_CALLS,
  ANALOGY_SCHEMA,
  ANALOGY_WORDS,
  MAX_ANALOGY_ROWS,
  MIN_ANALOGY_ROWS,
  PAYLOAD_RULE,
  ANALOGY_WRITER_INSTRUCTIONS,
  analogyWriterSystem,
  GOLDEN_ANALOGIES,
  goldenExample,
  GAPS_SCHEMA,
  GAP_WRITER_INSTRUCTIONS,
  GAP_WRITER_VERSION,
  gapWriterParams,
  gapWriterUserMessage,
  parseGaps,
  ANALOGY_WRITER_VERSION,
  IDEAS_SCHEMA,
  IDEA_GENERATOR_INSTRUCTIONS,
  PLAIN_WORDS_RULE,
  TRUTH_RULE,
  PAYLOAD_REWRITER_INSTRUCTIONS,
  IDEA_GENERATOR_VERSION,
  SCOPE_WRITER_VERSION,
  REEL_SHAPE,
  SCOPES_SCHEMA,
  SCOPE_WRITER_INSTRUCTIONS,
  TERM_RULE,
  analogyWriterParams,
  analogyWriterUserMessage,
  anthropicIdeaModel,
  ideaGeneratorParams,
  parseAnalogy,
  scopeWriterParams,
  structuredJson,
  parseIdeas,
  parseScopes,
  type AnalogyRequest,
  type GapRequest,
  type IdeaModel,
  type PayloadRequest,
} from '@/lib/explainers/ideas/generator';
import { getTopic, listPool, listTopics, nyDate } from '@/lib/explainers/repository';
import { fillDates } from '@/lib/social-hub/lead';
import { addDays } from '@/lib/social-hub/time';
import { explainerJobTarget, jobsHaveTargetDate } from '@/lib/explainers/lead';
import { bookFinishedRender } from '@/lib/explainers/publish/schedule';
import { weightedScore } from '@/lib/explainers/scoring';
import { saveSetting } from '@/lib/explainers/settings';
import { GAP_KEYS, type AnalogyCandidate, type AnalogyNote, type GapCandidate, type GapNote, type GapScores, type IdeaScoreKey } from '@/lib/explainers/types';
import type { JevTransport } from '@/lib/reels/jev/runner';

import { BEAT_SHEET } from '../explainers/lint/lint-storyboard.mjs';
import { scratchExplainersDb } from './explainers-pglite';

type Scores = Record<IdeaScoreKey, number>;

const STRONG: Scores = {
  audience_fit: 4,
  teachability_45s: 4,
  analogy_potential: 4,
  visual_potential: 4,
  accuracy_under_simplification: 4,
  hook_strength: 3,
  ai_focus: 2,
};
const GOOD: Scores = { ...STRONG, hook_strength: 2, visual_potential: 3 };
const BROAD: Scores = { ...STRONG, teachability_45s: 0, accuracy_under_simplification: 1 };

type Call = { set: string; keys: string[]; state: Record<string, unknown> };

/** A named analogy that passes the code checks; `n` is the writer call that wrote it (1, 2, 3). */
const candidate = (n: number): AnalogyCandidate => ({
  name: `Thing ${n}`,
  explanation: `Thing ${n} rings the moment something happens at the front door, so nobody in the house has to keep walking over to check. Everyone hears it and knows to go look.`,
  mapping: [
    { analogy: `thing ${n}`, concept: 'the real part' },
    { analogy: 'other', concept: 'another part' },
    { analogy: 'the bell', concept: 'the signal' },
  ],
  breaks: 'It never says why it rang.',
});

/** A gap candidate that passes the code checks: 26 words, ends on its question, no term, nothing from the analogy. */
const gapLine = (n: number, attempt = 1): GapCandidate => ({
  line: `You open an app every morning and it already shows the stories you like best before you even search${attempt > 1 ? ' again' : ''}. How does it know what you want ${n}?`,
  question: `How does it know what you want ${n}?`,
  way_in: 'everyday mystery',
  why_it_pulls: 'Everyone has felt it.',
});

type JevAnswers = {
  /** p(the golden example teaches the topic's concept); default 0.1. */
  golden?: (concept: string, title: string) => number;
  /** The row and whole-analogy gates' p per candidate, by the analogy text Jev reads (its name is the first line); default all 0.1. */
  gates?: (analogy: string) => Partial<Record<'false_part' | 'false_cause' | 'is_the_system' | 'real_names', number>>;
  /** p(a teaches a newcomer more clearly than b), by the two analogy texts; default 0.5. */
  compare?: (a: string, b: string) => number;
  gap?: (line: string) => number;
  falseClaim?: (line: string) => number;
  /** p(the average viewer already knows the word), by title; default 0.1 (agrees with the stubs' "unfamiliar"). */
  familiar?: (title: string) => number;
};

/**
 * Canned Jev. `scores` by topic title; `same` says whether two titles teach the
 * same takeaway (order-free); `answers` sets the analogy and gap verdicts. Every
 * call is recorded for assertions.
 */
function stubJev(scores: Record<string, Scores>, same: [string, string][] = [], verdicts: JevAnswers = {}) {
  const { golden = () => 0.1, gates = (): ReturnType<NonNullable<JevAnswers['gates']>> => ({}), compare = () => 0.5, gap = () => 3, falseClaim = () => 0.1, familiar = () => 0.1 } = verdicts;
  const calls: Call[] = [];
  const isSame = (a: string, b: string) =>
    same.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const transport: JevTransport = {
    async systemOne<const Q extends Questions>(state: EntryType, questions: Q) {
      const s = state as Record<string, any>;
      const keys = Object.keys(questions);
      const setId = keys[0].startsWith('pair_')
        ? 'pairs'
        : keys[0] === 'duplicate_of_existing_topic'
          ? 'gate'
          : keys[0] === 'same_concept'
            ? 'golden'
            : keys[0] === 'false_cause'
              ? 'analogy_gates'
            : keys[0] === 'false_part'
              ? 'analogy_row'
              : keys[0] === 'a_over_b'
                ? 'compare'
            : keys[0] === 'false_claim'
              ? 'gap_gate'
            : keys[0] === 'viewer_knows_word'
              ? 'altitude'
              : (GAP_KEYS as readonly string[]).includes(keys[0])
                ? 'gap'
                : 'scoring';
      calls.push({ set: setId, keys, state: s });
      const answers: Record<string, unknown> = {};
      for (const key of keys) {
        if (setId === 'golden') {
          answers[key] = { type: 'noul', noul: golden(s.example_concept as string, s.topic_title as string) };
        } else if (setId === 'analogy_gates' || setId === 'analogy_row') {
          answers[key] = { type: 'noul', noul: gates(s.analogy as string)[key as 'false_cause'] ?? 0.1 };
        } else if (setId === 'compare') {
          answers[key] = { type: 'noul', noul: compare(s.a as string, s.b as string) };
        } else if (setId === 'gap') {
          answers[key] = { type: 'score', score: gap(s.candidate as string), confidence: 1 };
        } else if (setId === 'altitude') {
          answers[key] = { type: 'noul', noul: familiar(s.topic_title as string) };
        } else if (setId === 'gap_gate') {
          answers[key] = { type: 'noul', noul: falseClaim(s.candidate as string) };
        } else if (setId === 'scoring') {
          const title = s.topic_title as string;
          answers[key] = { type: 'score', score: scores[title][key as IdeaScoreKey], confidence: 1 };
        } else if (setId === 'gate') {
          const title = s.candidate.topic_title as string;
          const yes = (s.history as { topic_title: string }[]).some((h) => isSame(title, h.topic_title));
          answers[key] = { type: 'noul', noul: yes ? 0.9 : 0.1 };
        } else {
          const yes = isSame(s.candidate.topic_title, s.incumbents[key].topic_title);
          answers[key] = { type: 'noul', noul: yes ? 0.9 : 0.1 };
        }
      }
      return {
        model: 'jev-stub',
        answers,
        usage: { input_tokens: 1000, output_tokens: 0 },
      } as unknown as SystemOneResult<Q>;
    },
  };
  return { transport, calls };
}

const STUB_FRAME = { bucket: 'how-llms-work', payload: 'The one thing.', altitude: 'unfamiliar' as const, map_position: 'Where it sits.' };

function stubIdeas(
  batches: [string, string][][] = [],
): IdeaModel & { requests: unknown[]; scopeRequests: string[][]; analogyRequests: string[]; analogyCalls: AnalogyRequest[]; gapCalls: GapRequest[]; payloadCalls: PayloadRequest[] } {
  const requests: unknown[] = [];
  const canned = batches.length > 0;
  const scopeRequests: string[][] = [];
  const analogyRequests: string[] = [];
  const analogyCalls: AnalogyRequest[] = [];
  const gapCalls: GapRequest[] = [];
  const payloadCalls: PayloadRequest[] = [];
  return {
    payloadCalls,
    async rewritePayload(request) {
      payloadCalls.push(request);
      return { payload: `Rewritten for ${request.altitude}.`, usage: { input_tokens: 50, output_tokens: 20 }, model: 'claude-sonnet-5-5' };
    },
    requests,
    scopeRequests,
    analogyRequests,
    analogyCalls,
    gapCalls,
    async writeAnalogy(request) {
      analogyRequests.push(request.term);
      analogyCalls.push(request);
      const n = analogyCalls.filter((c) => c.term === request.term).length;
      return { candidate: candidate(n), usage: { input_tokens: 300, output_tokens: 200 }, model: 'claude-opus-5-5' };
    },
    async writeGaps(request) {
      gapCalls.push(request);
      return {
        candidates: [1, 2, 3].map((n) => gapLine(n, request.retry ? 2 : 1)),
        usage: { input_tokens: 200, output_tokens: 100 },
        model: 'claude-sonnet-5-5',
      };
    },
    async writeScopes(request) {
      scopeRequests.push([...request.titles]);
      return {
        scopes: request.titles.map((title) => `Explain ${title}.`),
        terms: request.titles.map((title) => title.toLowerCase()),
        frames: request.titles.map(() => ({ ...STUB_FRAME })),
        usage: { input_tokens: 100, output_tokens: 40 },
        model: 'claude-sonnet-5-5',
      };
    },
    async propose(request) {
      requests.push(request);
      // A short pool takes several calls a night (top-up to 10): once its canned batches run out the stub writes
      // nothing; a stub given none fails, as a failed generator call.
      const next = batches.shift() ?? (canned ? [] : null);
      if (!next) throw new Error('no canned ideas left');
      return {
        // Each canned idea takes its assigned syllabus term, in order, as the generator is told to (curriculum).
        ideas: next.map(([topic_title, topic_scope], i) => ({ topic_title, topic_scope, term: request.topics[i]?.term ?? topic_title.toLowerCase(), ...STUB_FRAME })),
        usage: { input_tokens: 200, output_tokens: 150, cache_read_input_tokens: 1200 },
        model: 'claude-sonnet-5-5',
      };
    },
  };
}

/**
 * Lead time (Bald-Eagle D4, D8): earlier nights filled today and tomorrow, so a run fills only day+2, as on every night
 * after the cutover. Tests of one night's cycle start here; the cutover has its own test.
 */
async function steadyState(db: ExplainersDb, now: Date = new Date()) {
  for (const d of [nyDate(now), addDays(nyDate(now), 1)]) {
    await db.query(`INSERT INTO explainers.idea_cycles (status, mode, ny_date) VALUES ('ok', 'development', $1::date)`, [d]);
  }
}

async function seedPool(db: ExplainersDb, entries: [string, Scores][], origin: 'manual' | 'seeded' = 'seeded') {
  const scores = Object.fromEntries(entries);
  const { transport } = stubJev(scores);
  return addAndEvaluateTopics(
    { db, jevTransport: transport, ideaModel: stubIdeas() },
    entries.map(([title]) => ({ title, origin })),
  );
}

// ── Pure pieces ─────────────────────────────────────────────────────────────

test('each question sees only its E-15 state fields', () => {
  const noSource = scoringCalls({ title: 'T', scope: 'S', source_text: null }, 'BRIEF');
  assert.deepEqual(
    noSource.map((c) => [c.keys, Object.keys(c.state)]),
    [
      [['audience_fit'], ['topic_title', 'theme_brief']],
      [
        ['teachability_45s', 'analogy_potential', 'visual_potential', 'accuracy_under_simplification', 'hook_strength', 'ai_focus'],
        ['topic_title', 'topic_scope'],
      ],
    ],
  );
  const withSource = scoringCalls({ title: 'T', scope: 'S', source_text: 'notes' }, 'BRIEF');
  assert.deepEqual(
    withSource.map((c) => c.keys),
    [
      ['audience_fit'],
      ['teachability_45s', 'visual_potential', 'accuracy_under_simplification'],
      ['analogy_potential', 'hook_strength', 'ai_focus'],
    ],
  );
  assert.deepEqual(withSource[1].state.source_text, { untrusted_content: 'notes' });
});

test('batches of five and the head-to-head rule', () => {
  assert.deepEqual(batchesOfFive([1, 2, 3, 4, 5, 6, 7]).map((b) => b.length), [5, 2]);
  const base = { ...GOOD, weighted_score: 80 };
  assert.equal(challengerWins(base, base), false, 'exact tie keeps the incumbent');
  assert.equal(challengerWins({ ...base, weighted_score: 80.1 }, base), true);
  assert.equal(challengerWins({ ...base, teachability_45s: 3.5 }, base), false);
  assert.equal(
    challengerWins({ ...base, accuracy_under_simplification: 4, teachability_45s: 4 }, { ...base, teachability_45s: 4 }),
    false,
  );
});

test('generator output must be exactly three distinct ideas', () => {
  const ok = parseIdeas({ ideas: [{ topic_title: 'a', topic_scope: 'x', term: 'ta', ...STUB_FRAME }, { topic_title: 'b', topic_scope: 'y', term: 'tb', ...STUB_FRAME }, { topic_title: 'c', topic_scope: 'z', term: 'tc', ...STUB_FRAME }] });
  assert.deepEqual(ok.map((i) => i.term), ['ta', 'tb', 'tc']);
  assert.deepEqual(ok.map((i) => i.altitude), ['unfamiliar', 'unfamiliar', 'unfamiliar']);
  const framed = (b: string) => [1, 2, 3].map((n) => ({ topic_title: `t${n}`, topic_scope: 's', term: `t${n}`, ...STUB_FRAME, bucket: b }));
  assert.throws(() => parseIdeas({ ideas: framed('not-a-bucket') }), /bucket outside/);
  assert.throws(() => parseIdeas({ ideas: framed('how-llms-work') }, 2), /exactly 2/, 'one idea per assigned topic');
  assert.throws(() => parseIdeas({ ideas: framed('how-llms-work').map((i) => ({ ...i, altitude: 'high' })) }), /altitude/);
  assert.throws(() => parseIdeas({ ideas: framed('how-llms-work').map((i) => ({ ...i, payload: ' ' })) }), /payload or map position/);
  assert.throws(() => parseIdeas({ ideas: [{ topic_title: 'a', topic_scope: 'x' }, { topic_title: 'b', topic_scope: 'y', term: 'tb' }, { topic_title: 'c', topic_scope: 'z', term: 'tc' }] }), /title, scope, or term/);
  assert.equal(ok.length, 3);
  assert.throws(() => parseIdeas({ ideas: [{ topic_title: 'a', topic_scope: 'x' }] }), /exactly 3/);
  assert.throws(
    () => parseIdeas({ ideas: [{ topic_title: 'a', topic_scope: 'x' }, { topic_title: 'A', topic_scope: 'y' }, { topic_title: 'c', topic_scope: '' }] }),
    /repeated|missing/,
  );
});

test('both calls use structured outputs, never forced tool use, and cache the stable prefix', () => {
  const idea = ideaGeneratorParams({
    model: 'claude-sonnet-5-5',
    themeBrief: 'BRIEF',
    topics: [{ term: 'inference', kind: 'ai', level: 1, levelName: 'What AI is', unitName: 'What AI is', requires: ['model training'] }],
    pool: [{ topic_title: 'p', topic_scope: 'ps' }],
    archived: [{ topic_title: 'r', topic_scope: 'rs' }],
  });
  const scope = scopeWriterParams({ model: 'claude-sonnet-5-5', themeBrief: 'BRIEF', titles: ['A', 'B'] });
  for (const params of [idea, scope]) {
    // Sonnet 5.5 rejects tool_choice "tool"/"any" with a 400.
    assert.equal('tool_choice' in params, false);
    assert.equal('tools' in params, false);
    assert.equal(params.output_config.format.type, 'json_schema');
    const system = params.system as { text: string; cache_control?: unknown }[];
    assert.equal(system.length, 1);
    assert.ok(system[0].cache_control, 'system carries the breakpoint');
    assert.ok(system[0].text.includes('<theme_brief>\nBRIEF\n</theme_brief>'));
  }
  assert.deepEqual(idea.output_config.format.schema, IDEAS_SCHEMA);
  assert.deepEqual(scope.output_config.format.schema, SCOPES_SCHEMA);
  const system = idea.system as { text: string }[];
  assert.ok(system[0].text.startsWith(IDEA_GENERATOR_INSTRUCTIONS));
  assert.ok(!system[0].text.includes('"p"'), 'pool is not in the cached prefix');
  assert.ok(!system[0].text.includes('"inference"'), "tonight's syllabus topics are not in the cached prefix");
  assert.match(idea.messages[0].content as string, /1\. term: "inference" \(AI\)\n   Level 1 of \d+: What AI is\. Unit: What AI is\.\n[\s\S]*"topic_title":"r"/);
  assert.doesNotMatch(idea.messages[0].content as string, /Why is answering cheaper|Answering runs the question|Comes after/, 'v11: the generator writes from the term alone, as v6 did (no angle, takeaway or prerequisites)');
  assert.match(idea.messages[0].content as string, /Write one idea per topic, 1 in all, in this order\./);
  assert.ok((idea.messages[0].content as string).includes('"topic_title":"p"'));
  assert.ok((scope.messages[0].content as string).includes('["A","B"]'));
});

test('structured replies: JSON from the text blocks, refusals and truncation are errors', () => {
  const text = (t: string) => ({ type: 'text', text: t, citations: null }) as never;
  assert.deepEqual(
    structuredJson({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 's' } as never, text('{"a":1}')] }, 'x'),
    { a: 1 },
  );
  assert.throws(() => structuredJson({ stop_reason: 'refusal', content: [] }, 'x'), /declined/);
  assert.throws(() => structuredJson({ stop_reason: 'max_tokens', content: [text('{"a"')] }, 'x'), /max_tokens/);
  assert.throws(() => structuredJson({ stop_reason: 'end_turn', content: [text('not json')] }, 'x'), /not valid JSON/);
});

// ── Intake and dedupe against the database ──────────────────────────────────

test('hand-added topics are scored, gated, and ranked', async () => {
  const { db } = await scratchExplainersDb();
  const results = await seedPool(db, [
    ['API call', STRONG],
    ['RAG', GOOD],
    ['Everything about agents', BROAD],
  ]);
  assert.deepEqual(results.map((r) => r.evaluation.outcome), ['entered_pool', 'entered_pool', 'rejected_gates']);
  // RAG is a syllabus topic, so it leads the pool (POOL_ORDER_BY: syllabus first); API call is off the syllabus.
  assert.deepEqual((await listPool(db)).map((t) => [t.title, t.syllabus_rank != null]), [['RAG', true], ['API call', false]]);
  const broad = (await listTopics(db, ['rejected']))[0];
  assert.match(broad.reject_reason ?? '', /teachability_45s, accuracy_under_simplification/);
});

test('hand-added titles get their scopes from one model call per click', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  const { transport } = stubJev({ Webhooks: STRONG, 'Git branches': GOOD });
  const results = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: ideas }, [
    { title: '  Webhooks ', origin: 'seeded' },
    { title: 'Git branches', origin: 'seeded' },
  ]);
  assert.deepEqual(ideas.scopeRequests, [['Webhooks', 'Git branches']]);
  assert.deepEqual(results.map((r) => r.scope), ['Explain Webhooks.', 'Explain Git branches.']);
  assert.equal((await getTopic(db, results[0].topicId))?.scope, 'Explain Webhooks.');
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM explainers.cost_events WHERE component = 'scope_writer' AND usd > 0`,
  );
  assert.equal(rows[0].n, 1);
});

test('scope writer output must match the titles one for one', () => {
  assert.deepEqual(parseScopes({ scopes: [{ topic_title: 'A', topic_scope: 'Explain A.', term: 'a', ...STUB_FRAME }] }, ['A']), { scopes: ['Explain A.'], terms: ['a'], frames: [STUB_FRAME] });
  assert.throws(() => parseScopes({ scopes: [{ topic_title: 'A', topic_scope: 'Explain A.' }] }, ['A']), /no term/);
  assert.throws(() => parseScopes({ scopes: [{ topic_title: 'A', topic_scope: 'Explain A.', term: 'a' }] }, ['A']), /bucket outside/);
  assert.throws(() => parseScopes({ scopes: [] }, ['A']), /must return 1/);
  assert.throws(() => parseScopes({ scopes: [{ topic_title: 'B', topic_scope: 'x' }] }, ['A']), /does not match/);
  assert.throws(() => parseScopes({ scopes: [{ topic_title: 'A', topic_scope: ' ' }] }, ['A']), /empty/);
});

test('Jev logs and costs land in the explainers tables', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['API call', STRONG], ['React', GOOD]]);
  const { rows: logs } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM explainers.jev_logs');
  const { rows: costs } = await db.query<{ component: string; n: number }>(
    `SELECT component, count(*)::int AS n FROM explainers.cost_events
      WHERE vendor = 'jev' GROUP BY component ORDER BY component`,
  );
  // First topic: 2 scoring calls (empty history, no gate). Second: 1 gate + 2 scoring.
  // Both made the pool, so each had its 2 named analogies gated (no golden match since writer v18)
  // and compared both ways (EX3-123, EX3-124). 4.3: no curiosity gap is written in the idea phase. Ideas coverage:
  // each topic that makes the pool also gets the altitude check (one idea_scoring call each). Gates v3 (EX4-192):
  // each gated analogy also gets one row-gate call per mapping row (3 rows: 12 more).
  assert.equal(logs[0].n, 27);
  assert.deepEqual(costs, [
    { component: 'analogy_compare', n: 4 },
    { component: 'analogy_gates', n: 4 },
    { component: 'analogy_row_gate', n: 12 },
    { component: 'duplicate_gate', n: 1 },
    { component: 'idea_scoring', n: 6 },
  ]);
});

test('duplicate of a pool topic: Stage 2 finds it in batches of five, the better one stays', async () => {
  const { db } = await scratchExplainersDb();
  const pool: [string, Scores][] = Array.from({ length: 7 }, (_, i) => [
    `Topic ${i}`,
    { ...GOOD, hook_strength: 3 - i * 0.1 },
  ]);
  await seedPool(db, pool);

  // "Topic 6 again" duplicates Topic 6, ranked 7th, so it sits in the second batch.
  const { transport, calls } = stubJev({ 'Topic 6 again': STRONG }, [['Topic 6 again', 'Topic 6']]);
  const [result] = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: stubIdeas() }, [
    { title: 'Topic 6 again', origin: 'seeded' },
  ]);
  assert.equal(result.evaluation.outcome, 'won_head_to_head');
  assert.deepEqual(
    calls.map((c) => [c.set, c.keys.length]),
    [
      ['gate', 1], ['pairs', 5], ['pairs', 2], ['scoring', 1], ['scoring', 6], ['altitude', 1],
      // Gates v4 (EX4-192, Teaching 2.0): both candidates' rows first, then each whole analogy (three gates) with its false rows cut.
      ...Array.from({ length: 3 }, () => ['analogy_row', 1]), ['analogy_gates', 7], ...Array.from({ length: 3 }, () => ['analogy_row', 1]), ['analogy_gates', 7],
      ['compare', 1], ['compare', 1],
    ],
  );
  const loser = (await listTopics(db, ['displaced']))[0];
  assert.equal(loser.title, 'Topic 6');
  assert.equal(loser.duplicate_of, result.topicId);

  // A weaker duplicate of the top topic loses and is displaced.
  const weak = stubJev({ 'Topic 0 redux': GOOD }, [['Topic 0 redux', 'Topic 0']]);
  const [lost] = await addAndEvaluateTopics({ db, jevTransport: weak.transport, ideaModel: stubIdeas() }, [
    { title: 'Topic 0 redux', origin: 'seeded' },
  ]);
  assert.equal(lost.evaluation.outcome, 'lost_head_to_head');
  assert.equal(weak.calls.filter((c) => c.set === 'pairs').length, 1, 'stops at the first batch with a match');
});

test('duplicate of a recently rendered topic is rejected without scoring', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['Webhooks', STRONG]]);
  await db.query(`UPDATE explainers.topics SET status = 'rendered', rendered_at = now() - interval '10 days'`);

  const { transport, calls } = stubJev({}, [['Webhooks again', 'Webhooks']]);
  const [result] = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: stubIdeas() }, [
    { title: 'Webhooks again', origin: 'seeded' },
  ]);
  assert.equal(result.evaluation.outcome, 'rejected_history_duplicate');
  assert.deepEqual(calls.map((c) => c.set), ['gate']);

  // Past the 120-day window (ideas coverage, 2026-11-03) the same topic may return.
  await db.query(`UPDATE explainers.topics SET rendered_at = now() - interval '121 days' WHERE title = 'Webhooks'`);
  const later = stubJev({ 'Webhooks, later': STRONG }, [['Webhooks, later', 'Webhooks']]);
  const [ok] = await addAndEvaluateTopics({ db, jevTransport: later.transport, ideaModel: stubIdeas() }, [
    { title: 'Webhooks, later', origin: 'seeded' },
  ]);
  assert.equal(ok.evaluation.outcome, 'entered_pool');
});

test('the pool is trimmed to pool_size', async () => {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'pool_size', 2);
  // A person's own topics (origin manual) are never cut; machine topics are.
  await seedPool(db, [['A', STRONG], ['B', GOOD], ['C', { ...GOOD, hook_strength: 1 }]]);
  assert.deepEqual((await listPool(db)).map((t) => t.title), ['A', 'B']);
  const [cut] = await listTopics(db, ['displaced']);
  assert.equal(cut.title, 'C');
  assert.equal(cut.reject_reason, 'Below the pool cut.');
});

test('the pool never cuts a person’s own topics, and a pool_size above the standard’s 30 is held to 30', async () => {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'pool_size', 2);
  await seedPool(db, [['A', STRONG], ['B', GOOD], ['C', { ...GOOD, hook_strength: 1 }]], 'manual');
  assert.deepEqual((await listPool(db)).map((t) => t.title), ['A', 'B', 'C'], 'all three are manual: none is cut');
});

// ── The daily cycle ─────────────────────────────────────────────────────────

test('while paused (auto_render off) the daily cycle still refills the pool, once a night, and makes nothing (D16, D3)', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas([[
    ['APIs', 'Explain an API call.'],
    ['Primary keys', 'Explain a primary key.'],
    ['Learn Python in 45 seconds', 'Explain Python.'],
  ]]);
  const { transport } = stubJev({ APIs: STRONG, 'Primary keys': GOOD, 'Learn Python in 45 seconds': BROAD });
  const result = await runIdeaCycle({ db, ideaModel: ideas, jevTransport: transport });
  assert.equal(result.status, 'refilled');
  if (result.status !== 'refilled') return;
  assert.equal(result.reason, 'paused');
  assert.ok(ideas.requests.length >= 1, 'the refill generates ideas');
  assert.ok(result.evaluations.some((e) => e.outcome === 'entered_pool'), 'the pool gains an idea');
  assert.deepEqual((await listPool(db)).map((t) => t.status), (await listPool(db)).map(() => 'pool'), 'nothing is promoted');
  assert.equal(Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM explainers.jobs`)).rows[0]!.n), 0, 'nothing is rendered');

  // One refill a night: a restart the same night does not refill again.
  const again = stubIdeas([]);
  const second = await runIdeaCycle({ db, ideaModel: again, jevTransport: transport });
  assert.equal(again.requests.length, 0);
  assert.notEqual(second.status, 'refilled');
});

test('the daily cycle generates, dedupes, promotes, queues, and logs telemetry once a day', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['Primary keys', GOOD]]);
  await saveSetting(db, 'auto_render', true);
  await steadyState(db);

  const ideas = stubIdeas([[
    ['APIs', 'Explain an API call.'],
    ['APIs, again', 'Explain an API call.'],
    ['Learn Python in 45 seconds', 'Explain Python.'],
  ]]);
  const { transport } = stubJev(
    { APIs: STRONG, 'APIs, again': GOOD, 'Learn Python in 45 seconds': BROAD },
    [['APIs, again', 'APIs']],
  );
  const result = await runIdeaCycle({ db, ideaModel: ideas, jevTransport: transport });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.evaluations.map((e) => e.outcome), ['entered_pool', 'lost_head_to_head', 'rejected_gates']);

  const promoted = await getTopic(db, result.promotedTopicId!);
  assert.equal(promoted?.title, 'APIs');
  assert.equal(promoted?.status, 'queued');
  assert.ok(result.render?.ok);
  if (result.render?.ok) assert.equal(result.render.job.trigger, 'auto');
  const day2 = addDays(nyDate(), 2);
  const { rows: [job] } = await db.query<{ d: string }>(`SELECT target_date::text AS d FROM explainers.jobs`);
  assert.equal(job?.d, day2, 'the render carries the date it is made for');

  const { rows: [cycle] } = await db.query<Record<string, unknown>>('SELECT *, ny_date::text AS d FROM explainers.idea_cycles WHERE id = $1', [result.cycleId]);
  assert.equal(cycle.d, day2, 'the cycle is keyed by the date it filled');
  assert.equal(cycle.status, 'ok');
  assert.equal(cycle.ideas_generated, 3);
  assert.equal(cycle.ideas_surviving_dedupe, 2);
  assert.equal(cycle.ideas_entering_pool, 1);
  assert.ok(Number(cycle.generator_cost_usd) > 0);
  assert.ok(Number(cycle.scoring_cost_usd) > 0);
  assert.ok(Number(cycle.duplicate_check_cost_usd) > 0);

  const generator = ideas.requests[0] as { pool: { topic_title: string }[] };
  assert.deepEqual(generator.pool.map((p) => p.topic_title), ['Primary keys']);

  const again = await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: transport });
  assert.deepEqual(again, { status: 'skipped', reason: 'already_ran_today' });
});

test('production: the idea run is skipped once the day has spent its cap', async () => {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'auto_render', true);
  await saveSetting(db, 'mode', 'production');
  await steadyState(db);
  // The date the night fills (day+2) has spent its cap: a render made for it cost 10.
  const [seeded] = await seedPool(db, [['Primary keys', GOOD]]);
  const { rows: [job] } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, target_date)
     VALUES ($1, 'ok', 'auto', 'production', 5, 'm', 'm', $2::date) RETURNING id`,
    [seeded!.topicId, addDays(nyDate(), 2)],
  );
  await db.query(
    `INSERT INTO explainers.cost_events (job_id, mode, vendor, component, usd) VALUES ($1, 'production', 'anthropic', 'render', 10)`,
    [job!.id],
  );
  const ideas = stubIdeas([]);
  const result = await runIdeaCycle({ db, ideaModel: ideas, jevTransport: stubJev({}).transport });
  assert.deepEqual(result, { status: 'skipped', reason: 'daily_spend_cap' });
  assert.equal(ideas.requests.length, 0);
});

test('a failed generator call marks the cycle failed and keeps the pool', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['Primary keys', GOOD]]);
  await saveSetting(db, 'auto_render', true);
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport });
  assert.equal(result.status, 'failed');
  assert.deepEqual((await listPool(db)).map((t) => t.title), ['Primary keys']);
});


test('lead time (Bald-Eagle D4, D8): the cutover night fills day+1 and day+2, each once; later nights only day+2; a forced run fills today', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['Primary keys', GOOD]]);
  await saveSetting(db, 'auto_render', true);
  const MON = new Date('2026-10-12T06:00:00Z'); // Monday 2:00 AM New York
  // The cutover night: nothing is filled yet, so every date fillDates names (through day+2) gets a cycle of its own.
  const DATES = fillDates('2026-10-12', 2);
  assert.deepEqual(DATES, ['2026-10-12', '2026-10-13', '2026-10-14'], 'the run day too: an unfilled run day is filled on the cutover');
  const ideas = stubIdeas(['APIs', 'Hashing', 'Sorting'].map((t) => [[t, `Explain ${t}.`]]));
  const { transport } = stubJev({ APIs: STRONG, Hashing: STRONG, Sorting: STRONG });
  const cutover = await runIdeaCycle({ db, ideaModel: ideas, jevTransport: transport, now: MON });
  assert.equal(cutover.status, 'ok');
  if (cutover.status !== 'ok') return;
  assert.deepEqual(cutover.dates?.map((d) => [d.nyDate, d.status]), DATES.map((d) => [d, 'ok']));
  // One refill a night (D3): it runs in the first date the night fills, not once per date.
  assert.ok(ideas.requests.length >= 1, 'the night writes ideas');
  const cycles = async () => (await db.query<{ d: string; status: string }>(`SELECT ny_date::text AS d, status FROM explainers.idea_cycles ORDER BY ny_date`)).rows;
  assert.deepEqual(await cycles(), DATES.map((d) => ({ d, status: 'ok' })));
  // Every night render carries one of the dates filled.
  const jobs = async () => (await db.query<{ d: string; trigger: string }>(`SELECT target_date::text AS d, trigger FROM explainers.jobs ORDER BY target_date, seq`)).rows;
  const made = await jobs();
  assert.ok(made.length >= 2);
  assert.ok(made.every((j) => j.trigger === 'auto' && DATES.includes(j.d)), JSON.stringify(made));
  assert.deepEqual(await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: transport, now: MON }), { status: 'skipped', reason: 'already_ran_today' });

  // Tuesday: the 14th was filled Monday, so only the 15th.
  const TUE = new Date('2026-10-13T06:00:00Z');
  const next = await runIdeaCycle({ db, ideaModel: stubIdeas([[['Caching', 'Explain a cache.']]]), jevTransport: stubJev({ Caching: STRONG }).transport, now: TUE });
  assert.equal(next.status, 'ok');
  if (next.status === 'ok') assert.deepEqual(next.dates?.filter((d) => d.status === 'ok').map((d) => d.nyDate), ['2026-10-15']);
  assert.deepEqual((await cycles()).map((c) => c.d), [...DATES, '2026-10-15']);

  // A person's "Run the idea cycle now" stays on the day clicked.
  const forced = await scratchExplainersDb();
  await seedPool(forced.db, [['Primary keys', GOOD]]);
  const run = await runIdeaCycle({ db: forced.db, ideaModel: stubIdeas([[['APIs', 'Explain an API call.']]]), jevTransport: stubJev({ APIs: STRONG }).transport, now: TUE, force: true });
  assert.equal(run.status, 'ok');
  const { rows: own } = await forced.db.query<{ d: string; t: string | null }>(
    `SELECT c.ny_date::text AS d, (SELECT j.target_date::text FROM explainers.jobs j LIMIT 1) AS t FROM explainers.idea_cycles c`);
  assert.deepEqual(own, [{ d: '2026-10-13', t: null }], 'today, and its render is today’s (no target date)');
});

test('lead time before the SQL is applied (no target_date column): a night render still books the date its cycle fills', async () => {
  const { db } = await scratchExplainersDb();
  await db.query(`ALTER TABLE explainers.jobs DROP COLUMN target_date`);
  assert.equal(await jobsHaveTargetDate(db), false);
  await seedPool(db, [['Primary keys', GOOD]]);
  await saveSetting(db, 'auto_render', true);
  await steadyState(db);
  const result = await runIdeaCycle({
    db,
    ideaModel: stubIdeas([[['APIs', 'Explain an API call.']]]),
    jevTransport: stubJev({ APIs: STRONG }).transport,
  });
  assert.equal(result.status, 'ok');
  const day2 = addDays(nyDate(), 2);
  const { rows: [job] } = await db.query<{ id: string }>(`SELECT id::text AS id FROM explainers.jobs WHERE trigger = 'auto' LIMIT 1`);
  assert.equal(await explainerJobTarget(db, job!.id), day2, 'read from the idea cycle that requested it');

  // It finishes; with publishing live its finish booking takes day+2, not today's leftover window.
  await db.query(`UPDATE explainers.jobs SET status = 'ok', finished_at = now() WHERE id = $1`, [job!.id]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', 'v.mp4', 10, 'bucket')`, [job!.id]);
  await db.query(`INSERT INTO explainers.settings (key, value) VALUES ('publishing_live', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  const booked = await bookFinishedRender(db, { id: job!.id, trigger: 'auto' }, new Date(), () => 0);
  assert.equal(booked?.scheduled, true);
  const { rows: slots } = await db.query<{ d: string }>(`SELECT ny_date::text AS d FROM social_hub.schedule WHERE vertical = 'explainers'`);
  assert.deepEqual(slots.map((r) => r.d), [day2]);

  // A person's render (no cycle) has no target: today.
  const { rows: [click] } = await db.query<{ id: string }>(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model)
     SELECT topic_id, 'ok', 'click', mode, 5, 'm', 'm' FROM explainers.jobs WHERE id = $1 RETURNING id::text AS id`, [job!.id]);
  assert.equal(await explainerJobTarget(db, click!.id), null);
});

// ── Retrying a failed night ─────────────────────────────────────────────────

import { CYCLE_RETRY_DELAY_MS, nextCycleTry } from '@/lib/explainers/ideas/retry';

const NIGHT = new Date('2026-10-13T06:00:00Z'); // 2:00 AM New York

test('a failed cycle may run once more, after the delay, and the failed row stays', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['Primary keys', GOOD]]);
  await saveSetting(db, 'auto_render', true);
  await steadyState(db, NIGHT);

  const first = await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport, now: NIGHT });
  assert.equal(first.status, 'failed');
  await db.query(`UPDATE explainers.idea_cycles SET finished_at = $1 WHERE status = 'failed'`, [NIGHT]); // the table stamps real time; pin it to the test clock

  const tooSoon = new Date(NIGHT.getTime() + CYCLE_RETRY_DELAY_MS - 60_000);
  const waiting = await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport, now: tooSoon });
  assert.deepEqual(waiting, { status: 'skipped', reason: 'retry_wait' });

  const later = new Date(NIGHT.getTime() + CYCLE_RETRY_DELAY_MS + 1000);
  const retry = await runIdeaCycle({
    db,
    ideaModel: stubIdeas([[['APIs', 'Explain an API call.']]]),
    jevTransport: stubJev({ APIs: STRONG }).transport,
    now: later,
  });
  assert.equal(retry.status, 'ok');

  const { rows } = await db.query<{ status: string }>(`SELECT status FROM explainers.idea_cycles WHERE ny_date = '2026-10-15' ORDER BY started_at`);
  assert.deepEqual(rows.map((r) => r.status).sort(), ['failed', 'ok']);
  const again = await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport, now: later });
  assert.deepEqual(again, { status: 'skipped', reason: 'already_ran_today' });
});

test('a night that failed twice is not tried a third time', async () => {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'auto_render', true);
  await steadyState(db, NIGHT);
  const run = (now: Date) => runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport, now });
  assert.equal((await run(NIGHT)).status, 'failed');
  await db.query(`UPDATE explainers.idea_cycles SET finished_at = $1 WHERE status = 'failed'`, [NIGHT]);
  const second = new Date(NIGHT.getTime() + CYCLE_RETRY_DELAY_MS + 1000);
  assert.equal((await run(second)).status, 'failed');
  const third = new Date(second.getTime() + 3 * CYCLE_RETRY_DELAY_MS);
  assert.deepEqual(await run(third), { status: 'skipped', reason: 'retry_exhausted' });
  const { rows } = await db.query(`SELECT 1 FROM explainers.idea_cycles WHERE status = 'failed'`);
  assert.equal(rows.length, 2);
});

test('a failed night that already has an auto render requested is not retried', async () => {
  const { db } = await scratchExplainersDb();
  await seedPool(db, [['Primary keys', GOOD]]);
  await saveSetting(db, 'auto_render', true);
  await steadyState(db, NIGHT);
  assert.equal((await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport, now: NIGHT })).status, 'failed');
  await db.query(`UPDATE explainers.idea_cycles SET finished_at = $1 WHERE status = 'failed'`, [NIGHT]);
  const { rows: [topic] } = await db.query<{ id: string }>('SELECT id FROM explainers.topics LIMIT 1');
  // An auto render made for the failed date (day+2) holds its retry.
  await db.query(
    `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, requested_at, target_date)
     VALUES ($1, 'requested', 'auto', 'development', 5, 'm', 'm', $2, '2026-10-15')`,
    [topic.id, new Date(NIGHT.getTime() + 1000)],
  );
  const later = new Date(NIGHT.getTime() + CYCLE_RETRY_DELAY_MS + 1000);
  const result = await runIdeaCycle({ db, ideaModel: stubIdeas([]), jevTransport: stubJev({}).transport, now: later });
  assert.deepEqual(result, { status: 'skipped', reason: 'render_already_requested' });
});

test('the worker retries a failed or thrown night after the delay, at most twice a day', () => {
  const now = 1_000_000;
  assert.equal(nextCycleTry({ status: 'failed' }, 1, now), now + CYCLE_RETRY_DELAY_MS);
  assert.equal(nextCycleTry('threw', 1, now), now + CYCLE_RETRY_DELAY_MS);
  assert.equal(nextCycleTry({ status: 'failed' }, 2, now), null);
  assert.equal(nextCycleTry('threw', 2, now), null);
  assert.equal(nextCycleTry({ status: 'ok' }, 1, now), null);
  assert.equal(nextCycleTry({ status: 'skipped', reason: 'already_ran_today' }, 1, now), null);
  assert.equal(nextCycleTry({ status: 'skipped', reason: 'retry_exhausted' }, 1, now), null);
  assert.equal(nextCycleTry({ status: 'skipped', reason: 'retry_wait' }, 1, now), now + CYCLE_RETRY_DELAY_MS);
});

// ── The analogy writer v8 and Jev's pick (Explainers 3.9, EX3-123, EX3-124, EX3-125) ──

const registerText = () => fs.readFileSync(path.join(process.cwd(), 'planning', 'Explainer Reels', 'DECISIONS.md'), 'utf8');

test('analogy writer v8 is the golden-set prompt, with the no-real-names line and JSON output (EX3-123)', () => {
  assert.equal(ANALOGY_WRITER_VERSION, 'analogy-writer-v20');
  assert.equal(ANALOGY_CALLS, 2);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /^You write the analogy at the heart of a one-minute "AI 101" reel/);
  // Teaching 2.0: the newcomer's understanding first, remembering second.
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /Your goal is the analogy a newcomer hearing it once would understand at once: the most direct comparison, never the most inventive one\./);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /- Its name is the whole picture\./);
  // Render review 2 (Lucas, 2026-11-28): no person assumed; the turn may be the thing doing its job; the concept's own everyday form first.
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /HARD CONSTRAINT: it is one known situation or thing, .*\(what it gives or gets done\).* It needs no person or character;.* the one moment that shows the Lesson's cause\. By default it is the thing doing its job.* only when the Lesson is about a failure\. It is never a plot or a mistake invented to make something happen\./);
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /someone in it|known role|at risk|goes wrong/);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /HARD CONSTRAINT: the turn happens for the same reason the Lesson gives/);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /when the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first\./);
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /never the concept itself/);
  // Gates v3 (EX4-192): true where it maps, honest where it breaks, judged against the Lesson; a third call hears why.
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /HARD CONSTRAINT: it is true where it maps and honest where it breaks, judged against the Lesson/);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /HARD CONSTRAINT: when the message lists rejected analogies with why each failed, write a new analogy free of those faults\./);
  assert.equal(
    analogyWriterUserMessage('RAG', 'Explain RAG.', null, {}, [{ name: 'The librarian', misses: ['it shows the lesson happening for a different reason than the real one'] }]),
    'Concept: RAG\nLearning objective: Explain RAG.\nRejected analogies (write a new one free of these faults):\n- The librarian: it shows the lesson happening for a different reason than the real one',
  );
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /- It names no real company, store or product, no real person, and no character from a film, show or book\./);
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /<examples>|They show the standard/);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /Return JSON matching the schema: name, explanation \(two or three sentences, 30 to 38 words, spoken: the reel's voice says it nearly as written, so it holds no symbols and no labels in brackets\), mapping \(two to four rows, the turn first, and only parts the explanation itself shows/);
  // The staged-scene writer's machinery is gone.
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /\bhook\b|critter|HARD CONSTRAINTS|candidates as JSON|<theme_brief>/);
  assert.deepEqual([...ANALOGY_SCHEMA.required], ['name', 'explanation', 'mapping', 'breaks']);
  assert.deepEqual([...ANALOGY_SCHEMA.properties.mapping.items.required], ['analogy', 'concept']);
});

test("the golden set is Lucas's thirteen, verbatim, and the register holds the same block (EX3-123)", () => {
  assert.equal(GOLDEN_ANALOGIES.length, 13);
  assert.deepEqual(GOLDEN_ANALOGIES.map((g) => g.name), [
    'LEGO bricks', 'Pins on a map of meaning', 'The open-book exam', 'The improv actor', 'The forged note in the mail', 'The triage nurse',
    'Medical residency', 'The restaurant buzzer', 'The student ID number', 'The alternate timeline', 'The hotel', 'The club bouncer', 'The DJ',
  ]);
  const block = /### Golden analogies \(analogy-writer-v8\)\n[\s\S]*?```\n([\s\S]+?)\n```/.exec(registerText());
  assert.ok(block, 'the register has the golden set block');
  assert.equal(block![1], GOLDEN_ANALOGIES.map(goldenExample).join('\n\n'));
  // v18 (Lucas, 2026-11-28, "A"): the set is reference only; no example is in the writer's prompt.
  const system = analogyWriterSystem();
  for (const g of GOLDEN_ANALOGIES) assert.ok(!system.includes(g.name), g.name);
  assert.ok(!system.includes('{EXAMPLES}') && !system.includes('<examples>'));
});

test('no golden match runs: with no examples in the prompt, nothing is hidden (v18)', () => {
  assert.equal(GOLDEN_HIDE_AT, 0.5);
});

test('the analogy writer is Opus-ready: structured output, the cached golden prompt, the concept in the user message', () => {
  const params = analogyWriterParams({ model: 'claude-opus-5-5', term: 'webhook', scope: 'Explain webhooks.', hidden: [] });
  assert.equal(params.model, 'claude-opus-5-5');
  assert.equal('tools' in params, false);
  assert.deepEqual(params.output_config.format.schema, ANALOGY_SCHEMA);
  const system = params.system as { text: string; cache_control?: unknown }[];
  assert.equal(system.length, 1);
  assert.ok(system[0].cache_control, 'the golden prompt carries the breakpoint');
  assert.equal(system[0].text, analogyWriterSystem());
  assert.ok(!system[0].text.includes('Explain webhooks'));
  assert.equal(params.messages[0].content, 'Concept: webhook\nLearning objective: Explain webhooks.');
  assert.equal(analogyWriterUserMessage('RAG', 'Explain RAG.'), 'Concept: RAG\nLearning objective: Explain RAG.');
  assert.equal(analogyWriterUserMessage('RAG', 'Explain RAG.', 'Wrong pages in, wrong answer out.'), 'Concept: RAG\nLearning objective: Explain RAG.\nLesson: Wrong pages in, wrong answer out.');
});

test('the writer reply: a name, an explanation and a mapping, or the call fails', async () => {
  const reply = { name: ' The restaurant buzzer ', explanation: 'It buzzes. You stop asking.', mapping: [{ analogy: ' the buzzer ', concept: 'the webhook call' }], breaks: ' A buzzer carries no message. ' };
  assert.deepEqual(parseAnalogy(reply), { name: 'The restaurant buzzer', explanation: 'It buzzes. You stop asking.', mapping: [{ analogy: 'the buzzer', concept: 'the webhook call' }], breaks: 'A buzzer carries no message.' });
  assert.throws(() => parseAnalogy({ candidates: [] }), /a name, an explanation and a mapping/);
  const calls: unknown[] = [];
  const client = {
    messages: {
      create: async (params: unknown) => {
        calls.push(params);
        return { content: [{ type: 'text', text: JSON.stringify(candidate(1)) }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 50 }, model: 'claude-opus-5-5' };
      },
    },
  };
  const out = await anthropicIdeaModel(client as never).writeAnalogy({ model: 'claude-opus-5-5', term: 'webhook', scope: 'Explain webhooks.', hidden: [] });
  assert.equal(calls.length, 1);
  assert.equal(out.candidate.name, 'Thing 1');
});

test('the code checks: two or three sentences of 30 to 38 words, two to four rows, the term never in the name or the analogy side', () => {
  assert.equal(sentenceCount('Without it, you ask the host "is my table ready?" every two minutes. With it, the buzzer goes off.'), 2);
  assert.equal(sentenceCount('One. Two. Three. Four.'), 4);
  assert.deepEqual(analogyCheckProblems(candidate(1), 'webhook'), []);
  assert.match(analogyCheckProblems({ ...candidate(1), explanation: 'Just one.' }, 'webhook').join(), /1 sentences \(2 or 3\)/);
  assert.match(analogyCheckProblems({ ...candidate(1), explanation: 'One. Two. Three. Four.' }, 'webhook').join(), /4 sentences/);
  assert.deepEqual([MIN_ANALOGY_ROWS, MAX_ANALOGY_ROWS], [2, 4]);
  assert.deepEqual(analogyCheckProblems({ ...candidate(1), mapping: candidate(1).mapping.slice(0, 2) }, 'webhook'), []);
  assert.match(analogyCheckProblems({ ...candidate(1), mapping: candidate(1).mapping.slice(0, 1) }, 'webhook').join(), /1 rows \(2 to 4\)/);
  assert.match(analogyCheckProblems({ ...candidate(1), mapping: [...candidate(1).mapping, { analogy: 'x', concept: 'y' }, { analogy: 'z', concept: 'w' }] }, 'webhook').join(), /5 rows \(2 to 4\)/);
  // Teaching 2.0: the explanation is beat 4's spoken length, counted as the storyboard lint counts words.
  assert.equal(wordCount(candidate(1).explanation), 31);
  assert.equal(wordCount('A dash — splits — words, and "quoted" words count.'), 8);
  assert.match(analogyCheckProblems({ ...candidate(1), explanation: 'It rings when something happens. Nobody has to keep checking.' }, 'webhook').join(), /its explanation is 10 words \(30 to 38\)/);
  const long = `${candidate(1).explanation} ${'And then it keeps ringing for a while longer.'}`;
  assert.match(analogyCheckProblems({ ...candidate(1), explanation: long }, 'webhook').join(), /its explanation is 40 words \(30 to 38\)/);
  assert.match(analogyCheckProblems({ ...candidate(1), mapping: [...candidate(1).mapping, { analogy: 'x', concept: '' }] }, 'webhook').join(), /missing a side/);
  assert.match(analogyCheckProblems({ ...candidate(1), name: 'The webhook bell' }, 'webhook').join(), /its name says the term "webhook"/);
  assert.match(analogyCheckProblems({ ...candidate(1), mapping: [{ analogy: 'the webhook bell', concept: 'x' }, ...candidate(1).mapping] }, 'webhook').join(), /analogy side says the term/);
  // The concept side may name the real thing.
  assert.deepEqual(analogyCheckProblems({ ...candidate(1), mapping: [{ analogy: 'the bell', concept: 'the webhook call' }, ...candidate(1).mapping] }, 'webhook'), []);
});

test('gates v3 cut a false row and keep the analogy, unless it is the core or too few true rows are left (EX4-192)', () => {
  const rows = candidate(1).mapping;
  assert.equal(MIN_TRUE_ROWS, 2);
  // A false third row is cut; the analogy passes on its two true rows.
  const one = cutFalseRows(rows, [0.1, 0.2, 0.8]);
  assert.deepEqual(one.kept, rows.slice(0, 2));
  assert.deepEqual(one.cut, [rows[2]]);
  assert.deepEqual(one.misses, []);
  // The first row is the turn: false there fails the analogy.
  assert.match(cutFalseRows(rows, [0.7, 0.1, 0.1]).misses.join(), /first row, the turn, is untrue/);
  // Two of three false: one true row is too few.
  assert.match(cutFalseRows(rows, [0.1, 0.9, 0.9]).misses.join(), /only 1 true row would be left/);
  // Nothing false: nothing cut.
  assert.deepEqual(cutFalseRows(rows, [0.1, 0.1, 0.1]), { kept: rows, cut: [], misses: [] });
  // The brief names where it breaks and the cut rows, so the director never stages them.
  const md = analogyMarkdown({ ...candidate(1), mapping: one.kept, cut: one.cut });
  assert.match(md, /Where it stops matching: It never says why it rang\. The reel never leans on this\./);
  assert.match(md, /Cut as untrue \(never staged or said\):\n- the bell: the signal/);
  // Where it breaks is a code check.
  assert.match(analogyCheckProblems({ ...candidate(1), breaks: ' ' }, 'webhook').join(), /does not say where it stops matching/);
});

test('nothing passes: the fallback ranks truth first and ships the pick with its false rows cut, named for the fix pass (EX4-192)', () => {
  const g = (over: Partial<Record<string, number>>, rows: number[]) => ({ false_cause: 0.1, is_the_system: 0.1, real_names: 0.1, lost_opening: 0.1, loose_detail: 0.1, no_layer: 0.1, misread_word: 0.1, ...over, rows });
  const core = { ...candidate(1), mapping: candidate(1).mapping.slice(1), cut: [candidate(1).mapping[0]] };
  const cause = { ...candidate(2) };
  const cutOne = { ...candidate(3), mapping: candidate(3).mapping.slice(0, 2), cut: [candidate(3).mapping[2]] };
  const note = {
    version: 'analogy-writer-v20',
    golden_hidden: [],
    // A false core and a false cause each lose to a real name with one cut row: truth comes first.
    candidates: [
      { analogy: core, gates: g({}, [0.9, 0.1, 0.1]), misses: ['core'] },
      { analogy: cause, gates: g({ false_cause: 0.8 }, [0.1, 0.1, 0.1]), misses: ['cause'] },
    ],
    third: { analogy: cutOne, gates: g({ real_names: 0.9 }, [0.1, 0.1, 0.9]), misses: ['it names a real brand, person or character'] },
    below_bar: true as const,
    checked_at: 'now',
  };
  assert.deepEqual(leastBadAnalogy(note), { analogy: cutOne, misses: ['it names a real brand, person or character', cutRowMiss(candidate(3).mapping[2])] });
});

test('the pick rules: names match loosely, gates fail at 0.5, the swapped-order score is the mean of both readings', () => {
  assert.equal(normalizeAnalogyName('The Restaurant Buzzer!'), 'restaurant buzzer');
  assert.equal(sameAnalogy({ name: 'The restaurant buzzer' }, { name: 'restaurant buzzer' }), true);
  assert.equal(sameAnalogy({ name: 'The restaurant buzzer' }, { name: 'The club bouncer' }), false);
  assert.equal(ANALOGY_GATE_MAX, 0.5);
  assert.deepEqual(gateMisses({ false_cause: 0.1, is_the_system: 0.2, real_names: 0.3, lost_opening: 0.1, loose_detail: 0.1, no_layer: 0.1, misread_word: 0.1 }), []);
  assert.deepEqual(gateMisses({ false_cause: 0.5, is_the_system: 0.2, real_names: 0.9, lost_opening: 0.1, loose_detail: 0.1, no_layer: 0.1, misread_word: 0.1 }), [
    'it shows the lesson happening for a different reason than the real one',
    'it names a real brand, person or character',
  ]);
  // A over B 0.8, B over A 0.4: A scores 0.7 and wins.
  assert.equal(compareScore(0.8, 0.4), 0.7);
  // Position bias cancels: Jev says "yes, the first" both times, so neither wins outright.
  assert.equal(compareScore(0.7, 0.7), 0.5);
  assert.equal(compareScore(0.2, 0.9), 0.15);
});

const noteOf = async (db: ExplainersDb, id: string) =>
  ((await getTopic(db, id))?.jev_notes as { analogy: Extract<AnalogyNote, { candidates: unknown }> }).analogy;

test("a topic that makes the pool gets its named analogy from two Opus calls and Jev's pick, and no curiosity gap (4.3)", async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  // Jev prefers the second analogy in both orders.
  const { transport, calls } = stubJev(
    { Webhooks: STRONG, 'Everything about agents': BROAD },
    [],
    { golden: (concept, title) => (concept === 'webhook' && title === 'Webhooks' ? 0.92 : 0.05), compare: (a) => (a.startsWith('Thing 2') ? 0.8 : 0.3) },
  );
  const results = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: ideas }, [
    { title: 'Webhooks', origin: 'seeded' },
    { title: 'Everything about agents', origin: 'seeded' },
  ]);
  assert.deepEqual(results.map((r) => r.evaluation.outcome), ['entered_pool', 'rejected_gates']);
  assert.deepEqual(ideas.analogyRequests, ['webhooks', 'webhooks'], 'two calls; rejected topics get no analogy spend');
  assert.deepEqual(ideas.analogyCalls.map((c) => c.model), ['claude-opus-5-5', 'claude-opus-5-5'], 'analogy_model, Opus by default');
  assert.deepEqual(ideas.analogyCalls[0].hidden, [], 'no examples in the prompt, so nothing is hidden (v18)');
  assert.equal(calls.filter((c) => c.set === 'golden').length, 0, 'no golden match runs (v18)');

  const webhooks = (await getTopic(db, results[0].topicId))!;
  const note = await noteOf(db, results[0].topicId);
  assert.ok('pick' in note);
  assert.equal(note.version, 'analogy-writer-v20');
  assert.deepEqual(note.golden_hidden, []);
  assert.equal(note.candidates.length, 2);
  assert.equal(note.pick, 1);
  assert.equal(note.pick_reason, 'compared');
  assert.deepEqual(note.comparison, { first_over_second: 0.3, second_over_first: 0.8, first_score: 0.25 });
  assert.equal(note.third, undefined, 'no third call when both pass');
  assert.equal(topicAnalogy(webhooks)?.name, 'Thing 2');
  // The comparison ran in both orders, and Jev never saw the golden set.
  const compares = calls.filter((c) => c.set === 'compare');
  assert.deepEqual(compares.map((c) => [String(c.state.a).split('\n')[0], String(c.state.b).split('\n')[0]]), [['Thing 1', 'Thing 2'], ['Thing 2', 'Thing 1']]);
  for (const c of calls.filter((x) => x.set === 'analogy_gates' || x.set === 'compare')) {
    assert.doesNotMatch(JSON.stringify(c.state), /restaurant buzzer|LEGO|open-book/i);
  }

  assert.equal(
    analogyMarkdown(topicAnalogy(webhooks)!),
    `Name: Thing 2\n\n${candidate(2).explanation}\n\n| Analogy | Concept |\n|---|---|\n| thing 2 | the real part |\n| other | another part |\n| the bell | the signal |\n\nThe rows are the parts the reel shows; the first is the turn.\n\nWhere it stops matching: It never says why it rang. The reel never leans on this.`,
  );
  // ai_focus is stored in jev_notes and counted in the weighted score (EX3-73).
  assert.equal((webhooks.jev_notes as { ai_focus?: number }).ai_focus, 2);
  assert.equal(Number(webhooks.weighted_score), weightedScore(STRONG));

  // An analogy from an older writer is picked again at render time (EX3-31).
  const old = { ...webhooks, jev_notes: { ...webhooks.jev_notes, analogy: { ...note, version: 'analogy-writer-v7' } } };
  assert.equal(topicAnalogy(old), null);
  assert.equal(topicAnalogy((await getTopic(db, results[1].topicId))!), null);

  const { rows } = await db.query<{ vendor: string; component: string; n: number }>(
    `SELECT vendor, component, count(*)::int AS n FROM explainers.cost_events
      WHERE component LIKE 'analogy%' GROUP BY vendor, component ORDER BY component`,
  );
  assert.deepEqual(rows, [
    { vendor: 'jev', component: 'analogy_compare', n: 2 },
    { vendor: 'jev', component: 'analogy_gates', n: 2 },
    { vendor: 'jev', component: 'analogy_row_gate', n: 6 },
    { vendor: 'anthropic', component: 'analogy_writer', n: 2 },
  ]);

  // Explainers 4.3: the reel has no curiosity gap, so the idea phase no longer writes one.
  assert.equal(ideas.gapCalls.length, 0);
  assert.equal(topicGap(webhooks, topicAnalogy(webhooks)), null);
});

test('both calls write the same analogy: it is taken, with no comparison (Lucas: "Accept")', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  ideas.writeAnalogy = async (request) => {
    ideas.analogyCalls.push(request);
    return { candidate: { ...candidate(1), name: ideas.analogyCalls.length === 1 ? 'The Bell' : 'bell' }, usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-opus-5-5' };
  };
  const { transport, calls } = stubJev({ Webhooks: STRONG });
  const [result] = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: ideas }, [{ title: 'Webhooks', origin: 'manual' }]);
  const note = await noteOf(db, result.topicId);
  assert.ok('pick' in note);
  assert.equal(note.pick, 0);
  assert.equal(note.pick_reason, 'same');
  assert.equal(calls.filter((c) => c.set === 'compare').length, 0);
});

test('one candidate passes: it wins; a gate or a code check fails the other', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  const { transport, calls } = stubJev({ Webhooks: STRONG }, [], { gates: (a) => (a.startsWith('Thing 1') ? { real_names: 0.85 } : {}) });
  const [result] = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: ideas }, [{ title: 'Webhooks', origin: 'manual' }]);
  const note = await noteOf(db, result.topicId);
  assert.ok('pick' in note);
  assert.equal(note.pick, 1);
  assert.equal(note.pick_reason, 'only_pass');
  assert.deepEqual(note.candidates[0].misses, ['it names a real brand, person or character']);
  assert.equal(note.candidates[0].gates?.real_names, 0.85);
  assert.equal(calls.filter((c) => c.set === 'compare').length, 0);

  // A candidate that breaks a code check never reaches Jev.
  const { db: db2 } = await scratchExplainersDb();
  const ideas2 = stubIdeas();
  ideas2.writeAnalogy = async (request) => {
    ideas2.analogyCalls.push(request);
    const c = candidate(ideas2.analogyCalls.length);
    return { candidate: ideas2.analogyCalls.length === 1 ? { ...c, explanation: 'Only one sentence here' } : c, usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-opus-5-5' };
  };
  const jev2 = stubJev({ Webhooks: STRONG });
  const [r2] = await addAndEvaluateTopics({ db: db2, jevTransport: jev2.transport, ideaModel: ideas2 }, [{ title: 'Webhooks', origin: 'manual' }]);
  const n2 = await noteOf(db2, r2.topicId);
  assert.ok('pick' in n2);
  assert.equal(n2.pick, 1);
  assert.equal(n2.candidates[0].gates, null);
  assert.match(n2.candidates[0].misses.join(), /1 sentences/);
  assert.equal(jev2.calls.filter((c) => c.set === 'analogy_gates').length, 1);
});

test('neither passes: a third call; it passes, it wins', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  const { transport } = stubJev({ Webhooks: STRONG }, [], { gates: (a) => (a.startsWith('Thing 3') ? {} : { false_cause: 0.7 }) });
  const [result] = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: ideas }, [{ title: 'Webhooks', origin: 'manual' }]);
  assert.equal(ideas.analogyCalls.length, 3);
  assert.deepEqual(ideas.analogyCalls[2].hidden, ideas.analogyCalls[0].hidden, 'the third call sees the same examples');
  const note = await noteOf(db, result.topicId);
  assert.ok('pick' in note);
  assert.equal(note.pick, 2);
  assert.equal(note.pick_reason, 'third');
  assert.equal(note.third?.analogy?.name, 'Thing 3');
  assert.equal(topicAnalogy((await getTopic(db, result.topicId))!)?.name, 'Thing 3');
});

test('nothing passes in three calls: no pick, and the topic stays in the pool (EX3-125, supersedes EX3-104)', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  const { transport } = stubJev({ Webhooks: STRONG }, [], { gates: () => ({ is_the_system: 0.9 }) });
  const [result] = await addAndEvaluateTopics({ db, jevTransport: transport, ideaModel: ideas }, [{ title: 'Webhooks', origin: 'manual' }]);
  assert.equal(result.evaluation.outcome, 'entered_pool');
  assert.equal(ideas.analogyCalls.length, 3);
  const topic = (await getTopic(db, result.topicId))!;
  assert.equal(topic.status, 'pool');
  assert.equal(topic.reject_reason, null);
  assert.equal(topicAnalogy(topic), null, 'the render tries again');
  const note = await noteOf(db, result.topicId);
  assert.ok('below_bar' in note && note.below_bar);
  assert.deepEqual(note.third?.misses, ['it is the real system at work, not a comparison']);
  assert.equal(ideas.gapCalls.length, 0, 'no gap without an analogy');
});

test('a writer call that fails is a failed candidate; a failed pass is recorded and never changes the evaluation', async () => {
  const { db } = await scratchExplainersDb();
  const ideas = stubIdeas();
  ideas.writeAnalogy = async (request) => {
    ideas.analogyCalls.push(request);
    if (ideas.analogyCalls.length === 1) throw new Error('analogy writer: the reply was not valid JSON');
    return { candidate: candidate(2), usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-opus-5-5' };
  };
  const [result] = await addAndEvaluateTopics({ db, jevTransport: stubJev({ Webhooks: STRONG }).transport, ideaModel: ideas }, [{ title: 'Webhooks', origin: 'manual' }]);
  const note = await noteOf(db, result.topicId);
  assert.ok('pick' in note);
  assert.equal(note.pick, 1);
  assert.equal(note.candidates[0].analogy, null);
  assert.match(note.candidates[0].misses.join(), /could not be used: analogy writer: the reply was not valid JSON/);

  // Jev failing mid-pass: the error is recorded on the topic, and it still makes the pool.
  const { db: db2 } = await scratchExplainersDb();
  const jev = stubJev({ Webhooks: STRONG });
  const failing: JevTransport = {
    async systemOne(state, questions) {
      if ('false_cause' in questions) throw new Error('Jev is down');
      return jev.transport.systemOne(state, questions);
    },
  };
  const [r2] = await addAndEvaluateTopics({ db: db2, jevTransport: failing, ideaModel: stubIdeas() }, [{ title: 'Webhooks', origin: 'manual' }]);
  assert.equal(r2.evaluation.outcome, 'entered_pool');
  const topic = (await getTopic(db2, r2.topicId))!;
  assert.match(((topic.jev_notes as { analogy: { error?: string } }).analogy.error ?? ''), /Jev is down/);
  assert.equal(topicAnalogy(topic), null, 'the render runs the pass again (EX3-31)');
});

test('the idea generator writes one idea per assigned syllabus topic (curriculum); both write the term (EX3-86)', () => {
  assert.equal(IDEA_GENERATOR_VERSION, 'idea-generator-v16');
  assert.equal(SCOPE_WRITER_VERSION, 'scope-writer-v11');
  for (const prompt of [IDEA_GENERATOR_INSTRUCTIONS, SCOPE_WRITER_INSTRUCTIONS]) assert.ok(prompt.includes(TERM_RULE));
  assert.match(IDEA_GENERATOR_INSTRUCTIONS, /exactly one idea for each syllabus topic in the user message, in the same order/);
  assert.match(IDEA_GENERATOR_INSTRUCTIONS, /The term is the assigned topic's term, copied exactly/);
  assert.match(IDEA_GENERATOR_INSTRUCTIONS, /Teach the assigned syllabus topics, one idea each/);
  assert.doesNotMatch(IDEA_GENERATOR_INSTRUCTIONS, /takeaway|Deliver the angle|its angle/i, 'v11: the 11-21 idea shape, written from the term alone');
  assert.match(IDEA_GENERATOR_INSTRUCTIONS, /Every reel stands alone/);
  assert.ok(!/already met/.test(IDEA_GENERATOR_INSTRUCTIONS), 'the generator never assumes the viewer saw earlier reels');
  assert.ok(!IDEA_GENERATOR_INSTRUCTIONS.includes(PLAIN_WORDS_RULE) && ANALOGY_WRITER_INSTRUCTIONS.includes(PLAIN_WORDS_RULE), 'v11: plain words bind the analogy, not the idea');
  assert.doesNotMatch(IDEA_GENERATOR_INSTRUCTIONS + PAYLOAD_REWRITER_INSTRUCTIONS, /never what it is not|instead of", "rather than"/, 'v11: the payload may say what the concept is not, as the 11-21 ideas did');
  // v12 / v7 / v4 (2026-11-25): every idea prompt holds its claims to an expert's truth, word by word.
  for (const prompt of [IDEA_GENERATOR_INSTRUCTIONS, SCOPE_WRITER_INSTRUCTIONS, PAYLOAD_REWRITER_INSTRUCTIONS]) assert.ok(prompt.includes(TRUTH_RULE));
  assert.match(TRUTH_RULE, /true as experts in the field know it/);
  assert.match(TRUTH_RULE, /an everyday word must be true at its everyday meaning, as a newcomer would read it/);
  assert.match(PLAIN_WORDS_RULE, /Simple words may leave detail out but never say something untrue/);
  assert.doesNotMatch(IDEA_GENERATOR_INSTRUCTIONS + PAYLOAD_REWRITER_INSTRUCTIONS, /before and after defining/, 'the definition comes first in every reel: embedded places the concept as well as defining it');
  assert.match(IDEA_GENERATOR_INSTRUCTIONS, /a later check handles a topic that repeats a published reel/);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /If a viewer would need to map the second thing too, or would leave remembering it instead of the concept, drop it/);
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /never set the concept against a different thing/, 'v12: the golden set itself contrasts with other things');
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /food and cooking, shopping and money, travel/);
  assert.match(ANALOGY_WRITER_INSTRUCTIONS, /a world nearly every adult shares/);
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /never copy them/);
  assert.doesNotMatch(IDEA_GENERATOR_INSTRUCTIONS, /tonight's buckets|Skew toward AI|Exactly 2 of the 3/, 'no bucket pick or per-call AI skew left');
  for (const prompt of [IDEA_GENERATOR_INSTRUCTIONS, SCOPE_WRITER_INSTRUCTIONS]) {
    assert.match(prompt, /one minute|one-minute/);
    assert.doesNotMatch(prompt, /45[ -]?s(ec)?\b|45 seconds/, 'no 45-second reel length (the payload cap is 45 words)');
  }
});

test('the generator and scope writer ask for the eight-beat shape, with no technical caveat (EX3-35)', () => {
  for (const prompt of [IDEA_GENERATOR_INSTRUCTIONS, SCOPE_WRITER_INSTRUCTIONS]) {
    assert.ok(prompt.includes(REEL_SHAPE));
    assert.doesNotMatch(prompt, /caveat|technical insight/);
  }
  // Teaching 2.0: one well-known everyday situation whose turn shows the payload, not the concept's defining trait.
  assert.match(REEL_SHAPE, /one well-known everyday situation whose turn shows the payload, that can carry the reel/);
  assert.doesNotMatch(REEL_SHAPE, /single scene|everyday analogy|defining trait/);
});

// ── The curiosity gap writer (EX3-120) ──────────────────────────────────────

const gapScores = (v: number, overrides: Partial<GapScores> = {}): GapScores => ({ pull: v, clarity: v, closable: v, ...overrides });
const pickedAnalogy = candidate(2);

test('gap writer v2 writes for the most pull, with ways in, and keeps only the hard rules (EX3-120, EX3-123)', () => {
  assert.equal(GAP_WRITER_VERSION, 'gap-writer-v5');
  assert.match(GAP_WRITER_INSTRUCTIONS, /Nothing from the analogy appears in the line: not its name, and none of its parts, characters, places or actions\./);
  assert.doesNotMatch(GAP_WRITER_INSTRUCTIONS, /analogy's scene|analogy's process/);
  assert.match(GAP_WRITER_INSTRUCTIONS, /Your goal is engagement\. Write the opening question with the most pull for this topic/);
  assert.match(GAP_WRITER_INSTRUCTIONS, /- The everyday mystery:.*\n- The contradiction:.*\n- The stakes:.*\n- The impossible-seeming number:.*\n- The belief that's wrong:.*\n- The "you did this today":/);
  assert.match(GAP_WRITER_INSTRUCTIONS, /Jev scores your 3 candidates on pull, clarity, whether the analogy answers the question, and accuracy/);
  for (const rule of [/2\. About the real technology, never the analogy\./, /3\. True\./, /4\. End on the question\./, /5\. No term and no jargon/, /6\. 18 to 36 words/, /7\. The analogy can answer it/]) {
    assert.match(GAP_WRITER_INSTRUCTIONS, rule);
  }
  // The old formula and its whitelist are gone.
  assert.doesNotMatch(GAP_WRITER_INSTRUCTIONS, /named as they name it|relevance/);
  const item = (GAPS_SCHEMA.properties.candidates.items as { required: readonly string[] }).required;
  assert.deepEqual([...item], ['line', 'question', 'way_in', 'why_it_pulls']);
});

test('the gap writer caches its stable prefix; the topic, term and analogy go in the user message', () => {
  const request = { model: 'claude-sonnet-5-5', themeBrief: 'BRIEF', title: 'Webhooks', scope: 'Explain webhooks.', term: 'webhook', analogy: pickedAnalogy };
  const params = gapWriterParams(request);
  assert.deepEqual(params.output_config.format.schema, GAPS_SCHEMA);
  const system = params.system as { text: string; cache_control?: unknown }[];
  assert.ok(system[0].cache_control);
  assert.ok(system[0].text.startsWith(GAP_WRITER_INSTRUCTIONS));
  assert.ok(!system[0].text.includes('Webhooks'));
  const message = gapWriterUserMessage(request);
  assert.match(message, /^Topic: Webhooks\nLearning objective: Explain webhooks\.\nTerm \(never say it\): webhook\n/);
  assert.ok(message.includes(`Name: Thing 2\n${candidate(2).explanation}\n- thing 2: the real part\n- other: another part\n- the bell: the signal\n`));
  assert.ok(message.endsWith('Write exactly 3 candidates.'));
  const retry = gapWriterUserMessage({ ...request, retry: { previous: [{ line: 'A line?', misses: ['pull 1 of 4, under 3'] }] } });
  assert.match(retry, /Earlier candidates could not be picked:\n- "A line\?" \(pull 1 of 4, under 3\)/);
  assert.deepEqual(gapWriterParams({ ...request, retry: { previous: [] } }).system, params.system);
});

test('gap writer output must be exactly three non-empty, distinct candidates', () => {
  const three = [1, 2, 3].map((n) => gapLine(n));
  assert.equal(parseGaps({ candidates: three }).length, 3);
  assert.throws(() => parseGaps({ candidates: three.slice(0, 2) }), /exactly 3/);
  assert.throws(() => parseGaps({ candidates: [three[0], three[0], three[2]] }), /repeated/);
  assert.throws(() => parseGaps({ candidates: [{ ...three[0], question: ' ' }, three[1], three[2]] }), /missing a field/);
});

test('the gap code checks: its question last, no toss, no term, 18–36 words, nothing from the analogy', () => {
  const input = { term: 'webhook', analogy: pickedAnalogy };
  assert.deepEqual(gapCheckProblems(gapLine(1), input), []);
  const line = (text: string, question = 'How does it know?') => ({ ...gapLine(1), line: text, question });
  const base = 'You open an app every morning and it already shows the stories you like best before you even search.';
  assert.match(gapCheckProblems(line(`${base} How does it know? Stick around.`), input).join(), /does not end on its question/);
  assert.match(gapCheckProblems(line(`${base} Here's why it matters, how does it know?`, "Here's why it matters, how does it know?"), input).join(), /tosses to the next beat/);
  assert.match(gapCheckProblems(line(`${base} How does a webhook know?`, 'How does a webhook know?'), input).join(), /says the term "webhook"/);
  assert.match(gapCheckProblems(line('How does it know?'), input).join(), /4 words \(18 to 36\)/);
  assert.match(gapCheckProblems(line(`${base} How does the bell know?`, 'How does the bell know?'), input).join(), /names the analogy's world \(bell\)/);
  assert.match(gapCheckProblems(line(`${base} How does it know?`, 'Why?'), input).join(), /its question is not the last sentence/);
  // A word the real thing shares with the analogy is not the analogy's world (the DNS reel: a
  // "numbered page" stands for a "numeric IP address").
  const dns = { term: 'DNS', topic: 'What is DNS and how does a website name find its server?', analogy: { name: 'The cookbook index', mapping: [{ analogy: 'the numbered page with the recipe', concept: 'the web server at the numeric IP address' }, { analogy: 'the cookbook index', concept: 'the DNS lookup system' }] } };
  const numbers = line('You typed a website\'s name today, yet the internet only finds websites by number. So how does a name you can remember get turned into the right number?', 'So how does a name you can remember get turned into the right number?');
  assert.deepEqual(gapCheckProblems(numbers, dns), []);
  assert.match(gapCheckProblems(line(`${base} So who keeps the cookbook?`, 'So who keeps the cookbook?'), dns).join(), /names the analogy's world \(cookbook\)/);
  // Mapping rows are phrases: their pronouns and time words are not the analogy's world (the cache reel's live run).
  const fridge = { term: 'cache', analogy: { name: 'The kitchen fridge', mapping: [{ analogy: 'An empty shelf, so you go to the store and restock', concept: 'a cache miss' }, { analogy: 'Grabbing it from the fridge in seconds', concept: 'a cache hit' }] } };
  const second = line('The second time you open a website, it loads almost instantly, even though nothing about your internet changed. So where is your device finding the page so fast?', 'So where is your device finding the page so fast?');
  assert.deepEqual(gapCheckProblems(second, fridge), []);
  assert.match(gapCheckProblems(line(`${base} So what is in the fridge?`, 'So what is in the fridge?'), fridge).join(), /names the analogy's world \(fridge\)/);
});

test('the gap pick: pull weighs most; clarity and closable at least 3; a false claim is never picked', () => {
  assert.equal(gapTotal(gapScores(4)), 100);
  assert.equal(gapTotal(gapScores(2, { pull: 4 })), 75);
  assert.equal(pickGap([gapScores(3), gapScores(3, { pull: 4 }), gapScores(3.5)]), 1);
  // Same total: the one with more pull wins.
  assert.equal(pickGap([gapScores(3, { pull: 2, clarity: 4, closable: 4 }), gapScores(3, { pull: 4, clarity: 2, closable: 2 })]), 1);
  assert.equal(pickGap([gapScores(3), gapScores(3)]), 0);
  assert.deepEqual(gapMisses(gapScores(3), 0.1), []);
  assert.deepEqual(gapMisses(gapScores(4, { clarity: 2.9 }), 0.1), ['clarity 2.9 of 4, under 3']);
  assert.deepEqual(gapMisses(gapScores(4), 0.6), ['may state something untrue']);
});

test('chooseGap: Jev scores the lines that pass the code checks, code picks the most pull, BRIEF.md gets the pick', async () => {
  const { db } = await scratchExplainersDb();
  const [seeded] = await seedPool(db, [['Webhooks', STRONG]]);
  const ideas = stubIdeas();
  ideas.writeGaps = async (request) => {
    ideas.gapCalls.push(request);
    return { candidates: [{ ...gapLine(1), line: 'Too short? How?', question: 'How?' }, gapLine(2), gapLine(3)], usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-sonnet-5-5' };
  };
  const { transport, calls } = stubJev({}, [], { gap: (line) => (line.endsWith('want 3?') ? 4 : 3) });
  const topic = (await getTopic(db, seeded.topicId))!;
  const note = await chooseGap(
    { db, jev: new (await import('@/lib/explainers/jev/runner')).RecordingExplainersJevRunner(transport, db, { mode: 'development' }), ideaModel: ideas, model: 'm', mode: 'development', themeBrief: 'BRIEF' },
    topic,
    pickedAnalogy,
  );
  assert.ok('pick' in note);
  assert.deepEqual(note.pick, { pass: 0, index: 2 }, 'the most pull among the checked lines');
  assert.equal(note.passes[0].scores[0], null, 'a line that fails the code checks never reaches Jev');
  assert.match(note.passes[0].misses[0].join(), /words/);
  assert.equal(calls.filter((c) => c.set === 'gap').length, 2);
  const md = gapMarkdown(note);
  assert.match(md, /^Say this line in frame 2, word for word \(written by the gap writer, picked by Jev, EX3-120\):\n\n> You open an app .* How does it know what you want 3\?\n\n- gap_question: How does it know what you want 3\?\n- way in: everyday mystery\n- score: 100 of 100\n/);
  assert.match(md, /The other candidates \(for reference only; never use them\):\n- "Too short\? How\?" \(not scored; .*words/);
  const stored = (await getTopic(db, seeded.topicId))!;
  assert.equal(topicGapNote(stored, pickedAnalogy)?.version, GAP_WRITER_VERSION);
});

test('no gap can be picked: one retry told why, then below the bar; the topic stays (EX3-120)', async () => {
  const { db } = await scratchExplainersDb();
  const [seeded] = await seedPool(db, [['Webhooks', STRONG]]);
  const ideas = stubIdeas();
  const { transport } = stubJev({}, [], { gap: () => 1 });
  const { RecordingExplainersJevRunner } = await import('@/lib/explainers/jev/runner');
  const note = await chooseGap(
    { db, jev: new RecordingExplainersJevRunner(transport, db, { mode: 'development' }), ideaModel: ideas, model: 'm', mode: 'development', themeBrief: 'BRIEF' },
    (await getTopic(db, seeded.topicId))!,
    pickedAnalogy,
  );
  assert.equal(MAX_GAP_PASSES, 2);
  assert.ok('below_bar' in note && note.below_bar);
  assert.equal(ideas.gapCalls.length, 1 + 1, 'the seed pass is not counted here; one call and one retry');
  assert.match(JSON.stringify(ideas.gapCalls[1].retry?.previous[0].misses), /pull 1 of 4, under|clarity 1 of 4, under 3/);
  const topic = (await getTopic(db, seeded.topicId))!;
  assert.equal(topic.status, 'pool');
  assert.equal(topicGap(topic, pickedAnalogy), null);
});

test('ideas teach understanding: the definition is an anchor, the scope reaches out, the map places it (EX4-190)', async () => {
  const g = await import('@/lib/explainers/ideas/generator');
  assert.match(g.LESSON_FRAME_RULE, /teaches understanding, not a definition/);
  assert.match(g.LESSON_FRAME_RULE, /never the definition restated/);
  assert.match(g.LESSON_FRAME_RULE, /map_position: 1 to 2 sentences/);
  assert.match(g.LESSON_FRAME_RULE, /Name a specific place, never a category/);
  assert.ok(g.LESSON_FRAME_RULE.includes(g.ALTITUDE_RULE) && g.PAYLOAD_REWRITER_INSTRUCTIONS.includes(g.ALTITUDE_RULE));
  // Teaching 2.0: the payload is defined once, as one cause and why it matters, and both prompts share it.
  assert.ok(g.LESSON_FRAME_RULE.includes(PAYLOAD_RULE) && g.PAYLOAD_REWRITER_INSTRUCTIONS.includes(PAYLOAD_RULE));
  assert.match(PAYLOAD_RULE, /one cause \(how the concept works, or why its result happens\) and why that matters to this viewer/);
  assert.match(PAYLOAD_RULE, /never a list of claims\. It holds no example of its own and is never the definition restated\./);
  // Root cause R2 (Lucas, 2026-11-28): the concept holds at its broadest true scope; the map is one place it is at work.
  assert.match(PAYLOAD_RULE, /Both hold in every case of the concept: it states it at its broadest true scope/);
  // Render review 3 (Lucas, 2026-11-29): the cause is what is central, for every altitude; no concept is assumed to have a job.
  assert.match(PAYLOAD_RULE, /Its cause is what is central to the concept, true of every case of it, never a side effect of it or a detail of one case\./);
  // 2026-11-29: a one-effect sentence was tried and taken out (it fought the failure clause and "one claim").
  assert.doesNotMatch(PAYLOAD_RULE, /the one the others depend on/);
  assert.doesNotMatch(PAYLOAD_RULE, /at work/);
  assert.doesNotMatch(PAYLOAD_RULE, /why it matters comes from the map position/);
  assert.match(g.LESSON_FRAME_RULE, /one case of the concept at work, not its whole scope/);
  assert.equal(g.PAYLOAD_REWRITER_VERSION, 'payload-rewriter-v9');
  // The schema text matches the frame rule (it said "One sentence… the system it belongs to" before v14).
  assert.match(IDEAS_SCHEMA.properties.ideas.items.properties.map_position.description, /^1 to 2 sentences placing the concept somewhere this viewer knows, where the payload can be seen happening/);
  // Render review 3 (Lucas, 2026-11-29): the map follows the payload, not "where this viewer would most care" (that pulled toward cost).
  assert.match(g.LESSON_FRAME_RULE, /map_position: 1 to 2 sentences placing the concept somewhere this viewer knows, where the payload can be seen happening: a real moment, app or thing in their own life where they meet it/);
  assert.doesNotMatch(g.LESSON_FRAME_RULE, /most care|Pick what matters most/);
  // Theme brief v6: the audience line in every prompt that writes an idea's words.
  for (const p of [g.IDEA_GENERATOR_INSTRUCTIONS, g.SCOPE_WRITER_INSTRUCTIONS, g.PAYLOAD_REWRITER_INSTRUCTIONS]) {
    assert.match(p, /concept to non-technical Americans aged 15 to 45 who want to get better at AI\./);
    assert.doesNotMatch(p, /business audience/);
  }
  assert.doesNotMatch(g.TERM_RULE, /stops short|broader concept/);
  assert.match(g.TERM_RULE, /reaches out to the layers/);
  for (const p of [g.IDEA_GENERATOR_INSTRUCTIONS, g.SCOPE_WRITER_INSTRUCTIONS, g.PAYLOAD_REWRITER_INSTRUCTIONS]) assert.doesNotMatch(p, /past the definition|teaches the term's plain definition/);
});

test('the analogy writer sees the title and altitude as context; the map reaches it through the payload (EX4-190, Teaching 2.0)', async () => {
  const g = await import('@/lib/explainers/ideas/generator');
  assert.match(g.ANALOGY_WRITER_INSTRUCTIONS, /The message may also give the reel's title and the viewer's Altitude \(how well they already know the concept\)\. They are context for who is listening/);
  assert.doesNotMatch(g.ANALOGY_WRITER_INSTRUCTIONS, /\bMap\b/);
  const msg = g.analogyWriterUserMessage('binary', 'Explain binary.', 'Every program reaches the chip as 0s and 1s.', { title: 'Why 1s and 0s?', altitude: 'familiar' });
  assert.equal(msg, 'Concept: binary\nLearning objective: Explain binary.\nLesson: Every program reaches the chip as 0s and 1s.\nTitle: Why 1s and 0s?\nAltitude: familiar');
  assert.equal(g.analogyWriterUserMessage('binary', 'Explain binary.'), 'Concept: binary\nLearning objective: Explain binary.');
  const params = g.analogyWriterParams({ model: 'm', term: 'binary', scope: 's', hidden: [], payload: 'p', context: { altitude: 'familiar' } });
  assert.doesNotMatch(JSON.stringify(params.messages), /Map:/);
});

test("the explanation's word range is beat 4's spoken words in the storyboard lint (Teaching 2.0)", () => {
  const beat4 = BEAT_SHEET.find((b: { beat: string }) => b.beat === 'the analogy plays');
  assert.ok(beat4, "the lint's BEAT_SHEET has the analogy beat");
  assert.deepEqual([...ANALOGY_WORDS], beat4.words);
  assert.match(ANALOGY_SCHEMA.properties.explanation.description, /30 to 38 words/);
});

test('the analogy writer prompt: one rule each for the opening, the turn, the detail and the length; the old rules are gone (Teaching 2.0)', () => {
  for (const gone of ["defining trait is the concept's defining trait", 'often a little funny', 'ranked below everything', 'one idea, not a scene', 'first six seconds', 'no step the Lesson depends on is skipped', 'repeat to a friend', 'three to six rows']) {
    assert.ok(!ANALOGY_WRITER_INSTRUCTIONS.includes(gone), gone);
  }
  const bullets = ANALOGY_WRITER_INSTRUCTIONS.split('\n').filter((l) => l.startsWith('- '));
  const count = (re: RegExp) => bullets.filter((l) => re.test(l)).length;
  assert.equal(count(/first words put the viewer in it/), 1, 'the opening');
  assert.equal(count(/the turn happens for the same reason/), 1, 'the turn and its cause');
  assert.equal(count(/a concrete detail stays only when it carries the point/), 1, 'the detail');
  assert.equal(count(/\bwords\b.*\brows\b|\brows\b.*\bwords\b/), 0, 'length and rows live only in the return spec');
  assert.equal(ANALOGY_WRITER_INSTRUCTIONS.match(/two to four rows/g)?.length, 1);
  assert.equal(ANALOGY_WRITER_INSTRUCTIONS.match(/30 to 38 words/g)?.length, 1);
  // v18 (Lucas, 2026-11-28, "A"): the golden set left the prompt; it is reference only.
  assert.doesNotMatch(ANALOGY_WRITER_INSTRUCTIONS, /set the bar for the picture and the fit/);
});

test('the second analogy call sees the first call\'s analogy and is told to write a different situation (Lucas, 2026-11-28)', () => {
  const msg = analogyWriterUserMessage('RAG', 'Explain RAG.', null, {}, [], { name: 'The librarian', explanation: 'You ask a librarian.' });
  assert.match(msg, /\nAlready written \(write a different everyday situation, never a version of this one\): The librarian: You ask a librarian\.$/);
  assert.equal(analogyWriterUserMessage('RAG', 'Explain RAG.', null, {}, [], null), 'Concept: RAG\nLearning objective: Explain RAG.');
});
