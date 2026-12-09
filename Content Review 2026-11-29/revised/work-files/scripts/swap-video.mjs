// Replace a prod drama video file in place (same storage path) and update its bytes. Usage: node swap-video.mjs <artifactId> <file>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Users/lucasfigueroa/HELIOS/CODE/The-Helios-Hub/package.json');
const pg = require('pg');
const { createClient } = require('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync('/Users/lucasfigueroa/HELIOS/CODE/The-Helios-Hub/.env.local', 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; }));
const [id, file] = process.argv.slice(2);
const db = new pg.Client({ connectionString: env.DATABASE_URL });
await db.connect();
const a = (await db.query("SELECT storage_path FROM reel_ai_drama.artifacts WHERE id=$1 AND kind='video' AND storage_location='bucket'", [id])).rows[0];
if (!a) throw new Error('no bucket video artifact ' + id);
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const { error } = await sb.storage.from('explainers').upload(a.storage_path, fs.readFileSync(file), { contentType: 'video/mp4', upsert: true });
if (error) throw new Error(error.message);
await db.query('UPDATE reel_ai_drama.artifacts SET bytes=$2 WHERE id=$1', [id, fs.statSync(file).size]);
console.log('swapped', a.storage_path, fs.statSync(file).size);
await db.end();
