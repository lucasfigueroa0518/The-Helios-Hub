// Round 2 (2026-11-29): re-choose on round 1's writer A candidates only. false_cause no longer removes a candidate;
// the other truth checks still do. R1 = chooser 1 adjusted for that; R2 = R1 + prefer-the-lived principle.
// No new writing. Writes results-r2/<term>.json (round 1 file plus round 2 systems).
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/round2.ts [--cap 1.5] [--src results] [--out results-r2]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { CHOOSER_R1, CHOOSER_R2, RANK_SCHEMA } from './prompts';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 1.5);
const SRC = path.join(DIR, arg('--src') ?? 'results');
const OUT = path.join(DIR, arg('--out') ?? 'results-r2');
const OPUS = 'claude-opus-5-5';
let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const client = newAnthropic() as any;
  fs.mkdirSync(OUT, { recursive: true });
  const call = async (system: string, user: string) => {
    if (usd > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({
      model: OPUS,
      max_tokens: 16000,
      system: cachedSystemText(system),
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema: RANK_SCHEMA } },
    });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    return structuredJson(m, 'chooser r2') as any;
  };
  const rank = (raw: any, ids: string[]) => {
    const seen = (Array.isArray(raw?.ranking) ? raw.ranking : []).map((x: unknown) => String(x).trim().toUpperCase().replace(/^CANDIDATE /, '')).filter((x: string) => ids.includes(x));
    const u = [...new Set<string>(seen)];
    return [...u, ...ids.filter((x) => !u.includes(x))];
  };
  const borda = (a: string[], b: string[]) => [...a].sort((x, y) => a.indexOf(x) + b.indexOf(x) - (a.indexOf(y) + b.indexOf(y)) || a.indexOf(x) - a.indexOf(y));
  const run = async (f: string) => {
    if (fs.existsSync(path.join(OUT, f))) return console.log(`skip ${f}`);
    const r = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'));
    const t = r.topic;
    const lines = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
    const alive = r.candidates.filter((c: any) => c.writer === 'A' && c.truth_fails.every((k: string) => k === 'false_cause'));
    const systems: Record<string, unknown> = {};
    for (const [name, sys] of [['R1', CHOOSER_R1], ['R2', CHOOSER_R2]] as const) {
      if (alive.length < 2) { systems[name] = { pick: alive[0]?.id ?? null, ranking: alive.map((c: any) => c.id), why: ['fewer than two passed'] }; continue; }
      const L = alive.map((c: any, k: number) => ({ ...c, letter: String.fromCharCode(65 + k) }));
      const ids = L.map((c: any) => c.letter);
      const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${analogyText(c)}`).join('\n\n');
      const [a, b] = await Promise.all([call(sys, `${lines}\n\n${block(L)}`), call(sys, `${lines}\n\n${block([...L].reverse())}`)]);
      const ranking = borda(rank(a, ids), rank(b, ids)).map((x) => L[x.charCodeAt(0) - 65].id);
      systems[name] = { pick: ranking[0], ranking, why: [a.why, b.why] };
    }
    fs.writeFileSync(path.join(OUT, f), JSON.stringify({ ...r, systems: { ...r.systems, ...systems } }, null, 1));
    console.log(`${t.term}: R1 ${(systems.R1 as any).pick} R2 ${(systems.R2 as any).pick} ($${usd.toFixed(2)} so far)`);
  };
  const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.json'));
  for (let k = 0; k < files.length; k += 5) {
    const res = await Promise.allSettled(files.slice(k, k + 5).map(run));
    for (const x of res) if (x.status === 'rejected') console.log('ERR', String(x.reason).slice(0, 300));
  }
  console.log(`total $${usd.toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
