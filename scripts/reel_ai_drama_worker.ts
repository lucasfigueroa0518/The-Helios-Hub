/**
 * Reel AI Drama worker (planning/AI Mini Docs/HUB-WIRING-CONTRACT.md §7.1 item 4). Every poll: run a person's queued
 * Develop / Calibrate click; then at most one queued one-box AI Drama seed (one-box seeding v2: producer-seed@1, checked at
 * once, lib/seed/one-box/workers/drama.ts); the refill in every state (settings standard D16): once per New York day, tend the pool,
 * and once a week the development session on its refill cap; while the type makes posts (Approval or Live), the
 * nightly fill from DRAMA_NIGHT_HOUR_NY (lib/reel-ai-drama/night.ts); in Approval or Live (holdsSlots, contract §4.3),
 * book approved reels; then the next production job, one at a time. A night job that finishes ok books today's next
 * open slot unapproved (Approval or Live). Posting: only while AI Drama is Live (D16) and the shared publisher does not drive
 * AI Drama (publisher_mode off or shadow), this worker releases due slots, posts one attempt at a time and reads
 * insights, as the explainers worker does; with publisher_mode live it stands down. Every job spends up to the
 * per-reel cap, so the worker runs only with --yes.
 *
 *   npx tsx scripts/reel_ai_drama_worker.ts                # estimate only
 *   npx tsx scripts/reel_ai_drama_worker.ts --yes          # loop: poll every 15s
 *   npx tsx scripts/reel_ai_drama_worker.ts --yes --once   # run the next queued job, then exit
 *
 * Database: EXPLAINERS_DATABASE_URL or EXPLAINERS_DB=supabase (a PGlite folder belongs to the dev server). The schema
 * must already be applied (`npm run db:reel-ai-drama`); the worker never runs DDL in production. Jobs need
 * ANTHROPIC_API_KEY and HEYGEN_API_KEY; without them the worker claims no job. Host: REEL_AI_DRAMA_LOCAL_DIR roots
 * logs and job files; EXPLAINERS_STORAGE=bucket is needed for anything to be booked or posted. Never deployed
 * without Lucas's OK.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Query } from '@/lib/social/store/pg';

for (const line of fs.existsSync(path.join(process.cwd(), '.env.local')) ? fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/) : []) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}

function log(message: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), component: 'reel-ai-drama-worker', message, ...fields }));
}

const POLL_MS = 15_000;
/** How many times one worker puts a job back after an outage outlasted every wait. Each try resumes from what it already paid for. */
const OUTAGE_RESUMES = 2;
/** The night is re-checked at most this often (it runs once a New York day; a skipped night re-checks cheaply). */
const NIGHT_EVERY_MS = 15 * 60_000;
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

// One stray promise must not take the worker, and the render running in it, down.
process.on('unhandledRejection', (reason) => log('unhandled_rejection', { error: errorText(reason) }));

async function main(): Promise<void> {
  const once = process.argv.includes('--once');
  if (!process.env.EXPLAINERS_DATABASE_URL?.trim() && process.env.EXPLAINERS_DB !== 'supabase') {
    log('missing_env', { name: 'EXPLAINERS_DATABASE_URL or EXPLAINERS_DB=supabase' });
    process.exit(1);
  }
  const { explainersDb } = await import('@/lib/explainers/connection');
  const { ensureReelAiDramaSchema } = await import('@/lib/reel-ai-drama/schema');
  const { loadSettings, saveSetting } = await import('@/lib/reel-ai-drama/settings');
  const { holdAwake } = await import('@/lib/reel-ai-drama/render/runner');
  const { resilientDb, waitForNetwork, withRetry } = await import('@/lib/reel-ai-drama/retry');
  const { dramaJobsDir, dramaLocalDir } = await import('@/lib/reel-ai-drama/local-dir');
  // Started offline (or woken into an outage), the worker waits for the database instead of dying.
  const db = resilientDb(await withRetry(() => explainersDb(), undefined));
  // Production never runs DDL here: a missing schema stops the worker with the command that applies it.
  await ensureReelAiDramaSchema(db);
  const settings = await loadSettings(db);
  const { rows } = await db.query<{ n: unknown }>("SELECT count(*) AS n FROM reel_ai_drama.jobs WHERE status = 'queued'");
  const queued = Number(rows[0]?.n ?? 0);
  console.log(
    `Estimate: ${queued} queued job(s), each up to $${settings.per_reel_cap_usd.toFixed(2)} (≤ $${(queued * settings.per_reel_cap_usd).toFixed(2)} now). ` +
      (settings.auto
        ? `Generate is on: up to ${settings.daily_render_cap} job(s) a day (≤ $${settings.daily_spend_cap_usd.toFixed(2)} a day).`
        : 'Paused: no night fill; only queued jobs and clicks make reels.') +
      ` The pool competes in every state: every 10 PM at least ${settings.ideas_per_night} new pitches, more while it holds fewer than ${settings.pool_refill_below}, then the best are kept (≤ $${settings.nightly_dev_cap_usd.toFixed(2)} a night, and its refill cap pool_refill_cap_usd).`,
  );
  if (!process.argv.includes('--yes')) {
    console.log('Not run. Pass --yes to start the worker.');
    return;
  }

  const anthropicApiKey = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  const heygenApiKey = process.env.HEYGEN_API_KEY?.trim() ?? '';
  if (!anthropicApiKey) log('jobs_disabled', { reason: 'ANTHROPIC_API_KEY is not set' });
  if (!heygenApiKey) log('jobs_disabled', { reason: 'HEYGEN_API_KEY is not set' });

  const { artifactStoreFromEnv } = await import('@/lib/explainers/storage');
  const { claimNextJob, failStaleJobs, harnessFailureStreak, requeueJob } = await import('@/lib/reel-ai-drama/production/jobs');
  const { runJob } = await import('@/lib/reel-ai-drama/production/run');
  const { nightlyTick } = await import('@/lib/reel-ai-drama/production/schedule');
  const { liveProductionDeps, liveScheduleDeps, runLiveCalibration, runLiveDevelopment } = await import('@/lib/reel-ai-drama/production/live');
  const { afterDramaJob, failStaleDramaRequests, runNextDramaRequest } = await import('@/lib/reel-ai-drama/requests');
  const { runDramaNight, tendPoolOncePerDay } = await import('@/lib/reel-ai-drama/night');
  const { DRAMA_NIGHT_HOUR_NY } = await import('@/lib/reel-ai-drama/publish/config');
  const { dramaHoldsSlots, dramaPublishingLive, dramaReleaseDue, scheduleApprovedDrama } = await import('@/lib/reel-ai-drama/publish/schedule');
  const { claimAndCarryDrama } = await import('@/lib/reel-ai-drama/publish/publish');
  const { pollDramaInsights } = await import('@/lib/reel-ai-drama/publish/insights');
  const { DRAMA_INSIGHTS_HOUR_NY, DRAMA_INSIGHTS_MINUTE_NY } = await import('@/lib/reel-ai-drama/publish/config');
  const { publisherOwnsPublishing } = await import('@/lib/publishing/publisher');
  const { createLiveReelClient, metaConfigured } = await import('@/lib/explainers/publish/meta');
  const { createExplainerInsightsClient } = await import('@/lib/explainers/publish/insights');
  const { signArtifact } = await import('@/lib/explainers/storage');
  const { nextRunAt } = await import('@/lib/instagram/clock');
  const { tendPool } = await import('@/lib/reel-ai-drama/development/pool');
  const { readDramaGate } = await import('@/lib/reel-ai-drama/gate');
  const { liveDramaSeedDeps } = await import('@/lib/reel-ai-drama/production/live');
  const { dramaPollSteps, runPollPass } = await import('@/lib/reel-ai-drama/worker-poll');

  const storage = process.env.EXPLAINERS_STORAGE?.trim() === 'bucket' ? 'bucket' : 'local';
  log('storage', { storage, localDir: dramaLocalDir(), jobsDir: dramaJobsDir() });
  if (storage !== 'bucket') log('storage_local_only', { note: 'Videos stay on this disk: nothing this worker makes can be booked or published (set EXPLAINERS_STORAGE=bucket).' });

  const store = artifactStoreFromEnv();
  // The VM daemon is the only one: anything still running at boot died with the previous process, so fail it now
  // (age 0; a failed job resumes from what it paid for). --once may run beside the daemon (local parallel workers),
  // so it keeps the 12 h backstop and never kills a live job (CI-33).
  const startupAge = once ? undefined : 0;
  const stale = await failStaleJobs(db, 'Worker restarted while this job was running.', startupAge);
  if (stale) log('stale_jobs_failed', { count: stale });
  const staleRequests = await failStaleDramaRequests(db, startupAge);
  if (staleRequests) log('stale_requests_failed', { count: staleRequests });

  // Finished jobs' folders leave the disk once their files are in the bucket (production/disk.ts).
  const { sweepJobFolders } = await import('@/lib/reel-ai-drama/production/disk');
  const sweep = async () => {
    if (storage !== 'bucket') return;
    try {
      const removed = await sweepJobFolders(db, dramaJobsDir());
      if (removed.length) log('job_folders_removed', { count: removed.length, jobIds: removed });
    } catch (error) {
      log('job_folder_sweep_failed', { error: errorText(error) });
    }
  };
  await sweep();

  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      stopping = true;
      log('shutdown_requested', { signal });
    });
  }

  // AI Drama Targeted Revisions (the social worker leaves these rows alone: a scene render is heavy and runs in the
  // job folders on this machine). The revisions log is in the main database, so this runs only when drama shares it.
  const revisionsShared = process.env.EXPLAINERS_DB === 'supabase' && !process.env.EXPLAINERS_DATABASE_URL?.trim();
  const revisionsFilter = { only: 'reel_ai_drama' } as const;
  if (!revisionsShared) log('revisions_off', { reason: 'AI Drama keeps its own database, so its revisions are refused.' });
  {
    const { socialQuery } = await import('@/lib/social/store');
    const { startUpRevisions } = await import('@/lib/revisions/worker');
    // The daemon is the only one: a row of ours still `running` died with the previous process (never in --once).
    if (!once) await startUpRevisions({ query: revisionsShared ? socialQuery : null, filter: revisionsFilter, log });
  }
  let revisionsClient: ReturnType<typeof import('@/lib/anthropic-client').newAnthropic> | null = null;
  const anthropicClient = async () => (revisionsClient ??= (await import('@/lib/anthropic-client')).newAnthropic());
  let lastRevisionsError: string | null = null;
  const revisionsStep = async (): Promise<void> => {
    if (!revisionsShared || !anthropicApiKey) return;
    const [{ socialQuery }, { claimAndRunRevisions }] = await Promise.all([import('@/lib/social/store'), import('@/lib/revisions/worker')]);
    const release = holdAwake();
    try {
      await claimAndRunRevisions({
        q: await socialQuery(),
        complete: async (req) => {
          const res = await (await anthropicClient()).messages.create({ model: req.model, max_tokens: req.max_tokens, system: req.system, messages: req.messages });
          return { text: res.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), usage: res.usage };
        },
        agent: async (req) => (await import('@/lib/revisions/agent')).anthropicAgentClient(await anthropicClient())(req),
        fetchFile: async (v, f) => (await import('@/lib/revisions/fetch-file-live')).liveFetchFile(v, f),
        notify: async (m) => log('revision_notice', { message: m }),
        now: () => new Date(),
        log,
        max: 1,
        filter: revisionsFilter,
      });
    } catch (error) {
      const text = errorText(error);
      if (text !== lastRevisionsError) log('revisions_claim_failed', { error: text });
      lastRevisionsError = text;
    } finally {
      release();
    }
  };

  const resumes = new Map<string, number>();
  const runNext = async (): Promise<boolean> => {
    if (!anthropicApiKey || !heygenApiKey) return false;
    const job = await claimNextJob(db);
    if (!job) return false;
    log('job_claimed', { jobId: job.id, pitchId: job.pitch_id, capUsd: job.spend_cap_usd, trigger: job.trigger });
    const deps = await liveProductionDeps({ db, store, secrets: { anthropicApiKey, heygenApiKey }, log: (event, fields) => log(event, fields) });
    // A Mac host stays awake for the job (a no-op off darwin; released even if the job throws).
    const release = holdAwake();
    try {
      const outcome = await runJob(deps, job);
      log('job_done', { jobId: job.id, ...outcome });
      if (outcome.status === 'ok') {
        try {
          const after = await afterDramaJob(db, job);
          log('job_delivered', { jobId: job.id, caption: after.caption, booked: after.booked });
        } catch (error) {
          log('job_delivery_failed', { jobId: job.id, error: errorText(error) });
        }
      }
      const tried = resumes.get(job.id) ?? 0;
      if (outcome.status === 'failed' && outcome.failureClass === 'network' && tried < OUTAGE_RESUMES) {
        resumes.set(job.id, tried + 1);
        await waitForNetwork();
        log('job_resuming_after_outage', { jobId: job.id, requeued: await requeueJob(db, job.id) });
      } else if (outcome.status === 'failed' && (await harnessFailureStreak(db)) >= 2 && (await loadSettings(db)).auto) {
        // Two harness failures in a row: automatic runs stop until someone repairs it and turns Generate back on.
        await saveSetting(db, 'auto', false);
        log('auto_stopped', { reason: 'two jobs in a row failed outside the story', jobId: job.id });
      }
    } finally {
      release();
      await sweep();
    }
    return true;
  };

  if (once) {
    if (!(await runNext())) log('nothing_queued');
    return;
  }

  const nyHour = (at: Date) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false }).format(at)) % 24;
  let nightCheckedAt = 0;
  let lastNight = '';
  let mismatchDay = '';
  let lastRefill = '';
  const schedule = liveScheduleDeps(db, (event, fields) => log(event, fields));
  /** With publisher_mode 'live' (and its heartbeat naming AI Drama) the shared publisher releases, posts and reads insights. */
  const standDown = () => publisherOwnsPublishing((text, params) => db.query(text, params) as never, 'reel_ai_drama');
  const nextInsights = () => nextRunAt(new Date(), DRAMA_INSIGHTS_HOUR_NY, DRAMA_INSIGHTS_MINUTE_NY);
  let insightsAt = nextInsights();
  // One-box AI Drama seeds (one-box seeding v2): the q is this database (social_hub lives beside reel_ai_drama).
  const seedQuery: Query = (text, params) => db.query(text, params as unknown[]) as never;
  while (!stopping) {
    const now = new Date();
    await runPollPass(
      [...dramaPollSteps({
        // A person's Develop / Calibrate click, queued by the app.
        requests: async () => {
          if (!anthropicApiKey) return;
          const done = await runNextDramaRequest(db, { develop: (d) => runLiveDevelopment(d, 'click'), calibrate: (d) => runLiveCalibration(d) });
          if (done) log('request_done', { id: done.id, kind: done.kind, status: done.status, error: done.error });
        },
        // A person's one-box seed: at most one a poll, claimed and checked at once (its own ledger and tonight's cap).
        seeds: async () => {
          if (!anthropicApiKey) return;
          // Loaded here, so a module that fails to load fails only this step, never the worker.
          const { runClaimedSeed } = await import('@/lib/seed/one-box/workers');
          const seeded = await runClaimedSeed({
            q: seedQuery, runner: 'drama', deps: { drama: () => liveDramaSeedDeps(db) },
            log: (message, err) => log('seed_error', { message, error: err instanceof Error ? err.stack ?? err.message : String(err) }),
          });
          if (seeded) log('seed_done', { id: seeded.id });
        },
        // Once a New York day, whatever Generate says: re-rank and retire stale news (no model call).
        tendPool: async () => {
          const tended = await tendPoolOncePerDay(db, async () => tendPool(db, await loadSettings(db), now), now);
          if (tended) log('pool_tended', tended);
        },
        // The make step follows the state (D16): the night fill runs only in Approval or Live.
        night: async () => {
          const gate = await readDramaGate(db).catch(() => null);
          if (!gate || nyHour(now) < DRAMA_NIGHT_HOUR_NY || Date.now() - nightCheckedAt < NIGHT_EVERY_MS) return;
          nightCheckedAt = Date.now();
          // Once a New York day, so the log names it without repeating every check.
          const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
          if (gate.mismatch && mismatchDay !== day) {
            mismatchDay = day;
            log('state_mismatch', { vertical: 'reel_ai_drama', state: gate.state });
          }
          if (!gate.makes) return;
          const night = await runDramaNight({ db, now, gate, log: (event, fields) => log(event, fields) });
          const key = JSON.stringify(night.status === 'skipped' ? night : { status: night.status });
          if (key !== lastNight || night.status !== 'skipped') log('night', night as unknown as Record<string, unknown>);
          lastNight = key;
        },
        refill: async () => {
          // The nightly development session is the refill: every state, on its refill cap (D14, D16; MD-156).
          const tick = await nightlyTick(schedule, now);
          // One line a night: the run, or why tonight's refill was skipped (repeat polls in the window stay quiet).
          if (tick.development === 'not_yet' || tick.development === 'already_ran') return;
          const key = `${tick.nightStart}:${tick.development}`;
          if (key !== lastRefill) log('refill_tick', tick as unknown as Record<string, unknown>);
          lastRefill = key;
        },
        // Approved reels onto their own day still ahead in Approval and Live (holdsSlots, contract §4.3; never one sent back
        // to Made, D18; one whose day passed waits for the night's ring, slot ring R1);
        // then, unless the shared publisher drives AI Drama, due slots into attempts and one attempt to Instagram, only while
        // Live (D16; Generate off with Live on reads as paused).
        publish: async () => {
          if (!(await dramaHoldsSlots(db))) return;
          const booked = await scheduleApprovedDrama(db, now);
          if (booked) log('approved_booked', { count: booked });
          if (!(await dramaPublishingLive(db))) return;
          if (await standDown()) return;
          const released = await dramaReleaseDue(db);
          if (released) log('schedule_due', { released });
          if (!metaConfigured()) return;
          const posted = await claimAndCarryDrama({ db, meta: createLiveReelClient(), signVideo: signArtifact });
          if (posted) log('publish_complete', { ...posted });
        },
        insights: async () => {
          if (now < insightsAt) return;
          insightsAt = nextInsights();
          if (!metaConfigured() || (await standDown())) return;
          const result = await pollDramaInsights(db, createExplainerInsightsClient({ token: process.env.META_USER_ACCESS_TOKEN! }));
          if (result.considered > 0) log('insights_complete', { ...result });
        },
      }), ['revisions', revisionsStep]],
      (name, error) => log('step_failed', { step: name, error: errorText(error) }),
    );
    try {
      if (await runNext()) continue;
    } catch (error) {
      log('loop_error', { error: errorText(error) });
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    log('fatal', { error: errorText(error) });
    process.exit(1);
  },
);
