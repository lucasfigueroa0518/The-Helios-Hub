// The lab picker (Lucas, 2026-12-01): best of 9. PICKER_V8 scores the candidates on its own shuffled order each run;
// a run's vote goes to its highest lesson + ease total. Stop as soon as one candidate has 5 votes. Runs go out in
// waves of exactly as many as the leader still needs, so a clear winner costs 5 runs. If 9 runs end with no one at 5
// (three or more candidates split the vote), the most votes wins; a tie goes to the higher mean total.
import { ideaUsd, structuredJson } from '@/lib/explainers/ideas/generator';
import { analogyText } from '@/lib/explainers/ideas/analogy';
import { cachedSystemText } from '@/lib/anthropic-cache';
import { PICK_SCHEMA, PICKER_V8 } from './prompts8';

export const BEST_OF = 9;
export const TO_WIN = Math.floor(BEST_OF / 2) + 1;
const seeded = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; };
const candText = (c: any) => (c.kind === 'scene' ? `${c.name}\n${c.explanation}\nThe turn: ${c.turn}` : analogyText(c));

export type Vote = { pick: string | null; ranking: string[]; votes: Record<string, number>; mean: Record<string, number>; runs: number; usd: number };

/** lines: the topic block the writers saw (Concept, Covers, Lesson, Title). alive: candidates with id, kind and text. */
export async function pickBestOf9(client: any, term: string, lines: string, alive: any[], overCap: () => boolean): Promise<Vote> {
  if (alive.length < 2) return { pick: alive[0]?.id ?? null, ranking: alive.map((c) => c.id), votes: {}, mean: {}, runs: 0, usd: 0 };
  const votes: Record<string, number> = {}; const sum: Record<string, number> = {};
  let runs = 0; let usd = 0;
  const one = async (r: number) => {
    if (overCap()) throw new Error('spend cap reached');
    const rnd = seeded(`${term}|vote|${r}`);
    const sh = [...alive];
    for (let k = sh.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [sh[k], sh[j]] = [sh[j], sh[k]]; }
    const L = sh.map((c, k) => ({ ...c, letter: String.fromCharCode(65 + k) }));
    const m = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 16000, system: cachedSystemText(PICKER_V8), messages: [{ role: 'user', content: `${lines}\n\n${L.map((c) => `Candidate ${c.letter}:\n${candText(c)}`).join('\n\n')}` }], output_config: { format: { type: 'json_schema', schema: PICK_SCHEMA } } });
    usd += ideaUsd({ usage: m.usage, model: m.model } as never);
    const out = structuredJson(m, 'vote') as any;
    const totals: Record<string, number> = {};
    for (const c of L) { const s = (out.scores ?? []).find((y: any) => String(y.letter).trim().toUpperCase().replace(/^CANDIDATE /, '') === c.letter); totals[c.id] = s ? s.lesson + s.ease : 0; }
    return totals;
  };
  const lead = () => Math.max(0, ...Object.values(votes));
  while (runs < BEST_OF && lead() < TO_WIN) {
    const wave = Math.min(TO_WIN - lead(), BEST_OF - runs);
    const got = await Promise.all(Array.from({ length: wave }, (_, k) => one(runs + k)));
    runs += wave;
    for (const totals of got) {
      const best = Object.keys(totals).sort((a, b) => totals[b] - totals[a])[0];
      votes[best] = (votes[best] ?? 0) + 1;
      for (const [id, v] of Object.entries(totals)) sum[id] = (sum[id] ?? 0) + v;
    }
  }
  const ranking = alive.map((c) => c.id).sort((a, b) => (votes[b] ?? 0) - (votes[a] ?? 0) || (sum[b] ?? 0) - (sum[a] ?? 0));
  return { pick: ranking[0], ranking, votes, mean: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / runs])), runs, usd };
}
