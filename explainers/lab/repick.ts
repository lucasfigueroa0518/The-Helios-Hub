// Re-pick (Lucas, 2026-12-01): CHOOSER_V6 vs CHOOSER_V7 over each round 6 topic's full card set (every card on the
// page, Lucas's Bests included). No writing. Output: results-r6/<term>.json systems V6full / V7full.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/repick.ts [--cap 1.6]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { CHOOSER_V6, CHOOSER_V7, RANK_SCHEMA } from './prompts';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), 'results-r6');
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 1.6;
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const client = newAnthropic() as any;
  const call = async (system: string, user: string) => {
    if (usd > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(system), messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema: RANK_SCHEMA } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    return structuredJson(m, 'repick') as any;
  };
  const rank = (raw: any, ids: string[]) => {
    const u = [...new Set<string>((Array.isArray(raw?.ranking) ? raw.ranking : []).map((x: unknown) => String(x).trim().toUpperCase().replace(/^CANDIDATE /, '')).filter((x: string) => ids.includes(x)))];
    return [...u, ...ids.filter((x) => !u.includes(x))];
  };
  const borda = (a: string[], b: string[]) => [...a].sort((x, y) => a.indexOf(x) + b.indexOf(x) - (a.indexOf(y) + b.indexOf(y)) || a.indexOf(x) - a.indexOf(y));
  const run = async (f: string) => {
    const file = path.join(DIR, f);
    const x = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (x.systems.V7full) return;
    const t = x.topic;
    const lines = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
    const rnd = seeded(`${t.term}|full`);
    const sh = [...x.candidates];
    for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
    const L = sh.map((c: any, k: number) => ({ ...c, letter: String.fromCharCode(65 + k) }));
    const ids = L.map((c: any) => c.letter);
    const block = (list: any[]) => list.map((c) => `Candidate ${c.letter}:\n${analogyText(c)}`).join('\n\n');
    const pick = async (sys: string) => {
      const [a, b] = await Promise.all([call(sys, `${lines}\n\n${block(L)}`), call(sys, `${lines}\n\n${block([...L].reverse())}`)]);
      const ranking = borda(rank(a, ids), rank(b, ids)).map((l) => L[l.charCodeAt(0) - 65].id);
      return { pick: ranking[0], ranking, why: [a.why, b.why] };
    };
    const [v6, v7] = await Promise.all([pick(CHOOSER_V6), pick(CHOOSER_V7)]);
    x.systems.V6full = v6;
    x.systems.V7full = v7;
    fs.writeFileSync(file, JSON.stringify(x, null, 1));
    const n = (c: string) => x.candidates.find((y: any) => y.id === c)?.name;
    console.log(`${t.term}: V6 ${n(v6.pick)} | V7 ${n(v7.pick)}; $${usd.toFixed(2)}`);
  };
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
  for (let k = 0; k < files.length; k += 6) {
    const res = await Promise.allSettled(files.slice(k, k + 6).map(run));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  console.log(`total $${usd.toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
