// The idea phase's front half in production (promoted 2026-12-02 from explainers/lab/full-run.ts, whose renders Lucas
// approved): a Lesson from the idea writer v5 on theme brief v7 with the Jev lesson check (up to two rewrites, never
// blocks, best try wins); the analogy writer v9 and the real-scene writer v2 in parallel (3 each at most); the analogy
// gate (only a false FIRST row kills an analogy) and the scene check v2; the scene known-ground drift check on every
// candidate (fail open when it would remove them all); the best-of-9 picker on the alive candidates. The pick is stored
// where render-lab.ts stored it: jev_notes.analogy, candidates[0], pick 0. The lab's script known-ground check is not
// part of production (the approved renders did not use it). Prompts and thresholds live verbatim in this folder.
import { analogyText, gateAnalogy, ANALOGY_GATE_MAX, type AnalogyTopic } from '@/lib/explainers/ideas/analogy';
import { ANALOGY_WRITER_VERSION, ideaGeneratorUserMessage, parseAnalogy, type AssignedTopic } from '@/lib/explainers/ideas/generator';
import type { ExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { DRIFT_MAX, LESSON_CHECK, SCENE_CHECK, p as driftP } from './drift-checks';
import { ANALOGY_SCHEMA_V8, PICK_SCHEMA, PICKER_V8, SCENE_SCHEMA } from './prompts8';
import { IDEAS_SCHEMA_V5, IDEA_WRITER_V5, SCENE_CHECK_SCHEMA_V2, SCENE_CHECK_V2, SCENE_WRITER_V2, analogyWriterV9, themeBriefV7 } from './prompts11';

/** Every front-half Messages call ran on this model in the lab. */
export const FRONT_MODEL = 'claude-opus-5-5';
export const FRONT_VERSION = 'front-v1-2026-12-01';

/** One structured Messages call (cached system prefix, json_schema output); the caller prices and logs it. */
export type StructuredCall = (request: { system: string; user: string; schema: object; label: string; component: string }) => Promise<any>;
export type FrontDeps = { call: StructuredCall; jev: ExplainersJevRunner };

export type Lesson = { topic_title: string; topic_scope: string; term: string; bucket: string; payload: string; map_position: string };
export type LessonCheck = { ps: Record<string, number>; misses: string[] };
export type LessonResult = Lesson & { lesson_check: LessonCheck[]; first_payload?: string; tried_payloads?: string[] };

/** The idea writer's system prompt: v5 with theme brief v7 made from the stored v6 brief (throws if the brief is not v6). */
export function ideaSystemV5(themeBriefV6: string): string {
  return `${IDEA_WRITER_V5}\n\n<theme_brief>\n${themeBriefV7(themeBriefV6.trim())}\n</theme_brief>`;
}

const WHY: Record<string, string> = { two_claims: 'it joins a second idea on to the one it teaches', other_concept: "part of it rests on another concept's workings", unknown_ground: 'part of it relies on something a first-time viewer may not know without saying it in plain words' };

/** The Lesson for one assigned syllabus topic; its term is always the assigned one. */
export async function writeLesson(deps: FrontDeps, assigned: AssignedTopic, ideaSystem: string): Promise<LessonResult> {
  const term = assigned.term;
  const userMsg = ideaGeneratorUserMessage([assigned], [], []);
  const lessonMisses = async (payload: string): Promise<LessonCheck> => {
    const r = await deps.jev.ask({ component: 'lesson_check', state: { term, text: payload }, set: LESSON_CHECK, questions: LESSON_CHECK.questions, topicId: null });
    const ps = { two_claims: driftP(r.answers, 'two_claims'), other_concept: driftP(r.answers, 'other_concept'), unknown_ground: driftP(r.answers, 'unknown_ground') };
    return { ps, misses: Object.entries(ps).filter(([, v]) => v >= DRIFT_MAX).map(([key]) => key) };
  };
  const one = async (user: string, label: string): Promise<Lesson> => {
    const idea = (await deps.call({ system: ideaSystem, user, schema: IDEAS_SCHEMA_V5, label, component: 'idea_writer_v5' }))?.ideas?.[0];
    if (!idea?.payload || !idea?.topic_title) throw new Error(`${label}: no idea returned for ${term}`);
    return { ...idea, term };
  };
  const first = await one(userMsg, 'idea v5');
  const check1 = await lessonMisses(first.payload);
  if (!check1.misses.length) return { ...first, lesson_check: [check1] };
  // Up to two rewrites (2026-12-01); never blocks: the best try goes on (fewest misses, then the lowest worst score).
  const tries = [{ idea: first, check: check1 }];
  const worst = (t: { check: LessonCheck }) => [t.check.misses.length, Math.max(...Object.values(t.check.ps))];
  while (tries.length < 3 && tries[tries.length - 1].check.misses.length) {
    const last = tries[tries.length - 1];
    const next = await one(`${userMsg}\n\nA check found that this payload breaks the payload rule (${last.check.misses.map((m) => WHY[m]).join('; ')}):\n${last.idea.payload}\nWrite the idea again with a payload that meets every rule.`, 'idea v5 rewrite');
    tries.push({ idea: next, check: await lessonMisses(next.payload) });
  }
  const best = [...tries].sort((a, b) => worst(a)[0] - worst(b)[0] || worst(a)[1] - worst(b)[1])[0];
  return { ...best.idea, lesson_check: tries.map((t) => t.check), first_payload: first.payload, tried_payloads: tries.map((t) => t.idea.payload) };
}

export type Candidate = Record<string, any> & { id: string; kind: 'analogy' | 'scene'; name: string; truth_fails: string[]; alive: boolean };
export type Vote = { pick: string | null; ranking: string[]; votes: Record<string, number>; mean: Record<string, number>; runs: number };
export type ScenePick = { name: string; explanation: string; turn: string; kind: 'scene' };

const sceneText = (c: { name: string; explanation: string; turn: string }) => `${c.name}\n${c.explanation}\nThe turn: ${c.turn}`;
/** The topic block both writers and the picker see. */
export const topicLines = (t: { term: string; scope: string; payload: string; title: string }) => `Concept: ${t.term}\nCovers: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}`;

/** Both writers, the gate and scene check, and the known-ground drift check on every candidate. */
export async function writeCandidates(deps: FrontDeps, topic: AnalogyTopic & { term: string; lesson_payload: string }, lines: string): Promise<Candidate[]> {
  const term = topic.term;
  const [aw, sw] = await Promise.all([
    deps.call({ system: analogyWriterV9(), user: lines, schema: ANALOGY_SCHEMA_V8, label: 'analogy v9', component: 'analogy_writer_v9' }),
    deps.call({ system: SCENE_WRITER_V2, user: lines, schema: SCENE_SCHEMA, label: 'scene v2', component: 'scene_writer_v2' }),
  ]);
  const analogies = (aw?.analogies ?? []).slice(0, 3).flatMap((a: unknown) => { try { return [parseAnalogy(a as never)]; } catch { return []; } });
  const scenes = (sw?.scenes ?? []).slice(0, 3).filter((s: any) => s?.name && s?.explanation);
  const A: Candidate[] = await Promise.all(analogies.map(async (c: any, i: number) => {
    const g = await gateAnalogy({ jev: deps.jev }, topic, c);
    const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
    const firstRowFalse = (gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX;
    return { ...c, id: `A${i + 1}`, kind: 'analogy' as const, gates: g.gates, truth_fails: firstRowFalse ? ['first_row_false'] : [], alive: !firstRowFalse };
  }));
  const S: Candidate[] = await Promise.all(scenes.map(async (s: any, i: number) => {
    const ck = await deps.call({ system: SCENE_CHECK_V2, user: `Concept: ${term}\nLesson: ${topic.lesson_payload}\n\nScene:\n${sceneText(s)}`, schema: SCENE_CHECK_SCHEMA_V2, label: 'scene check v2', component: 'scene_check_v2' });
    const fails = [...(ck.concept_at_work ? [] : ['not_the_concept']), ...(ck.true_as_shown ? [] : ['untrue']), ...(ck.real_names ? ['real_names'] : []), ...(ck.dated_fact ? ['dated_fact'] : [])];
    return { name: s.name, explanation: s.explanation, turn: s.turn, id: `S${i + 1}`, kind: 'scene' as const, check: ck, truth_fails: fails, alive: fails.length === 0 };
  }));
  // Anti-drift on every candidate, analogy or real scene. Fail open: when it would remove them all, none goes.
  const all = [...A, ...S];
  const drift = await Promise.all(all.map(async (c) => {
    const text = c.kind === 'scene' ? sceneText(c as never) : analogyText(c as never);
    const r = await deps.jev.ask({ component: 'scene_known_ground', state: { term, text, lesson: topic.lesson_payload }, set: SCENE_CHECK, questions: SCENE_CHECK.questions, topicId: topic.id ?? null });
    return { other_concept: driftP(r.answers, 'other_concept'), unstated_fact: driftP(r.answers, 'unstated_fact'), unknown_ground: driftP(r.answers, 'unknown_ground') };
  }));
  const fails = drift.map((d) => Object.entries(d).filter(([, v]) => v >= DRIFT_MAX).map(([key]) => key));
  const wouldRemain = all.filter((c, i) => c.alive && !fails[i].length).length;
  return all.map((c, i) => ({ ...c, drift: drift[i], ...(wouldRemain && fails[i].length ? { truth_fails: [...c.truth_fails, ...fails[i]], alive: false } : {}) }));
}

// The picker: best of 9 (explainers/lab/vote.ts). PICKER_V8 scores the candidates on its own shuffled order each run;
// a run's vote goes to its highest lesson + ease total. Stop as soon as one candidate has 5 votes; runs go out in waves
// of exactly as many as the leader still needs. 9 runs with no one at 5: most votes wins, a tie to the higher mean.
export const BEST_OF = 9;
export const TO_WIN = Math.floor(BEST_OF / 2) + 1;
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
const candText = (c: any) => (c.kind === 'scene' ? sceneText(c) : analogyText(c));

export async function pickBestOf9(call: StructuredCall, term: string, lines: string, alive: Candidate[]): Promise<Vote> {
  if (alive.length < 2) return { pick: alive[0]?.id ?? null, ranking: alive.map((c) => c.id), votes: {}, mean: {}, runs: 0 };
  const votes: Record<string, number> = {}; const sum: Record<string, number> = {};
  let runs = 0;
  const one = async (r: number) => {
    const rnd = seeded(`${term}|vote|${r}`);
    const sh = [...alive];
    for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
    const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
    const out = await call({ system: PICKER_V8, user: `${lines}\n\n${L.map((c) => `Candidate ${c.letter}:\n${candText(c)}`).join('\n\n')}`, schema: PICK_SCHEMA, label: 'vote', component: 'scene_picker' });
    const totals: Record<string, number> = {};
    for (const c of L) { const s = (out.scores ?? []).find((y: any) => String(y.letter).trim().toUpperCase().replace(/^CANDIDATE /, '') === c.letter); totals[c.id] = s ? s.lesson + s.ease : 0; }
    return totals;
  };
  const lead = () => Math.max(0, ...Object.values(votes));
  while (runs < BEST_OF && lead() < TO_WIN) {
    const wave = Math.min(TO_WIN - lead(), BEST_OF - runs);
    const got = await Promise.all(Array.from({ length: wave }, (_, k) => one(runs + k)));
    runs += wave;
    for (const totals of got) {
      const best = Object.keys(totals).sort((a, b) => totals[b] - totals[a])[0];
      votes[best] = (votes[best] ?? 0) + 1;
      for (const [id, v] of Object.entries(totals)) sum[id] = (sum[id] ?? 0) + v;
    }
  }
  const ranking = alive.map((c) => c.id).sort((a, b) => (votes[b] ?? 0) - (votes[a] ?? 0) || (sum[b] ?? 0) - (sum[a] ?? 0));
  return { pick: ranking[0], ranking, votes, mean: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / runs])), runs };
}

/** What the render reads (render-lab.ts): the pick in jev_notes.analogy as candidates[0], pick 0; a scene rides in the same slot, by kind. */
export function pickedNote(pick: Candidate) {
  const picked = pick.kind === 'analogy' ? pick : ({ name: pick.name, explanation: pick.explanation, turn: pick.turn, kind: 'scene' } satisfies ScenePick);
  return { version: ANALOGY_WRITER_VERSION, pick: 0, candidates: [{ analogy: picked, misses: [] as string[] }], front: FRONT_VERSION };
}

/** A compact record of the candidates and the vote (jev_notes.front), for review. */
export function frontRecord(cands: Candidate[], vote: Vote) {
  return {
    version: FRONT_VERSION,
    candidates: cands.map((c) => ({ id: c.id, kind: c.kind, name: c.name, alive: c.alive, truth_fails: c.truth_fails, drift: c.drift })),
    vote,
  };
}

/** Candidates, checks and the vote for a topic with a Lesson. Returns the jev_notes patch: `front` always, `analogy` when something was picked. */
export async function pickScene(deps: FrontDeps, topic: AnalogyTopic & { term: string; lesson_payload: string }): Promise<{ notes: Record<string, unknown>; pick: Candidate | null; candidates: Candidate[] }> {
  const lines = topicLines({ term: topic.term, scope: topic.scope ?? topic.title, payload: topic.lesson_payload, title: topic.title });
  const cands = await writeCandidates(deps, topic, lines);
  const vote = await pickBestOf9(deps.call, topic.term, lines, cands.filter((c) => c.alive));
  const pick = cands.find((c) => c.id === vote.pick) ?? null;
  return { notes: { front: frontRecord(cands, vote), ...(pick ? { analogy: pickedNote(pick) } : {}) }, pick, candidates: cands };
}
