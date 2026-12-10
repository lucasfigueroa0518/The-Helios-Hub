// Round 14 writers (Lucas, 2026-12-01): on the 15 approved lessons (results-lessons-r14), the analogy writer v9 (3)
// and the real-scene writer v2 (up to 3), checks, and PICKER_V8 (lesson + ease, equal, two orders averaged).
// Real names allowed (round 15). Output: results-r14/<term>.json.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/round14.ts [--cap 3] [--only term] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { parseAnalogy, ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { ANALOGY_SCHEMA_V8, PICK_SCHEMA, PICKER_V8, SCENE_SCHEMA } from './prompts8';
import { SCENE_CHECK_SCHEMA_V2, SCENE_CHECK_V2, SCENE_WRITER_V2, analogyWriterV9 } from './prompts11';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const IN = path.join(DIR, 'results-lessons-r14');
const OUT = path.join(DIR, 'results-r14');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 3);
const ONLY = arg('--only');
// The analogy gate's real_names now also flags brands, which are allowed; in the lab only a false first row removes.
const REMOVE = ['first_row_false'];
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
const ANALOGY_SYS = analogyWriterV9();
const sceneText = (c: any) => `${c.name}\n${c.explanation}\nThe turn: ${c.turn}`;
const candText = (c: any) => (c.kind === 'scene' ? sceneText(c) : analogyText(c));

let ideas = fs.readdirSync(IN).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(IN, f), 'utf8')));
if (ONLY) ideas = ideas.filter((x) => x.term === ONLY);
if (process.argv.includes('--dry')) {
  for (const [n, s] of [['analogy', ANALOGY_SYS], ['scene', SCENE_WRITER_V2], ['check', SCENE_CHECK_V2], ['picker', PICKER_V8]]) console.log(`${n}: ${s.split(/\s+/).length} words; Altitude ${(s.match(/Altitude/g) ?? []).length}`);
  console.log(`${ideas.length} topics: ${ideas.map((x) => x.term).join(', ')}`);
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
  const run = async (x: any) => {
    const f = `${x.term.replace(/\W+/g, '-')}.json`;
    if (fs.existsSync(path.join(OUT, f))) return console.log(`skip ${x.term}`);
    const lines = `Concept: ${x.term}\nCovers: ${x.topic_scope}\nLesson: ${x.payload}\nTitle: ${x.topic_title}`;
    const topic = { id: null, title: x.topic_title, scope: x.topic_scope, term: x.term, lesson_payload: x.payload, lesson_altitude: null, lesson_map: x.map_position } as never;
    const [aw, sw] = await Promise.all([call(ANALOGY_SYS, lines, ANALOGY_SCHEMA_V8, 'analogy v9'), call(SCENE_WRITER_V2, lines, SCENE_SCHEMA, 'scene v2')]);
    const analogies = (aw.analogies ?? []).slice(0, 3).flatMap((a: unknown) => { try { return [parseAnalogy(a as never)]; } catch { return []; } });
    const scenes = (sw.scenes ?? []).slice(0, 3).filter((s: any) => s?.name && s?.explanation);
    const A = await Promise.all(analogies.map(async (c: any, k: number) => {
      const g = await gateAnalogy({ jev } as never, topic, c);
      const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
      const fails = [...['false_cause', 'is_the_system', 'real_names'].filter((key) => (gates[key] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
      return { ...c, id: `A${k + 1}`, kind: 'analogy', gates: g.gates, truth_fails: fails, alive: !fails.some((key) => REMOVE.includes(key)) };
    }));
    const S = await Promise.all(scenes.map(async (s: any, k: number) => {
      const ck = await call(SCENE_CHECK_V2, `Concept: ${x.term}\nLesson: ${x.payload}\n\nScene:\n${sceneText(s)}`, SCENE_CHECK_SCHEMA_V2, 'scene check v2');
      const fails = [...(ck.concept_at_work ? [] : ['not_the_concept']), ...(ck.true_as_shown ? [] : ['untrue']), ...(ck.real_names ? ['real_names'] : []), ...(ck.dated_fact ? ['dated_fact'] : [])];
      return { name: s.name, explanation: s.explanation, turn: s.turn, id: `S${k + 1}`, kind: 'scene', check: ck, truth_fails: fails, alive: fails.length === 0 };
    }));
    const cands = [...A, ...S];
    const alive = cands.filter((c) => c.alive);
    let pick: string | null = alive[0]?.id ?? null; let ranking = alive.map((c) => c.id); const scores: Record<string, { lesson: number; ease: number }> = {}; let why: unknown[] = [];
    if (alive.length > 1) {
      const rnd = seeded(`${x.term}|r14`);
      const sh = [...alive];
      for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
      const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
      const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${candText(c)}`).join('\n\n');
      const [a, b] = await Promise.all([call(PICKER_V8, `${lines}\n\n${block(L)}`, PICK_SCHEMA, 'pick v8'), call(PICKER_V8, `${lines}\n\n${block([...L].reverse())}`, PICK_SCHEMA, 'pick v8')]);
      for (const c of L) {
        const got = [a, b].map((r) => (r.scores ?? []).find((s: any) => String(s.letter).trim().toUpperCase().replace(/^CANDIDATE /, '') === c.letter)).filter(Boolean);
        scores[c.id] = got.length ? { lesson: got.reduce((s: number, y: any) => s + y.lesson, 0) / got.length, ease: got.reduce((s: number, y: any) => s + y.ease, 0) / got.length } : { lesson: 0, ease: 0 };
      }
      const tot = (id: string) => scores[id].lesson + scores[id].ease;
      ranking = L.map((c) => c.id).sort((p, q) => tot(q) - tot(p));
      pick = ranking[0];
      why = [a.why, b.why];
    }
    const topicOut = { term: x.term, title: x.topic_title, scope: x.topic_scope, payload: x.payload, map_position: x.map_position };
    fs.writeFileSync(path.join(OUT, f), JSON.stringify({ topic: topicOut, candidates: cands, systems: { R8: { pick, ranking, scores, why } } }, null, 1));
    const n = cands.find((c) => c.id === pick);
    console.log(`${x.term}: pick ${n?.kind} "${n?.name}"; scenes ${S.length}; removed ${cands.filter((c) => !c.alive).length}; $${spent().toFixed(2)}`);
  };
  for (let k = 0; k < ideas.length; k += 5) {
    const res = await Promise.allSettled(ideas.slice(k, k + 5).map(run));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  console.log(`total $${spent().toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
