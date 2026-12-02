// Fresh-topic confirmation round (2026-11-29): writer A writes 5 per topic and Jev's truth gates score each, in
// round 1's results format (writer A only, no choosers). round2.ts --src results-fresh then picks with R1 and R2.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/fresh.ts [--cap 1]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyCheckProblems, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { WRITER_A_SCHEMA, writerASystem } from './prompts';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const argv = (k: string) => { const j = process.argv.indexOf(k); return j > 0 ? process.argv[j + 1] : undefined; };
const OUT = path.join(DIR, argv('--out') ?? 'results-fresh');
const TOPICS = argv('--topics') ?? 'topics-fresh.json';
const i = process.argv.indexOf('--cap');
const CAP = i > 0 ? Number(process.argv[i + 1]) : 1;
const TRUTH = ['false_cause', 'is_the_system', 'real_names'] as const;
let usd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  fs.mkdirSync(OUT, { recursive: true });
  const WRITER_A = writerASystem();
  const run = async (t: any) => {
    const file = path.join(OUT, `${t.term.replace(/\W+/g, '-')}.json`);
    if (fs.existsSync(file)) return console.log(`skip ${t.term}`);
    if (usd + jev.usd > CAP) throw new Error(`spend cap $${CAP} reached`);
    const user = `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
    const m = await client.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      system: cachedSystemText(WRITER_A),
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema: WRITER_A_SCHEMA } },
    });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    const a = structuredJson(m, 'writer A') as any;
    const topic = { id: null, title: t.title, scope: t.scope, term: t.term, lesson_payload: t.payload, lesson_altitude: t.altitude } as never;
    const raw = (a.analogies ?? []).slice(0, 5).flatMap((x: unknown) => { try { return [parseAnalogy(x as never)]; } catch { return []; } });
    const candidates = await Promise.all(
      raw.map(async (c: any, k: number) => {
        const g = await gateAnalogy({ jev } as never, topic, c);
        const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
        const fails = [...TRUTH.filter((x) => (gates[x] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
        return { ...c, id: `A${k + 1}`, writer: 'A', format: analogyCheckProblems(c, t.term), gates: g.gates, truth_fails: fails };
      }),
    );
    fs.writeFileSync(file, JSON.stringify({ topic: t, nature: null, candidates, systems: {} }, null, 1));
    console.log(`${t.term}: ${candidates.length} candidates, ${candidates.filter((c) => c.truth_fails.length).length} flagged`);
  };
  const topics = JSON.parse(fs.readFileSync(path.join(DIR, TOPICS), 'utf8'));
  const res = await Promise.allSettled(topics.map(run));
  for (const x of res) if (x.status === 'rejected') console.log('ERR', String(x.reason).slice(0, 300));
  console.log(`total $${(usd + jev.usd).toFixed(2)}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
