// Round 3 (Lucas, 2026-11-30): escalating writer. Call 1 writes the single best analogy; call 2 starts from it and
// writes 4 that each beat the last. W1's call 2 sees the writer guidance only; W2's also sees the chooser's preference.
// Each system's 5 go to the R2 chooser shuffled (blind to how they were made). OLD = round 2's writer A five + R2 pick.
// The page gets every candidate once: near-duplicates merge into one card, and a mark on a card counts for all of it.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/round3.ts [--cap 2]
import fs from 'node:fs';
import path from 'node:path';
import { ANALOGY_SCHEMA, ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyCheckProblems, analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { CHOOSER_R2, RANK_SCHEMA, WRITER_A_SCHEMA, WRITER_ESCALATE_1, WRITER_ESCALATE_2, WRITER_FIRST } from './prompts';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const IS_HELDOUT = process.argv.includes('--heldout');
const OUT = path.join(DIR, IS_HELDOUT ? 'results-heldout-r3' : 'results-r3');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 2);
const OPUS = 'claude-opus-5-5';
const REMOVE = ['is_the_system', 'real_names', 'first_row_false'];
const SOURCES: Record<string, string> = {
  'rate limit': 'results-r2', temperature: 'results-r2',
  'context window': 'results-fresh-r2', 'AI agent': 'results-fresh-r2', 'neural network': 'results-fresh-r2', overfitting: 'results-fresh-r2', 'prompt injection': 'results-fresh-r2',
};
// Held-out set (prepped 2026-11-30): run with --heldout once round 3 is scored, writing to results-heldout-r3.
const HELDOUT: Record<string, string> = Object.fromEntries(['gradient descent', 'cache', 'attention', 'deepfake', 'vector database'].map((t) => [t, 'results-heldout-r2']));
const STOP = new Set('a an the of to in on and or for with your you is it its at by from as that this be are was'.split(' '));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, '')));
const jac = (a: Set<string>, b: Set<string>) => { const i = [...a].filter((x) => b.has(x)).length; return i / (a.size + b.size - i || 1); };
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };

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
    if (alive.length < 2) return { pick: alive[0]?.id ?? null, ranking: alive.map((c) => c.id) };
    const rnd = seeded(seed);
    const sh = [...alive];
    for (let i = sh.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [sh[i], sh[j]] = [sh[j], sh[i]]; }
    const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
    const ids = L.map((c) => c.letter);
    const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${analogyText(c)}`).join('\n\n');
    const [a, b] = await Promise.all([call(CHOOSER_R2, `${lines}\n\n${block(L)}`, RANK_SCHEMA, 'r2'), call(CHOOSER_R2, `${lines}\n\n${block([...L].reverse())}`, RANK_SCHEMA, 'r2')]);
    const ranking = borda(rank(a, ids), rank(b, ids)).map((x) => L[x.charCodeAt(0) - 65].id);
    return { pick: ranking[0], ranking, why: [a.why, b.why] };
  };

  const run = async (term: string) => {
    const f = `${term.replace(/\W+/g, '-')}.json`;
    if (fs.existsSync(path.join(OUT, f))) return console.log(`skip ${term}`);
    const old = JSON.parse(fs.readFileSync(path.join(DIR, (IS_HELDOUT ? HELDOUT : SOURCES)[term], f), 'utf8'));
    const t = old.topic;
    const lines = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
    const topic = { id: null, title: t.title, scope: t.scope, term: t.term, lesson_payload: t.payload, lesson_altitude: t.altitude } as never;
    const gate = async (c: any, id: string, src: string) => {
      const g = await gateAnalogy({ jev } as never, topic, c);
      const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
      const fails = [...['false_cause', 'is_the_system', 'real_names'].filter((x) => (gates[x] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
      return { ...c, id, src, format: analogyCheckProblems(c, t.term), gates: g.gates, truth_fails: fails };
    };
    const first = await gate(parseAnalogy(await call(WRITER_FIRST(), lines, ANALOGY_SCHEMA, 'first')), 'F1', 'first');
    const user2 = `${lines}\n\nStarting analogy:\n${analogyText(first)}`;
    const [e1, e2] = await Promise.all([call(WRITER_ESCALATE_1(), user2, WRITER_A_SCHEMA, 'W1'), call(WRITER_ESCALATE_2(), user2, WRITER_A_SCHEMA, 'W2')]);
    const parse = (r: any, w: string) => (r.analogies ?? []).slice(0, 4).flatMap((x: unknown, k: number) => { try { return [{ c: parseAnalogy(x as never), id: `${w}${k + 2}`, src: w }]; } catch { return []; } });
    const esc = await Promise.all([...parse(e1, 'W1'), ...parse(e2, 'W2')].map((x) => gate(x.c, x.id, x.src)));
    const oldA = old.candidates.filter((c: any) => c.writer === 'A').map((c: any) => ({ ...c, id: `O${c.id.slice(1)}`, src: 'old' }));
    const w1 = [first, ...esc.filter((c) => c.src === 'W1')];
    const w2 = [first, ...esc.filter((c) => c.src === 'W2')];
    const [s1, s2] = await Promise.all([choose(lines, w1, `${term}|W1`), choose(lines, w2, `${term}|W2`)]);
    const oldPick = old.systems.R2?.pick ? `O${old.systems.R2.pick.slice(1)}` : null;
    // Merge near-duplicates into one card for the page (name or explanation word overlap >= 0.5).
    const all = [...oldA, first, ...esc];
    const groups: any[][] = [];
    for (const c of all) {
      const wn = words(c.name), we = words(c.explanation);
      const g = groups.find((g) => g.some((d) => jac(wn, words(d.name)) >= 0.5 || jac(we, words(d.explanation)) >= 0.5));
      if (g) g.push(c); else groups.push([c]);
    }
    const cardOf: Record<string, string> = {};
    const cards = groups.map((g, k) => { for (const c of g) cardOf[c.id] = `C${k + 1}`; return { ...g[0], id: `C${k + 1}`, members: g.map((c) => c.id) }; });
    const sys = (pick: string | null, ranking: string[] = []) => ({ pick: pick ? cardOf[pick] : null, raw_pick: pick, ranking: ranking.map((x) => cardOf[x]) });
    const out = {
      topic: t,
      candidates: cards,
      sources: all.map((c) => ({ id: c.id, src: c.src, card: cardOf[c.id], name: c.name, truth_fails: c.truth_fails })),
      systems: { OLD: sys(oldPick), W1: { ...sys(s1.pick, s1.ranking), why: (s1 as any).why }, W2: { ...sys(s2.pick, s2.ranking), why: (s2 as any).why } },
    };
    fs.writeFileSync(path.join(OUT, f), JSON.stringify(out, null, 1));
    const merged = groups.filter((g) => g.length > 1).map((g) => g.map((c) => `${c.id} ${c.name}`).join(' = '));
    console.log(`${term}: ${all.length} candidates -> ${cards.length} cards; W1 ${s1.pick} W2 ${s2.pick} OLD ${oldPick}; $${spent().toFixed(2)}${merged.length ? `\n  merged: ${merged.join(' | ')}` : ''}`);
  };
  const terms = Object.keys(IS_HELDOUT ? HELDOUT : SOURCES);
  for (let k = 0; k < terms.length; k += 4) {
    const res = await Promise.allSettled(terms.slice(k, k + 4).map(run));
    for (const x of res) if (x.status === 'rejected') console.log('ERR', String(x.reason).slice(0, 300));
  }
  console.log(`total $${spent().toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
