// Score the 6 systems against Lucas's marks. Ratings come from the artifact db, saved with ArtifactData list
// out_dir to <dir>/ratings/<key>.json. Usage: node .tmp/analogy-lab/score.mjs <ratings-dir>
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const RDIR = path.join(process.argv[2], 'ratings');
const SYSTEMS = (process.argv[4] ?? 'A1,A2,A3,B1,B2,B3').split(',');
const RES = process.argv[3] ?? 'results';
const tally = Object.fromEntries(SYSTEMS.map((s) => [s, { best: 0, ok: 0, miss: 0, none: 0 }]));
const writer = { A: { hasBest: 0, hasOk: 0, best: 0, ok: 0 }, B: { hasBest: 0, hasOk: 0, best: 0, ok: 0 } };
const truthKilled = [];
let rated = 0;
const rows = [];
for (const f of fs.readdirSync(path.join(DIR, RES))) {
  const r = JSON.parse(fs.readFileSync(path.join(DIR, RES, f), 'utf8'));
  const file = path.join(RDIR, `${f}`);
  if (!fs.existsSync(file)) continue;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const m = raw.data ?? raw;
  if (!m.best) continue;
  rated++;
  const good = new Set([m.best, ...(m.ok ?? [])]);
  for (const w of ['A', 'B']) {
    const ids = r.candidates.filter((c) => c.writer === w).map((c) => c.id);
    if (ids.includes(m.best)) { writer[w].hasBest++; writer[w].best++; }
    if (ids.some((i) => good.has(i))) writer[w].hasOk++;
    writer[w].ok += ids.filter((i) => good.has(i)).length;
  }
  for (const c of r.candidates) if (good.has(c.id) && c.truth_fails.length) truthKilled.push(`${r.topic.term}: ${c.name} (${c.id === m.best ? 'best' : 'ok'}; ${c.truth_fails.join(', ')})`);
  const line = [r.topic.term.padEnd(20)];
  for (const s of SYSTEMS) {
    const p = r.systems[s]?.pick;
    const k = !p ? 'none' : p === m.best ? 'best' : good.has(p) ? 'ok' : 'miss';
    tally[s][k]++;
    line.push(`${s}:${k}`);
  }
  rows.push(line.join(' '));
}
console.log(`${rated} topics rated\n`);
console.log(rows.join('\n'));
console.log('\nsystem  best  best-or-ok  miss  none');
for (const s of SYSTEMS) { const t = tally[s]; console.log(`${s}      ${t.best}     ${t.best + t.ok}           ${t.miss}     ${t.none}`); }
console.log(`\nwriter A: your best in its 5 on ${writer.A.hasBest}/${rated}; something you'd accept on ${writer.A.hasOk}/${rated}; ${writer.A.ok} accepted candidates in all`);
console.log(`writer B: your best in its 5 on ${writer.B.hasBest}/${rated}; something you'd accept on ${writer.B.hasOk}/${rated}; ${writer.B.ok} accepted candidates in all`);
console.log(`\ntruth filter removed ${truthKilled.length} candidates you marked:${truthKilled.map((x) => `\n- ${x}`).join('')}`);
