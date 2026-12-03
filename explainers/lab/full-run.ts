// The full lab run (Lucas, 2026-12-01: "use the new system from start to finish (syllabus to script writer)"; "a wide
// array of topics ... weight the beginning of the syllabus a little heavier"). For each topic: syllabus v4 → lesson
// (idea writer v5, theme brief v7) → analogy writer v9 + real-scene writer v2 → checks → best-of-9 picker → the real
// director's plan session (session A) in a production-built workspace, on the lab copies in director-v4/. No render.
// Every stage is cached on disk, so a rerun resumes. Output: full-run/<term>/.
// Usage: ... full-run.ts <theme-v6.txt> [--cap 10] [--only term] [--front] (front half only)
import fs from 'node:fs';
import path from 'node:path';
import { ideaGeneratorUserMessage, ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { DEFAULT_SETTINGS } from '@/lib/explainers/settings';
import { prepareWorkspace, RECIPE_PATH, skeletonWithoutOpener } from '@/lib/explainers/render/workspace';
import { PLAN_PROMPT } from '@/lib/explainers/render/job';
import { loadAgentQuery, runAgentSession } from '@/lib/explainers/render/agent';
import { SpendMeter } from '@/lib/explainers/render/meter';
import { ANALOGY_SCHEMA_V8, SCENE_SCHEMA } from './prompts8';
import { IDEAS_SCHEMA_V5, IDEA_WRITER_V5, SCENE_CHECK_SCHEMA_V2, SCENE_CHECK_V2, SCENE_WRITER_V2, analogyWriterV9, themeBriefV7 } from './prompts11';
import { findV4 } from './syllabus-v4';
import { pickBestOf9 } from './vote';
import { DRIFT_MAX, LESSON_CHECK, SCENE_CHECK, SCRIPT_CHECK, p as driftP } from './drift-checks';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'full-run');
const LAB = path.join(DIR, 'director-v4');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 10);
const RESERVE = 1.3; // held per running session (the first lab session cost $1.16)
let reserved = 0;
// Spread over the new posting order, weighted to its start (posts 2, 8, 29, 53, 83, 109, 143, ~190), one per level
// band, cs about its share.
const TERMS = ['machine learning', 'voice mode', 'temperature', 'PageRank', 'tracking pixel', 'tool use', 'activation function', 'phishing'];
const IDEA_SYS = `${IDEA_WRITER_V5}\n\n<theme_brief>\n${themeBriefV7(fs.readFileSync(process.argv[2], 'utf8').trim())}\n</theme_brief>`;
const ANALOGY_SYS = analogyWriterV9();
const sceneText = (c: any) => `${c.name}\n${c.explanation}\nThe turn: ${c.turn}`;
const k = (t: string) => t.replace(/\W+/g, '-');
const LAB_FILES: [string, string][] = [
  ['story-design.md', '.claude/skills/faceless-explainer/references/story-design.md'],
  ['director-SKILL.md', '.claude/skills/helios-explainer-director/SKILL.md'],
  ['storyboard-skeleton.md', `${RECIPE_PATH}/storyboard-skeleton.md`],
  ['minimums.md', `${RECIPE_PATH}/minimums.md`],
  ['house-style.md', `${RECIPE_PATH}/house-style.md`],
];

let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  const spent = () => usd + jev.usd;
  const over = () => spent() > CAP;
  const call = async (system: string, user: string, schema: object, label: string) => {
    if (over()) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(system), messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    return structuredJson(m, label) as any;
  };
  const cached = async <T>(file: string, make: () => Promise<T>): Promise<T> => {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
    const v = await make();
    fs.writeFileSync(file, JSON.stringify(v, null, 1));
    return v;
  };

  // Front half: lesson, writers, checks, vote.
  const front = async (term: string) => {
    const dir = path.join(OUT, k(term));
    fs.mkdirSync(dir, { recursive: true });
    const assigned = findV4(term);
    if (!assigned) throw new Error(`${term} is not in syllabus v4`);
    // The Lesson, its anti-drift check (drift-checks.ts), and one rewrite when it fails (fail open after that).
    const idea = await cached(path.join(dir, 'lesson.json'), async () => {
      const userMsg = ideaGeneratorUserMessage([assigned as never], [], []);
      const lessonMisses = async (payload: string) => {
        const r = await jev.ask({ component: 'lab_lesson_check', state: { term, text: payload }, set: LESSON_CHECK, questions: LESSON_CHECK.questions, topicId: null } as never);
        const ps = { two_claims: driftP(r.answers, 'two_claims'), other_concept: driftP(r.answers, 'other_concept'), unknown_ground: driftP(r.answers, 'unknown_ground') };
        return { ps, misses: Object.entries(ps).filter(([, v]) => v >= DRIFT_MAX).map(([key]) => key) };
      };
      const first = (await call(IDEA_SYS, userMsg, IDEAS_SCHEMA_V5, 'idea v5')).ideas[0];
      const check1 = await lessonMisses(first.payload);
      if (!check1.misses.length) return { assigned, ...first, lesson_check: [check1] };
      const why = { two_claims: 'it joins a second idea on to the one it teaches', other_concept: "part of it rests on another concept's workings", unknown_ground: 'part of it relies on something a first-time viewer may not know without saying it in plain words' } as Record<string, string>;
      // Up to two rewrites (2026-12-01); never blocks: the best try goes on (fewest misses, then the lowest worst score).
      const tries = [{ idea: first, check: check1 }];
      const worst = (t: { check: { ps: Record<string, number>; misses: string[] } }) => [t.check.misses.length, Math.max(...Object.values(t.check.ps))];
      while (tries.length < 3 && tries[tries.length - 1].check.misses.length) {
        const last = tries[tries.length - 1];
        const next = (await call(IDEA_SYS, `${userMsg}\n\nA check found that this payload breaks the payload rule (${last.check.misses.map((m) => why[m]).join('; ')}):\n${last.idea.payload}\nWrite the idea again with a payload that meets every rule.`, IDEAS_SCHEMA_V5, 'idea v5 rewrite')).ideas[0];
        tries.push({ idea: next, check: await lessonMisses(next.payload) });
      }
      const best = [...tries].sort((a, b) => worst(a)[0] - worst(b)[0] || worst(a)[1] - worst(b)[1])[0];
      return { assigned, ...best.idea, lesson_check: tries.map((t) => t.check), first_payload: first.payload, tried_payloads: tries.map((t) => t.idea.payload) };
    });
    const lines = `Concept: ${term}\nCovers: ${idea.topic_scope}\nLesson: ${idea.payload}\nTitle: ${idea.topic_title}`;
    const cands = await cached(path.join(dir, 'candidates.json'), async () => {
      const topic = { id: null, title: idea.topic_title, scope: idea.topic_scope, term, lesson_payload: idea.payload, lesson_altitude: null, lesson_map: idea.map_position } as never;
      const [aw, sw] = await Promise.all([call(ANALOGY_SYS, lines, ANALOGY_SCHEMA_V8, 'analogy v9'), call(SCENE_WRITER_V2, lines, SCENE_SCHEMA, 'scene v2')]);
      const analogies = (aw.analogies ?? []).slice(0, 3).flatMap((a: unknown) => { try { return [parseAnalogy(a as never)]; } catch { return []; } });
      const scenes = (sw.scenes ?? []).slice(0, 3).filter((s: any) => s?.name && s?.explanation);
      const A = await Promise.all(analogies.map(async (c: any, i: number) => {
        const g = await gateAnalogy({ jev } as never, topic, c);
        const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
        const firstRowFalse = (gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX;
        return { ...c, id: `A${i + 1}`, kind: 'analogy', gates: g.gates, truth_fails: firstRowFalse ? ['first_row_false'] : [], alive: !firstRowFalse };
      }));
      const S = await Promise.all(scenes.map(async (s: any, i: number) => {
        const ck = await call(SCENE_CHECK_V2, `Concept: ${term}\nLesson: ${idea.payload}\n\nScene:\n${sceneText(s)}`, SCENE_CHECK_SCHEMA_V2, 'scene check v2');
        const fails = [...(ck.concept_at_work ? [] : ['not_the_concept']), ...(ck.true_as_shown ? [] : ['untrue']), ...(ck.real_names ? ['real_names'] : []), ...(ck.dated_fact ? ['dated_fact'] : [])];
        return { name: s.name, explanation: s.explanation, turn: s.turn, id: `S${i + 1}`, kind: 'scene', check: ck, truth_fails: fails, alive: fails.length === 0 };
      }));
      // Anti-drift on every candidate, analogy or real scene (STANDS_ALONE). Fail open: when it would remove them all, none goes.
      const all = [...A, ...S];
      const drift = await Promise.all(all.map(async (c: any) => {
        const scene = c.kind === 'scene' ? sceneText(c) : analogyText(c);
        const r = await jev.ask({ component: 'lab_scene_known_ground', state: { term, text: scene, lesson: idea.payload }, set: SCENE_CHECK, questions: SCENE_CHECK.questions, topicId: null } as never);
        return { other_concept: driftP(r.answers, 'other_concept'), unstated_fact: driftP(r.answers, 'unstated_fact'), unknown_ground: driftP(r.answers, 'unknown_ground') };
      }));
      const fails = drift.map((d) => Object.entries(d).filter(([, v]) => v >= DRIFT_MAX).map(([key]) => key));
      const wouldRemain = all.filter((c: any, i) => c.alive && !fails[i].length).length;
      return all.map((c: any, i) => ({ ...c, drift: drift[i], ...(wouldRemain && fails[i].length ? { truth_fails: [...c.truth_fails, ...fails[i]], alive: false } : {}) }));
    });
    const vote = await cached(path.join(dir, 'vote.json'), async () => {
      const v = await pickBestOf9(client, term, lines, cands.filter((c: any) => c.alive), over);
      usd += v.usd;
      return v;
    });
    const pick = cands.find((c: any) => c.id === vote.pick);
    console.log(`${term}: Lesson ok; ${cands.filter((c: any) => c.alive).length}/${cands.length} alive; pick ${pick?.kind} "${pick?.name}" (${(vote.pick ? vote.votes[vote.pick] : 0) ?? 0}/${vote.runs}); $${spent().toFixed(2)}`);
    return { dir, idea, pick };
  };

  // The brief: production's, with the lab's scene section and lesson frame.
  const brief = (idea: any, pick: any, base: string) => {
    let b = base.replace(`Learning objective: ${idea.topic_scope}`, `What the reel covers: ${idea.topic_scope}`);
    const frame = `## Lesson frame\nLesson: ${idea.payload}\nBest real example: ${idea.map_position}\n\n## Term`;
    b = b.replace('## Term', frame);
    const i = b.indexOf('## Analogy'); const j = b.indexOf('\n## ', i + 3);
    const head = 'Stage the anchor scene from it; never swap in another.';
    const scene = pick.kind === 'scene'
      ? `## Scene\n\nKind: real scene (the picker chose it from both writers' candidates). ${head}\n\nName: ${pick.name}\n\n${pick.explanation}\n\nThe turn: ${pick.turn}\n`
      : `## Scene\n\nKind: analogy (the picker chose it from both writers' candidates). ${head}\n\n${b.slice(i, j).split('\n').slice(3).join('\n').trim()}\n`;
    return `${b.slice(0, i)}${scene}${b.slice(j)}`;
  };

  // Back half: the director's plan session.
  const script = async (term: string, f: { dir: string; idea: any; pick: any }) => {
    const done = path.join(f.dir, 'SCRIPT.md');
    if (fs.existsSync(done)) return console.log(`${term}: script already written`);
    if (spent() + reserved + RESERVE > CAP) return console.log(`${term}: skipped, the cap $${CAP} leaves no room for a session`);
    reserved += RESERVE;
    const { idea, pick } = f;
    const topicRow = { id: `lab-${k(term)}`, title: idea.topic_title, scope: idea.topic_scope, term, source_url: null, source_text: null, jev_notes: null, lesson_payload: null, lesson_altitude: null, lesson_map: null } as never;
    const ws = prepareWorkspace({ jobsRoot: path.join(OUT, 'jobs'), jobId: k(term), topic: topicRow, sourceText: null, analogy: pick.kind === 'analogy' ? pick : null, openerVoice: DEFAULT_SETTINGS.opener_voice, openerOn: DEFAULT_SETTINGS.opener_on });
    const bf = path.join(ws.projectDir, 'BRIEF.md');
    fs.writeFileSync(bf, brief(idea, pick, fs.readFileSync(bf, 'utf8')));
    for (const [from, to] of LAB_FILES) {
      let text = fs.readFileSync(path.join(LAB, from), 'utf8');
      if (from === 'storyboard-skeleton.md' && DEFAULT_SETTINGS.opener_on === false) text = skeletonWithoutOpener(text);
      fs.writeFileSync(path.join(ws.projectDir, to), text);
    }
    const transcript: string[] = [];
    const r = await runAgentSession({
      query: await loadAgentQuery(), prompt: PLAN_PROMPT, projectDir: ws.projectDir, homeDir: ws.homeDir, tmpDir: ws.tmpDir,
      model: DEFAULT_SETTINGS.director_model, frameWorkerModel: DEFAULT_SETTINGS.frame_worker_model,
      meter: new SpendMeter(2),
      secrets: { anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '', heygenApiKey: '', voiceId: 'lab' },
      log: (e) => transcript.push(JSON.stringify(e)),
    });
    usd += r.totalCostUsd;
    reserved -= RESERVE;
    for (const name of ['BRIEF.md', 'STORYBOARD.md', 'SCRIPT.md', '.hyperframes/answer-key.json']) {
      const src = path.join(ws.projectDir, name);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(f.dir, path.basename(name)));
    }
    fs.writeFileSync(path.join(f.dir, 'session.json'), JSON.stringify({ usd: r.totalCostUsd, subtype: r.subtype, isError: r.isError, capped: r.capped, denials: r.denials, errors: r.errors, lastText: r.lastText }, null, 1));
    fs.writeFileSync(path.join(f.dir, 'transcript.jsonl'), transcript.join('\n'));
    // Known ground on the script (Lucas, 2026-12-01). The lab records it; in production a fail becomes an understanding
    // finding that gets the existing fix pass.
    if (fs.existsSync(done)) {
      const text = fs.readFileSync(done, 'utf8').split('\n').filter((l) => /^ {4}\S/.test(l)).map((l) => l.trim()).join('\n');
      const ck = await jev.ask({ component: 'lab_script_check', state: { term, text, lesson: idea.payload }, set: SCRIPT_CHECK, questions: SCRIPT_CHECK.questions, topicId: null } as never);
      const ps = { other_concept: driftP(ck.answers, 'other_concept'), unknown_ground: driftP(ck.answers, 'unknown_ground') };
      const misses = Object.entries(ps).filter(([, v]) => v >= DRIFT_MAX).map(([q]) => q);
      fs.writeFileSync(path.join(f.dir, 'script-check.json'), JSON.stringify({ ps, misses }, null, 1));
      console.log(`${term}: script check ${JSON.stringify(ps)}${misses.length ? ` FAIL ${misses.join(', ')}` : ''}`);
    }
    console.log(`${term}: script ${fs.existsSync(done) ? 'written' : 'MISSING'} (${r.subtype}${r.isError ? ', error' : ''}); session $${r.totalCostUsd.toFixed(2)}; total $${spent().toFixed(2)}`);
  };

  const terms = arg('--only') ? [arg('--only')!] : TERMS;
  const fronts = new Map<string, any>();
  for (let i = 0; i < terms.length; i += 4) {
    const res = await Promise.allSettled(terms.slice(i, i + 4).map(async (t) => fronts.set(t, await front(t))));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  console.log(`front half done: $${spent().toFixed(2)}`);
  if (!process.argv.includes('--front')) {
    const ready = terms.filter((t) => fronts.has(t));
    for (let i = 0; i < ready.length; i += 4) {
      const res = await Promise.allSettled(ready.slice(i, i + 4).map((t) => script(t, fronts.get(t))));
      for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 400));
    }
  }
  console.log(`total $${spent().toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
