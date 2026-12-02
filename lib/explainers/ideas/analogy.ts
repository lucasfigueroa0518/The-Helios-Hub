import type { Queryable } from '@/lib/explainers/db';
import {
  ANALOGY_WORDS,
  ANALOGY_WRITER_VERSION,
  GOLDEN_ANALOGIES,
  ideaUsd,
  MAX_ANALOGY_ROWS,
  MAX_ANALOGY_SENTENCES,
  MIN_ANALOGY_ROWS,
  MIN_ANALOGY_SENTENCES,
  type AnalogyRejected,
  type IdeaModel,
} from '@/lib/explainers/ideas/generator';
import type { ExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { ANALOGY_COMPARE, ANALOGY_GATES, ANALOGY_ROW_GATE, GOLDEN_MATCH } from '@/lib/explainers/jev/questions/analogy-check';
import { recordCost } from '@/lib/explainers/repository';
import {
  ANALOGY_GATE_KEYS,
  ANALOGY_TRUTH_KEYS,
  type AnalogyCandidate,
  type AnalogyComparison,
  type AnalogyGates,
  type AnalogyMapping,
  type AnalogyNote,
  type AnalogyPickReason,
  type AnalogyTry,
  type Mode,
  type TopicRow,
} from '@/lib/explainers/types';

/**
 * The idea phase owns the analogy (Explainers 3.0, EX3-30; named analogies in 3.9, EX3-123, EX3-124,
 * EX3-125). When a topic makes the pool:
 *
 * 1. Jev reads each of Lucas's golden examples against the topic and hides the ones that teach the
 *    same concept (the leave-one-out, decided by meaning, not by name).
 * 2. Two identical Opus calls each write one named analogy from the golden-set prompt.
 * 3. Code checks each (sentences, words, rows, the term, where it breaks), then Jev gates it against the
 *    Lesson (gates v4, Teaching 2.0): each mapping row for a false part, then, with the false rows cut, the
 *    whole for a false cause, the real system at work and a real name. Code cuts a false row and keeps the
 *    analogy, unless the row is the first (the turn) or fewer than MIN_TRUE_ROWS true rows
 *    would be left. Jev never sees the golden set.
 * 4. Both pass: the same analogy (by name) is taken; two different ones are compared by Jev, twice,
 *    with the order swapped. One passes: it wins. Neither: a third call, told what failed and why.
 *    Still none: the render ships the most truthful one with its false parts cut (fail open, 4.2).
 *
 * The pick is BRIEF.md's `## Analogy`; the director stages it (EX3-128). A topic with no pick gets the
 * same pass as its render's first stage (EX3-31).
 */

/** A golden example is hidden from the writer at or above this (EX3-124). */
export const GOLDEN_HIDE_AT = 0.5;
/** A candidate fails a gate at or above this (EX3-124). */
export const ANALOGY_GATE_MAX = 0.5;
/** An analogy keeps at least this many true rows once its false ones are cut, its first row among them (EX4-192). */
export const MIN_TRUE_ROWS = 2;
/**
 * The render's failure when the writer produced no usable analogy at all in three calls (every reply
 * unreadable). Explainers 4.2: when candidates exist but none passed, the render goes on with the
 * least-bad one and an `analogy:no_pass` warning (fail open; supersedes EX3-125's failed render).
 */
export const NO_ANALOGY_REASON =
  'The analogy writer returned no usable analogy in three calls. The topic stays in the pool; the next render tries again.';

const GATE_MISS: Record<(typeof ANALOGY_GATE_KEYS)[number], string> = {
  false_cause: 'it shows the lesson happening for a different reason than the real one',
  is_the_system: 'it is the real system at work, not a comparison',
  real_names: 'it names a real brand, person or character',
  lost_opening: 'its first words do not say what situation or thing this is and what it is for',
  loose_detail: 'it holds a detail a viewer would ask about that it never uses',
  no_layer: 'its everyday side is no easier to picture than the concept',
  misread_word: 'it relies on a word most people would take another way',
};

/** Sentences, split where a full stop, question or exclamation mark is followed by a capital or a digit. */
export function sentenceCount(text: string): number {
  return String(text)
    .trim()
    .split(/(?<=[.!?])["”’')\]]*\s+(?=["“‘(]?[\p{Lu}\p{N}])/u)
    .filter((s) => s.trim()).length;
}

/** Words, counted as the storyboard lint counts them (`countWords`): dashes split, a token needs a letter or digit. */
export function wordCount(text: string): number {
  return String(text ?? '')
    .replace(/[—–]/g, ' ')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** The name, lowercased, without punctuation or a leading article: two calls that agree match on it. */
export function normalizeAnalogyName(name: string): string {
  return String(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/^\s*(the|a|an)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameAnalogy(a: Pick<AnalogyCandidate, 'name'>, b: Pick<AnalogyCandidate, 'name'>): boolean {
  return normalizeAnalogyName(a.name) !== '' && normalizeAnalogyName(a.name) === normalizeAnalogyName(b.name);
}

const said = (text: string, term: string) => {
  const t = term.trim().toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ');
  return Boolean(t) && ` ${text.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ')} `.includes(` ${t} `);
};

/**
 * The rules code checks before any Jev spend: a name, two or three sentences of ANALOGY_WORDS words, two to
 * four complete rows, and the term never echoed in the name or the analogy's side of the mapping (the analogy is a
 * comparison, never the concept renamed). Empty when it passes.
 */
export function analogyCheckProblems(candidate: AnalogyCandidate, term: string): string[] {
  const out: string[] = [];
  if (!candidate.name.trim()) out.push('it has no name');
  const sentences = sentenceCount(candidate.explanation);
  if (sentences < MIN_ANALOGY_SENTENCES || sentences > MAX_ANALOGY_SENTENCES) {
    out.push(`its explanation is ${sentences} sentences (${MIN_ANALOGY_SENTENCES} or ${MAX_ANALOGY_SENTENCES})`);
  }
  const words = wordCount(candidate.explanation);
  if (words < ANALOGY_WORDS[0] || words > ANALOGY_WORDS[1]) out.push(`its explanation is ${words} words (${ANALOGY_WORDS[0]} to ${ANALOGY_WORDS[1]})`);
  const rows = candidate.mapping.length;
  if (rows < MIN_ANALOGY_ROWS || rows > MAX_ANALOGY_ROWS) out.push(`its mapping has ${rows} rows (${MIN_ANALOGY_ROWS} to ${MAX_ANALOGY_ROWS})`);
  if (candidate.mapping.some((row) => !row.analogy || !row.concept)) out.push('a mapping row is missing a side');
  if (!candidate.breaks?.trim()) out.push('it does not say where it stops matching the concept');
  if (said(candidate.name, term)) out.push(`its name says the term "${term}"`);
  const echoed = candidate.mapping.filter((row) => said(row.analogy, term));
  if (echoed.length) out.push(`its mapping's analogy side says the term "${term}" (${echoed.map((r) => r.analogy).join('; ')})`);
  return out;
}

/** Why the whole-analogy gates fail a candidate; empty when it passes them all. */
export function gateMisses(gates: AnalogyGates): string[] {
  return ANALOGY_GATE_KEYS.filter((key) => gates[key] >= ANALOGY_GATE_MAX).map((key) => GATE_MISS[key]);
}

const rowLine = (row: AnalogyMapping) => `${row.analogy}: ${row.concept}`;
/** How a cut row is named to the director and the third writer call. */
export const cutRowMiss = (row: AnalogyMapping) => `its row "${rowLine(row)}" is untrue, so it is cut`;

/**
 * The per-row verdicts applied (EX4-192): a row Jev finds false is cut. The analogy still passes unless
 * the cut takes its first row (the turn) or leaves fewer than MIN_TRUE_ROWS true rows.
 */
export function cutFalseRows(mapping: readonly AnalogyMapping[], rows: readonly number[]): { kept: AnalogyMapping[]; cut: AnalogyMapping[]; misses: string[] } {
  const isFalse = (i: number) => (rows[i] ?? 0) >= ANALOGY_GATE_MAX;
  const kept = mapping.filter((_, i) => !isFalse(i));
  const cut = mapping.filter((_, i) => isFalse(i));
  const misses: string[] = [];
  if (mapping.length && isFalse(0)) misses.push(`its first row, the turn, is untrue ("${rowLine(mapping[0])}")`);
  if (cut.length && kept.length < MIN_TRUE_ROWS) misses.push(`only ${kept.length} true row${kept.length === 1 ? '' : 's'} would be left once the untrue ones are cut`);
  return { kept, cut, misses };
}

/**
 * The swapped-order comparison (EX3-124; v3, Teaching 2.0): Jev is asked "would a newcomer hearing it once
 * understand the lesson more clearly from the first than from the second?" in both orders. The first's score is the mean of the two readings; it wins at 0.5 or more.
 */
export function compareScore(firstOverSecond: number, secondOverFirst: number): number {
  return Math.round(((firstOverSecond + 1 - secondOverFirst) / 2) * 1000) / 1000;
}

/** The candidate a note picked, or null. */
function pickedTry(note: AnalogyNote): AnalogyTry | null {
  if (!('pick' in note)) return null;
  return (note.pick === 2 ? note.third : note.candidates[note.pick]) ?? null;
}

/**
 * The topic's picked analogy, or null when it has none: never picked, the pass failed, nothing passed,
 * or it came from an older analogy writer (EX3-31), so the render picks again.
 */
export function topicAnalogy(topic: Pick<TopicRow, 'jev_notes'>): AnalogyCandidate | null {
  const note = (topic.jev_notes as { analogy?: AnalogyNote } | null)?.analogy;
  if (!note || note.version !== ANALOGY_WRITER_VERSION) return null;
  const picked = pickedTry(note)?.analogy ?? null;
  return picked && (picked as { kind?: string }).kind === 'scene' ? null : picked;
}

/** A real scene the front half picked (front/front-half.ts): it rides in the analogy slot with kind 'scene'. */
export type ScenePick = { name: string; explanation: string; turn: string; kind: 'scene' };

/** The topic's picked real scene, or null (no pick, an analogy pick, or an older writer's note). */
export function topicScene(topic: Pick<TopicRow, 'jev_notes'>): ScenePick | null {
  const note = (topic.jev_notes as { analogy?: AnalogyNote } | null)?.analogy;
  if (!note || note.version !== ANALOGY_WRITER_VERSION) return null;
  const picked = pickedTry(note)?.analogy as unknown as Partial<ScenePick> | undefined;
  return picked?.kind === 'scene' && picked.name && picked.explanation ? { name: picked.name, explanation: picked.explanation, turn: picked.turn ?? '', kind: 'scene' } : null;
}

/**
 * Fail open (Explainers 4.2; Lucas, 2026-10-27: "I don't want things to block the reel"): when nothing
 * passed in three calls, the most truthful candidate the writer returned, with its false rows already cut
 * and why it missed (Lucas, 2026-11-27, EX4-192: ship with the false parts cut). Gated candidates come
 * before ones the code checks refused; then a true first row; then the fewest truth misses (a false cause);
 * then the fewest cut rows; then the fewest misses; then the lowest summed gate
 * probabilities. The misses name each cut row, for the director's fix pass. Null only when no call
 * returned a usable analogy.
 */
export function leastBadAnalogy(note: AnalogyNote): { analogy: AnalogyCandidate; misses: string[] } | null {
  if (!('candidates' in note)) return null;
  // A retired analogy never comes back, not even as the least bad.
  const tries = [...note.candidates, ...(note.third ? [note.third] : [])].filter(
    (t): t is AnalogyTry & { analogy: AnalogyCandidate } => Boolean(t.analogy) && !t.misses.includes(RETIRED_MISS),
  );
  const rank = (t: AnalogyTry) => {
    const g = t.gates;
    if (!g) return [1, 0, 0, 0, t.misses.length, 0];
    return [
      0,
      (g.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? 1 : 0,
      ANALOGY_TRUTH_KEYS.filter((k) => (g[k] ?? 0) >= ANALOGY_GATE_MAX).length,
      t.analogy?.cut?.length ?? 0,
      t.misses.length,
      ANALOGY_GATE_KEYS.reduce((sum, k) => sum + (g[k] ?? 0), 0),
    ];
  };
  const order = (a: number[], b: number[]) => a.reduce((d, v, k) => d || v - b[k], 0);
  const best = tries.map((t, i) => ({ t, i, r: rank(t) })).sort((a, b) => order(a.r, b.r) || a.i - b.i)[0];
  if (!best) return null;
  const cut = (best.t.analogy.cut ?? []).map(cutRowMiss).filter((m) => !best.t.misses.includes(m));
  return { analogy: best.t.analogy, misses: [...best.t.misses, ...cut] };
}

/** True when this writer's three calls produced nothing that passed (EX3-125). */
export function analogyBelowBar(note: AnalogyNote | null | undefined): boolean {
  return Boolean(note && note.version === ANALOGY_WRITER_VERSION && 'below_bar' in note && note.below_bar);
}

/** The pick as BRIEF.md's `## Analogy` body: the name, the explanation, the mapping table, where it breaks, and the cut rows. */
export function analogyMarkdown(candidate: AnalogyCandidate): string {
  const cell = (text: string) => text.replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
  return [
    `Name: ${candidate.name}`,
    '',
    candidate.explanation,
    '',
    '| Analogy | Concept |',
    '|---|---|',
    ...candidate.mapping.map((row) => `| ${cell(row.analogy)} | ${cell(row.concept)} |`),
    '',
    candidate.cut?.length ? 'The rows are the parts the reel shows.' : 'The rows are the parts the reel shows; the first is the turn.',
    ...(candidate.breaks?.trim() ? ['', `Where it stops matching: ${candidate.breaks.trim()} The reel never leans on this.`] : []),
    ...(candidate.cut?.length
      ? ['', 'Cut as untrue (never staged or said):', ...candidate.cut.map((row) => `- ${cell(row.analogy)}: ${cell(row.concept)}`)]
      : []),
  ].join('\n');
}

export type AnalogyDeps = {
  db: Queryable;
  jev: ExplainersJevRunner;
  ideaModel: IdeaModel;
  /** The analogy writer's model (`analogy_model`, Opus by default; EX3-123). */
  model: string;
  mode: Mode;
  /** The idea cycle the pass belongs to, when the daily cycle runs it. */
  ideaCycleId?: string | null;
  /** The render it belongs to, when a Generate click runs it (EX3-31). */
  jobId?: string | null;
  now?: Date;
};

export type AnalogyTopic = Pick<TopicRow, 'id' | 'title' | 'scope' | 'term'> & { lesson_payload?: string | null; lesson_altitude?: string | null; lesson_map?: string | null; jev_notes?: TopicRow['jev_notes'] };

/** Why a candidate is refused when an earlier render of this topic already used it (Regenerate, 2026-11-08). */
export const RETIRED_MISS = 'an earlier render of this topic used this analogy, and Regenerate retired it';

/** The analogies Regenerate retired from this topic (requestRerender), by name. */
export function retiredAnalogies(topic: { jev_notes?: TopicRow['jev_notes'] }): Pick<AnalogyCandidate, 'name'>[] {
  const notes = (topic.jev_notes as { analogies_retired?: AnalogyNote[] } | null)?.analogies_retired ?? [];
  return notes.flatMap((n) => {
    const picked = n && 'candidates' in n ? pickedTry(n)?.analogy : null;
    return picked ? [picked] : [];
  });
}

async function saveNote(db: Queryable, topicId: string, note: AnalogyNote): Promise<void> {
  await db.query(
    `UPDATE explainers.topics
        SET jev_notes = COALESCE(jev_notes, '{}'::jsonb) || jsonb_build_object('analogy', $2::jsonb),
            updated_at = now()
      WHERE id = $1`,
    [topicId, JSON.stringify(note)],
  );
}

const noul = (answers: unknown, key: string, what: string): number => {
  const p = (answers as Record<string, { noul?: number }>)[key]?.noul;
  if (typeof p !== 'number' || !Number.isFinite(p)) throw new Error(`Jev returned no ${key} answer for ${what}`);
  return p;
};


/** The analogy as Jev reads it: the name, the explanation, the mapping, and where it stops matching. */
export function analogyText(candidate: AnalogyCandidate): string {
  return [
    `${candidate.name}`,
    candidate.explanation,
    ...candidate.mapping.map((row) => `- ${rowLine(row)}`),
    ...(candidate.breaks?.trim() ? [`Where it stops matching: ${candidate.breaks.trim()}`] : []),
  ].join('\n');
}

/**
 * One writer call, checked and gated (gates v3, EX4-192). A reply that cannot be read is a failed candidate,
 * not a failed pass. The stored analogy has its false rows cut (`cut` keeps them); `gates.rows` is in the
 * writer's row order. `rejected` (the third call) tells the writer what failed and why.
 */
async function writeOne(
  deps: AnalogyDeps,
  topic: AnalogyTopic,
  hidden: string[],
  rejected: readonly AnalogyRejected[] = [],
  taken: AnalogyCandidate | null = null,
): Promise<AnalogyTry> {
  const scope = topic.scope ?? topic.title;
  const term = topic.term?.trim() || topic.title;
  let candidate: AnalogyCandidate;
  try {
    const response = await deps.ideaModel.writeAnalogy({
      model: deps.model, term, scope, hidden, payload: topic.lesson_payload,
      context: { title: topic.title, altitude: topic.lesson_altitude },
      ...(rejected.length ? { rejected } : {}),
      ...(taken ? { taken: { name: taken.name, explanation: taken.explanation } } : {}),
    });
    await recordCost(deps.db, {
      jobId: deps.jobId ?? null,
      ideaCycleId: deps.ideaCycleId ?? null,
      mode: deps.mode,
      vendor: 'anthropic',
      component: 'analogy_writer',
      inputTokens: Number(response.usage.input_tokens ?? 0),
      outputTokens: Number(response.usage.output_tokens ?? 0),
      cacheReadTokens: Number(response.usage.cache_read_input_tokens ?? 0),
      cacheWriteTokens: Number(response.usage.cache_creation_input_tokens ?? 0),
      usd: ideaUsd(response),
    });
    candidate = response.candidate;
  } catch (error) {
    return { analogy: null, gates: null, misses: [`the writer's reply could not be used: ${error instanceof Error ? error.message : String(error)}`] };
  }
  if (retiredAnalogies(topic).some((r) => sameAnalogy(r, candidate))) return { analogy: candidate, gates: null, misses: [RETIRED_MISS] };
  const problems = analogyCheckProblems(candidate, term);
  if (problems.length) return { analogy: candidate, gates: null, misses: problems };
  return gateAnalogy(deps, topic, candidate);
}

/**
 * Jev's gates v3 on one candidate that passed the code checks (EX4-192): each row, then the whole with
 * the false rows cut. Exported so the gate can be measured on labelled analogies without a writer call.
 */
export async function gateAnalogy(deps: Pick<AnalogyDeps, 'jev'>, topic: AnalogyTopic, candidate: AnalogyCandidate): Promise<AnalogyTry> {
  const scope = topic.scope ?? topic.title;
  const term = topic.term?.trim() || topic.title;
  const lesson = topic.lesson_payload?.trim() || scope;
  // Rows first, then the whole on what is left (EX4-192): a cut row never weighs on the whole-analogy gates.
  const whole = analogyText(candidate);
  const rowResults = await Promise.all(
    candidate.mapping.map((row) =>
      deps.jev.ask({
        component: 'analogy_row_gate',
        state: { term, lesson, analogy: whole, row: rowLine(row) },
        set: ANALOGY_ROW_GATE,
        questions: ANALOGY_ROW_GATE.questions,
        topicId: topic.id,
      }),
    ),
  );
  const rowP = rowResults.map((r) => noul(r.answers, 'false_part', 'an analogy row'));
  const rows = cutFalseRows(candidate.mapping, rowP);
  const analogy: AnalogyCandidate = { ...candidate, mapping: rows.kept, ...(rows.cut.length ? { cut: rows.cut } : {}) };
  const result = await deps.jev.ask({
    component: 'analogy_gates',
    state: { topic_title: topic.title, topic_scope: scope, term, lesson, analogy: analogyText(analogy) },
    set: ANALOGY_GATES,
    questions: ANALOGY_GATES.questions,
    topicId: topic.id,
  });
  const gates = {} as AnalogyGates;
  for (const key of ANALOGY_GATE_KEYS) gates[key] = noul(result.answers, key, 'an analogy');
  gates.rows = rowP;
  return { analogy, gates, misses: [...gateMisses(gates), ...rows.misses] };
}

/** Jev's swapped-order comparison of two passing candidates (EX3-124). */
async function compare(deps: AnalogyDeps, topic: AnalogyTopic, first: AnalogyCandidate, second: AnalogyCandidate): Promise<AnalogyComparison> {
  // Comparison v2 (2026-11-25): the Lesson rides with the topic; v3 (Teaching 2.0) judges which one teaches it more clearly.
  const lesson = topic.lesson_payload?.trim();
  const subject = `${topic.title} — ${topic.scope ?? topic.title}${lesson ? `\nLesson: ${lesson}` : ''}`;
  const ask = async (a: AnalogyCandidate, b: AnalogyCandidate) => {
    const result = await deps.jev.ask({
      component: 'analogy_compare',
      state: { topic: subject, a: analogyText(a), b: analogyText(b) },
      set: ANALOGY_COMPARE,
      questions: ANALOGY_COMPARE.questions,
      topicId: topic.id,
    });
    return noul(result.answers, 'a_over_b', 'an analogy comparison');
  };
  const [firstOverSecond, secondOverFirst] = await Promise.all([ask(first, second), ask(second, first)]);
  return { first_over_second: firstOverSecond, second_over_first: secondOverFirst, first_score: compareScore(firstOverSecond, secondOverFirst) };
}

/**
 * Hide, write twice, check, gate and pick; a third call when neither passes. Everything is stored on
 * the topic as `jev_notes.analogy`. Nothing passes: `below_bar`, and the caller keeps the topic.
 */
export async function chooseAnalogy(deps: AnalogyDeps, topic: AnalogyTopic): Promise<AnalogyNote> {
  const now = () => (deps.now ?? new Date()).toISOString();
  // The writer's prompt has no examples since v18 (Lucas, 2026-11-28), so none is hidden and no golden match runs.
  const hidden: string[] = [];
  // The second call sees the first's analogy and writes a different situation (Lucas, 2026-11-28), so the pick
  // compares two real choices instead of two copies of the model's first instinct.
  const first = await writeOne(deps, topic, hidden);
  const candidates = [first, await writeOne(deps, topic, hidden, [], first.analogy)];
  const passed = candidates.flatMap((c, i) => (c.misses.length === 0 && c.analogy ? [i as 0 | 1] : []));
  const base = { version: ANALOGY_WRITER_VERSION, golden_hidden: hidden, candidates };

  let note: AnalogyNote;
  if (passed.length === 2) {
    const [a, b] = [candidates[0].analogy!, candidates[1].analogy!];
    if (sameAnalogy(a, b)) {
      note = { ...base, pick: 0, pick_reason: 'same', picked_at: now() };
    } else {
      const comparison = await compare(deps, topic, a, b);
      note = { ...base, comparison, pick: comparison.first_score >= 0.5 ? 0 : 1, pick_reason: 'compared', picked_at: now() };
    }
  } else if (passed.length === 1) {
    note = { ...base, pick: passed[0], pick_reason: 'only_pass' as AnalogyPickReason, picked_at: now() };
  } else {
    // The third call is told what failed and why (EX4-192), so it writes past those faults.
    const rejected = candidates.flatMap((c) => (c.analogy ? [{ name: c.analogy.name, misses: [...c.misses, ...(c.analogy.cut ?? []).map(cutRowMiss)] }] : []));
    const third = await writeOne(deps, topic, hidden, rejected);
    note =
      third.misses.length === 0 && third.analogy
        ? { ...base, third, pick: 2, pick_reason: 'third', picked_at: now() }
        : { ...base, third, below_bar: true, checked_at: now() };
  }
  await saveNote(deps.db, topic.id, note);
  return note;
}

/**
 * The idea cycle's version: a failure is recorded on the topic and never stops the cycle
 * (EX3-30); the render runs the pass again.
 */
export async function chooseAnalogySafely(deps: AnalogyDeps, topic: AnalogyTopic): Promise<AnalogyNote> {
  try {
    return await chooseAnalogy(deps, topic);
  } catch (error) {
    const note: AnalogyNote = {
      version: ANALOGY_WRITER_VERSION,
      error: error instanceof Error ? error.message : String(error),
      failed_at: (deps.now ?? new Date()).toISOString(),
    };
    await saveNote(deps.db, topic.id, note);
    return note;
  }
}
