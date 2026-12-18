/**
 * One-off backfill (Lucas, 2026-12-17: yes): the stored AI Drama reels that haven't posted get the shared master
 * (lib/reels/loudness.ts: -13 LUFS, -1.5 dBTP), the same one every new reel gets.
 *
 *   npx tsx --env-file=.env.local scripts/reel_ai_drama_relevel.ts            dry run: each reel downloaded, measured, mastered locally; nothing uploaded
 *   npx tsx --env-file=.env.local scripts/reel_ai_drama_relevel.ts --apply    upload: the original kept as video.pre-loudness.mp4 first, then overwritten
 *   --only <jobId prefix>   one reel        --out <dir>   where the local files go (default .explainers-local/relevel)
 *
 * Never touches a reel that posted or is publishing now, and skips one whose backup already exists (done before) or that
 * is already within 0.5 LU of the target. Code and ffmpeg only, no model. Video is copied, never re-encoded.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { dbQuery } from '@/lib/db';
import { ARTIFACT_BUCKET } from '@/lib/explainers/storage';
import { mediaBucket } from '@/lib/media-bucket';
import { backupKeyFor, RELEVEL_CANDIDATES_SQL, relevelDecision } from '@/lib/reel-ai-drama/relevel';
import { masterLoudness, measureArgs, parseMeasured } from '@/lib/reels/loudness';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const outDir = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1]! : '.explainers-local/relevel');

const loudnessOf = (f: string) => Number(parseMeasured(spawnSync('ffmpeg', measureArgs(f)).stderr.toString())?.input_i);
const durationOf = (f: string) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout.toString());

(async () => {
  const bucket = mediaBucket(ARTIFACT_BUCKET);
  const { rows } = await dbQuery<{ job_id: string; title: string; video: string | null; published: boolean; publishing: boolean }>(RELEVEL_CANDIDATES_SQL);
  fs.mkdirSync(outDir, { recursive: true });
  const tally: Record<string, number> = {};
  for (const r of rows) {
    if (only && !r.job_id.startsWith(only)) continue;
    const tag = `${r.title} (${r.job_id.slice(0, 8)})`;
    try {
      if (!r.video) {
        tally['skip:no-video'] = (tally['skip:no-video'] ?? 0) + 1;
        continue;
      }
      // The cheap checks first: a posted or publishing reel is never downloaded.
      const early = relevelDecision({ published: r.published, publishing: r.publishing, backupExists: false, lufs: 0 });
      if (early === 'skip:posted' || early === 'skip:publishing') {
        tally[early] = (tally[early] ?? 0) + 1;
        console.log(`${early.padEnd(16)} ${tag}`);
        continue;
      }
      const backupKey = backupKeyFor(r.video);
      const backupExists = await bucket.download(backupKey).then(() => true, () => false);
      const raw = path.join(outDir, `${r.job_id}.stored.mp4`);
      const out = path.join(outDir, `${r.job_id}.mp4`);
      if (!backupExists && !fs.existsSync(raw)) fs.writeFileSync(raw, await bucket.download(r.video));
      const before = backupExists ? NaN : loudnessOf(raw);
      const decision = relevelDecision({ published: r.published, publishing: r.publishing, backupExists, lufs: before });
      tally[decision] = (tally[decision] ?? 0) + 1;
      if (decision !== 'relevel') {
        console.log(`${decision.padEnd(16)} ${tag}${Number.isFinite(before) ? `: ${before.toFixed(1)} LUFS` : ''}`);
        continue;
      }
      fs.copyFileSync(raw, out);
      if (!masterLoudness(out)) throw new Error('the loudness master failed');
      const after = loudnessOf(out);
      if (Math.abs(durationOf(out) - durationOf(raw)) > 0.1) throw new Error(`length changed: ${durationOf(raw)}s -> ${durationOf(out)}s`);
      const line = `${tag}: ${before.toFixed(1)} -> ${after.toFixed(1)} LUFS`;
      if (!apply) {
        console.log(`dry              ${line}`);
        continue;
      }
      // The original first: never overwrite without it.
      await bucket.upload(backupKey, fs.readFileSync(raw), 'video/mp4');
      const kept = await bucket.download(backupKey);
      if (kept.length !== fs.statSync(raw).size) throw new Error('the backup did not upload whole; the original is untouched');
      await bucket.upload(r.video, fs.readFileSync(out), 'video/mp4');
      await dbQuery(`UPDATE reel_ai_drama.artifacts SET bytes = $2 WHERE job_id = $1::uuid AND storage_path = $3`, [r.job_id, fs.statSync(out).size, r.video]);
      console.log(`done             ${line}`);
    } catch (error) {
      tally.fail = (tally.fail ?? 0) + 1;
      console.log(`FAIL             ${tag}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`\n${apply ? 'applied' : 'dry run'}: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing to do'}`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
