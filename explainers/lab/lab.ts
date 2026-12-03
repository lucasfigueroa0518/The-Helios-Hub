// Analogy lab runner (side build, 2026-11-29). For each topic: writer A and writer B each write 5; code checks and
// Jev's truth gates mark what fails truth; choosers 1, 2 and 3 each pick from each writer's survivors (6 systems).
// Writes one JSON per topic under results/ (skips topics already done). No DB writes, no pipeline changes.
// Usage: node --env-file=.env.local --import tsx .tmp/analogy-lab/lab.ts [--only "term|term"] [--cap 12]
import fs from 'node:fs';
import path from 'node:path';
import { ideaUsd, parseAnalogy, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyCheckProblems, analogyText, gateAnalogy, ANALOGY_GATE_MAX } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import type { AnalogyCandidate } from '@/lib/explainers/types';
import { CHOOSER_1, CHOOSER_2, GRADER, RANK_SCHEMA, READER, READER_SCHEMA, WRITER_A_SCHEMA, WRITER_B, WRITER_B_SCHEMA, writerASystem } from './prompts';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(DIR, 'results');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const ONLY = arg('--only')?.split('|');
const CAP = Number(arg('--cap') ?? 12);
const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const TRUTH = ['false_cause', 'is_the_system', 'real_names'] as const;

type Topic = { term: string; title: string; scope: string; payload: string; altitude: string };
type Cand = AnalogyCandidate & { id: string; writer: 'A' | 'B'; format: string[]; gates: Record<string, unknown> | null; truth_fails: string[] };

let usd = 0;
let jevUsd = 0;
(async () => {
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  const client = newAnthropic() as any;
  const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
  const jev = new RecordingExplainersJevRunner(liveJevTransport, db, { mode: 'development' });
  fs.mkdirSync(OUT, { recursive: true });
  const WRITER_A = writerASystem();

  const call = async (model: string, system: string, user: string, schema: object, label: string) => {
    if (usd + jev.usd > CAP) throw new Error(`spend cap $${CAP} reached`);
    const message = await client.messages.create({
      model,
      max_tokens: 16000,
      system: cachedSystemText(system),
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema } },
    });
    usd += ideaUsd({ usage: message.usage, model: message.model } as never);
    return structuredJson(message, label) as any;
  };
  const topicLines = (t: Topic) => `Concept: ${t.term}\nLearning objective: ${t.scope}\nLesson: ${t.payload}\nTitle: ${t.title}\nAltitude: ${t.altitude}`;
  const rank = (raw: any, ids: string[]): string[] => {
    const seen = (Array.isArray(raw?.ranking) ? raw.ranking : []).map((x: unknown) => String(x).trim().toUpperCase().replace(/^CANDIDATE |^READER /, '')).filter((x: string) => ids.includes(x));
    const uniq = [...new Set<string>(seen)];
    return [...uniq, ...ids.filter((i) => !uniq.includes(i))];
  };
  // Borda over the two orders (as given, then reversed), so position never decides; a tie keeps the first order.
  const borda = (a: string[], b: string[]) => [...a].sort((x, y) => a.indexOf(x) + b.indexOf(x) - (a.indexOf(y) + b.indexOf(y)) || a.indexOf(x) - a.indexOf(y));

  const chooseByText = async (system: string, t: Topic, cands: Cand[], label: string) => {
    const ids = cands.map((c) => c.id);
    const block = (list: Cand[]) => list.map((c) => `Candidate ${c.id}:\n${analogyText(c)}`).join('\n\n');
    const [r1, r2] = await Promise.all([
      call(OPUS, system, `${topicLines(t)}\n\n${block(cands)}`, RANK_SCHEMA, label),
      call(OPUS, system, `${topicLines(t)}\n\n${block([...cands].reverse())}`, RANK_SCHEMA, label),
    ]);
    const ranking = borda(rank(r1, ids), rank(r2, ids));
    return { pick: ranking[0], ranking, why: [r1.why, r2.why] };
  };
  const chooseByReaders = async (t: Topic, cands: Cand[]) => {
    const readers = await Promise.all(
      cands.map(async (c) => ({ id: c.id, said: String((await call(SONNET, READER, `Concept: ${t.term}\nThe narrator says: "${t.term} is a lot like this. ${c.explanation}"`, READER_SCHEMA, 'reader')).understanding ?? '') })),
    );
    const ids = cands.map((c) => c.id);
    const block = (list: typeof readers) => list.map((r) => `Reader ${r.id} said: ${r.said}`).join('\n\n');
    const lines = `Concept: ${t.term}\nLesson: ${t.payload}`;
    const [r1, r2] = await Promise.all([
      call(OPUS, GRADER, `${lines}\n\n${block(readers)}`, RANK_SCHEMA, 'grader'),
      call(OPUS, GRADER, `${lines}\n\n${block([...readers].reverse())}`, RANK_SCHEMA, 'grader'),
    ]);
    const ranking = borda(rank(r1, ids), rank(r2, ids));
    return { pick: ranking[0], ranking, why: [r1.why, r2.why], readers };
  };

  const runTopic = async (t: Topic) => {
    const file = path.join(OUT, `${t.term.replace(/\W+/g, '-')}.json`);
    if (fs.existsSync(file)) return console.log(`skip ${t.term}`);
    const before = usd + jev.usd;
    const user = topicLines(t);
    const [a, b] = await Promise.all([call(OPUS, WRITER_A, user, WRITER_A_SCHEMA, 'writer A'), call(OPUS, WRITER_B, user, WRITER_B_SCHEMA, 'writer B')]);
    const raw: { writer: 'A' | 'B'; c: AnalogyCandidate }[] = [];
    for (const [writer, r] of [['A', a], ['B', b]] as const) {
      for (const x of (r.analogies ?? []).slice(0, 5)) {
        try { raw.push({ writer, c: parseAnalogy(x) }); } catch (e) { console.log(`${t.term} ${writer}: unreadable analogy (${String(e).slice(0, 80)})`); }
      }
    }
    const topic = { id: null, title: t.title, scope: t.scope, term: t.term, lesson_payload: t.payload, lesson_altitude: t.altitude } as never;
    const cands: Cand[] = await Promise.all(
      raw.map(async ({ writer, c }, i) => {
        const g = await gateAnalogy({ jev } as never, topic, c);
        const gates = (g.gates ?? {}) as Record<string, number> & { rows?: number[] };
        const fails = [...TRUTH.filter((k) => (gates[k] ?? 0) >= ANALOGY_GATE_MAX), ...((gates.rows?.[0] ?? 0) >= ANALOGY_GATE_MAX ? ['first_row_false'] : [])];
        return { ...c, id: '', writer, format: analogyCheckProblems(c, t.term), gates: g.gates as never, truth_fails: fails, _i: i } as Cand;
      }),
    );
    // Letters per writer set (A1..A5, B1..B5 for the record; the choosers see plain letters within a set).
    const systems: Record<string, unknown> = {};
    for (const w of ['A', 'B'] as const) {
      const set = cands.filter((c) => c.writer === w);
      set.forEach((c, k) => (c.id = `${w}${k + 1}`));
      const alive = set.filter((c) => c.truth_fails.length === 0);
      const lettered = alive.map((c, k) => ({ ...c, id: String.fromCharCode(65 + k) }));
      const back = (r: { pick: string; ranking: string[] } & Record<string, unknown>) => ({ ...r, pick: alive[r.pick.charCodeAt(0) - 65]?.id ?? null, ranking: r.ranking.map((x) => alive[x.charCodeAt(0) - 65]?.id) });
      if (alive.length === 0) { for (const k of ['1', '2', '3']) systems[`${w}${k}`] = { pick: null, ranking: [], why: ['nothing passed the truth filter'] }; continue; }
      if (alive.length === 1) { for (const k of ['1', '2', '3']) systems[`${w}${k}`] = { pick: alive[0].id, ranking: [alive[0].id], why: ['only one passed the truth filter'] }; continue; }
      const [s1, s2, s3] = await Promise.all([chooseByText(CHOOSER_1, t, lettered, 'chooser 1'), chooseByText(CHOOSER_2, t, lettered, 'chooser 2'), chooseByReaders(t, lettered)]);
      systems[`${w}1`] = back(s1);
      systems[`${w}2`] = back(s2);
      const s3b = back(s3) as any;
      s3b.readers = s3.readers.map((r) => ({ ...r, id: alive[r.id.charCodeAt(0) - 65]?.id }));
      systems[`${w}3`] = s3b;
    }
    const spent = usd + jev.usd - before;
    fs.writeFileSync(file, JSON.stringify({ topic: t, nature: b.nature ?? null, candidates: cands.map(({ _i, ...c }: any) => c), systems, usd: spent }, null, 1));
    console.log(`${t.term}: ${cands.length} candidates, ${cands.filter((c) => c.truth_fails.length).length} failed truth, $${spent.toFixed(2)}`);
  };

  const topics: Topic[] = JSON.parse(fs.readFileSync(path.join(DIR, 'topics.json'), 'utf8')).filter((t: Topic) => !ONLY || ONLY.includes(t.term));
  for (let i = 0; i < topics.length; i += 5) {
    const res = await Promise.allSettled(topics.slice(i, i + 5).map(runTopic));
    for (const r of res) if (r.status === 'rejected') console.log('ERR', String(r.reason).slice(0, 300));
  }
  jevUsd = jev.usd;
  console.log(`total $${(usd + jevUsd).toFixed(2)} (model $${usd.toFixed(2)}, jev $${jevUsd.toFixed(3)})`);
  process.exit(0);
})().catch((e) => {
  console.error('ERR', String(e?.stack ?? e).slice(0, 800));
  process.exit(1);
});
