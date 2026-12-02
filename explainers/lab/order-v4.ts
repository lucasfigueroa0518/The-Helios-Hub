// The posting order v4 in the lab (Lucas, 2026-12-01): "it [should] make sense either chronologically or just in the
// general order sense at a high level. HOWEVER, if you just order it by topics then that risks our page going through
// stretches where all the explainers are about the same thing."
// Rule: production's weave (AI leads, cs evenly at its share, a topic never before what it requires), with one change:
// instead of always the next topic of a kind, take the earliest of the next WINDOW topics of that kind whose unit is
// not among the last GAP posts. So the high-level order holds (no topic jumps more than about WINDOW places), and one
// unit never runs back to back. Run directly to compare stretch measures.
import { weave } from '@/lib/explainers/ideas/curriculum';
import { SYLLABUS } from '@/lib/explainers/ideas/syllabus';
import { SYLLABUS_V4 } from './syllabus-v4';

export const WINDOW = 12;
export const GAP = 4;
type Placed = Parameters<typeof weave>[0][number];

export function weaveMixed(topics: readonly Placed[], window = WINDOW, gap = GAP): Placed[] {
  const queues = { ai: topics.filter((t) => t.kind !== 'cs'), cs: topics.filter((t) => t.kind === 'cs') };
  const share = queues.cs.length / Math.max(1, topics.length);
  const byTerm = new Map(topics.map((t) => [t.term.toLowerCase(), t]));
  const done = new Set<string>();
  const out: Placed[] = [];
  let cs = 0;
  const place = (t: Placed) => {
    if (done.has(t.term.toLowerCase())) return;
    done.add(t.term.toLowerCase());
    for (const r of t.requires) { const need = byTerm.get(r.toLowerCase()); if (need) place(need); }
    const q = queues[t.kind === 'cs' ? 'cs' : 'ai'];
    q.splice(q.indexOf(t), 1);
    if (t.kind === 'cs') cs++;
    out.push(t);
  };
  while (queues.ai.length || queues.cs.length) {
    const kind = queues.cs.length && (!queues.ai.length || cs < share * out.length) ? 'cs' : 'ai';
    const recent = new Set(out.slice(-gap).map((t) => t.unitId));
    const q = queues[kind];
    place(q.slice(0, window).find((t) => !recent.has(t.unitId)) ?? q[0]!);
  }
  return out;
}

// Rule v2 (the weave above pulls each kind in its own file order, so the cs-only privacy level lands in the first 30
// posts, ahead of Using AI well): levels overlap instead. Each level's topics spread evenly over a span STRETCH times
// its own length, centred where it sits in the file, so neighbouring levels mix and the levels still advance in
// order. Inside a level the units take turns. Then a topic is pulled ahead of anything it requires, and a back-to-back
// pair of one unit swaps with the next post from another unit.
export const STRETCH = 2;
export function weaveLevels(topics: readonly Placed[], stretch = STRETCH): Placed[] {
  const N = topics.length;
  const levels = [...new Set(topics.map((t) => t.level))];
  const target = new Map<Placed, number>();
  let c = 0;
  for (const lv of levels) {
    const mine = topics.filter((t) => t.level === lv);
    const units = [...new Set(mine.map((t) => t.unitId))].map((u) => mine.filter((t) => t.unitId === u));
    const turns: Placed[] = [];
    for (let i = 0; turns.length < mine.length; i++) for (const u of units) if (u[i]) turns.push(u[i]);
    const n = mine.length;
    const lo = Math.max(0, c - ((stretch - 1) * n) / 2), hi = Math.min(N, c + n + ((stretch - 1) * n) / 2);
    turns.forEach((t, i) => target.set(t, lo + ((i + 0.5) * (hi - lo)) / n));
    c += n;
  }
  const sorted = [...topics].sort((a, b) => target.get(a)! - target.get(b)!);
  const byTerm = new Map(topics.map((t) => [t.term.toLowerCase(), t]));
  const done = new Set<string>(); const out: Placed[] = [];
  const place = (t: Placed) => { if (done.has(t.term.toLowerCase())) return; done.add(t.term.toLowerCase()); for (const r of t.requires) { const need = byTerm.get(r.toLowerCase()); if (need) place(need); } out.push(t); };
  for (const t of sorted) place(t);
  const before = (a: Placed, b: Placed) => b.requires.some((r) => r.toLowerCase() === a.term.toLowerCase());
  for (let i = 1; i < out.length; i++) {
    if (out[i].unitId !== out[i - 1].unitId) continue;
    const j = out.findIndex((t, k) => k > i && t.unitId !== out[i].unitId && !out.slice(i, k).some((x) => before(x, t)) && t.unitId !== out[i - 1].unitId);
    if (j > 0 && j - i <= 3 && !out.slice(i, j).some((x) => before(x, out[j]))) { const [t] = out.splice(j, 1); out.splice(i, 0, t); }
  }
  return out;
}

// Rule v3: v2's overlapping levels set each topic's place, then the posts are dealt one at a time: the earliest-placed
// topic among the next LOOK whose prerequisites are out, whose unit is not among the last GAP3 posts, and that keeps
// any 10 posts to at most MAX_UNIT of one unit and MAX_CS computer-science topics. None fits: the earliest ready one.
export const LOOK = 25, GAP3 = 3, MAX_UNIT = 3, MAX_CS = 6;
export function weaveDealt(topics: readonly Placed[], stretch = STRETCH): Placed[] {
  const queue = weaveLevels(topics, stretch);
  const names = new Set(topics.map((t) => t.term.toLowerCase()));
  const out: Placed[] = []; const done = new Set<string>();
  const ready = (t: Placed) => t.requires.every((r) => !names.has(r.toLowerCase()) || done.has(r.toLowerCase()));
  while (queue.length) {
    const last10 = out.slice(-9);
    const fits = (t: Placed) => ready(t) && !out.slice(-GAP3).some((x) => x.unitId === t.unitId)
      && last10.filter((x) => x.unitId === t.unitId).length < MAX_UNIT
      && (t.kind !== 'cs' || last10.filter((x) => x.kind === 'cs').length < MAX_CS);
    const look = queue.slice(0, LOOK);
    const t = look.find(fits) ?? queue.find(ready)!;
    queue.splice(queue.indexOf(t), 1); done.add(t.term.toLowerCase()); out.push(t);
  }
  return out;
}

const flat = (s: typeof SYLLABUS) => s.flatMap((l) => l.units.flatMap((u) => u.topics.map((t) => ({ ...t, level: l.level, levelName: l.name, unitId: `${l.level}:${u.id}`, unitName: u.name }))));

export function measure(order: Placed[], file: Placed[]) {
  let run = 1, maxRun = 1, max10 = 0, maxMove = 0;
  for (let i = 1; i < order.length; i++) { run = order[i].unitId === order[i - 1].unitId ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
  for (let i = 0; i + 10 <= order.length; i++) { const c: Record<string, number> = {}; for (const t of order.slice(i, i + 10)) c[t.unitId] = (c[t.unitId] ?? 0) + 1; max10 = Math.max(max10, ...Object.values(c)); }
  const fileRank = new Map(file.map((t, i) => [t.term, i]));
  for (const [i, t] of order.entries()) maxMove = Math.max(maxMove, Math.abs(i - fileRank.get(t.term)!));
  return { maxRun, max10, maxMove };
}

if (process.argv[1]?.endsWith('order-v4.ts')) {
  const v3 = flat(SYLLABUS); const v4 = flat(SYLLABUS_V4);
  const row = (name: string, o: Placed[], f: Placed[]) => { const m = measure(o, f); console.log(`${name}: longest run of one unit ${m.maxRun}; most of one unit in any 10 posts ${m.max10}; furthest any topic moves from file order ${m.maxMove}`); };
  row('v3 today (production weave)', weave(v3), v3);
  row('v4, production weave', weave(v4), v4);
  row(`v4, mixed weave (window ${WINDOW}, gap ${GAP})`, weaveMixed(v4), v4);
  if (process.argv.includes('--list')) for (const [i, t] of weaveMixed(v4).entries()) console.log(`${i + 1}. ${t.term} — ${t.unitName}`);
}
