/**
 * One-off backfill (Lucas, 2026-12-17): the rendered Explainers reels waiting to post (topics.status 'rendered') get
 * the new finish (lib/explainers/render/finish.ts): the AI 101 card (frame 3) cut out, a hook sound from the
 * approved library on the first frame (strict rotation by job seq), and the shared -13 LUFS master.
 *
 * The stored video is already at REEL_SPEED, so the card's window (from the job's audio_meta: each voiced frame is
 * its paced voice plus the 0.15 s hold) is scaled by the speed the file shows (its length against the 1x music bed).
 *
 *   npx tsx --env-file=.env.local scripts/explainers_recut_pool.ts            dry run: every reel cut locally, checked, nothing uploaded
 *   npx tsx --env-file=.env.local scripts/explainers_recut_pool.ts --apply    upload: the original kept as video.pre-card-cut.mp4 first
 *   --only <jobId prefix>   one reel        --out <dir>   where the local files go (default .explainers-local/recut)
 *
 * Code and ffmpeg only, no model. A reel whose backup already exists is skipped (already done).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { dbQuery } from '@/lib/db';
import { finishArgs, hookGainDb, pickHook, probeFps, readHookLibrary, snapToFrame } from '@/lib/explainers/render/finish';
import { REEL_SPEED } from '@/lib/explainers/reel-speed';
import { ARTIFACT_BUCKET } from '@/lib/explainers/storage';
import { mediaBucket } from '@/lib/media-bucket';
import { masterLoudness, measureArgs, parseMeasured } from '@/lib/reels/loudness';

const HOLD = 0.15;
const BACKUP = 'video.pre-card-cut.mp4';
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const outDir = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1]! : '.explainers-local/recut');

type Voice = { frame: number; duration_s: number };
const durationOf = (f: string) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout.toString());
const loudnessOf = (f: string) => Number(parseMeasured(spawnSync('ffmpeg', measureArgs(f)).stderr.toString())?.input_i);

(async () => {
  const bucket = mediaBucket(ARTIFACT_BUCKET);
  const library = readHookLibrary();
  if (!library.length) throw new Error('the hook library is empty (explainers/design/sfx/hooks.json)');
  const { rows } = await dbQuery<{ term: string; jid: string; seq: string; meta: string; vid: string }>(
    `WITH r AS (SELECT t.term, (SELECT j.id FROM explainers.jobs j WHERE j.topic_id = t.id AND j.status = 'ok' ORDER BY j.finished_at DESC LIMIT 1) AS jid
                  FROM explainers.topics t WHERE t.status = 'rendered')
     SELECT r.term, r.jid::text AS jid, j.seq::text AS seq,
            (SELECT content FROM explainers.artifacts a WHERE a.job_id = r.jid AND a.kind = 'audio_meta' ORDER BY a.created_at DESC LIMIT 1) AS meta,
            (SELECT storage_path FROM explainers.artifacts a WHERE a.job_id = r.jid AND a.kind = 'video' ORDER BY a.created_at DESC LIMIT 1) AS vid
       FROM r JOIN explainers.jobs j ON j.id = r.jid ORDER BY r.term`,
  );
  fs.mkdirSync(outDir, { recursive: true });
  for (const r of rows) {
    if (only && !r.jid.startsWith(only)) continue;
    const tag = `${r.term} (${r.jid.slice(0, 8)})`;
    try {
      if (!r.meta || !r.vid) throw new Error('no audio_meta or video artifact');
      const backupKey = path.posix.join(path.posix.dirname(r.vid), BACKUP);
      if (await bucket.download(backupKey).then(() => true, () => false)) {
        console.log(`skip  ${tag}: ${BACKUP} exists, already cut`);
        continue;
      }
      const meta = JSON.parse(r.meta) as { bgm?: { duration_s?: number }; voices?: Voice[] };
      const voices = meta.voices ?? [];
      if (!voices.some((v) => v.frame === 3) || !voices.some((v) => v.frame === 4)) throw new Error(`frames ${voices.map((v) => v.frame).join(',')}: no card to cut`);
      const before = (n: number) => voices.filter((v) => v.frame < n).reduce((s, v) => s + v.duration_s + HOLD, 0);
      const raw = path.join(outDir, `${r.jid}.stored.mp4`);
      const out = path.join(outDir, `${r.jid}.mp4`);
      if (!fs.existsSync(raw)) fs.writeFileSync(raw, await bucket.download(r.vid));
      const stored = durationOf(raw);
      const speedOf = (oneX: number) => {
        const ratio = oneX / stored;
        return Math.abs(ratio - REEL_SPEED) < 0.03 ? REEL_SPEED : Math.abs(ratio - 1) < 0.03 ? 1 : NaN;
      };
      let speed = speedOf(meta.bgm?.duration_s ?? NaN);
      if (!Number.isFinite(speed)) {
        // Older reels: no bed length, or a bed that does not match the reel. The speed pass's 1x backup tells.
        const orig = path.join(outDir, `${r.jid}.orig-1x.mp4`);
        const origKey = path.posix.join(path.posix.dirname(r.vid), 'video.orig-1x.mp4');
        if (!fs.existsSync(orig)) await bucket.download(origKey).then((b) => fs.writeFileSync(orig, b), () => undefined);
        if (fs.existsSync(orig)) speed = speedOf(durationOf(orig));
      }
      if (!Number.isFinite(speed)) throw new Error(`cannot tell the stored speed (bed ${meta.bgm?.duration_s}s, video ${stored}s)`);
      const fps = probeFps(raw);
      const cut = { from: snapToFrame(before(3) / speed, fps), to: snapToFrame(before(4) / speed, fps) };
      const hook = pickHook(library, Number(r.seq), r.jid)!;
      const res = spawnSync('ffmpeg', finishArgs({ raw, out, cut, hook: { files: hook.files, gainsDb: hook.files.map((f) => hookGainDb(f)) } }));
      if (res.status !== 0) throw new Error(`ffmpeg: ${res.stderr.toString().slice(-300)}`);
      if (!masterLoudness(out)) throw new Error('the loudness master failed');
      const got = durationOf(out);
      const want = stored - (cut.to - cut.from);
      if (Math.abs(got - want) > 0.15) throw new Error(`length ${got.toFixed(2)}s, expected ${want.toFixed(2)}s`);
      const lufs = loudnessOf(out);
      for (const [name, t] of [['a', Math.max(0, cut.from - 0.4)], ['b', cut.from + 0.05]] as const) {
        spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'scale=180:-1', path.join(outDir, `${r.jid}.splice-${name}.jpg`)]);
      }
      const line = `${tag}: x${speed} card ${cut.from.toFixed(2)}-${cut.to.toFixed(2)}s, ${stored.toFixed(1)}s -> ${got.toFixed(1)}s, hook ${hook.id}, ${lufs.toFixed(1)} LUFS`;
      if (!apply) {
        console.log(`dry   ${line}`);
        continue;
      }
      await bucket.upload(backupKey, fs.readFileSync(raw), 'video/mp4');
      await bucket.upload(r.vid, fs.readFileSync(out), 'video/mp4');
      await dbQuery(`UPDATE explainers.artifacts SET bytes = $2 WHERE job_id = $1::uuid AND storage_path = $3`, [r.jid, fs.statSync(out).size, r.vid]);
      console.log(`done  ${line}`);
    } catch (error) {
      console.log(`FAIL  ${tag}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
