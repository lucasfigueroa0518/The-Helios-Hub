/**
 * Explainer Reels worker (BUILD_PLAN §4–§6, docs/social-overnight.md). Claims
 * one queued render at a time and runs it; every night, in every state, also runs
 * the daily idea cycle at 2:00 AM New York: its refill always (on pool_refill_cap_usd, D16), and while the type
 * makes posts it fills the day's posts_per_day less what people placed (daily fill, D54). In Approval
 * and Live (holdsSlots, contract §4.3) approved renders are scheduled into the 1:00–2:30 PM and
 * 3:30–5:00 PM windows; only while Live are they published (by the single publisher once publisher_mode
 * is live).
 * Insights: every 30 minutes while a reel is fresh, and a 5:15 AM sweep.
 *
 *   npm run explainers:worker          # loop: poll every 15s
 *   npm run explainers:worker -- --once   # run the next queued render, then exit
 *   npm run explainers:worker -- --once --parallel   # local: render beside a running job (no one-at-a-time gate)
 *
 * Database: EXPLAINERS_DATABASE_URL (locally: `npm run explainers:db`) or
 * EXPLAINERS_DB=supabase (the social worker VM). EXPLAINERS_STORAGE=bucket
 * copies render outputs to the `explainers` Supabase bucket. Renders need
 * ANTHROPIC_API_KEY and HEYGEN_API_KEY; without the HeyGen key the worker
 * still schedules, publishes and reads insights, and skips renders. Only
 * render keys are passed to the agent.
 */
import { planHook } from '@/lib/explainers/hook/planner';
import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(envPath: string): void {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}

loadEnvFile(path.join(process.cwd(), '.env.local'));
loadEnvFile(path.join(process.cwd(), 'scripts/gcp/explainers.env'));

function log(message: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), component: 'explainers-worker', message, ...fields }));
}

const POLL_MS = 15_000;
const INSIGHTS_EVERY_MS = 30 * 60_000;
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    log('missing_env', { name });
    process.exit(1);
  }
  return value;
}

async function main(): Promise<void> {
  const once = process.argv.includes('--once');
  // --parallel (local only): several workers render at once, so a running job is a sibling's, not an orphan.
  const parallel = process.argv.includes('--parallel');
  if (!process.env.EXPLAINERS_DATABASE_URL?.trim() && process.env.EXPLAINERS_DB !== 'supabase') {
    log('missing_env', { name: 'EXPLAINERS_DATABASE_URL or EXPLAINERS_DB=supabase' });
    process.exit(1);
  }
  const heygenApiKey = process.env.HEYGEN_API_KEY?.trim() ?? '';
  if (!heygenApiKey) log('renders_disabled', { reason: 'HEYGEN_API_KEY is not set' });
  const secrets = { anthropicApiKey: required('ANTHROPIC_API_KEY'), heygenApiKey };

  const { explainersDb } = await import('@/lib/explainers/connection');
  const { claimNextJob, failStaleRunningJobs, nyDate } = await import('@/lib/explainers/repository');
  const { runRenderJob } = await import('@/lib/explainers/render/job');
  const { anthropicPictureVision } = await import('@/lib/explainers/render/picture');
  const { loadAgentQuery } = await import('@/lib/explainers/render/agent');
  const { artifactStoreFromEnv, signArtifact } = await import('@/lib/explainers/storage');
  const { IDEA_CYCLE_HOUR_NY, EXPLAINERS_INSIGHTS_HOUR_NY, EXPLAINERS_INSIGHTS_MINUTE_NY } = await import('@/lib/explainers/publish/config');
  const { bookFinishedRender, explainersHoldsSlots, publishingLive, releaseDueSchedules, scheduleApproved } = await import('@/lib/explainers/publish/schedule');
  const { claimAndPublish } = await import('@/lib/explainers/publish/publish');
  const { createLiveReelClient, metaConfigured } = await import('@/lib/explainers/publish/meta');
  const { createExplainerInsightsClient, pollExplainerInsights } = await import('@/lib/explainers/publish/insights');
  const { publisherOwnsPublishing } = await import('@/lib/publishing/publisher');
  const { nextRunAt } = await import('@/lib/instagram/clock');
  const { runIdeaCycle } = await import('@/lib/explainers/ideas/cycle');
  const { clearIdeaCycleRequest, pendingIdeaCycleRequest } = await import('@/lib/explainers/ideas/cycle-request');
  const { nextCycleTry } = await import('@/lib/explainers/ideas/retry');
  const { anthropicIdeaModel } = await import('@/lib/explainers/ideas/generator');
  const { anthropic } = await import('@/lib/anthropic');
  const { liveJevTransport } = await import('@/lib/reels/jev/client');
  // Promote / Demote live in the main database (social_hub.idea_adjustments), whichever database explainers use.
  const { dbQuery } = await import('@/lib/db');

  const db = await explainersDb();
  const query = await loadAgentQuery();
  const { withReelSpeed } = await import('@/lib/explainers/reel-speed');
  const store = withReelSpeed(artifactStoreFromEnv());
  const jobsRoot = process.env.EXPLAINERS_JOBS_DIR || path.join(process.cwd(), '.explainers-local', 'jobs');

  // A scene redo (Targeted Revisions) this worker was running when it stopped: put its job folder back
  // (the old scene module, video and contact sheet) and release its hold, BEFORE the stale sweep.
  // Each job is isolated (a failure is logged and its hold still released), so start-up always goes on.
  // Never in --once: a manual or dev run beside the service could rename files under a live redo.
  // Then (only after that repair) the revision rows the previous process left `running` end `failed`
  // with a plain note, never requeued; explainer rows only, and only when the revisions log is reachable
  // (explainers share the main database). A sweep failure is logged and start-up goes on.
  const shared = process.env.EXPLAINERS_DB === 'supabase' && !process.env.EXPLAINERS_DATABASE_URL?.trim();
  const { socialQuery } = await import('@/lib/social/store');
  const { claimAndRunRevisions, startUpRevisions } = await import('@/lib/revisions/worker');
  if (!once) {
    const { recoverSceneRedos } = await import('@/lib/revisions/descriptions/explainers');
    await startUpRevisions({
      recover: async () => {
        const recovered = await recoverSceneRedos(db, jobsRoot, (event, fields) => log(event, fields));
        if (recovered.length) log('scene_redos_recovered', { jobs: recovered });
      },
      query: shared ? socialQuery : null,
      filter: { only: 'explainers' },
      log,
    });
  }
  // One worker, one render at a time: anything still `running` died with a previous process.
  const stale = parallel ? 0 : await failStaleRunningJobs(db, 'Worker restarted while this render was running.');
  if (stale) log('stale_jobs_failed', { count: stale });

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log('shutdown_requested', { signal });
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  const renderNext = async (): Promise<boolean> => {
    if (!secrets.heygenApiKey) return false;
    const job = await claimNextJob(db, { parallel });
    if (!job) return false;
    log('job_claimed', { jobId: job.id, topicId: job.topic_id, trigger: job.trigger, capUsd: job.spend_cap_usd });
    // A topic without a picked analogy gets the pass on this click, for this topic only (EX3-31).
    const analogy = { ideaModel: anthropicIdeaModel(anthropic), jevTransport: liveJevTransport };
    // Explainers 4.2: the understanding test's two readers and its diagnosis run as Agent SDK sessions
    // (agents `reader` and `diagnoser`, reader_model, Read only); direct calls were refused live.
    const understanding = 'agent' as const;
    // The picture check: one vision call over contact grids (falls back to the agent session on error).
    const pictureVision = anthropicPictureVision(anthropic);
    const outcome = await runRenderJob(
      { db, query, store, jobsRoot, secrets, analogy, understanding, pictureVision, hookDirector: planHook, resume: process.env.HX_RESUME !== '0', ...(process.env.HX_STOP_AT === 'session_b' ? { stopAt: 'session_b' as const } : {}), log: (event, fields) => log(event, fields) },
      job,
    );
    log('job_finished', { jobId: job.id, ...outcome });
    if (outcome.status === 'ok') {
      // B2: the night's own render takes today's next open window (booking only; it still needs Approve).
      try {
        const booked = await bookFinishedRender(db, job);
        if (booked) log('render_booked', { jobId: job.id, ...booked });
      } catch (error) {
        log('render_book_failed', { jobId: job.id, error: errorText(error) });
      }
    }
    return true;
  };

  /**
   * Targeted Revisions for explainers only (the social worker leaves these rows alone): a scene redo
   * runs a session and a render in this worker's job folders, one at a time, between renders. The
   * revisions log is in the main database, so this runs only when explainers share it.
   */
  if (!shared) log('revisions_off', { reason: 'Explainers keep their own database, so explainer revisions are refused.' });
  const { newAnthropic } = await import('@/lib/anthropic-client');
  let revisionsClient: ReturnType<typeof newAnthropic> | null = null;
  /** The revisions editor's call; its system block arrives already cached (lib/revisions/editor.ts). */
  // Revisions that do anything: the tool-using agent for types with a kit (lib/revisions/agent.ts).
  const reviseAgent: import('@/lib/revisions/agent').AgentClient = async (req) => {
    revisionsClient ??= newAnthropic();
    return (await import('@/lib/revisions/agent')).anthropicAgentClient(revisionsClient)(req);
  };
  const reviseComplete: import('@/lib/revisions/editor').Complete = async (req) => {
    revisionsClient ??= newAnthropic();
    const res = await revisionsClient.messages.create({ model: req.model, max_tokens: req.max_tokens, system: req.system, messages: req.messages });
    return { text: res.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), usage: res.usage };
  };
  let lastRevisionsError: string | null = null;
  const revisionsStep = async (): Promise<number> => {
    if (!shared) return 0;
    return claimAndRunRevisions({
      q: await socialQuery(),
      complete: reviseComplete,
      agent: reviseAgent,
      notify: async (m) => log('revision_notice', { message: m }),
      now: () => new Date(),
      log,
      max: 1,
      filter: { only: 'explainers' },
    }).catch((error) => {
      const text = errorText(error);
      if (text !== lastRevisionsError) log('revisions_claim_failed', { error: text });
      lastRevisionsError = text;
      return 0;
    });
  };

  if (once) {
    if (!(await renderNext())) log('nothing_queued');
    return;
  }

  /** With publisher_mode 'live' the single publisher releases, posts and reads insights (D40). */
  const standDown = () => publisherOwnsPublishing((text, params) => db.query(text, params) as never, 'explainers');

  /**
   * Approved reels onto their own day still ahead in Approval and Live (holdsSlots, contract §4.3; never one sent back
   * to Made, D18; one whose day passed waits for the 2 AM ring, slot ring R1); due slots into attempts and one attempt to Instagram only while Live (D16).
   */
  const publishStep = async (): Promise<void> => {
    if (!(await explainersHoldsSlots(db))) return;
    const scheduled = await scheduleApproved(db);
    if (scheduled > 0) log('scheduled_approved', { count: scheduled });
    if (!(await publishingLive(db))) return;
    if (await standDown()) return;
    const released = await releaseDueSchedules(db);
    if (released > 0) log('schedule_due', { released });
    if (!metaConfigured()) return;
    const published = await claimAndPublish({ db, meta: createLiveReelClient(), signVideo: signArtifact });
    if (published) log('publish_complete', { ...published });
  };

  const insightsStep = async (force: boolean): Promise<void> => {
    if (!metaConfigured() || (await standDown())) return;
    const result = await pollExplainerInsights(db, createExplainerInsightsClient({ token: process.env.META_USER_ACCESS_TOKEN! }));
    if (force || result.considered > 0) log('insights_complete', { ...result });
  };

  let lastCycleDay = '';
  // A failed night may retry once (retry.ts): when, and how many tries the worker made today.
  let cycleRetryAt = 0;
  let cycleAttempts = { day: '', n: 0 };
  let lastInsights = 0;
  const nextSweep = () => nextRunAt(new Date(), EXPLAINERS_INSIGHTS_HOUR_NY, EXPLAINERS_INSIGHTS_MINUTE_NY);
  let sweepAt = nextSweep();
  log('started', { pollMs: POLL_MS, jobsRoot, ideaCycleHourNy: IDEA_CYCLE_HOUR_NY, nextInsightsAt: sweepAt.toISOString(), storage: process.env.EXPLAINERS_STORAGE ?? 'local' });
  while (!stopping) {
    try {
      const now = new Date();
      const hourNy = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(now));
      const today = nyDate(now);
      // Refill split (settings standard D16, D3): the 2 AM cycle runs every night in every state. Its refill (ideas,
      // scoring, dedupe) is held to pool_refill_cap_usd; rendering follows the state and placing needs Live (lib/explainers/ideas/gate.ts).
      if (hourNy >= IDEA_CYCLE_HOUR_NY && lastCycleDay !== today && Date.now() >= cycleRetryAt) {
        lastCycleDay = today;
        if (cycleAttempts.day !== today) cycleAttempts = { day: today, n: 0 };
        cycleAttempts.n += 1;
        let cycle: Awaited<ReturnType<typeof runIdeaCycle>> | null = null;
        try {
          cycle = await runIdeaCycle({ db, ideaModel: anthropicIdeaModel(anthropic), jevTransport: liveJevTransport, log, event: log, moves: (text, params) => dbQuery(text, params) });
        } catch (error) {
          log('idea_cycle_threw', { error: errorText(error), attempt: cycleAttempts.n });
        }
        // A failed or thrown night tries again no sooner than 10 minutes later, at most twice a day.
        const retryAt = nextCycleTry(cycle ?? 'threw', cycleAttempts.n, Date.now());
        if (retryAt !== null) {
          lastCycleDay = '';
          cycleRetryAt = retryAt;
          log('idea_cycle_retry_scheduled', { at: new Date(retryAt).toISOString(), attempt: cycleAttempts.n });
        }
        if (cycle) {
          log('idea_cycle', {
            status: cycle.status,
            ...('reason' in cycle ? { reason: cycle.reason } : {}),
            ...('error' in cycle ? { error: cycle.error } : {}),
            // Daily fill (D54): the day's quota, what people placed, what the night rendered or placed instead.
            ...('fill' in cycle ? { fill: cycle.fill } : {}),
            ...(cycle.status === 'ok' ? { renders: cycle.renders, allocated: cycle.allocated.map((a) => ({ topicId: a.topicId, jobId: a.jobId, scheduled: a.scheduled })) } : {}),
            ...(cycle.status === 'refilled' || cycle.status === 'ok' ? { evaluated: cycle.evaluations.length, refillCapped: cycle.refillCapped === true } : {}),
          });
        }
      }
      // A person's "Run the idea cycle now" (cycle-request.ts): once, in every state. force bypasses only
      // that gate (the one-cycle-per-day index and the spend caps stay). The request is cleared after the run, whatever it did.
      const asked = await pendingIdeaCycleRequest(db).catch((error) => {
        log('idea_cycle_request_read_failed', { error: errorText(error) });
        return null;
      });
      if (asked) {
        try {
          if (nyDate(new Date(asked.at)) !== today) {
            log('idea_cycle_request_expired', { at: asked.at, by: asked.by });
          } else {
            const cycle = await runIdeaCycle({ db, ideaModel: anthropicIdeaModel(anthropic), jevTransport: liveJevTransport, log, event: log, moves: (text, params) => dbQuery(text, params), force: true });
            log('idea_cycle_requested', {
              by: asked.by,
              status: cycle.status,
              ...('reason' in cycle ? { reason: cycle.reason } : {}),
              ...('error' in cycle ? { error: cycle.error } : {}),
              ...(cycle.status === 'ok' ? { renders: cycle.renders } : {}),
            });
          }
        } catch (error) {
          log('idea_cycle_requested_threw', { error: errorText(error), by: asked.by });
        } finally {
          await clearIdeaCycleRequest(db).catch((error) => log('idea_cycle_request_clear_failed', { error: errorText(error) }));
        }
      }
      await revisionsStep();
      await renderNext();
      await publishStep().catch((error) => log('publish_failed', { error: errorText(error) }));
      if (Date.now() >= sweepAt.getTime() || Date.now() - lastInsights >= INSIGHTS_EVERY_MS) {
        const forced = Date.now() >= sweepAt.getTime();
        await insightsStep(forced).catch((error) => log('insights_failed', { error: errorText(error) }));
        lastInsights = Date.now();
        if (forced) sweepAt = nextSweep();
      }
    } catch (error) {
      log('loop_error', { error: errorText(error) });
    }
    for (let waited = 0; waited < POLL_MS && !stopping; waited += 1000) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  log('stopped');
}

main().catch((error) => {
  log('fatal', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
