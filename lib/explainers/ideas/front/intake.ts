// The front half for one topic outside the nightly refill (2026-12-02, Lucas: hand-added ideas go through the new
// system too): a topic a person adds, and a render whose topic has no pick. Same prompts, same storage (jev_notes.analogy
// as candidates[0], pick 0; jev_notes.front; jev_notes.lesson_v5), same priced Messages calls in cost_events through
// the structured call (cached system prefix). The refill's own cap does not apply here: these run on a person's click.
import type { ExplainersDb } from '@/lib/explainers/db';
import { ideaUsd, type AssignedTopic, type IdeaModel } from '@/lib/explainers/ideas/generator';
import type { ExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { recordCost } from '@/lib/explainers/repository';
import type { Mode, TopicRow } from '@/lib/explainers/types';
import { FRONT_MODEL, ideaSystemV5, pickScene, writeLesson, type Candidate, type StructuredCall } from './front-half';
import { SYLLABUS_V4 } from './syllabus-v4';

/** A Messages call priced into cost_events like the refill's (no idea cycle; a render's job when there is one). */
export function pricedCall(
  db: ExplainersDb,
  ideaModel: IdeaModel,
  at: { mode: Mode; ideaCycleId?: string | null; jobId?: string | null },
  before?: () => Promise<void>,
): StructuredCall {
  if (!ideaModel.structured) throw new Error('the front half needs the structured idea model');
  return async ({ system, user, schema, label, component }) => {
    if (before) await before();
    const response = await ideaModel.structured!({ model: FRONT_MODEL, system, user, schema, label });
    const usage = response.usage;
    await recordCost(db, {
      ideaCycleId: at.ideaCycleId ?? null,
      jobId: at.jobId ?? null,
      mode: at.mode,
      vendor: 'anthropic',
      component,
      inputTokens: Number(usage.input_tokens ?? 0),
      outputTokens: Number(usage.output_tokens ?? 0),
      cacheReadTokens: Number(usage.cache_read_input_tokens ?? 0),
      cacheWriteTokens: Number(usage.cache_creation_input_tokens ?? 0),
      usd: ideaUsd(response),
    });
    return response.json;
  };
}

/**
 * The Lesson writer's assignment for a person's term: its syllabus v4 entry when the term (or an aka) is there, any
 * case; otherwise one built from what the person entered, so the writer still gets a forced term. The term is always
 * the person's own spelling.
 */
export function assignmentFor(term: string, title: string, scope: string | null): AssignedTopic & { inSyllabus: boolean } {
  const want = term.trim().toLowerCase();
  for (const l of SYLLABUS_V4) for (const u of l.units) for (const t of u.topics) {
    if (t.term.toLowerCase() === want || (t.aka ?? []).some((a) => a.toLowerCase() === want)) {
      return { term: term.trim(), kind: t.kind, level: l.level, levelName: l.name, unitName: u.name, requires: t.requires, inSyllabus: true };
    }
  }
  const about = scope?.trim() ? `${title.trim()} (${scope.trim()})` : title.trim();
  return { term: term.trim(), kind: 'ai', level: 1, levelName: 'Added by a person', unitName: about, requires: [], inSyllabus: false };
}

export async function mergeNotes(db: ExplainersDb, topicId: string, notes: Record<string, unknown>): Promise<void> {
  await db.query(
    `UPDATE explainers.topics SET jev_notes = COALESCE(jev_notes, '{}'::jsonb) || $2::jsonb, updated_at = now() WHERE id = $1`,
    [topicId, JSON.stringify(notes)],
  );
}

/**
 * A v5 Lesson for a topic that has none (no jev_notes.lesson_v5): written for its term, stored on the topic (payload,
 * map, bucket; altitude cleared, as the refill stores it). Title, scope and term stay the person's. Returns the payload.
 */
export async function ensureLessonV5(deps: { db: ExplainersDb; call: StructuredCall; jev: ExplainersJevRunner; themeBrief: string }, topic: TopicRow): Promise<string> {
  const notes = (topic.jev_notes ?? {}) as Record<string, unknown>;
  if (notes.lesson_v5 && topic.lesson_payload) return topic.lesson_payload;
  if (!topic.term) throw new Error(`topic ${topic.id} has no term`);
  const assigned = assignmentFor(topic.term, topic.title, topic.scope);
  const lesson = await writeLesson({ call: deps.call, jev: deps.jev }, assigned, ideaSystemV5(deps.themeBrief));
  await deps.db.query(
    `UPDATE explainers.topics SET lesson_payload = $2, lesson_map = $3, bucket = COALESCE($4, bucket), lesson_altitude = NULL, updated_at = now() WHERE id = $1`,
    [topic.id, lesson.payload, lesson.map_position, lesson.bucket ?? null],
  );
  await mergeNotes(deps.db, topic.id, {
    lesson_v5: { lesson_check: lesson.lesson_check, in_syllabus: assigned.inSyllabus, ...(lesson.tried_payloads ? { tried_payloads: lesson.tried_payloads } : {}) },
  });
  return lesson.payload;
}

/** Lesson (when missing), both writers, the checks and the best-of-9 pick for one topic; the notes are stored. */
export async function frontForTopic(
  deps: { db: ExplainersDb; call: StructuredCall; jev: ExplainersJevRunner; themeBrief: string },
  topic: TopicRow,
): Promise<{ pick: Candidate | null; notes: Record<string, unknown>; candidates: Candidate[] }> {
  const payload = await ensureLessonV5(deps, topic);
  const { notes, pick, candidates } = await pickScene({ call: deps.call, jev: deps.jev }, { ...topic, term: topic.term!, lesson_payload: payload });
  await mergeNotes(deps.db, topic.id, notes);
  return { pick, notes, candidates };
}

/** With nothing alive: the candidate with the fewest failed checks (an analogy on a tie), for a render that fails open. */
export function leastBadCandidate(candidates: readonly Candidate[]): Candidate | null {
  return [...candidates].sort((a, b) => a.truth_fails.length - b.truth_fails.length || (a.kind === b.kind ? 0 : a.kind === 'analogy' ? -1 : 1))[0] ?? null;
}
