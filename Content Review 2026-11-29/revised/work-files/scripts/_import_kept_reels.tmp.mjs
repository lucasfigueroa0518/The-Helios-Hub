// One-off (2026-11-29): copy kept local Explainer / Reel AI Drama reels into prod as ready content.
// Copies idea + job + artifact rows (columns both DBs share), uploads file artifacts to the `explainers` bucket,
// optionally swapping in a revised video. Dry run by default; --apply writes.
// Usage: node scripts/_import_kept_reels.tmp.mjs <plan.json> [--apply]
// plan.json: [{ "type": "explainer"|"drama", "job_id": "...", "video": "/abs/revised.mp4" (optional), "topic_id": "prod topic id to attach to" (optional) }]
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const ROOT = '/Users/lucasfigueroa/HELIOS/CODE/The-Helios-Hub';
const APPLY = process.argv.includes('--apply');
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; }));
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const BUCKET = 'explainers';
const ROOTS = ['The-Helios-Hub', 'Helios-Hub-prompts', 'Helios-Hub-drama', 'Helios-Hub-reframe'].map((d) => path.join(ROOT, '..', d, '.explainers-local/storage'));
const findLocal = (p) => ROOTS.map((r) => path.join(r, p)).find((f) => fs.existsSync(f));

const local = new pg.Client({ connectionString: env.EXPLAINERS_DATABASE_URL });
const prod = new pg.Client({ connectionString: env.DATABASE_URL });
await local.connect(); await prod.connect();

async function cols(c, schema, table) {
  const { rows } = await c.query('SELECT column_name, data_type FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2', [schema, table]);
  return new Map(rows.map((r) => [r.column_name, r.data_type]));
}
const shared = {};
const jsonCols = {};
for (const [s, t] of [['explainers', 'topics'], ['explainers', 'jobs'], ['explainers', 'artifacts'], ['reel_ai_drama', 'pitches'], ['reel_ai_drama', 'jobs'], ['reel_ai_drama', 'artifacts']]) {
  const a = await cols(local, s, t), b = await cols(prod, s, t);
  shared[`${s}.${t}`] = [...a.keys()].filter((c) => b.has(c) && c !== 'seq');
  jsonCols[`${s}.${t}`] = new Set([...b].filter(([, ty]) => ty === 'json' || ty === 'jsonb').map(([c]) => c));
}
async function insert(table, row) {
  const c = shared[table].filter((k) => k in row);
  const sql = `INSERT INTO ${table} (${c.map((k) => `"${k}"`).join(',')}) VALUES (${c.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT (id) DO NOTHING`;
  if (APPLY) await prod.query(sql, c.map((k) => (row[k] !== null && jsonCols[table].has(k) ? JSON.stringify(row[k]) : row[k])));
}
async function upload(p, file) {
  if (!APPLY) return;
  const ct = p.endsWith('.mp4') ? 'video/mp4' : p.endsWith('.jpg') ? 'image/jpeg' : p.endsWith('.png') ? 'image/png' : p.endsWith('.json') ? 'application/json' : 'text/plain';
  const { error } = await sb.storage.from(BUCKET).upload(p, fs.readFileSync(file), { contentType: ct, upsert: true });
  if (error) throw new Error(`upload ${p}: ${error.message}`);
}

if (APPLY) await prod.query('BEGIN');
try {
  for (const item of plan) {
    const S = item.type === 'explainer' ? 'explainers' : 'reel_ai_drama';
    const ideaTable = item.type === 'explainer' ? 'topics' : 'pitches';
    const ideaCol = item.type === 'explainer' ? 'topic_id' : 'pitch_id';
    const job = (await local.query(`SELECT * FROM ${S}.jobs WHERE id=$1`, [item.job_id])).rows[0];
    if (!job || job.status !== 'ok') throw new Error(`no ok local job ${item.job_id}`);
    const idea = (await local.query(`SELECT * FROM ${S}.${ideaTable} WHERE id=$1`, [job[ideaCol]])).rows[0];
    if (item.topic_id) job[ideaCol] = item.topic_id;
    else {
      // Local research rows (sessions, searches, cells) are not in prod: drop references prod can't resolve.
      if (item.type === 'drama') {
        for (const [col, table] of [['session_id', 'sessions'], ['search_id', 'searches'], ['cell_id', 'cells']]) {
          if (idea[col] && !(await prod.query(`SELECT 1 FROM reel_ai_drama.${table} WHERE id=$1`, [idea[col]])).rows.length) idea[col] = null;
        }
      }
      await insert(`${S}.${ideaTable}`, { ...idea, status: item.type === 'explainer' ? 'rendered' : 'made' });
    }
    await insert(`${S}.jobs`, job);
    const arts = (await local.query(`SELECT * FROM ${S}.artifacts WHERE job_id=$1 ORDER BY created_at`, [item.job_id])).rows;
    let latestVideo = arts.filter((a) => a.kind === 'video').pop()?.id;
    let files = 0;
    for (const a of arts) {
      if (a.kind === 'video' && a.id !== latestVideo) continue;
      if (a.storage_path) {
        const src = a.kind === 'video' && item.video ? item.video : findLocal(a.storage_path);
        if (!src) { console.warn(`  skip missing file ${a.storage_path}`); continue; }
        await upload(a.storage_path, src); files++;
        if (a.kind === 'video') a.bytes = fs.statSync(src).size;
        a.storage_location = 'bucket';
      }
      await insert(`${S}.artifacts`, a);
    }
    console.log(`${APPLY ? 'imported' : 'would import'} ${item.type} ${idea.title ?? idea.term} job ${item.job_id.slice(0, 8)}: ${arts.length} artifacts, ${files} files${item.video ? ' (revised video)' : ''}${item.topic_id ? ` -> topic ${item.topic_id.slice(0, 8)}` : ''}`);
  }
  if (APPLY) await prod.query('COMMIT');
} catch (e) {
  if (APPLY) await prod.query('ROLLBACK');
  throw e;
} finally {
  await local.end(); await prod.end();
}
