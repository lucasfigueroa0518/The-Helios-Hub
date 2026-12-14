/**
 * Wild Card worker (planning/Wild Card/hub-contract.md §E; hub-wiring.md decisions 14 and 17). The `helios-wild-card`
 * unit on helios-social-worker; Vercel never runs it. The hub only queues: a seed (`wild_card.seeds`), a "Make it" or a
 * revise (`wild_card.runs`). Every minute this worker claims one queued click and runs it; with nothing queued it runs
 * the night once per New York date from `night_hour_ny` (1:00 AM) while `auto_run` is on. One job at a time; SIGTERM
 * lets the job in hand finish, then exits. One log line per job. Clock and claim order: lib/wild-card/hub/clock.ts.
 * Each poll it also runs one Wild Card box message from the revisions log (revisions that do anything,
 * lib/revisions/kits/wild-card.ts) or one Undo of one: only this worker claims them (the social worker excludes them),
 * because a frame is remade only where the post's working files are.
 *
 *   npx tsx scripts/wild_card_worker.ts                # estimate only
 *   npx tsx scripts/wild_card_worker.ts --yes          # loop: poll every minute
 *   npx tsx scripts/wild_card_worker.ts --yes --once   # one tick (one job at most), then exit
 *
 * Env (the unit's worker.env on the VM; .env.local on a laptop):
 *   DATABASE_URL           the Supabase database holding the `wild_card` schema (`npm run db:wild-card` first; the
 *                          worker never runs DDL)
 *   ANTHROPIC_API_KEY      on a laptop it is read from .env.local itself (lib/wild-card/live-client.ts), because a
 *                          Claude Code shell exports its own ANTHROPIC_API_KEY / AUTH_TOKEN / BASE_URL, which would
 *                          shadow the project key and fail with 401. Start it from such a shell with
 *                          `env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL`. On the VM there is
 *                          no .env.local: the key comes from worker.env.
 *   WILD_CARD_DATA_DIR     run folders, card images and the recognized bank (default .wild-card under the repo). On
 *                          the VM it must sit outside /opt/helios-social/app, which every deploy replaces.
 *   SCRAPECREATORS_API_KEY and the bucket keys the engine already reads (lib/media-bucket.ts).
 * Every job spends up to its cap (night_cap_usd for the night, seed_cap_usd for a seed or "Make it"), so the loop runs
 * only with --yes. Never deployed or enabled without Lucas's OK.
 */
import fs from 'node:fs';
import path from 'node:path';

for (const line of fs.existsSync(path.join(process.cwd(), '.env.local')) ? fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/) : []) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}

function log(message: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), component: 'wild-card-worker', message, ...fields }));
}
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

process.on('unhandledRejection', (reason) => log('unhandled_rejection', { error: errorText(reason) }));

async function main(): Promise<void> {
  const once = process.argv.includes('--once');
  if (!process.env.DATABASE_URL?.trim()) {
    log('missing_env', { name: 'DATABASE_URL' });
    process.exit(1);
  }
  const { dbQuery, closeDbPool } = await import('@/lib/db');
  const { POLL_MS, fillDue, idle, workerTick } = await import('@/lib/wild-card/hub/clock');
  const { readSettings } = await import('@/lib/wild-card/db/settings');
  type Q = import('@/lib/wild-card/db/types').Q;
  const q: Q = (text, params) => dbQuery(text, params as unknown[]);

  const settings = await readSettings(q);
  const { rows } = await q(
    `SELECT (SELECT count(*) FROM wild_card.seeds WHERE state = 'queued') AS seeds,
            (SELECT count(*) FROM wild_card.runs WHERE state = 'queued' AND kind IN ('make_now', 'revise')) AS runs`,
  );
  const queued = Number(rows[0]?.seeds ?? 0) + Number(rows[0]?.runs ?? 0);
  console.log(
    `Estimate: ${queued} queued click(s), each up to $${settings.seedCapUsd.toFixed(2)} (≤ $${(queued * settings.seedCapUsd).toFixed(2)} now). ` +
      (settings.autoRun
        ? `Generate is on: the night at ${settings.nightHourNy}:00 New York makes up to ${settings.maxPerNight} post(s) toward a stock of ${settings.stockTarget}, ≤ $${settings.nightCapUsd.toFixed(2)} a night.`
        : 'Generate is off: no night; only queued clicks make posts.'),
  );
  if (!process.argv.includes('--yes')) {
    console.log('Not run. Pass --yes to start the worker.');
    await closeDbPool();
    return;
  }

  const { fromEnvFile, liveCreate } = await import('@/lib/wild-card/live-client');
  const { runWildCardNight } = await import('@/lib/wild-card/hub/night');
  const { runWildCardSeed, makeIdeaNow, revisePost } = await import('@/lib/wild-card/hub/seed');
  const { claimNextRun, finishRun, reapStaleWork } = await import('@/lib/wild-card/db/runs');
  const { fillWildCardSlots } = await import('@/lib/wild-card/hub/schedule');
  const { claimNextSeed, updateSeed } = await import('@/lib/wild-card/db/seeds');

  // A laptop reads the project key from .env.local (never the shell's); the VM has only worker.env.
  const create = await (async () => {
    if (fromEnvFile('ANTHROPIC_API_KEY')) return liveCreate();
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) return null;
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com' });
    return ((params) => client.messages.stream(params).finalMessage()) as ReturnType<typeof liveCreate>;
  })();
  if (!create) {
    log('missing_env', { name: 'ANTHROPIC_API_KEY' });
    process.exit(1);
  }
  const dataDir = path.resolve(process.env.WILD_CARD_DATA_DIR?.trim() || '.wild-card');
  fs.mkdirSync(dataDir, { recursive: true });
  log('started', { dataDir, once });

  // Anything still running at boot died with the previous process (one worker per database): runs and seeds fail,
  // ideas stuck making with no queued run fail, waiting posts with no frames are archived (lib/wild-card/db/runs.ts).
  const reaped = await reapStaleWork(q);
  if (reaped.runs || reaped.seeds || reaped.ideas || reaped.posts) log('stale_failed', reaped);

  // Wild Card box messages (revisions that do anything): this worker alone claims them. The revisions log is on the same
  // database. A row of ours still `running` died with the previous process (the daemon only; never in --once).
  const revisionsFilter = { only: 'wild_card' } as const;
  const { socialQuery } = await import('@/lib/social/store');
  const { claimAndRunRevisions, startUpRevisions } = await import('@/lib/revisions/worker');
  const { holdAwake } = await import('@/lib/reel-ai-drama/render/runner');
  if (!once) await startUpRevisions({ query: socialQuery, filter: revisionsFilter, log });
  // The agent's own client (lib/revisions/agent.ts caches its prompt); made on first use, from the same key as `create`.
  let revisionsClient: ReturnType<typeof import('@/lib/anthropic-client').newAnthropic> | null = null;
  const anthropicClient = async () => {
    if (revisionsClient) return revisionsClient;
    const { newAnthropic } = await import('@/lib/anthropic-client');
    const key = fromEnvFile('ANTHROPIC_API_KEY') ?? process.env.ANTHROPIC_API_KEY?.trim();
    return (revisionsClient = newAnthropic({ apiKey: key, authToken: null, baseURL: fromEnvFile('ANTHROPIC_BASE_URL') ?? 'https://api.anthropic.com' }));
  };
  let lastRevisionsError: string | null = null;
  const revisionsStep = async (): Promise<number> => {
    const release = holdAwake();
    try {
      return await claimAndRunRevisions({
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
      return 0;
    } finally {
      release();
    }
  };

  const deps: import('@/lib/wild-card/hub/clock').WorkerDeps = {
    readSettings: () => readSettings(q),
    claimRun: (kinds) => claimNextRun(q, kinds),
    claimSeed: () => claimNextSeed(q),
    // A seed has no runs row (its cost lives on the seeds row), and cost_events.run_id references runs, so it passes none.
    // The once-a-date guard: a night row of any state for this New York date blocks another, across restarts. Atomic in
    // one statement (lib/wild-card/db/runs.ts findNightRun reads the same rows by created_at's New York date).
    startNight: async (nightDate) => {
      const { rows: started } = await q(
        `INSERT INTO wild_card.runs (kind, state, payload, started_at)
         SELECT 'night', 'running', jsonb_build_object('nyDate', $1::text), now()
         WHERE NOT EXISTS (SELECT 1 FROM wild_card.runs WHERE kind = 'night' AND payload->>'nyDate' = $1::text)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [nightDate],
      );
      return started[0] ? { id: String(started[0].id) } : null;
    },
    finishRun: (id, f) => finishRun(q, id, f),
    finishSeed: (id, f) => updateSeed(q, id, { state: f.state, costUsd: f.costUsd, error: f.error, ...(f.postId ? { postId: f.postId } : {}) }),
    runNight: ({ now, settings: s, runId, tally }) => runWildCardNight({ ...{ runId }, q, now, create, settings: s, dataDir, tally }),
    runSeed: ({ seed, settings: s, tally }) => runWildCardSeed({ ...{ create, settings: s, dataDir, tally }, q, seedId: seed.id }),
    makeNow: ({ run, settings: s, tally }) => {
      if (!run.ref) throw new Error('make_now run has no idea id (ref)');
      return makeIdeaNow({ ...{ create, settings: s, dataDir, tally }, q, ideaId: run.ref, runId: run.id });
    },
    revise: ({ run, settings: s, tally }) => {
      const instruction = run.payload.instruction;
      if (!run.ref || typeof instruction !== 'string' || !instruction.trim()) throw new Error('revise run needs a post id (ref) and payload.instruction');
      const part = (run.payload.part ?? null) as Parameters<typeof revisePost>[0]['part'];
      return revisePost({ ...{ create, settings: s, dataDir, tally }, q, postId: run.ref, part, instruction, runId: run.id });
    },
    log,
  };

  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      if (!stopping) log('shutdown_requested', { signal });
      stopping = true;
    });
  }

  let lastIdle = '';
  let lastFill: number | null = null;
  // Approved posts into open Wild Card slots (lib/wild-card/hub/schedule.ts): after a job, else every FILL_EVERY_MS.
  const fill = async (ranJob: boolean) => {
    if (!fillDue(lastFill, Date.now(), ranJob)) return;
    lastFill = Date.now();
    try {
      const out = await fillWildCardSlots(q, { now: new Date() });
      if (out.booked.length) log('slots_filled', { booked: out.booked.map((b) => ({ postId: b.postId, nyDate: b.nyDate })), unbooked: out.unbooked.length });
    } catch (error) {
      log('fill_failed', { error: errorText(error) });
    }
  };
  do {
    const revised = stopping ? 0 : await revisionsStep();
    try {
      const result = await workerTick(deps, new Date());
      await fill(result.job !== 'none');
      if (result.job !== 'none' || revised) continue; // more may be queued: look again at once
      if (result.reason !== lastIdle) log('idle', { reason: result.reason });
      lastIdle = result.reason;
    } catch (error) {
      log('tick_failed', { error: errorText(error) });
    }
    if (!once) await idle(POLL_MS, () => stopping);
  } while (!once && !stopping);
  await closeDbPool();
}

main().then(
  () => process.exit(0),
  (error) => {
    log('fatal', { error: errorText(error) });
    process.exit(1);
  },
);
