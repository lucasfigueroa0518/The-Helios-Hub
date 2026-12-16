/**
 * The single publisher (unification Move 6, D40; docs/social-overnight.md).
 * Runs as the `helios-publisher` systemd unit on helios-social-worker. Every
 * content type places its own content on the calendar; this process releases
 * due slots, carries ONE post at a time across every type to the one
 * Instagram account (through the account quota gate), and reads insights.
 *
 *   node_modules/.bin/tsx scripts/publisher_worker.ts
 *
 * social_hub.settings `publisher_mode`:
 *   off    – idle; each type's worker publishes, as before (the default).
 *   shadow – read only: logs what it would release and post, so a day of logs
 *            can be compared with what the type workers actually did.
 *   live   – posts; the type workers stand down from releasing and posting.
 * Each type's own publishing_live still decides whether that type posts at all.
 * In every mode but shadow, a due slot of a type that is not Live is cancelled with reason `slot-passed`
 * (settings standard D17): it goes back to the pool still approved and is never posted late or re-slotted
 * on its own (D18).
 * No Claude, no Jev: Instagram Graph and Supabase only, plus the website's deploy hook
 * (VERCEL_DEPLOY_HOOK_URL, when set) after an AI Events post refreshes the public calendar.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { HubQuery } from '@/lib/social-hub/db';

function loadEnvFile(envPath: string): void {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}

loadEnvFile(path.join(process.cwd(), '.env.local'));

function log(message: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), component: 'publisher', message, ...fields }));
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const POLL_MS = 15_000;
const INSIGHTS_EVERY_MS = 30 * 60_000;
/** How often the slot-passed sweep runs (D17); a minute late is still never a late post, since it can't post. */
const SWEEP_EVERY_MS = 60_000;

async function main(): Promise<void> {
  const { socialQuery } = await import('@/lib/social/store');
  const { closeDbPool } = await import('@/lib/db');
  const { metaConfigured } = await import('@/lib/instagram/graph');
  const { mediaBucket } = await import('@/lib/media-bucket');
  const { SLIDE_BUCKET } = await import('@/lib/social/overnight/config');
  const { createLiveCarouselClient } = await import('@/lib/social/overnight/meta');
  const { createLiveReelClient } = await import('@/lib/explainers/publish/meta');
  const { signArtifact } = await import('@/lib/explainers/storage');
  const { carouselsDriver } = await import('@/lib/publishing/drivers/carousels');
  const { lastFewDaysDriver } = await import('@/lib/publishing/drivers/last-few-days');
  const { aiEventsDriver } = await import('@/lib/publishing/drivers/ai-events');
  const { fieldNotesDriver } = await import('@/lib/publishing/drivers/field-notes');
  const { wildCardDriver, liveWildCardPublishStore } = await import('@/lib/publishing/drivers/wild-card');
  const { liveAiEventsSnapshot } = await import('@/lib/ai-events/live');
  const { explainersDriver } = await import('@/lib/publishing/drivers/explainers');
  const { reelAiDramaDriver } = await import('@/lib/publishing/drivers/reel-ai-drama');
  const { reelsDriver } = await import('@/lib/publishing/drivers/reels');
  const { createLiveMetaClient } = await import('@/lib/reels/music/meta');
  const { publisherMode, publisherTick, recordHeartbeat } = await import('@/lib/publishing/publisher');
  const { cancelPassedSlots } = await import('@/lib/content-type/unslot');
  const { readPosting } = await import('@/lib/content-type/posting');
  type ContentType = import('@/lib/content-type/posting').ContentType;
  type PublishDriver = import('@/lib/publishing/drivers/types').PublishDriver;

  const query = await socialQuery();
  const slideBucket = mediaBucket(SLIDE_BUCKET);
  const token = () => process.env.META_USER_ACCESS_TOKEN!;
  const drivers: PublishDriver[] = [
    carouselsDriver({ query, meta: createLiveCarouselClient, signImage: (p, s) => slideBucket.sign(p, s), photoHashes: {}, token }),
    lastFewDaysDriver({ query, meta: createLiveCarouselClient, signImage: (p, s) => slideBucket.sign(p, s), photoHashes: {}, token }),
    // A published AI Events post publishes the public calendar snapshot again (plan M3/M4).
    aiEventsDriver({ query, meta: createLiveCarouselClient, signImage: (p, s) => slideBucket.sign(p, s), photoHashes: {}, token, snapshot: liveAiEventsSnapshot(query as unknown as HubQuery), log }),
    fieldNotesDriver({ query, meta: createLiveCarouselClient, signImage: (p, s) => slideBucket.sign(p, s), photoHashes: {}, token }),
    // Wild Card: a photo posts as one plain image, a carousel as a carousel; frames are JPEGs in the slide bucket.
    wildCardDriver({ query, meta: createLiveCarouselClient, signImage: (p, s) => slideBucket.sign(p, s), store: await liveWildCardPublishStore(), token }),
    reelsDriver({ meta: createLiveMetaClient }),
  ];

  // Explainers join only when they share the account's database (D38); a separate one has its own worker.
  if (process.env.EXPLAINERS_DB === 'supabase' && !process.env.EXPLAINERS_DATABASE_URL?.trim()) {
    const { explainersDb } = await import('@/lib/explainers/connection');
    drivers.push(explainersDriver({ db: await explainersDb(), meta: createLiveReelClient, signVideo: signArtifact, token }));
  } else {
    log('explainers_not_driven', { reason: 'Explainers are not on the shared database (EXPLAINERS_DB=supabase).' });
  }

  // AI Drama Reels ride the explainers handle (HUB-WIRING-CONTRACT §5): same database rule, plus its schema applied.
  // This driver is the only thing that posts a drama reel; the drama worker has no publish loop.
  if (process.env.EXPLAINERS_DB === 'supabase' && !process.env.EXPLAINERS_DATABASE_URL?.trim()) {
    const { explainersDb } = await import('@/lib/explainers/connection');
    const { dramaSchemaReady } = await import('@/lib/reel-ai-drama/hub');
    const db = await explainersDb();
    if (await dramaSchemaReady((text, params) => db.query(text, params))) {
      drivers.push(reelAiDramaDriver({ db, meta: createLiveReelClient, signVideo: signArtifact, token }));
    } else {
      log('reel_ai_drama_not_driven', { reason: 'The reel_ai_drama schema is not applied (npm run db:reel-ai-drama).' });
    }
  } else {
    log('reel_ai_drama_not_driven', { reason: 'AI Drama Reels are not on the shared database (EXPLAINERS_DB=supabase).' });
  }

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log('shutdown_requested', { signal });
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  log('started', { pollMs: POLL_MS, verticals: drivers.map((d) => d.vertical), mode: await publisherMode(query) });
  let lastShadow = '';
  let lastInsights = 0;
  let lastMode = '';
  let lastSweep = 0;
  /**
   * D17: before this sweep a due slot of a type that isn't Live stayed `scheduled` (publisherTick and the type
   * workers release only Live types), so it posted late the moment the type went Live. Read only in shadow mode.
   */
  // Each not-Live type's state, read at most every 5 minutes (readPosting reads settings and the calendar).
  const pausedSeen = new Map<string, { at: number; paused: boolean }>();
  const isPaused = async (v: PublishDriver['vertical']): Promise<boolean> => {
    const hit = pausedSeen.get(v);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.paused;
    const paused = await readPosting(v as ContentType).then((p) => p.state === 'paused').catch(() => true);
    pausedSeen.set(v, { at: Date.now(), paused });
    return paused;
  };
  const sweepPassedSlots = async () => {
    const notLive: PublishDriver['vertical'][] = [];
    for (const d of drivers) if (!(await d.live().catch(() => true))) notLive.push(d.vertical);
    // A Paused type's due slot is marked apart (slot ring S10), so only a pass in Approval rejoins the ring.
    // Unreadable state: marked Paused, the safe side (the post stays manual).
    const paused: PublishDriver['vertical'][] = [];
    for (const v of notLive) if (await isPaused(v)) paused.push(v);
    const passed = await cancelPassedSlots(query, notLive, paused);
    if (passed.length) log('slot_passed', { cancelled: passed.length, slots: passed });
    // Field Notes: a passed post rolls to the next open slot (2026-12-11). In Approval the release now rolls it
    // (releaseDueFieldNotes); this covers a slot passed by the sweep.
    const fnPassed = passed.filter((p) => p.vertical === 'field_notes' && !paused.includes('field_notes' as PublishDriver['vertical'])).map((p) => p.id);
    if (fnPassed.length) {
      const { rollPassedFieldNotes } = await import('@/lib/field-notes/schedule');
      const rolled = await rollPassedFieldNotes(query as never, fnPassed).catch((error) => [{ postId: '', note: errorText(error) }]);
      if (rolled.length) log('slot_rolled', { vertical: 'field_notes', rolled });
    }
  };
  try {
    while (!stopping) {
      try {
        if (!metaConfigured()) {
          if (lastMode !== 'unconfigured') log('meta_unconfigured');
          lastMode = 'unconfigured';
        } else {
          // Tell the type workers which types this publisher drives (they stand down only for those).
          await recordHeartbeat(query, drivers.map((d) => d.vertical)).catch((error) => log('heartbeat_failed', { error: errorText(error) }));
          const result = await publisherTick(query, drivers);
          if (result.mode !== 'shadow' && Date.now() - lastSweep >= SWEEP_EVERY_MS) {
            lastSweep = Date.now();
            await sweepPassedSlots().catch((error) => log('slot_passed_failed', { error: errorText(error) }));
          }
          if (result.mode !== lastMode) log('mode', { mode: result.mode });
          lastMode = result.mode;
          if (result.mode === 'shadow') {
            // Log a plan only when it changes, so a day of shadow logs stays readable.
            const key = JSON.stringify(result.plan);
            if (key !== lastShadow && (result.plan.due.length > 0 || result.plan.next)) log('shadow_plan', result.plan);
            lastShadow = key;
          }
          if (result.mode === 'live') {
            if (result.released > 0) log('schedule_due', { released: result.released });
            if (result.published) {
              log('publish_complete', result.published);
              continue;
            }
            if (Date.now() - lastInsights >= INSIGHTS_EVERY_MS) {
              for (const d of drivers) {
                const r = await d.pollInsights().catch((error) => ({ considered: 0, written: 0, blocked: null, detail: errorText(error) }));
                if (r.considered > 0 || r.blocked || r.detail) log('insights', { vertical: d.vertical, ...r });
              }
              lastInsights = Date.now();
            }
          }
        }
      } catch (error) {
        log('tick_failed', { error: errorText(error) });
      }
      for (let waited = 0; waited < POLL_MS && !stopping; waited += 1000) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  } finally {
    await closeDbPool().catch(() => undefined);
  }
  log('stopped');
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.stack : err);
    process.exit(1);
  },
);
