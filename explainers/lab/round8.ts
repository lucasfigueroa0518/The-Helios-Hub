// Round 8 (Lucas, 2026-12-01): two routes for beat 4 on the 10 held-out topics. Per topic: a builder-first lesson
// frame, 3 analogies (analogyWriterV8) + 3 real scenes (SCENE_WRITER), checks, and PICKER_V8 (lesson + ease, equal
// weight, two orders averaged) over them plus Lucas's held-out Best/OK cards (P ids). Output: results-r8/<term>.json.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/round8.ts <theme-v6.txt> <ratings dir> [--cap 2.2] [--only term] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { ANALOGY_SCHEMA_V8, FRAME_SCHEMA, FRAME_WRITER, PICK_SCHEMA, PICKER_V8, SCENE_CHECK, SCENE_CHECK_SCHEMA, SCENE_SCHEMA, SCENE_WRITER, analogyWriterV8 } from './prompts8';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, process.argv.includes('--r9') ? 'results-r9' : 'results-r8');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 2.2);
const ONLY = arg('--only');
const DRY = process.argv.includes('--dry');
const [THEME, RATINGS] = process.argv.slice(2);
const REMOVE = ['real_names', 'first_row_false'];
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
const key = (term: string) => term.replace(/\W+/g, '-');

const THEME_V6 = fs.readFileSync(THEME, 'utf8').trim();
const FRAME_SYS = `${FRAME_WRITER}\n\n<theme_brief>\n${THEME_V6}\n</theme_brief>`;
const ANALOGY_SYS = analogyWriterV8();
const sceneText = (c: any) => `${c.name}\n${c.explanation}\nThe turn: ${c.turn}`;
const candText = (c: any) => (c.kind === 'scene' ? sceneText(c) : analogyText(c));

if (DRY) {
  for (const [n, s] of [['frame', FRAME_SYS], ['analogy', ANALOGY_SYS], ['scene', SCENE_WRITER], ['check', SCENE_CHECK], ['picker', PICKER_V8]]) console.log(`${n}: ${s.split(/\s+/).length} words`);
  process.exit(0);
}

let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  fs.mkdirSync(OUT, { recursive: true });
  const spent = () => usd + jev.usd;
  const call = async (system: string, user: string, schema: object, label: string) => {
    if (spent() > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(system), messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    return structuredJson(m, label) as any;
  };
  const run = async (t: any) => {
    const f = `${key(t.term)}.json`;
    if (fs.existsSync(path.join(OUT, f))) return console.log(`skip ${t.term}`);
    // 1. The lesson frame, builder-first.
    const fr = await call(FRAME_SYS, `Title: ${t.title}\nLearning objective: ${t.scope}\nTerm: ${t.term}`, FRAME_SCHEMA, 'frame v2');
    const topicOut = { ...t, old_payload: t.payload, old_altitude: t.altitude, payload: fr.payload, altitude: fr.altitude, map_position: fr.map_position };
    const lines = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${fr.payload}\nTitle: ${t.title}\nAltitude: ${fr.altitude}`;
    const topic = { id: null, title: t.title, scope: t.scope, term: t.term, lesson_payload: fr.payload, lesson_altitude: fr.altitude } as never;
    // 2. Both writers.
    const [aw, sw] = await Promise.all([call(ANALOGY_SYS, lines, ANALOGY_SCHEMA_V8, 'analogy v8'), call(SCENE_WRITER, lines, SCENE_SCHEMA, 'scene v1')]);
    const analogies = (aw.analogies ?? []).slice(0, 3).flatMap((x: unknown) => { try { return [parseAnalogy(x as never)]; } catch { return []; } });
    const scenes = (sw.scenes ?? []).slice(0, 3).filter((s: any) => s?.name && s?.explanation);
    // 3. Checks.
    const A = await Promise.all(analogies.map(async (c: any, k: number) => {
      const g = await gateAnalogy({ jev } as never, topic, c);
      const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
      const fails = [...['false_cause', 'is_the_system', 'real_names'].filter((x) => (gates[x] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
      return { ...c, id: `A${k + 1}`, kind: 'analogy', gates: g.gates, truth_fails: fails, alive: !fails.some((x) => REMOVE.includes(x)) };
    }));
    const S = await Promise.all(scenes.map(async (s: any, k: number) => {
      const ck = await call(SCENE_CHECK, `Concept: ${t.term}\nLesson: ${fr.payload}\n\nScene:\n${sceneText(s)}`, SCENE_CHECK_SCHEMA, 'scene check');
      const fails = [...(ck.concept_at_work ? [] : ['not_the_concept']), ...(ck.true_as_shown ? [] : ['untrue']), ...(ck.real_names ? ['real_names'] : [])];
      return { name: s.name, explanation: s.explanation, turn: s.turn, id: `S${k + 1}`, kind: 'scene', check: ck, truth_fails: fails, alive: fails.length === 0 };
    }));
    // Lucas's held-out Best/OK cards (marked against the old Lesson), as a yardstick.
    const prev: any[] = [];
    const rf = path.join(RATINGS, `${key(t.term)}.json`);
    const old = JSON.parse(fs.readFileSync(path.join(DIR, 'results-heldout-r7', `${key(t.term)}.json`), 'utf8'));
    if (fs.existsSync(rf)) {
      const r = JSON.parse(fs.readFileSync(rf, 'utf8'));
      for (const id of [r.best, ...(r.ok ?? [])].filter(Boolean)) {
        const c = old.candidates.find((x: any) => x.id === id);
        if (c) prev.push({ name: c.name, explanation: c.explanation, mapping: c.mapping, breaks: c.breaks, id: `P${prev.length + 1}`, kind: 'analogy', prev_mark: id === r.best ? 'best' : 'ok', gates: c.gates, truth_fails: c.truth_fails, alive: true });
      }
    }
    const cands = [...A, ...S, ...prev];
    const alive = cands.filter((c) => c.alive);
    // 4. The picker: two orders, scores averaged, total = lesson + ease.
    let pick: string | null = alive[0]?.id ?? null; let ranking = alive.map((c) => c.id); let scores: Record<string, { lesson: number; ease: number }> = {}; let why: unknown[] = [];
    if (alive.length > 1) {
      const rnd = seeded(`${t.term}|r8`);
      const sh = [...alive];
      for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
      const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
      const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${candText(c)}`).join('\n\n');
      const [a, b] = await Promise.all([call(PICKER_V8, `${lines}\n\n${block(L)}`, PICK_SCHEMA, 'pick v8'), call(PICKER_V8, `${lines}\n\n${block([...L].reverse())}`, PICK_SCHEMA, 'pick v8')]);
      for (const c of L) {
        const got = [a, b].map((r) => (r.scores ?? []).find((s: any) => String(s.letter).trim().toUpperCase().replace(/^CANDIDATE /, '') === c.letter)).filter(Boolean);
        scores[c.id] = got.length ? { lesson: got.reduce((s: number, x: any) => s + x.lesson, 0) / got.length, ease: got.reduce((s: number, x: any) => s + x.ease, 0) / got.length } : { lesson: 0, ease: 0 };
      }
      const tot = (id: string) => scores[id].lesson + scores[id].ease;
      ranking = L.map((c) => c.id).sort((x, y) => tot(y) - tot(x));
      pick = ranking[0];
      why = [a.why, b.why];
    }
    fs.writeFileSync(path.join(OUT, f), JSON.stringify({ topic: topicOut, candidates: cands, systems: { R8: { pick, ranking, scores, why } } }, null, 1));
    const n = (id: string | null) => cands.find((c) => c.id === id);
    console.log(`${t.term}: pick ${n(pick)?.kind} "${n(pick)?.name}"${n(pick)?.prev_mark ? ` (your old ${n(pick)?.prev_mark})` : ''}; removed ${cands.filter((c) => !c.alive).length}; $${spent().toFixed(2)}`);
  };
  let topics = JSON.parse(fs.readFileSync(path.join(DIR, 'topics-heldout2.json'), 'utf8'));
  if (ONLY) topics = topics.filter((t: any) => t.term === ONLY);
  for (let k = 0; k < topics.length; k += 5) {
    const res = await Promise.allSettled(topics.slice(k, k + 5).map(run));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  console.log(`total $${spent().toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
