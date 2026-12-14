/**
 * Text on screen kit: the reel's rows. Reads one reel (video job, its frame row, its copy row, its
 * latest ok song pick and the kit's columns), and writes a whole recipe back in ONE guarded statement.
 *
 * The item is the video job (`reels.video_jobs`, the spine's native_ref); a change keeps that id, so the
 * spine item, its slot and its song stay attached. Rows are never deleted: a new still is a new
 * `visual_jobs` row, a words change also lands in `idea_copy_history`, a new song is a new ok
 * `song_picks` row (the publisher reads the newest). The kit's own columns (cover, per-reel mix, the
 * hook sound, the custom plate and the draft) are in db/revisions_kit_text_on_screen.sql; they are read
 * through to_jsonb so a database without them still loads.
 *
 * The guard (same as the old path's): the video row, its frame pointer and its record are still what
 * the change read, the reel is not locked, no stage of the idea is being made, and it is not posting.
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import { checkCopy, type CopyReport } from '@/lib/reels/copy/report';
import type { BucketId } from '@/lib/reels/scoring/decide';
import { colorProfileOrNoir } from '@/lib/reels/visual/color';
import type { BackgroundQa } from '@/lib/reels/visual/engine';
import type { Query } from '@/lib/social/store/pg';

import type { PostSnapshot } from '../../types';

import { HOOK_SOUNDS, readRecord, type Draft, type HookSound, type PlateDesign, type Reel, type Source } from './recipe';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SongOption = { audioId: string; title: string | null; artist: string | null; genre: string | null; vibes: string[]; durationMs: number | null };

/** A frame row to insert (a made still, or a copy of an older one on restore). */
export type VisualInsert = {
  id: string;
  category: string | null;
  story: string | null;
  onScreenCopy: string;
  scene: string | null;
  imagePrompt: string | null;
  backgroundPath: string;
  framePath: string;
  qa: BackgroundQa | null;
  render: Record<string, unknown>;
  warnings: string[];
  usd: number;
};

export type ReelStore = {
  read(q: Query, refs: ActionTarget): Promise<Reel | null>;
  status(q: Query, r: Reel): Promise<PostSnapshot['status']>;
  /** Why the reel can't change right now (locked, being made, posting), or null. */
  blocker(q: Query, r: Reel): Promise<string | null>;
  /** One guarded write of `after` over `before`. False when the guard failed (nothing written). */
  save(q: Query, before: Reel, after: Reel, extra?: { newVisual?: VisualInsert }): Promise<boolean>;
  visualRow(q: Query, id: string): Promise<Omit<VisualInsert, 'id'> | null>;
  /** The idea's sources: headlines and bodies as one text, and every page they cite. */
  sources(q: Query, postIdeaId: string): Promise<{ text: string; urls: string[] }>;
  songs(q: Query, query: string, limit: number): Promise<SongOption[]>;
  song(q: Query, audioId: string): Promise<SongOption | null>;
  /** Another idea assigned to the same New York day that holds this reel's song, or null. */
  songTakenBy(q: Query, r: Reel): Promise<string | null>;
  recentScenes(q: Query, r: Reel): Promise<string[]>;
};

/** reel_locks for this idea on the slate's New York day (lib/reels/locks.ts findReelLock). */
const LOCK_SQL = (j: string) =>
  `SELECT l.ny_date::text AS ny_date FROM reels.reel_locks l JOIN reels.score_slates s ON s.ny_date = l.ny_date
    WHERE s.id = ${j}.slate_id AND l.post_idea_id = ${j}.post_idea_id`;
/** A stage of this idea being made right now. */
const BUSY_SQL = (j: string) =>
  `EXISTS (SELECT 1 FROM reels.copy_jobs x WHERE x.post_idea_id = ${j}.post_idea_id AND x.status IN ('requested', 'running'))
   OR EXISTS (SELECT 1 FROM reels.visual_jobs x WHERE x.post_idea_id = ${j}.post_idea_id AND x.status IN ('requested', 'running'))
   OR EXISTS (SELECT 1 FROM reels.video_jobs x WHERE x.post_idea_id = ${j}.post_idea_id AND x.status IN ('requested', 'running'))
   OR EXISTS (SELECT 1 FROM reels.finish_requests x WHERE x.post_idea_id = ${j}.post_idea_id AND x.status = 'active')`;
/** Posting or posted. */
const POSTING_SQL = (j: string) =>
  `EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.publish_attempts pa ON pa.content_item_id = ci.id
             WHERE ci.vertical = 'reels' AND ci.native_ref = ${j}.id::text AND pa.status <> 'failed')
   OR EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.schedule sc ON sc.content_item_id = ci.id
             WHERE ci.vertical = 'reels' AND ci.native_ref = ${j}.id::text AND sc.status IN ('publishing', 'published'))
   OR EXISTS (SELECT 1 FROM social_hub.schedule sc WHERE sc.vertical = 'reels' AND sc.idea_ref = ${j}.post_idea_id::text AND sc.status = 'publishing')`;

type Row = Record<string, unknown> & {
  video_id: string;
  post_idea_id: string;
  slate_id: string | null;
  video_status: string;
  motion_prompt: string | null;
  video_storage_path: string | null;
  higgsfield_job_id: string | null;
  visual_job_id: string | null;
};

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const vol = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100 ? v : null);

function toReel(x: Row): Reel {
  const rec = readRecord(x.motion_prompt);
  const state = (x.revision_state && typeof x.revision_state === 'object' ? x.revision_state : {}) as { hookSound?: unknown; plate?: unknown; plateHtml?: unknown; handEdited?: unknown; draft?: unknown };
  const mix = (x.mix && typeof x.mix === 'object' ? x.mix : {}) as { audioVolume?: unknown; videoVolume?: unknown };
  const working = (x.working && typeof x.working === 'object' ? x.working : {}) as { builderRead?: unknown };
  const coverAt = x.cover_at_ms == null ? null : Number(x.cover_at_ms);
  const hookSound = (HOOK_SOUNDS as readonly unknown[]).includes(state.hookSound) ? (state.hookSound as HookSound) : 'auto';
  return {
    videoId: x.video_id,
    postIdeaId: x.post_idea_id,
    slateId: x.slate_id,
    bucket: str(x.bucket),
    framework: str(x.framework),
    copyStatus: str(x.copy_status),
    videoStatus: x.video_status,
    words: { onScreenCopy: str(x.on_screen_copy) ?? '', fullStoryCue: str(x.full_story_cue)?.trim() ? str(x.full_story_cue)!.trim() : null },
    caption: {
      text: str(x.caption) ?? '',
      callToAction: str(x.call_to_action) ?? '',
      viewerStake: str(x.viewer_stake) ?? '',
      builderRead: str(working.builderRead) ?? '',
      hashtags: Array.isArray(x.hashtags) ? (x.hashtags as string[]) : [],
      sources: Array.isArray(x.sources) ? (x.sources as Source[]) : [],
    },
    still: {
      visualJobId: x.visual_job_id,
      scene: str(x.scene) ?? '',
      grade: colorProfileOrNoir((x.render as { colorProfile?: unknown } | null)?.colorProfile),
      category: str(x.category),
      story: str(x.story),
      backgroundPath: str(x.background_storage_path),
      framePath: str(x.frame_storage_path),
      imagePrompt: str(x.image_prompt),
      render: (x.render && typeof x.render === 'object' ? x.render : {}) as Record<string, unknown>,
    },
    motion: { record: x.motion_prompt, kling: rec.kling, hook: rec.hook, routed: rec.routed, timing: rec.timing },
    video: { path: x.video_storage_path, higgsfieldJobId: x.higgsfield_job_id },
    hookSound,
    plate: state.plate && typeof state.plate === 'object' ? (state.plate as PlateDesign) : null,
    plateHtml: str(state.plateHtml),
    handEdited: Array.isArray(state.handEdited) ? state.handEdited.filter((e): e is string => typeof e === 'string') : [],
    music: { pickId: str(x.pick_id), audioId: str(x.picked_audio_id), title: str(x.picked_title), artist: str(x.picked_artist) },
    mix: { song: vol(mix.audioVolume), clip: vol(mix.videoVolume) },
    cover: { atMs: coverAt != null && Number.isFinite(coverAt) ? coverAt : null, url: str(x.cover_url) },
    draft: (state.draft && typeof state.draft === 'object' ? state.draft : {}) as Draft,
  };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function copyChanged(a: Reel, b: Reel): boolean {
  return a.words.onScreenCopy !== b.words.onScreenCopy || a.words.fullStoryCue !== b.words.fullStoryCue || !sameJson(a.caption, b.caption);
}

/** The kit's state column: everything the reel's own columns don't hold. */
function stateOf(r: Reel): Record<string, unknown> {
  return { hookSound: r.hookSound, plate: r.plate, plateHtml: r.plateHtml, handEdited: r.handEdited, draft: r.draft };
}

function checksFor(r: Reel, known: readonly string[]): unknown {
  const report: CopyReport = {
    onScreenCopy: r.words.onScreenCopy,
    viewerStake: r.caption.viewerStake,
    caption: r.caption.text,
    builderRead: r.caption.builderRead,
    callToAction: r.caption.callToAction,
    hashtags: r.caption.hashtags,
    sources: r.caption.sources,
    working: { hookDrafts: [], copyDraft: '', captionDraft: '', remainingPatterns: [] },
  };
  try {
    return r.bucket ? checkCopy(report, r.bucket as BucketId, known) : null;
  } catch {
    return null;
  }
}

export const sqlReelStore: ReelStore = {
  async read(q, refs) {
    const id = refs.videoJobId ?? '';
    if (!UUID.test(id)) return null;
    const { rows } = await q(
      `SELECT j.id::text AS video_id, j.post_idea_id::text AS post_idea_id, j.slate_id::text AS slate_id, j.status AS video_status,
              j.motion_prompt, j.video_storage_path, j.higgsfield_job_id, j.visual_job_id::text AS visual_job_id,
              to_jsonb(j)->'cover_at_ms' AS cover_at_ms, to_jsonb(j)->>'cover_url' AS cover_url,
              to_jsonb(j)->'mix' AS mix, to_jsonb(j)->'revision_state' AS revision_state,
              v.category, v.story, v.scene, v.background_storage_path, v.frame_storage_path, v.render, v.image_prompt,
              c.status AS copy_status, c.on_screen_copy, c.caption, c.call_to_action, c.viewer_stake, c.hashtags,
              c.sources, c.working, c.bucket, c.framework, c.full_story_cue,
              p.id::text AS pick_id, p.picked_audio_id, p.picked_title, p.picked_artist
         FROM reels.video_jobs j
         LEFT JOIN reels.visual_jobs v ON v.id = j.visual_job_id
         LEFT JOIN reels.idea_copy c ON c.slate_id = j.slate_id AND c.post_idea_id = j.post_idea_id
         LEFT JOIN LATERAL (
           SELECT id, picked_audio_id, picked_title, picked_artist FROM reels.song_picks
            WHERE video_job_id = j.id AND status = 'ok' ORDER BY finished_at DESC NULLS LAST, requested_at DESC LIMIT 1
         ) p ON true
        WHERE j.id = $1::uuid`,
      [id],
    );
    const row = rows[0] as Row | undefined;
    if (!row || (refs.postIdeaId && refs.postIdeaId !== row.post_idea_id)) return null;
    return toReel(row);
  },

  async status(q, r) {
    const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'reels' AND native_ref = $1`, [r.videoId])).rows[0]?.id as string | undefined;
    if (item) {
      const posting = await q(
        `SELECT 1 FROM social_hub.publish_attempts WHERE content_item_id = $1::uuid AND status <> 'failed'
         UNION ALL SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1::uuid AND status IN ('publishing', 'published') LIMIT 1`,
        [item],
      );
      if (posting.rows.length) return 'published';
      const rejected = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1::uuid AND decision = 'rejected'`, [item]);
      if (rejected.rows.length) return 'rejected';
    }
    if (r.videoStatus !== 'ok' || !r.video.path) return 'preview';
    const slot = await q(
      `SELECT 1 FROM social_hub.schedule WHERE vertical = 'reels' AND status = 'scheduled'
          AND (idea_ref = $1 OR ($2::uuid IS NOT NULL AND content_item_id = $2::uuid)) LIMIT 1`,
      [r.postIdeaId, item ?? null],
    );
    if (slot.rows.length) return 'scheduled';
    if (item) {
      const ok = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1::uuid AND decision = 'approved'`, [item]);
      if (ok.rows.length) return 'approved';
    }
    return 'review';
  },

  async blocker(q, r) {
    const { rows } = await q(
      `SELECT (SELECT l.ny_date FROM (${LOCK_SQL('j')}) l LIMIT 1) AS locked, (${BUSY_SQL('j')}) AS busy, (${POSTING_SQL('j')}) AS posting
         FROM (SELECT $1::uuid AS id, $2::uuid AS slate_id, $3::uuid AS post_idea_id) j`,
      [r.videoId, r.slateId, r.postIdeaId],
    );
    const x = rows[0] ?? {};
    if (x.locked) return `This text on screen reel is locked for ${x.locked} and stays as generated.`;
    if (x.posting) return 'This text on screen reel is posting or has posted.';
    if (x.busy) return 'Part of this text on screen reel is being made right now. Try again once it is finished.';
    return null;
  },

  async save(q, before, after, extra) {
    const v = extra?.newVisual;
    const params: unknown[] = [];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const guard = `SELECT j.id, j.slate_id, j.post_idea_id FROM reels.video_jobs j
        WHERE j.id = ${p(before.videoId)}::uuid AND j.status = 'ok'
          AND j.video_storage_path IS NOT DISTINCT FROM ${p(before.video.path)}::text
          AND j.visual_job_id IS NOT DISTINCT FROM ${p(before.still.visualJobId)}::uuid
          AND j.motion_prompt IS NOT DISTINCT FROM ${p(before.motion.record)}::text
          AND EXISTS (SELECT 1 FROM reels.idea_copy c WHERE c.slate_id = j.slate_id AND c.post_idea_id = j.post_idea_id
                        AND c.on_screen_copy IS NOT DISTINCT FROM ${p(before.words.onScreenCopy)}::text)
          AND NOT EXISTS (${LOCK_SQL('j')})
          AND NOT (${BUSY_SQL('j')})
          AND NOT (${POSTING_SQL('j')})
        FOR UPDATE OF j`;
    const ctes = [`guard AS (${guard})`];
    if (v) {
      ctes.push(`vis AS (
        INSERT INTO reels.visual_jobs (id, post_idea_id, slate_id, status, requested_at, started_at, finished_at, category, story,
                                       on_screen_copy, scene, image_prompt, background_storage_path, frame_storage_path, background_qa, render, warnings, usd)
        SELECT ${p(v.id)}::uuid, g.post_idea_id, g.slate_id, 'ok', clock_timestamp(), clock_timestamp(), clock_timestamp(), ${p(v.category)}::text, ${p(v.story)}::text,
               ${p(v.onScreenCopy)}::text, ${p(v.scene)}::text, ${p(v.imagePrompt)}::text, ${p(v.backgroundPath)}::text, ${p(v.framePath)}::text,
               ${p(v.qa ? JSON.stringify(v.qa) : null)}::jsonb, ${p(JSON.stringify(v.render))}::jsonb, ${p(JSON.stringify(v.warnings))}::jsonb, ${p(v.usd)}::numeric
          FROM guard g RETURNING id)`);
    }
    if (copyChanged(before, after)) {
      const known = (await this.sources(q, after.postIdeaId)).urls;
      ctes.push(`cp AS (
        UPDATE reels.idea_copy c SET on_screen_copy = ${p(after.words.onScreenCopy)}::text,
               full_story_cue = ${p(after.words.fullStoryCue)}::text, full_story_below = ${p(!!after.words.fullStoryCue)}::boolean,
               caption = ${p(after.caption.text)}::text, call_to_action = ${p(after.caption.callToAction)}::text,
               viewer_stake = ${p(after.caption.viewerStake)}::text, hashtags = ${p(after.caption.hashtags)}::text[],
               sources = ${p(JSON.stringify(after.caption.sources))}::jsonb,
               working = jsonb_set(COALESCE(c.working, '{}'::jsonb), '{builderRead}', to_jsonb(${p(after.caption.builderRead)}::text)),
               checks = COALESCE(${p(JSON.stringify(checksFor(after, known)))}::jsonb, c.checks)
          FROM guard g WHERE c.slate_id = g.slate_id AND c.post_idea_id = g.post_idea_id
        RETURNING c.*)`);
      ctes.push(`hist AS (
        INSERT INTO reels.idea_copy_history (slate_id, post_idea_id, run_id, prompt_version, model, bucket, framework, status,
                                             on_screen_copy, viewer_stake, caption, call_to_action, hashtags, sources, checks,
                                             working, variants, full_story_below, full_story_cue)
        SELECT slate_id, post_idea_id, run_id, prompt_version, model, bucket, framework, status, on_screen_copy, viewer_stake,
               caption, call_to_action, hashtags, sources, checks, working, variants, full_story_below, full_story_cue
          FROM cp)`);
    }
    if (after.music.audioId && after.music.audioId !== before.music.audioId) {
      ctes.push(`song AS (
        INSERT INTO reels.song_picks (video_job_id, post_idea_id, status, requested_at, started_at, finished_at, picked_audio_id, picked_title, picked_artist, question_set_version)
        SELECT g.id, g.post_idea_id, 'ok', clock_timestamp(), clock_timestamp(), clock_timestamp(), ${p(after.music.audioId)}::text, ${p(after.music.title)}::text,
               ${p(after.music.artist)}::text, 'revision'
          FROM guard g RETURNING id)`);
    }
    const sets = [
      `visual_job_id = ${p(after.still.visualJobId)}::uuid`,
      `video_storage_path = ${p(after.video.path)}::text`,
      `motion_prompt = ${p(after.motion.record)}::text`,
      `higgsfield_job_id = ${p(after.video.higgsfieldJobId)}::text`,
    ];
    // The kit's columns, only when they change (a database without them still takes the rest).
    if (before.cover.atMs !== after.cover.atMs) sets.push(`cover_at_ms = ${p(after.cover.atMs)}::integer`);
    if (before.cover.url !== after.cover.url) sets.push(`cover_url = ${p(after.cover.url)}::text`);
    if (!sameJson(before.mix, after.mix)) {
      const mix = after.mix.song == null && after.mix.clip == null ? null : { audioVolume: after.mix.song, videoVolume: after.mix.clip };
      sets.push(`mix = ${p(mix ? JSON.stringify(mix) : null)}::jsonb`);
    }
    if (!sameJson(stateOf(before), stateOf(after))) sets.push(`revision_state = ${p(JSON.stringify(stateOf(after)))}::jsonb`);
    ctes.push(`vid AS (UPDATE reels.video_jobs j SET ${sets.join(', ')} FROM guard g WHERE j.id = g.id RETURNING j.id)`);
    try {
      const { rows } = await q(`WITH ${ctes.join(',\n')} SELECT (SELECT count(*) FROM vid)::int AS n`, params);
      return Number(rows[0]?.n ?? 0) === 1;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/cover_at_ms|cover_url|"mix"|revision_state/.test(msg)) {
        throw new Error('The text on screen revision columns are not in the database yet (db/revisions_kit_text_on_screen.sql).');
      }
      throw e;
    }
  },

  async visualRow(q, id) {
    const { rows } = await q(
      `SELECT category, story, on_screen_copy, scene, image_prompt, background_storage_path, frame_storage_path, background_qa, render, warnings
         FROM reels.visual_jobs WHERE id = $1::uuid`,
      [id],
    );
    const v = rows[0];
    if (!v) return null;
    return {
      category: v.category,
      story: v.story,
      onScreenCopy: v.on_screen_copy,
      scene: v.scene,
      imagePrompt: v.image_prompt,
      backgroundPath: v.background_storage_path,
      framePath: v.frame_storage_path,
      qa: v.background_qa,
      render: v.render ?? {},
      warnings: Array.isArray(v.warnings) ? v.warnings : [],
      usd: 0,
    };
  },

  async sources(q, postIdeaId) {
    const { rows } = await q(
      `SELECT m.url, m.headline, m.body, m.citation_urls FROM reels.idea_sources_v m
        WHERE m.post_idea_id = $1::uuid ORDER BY CASE m.role WHEN 'primary' THEN 0 WHEN 'supporting' THEN 1 ELSE 2 END, m.joined_at`,
      [postIdeaId],
    );
    return {
      text: rows.map((x) => `${x.headline ?? ''}\n${x.body ?? ''}`).join('\n\n'),
      urls: [...new Set(rows.flatMap((x) => [x.url as string, ...((x.citation_urls as string[] | null) ?? [])]))],
    };
  },

  async songs(q, query, limit) {
    const like = `%${query.trim().replace(/[%_]/g, '')}%`;
    const { rows } = await q(
      `SELECT audio_id, title, COALESCE(display_artist, ig_username) AS artist, genre, vibes, duration_in_ms
         FROM reels.songs
        WHERE audio_type = 'music'
          AND ($1 = '%%' OR title ILIKE $1 OR display_artist ILIKE $1 OR ig_username ILIKE $1 OR genre ILIKE $1
               OR array_to_string(vibes, ' ') ILIKE $1 OR array_to_string(instruments, ' ') ILIKE $1)
        ORDER BY last_seen_trending_at DESC, trending_rank ASC
        LIMIT $2`,
      [like, Math.max(1, Math.min(50, limit))],
    );
    return rows.map((x) => ({ audioId: x.audio_id, title: x.title, artist: x.artist, genre: x.genre, vibes: x.vibes ?? [], durationMs: x.duration_in_ms }));
  },

  async song(q, audioId) {
    const { rows } = await q(
      `SELECT audio_id, title, COALESCE(display_artist, ig_username) AS artist, genre, vibes, duration_in_ms FROM reels.songs WHERE audio_id = $1`,
      [audioId],
    );
    const x = rows[0];
    return x ? { audioId: x.audio_id, title: x.title, artist: x.artist, genre: x.genre, vibes: x.vibes ?? [], durationMs: x.duration_in_ms } : null;
  },

  async songTakenBy(q, r) {
    if (!r.music.audioId || !r.slateId) return null;
    const { rows } = await q(
      `SELECT p.post_idea_id::text AS idea FROM reels.song_picks p
         JOIN reels.video_jobs v ON v.id = p.video_job_id
         JOIN reels.score_slates sl ON sl.id = v.slate_id
        WHERE p.status = 'ok' AND p.picked_audio_id = $1 AND p.post_idea_id <> $2::uuid
          AND sl.ny_date = (SELECT ny_date FROM reels.score_slates WHERE id = $3::uuid)
        LIMIT 1`,
      [r.music.audioId, r.postIdeaId, r.slateId],
    );
    return (rows[0]?.idea as string | undefined) ?? null;
  },

  async recentScenes(q, r) {
    const { rows } = await q(
      `SELECT scene FROM reels.visual_jobs WHERE status = 'ok' AND scene IS NOT NULL AND id IS DISTINCT FROM $1::uuid ORDER BY finished_at DESC NULLS LAST LIMIT 10`,
      [r.still.visualJobId],
    );
    return rows.map((x) => x.scene as string);
  },
};
