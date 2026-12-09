// One-off (2026-11-29): copy prod pitch 3422363e (CEO Chair) into the local DB, shared columns only.
import pg from 'pg';
import fs from 'node:fs';

const env = (f) => Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; }));
const prod = new pg.Client({ connectionString: env('../The-Helios-Hub/.env.local').DATABASE_URL });
const local = new pg.Client({ connectionString: env('.env.local').EXPLAINERS_DATABASE_URL });
await prod.connect(); await local.connect();
const cols = async (c) => new Map((await c.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='reel_ai_drama' AND table_name='pitches'")).rows.map((r) => [r.column_name, r.data_type]));
const a = await cols(prod), b = await cols(local);
const row = (await prod.query("SELECT * FROM reel_ai_drama.pitches WHERE id='3422363e-b52f-4a07-a745-0e07d06f4a04'")).rows[0];
for (const [col, t] of [['session_id', 'sessions'], ['search_id', 'searches'], ['cell_id', 'cells']]) {
  if (row[col] && !(await local.query(`SELECT 1 FROM reel_ai_drama.${t} WHERE id=$1`, [row[col]])).rows.length) row[col] = null;
}
row.status = 'pooled';
const c = [...a.keys()].filter((k) => b.has(k) && k !== 'seq');
await local.query(`INSERT INTO reel_ai_drama.pitches (${c.map((k) => `"${k}"`).join(',')}) VALUES (${c.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT (id) DO NOTHING`,
  c.map((k) => (row[k] !== null && /json/.test(b.get(k)) ? JSON.stringify(row[k]) : row[k])));
console.log('copied', row.title, '| central_player', row.central_player_id ?? null, '| local-only cols:', [...b.keys()].filter((k) => !a.has(k)).join(','));
await prod.end(); await local.end();
