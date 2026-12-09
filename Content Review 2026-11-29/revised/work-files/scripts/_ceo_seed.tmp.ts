/** One-off (2026-11-29): queue CEO Chair locally reusing prod's fact sheet, editor notes and script (one line edited). Delete after. */
import fs from 'node:fs';
import path from 'node:path';
for (const line of fs.existsSync(path.join(process.cwd(), '.env.local')) ? fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/) : []) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
}

async function main() {
  if (process.env.EXPLAINERS_DB === 'supabase' || !/127\.0\.0\.1|localhost/.test(process.env.EXPLAINERS_DATABASE_URL ?? '')) throw new Error('not the local DB; stop');
  const dir = process.argv[2];
  const { explainersDb } = await import('@/lib/explainers/connection');
  const { loadSettings } = await import('@/lib/reel-ai-drama/settings');
  const { requestJob, addArtifact } = await import('@/lib/reel-ai-drama/production/jobs');
  const db = await explainersDb();
  const settings = { ...(await loadSettings(db)), per_reel_cap_usd: 10 };
  const req = await requestJob(db, { pitchId: '3422363e-b52f-4a07-a745-0e07d06f4a04', trigger: 'click', requestedBy: 'local-rebuild', settings });
  if (!req.ok) throw new Error(req.reason);
  const keep = async (kind: string, file: string) => {
    await addArtifact(db, { jobId: req.jobId, kind: kind as never, content: fs.readFileSync(path.join(dir, file), 'utf8') });
    await new Promise((r) => setTimeout(r, 50));
  };
  await keep('fact_sheet', 'fact_sheet.json');
  await keep('story_notes', 'story_notes.json');
  await keep('writer_draft', 'writer_draft.edited.json');
  console.log(JSON.stringify({ jobId: req.jobId, cap: settings.per_reel_cap_usd }));
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
