/**
 * The front half in production (lib/explainers/ideas/front/, promoted from explainers/lab/ 2026-12-02): syllabus v4 in
 * posting order v4, the Lesson with its check, both writers, the checks, the best-of-9 pick, what is stored, the brief,
 * and the director files. Offline: the model and Jev are canned stubs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type { EntryType, Questions, SystemOneResult } from '@typesafe-ai/sdk';

import { CURRICULUM, LEVEL_COUNT, nextSyllabusTopics } from '@/lib/explainers/ideas/curriculum';
import { addAndEvaluateTopics, refillIdeaPoolNow } from '@/lib/explainers/ideas/cycle';
import { topicAnalogy, topicScene } from '@/lib/explainers/ideas/analogy';
import { ANALOGY_WRITER_VERSION, type IdeaModel, type StructuredRequest } from '@/lib/explainers/ideas/generator';
import { FRONT_MODEL, ideaSystemV5, pickBestOf9, pickScene, writeLesson, type Candidate, type StructuredCall } from '@/lib/explainers/ideas/front/front-half';
import { CUTS, GROWN, SYLLABUS_V4, findV4 } from '@/lib/explainers/ideas/front/syllabus-v4';
import type { ExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { briefMarkdown, frontBrief } from '@/lib/explainers/render/workspace';
import { loadSettings, saveSetting } from '@/lib/explainers/settings';
import { evaluateTopic } from '@/lib/explainers/ideas/evaluate';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { addTopics, getTopic } from '@/lib/explainers/repository';
import { failedGates } from '@/lib/explainers/scoring';
import type { JevTransport } from '@/lib/reels/jev/runner';

import { scratchExplainersDb } from './explainers-pglite';
import { fakeTotalLedger } from './helpers/refill-total-fake';

// ── Stubs ───────────────────────────────────────────────────────────────────

type NoulFor = (component: string, key: string, state: Record<string, unknown>) => number;
const runner = (noulFor: NoulFor = () => 0.1): ExplainersJevRunner & { asked: string[] } => {
  const asked: string[] = [];
  return {
    asked,
    callCount: 0,
    usd: 0,
    async ask(request) {
      asked.push(request.component);
      const answers: Record<string, unknown> = {};
      for (const key of Object.keys(request.questions)) answers[key] = { type: 'noul', noul: noulFor(request.component, key, request.state as Record<string, unknown>) };
      return { model: 'jev-stub', answers, usage: { input_tokens: 1, output_tokens: 0 } } as never;
    },
  };
};

const analogy = (name: string) => ({ name, explanation: `${name} works like the concept.`, mapping: [{ analogy: `${name} turn`, concept: 'the turn' }, { analogy: `${name} part`, concept: 'a part' }], breaks: '' });
const scene = (name: string) => ({ name, explanation: `${name} is the concept at work in your day.`, turn: `${name} turns.` });

type Replies = { idea?: (n: number) => unknown; analogies?: unknown[]; scenes?: unknown[]; sceneCheck?: (user: string) => unknown; winner?: string };
const caller = (r: Replies = {}): StructuredCall & { calls: string[] } => {
  const calls: string[] = [];
  let ideas = 0;
  const fn = (async ({ user, component }: { user: string; component: string }) => {
    calls.push(component);
    switch (component) {
      case 'idea_writer_v5':
        return r.idea ? r.idea(ideas++) : { ideas: [{ topic_title: 'Why X?', topic_scope: 'What X is.', term: 'whatever', bucket: 'b', payload: `Lesson ${ideas++}.`, map_position: 'Your phone.' }] };
      case 'analogy_writer_v9':
        return { analogies: r.analogies ?? [analogy('Library'), analogy('Kitchen')] };
      case 'scene_writer_v2':
        return { scenes: r.scenes ?? [scene('Phone unlock'), scene('Map reroute')] };
      case 'scene_check_v2':
        return r.sceneCheck ? r.sceneCheck(user) : { concept_at_work: true, true_as_shown: true, real_names: false, dated_fact: false };
      case 'scene_picker': {
        const blocks = user.split(/\nCandidate ([A-Z]):\n/).slice(1);
        const scores = [];
        for (let i = 0; i < blocks.length; i += 2) scores.push({ letter: blocks[i], lesson: blocks[i + 1]!.startsWith(r.winner ?? 'Phone unlock') ? 9 : 4, ease: 5 });
        return { scores, why: 'stub' };
      }
      default:
        throw new Error(`unexpected ${component}`);
    }
  }) as unknown as StructuredCall & { calls: string[] };
  fn.calls = calls;
  return fn;
};

const TOPIC = { id: 't1', title: 'Why X?', scope: 'What X is.', term: 'temperature', lesson_payload: 'The one idea.' };

// ── Syllabus v4 and posting order v4 ────────────────────────────────────────

test('syllabus v4 is the live curriculum: tonight takes the first untaken topics in posting order v4', () => {
  const all = SYLLABUS_V4.flatMap((l) => l.units.flatMap((u) => u.topics.map((t) => t.term)));
  assert.equal(CURRICULUM.length, all.length);
  assert.equal(LEVEL_COUNT, SYLLABUS_V4.length);
  for (const t of CURRICULUM) assert.ok(findV4(t.term), `${t.term} is a v4 topic`);
  for (const cut of CUTS) assert.equal(CURRICULUM.some((t) => t.term === cut), false, `${cut} is cut`);
  for (const grown of GROWN) assert.ok(CURRICULUM.some((t) => t.term === grown), `${grown} is in`);
  const next = nextSyllabusTopics([], 3).topics.map((t) => t.term);
  assert.deepEqual(next, CURRICULUM.slice(0, 3).map((t) => t.term));
  // a made reel takes its term; the next one moves up
  const after = nextSyllabusTopics([{ term: next[0]!, status: 'rendered' }], 3).topics.map((t) => t.term);
  assert.deepEqual(after, CURRICULUM.slice(1, 4).map((t) => t.term));
});

// ── The Lesson ──────────────────────────────────────────────────────────────

const ASSIGNED = CURRICULUM[0]!;

test('the Lesson: one call when the check passes; the term is always the assigned one', async () => {
  const call = caller();
  const jev = runner();
  const lesson = await writeLesson({ call, jev }, ASSIGNED, 'SYSTEM');
  assert.deepEqual(call.calls, ['idea_writer_v5']);
  assert.equal(lesson.term, ASSIGNED.term);
  assert.equal(lesson.lesson_check.length, 1);
  assert.deepEqual(jev.asked, ['lesson_check']);
});

test('the Lesson: a failed check gets a rewrite; two failures never block, the best try goes on', async () => {
  // first try misses two_claims, the rewrite passes
  let call = caller();
  let n = 0;
  let lesson = await writeLesson({ call, jev: runner((_c, key) => (key === 'two_claims' && n++ === 0 ? 0.9 : 0.1)) }, ASSIGNED, 'SYSTEM');
  assert.equal(call.calls.length, 2);
  assert.equal(lesson.payload, 'Lesson 1.');
  // every try fails: three tries, the one with the fewest misses (the second: one miss) goes on
  call = caller();
  const misses = [[0.9, 0.9], [0.9, 0.1], [0.9, 0.9]];
  let k = -1;
  lesson = await writeLesson({ call, jev: runner((_c, key) => { if (key === 'two_claims') k++; return key === 'two_claims' ? misses[k]![0]! : key === 'other_concept' ? misses[k]![1]! : 0.1; }) }, ASSIGNED, 'SYSTEM');
  assert.equal(call.calls.length, 3);
  assert.equal(lesson.payload, 'Lesson 1.');
  assert.equal(lesson.lesson_check.length, 3);
});

test('theme brief v7 is made from the v6 brief; any other brief fails loudly', () => {
  assert.throws(() => ideaSystemV5('not the v6 brief'), /theme brief v7/);
});

// ── Candidates, checks and the pick ─────────────────────────────────────────

test('a scene pick: stored in the analogy slot as candidates[0], pick 0, kind scene; the render reads it as a scene', async () => {
  const call = caller({ winner: 'Phone unlock' });
  const { notes, pick } = await pickScene({ call, jev: runner() }, TOPIC);
  assert.equal(pick?.kind, 'scene');
  const note = notes.analogy as any;
  assert.equal(note.version, ANALOGY_WRITER_VERSION);
  assert.equal(note.pick, 0);
  assert.deepEqual(note.candidates[0].analogy, { name: 'Phone unlock', explanation: 'Phone unlock is the concept at work in your day.', turn: 'Phone unlock turns.', kind: 'scene' });
  assert.equal((notes.front as any).candidates.length, 4);
  assert.equal(call.calls.filter((c) => c === 'scene_picker').length, 5, 'a clear winner costs 5 votes');
  const jev_notes = notes as never;
  assert.deepEqual(topicScene({ jev_notes }), note.candidates[0].analogy);
  assert.equal(topicAnalogy({ jev_notes }), null);
});

test('an analogy pick: the whole candidate is stored; the render reads it as the analogy', async () => {
  const { notes, pick } = await pickScene({ call: caller({ winner: 'Library' }), jev: runner() }, TOPIC);
  assert.equal(pick?.kind, 'analogy');
  const jev_notes = notes as never;
  assert.equal(topicAnalogy({ jev_notes })?.name, 'Library');
  assert.equal(topicAnalogy({ jev_notes })?.mapping.length, 2);
  assert.equal(topicScene({ jev_notes }), null);
});

test('only a false first row kills an analogy; a failed scene check kills a scene', async () => {
  const jev = runner((component, key, state) => (component === 'analogy_row_gate' && key === 'false_part' && String(state.row).startsWith('Library turn') ? 0.9 : 0.1));
  const call = caller({ sceneCheck: (user) => ({ concept_at_work: true, true_as_shown: !user.includes('Map reroute'), real_names: false, dated_fact: false }) });
  const { notes } = await pickScene({ call, jev }, TOPIC);
  const alive = Object.fromEntries((notes.front as any).candidates.map((c: Candidate) => [c.name, c.alive]));
  assert.deepEqual(alive, { Library: false, Kitchen: true, 'Phone unlock': true, 'Map reroute': false });
});

test('known-ground drift removes a drifting candidate, and fails open when it would remove them all', async () => {
  const some = await pickScene({ call: caller(), jev: runner((component, key, state) => (component === 'scene_known_ground' && key === 'unstated_fact' && String(state.text).startsWith('Kitchen') ? 0.9 : 0.1)) }, TOPIC);
  const alive = (notes: Record<string, unknown>) => (notes.front as any).candidates.filter((c: Candidate) => c.alive).map((c: Candidate) => c.name);
  assert.deepEqual(alive(some.notes), ['Library', 'Phone unlock', 'Map reroute']);
  const all = await pickScene({ call: caller(), jev: runner((component, key) => (component === 'scene_known_ground' && key === 'unknown_ground' ? 0.9 : 0.1)) }, TOPIC);
  assert.equal(alive(all.notes).length, 4, 'fail open: none goes');
  assert.ok(all.pick);
});

test('nothing alive: no pick is stored, so the render writes its own analogy (the v20 path)', async () => {
  const call = caller({ analogies: [], sceneCheck: () => ({ concept_at_work: false, true_as_shown: true, real_names: false, dated_fact: false }) });
  const { notes, pick } = await pickScene({ call, jev: runner() }, TOPIC);
  assert.equal(pick, null);
  assert.equal('analogy' in notes, false);
  assert.ok(notes.front);
});

test('the picker: one alive candidate costs no vote; a split vote runs all 9', async () => {
  const one = await pickBestOf9(caller(), 'x', 'lines', [{ id: 'S1', kind: 'scene', name: 'a', explanation: 'e', turn: 't', truth_fails: [], alive: true }]);
  assert.deepEqual([one.pick, one.runs], ['S1', 0]);
  let r = 0;
  const split: StructuredCall = async ({ user }) => {
    const letters = [...user.matchAll(/Candidate ([A-Z]):\n(\w+)/g)].map((m) => ({ letter: m[1], name: m[2] }));
    const fav = ['a', 'b', 'c'][r++ % 3];
    return { scores: letters.map((l) => ({ letter: l.letter, lesson: l.name === fav ? 9 : 1, ease: 1 })), why: '' };
  };
  const three = ['a', 'b', 'c'].map((n, i) => ({ id: `S${i + 1}`, kind: 'scene' as const, name: n, explanation: 'e', turn: 't', truth_fails: [], alive: true }));
  const v = await pickBestOf9(split, 'x', 'lines', three);
  assert.equal(v.runs, 9);
  assert.equal(v.pick, 'S1', 'most votes, then the higher mean');
});

// ── The brief ───────────────────────────────────────────────────────────────

const BRIEF_TOPIC = { title: 'Why X?', scope: 'What X is.', source_url: null, source_text: null, term: 'temperature', lesson_payload: 'The one idea.', lesson_altitude: null, lesson_map: 'Your phone keyboard.' };

test('the brief: Lesson frame, "What the reel covers", and ## Scene in place of ## Analogy (an analogy pick)', () => {
  const pick = analogy('Library');
  const b = frontBrief(briefMarkdown(BRIEF_TOPIC, pick), BRIEF_TOPIC, null);
  assert.ok(b.includes('What the reel covers: What X is.'));
  assert.ok(!b.includes('Learning objective:'));
  assert.ok(b.includes('## Lesson frame\nLesson: The one idea.\nBest real example: Your phone keyboard.\n\n## Term'));
  assert.ok(!b.includes('## Analogy'));
  assert.ok(b.includes("## Scene\n\nKind: analogy (the picker chose it from both writers' candidates). Stage the anchor scene from it; never swap in another.\n\nName: Library\n\nLibrary works like the concept.\n\n| Analogy | Concept |"));
  assert.ok(/the first is the turn\.\n\n## Notes/.test(b));
});

test('the brief: a real scene pick', () => {
  const s = { ...scene('Phone unlock'), kind: 'scene' as const };
  const b = frontBrief(briefMarkdown(BRIEF_TOPIC, null), BRIEF_TOPIC, s);
  assert.ok(b.includes("## Scene\n\nKind: real scene (the picker chose it from both writers' candidates). Stage the anchor scene from it; never swap in another.\n\nName: Phone unlock\n\nPhone unlock is the concept at work in your day.\n\nThe turn: Phone unlock turns.\n\n## Notes"));
  assert.ok(!b.includes('No analogy was picked'));
});

test('the brief: an older topic with no Lesson gets no frame, and keeps one Lesson frame at most', () => {
  const old = { ...BRIEF_TOPIC, lesson_payload: null, lesson_map: null };
  const b = frontBrief(briefMarkdown(old, analogy('Library')), old, null);
  assert.ok(!b.includes('## Lesson frame'));
  assert.ok(b.includes('## Scene'));
});

// ── The director files ──────────────────────────────────────────────────────

test('the director-v4 files are the production files', () => {
  const root = process.cwd();
  const pairs: [string, string][] = [
    ['story-design.md', 'explainers/skill-overrides/faceless-explainer/references/story-design.md'],
    ['director-SKILL.md', 'explainers/director/SKILL.md'],
    ['storyboard-skeleton.md', 'explainers/recipe/storyboard-skeleton.md'],
    ['minimums.md', 'explainers/recipe/minimums.md'],
    ['house-style.md', 'explainers/recipe/house-style.md'],
    ['scene-builder.md', 'explainers/director/scene-builder.md'],
    ['frame-worker.md', 'explainers/skill-overrides/faceless-explainer/sub-agents/frame-worker.md'],
  ];
  for (const [lab, prod] of pairs) {
    assert.equal(fs.readFileSync(path.join(root, prod), 'utf8'), fs.readFileSync(path.join(root, 'explainers/lab/director-v4', lab), 'utf8'), prod);
  }
});

// ── The nightly refill on the front half ────────────────────────────────────

const jevTransport = (): JevTransport => ({
  async systemOne<const Q extends Questions>(state: EntryType, questions: Q) {
    void state;
    const answers: Record<string, unknown> = {};
    for (const [key, q] of Object.entries(questions)) {
      answers[key] = (q as { type?: string }).type === 'noul' ? { type: 'noul', noul: 0.1 } : { type: 'score', score: 4, confidence: 1 };
    }
    return { model: 'jev-stub', answers, usage: { input_tokens: 10, output_tokens: 0 } } as unknown as SystemOneResult<Q>;
  },
});

const frontModel = (failTerm?: string): IdeaModel & { requests: StructuredRequest[] } => {
  const requests: StructuredRequest[] = [];
  const call = caller({ winner: 'Phone unlock' });
  const unused = async () => { throw new Error('the old path is not used'); };
  return {
    requests,
    propose: unused, writeScopes: unused, writeAnalogy: unused, writeGaps: unused, rewritePayload: unused,
    async structured(request) {
      requests.push(request);
      const component = { 'idea v5': 'idea_writer_v5', 'idea v5 rewrite': 'idea_writer_v5', 'analogy v9': 'analogy_writer_v9', 'scene v2': 'scene_writer_v2', 'scene check v2': 'scene_check_v2', vote: 'scene_picker' }[request.label]!;
      const term = /term: "([^"]+)"/.exec(request.user)?.[1];
      if (component === 'idea_writer_v5' && term === failTerm) throw new Error('the model fell over');
      const json = component === 'idea_writer_v5'
        ? { ideas: [{ topic_title: `Idea ${term}`, topic_scope: `What ${term} is.`, term: 'wrong term', bucket: 'b', payload: `Lesson of ${term}.`, map_position: 'Your phone.' }] }
        : await call({ system: request.system, user: request.user, schema: request.schema, label: request.label, component });
      return { json, usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, model: FRONT_MODEL };
    },
  };
};

test('the nightly refill runs the front half: Lesson, pick and checks stored per topic; one topic failing never stops the batch', async () => {
  const { db } = await scratchExplainersDb();
  await saveSetting(db, 'auto_render', true);
  const failTerm = CURRICULUM[1]!.term;
  const model = frontModel(failTerm);
  const result = await refillIdeaPoolNow({ db, ideaModel: model, jevTransport: jevTransport(), totalQuery: fakeTotalLedger().q });
  assert.equal(result.status, 'refilled', 'error' in result ? result.error : '');
  assert.ok(model.requests.every((r) => r.model === FRONT_MODEL));
  const { rows } = await db.query<{ term: string; lesson_payload: string; lesson_altitude: string | null; lesson_map: string; status: string; jev_notes: any; syllabus_rank: number }>(
    `SELECT term, lesson_payload, lesson_altitude, lesson_map, status, jev_notes, syllabus_rank FROM explainers.topics ORDER BY syllabus_rank`,
  );
  assert.equal(rows.length, 9, 'ten assigned, one failed');
  assert.ok(!rows.some((r) => r.term === failTerm));
  const first = rows[0]!;
  assert.equal(first.term, CURRICULUM[0]!.term, 'the assigned term, never the writer\'s');
  assert.equal(first.lesson_payload, `Lesson of ${CURRICULUM[0]!.term}.`);
  assert.equal(first.lesson_altitude, null);
  assert.equal(first.lesson_map, 'Your phone.');
  assert.equal(first.status, 'pool');
  assert.equal(first.jev_notes.analogy.candidates[0].analogy.kind, 'scene');
  assert.equal(first.jev_notes.analogy.pick, 0);
  assert.ok(first.jev_notes.lesson_v5.lesson_check.length >= 1);
  assert.ok(first.jev_notes.front.vote.pick);
  const costs = await db.query<{ component: string }>(`SELECT DISTINCT component FROM explainers.cost_events WHERE vendor = 'anthropic'`);
  const components = costs.rows.map((r) => r.component).sort();
  for (const c of ['idea_writer_v5', 'analogy_writer_v9', 'scene_writer_v2', 'scene_check_v2', 'scene_picker']) assert.ok(components.includes(c), `${c} is in cost_events`);
});

// ── Hand-added ideas on the front half (2026-12-02) ─────────────────────────

const handModel = (failIdea = false) => {
  const m = frontModel(failIdea ? '__all__' : undefined);
  const base = m.structured!.bind(m);
  m.structured = async (request) => {
    if (failIdea && request.label.startsWith('idea v5')) { m.requests.push(request); throw new Error('the model fell over'); }
    return base(request);
  };
  m.writeScopes = async (request) => ({
    scopes: request.titles.map((t) => `Scope of ${t}.`),
    terms: request.titles.map(() => 'scope writer term'),
    frames: request.titles.map(() => ({ bucket: 'b', payload: 'Old frame.', altitude: 'familiar' as const, map_position: 'Old map.' })),
    usage: { input_tokens: 10, output_tokens: 5 },
    model: 'stub',
  }) as never;
  return m;
};

const handAdd = async (term: string, failIdea = false) => {
  const { db } = await scratchExplainersDb();
  const model = handModel(failIdea);
  const [r] = await addAndEvaluateTopics({ db, jevTransport: jevTransport(), ideaModel: model }, [{ title: `My idea about ${term}`, term, origin: 'manual' }]);
  const { rows } = await db.query<{ term: string; title: string; status: string; lesson_payload: string; jev_notes: any }>(`SELECT term, title, status, lesson_payload, jev_notes FROM explainers.topics WHERE id = $1`, [r!.topicId]);
  const costs = await db.query<{ component: string }>(`SELECT DISTINCT component FROM explainers.cost_events`);
  return { row: rows[0]!, model, components: costs.rows.map((c) => c.component) };
};

test('a hand-added syllabus term: its v4 entry, the person\'s term and title, the front half\'s Lesson and pick', async () => {
  const term = CURRICULUM[0]!.term;
  const { row, model, components } = await handAdd(term);
  assert.equal(row.term, term);
  assert.equal(row.title, `My idea about ${term}`);
  assert.equal(row.status, 'pool');
  assert.equal(row.lesson_payload, `Lesson of ${term}.`);
  assert.equal(row.jev_notes.lesson_v5.in_syllabus, true);
  assert.equal(row.jev_notes.analogy.pick, 0);
  assert.ok(row.jev_notes.front.vote.pick);
  const idea = model.requests.find((r) => r.label === 'idea v5')!;
  assert.ok(idea.user.includes(`Unit: ${findV4(term)!.unitName}.`));
  assert.ok(model.requests.every((r) => r.model === FRONT_MODEL));
  for (const c of ['scope_writer', 'idea_writer_v5', 'analogy_writer_v9', 'scene_writer_v2', 'scene_picker']) assert.ok(components.includes(c), c);
});

test('a hand-added term off the syllabus: an assignment from what the person entered, the term kept', async () => {
  const { row, model } = await handAdd('quantum toaster');
  assert.equal(row.term, 'quantum toaster');
  assert.equal(row.jev_notes.lesson_v5.in_syllabus, false);
  const idea = model.requests.find((r) => r.label === 'idea v5')!;
  assert.ok(idea.user.includes('term: "quantum toaster"'));
  assert.ok(idea.user.includes('My idea about quantum toaster'));
  assert.equal(row.jev_notes.analogy.pick, 0);
});

test('a hand-added idea whose front half fails: the entry stays in the pool with the error recorded', async () => {
  const { row } = await handAdd('quantum toaster', true);
  assert.equal(row.term, 'quantum toaster');
  assert.equal(row.status, 'pool');
  assert.match(row.jev_notes.analogy.error, /fell over/);
  assert.equal(row.jev_notes.front, undefined);
});

// ── No score gate on front-half topics (2026-12-02); dedupe stays ───────────

test('a low-scoring front-half topic still enters the pool; a duplicate of a recent render is still rejected', async () => {
  const { db } = await scratchExplainersDb();
  const settings = await loadSettings(db);
  const low: JevTransport = {
    async systemOne<const Q extends Questions>(state: EntryType, questions: Q) {
      void state;
      const answers: Record<string, unknown> = {};
      for (const [key, q] of Object.entries(questions)) answers[key] = (q as { type?: string }).type === 'noul' ? { type: 'noul', noul: 0.1 } : { type: 'score', score: 1, confidence: 1 };
      return { model: 'jev-stub', answers, usage: { input_tokens: 1, output_tokens: 0 } } as unknown as SystemOneResult<Q>;
    },
  };
  const jev = new RecordingExplainersJevRunner(low, db, { mode: settings.mode });
  const fronted: string[] = [];
  const deps = { db, jev, settings, themeBrief: 'brief', front: async (t: { id: string }) => { fronted.push(t.id); } };
  const [lowTopic, old, dup] = await addTopics(db, [
    { title: 'Low one', scope: 'S.', term: 'low term', origin: 'generated', lessonPayload: 'P.' },
    { title: 'Old one', scope: 'S.', term: 'dup term', origin: 'generated', lessonPayload: 'P.' },
    { title: 'Dup one', scope: 'S.', term: 'dup term', origin: 'generated', lessonPayload: 'P.' },
  ]);
  const ev = await evaluateTopic(deps, lowTopic!.id);
  assert.equal(ev.outcome, 'entered_pool');
  assert.ok(failedGates((await getTopic(db, lowTopic!.id)) as never).length > 0, 'it would have failed the gate');
  assert.deepEqual(fronted, [lowTopic!.id]);
  await db.query(`UPDATE explainers.topics SET status = 'rendered', rendered_at = now() WHERE id = $1`, [old!.id]);
  assert.equal((await evaluateTopic(deps, dup!.id)).outcome, 'rejected_history_duplicate');
  // Without the front half the gate still applies.
  const [plain] = await addTopics(db, [{ title: 'Plain', scope: 'S.', term: 'plain term', origin: 'generated', lessonPayload: 'P.' }]);
  assert.equal((await evaluateTopic({ db, jev, settings, themeBrief: 'brief' }, plain!.id)).outcome, 'rejected_gates');
});
