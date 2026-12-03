// Full lab renders (Lucas, 2026-12-01: "pick two more held out topics ... and do FULL REEL RENDERS"; ~$33, cap $45).
// One topic per run: full-run.ts --front must have written full-run/<term>/ (Lesson, candidates, vote). This puts a
// topic row and a running job in the LOCAL explainers DB, stores the picked scene where production reads a picked
// analogy, and runs production runRenderJob with the worker's own deps, except the workspace: production's, then the
// lab brief (Lesson frame, ## Scene) and the lab instruction copies in director-v4/. Production files are untouched.
// Usage: env -u ANTHROPIC_API_KEY ... node --env-file=.env.local --import tsx render-lab.ts "<term>" [--cap 22]
// A rerun resumes the same job (render-job.json) from where its workspace stopped.
import fs from 'node:fs';
import path from 'node:path';
import { prepareWorkspace, RECIPE_PATH, skeletonWithoutOpener } from '@/lib/explainers/render/workspace';
import { ANALOGY_WRITER_VERSION } from '@/lib/explainers/ideas/generator';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const LAB = path.join(DIR, 'director-v4');
const term = process.argv[2];
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CAP = Number(arg('--cap') ?? 22);
const k = (t: string) => t.replace(/\W+/g, '-');
const OUT = path.join(DIR, 'full-run', k(term));
const LAB_FILES: [string, string][] = [
  ['story-design.md', '.claude/skills/faceless-explainer/references/story-design.md'],
  ['director-SKILL.md', '.claude/skills/helios-explainer-director/SKILL.md'],
  ['storyboard-skeleton.md', `${RECIPE_PATH}/storyboard-skeleton.md`],
  ['minimums.md', `${RECIPE_PATH}/minimums.md`],
  ['house-style.md', `${RECIPE_PATH}/house-style.md`],
  ['scene-builder.md', '.claude/skills/helios-explainer-director/scene-builder.md'],
  ['frame-worker.md', '.claude/skills/faceless-explainer/sub-agents/frame-worker.md'],
];
const log = (event: string, fields: Record<string, unknown> = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));

// The lab brief: production's, with the Lesson frame and the picked scene (same as full-run.ts).
const brief = (idea: any, pick: any, base: string) => {
  let b = base.replace(`Learning objective: ${idea.topic_scope}`, `What the reel covers: ${idea.topic_scope}`);
  b = b.replace('## Term', `## Lesson frame\nLesson: ${idea.payload}\nBest real example: ${idea.map_position}\n\n## Term`);
  const i = b.indexOf('## Analogy'); const j = b.indexOf('\n## ', i + 3);
  if (i < 0) throw new Error('BRIEF.md has no ## Analogy section to replace');
  const head = 'Stage the anchor scene from it; never swap in another.';
  const scene = pick.kind === 'scene'
    ? `## Scene\n\nKind: real scene (the picker chose it from both writers' candidates). ${head}\n\nName: ${pick.name}\n\n${pick.explanation}\n\nThe turn: ${pick.turn}\n`
    : `## Scene\n\nKind: analogy (the picker chose it from both writers' candidates). ${head}\n\n${b.slice(i, j).split('\n').slice(3).join('\n').trim()}\n`;
  return `${b.slice(0, i)}${scene}${j < 0 ? '' : b.slice(j)}`;
};

(async () => {
  if (!term) throw new Error('usage: render-lab.ts "<term>" [--cap 22]');
  const idea = JSON.parse(fs.readFileSync(path.join(OUT, 'lesson.json'), 'utf8'));
  const cands = JSON.parse(fs.readFileSync(path.join(OUT, 'candidates.json'), 'utf8'));
  const vote = JSON.parse(fs.readFileSync(path.join(OUT, 'vote.json'), 'utf8'));
  const pick = cands.find((c: any) => c.id === vote.pick);
  if (!pick) throw new Error('no pick in vote.json');

  const { explainersDb } = await import('@/lib/explainers/connection');
  const { addTopics, getJob } = await import('@/lib/explainers/repository');
  const { loadSettings } = await import('@/lib/explainers/settings');
  const { runRenderJob } = await import('@/lib/explainers/render/job');
  const { anthropicPictureVision } = await import('@/lib/explainers/render/picture');
  const { loadAgentQuery } = await import('@/lib/explainers/render/agent');
  const { artifactStoreFromEnv } = await import('@/lib/explainers/storage');
  const { anthropicIdeaModel } = await import('@/lib/explainers/ideas/generator');
  const { anthropic } = await import('@/lib/anthropic');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  if (!process.env.EXPLAINERS_DATABASE_URL?.trim()) throw new Error('EXPLAINERS_DATABASE_URL is not set: the lab renders only against the local DB');
  const db = await explainersDb();
  const settings = await loadSettings(db);

  const stateFile = path.join(OUT, 'render-job.json');
  let state: { topicId: string; jobId: string } | null = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
  if (!state) {
    const [topic] = await addTopics(db, [{ title: idea.topic_title, scope: idea.topic_scope, term, origin: 'manual', lessonPayload: idea.payload, lessonMap: idea.map_position }]);
    // Where production reads a picked analogy (topicAnalogy); a real scene rides in the same slot, by name.
    const picked = pick.kind === 'analogy' ? pick : { name: pick.name, explanation: pick.explanation, turn: pick.turn, kind: 'scene' };
    const note = { analogy: { version: ANALOGY_WRITER_VERSION, pick: 0, candidates: [{ analogy: picked, misses: [] }], lab: 'render-lab 2026-12-01' } };
    await db.query(`UPDATE explainers.topics SET jev_notes = $2::jsonb, status = 'queued', updated_at = now() WHERE id = $1`, [topic.id, JSON.stringify(note)]);
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model, started_at, stage)
       VALUES ($1, 'running', 'click', $2, $3, $4, $5, now(), 'claimed') RETURNING id`,
      [topic.id, settings.mode, CAP, settings.orchestrator_model, settings.frame_worker_model],
    );
    state = { topicId: topic.id, jobId: rows[0].id };
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 1));
    log('lab_job_created', state);
  } else {
    await db.query(`UPDATE explainers.jobs SET status = 'running' WHERE id = $1 AND status <> 'ok'`, [state.jobId]);
    log('lab_job_resumed', state);
  }
  const job = await getJob(db, state.jobId);
  if (!job) throw new Error(`job ${state.jobId} not found`);

  const prepare: typeof prepareWorkspace = (input) => {
    const ws = prepareWorkspace({ ...input, analogy: pick.kind === 'analogy' ? input.analogy : null });
    const bf = path.join(ws.projectDir, 'BRIEF.md');
    fs.writeFileSync(bf, brief(idea, pick, fs.readFileSync(bf, 'utf8')));
    for (const [from, to] of LAB_FILES) {
      let text = fs.readFileSync(path.join(LAB, from), 'utf8');
      if (from === 'storyboard-skeleton.md' && input.openerOn === false) text = skeletonWithoutOpener(text);
      const dest = path.join(ws.projectDir, to);
      if (!fs.existsSync(dest)) throw new Error(`lab file target missing: ${to}`);
      fs.writeFileSync(dest, text);
    }
    log('lab_workspace', { projectDir: ws.projectDir });
    return ws;
  };

  const jobsRoot = process.env.EXPLAINERS_JOBS_DIR || path.join(process.cwd(), '.explainers-local', 'jobs');
  const outcome = await runRenderJob(
    {
      db, query: await loadAgentQuery(), store: artifactStoreFromEnv(), jobsRoot,
      secrets: { anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '', heygenApiKey: process.env.HEYGEN_API_KEY ?? '' },
      analogy: { ideaModel: anthropicIdeaModel(anthropic), jevTransport: liveJevTransport },
      understanding: 'agent', pictureVision: anthropicPictureVision(anthropic), resume: true, prepare, log,
    },
    job,
  );
  log('lab_job_finished', { ...state, ...outcome });
  fs.writeFileSync(path.join(OUT, 'render-outcome.json'), JSON.stringify({ ...state, jobsRoot, outcome }, null, 1));
  process.exit(0);
})().catch((e) => { console.error('ERR', String(e?.stack ?? e).slice(0, 1200)); process.exit(1); });
