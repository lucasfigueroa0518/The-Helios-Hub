// Round 14 (Lucas, 2026-12-01): lessons only, from the term alone, the way production writes ideas. The idea writer v5
// (prompts11) with theme brief v7 writes title, coverage line, Lesson and map position for the 10 held-out terms plus
// 5 new syllabus terms. No writers, no picker. Output: results-lessons-r14/<term>.json.
// Usage: ... lessons14.ts <theme-v6.txt> [--cap 0.5] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { ideaGeneratorUserMessage, ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { SYLLABUS } from '@/lib/explainers/ideas/syllabus';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { IDEAS_SCHEMA_V5, IDEA_WRITER_V5, themeBriefV7 } from './prompts11';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'results-lessons-r14');
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 0.5;
const SYS = `${IDEA_WRITER_V5}\n\n<theme_brief>\n${themeBriefV7(fs.readFileSync(process.argv[2], 'utf8').trim())}\n</theme_brief>`;
const k = (term: string) => term.replace(/\W+/g, '-');

const HELD = JSON.parse(fs.readFileSync(path.join(DIR, 'topics-heldout2.json'), 'utf8')) as any[];
const NEW = ['API', 'context window', 'embedding', 'browser cookie', 'recommendation algorithm'];
const find = (term: string) => {
  for (const l of SYLLABUS) for (const u of l.units) for (const t of u.topics) if (t.term === term) return { term, kind: t.kind, level: l.level, levelName: l.name, unitName: u.name, requires: t.requires };
  return null;
};
// API key left the syllabus in v3 (folded into API); it is placed where it stood, after API.
const topics = [...HELD.map((t) => t.term), ...NEW].map((term) => find(term) ?? { term, kind: 'cs' as const, level: 2, levelName: 'Building with AI', unitName: 'The code under an AI app', requires: term === 'API key' ? ['API'] : [] });

if (process.argv.includes('--dry')) {
  console.log(`system ${SYS.split(/\s+/).length} words; altitude mentions: ${(SYS.match(/altitude/gi) ?? []).length}; Explain: ${(SYS.match(/"Explain"/g) ?? []).length}`);
  console.log(topics.map((t) => `${t.term} (L${t.level} ${t.unitName})`).join('; '));
  process.exit(0);
}

let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const client = newAnthropic() as any;
  fs.mkdirSync(OUT, { recursive: true });
  const one = async (t: any) => {
    if (usd > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(SYS), messages: [{ role: 'user', content: ideaGeneratorUserMessage([t], [], []) }], output_config: { format: { type: 'json_schema', schema: IDEAS_SCHEMA_V5 } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    const idea = (structuredJson(m, 'idea writer v5') as any).ideas?.[0];
    const held = HELD.find((h) => h.term === t.term);
    const r10 = path.join(DIR, 'results-lessons-r10', `${k(t.term)}.json`);
    fs.writeFileSync(path.join(OUT, `${k(t.term)}.json`), JSON.stringify({ assigned: t, ...idea, before: held ? { title: held.title, scope: held.scope, db_payload: held.payload, r10_payload: fs.existsSync(r10) ? JSON.parse(fs.readFileSync(r10, 'utf8')).payload : null } : null }, null, 1));
  };
  await one(topics[0]); // writes the prompt cache
  const res = await Promise.allSettled(topics.slice(1).map(one));
  for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  console.log(`total $${usd.toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
