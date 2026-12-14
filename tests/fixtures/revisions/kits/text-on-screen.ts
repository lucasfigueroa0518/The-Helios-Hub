/**
 * Text on screen fixture (`reels`): one small reel on PGlite with the real reels and spine schema files plus
 * db/revisions_kit_text_on_screen.sql, and stubs for storage, ffmpeg, the text engine, the copy, scene and motion
 * writers, the image model and the video model. Lifted from tests/revisions-kit-text-on-screen.test.ts, which imports
 * it; also the all-types battery's harness.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

import { motionRecord, parseMotionPrompt } from '@/lib/reels/visual/motion-prompt';
import type { TextOnScreenDeps } from '@/lib/revisions/descriptions/text-on-screen';
import { createTextOnScreenKit, type KitDeps } from '@/lib/revisions/kits/text-on-screen';
import { recipeKey } from '@/lib/revisions/kits/text-on-screen/recipe';
import { sqlReelStore } from '@/lib/revisions/kits/text-on-screen/store';
import type { PlateDeps } from '@/lib/revisions/text-on-screen-plate';
import { unscheduleItem, UNSCHEDULED_NOTE } from '@/lib/social/overnight/schedule';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, type KitHarness } from './harness';

export const IDEA = '61000000-0000-4000-8000-000000000001';
export const SLATE = '61000000-0000-4000-8000-000000000002';
export const VISUAL = '61000000-0000-4000-8000-000000000003';
export const VIDEO = '61000000-0000-4000-8000-000000000004';
export const RUN = '61000000-0000-4000-8000-000000000005';
export const SOURCE = '61000000-0000-4000-8000-000000000006';
export const COPY = 'OpenAI shipped a model that writes its own tests and the team found out from a customer';
export const NEW_COPY = 'OpenAI shipped a model that writes its own tests and nobody on the team noticed it';
export const PROMPT = parseMotionPrompt('Camera: slow dolly in, easing to rest by 6.0s\n0.0-0.5s: the rack hums\n0.5-10.0s: lights pulse', 'orange');
export const MOTION = motionRecord('glitch', PROMPT, 'strobe', { routedHook: 'glitch', sfx: 'glitch-strobe.wav' });
export const REFS = { videoJobId: VIDEO, postIdeaId: IDEA };

/** A database with every schema, the revisions schema and db/revisions_kit_text_on_screen.sql, holding one small reel. */
export async function seedReel(o: { lock?: boolean } = {}): Promise<{ pg: PGlite; q: Query }> {
  const { pg } = await openKitDb();
  const sql = (f: string) => readFileSync(path.join(process.cwd(), 'db', f), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('\\')).join('\n');
  await pg.exec(sql('revisions_kit_text_on_screen.sql'));
  await pg.query(`INSERT INTO reels.runs (id, trigger, status) VALUES ($1, 'scheduled', 'ok')`, [RUN]);
  await pg.query(`INSERT INTO reels.post_ideas (id) VALUES ($1)`, [IDEA]);
  await pg.query(`INSERT INTO reels.score_slates (id, run_id, ny_date, pass1_version, pass2_version) VALUES ($1, $2, '2026-10-01', 'p1', 'p2')`, [SLATE, RUN]);
  await pg.query(
    `INSERT INTO reels.sources (id, run_id, canonical_url, headline, body, source_name, source_type, adapter_id, bucket)
     VALUES ($1, $2, 'https://verge.test/openai', 'OpenAI ships a test-writing model', 'The model writes tests. 40 teams tried it and "nobody noticed for a week".', 'The Verge', 'news', 'rss', 'A')`,
    [SOURCE, RUN],
  );
  await pg.query(`INSERT INTO reels.post_idea_members (source_id, post_idea_id, role) VALUES ($1, $2, 'primary')`, [SOURCE, IDEA]);
  await pg.query(
    `INSERT INTO reels.idea_copy (slate_id, post_idea_id, prompt_version, model, bucket, framework, status, on_screen_copy, viewer_stake, caption, call_to_action, hashtags, sources, checks, working, full_story_cue)
     VALUES ($1, $2, 'v30', 'm', 'the_callout', 'f1', 'ok', $3, 'Your tests may be next.', 'OpenAI shipped it quietly.', 'Follow for more.', ARRAY['#ai','#openai','#testing'],
             '[{"name":"The Verge","url":"https://verge.test/openai"}]'::jsonb, '{}'::jsonb, '{"builderRead":"At Helios we test everything."}'::jsonb, null)`,
    [SLATE, IDEA, COPY],
  );
  await pg.query(
    `INSERT INTO reels.visual_jobs (id, post_idea_id, slate_id, status, finished_at, category, story, on_screen_copy, scene, image_prompt, background_storage_path, frame_storage_path, render, warnings)
     VALUES ($1, $2, $3, 'ok', now(), 'storytelling', 'The story.', $4, 'A lone server rack.', 'p', $5, $6, '{"colorProfile":"orange","lines":["x"]}'::jsonb, '[]'::jsonb)`,
    [VISUAL, IDEA, SLATE, COPY, `${VISUAL}/background.png`, `${VISUAL}/frame.png`],
  );
  await pg.query(
    `INSERT INTO reels.video_jobs (id, post_idea_id, slate_id, visual_job_id, status, finished_at, motion_prompt, video_storage_path, higgsfield_job_id)
     VALUES ($1, $2, $3, $4, 'ok', now(), $5, $6, 'fal-1')`,
    [VIDEO, IDEA, SLATE, VISUAL, MOTION, `${VIDEO}/reel.mp4`],
  );
  for (const [id, title] of [['song-a', 'First Song'], ['song-b', 'Second Song']]) {
    await pg.query(`INSERT INTO reels.songs (audio_id, audio_type, title, display_artist, trending_list, trending_rank, preview_storage_path, genre) VALUES ($1, 'music', $2, 'Band', 'music', 1, 'p', 'pop')`, [id, title]);
  }
  await pg.query(`INSERT INTO reels.song_picks (video_job_id, post_idea_id, status, finished_at, picked_audio_id, picked_title, picked_artist) VALUES ($1, $2, 'ok', now() - interval '1 day', 'song-a', 'First Song', 'Band')`, [VIDEO, IDEA]);
  if (o.lock) await pg.query(`INSERT INTO reels.reel_locks (ny_date, slot, post_idea_id, slate_id) VALUES ('2026-10-01', 1, $1, $2)`, [IDEA, SLATE]);
  const q: Query = async (text, params) => ({ rows: (await pg.query(text, params as unknown[])).rows as never[] });
  return { pg, q };
}

export function setup(o: { route?: null; fits?: boolean; unschedule?: (q: Query, postIdeaId: string) => Promise<{ ok: boolean; note: string }>; withdrawItem?: (q: Query, itemId: string) => Promise<{ ok: boolean; note: string }> } = {}) {
  const calls = { image: 0, kling: [] as string[], scene: [] as (string | null)[], motion: [] as (string | null)[], plates: [] as string[], custom: [] as unknown[], overlays: [] as (string | null)[], sfx: [] as string[], stored: [] as string[], rewrite: [] as string[], vertical: 0, htmlPlates: [] as string[], htmlFrames: [] as string[], designs: [] as string[], overlayArgs: [] as unknown[], routes: [] as string[] };
  const plate: PlateDeps = {
    probeVideo: async () => ({ width: 1080, height: 1920, fps: 24 }),
    renderTextPlate: async (copy) => (calls.plates.push(copy), { png: Buffer.from('plate'), lines: [copy.slice(0, 10)], warnings: [] }),
    overlayPlate: async (v, _p, _o, h) => void (calls.overlays.push(h.hook), calls.overlayArgs.push({ video: v, hook: h })),
    overlayStillPlate: async () => void calls.overlays.push(null),
    muxHookSfx: async (_v, sfx) => void calls.sfx.push(path.basename(sfx)),
    writeFile: async () => {},
    sfxDir: '/sfx',
  };
  const media = {
    readObject: async (k: string) => Buffer.from(`png:${k}`),
    storeFile: async (k: string) => void calls.stored.push(k),
    storeBuffer: async (k: string) => void calls.stored.push(k),
    workDir: async () => ({ dir: '/tmp/kit', done: async () => {} }),
    writeLocal: async () => {},
    renderText: async (_png: Buffer, copy: string) =>
      o.fits === false || copy.includes('TOO LONG') ? { ok: false as const, error: 'Copy does not fit the frame.' } : { ok: true as const, png: Buffer.from('frame'), lines: ['l1'], warnings: [] },
    checkBackground: async () => ({ pass: true, reasons: [], mean_luma: 0.2, bright_fraction: 0, width: 1152, height: 2048 }),
    plate,
    readClip: async () => true,
    falClip: async () => false,
    writeScene: async (i: { hint: string | null }, m: { spend(n: number): void }) => (calls.scene.push(i.hint), m.spend(0.02), 'A new scene.'),
    generateBackground: async (_p: string, m: { spend(n: number): void }) => (calls.image++, m.spend(0.25), { png: Buffer.from('bg') }),
    writeMotion: async (i: { hint: string | null; profile: string }, m: { spend(n: number): void }) => (calls.motion.push(i.hint), m.spend(0.02), parseMotionPrompt('Camera: slow dolly out, easing to rest by 6.0s\n0.0-10.0s: calm', i.profile as 'noir')),
    kling: async (i: { prompt: string }) => (calls.kling.push(i.prompt), { bytes: Buffer.from('clip'), jobId: 'fal-2' }),
    unschedule: o.unschedule ?? (async () => ({ ok: true, note: 'ok' })),
    withdrawItem: o.withdrawItem ?? (async () => ({ ok: true, note: 'ok' })),
  } as unknown as TextOnScreenDeps;
  let n = 0;
  const deps: KitDeps = {
    photoRoute: async (i) => (calls.routes.push(i.query ?? ''), o.route === null ? null : { url: 'https://found.test/bg.jpg', credit: 'A. Person / Wikimedia Commons', source: 'commons' as const }),
    media,
    store: sqlReelStore,
    customPlate: async (copy, _w, _h, _p, _c, design) => (calls.custom.push(design), { png: Buffer.from('cp'), lines: [copy], warnings: [] }),
    customFrame: async () => ({ ok: true, png: Buffer.from('cf'), lines: ['l'], warnings: [] }),
    rewrite: async (_q, { brief }, m) => (calls.rewrite.push(brief), m.spend(0.05), { onScreenCopies: ['Too short', NEW_COPY], caption: 'A new caption.', callToAction: 'Follow.', viewerStake: 'Stake.', builderRead: 'Helios.', hashtags: ['#a', '#b', '#c'] }),
    fetchImage: async () => Buffer.from('jpeg'),
    toVertical: async (b) => (calls.vertical++, b),
    signUrl: async (k) => `https://signed.test/${k}`,
    grabFrame: async () => {},
    htmlPlate: async (html) => (calls.htmlPlates.push(html), Buffer.from('hp')),
    htmlFrame: async (_png, html) => (calls.htmlFrames.push(html), Buffer.from('hf')),
    designHtml: async (i, m) => (calls.designs.push(i.brief), m.spend(0.1), { html: `<div class="plate">${NEW_COPY}</div>` }),
    newId: () => `id${++n}`,
  };
  return { kit: createTextOnScreenKit(deps), calls };
}


// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

/**
 * lib/reels/publish/schedule.ts unscheduleIdea on the given query: it runs on the global dbQuery, which a test must not
 * reach, so its two statements are repeated here word for word (the idea's waiting slot cancelled, its item's approval
 * withdrawn).
 */
async function unscheduleIdeaOn(q: Query, postIdeaId: string): Promise<{ ok: boolean; note: string }> {
  const { rows } = await q(
    `SELECT id::text AS id, status, content_item_id::text AS content_item_id FROM social_hub.schedule
      WHERE vertical = 'reels' AND idea_ref = $1 AND status IN ('scheduled', 'publishing') ORDER BY created_at DESC LIMIT 1`,
    [postIdeaId],
  );
  const slot = rows[0] as { id: string; status: string; content_item_id: string | null } | undefined;
  if (!slot) return { ok: false, note: 'It has no slot to remove.' };
  if (slot.status === 'publishing') return { ok: false, note: 'It is posting right now, so it can’t be unscheduled.' };
  await q(`UPDATE social_hub.schedule SET status = 'cancelled', approved_at = NULL, error = $2 WHERE id = $1::uuid AND status = 'scheduled'`, [slot.id, UNSCHEDULED_NOTE]);
  if (slot.content_item_id) await q(`DELETE FROM social_hub.approvals WHERE content_item_id = $1::uuid AND decision = 'approved'`, [slot.content_item_id]);
  return { ok: true, note: 'Unscheduled. It is not approved any more; approve it again when you want it to post.' };
}

export const harness: KitHarness = {
  vertical: 'reels',
  async setup() {
    const { pg, q } = await seedReel();
    const itemId = await contentItem(q, 'reels', VIDEO, 'reel');
    // Un-approve as the type does (descriptions/text-on-screen.ts unschedule): the idea's slot, then the spine's withdraw.
    const { kit, calls } = setup({ unschedule: unscheduleIdeaOn, withdrawItem: (qq, id) => unscheduleItem(qq, id) });
    return {
      q,
      kit,
      refs: REFS,
      itemId,
      calls: calls as unknown as Record<string, unknown>,
      // store.ts status(): every status lives on the spine (rejected and published included); a reel's slot belongs to its idea.
      async setStatus(s) {
        if (s === 'approved' || s === 'scheduled' || s === 'review') {
          await setSpineStatus(q, itemId, 'reels', s, 'morning');
          if (s === 'scheduled') await q(`UPDATE social_hub.schedule SET idea_ref = $2, feed_mode = 'trial' WHERE content_item_id = $1`, [itemId, IDEA]);
          return;
        }
        await setSpineStatus(q, itemId, 'reels', 'review', 'morning');
        if (s === 'rejected') await q(`INSERT INTO social_hub.approvals (content_item_id, decision, via) VALUES ($1, 'rejected', 'user')`, [itemId]);
        else if (s === 'published')
          await q(
            `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, idea_ref, feed_mode)
             VALUES ($1, 'reels', '2026-12-10', 'morning', '2026-12-10T13:00:00Z', 'published', 'user', $2, 'trial')`,
            [itemId, IDEA],
          );
        else if (s === 'preview') await q(`UPDATE reels.video_jobs SET status = 'running' WHERE id = $1::uuid`, [VIDEO]);
      },
      remove: async () => {
        await q(`DELETE FROM reels.song_picks WHERE video_job_id = $1::uuid`, [VIDEO]);
        await q(`DELETE FROM reels.video_jobs WHERE id = $1::uuid`, [VIDEO]);
      },
      // A pipeline re-run lays a new reel file beside the old one.
      changeFilesOutside: async () => void (await q(`UPDATE reels.video_jobs SET video_storage_path = $2 WHERE id = $1::uuid`, [VIDEO, `${VIDEO}/reel-rerun.mp4`])),
      close: () => pg.close(),
    };
  },
  tools: {
    browse: {
      happy: { args: { pool: 'music', query: 'Second' } },
      badTarget: { args: { pool: 'photos' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool (music, sfx); nothing is locked' },
    },
    set: {
      happy: { args: { path: 'caption/text', value: 'A different caption.' } },
      badTarget: { args: { path: 'nothing/here', value: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { path: 'caption/text' }, errors: ['bad_args'] },
      // fields.ts music/song: `locked` (the song changes only through score, which checks it exists).
      lockedField: { args: { path: 'music/song', value: 'song-b' } },
    },
    arrange: {
      happy: { args: { op: 'cover', target: { at_ms: 900 } } },
      badTarget: { args: { op: 'cover', target: { element: 'nothing' } }, errors: ['not_found', 'bad_args', 'not_for_this_type'] },
      missingField: { args: { target: { at_ms: 900 } }, errors: ['bad_args'] },
      lockedField: { na: 'a text on screen reel is one clip: arrange only moves the cover frame, which nothing locks' },
    },
    write: {
      happy: { args: { target: { element: 'words' }, brief: 'say nobody noticed' } },
      badTarget: { args: { target: { element: 'nothing' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'words' } }, errors: ['bad_args'] },
      lockedField: { args: { target: { path: 'music/song' }, brief: 'a calmer song' }, errors: ['bad_args', 'not_found', 'failed', 'not_for_this_type'] },
    },
    find: {
      happy: { args: { target: { element: 'scene' }, url: 'https://img.test/server-room.jpg' } },
      badTarget: { args: { target: { element: 'nothing' }, url: 'https://img.test/x.jpg' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene' } }, errors: ['bad_args', 'not_for_this_type'] },
      lockedField: { na: 'find replaces the background, which nothing locks' },
    },
    design: {
      happy: { args: { target: { element: 'words' }, brief: '{"center_y":0.8,"font_px":80}' } },
      badTarget: { args: { target: { element: 'nothing' }, brief: '{"font_px":80}' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'words' }, brief: 'make it bigger' }, errors: ['bad_args'] },
      lockedField: { na: 'the text plate is not locked' },
    },
    generate: {
      happy: { args: { target: { element: 'motion' }, kind: 'clip', brief: 'slower, calmer' } },
      badTarget: { args: { target: { element: 'nothing' }, kind: 'clip', brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'motion' } }, errors: ['bad_args'] },
      lockedField: { na: 'the clip and still are not locked' },
    },
    score: {
      happy: { args: { op: 'music', pick: 'song-b' } },
      badTarget: { args: { op: 'music', pick: 'no-such-song' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { pick: 'song-b' }, errors: ['bad_args'] },
      // Instagram attaches the song and always plays it from its start: its timing is fixed (INSTAGRAM_SONG_NOTE).
      lockedField: { args: { op: 'music', pick: 'song-a', target: { at_ms: 4000 } }, errors: ['not_for_this_type'] },
    },
    edit_html: {
      happy: { args: { target: { element: 'plate' }, html: `<div class="plate">${COPY}</div>` } },
      badTarget: { args: { target: { element: 'caption' }, html: '<div>x</div>' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'plate' } }, errors: ['bad_args'] },
      lockedField: { na: 'the text plate is not locked' },
    },
    time: {
      happy: { args: { op: 'place', what: 'hook', at_ms: 0, end_ms: 600 } },
      badTarget: { args: { op: 'place', what: 'nothing', at_ms: 0 }, errors: ['bad_args', 'not_found', 'not_for_this_type'] },
      missingField: { args: { what: 'hook', at_ms: 0 }, errors: ['bad_args'] },
      lockedField: { args: { op: 'place', what: 'music', at_ms: 3000 }, errors: ['not_for_this_type'] },
    },
  },
  freeSet: { path: 'caption/text', values: ['A different caption.', 'Another caption entirely.'] },
  notes: {
    wording: { instruction: 'Say nobody on the team noticed', stageTag: 'copy', calls: [{ tool: 'set', input: { path: 'words/text', value: NEW_COPY } }] },
    visual: { instruction: 'A slower, calmer clip', stageTag: 'motion', calls: [{ tool: 'generate', input: { target: { element: 'motion' }, kind: 'clip', brief: 'slower, calmer' } }] },
    remake: { instruction: 'Rewrite the words around nobody noticing', stageTag: 'copy', calls: [{ tool: 'write', input: { target: { element: 'words' }, brief: 'say nobody noticed' } }] },
  },
  paid: { tool: 'generate', input: { target: { element: 'motion' }, kind: 'clip', brief: 'slower, calmer' } },
  signBucket: 'reels-frames', // lib/revisions/kits/text-on-screen/live.ts signUrl → lib/reels/visual/storage.ts signFrameObject (mediaBucket('reels-frames'))
  sampleKey: `${VIDEO}/reel.mp4`,
  worker: 'social',
  // The kit's own identity: Undo restores a COPY of the old frame row (new visualJobId), by design (text-on-screen.ts restore).
  comparable: (r) => recipeKey(r as Parameters<typeof recipeKey>[0]),
};
