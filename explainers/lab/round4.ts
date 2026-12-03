// Round 4 (Lucas approved v2, 2026-11-30): writer A allowed to show or touch the real tech when it helps; the truth
// filter no longer removes is_the_system (or false_cause); the R4 chooser is R2 without the same-world line.
// 17 topics: the 12 round 1 topics with a Best + the 5 held-out. NEW = R4 on the new five; OLD = round 2's R2 pick on
// the old writer A five. The page shows every candidate once, near-duplicates merged.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/round4.ts [--cap 2]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyCheckProblems, analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { CHOOSER_R4, RANK_SCHEMA, WRITER_A_SCHEMA, writerAllowRealSystem } from './prompts';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'results-r4');
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 2;
const OPUS = 'claude-opus-5-5';
const REMOVE = ['real_names', 'first_row_false'];
const R1 = ['API', 'HTTP request', 'RAG', 'RLHF', 'diffusion model', 'embedding', 'encryption', 'fine-tuning', 'hallucination', 'multimodal model', 'reasoning model', 'token'];
const HELD = ['gradient descent', 'cache', 'attention', 'deepfake', 'vector database'];
const SOURCES: Record<string, string> = { ...Object.fromEntries(R1.map((t) => [t, 'results-r2'])), ...Object.fromEntries(HELD.map((t) => [t, 'results-heldout-r2'])) };
const STOP = new Set('a an the of to in on and or for with your you is it its at by from as that this be are was'.split(' '));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, '')));
const jac = (a: Set<string>, b: Set<string>) => { const k = [...a].filter((x) => b.has(x)).length; return k / (a.size + b.size - k || 1); };
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };

let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  fs.mkdirSync(OUT, { recursive: true });
  const WRITER = writerAllowRealSystem();
  const spent = () => usd + jev.usd;
  const call = async (system: string, user: string, schema: object, label: string) => {
    if (spent() > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: OPUS, max_tokens: 16000, system: cachedSystemText(system), messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    return structuredJson(m, label) as any;
  };
  const rank = (raw: any, ids: string[]) => {
    const seen = (Array.isArray(raw?.ranking) ? raw.ranking : []).map((x: unknown) => String(x).trim().toUpperCase().replace(/^CANDIDATE /, '')).filter((x: string) => ids.includes(x));
    const u = [...new Set<string>(seen)];
    return [...u, ...ids.filter((x) => !u.includes(x))];
  };
  const borda = (a: string[], b: string[]) => [...a].sort((x, y) => a.indexOf(x) + b.indexOf(x) - (a.indexOf(y) + b.indexOf(y)) || a.indexOf(x) - a.indexOf(y));
  const choose = async (lines: string, pool: any[], seed: string) => {
    const alive = pool.filter((c) => !c.truth_fails.some((k: string) => REMOVE.includes(k)));
    if (alive.length < 2) return { pick: alive[0]?.id ?? null, ranking: alive.map((c) => c.id), why: [] };
    const rnd = seeded(seed);
    const sh = [...alive];
    for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
    const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
    const ids = L.map((c) => c.letter);
    const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${analogyText(c)}`).join('\n\n');
    const [a, b] = await Promise.all([call(CHOOSER_R4, `${lines}\n\n${block(L)}`, RANK_SCHEMA, 'r4'), call(CHOOSER_R4, `${lines}\n\n${block([...L].reverse())}`, RANK_SCHEMA, 'r4')]);
    const ranking = borda(rank(a, ids), rank(b, ids)).map((x) => L[x.charCodeAt(0) - 65].id);
    return { pick: ranking[0], ranking, why: [a.why, b.why] };
  };

  const run = async (term: string) => {
    const f = `${term.replace(/\W+/g, '-')}.json`;
    if (fs.existsSync(path.join(OUT, f))) return console.log(`skip ${term}`);
    const old = JSON.parse(fs.readFileSync(path.join(DIR, SOURCES[term], f), 'utf8'));
    const t = old.topic;
    const lines = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
    const topic = { id: null, title: t.title, scope: t.scope, term: t.term, lesson_payload: t.payload, lesson_altitude: t.altitude } as never;
    const w = await call(WRITER, lines, WRITER_A_SCHEMA, 'writer v4');
    const raw = (w.analogies ?? []).slice(0, 5).flatMap((x: unknown) => { try { return [parseAnalogy(x as never)]; } catch { return []; } });
    const fresh = await Promise.all(raw.map(async (c: any, k: number) => {
      const g = await gateAnalogy({ jev } as never, topic, c);
      const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
      const fails = [...['false_cause', 'is_the_system', 'real_names'].filter((x) => (gates[x] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
      return { ...c, id: `N${k + 1}`, src: 'new', format: analogyCheckProblems(c, t.term), gates: g.gates, truth_fails: fails };
    }));
    const s = await choose(lines, fresh, `${term}|r4`);
    const oldA = old.candidates.filter((c: any) => c.writer === 'A').map((c: any) => ({ ...c, id: `O${c.id.slice(1)}`, src: 'old' }));
    const oldPick = old.systems.R2?.pick ? `O${old.systems.R2.pick.slice(1)}` : null;
    const all = [...oldA, ...fresh];
    const groups: any[][] = [];
    for (const c of all) {
      const wn = words(c.name), we = words(c.explanation);
      const g = groups.find((g) => g.some((d) => jac(wn, words(d.name)) >= 0.5 || jac(we, words(d.explanation)) >= 0.5));
      if (g) g.push(c); else groups.push([c]);
    }
    const cardOf: Record<string, string> = {};
    const cards = groups.map((g, k) => { for (const c of g) cardOf[c.id] = `C${k + 1}`; return { ...g[0], id: `C${k + 1}`, members: g.map((c) => c.id) }; });
    fs.writeFileSync(path.join(OUT, f), JSON.stringify({
      topic: t, candidates: cards,
      sources: all.map((c) => ({ id: c.id, src: c.src, card: cardOf[c.id], name: c.name, truth_fails: c.truth_fails, is_the_system: (c.gates as any)?.is_the_system ?? null })),
      systems: { OLD: { pick: oldPick ? cardOf[oldPick] : null, raw_pick: oldPick }, NEW: { pick: s.pick ? cardOf[s.pick] : null, raw_pick: s.pick, ranking: s.ranking.map((x: string) => cardOf[x]), why: s.why } },
    }, null, 1));
    const realish = fresh.filter((c) => ((c.gates as any)?.is_the_system ?? 0) >= ANALOGY_GATE_MAX).map((c) => c.name);
    const merged = groups.filter((g) => g.length > 1).length;
    console.log(`${term}: ${cards.length} cards (${merged} merged); NEW ${s.pick} ${fresh.find((c) => c.id === s.pick)?.name ?? ''}${realish.length ? `; real tech: ${realish.join(', ')}` : ''}; $${spent().toFixed(2)}`);
  };
  const terms = Object.keys(SOURCES);
  for (let k = 0; k < terms.length; k += 6) {
    const res = await Promise.allSettled(terms.slice(k, k + 6).map(run));
    for (const x of res) if (x.status === 'rejected') console.log('ERR', String(x.reason).slice(0, 300));
  }
  console.log(`total $${spent().toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
