// Vote picker (Lucas, 2026-12-01): PICKER_V8 run 10 times per topic over round 14's surviving candidates, each run
// on its own shuffled order; each run's pick is its highest lesson + ease total; the candidate picked most often wins
// (ties: higher mean total). Writes systems.Vote10 into results-r14/<term>.json.
// Usage: ... vote10.ts [--only term] [--cap 3] [--runs 10]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { PICK_SCHEMA, PICKER_V8 } from './prompts8';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), 'results-r14');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 3);
const RUNS = Number(arg('--runs') ?? 10);
const ONLY = arg('--only');
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
const candText = (c: any) => (c.kind === 'scene' ? `${c.name}\n${c.explanation}\nThe turn: ${c.turn}` : analogyText(c));
let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const client = newAnthropic() as any;
  const run = async (f: string) => {
    const file = path.join(DIR, f);
    const x = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (x.systems.Vote10) return;
    const t = x.topic;
    const lines = `Concept: ${t.term}\nCovers: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}`;
    const alive = x.candidates.filter((c: any) => c.alive);
    const runs = await Promise.all(Array.from({ length: RUNS }, async (_, r) => {
      if (usd > CAP) throw new Error(`spend cap $${CAP} reached`);
      const rnd = seeded(`${t.term}|vote|${r}`);
      const sh = [...alive];
      for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
      const L = sh.map((c: any, k: number) => ({ ...c, letter: String.fromCharCode(65 + k) }));
      const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(PICKER_V8), messages: [{ role: 'user', content: `${lines}\n\n${L.map((c: any) => `Candidate ${c.letter}:\n${candText(c)}`).join('\n\n')}` }], output_config: { format: { type: 'json_schema', schema: PICK_SCHEMA } } });
      usd += ideaUsd({ usage: m.usage, model: m.model } as never);
      const out = structuredJson(m, 'vote') as any;
      const totals: Record<string, number> = {};
      for (const c of L) { const s = (out.scores ?? []).find((y: any) => String(y.letter).trim().toUpperCase().replace(/^CANDIDATE /, '') === c.letter); totals[c.id] = s ? s.lesson + s.ease : 0; }
      const best = Object.keys(totals).sort((a, b) => totals[b] - totals[a])[0];
      return { pick: best, totals };
    }));
    const votes: Record<string, number> = {}; const sum: Record<string, number> = {};
    for (const r of runs) { votes[r.pick] = (votes[r.pick] ?? 0) + 1; for (const [id, v] of Object.entries(r.totals)) sum[id] = (sum[id] ?? 0) + v; }
    const ids = alive.map((c: any) => c.id);
    const ranking = ids.sort((a: string, b: string) => (votes[b] ?? 0) - (votes[a] ?? 0) || sum[b] - sum[a]);
    x.systems.Vote10 = { pick: ranking[0], ranking, votes, mean: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / runs.length])) };
    fs.writeFileSync(file, JSON.stringify(x, null, 1));
    const n = (id: string) => x.candidates.find((c: any) => c.id === id)?.name;
    console.log(`${t.term}: was "${n(x.systems.R8.pick)}" -> vote "${n(ranking[0])}" (${votes[ranking[0]]}/${RUNS}); $${usd.toFixed(2)}`);
  };
  let files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
  if (ONLY) files = files.filter((f) => f === `${ONLY.replace(/\W+/g, '-')}.json`);
  for (let k = 0; k < files.length; k += 5) {
    const res = await Promise.allSettled(files.slice(k, k + 5).map(run));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  console.log(`total $${usd.toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
