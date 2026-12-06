// Held-out round (Lucas, 2026-12-01): 10 topics never used in the lab (topics-heldout2.json, from the local pool).
// writerV7System writes 5 per topic, Jev's gates score them (only real_names / first_row_false remove), CHOOSER_V7
// picks. Output: results-heldout-r7/<term>.json in the rating page's format.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/heldout7.ts [--cap 1.5]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyCheckProblems, analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { CHOOSER_V7, RANK_SCHEMA, WRITER_V6_SCHEMA, writerV7System } from './prompts';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'results-heldout-r7');
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 1.5;
const REMOVE = ['real_names', 'first_row_false'];
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };

let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  fs.mkdirSync(OUT, { recursive: true });
  const WRITER = writerV7System();
  const spent = () => usd + jev.usd;
  const call = async (system: string, user: string, schema: object, label: string) => {
    if (spent() > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(system), messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    return structuredJson(m, label) as any;
  };
  const rank = (raw: any, ids: string[]) => {
    const u = [...new Set<string>((Array.isArray(raw?.ranking) ? raw.ranking : []).map((x: unknown) => String(x).trim().toUpperCase().replace(/^CANDIDATE /, '')).filter((x: string) => ids.includes(x)))];
    return [...u, ...ids.filter((x) => !u.includes(x))];
  };
  const borda = (a: string[], b: string[]) => [...a].sort((x, y) => a.indexOf(x) + b.indexOf(x) - (a.indexOf(y) + b.indexOf(y)) || a.indexOf(x) - a.indexOf(y));
  const run = async (t: any) => {
    const f = `${t.term.replace(/\W+/g, '-')}.json`;
    if (fs.existsSync(path.join(OUT, f))) return console.log(`skip ${t.term}`);
    const lines = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
    const topic = { id: null, title: t.title, scope: t.scope, term: t.term, lesson_payload: t.payload, lesson_altitude: t.altitude } as never;
    const w = await call(WRITER, lines, WRITER_V6_SCHEMA, 'writer v7');
    const raw = (w.analogies ?? []).slice(0, 5).flatMap((x: unknown) => { try { return [parseAnalogy(x as never)]; } catch { return []; } });
    const cands = await Promise.all(raw.map(async (c: any, k: number) => {
      const g = await gateAnalogy({ jev } as never, topic, c);
      const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
      const fails = [...['false_cause', 'is_the_system', 'real_names'].filter((x) => (gates[x] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
      return { ...c, id: `C${k + 1}`, writer: 'A', format: analogyCheckProblems(c, t.term), gates: g.gates, truth_fails: fails };
    }));
    const alive = cands.filter((c) => !c.truth_fails.some((k: string) => REMOVE.includes(k)));
    let pick: string | null = alive[0]?.id ?? null;
    let ranking = alive.map((c) => c.id);
    let why: unknown[] = [];
    if (alive.length > 1) {
      const rnd = seeded(`${t.term}|v7`);
      const sh = [...alive];
      for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
      const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
      const ids = L.map((c) => c.letter);
      const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${analogyText(c)}`).join('\n\n');
      const [a, b] = await Promise.all([call(CHOOSER_V7, `${lines}\n\n${block(L)}`, RANK_SCHEMA, 'v7'), call(CHOOSER_V7, `${lines}\n\n${block([...L].reverse())}`, RANK_SCHEMA, 'v7')]);
      ranking = borda(rank(a, ids), rank(b, ids)).map((x) => L[x.charCodeAt(0) - 65].id);
      pick = ranking[0];
      why = [a.why, b.why];
    }
    fs.writeFileSync(path.join(OUT, f), JSON.stringify({ topic: t, candidates: cands, systems: { V7: { pick, ranking, why } } }, null, 1));
    console.log(`${t.term}: ${cands.map((c) => c.name).join('; ')} -> ${cands.find((c) => c.id === pick)?.name}; $${spent().toFixed(2)}`);
  };
  const topics = JSON.parse(fs.readFileSync(path.join(DIR, 'topics-heldout2.json'), 'utf8'));
  for (let k = 0; k < topics.length; k += 5) {
    const res = await Promise.allSettled(topics.slice(k, k + 5).map(run));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  console.log(`total $${spent().toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
