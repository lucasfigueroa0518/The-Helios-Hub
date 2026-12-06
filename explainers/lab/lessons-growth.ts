// Syllabus growth check (Lucas, 2026-12-01: "Yes, go ahead with those two steps"): each grown topic's Lesson from the
// term alone (idea writer v5, theme brief v7, the way full-run.ts writes it), one try, with the lab Lesson check
// recorded. No rewrites, no writers. Output: results-growth/<term>.json and summary.md. Resumes from disk.
// Usage: ... lessons-growth.ts <theme-v6.txt> [--cap 4]
import fs from 'node:fs';
import path from 'node:path';
import { ideaGeneratorUserMessage, ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { IDEAS_SCHEMA_V5, IDEA_WRITER_V5, themeBriefV7 } from './prompts11';
import { findV4, GROWN } from './syllabus-v4';
import { DRIFT_MAX, LESSON_CHECK, p as driftP } from './drift-checks';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'results-growth');
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 4;
const SYS = `${IDEA_WRITER_V5}\n\n<theme_brief>\n${themeBriefV7(fs.readFileSync(process.argv[2], 'utf8').trim())}\n</theme_brief>`;
const k = (t: string) => t.replace(/\W+/g, '-');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  let usd = 0;
  const spent = () => usd + jev.usd;
  const one = async (term: string) => {
    const file = path.join(OUT, `${k(term)}.json`);
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
    if (spent() > CAP) throw new Error(`spend cap $${CAP} reached`);
    const assigned = findV4(term);
    if (!assigned) throw new Error(`${term} is not in syllabus v4`);
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(SYS), messages: [{ role: 'user', content: ideaGeneratorUserMessage([assigned as never], [], []) }], output_config: { format: { type: 'json_schema', schema: IDEAS_SCHEMA_V5 } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    const idea = (structuredJson(m, 'idea v5') as any).ideas[0];
    const r = await jev.ask({ component: 'lab_lesson_check', state: { term, text: idea.payload }, set: LESSON_CHECK, questions: LESSON_CHECK.questions, topicId: null } as never);
    const ps = { two_claims: driftP(r.answers, 'two_claims'), other_concept: driftP(r.answers, 'other_concept'), unknown_ground: driftP(r.answers, 'unknown_ground') };
    const out = { term, level: assigned.levelName, unit: assigned.unitName, title: idea.topic_title, covers: idea.topic_scope, lesson: idea.payload, check: ps, misses: Object.entries(ps).filter(([, v]) => v >= DRIFT_MAX).map(([q]) => q) };
    fs.writeFileSync(file, JSON.stringify(out, null, 1));
    return out;
  };
  const rows: any[] = [];
  // 4 at a time; the system prompt is cached after the first call
  for (let j = 0; j < GROWN.length; j += 4) {
    const batch = await Promise.allSettled(GROWN.slice(j, j + 4).map(one));
    for (const [n, b] of batch.entries()) {
      if (b.status === 'fulfilled') rows.push(b.value);
      else console.log(`${GROWN[j + n]}: ${b.reason instanceof Error ? b.reason.message : b.reason}`);
    }
    console.log(`${Math.min(j + 4, GROWN.length)}/${GROWN.length} $${spent().toFixed(2)}`);
    if (spent() > CAP) break;
  }
  const f = (x: number) => x.toFixed(2);
  const md = [`# Growth Lessons (${rows.length}/${GROWN.length}, $${spent().toFixed(2)})`, '', '| Topic | Lesson | two_claims / other_concept / unknown_ground |', '|---|---|---|',
    ...rows.map((r) => `| ${r.term} | ${String(r.lesson).replace(/\|/g, '/').replace(/\n/g, ' ')} | ${f(r.check.two_claims)} / ${f(r.check.other_concept)} / ${f(r.check.unknown_ground)}${r.misses.length ? ' ✗' : ''} |`)];
  fs.writeFileSync(path.join(OUT, 'summary.md'), `${md.join('\n')}\n`);
  console.log(`done ${rows.length} $${spent().toFixed(2)}; misses ${rows.filter((r) => r.misses.length).length}`);
})().catch((e) => { console.error(e); process.exit(1); });
