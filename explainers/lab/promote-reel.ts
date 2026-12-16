// Copy one finished LOCAL lab reel into production's approval queue (Lucas, 2026-12-01: "Approval queue." for the
// procedural generation reel). Two runs:
//   export (local DB):  node --env-file=.env.local --import tsx promote-reel.ts export <localJobId> <out.json>
//   import (prod):      env -u EXPLAINERS_DATABASE_URL EXPLAINERS_DB=supabase EXPLAINERS_STORAGE=bucket \
//                       node --env-file=.env.local --import tsx promote-reel.ts import <out.json>
// Import writes one topic, one job (status ok, trigger click: it waits for Approve) and its artifacts; the video and
// caption groups are uploaded to the artifact bucket. Nothing is scheduled or posted.
import fs from 'node:fs';
import path from 'node:path';

const [mode, a, b] = process.argv.slice(2);
const FILE_KINDS = ['video', 'captions'];
const TEXT_KINDS = ['brief', 'script', 'storyboard', 'post_caption', 'audio_meta'];

(async () => {
  const { explainersDb } = await import('@/lib/explainers/connection');
  const db = await explainersDb();
  if (mode === 'export') {
    if (!process.env.EXPLAINERS_DATABASE_URL?.trim()) throw new Error('export reads the LOCAL db');
    const { rows: [job] } = await db.query<any>('SELECT * FROM explainers.jobs WHERE id = $1', [a]);
    const { rows: [topic] } = await db.query<any>('SELECT * FROM explainers.topics WHERE id = $1', [job.topic_id]);
    const { rows: arts } = await db.query<any>('SELECT kind, storage_path, content, bytes FROM explainers.artifacts WHERE job_id = $1 ORDER BY created_at', [a]);
    const root = process.env.EXPLAINERS_STORAGE_DIR || path.join(process.cwd(), '.explainers-local', 'storage');
    const latest = new Map<string, any>();
    for (const r of arts) if (TEXT_KINDS.includes(r.kind) || FILE_KINDS.includes(r.kind)) latest.set(r.kind, r);
    const out = [...latest.values()].map((r) => (FILE_KINDS.includes(r.kind) ? { kind: r.kind, file: path.join(root, r.storage_path), name: path.basename(r.storage_path) } : { kind: r.kind, content: r.content }));
    for (const o of out) if ('file' in o && !fs.existsSync(o.file!)) throw new Error(`missing file ${o.file}`);
    fs.writeFileSync(b, JSON.stringify({ job, topic, artifacts: out }, null, 1));
    console.log('exported', out.map((o) => o.kind).join(','));
  } else if (mode === 'import') {
    if (process.env.EXPLAINERS_DATABASE_URL?.trim() || process.env.EXPLAINERS_DB !== 'supabase' || process.env.EXPLAINERS_STORAGE !== 'bucket') throw new Error('import needs EXPLAINERS_DB=supabase, EXPLAINERS_STORAGE=bucket, no EXPLAINERS_DATABASE_URL');
    const { job, topic, artifacts } = JSON.parse(fs.readFileSync(a, 'utf8'));
    const { addTopics, addArtifact } = await import('@/lib/explainers/repository');
    const { artifactStoreFromEnv } = await import('@/lib/explainers/storage');
    const { withReelSpeed } = await import('@/lib/explainers/reel-speed');
    const { loadSettings } = await import('@/lib/explainers/settings');
    const { rows: dup } = await db.query<any>('SELECT id FROM explainers.topics WHERE title = $1', [topic.title]);
    if (dup.length) throw new Error(`prod already has a topic with this title: ${dup[0].id}`);
    const settings = await loadSettings(db);
    const [t] = await addTopics(db, [{ title: topic.title, scope: topic.scope, term: topic.term, origin: 'manual', lessonPayload: topic.lesson_payload, lessonMap: topic.lesson_map }]);
    await db.query(`UPDATE explainers.topics SET status = 'rendered', jev_notes = $2::jsonb, updated_at = now() WHERE id = $1`, [t.id, JSON.stringify(topic.jev_notes)]);
    const { rows: [j] } = await db.query<any>(
      `INSERT INTO explainers.jobs (topic_id, status, stage, trigger, mode, spend_usd, spend_cap_usd, orchestrator_model, frame_worker_model, requested_at, started_at, finished_at, handoff, cta)
       VALUES ($1, 'ok', 'caption', 'click', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [t.id, settings.mode, job.spend_usd, job.spend_cap_usd, job.orchestrator_model, job.frame_worker_model, job.requested_at, job.started_at, job.finished_at, job.handoff, job.cta],
    );
    const store = withReelSpeed(artifactStoreFromEnv());
    for (const art of artifacts) {
      if (art.file) {
        const put = await store.put(`jobs/${j.id}/${art.name}`, art.file);
        await addArtifact(db, { jobId: j.id, kind: art.kind, storagePath: put.storagePath, bytes: put.bytes, storageLocation: put.location ?? 'bucket' });
      } else {
        await addArtifact(db, { jobId: j.id, kind: art.kind, content: art.content });
      }
    }
    console.log(JSON.stringify({ topicId: t.id, jobId: j.id, mode: settings.mode, artifacts: artifacts.map((x: any) => x.kind) }));
  } else throw new Error('usage: export <jobId> <out.json> | import <out.json>');
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 800)); process.exit(1); });
