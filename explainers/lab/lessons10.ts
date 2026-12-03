// Round 10 (Lucas, 2026-12-01): lessons only. The teacher-rule frame writer rewrites the 10 held-out lessons; no
// writers, no picker. Output: results-lessons-r10/<term>.json. Usage: ... lessons10.ts <theme-v6.txt> [--cap 0.4]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { FRAME_SCHEMA, FRAME_WRITER } from './prompts8';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'results-lessons-r10');
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 0.4;
const SYS = `${FRAME_WRITER}\n\n<theme_brief>\n${fs.readFileSync(process.argv[2], 'utf8').trim()}\n</theme_brief>`;
let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const client = newAnthropic() as any;
  fs.mkdirSync(OUT, { recursive: true });
  const topics = JSON.parse(fs.readFileSync(path.join(DIR, 'topics-heldout2.json'), 'utf8'));
  const one = async (t: any) => {
    if (usd > CAP) throw new Error(`spend cap $${CAP} reached`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(SYS), messages: [{ role: 'user', content: `Title: ${t.title}\nLearning objective: ${t.scope}\nTerm: ${t.term}` }], output_config: { format: { type: 'json_schema', schema: FRAME_SCHEMA } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    const fr = structuredJson(m, 'frame v4') as any;
    const k = t.term.replace(/\W+/g, '-');
    const r9 = path.join(DIR, 'results-r9', `${k}.json`);
    fs.writeFileSync(path.join(OUT, `${k}.json`), JSON.stringify({ topic: t, db_payload: t.payload, r9_payload: fs.existsSync(r9) ? JSON.parse(fs.readFileSync(r9, 'utf8')).topic.payload : null, ...fr }, null, 1));
  };
  // The first call writes the prompt cache; the rest read it.
  await one(topics[0]);
  const res = await Promise.allSettled(topics.slice(1).map(one));
  for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  console.log(`total $${usd.toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
