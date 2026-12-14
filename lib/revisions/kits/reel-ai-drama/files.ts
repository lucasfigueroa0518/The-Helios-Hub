/**
 * Where an AI Drama reel's recipe lives. The script is the newest `writer_draft` artifact, the frames the newest
 * `director_plan`, the pictures the newest `inventory`, the post words `post_text` / `post_caption`; the sound plan is
 * `sound_cues.json` in the job's working folder (`<jobs>/<job>/render/project`). What the pipeline has no place for
 * (which lines wait for a voice, which frames wait for a rebuild, holds, transitions, custom pieces, the mix, word
 * pins) is the kit's own `revision_recipe` artifact. G7: the chosen cover is a `cover` artifact
 * ({ cover_at_ms, cover_url }) the publisher reads.
 *
 * Every write ADDS rows (artifacts are append-only; the newest of a kind wins), so Undo adds the old content back.
 * Pure mapping here; the database and disk are reached through the small handle in `DramaDb`.
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseFrames } from '@/explainers/world-kit/frames.mjs';
import type { Queryable } from '@/lib/explainers/db';
import type { SoundCues } from '@/lib/reel-ai-drama/render/sound-design';
import type { Asset, DirectorPlan, PostText, StoryboardFrame, VisualsInventory, WriterDraft } from '@/lib/reel-ai-drama/types';
import type { PostSnapshot } from '@/lib/revisions/types';

import { clockOf, joinCaption, splitCaption } from '../explainers/files';
import { clone } from '../../toolbox';
import { dbOf, gainOf, MUSIC_ACTIONS, type Line, type Media, type MusicAction, type Scene, type VideoRecipe } from '../explainers/video-core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isJobId = (s: string | null | undefined): s is string => UUID.test(s ?? '');

// ── The rows ───────────────────────────────────────────────────────────────

export type Pointer = { path: string; bytes: number | null; location: 'local' | 'bucket' };
export type DramaSide = {
  ids: string[];
  unvoiced: string[];
  stale: string[];
  custom: Record<string, string>;
  /** Frames whose custom code is their whole module, hand-edited (edit_html); otherwise custom code is a custom piece. */
  hand?: string[];
  briefs: Record<string, string>;
  holds: Record<string, number>;
  transitions: Record<string, string>;
  speeds: Record<string, number>;
  durations: Record<string, number>;
  prompts: Record<string, string>;
  voice: { voice_id: string | null; speed: number };
  captions: VideoRecipe['captions'];
  music: { on: boolean; level_db: number };
  sfx_on: boolean;
  mix: VideoRecipe['mix'];
  syncs: VideoRecipe['syncs'];
  /** Numbers the production's script carried (the facts baseline), set at the first revision. */
  known?: string[];
  /** Lines a revision has edited since the production's facts check. */
  edited?: string[];
};
export type DramaRows = {
  draft: WriterDraft | null;
  plan: DirectorPlan | null;
  inventory: VisualsInventory | null;
  post: PostText | null;
  caption: string | null;
  side: DramaSide | null;
  cover: { cover_at_ms: number | null; cover_url: string | null } | null;
  video: Pointer | null;
  sheet: Pointer | null;
};
export type DramaJob = { id: string; pitch_id: string; status: string; title: string; spend_cap_usd: number; spend_usd?: number };

const KINDS = ['writer_draft', 'director_plan', 'inventory', 'post_text', 'post_caption', 'revision_recipe', 'cover', 'video', 'contact_sheet'] as const;
const POSTING = `EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.publish_attempts p ON p.content_item_id = ci.id
                  WHERE ci.vertical = 'reel_ai_drama' AND ci.native_ref = j.id::text
                    AND p.status IN ('requested', 'creating', 'processing', 'publishing', 'published'))`;

const parse = <T>(s: string | null | undefined): T | null => {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
};

export async function readDramaJob(db: Queryable, jobId: string): Promise<DramaJob | null> {
  const { rows } = await db.query<DramaJob & { spend_cap_usd: string | number; spend_usd: string | number }>(
    `SELECT j.id::text AS id, j.pitch_id::text AS pitch_id, j.status, coalesce(p.title, '') AS title, j.spend_cap_usd, j.spend_usd
       FROM reel_ai_drama.jobs j LEFT JOIN reel_ai_drama.pitches p ON p.id = j.pitch_id WHERE j.id = $1`,
    [jobId],
  );
  return rows[0] ? { ...rows[0], spend_cap_usd: Number(rows[0].spend_cap_usd), spend_usd: Number(rows[0].spend_usd) || 0 } : null;
}

export async function readRows(db: Queryable, jobId: string): Promise<DramaRows> {
  const { rows } = await db.query<{ kind: string; content: string | null; storage_path: string | null; bytes: string | number | null; storage_location: string | null }>(
    `SELECT DISTINCT ON (kind) kind, content, storage_path, bytes, storage_location FROM reel_ai_drama.artifacts
      WHERE job_id = $1 AND kind = ANY($2::text[]) ORDER BY kind, seq DESC`,
    [jobId, [...KINDS]],
  );
  const by = new Map(rows.map((r) => [r.kind, r]));
  const ptr = (k: string): Pointer | null => {
    const r = by.get(k);
    return r?.storage_path ? { path: r.storage_path, bytes: r.bytes == null ? null : Number(r.bytes), location: r.storage_location === 'bucket' ? 'bucket' : 'local' } : null;
  };
  return {
    draft: parse<WriterDraft>(by.get('writer_draft')?.content),
    plan: parse<DirectorPlan>(by.get('director_plan')?.content),
    inventory: parse<VisualsInventory>(by.get('inventory')?.content),
    post: parse<PostText>(by.get('post_text')?.content),
    caption: by.get('post_caption')?.content?.trim() || null,
    side: parse<DramaSide>(by.get('revision_recipe')?.content),
    cover: parse(by.get('cover')?.content),
    video: ptr('video'),
    sheet: ptr('contact_sheet'),
  };
}

/** The engine's status words (as lib/reel-ai-drama/revisions.ts decides them). */
export async function dramaStatus(db: Queryable, jobId: string): Promise<{ job: string; status: PostSnapshot['status'] } | null> {
  const { rows } = await db.query<{ status: string; verdict: string | null; posted: boolean; booked: boolean }>(
    `SELECT j.status,
            CASE WHEN f.verdict = 'rejected' OR ap.decision = 'rejected' THEN 'rejected' ELSE coalesce(ap.decision, f.verdict) END AS verdict,
            EXISTS (SELECT 1 FROM social_hub.publish_attempts p WHERE p.content_item_id = ci.id AND p.status IN ('requested', 'creating', 'processing', 'publishing', 'published')) AS posted,
            EXISTS (SELECT 1 FROM social_hub.schedule s WHERE s.content_item_id = ci.id AND s.status IN ('scheduled', 'publishing')) AS booked
       FROM reel_ai_drama.jobs j
       LEFT JOIN reel_ai_drama.feedback f ON f.job_id = j.id
       LEFT JOIN social_hub.content_items ci ON ci.vertical = 'reel_ai_drama' AND ci.native_ref = j.id::text
       LEFT JOIN social_hub.approvals ap ON ap.content_item_id = ci.id
      WHERE j.id = $1`,
    [jobId],
  );
  const r = rows[0];
  if (!r) return null;
  const status: PostSnapshot['status'] = r.posted ? 'published' : r.verdict === 'rejected' ? 'rejected' : r.booked ? 'scheduled' : r.verdict === 'approved' ? 'approved' : r.status === 'ok' ? 'review' : 'preview';
  return { job: r.status, status };
}

/** Add a text row while the job is finished and not posting. Returns false when the guard stopped it. */
export async function addText(db: Queryable, jobId: string, kind: string, content: string): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.artifacts (job_id, kind, content)
     SELECT j.id, $2, $3 FROM reel_ai_drama.jobs j WHERE j.id = $1 AND j.status = 'ok' AND NOT ${POSTING}
     RETURNING id`,
    [jobId, kind, content],
  );
  return rows.length === 1;
}

/** Point the job at a new video (and sheet) by adding rows, while it is finished and not posting. */
export async function addVideo(db: Queryable, jobId: string, video: Pointer, sheet: Pointer | null): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>(
    `WITH guard AS (SELECT j.id FROM reel_ai_drama.jobs j WHERE j.id = $1 AND j.status = 'ok' AND NOT ${POSTING} FOR UPDATE OF j),
     vid AS (INSERT INTO reel_ai_drama.artifacts (job_id, kind, storage_path, bytes, storage_location) SELECT g.id, 'video', $2, $3, $4 FROM guard g RETURNING id),
     cs AS (INSERT INTO reel_ai_drama.artifacts (job_id, kind, storage_path, bytes, storage_location) SELECT g.id, 'contact_sheet', $5, $6, $7 FROM guard g WHERE $5::text IS NOT NULL RETURNING id)
     SELECT (SELECT count(*) FROM vid)::int AS n`,
    [jobId, video.path, video.bytes, video.location, sheet?.path ?? null, sheet?.bytes ?? null, sheet?.location ?? 'local'],
  );
  return Number(rows[0]?.n ?? 0) === 1;
}

/** The newest contact_sheet row's seq (0 when there is none): a snapshot keeps it, so Undo knows which sheets came after. */
export async function sheetSeqOf(db: Queryable, jobId: string): Promise<number> {
  const { rows } = await db.query<{ seq: string | number | null }>(`SELECT max(seq) AS seq FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = 'contact_sheet'`, [jobId]);
  return Number(rows[0]?.seq ?? 0);
}

/**
 * Undo of a reel that had no contact sheet: the sheets added after the snapshot (`seq` past what it kept) are taken
 * off, so the reel is back exactly as it was. Those rows are the revision's own renders (Undo is refused when the
 * files moved on outside it); the stored files stay. Same guard as addVideo: finished, not posting.
 */
// Deleting rows here is accepted (lead, 2026-12-11): only the revision's own sheet pointers go, their files stay in the bucket, and a null placeholder row would show a broken sheet in the hub.
export async function dropSheetsAfter(db: Queryable, jobId: string, seq: number): Promise<boolean> {
  const { rows } = await db.query<{ ok: boolean }>(
    `WITH guard AS (SELECT j.id FROM reel_ai_drama.jobs j WHERE j.id = $1 AND j.status = 'ok' AND NOT ${POSTING} FOR UPDATE OF j),
     del AS (DELETE FROM reel_ai_drama.artifacts a USING guard g WHERE a.job_id = g.id AND a.kind = 'contact_sheet' AND a.seq > $2 RETURNING a.id)
     SELECT EXISTS (SELECT 1 FROM guard) AS ok, (SELECT count(*) FROM del)::int AS n`,
    [jobId, seq],
  );
  return Boolean(rows[0]?.ok);
}

// ── Rows → recipe ──────────────────────────────────────────────────────────

const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
};

export function emptySide(plan: DirectorPlan | null): DramaSide {
  return {
    ids: (plan?.frames ?? []).map((f) => `f${f.n}`),
    unvoiced: [],
    stale: [],
    custom: {},
    briefs: {},
    holds: {},
    transitions: {},
    speeds: {},
    durations: {},
    prompts: {},
    voice: { voice_id: null, speed: 1 },
    captions: { on: true, look: 'kit', overrides: [] },
    music: { on: true, level_db: 0 },
    sfx_on: true,
    mix: { voice_db: 0, music_db: 0, sfx_db: 0, loudness_lufs: -14 },
    syncs: [],
  };
}

const cropText = (c: { x: number; y: number; w: number; h: number } | undefined) => (c ? `${c.x},${c.y},${c.w},${c.h}` : null);
const cropOf = (s: string | null) => {
  const n = (s ?? '').split(',').map(Number);
  return n.length === 4 && n.every(Number.isFinite) ? { x: n[0]!, y: n[1]!, w: n[2]!, h: n[3]! } : undefined;
};

function sceneOfFrame(f: StoryboardFrame, id: string, draft: WriterDraft | null, inv: VisualsInventory | null, side: DramaSide): Scene {
  const lines: Line[] = [];
  for (const lid of f.line_ids) {
    const l = draft?.rungs.flatMap((r) => r.lines).find((x) => x.id === lid);
    if (!l) continue;
    lines.push({ id: l.id, text: l.text, on_screen: l.on_screen, pause_ms: Math.round((l.pause_after ?? 0) * 1000), speed: side.speeds[l.id] ?? null, fact_ids: l.fact_ids, voiced: !side.unvoiced.includes(l.id) });
  }
  const rung = draft?.rungs.find((r) => r.lines.some((l) => f.line_ids.includes(l.id)));
  const bp = f.blueprint ?? null;
  const media: Media[] = (bp?.pieces ?? [])
    .filter((p) => p.asset)
    .map((p) => {
      const a = inv?.assets.find((x) => x.id === p.asset);
      return { id: p.id, asset: p.asset ?? null, url: a?.url ?? (a?.file ? `file:${a.file}` : null), credit: a?.credit ?? null, license: a?.license ?? null, treatment: p.treatment ?? '', crop: cropText(p.crop), on: p.on ?? '', made: Boolean(a?.made), prompt: side.prompts[p.asset!] ?? null };
    });
  return {
    id,
    number: f.n,
    name: f.name,
    beat: f.treatment === 'close' ? 'close' : rung?.id ?? '',
    code_owned: f.treatment === 'close' || !bp,
    lines,
    on_screen: f.on_screen ?? '',
    shows: f.purpose ?? '',
    shots: (f.shots ?? []).map((s) => `${s.at}: ${s.shows}`).join('\n'),
    duration_ms: side.durations[id] ?? null,
    hold_ms: side.holds[id] ?? 0,
    transition: side.transitions[id] ?? 'cut',
    camera: bp?.camera?.move ?? 'hold',
    look: bp?.ground ?? '',
    motion: bp?.arrangement ?? '',
    style: bp?.style ?? '',
    media,
    custom_html: side.custom[id] ?? null,
    ...(side.hand?.includes(id) && side.custom[id] ? { hand_edited: true } : {}),
    design_brief: side.briefs[id] ?? null,
    stale: side.stale.includes(id),
  };
}

const ACTIONS = new Set<string>(MUSIC_ACTIONS);

export function toRecipe(job: DramaJob, rows: DramaRows, projectDir: string | null, dramaCaption: string | null): VideoRecipe {
  const side = { ...emptySide(rows.plan), ...(rows.side ?? {}) };
  const frames = rows.plan?.frames ?? [];
  const ids = frames.map((f, i) => side.ids[i] ?? `f${f.n}`);
  const scenes = frames.map((f, i) => sceneOfFrame(f, ids[i]!, rows.draft, rows.inventory, side));
  const cues = projectDir ? readJson<SoundCues>(path.join(projectDir, 'sound_cues.json')) : null;
  const meta = projectDir ? readJson<{ voices?: { frame: number; words?: { text: string; start: number; end: number }[] }[] }>(path.join(projectDir, 'audio_meta.json')) : null;
  // Paced lengths from the storyboard the pipeline last wrote.
  if (projectDir && fs.existsSync(path.join(projectDir, 'STORYBOARD.md'))) {
    const paced = parseFrames(fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8')) as { number: number; duration: number }[];
    for (const s of scenes) if (s.duration_ms == null) {
      const p = paced.find((x) => x.number === s.number);
      if (p && Number.isFinite(p.duration)) s.duration_ms = Math.round(p.duration * 1000);
    }
  }
  const clock = clockOf(scenes, meta as never);
  const music = (cues?.music ?? []).map((m, i) => ({ id: `m${i + 1}`, at_ms: Math.round(m.t * 1000), action: (ACTIONS.has(m.action) ? m.action : 'change') as MusicAction, style: m.style, level_db: dbOf(m.gain), dur_ms: m.dur != null ? Math.round(m.dur * 1000) : null, anchor: null }));
  const sfx = (cues?.stingers ?? []).map((s, i) => ({ id: `s${i + 1}`, at_ms: Math.round(s.t * 1000), kind: s.kind, what: s.id ?? s.kind, dur_ms: Math.round(s.dur * 1000), level_db: dbOf(s.gain), anchor: null }));
  const fullCaption = rows.caption ?? dramaCaption ?? '';
  const cap = splitCaption(fullCaption);
  return {
    version: 1,
    job_id: job.id,
    folder: Boolean(projectDir),
    scenes,
    voice: { voice_id: side.voice.voice_id, speed: side.voice.speed, pronounce: rows.draft?.pronounce ?? [] },
    captions: side.captions,
    music: { on: side.music.on && music.length > 0, track: music[0]?.style ?? null, mood: music[0]?.style ?? null, level_db: side.music.level_db, changes: music },
    sfx: { on: side.sfx_on, events: sfx },
    mix: side.mix,
    caption: { text: cap.text, hashtags: cap.hashtags.length ? cap.hashtags : rows.post?.hashtags ?? [], locked: Boolean(rows.caption) },
    cover: { at_ms: rows.cover?.cover_at_ms ?? null, url: rows.cover?.cover_url ?? null },
    syncs: side.syncs,
    clock,
    item: { id: job.pitch_id, topic: job.title, source: null },
  };
}

// ── Recipe → rows ──────────────────────────────────────────────────────────

/** The script with the recipe's words, pauses, pronunciations and line order (lines stay in their rung, or follow their scene's beat). */
export function draftOf(base: WriterDraft, r: VideoRecipe): WriterDraft {
  const next = clone(base);
  const old = new Map(base.rungs.flatMap((g) => g.lines.map((l) => [l.id, l] as const)));
  const rungIds = new Set(base.rungs.map((g) => g.id));
  for (const g of next.rungs) g.lines = [];
  let last = next.rungs[0];
  for (const s of r.scenes) {
    const into = next.rungs.find((g) => g.id === s.beat) ?? last;
    if (!into) continue;
    for (const l of s.lines) {
      const was = old.get(l.id);
      into.lines.push({ ...(was ?? { id: l.id, fact_ids: [], must_show: null }), id: l.id, text: l.text, on_screen: l.on_screen, fact_ids: l.fact_ids, pause_after: l.pause_ms ? l.pause_ms / 1000 : was?.pause_after ?? null } as WriterDraft['rungs'][number]['lines'][number]);
    }
    if (rungIds.has(s.beat)) last = into;
  }
  next.rungs = next.rungs.filter((g) => g.lines.length);
  next.pronounce = r.voice.pronounce;
  next.word_count = r.scenes.flatMap((s) => s.lines).reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);
  return next;
}

/** The frames with the recipe's order, words, look, camera and pictures. Asset ids follow a picture's url into the inventory. */
export function planOf(base: DirectorPlan, prevIds: string[], r: VideoRecipe, inv: VisualsInventory | null): DirectorPlan {
  const next = clone(base);
  const byId = new Map(base.frames.map((f, i) => [prevIds[i] ?? `f${f.n}`, f] as const));
  const assetFor = (m: Media) => inv?.assets.find((a) => m.url != null && (a.url ?? `file:${a.file}`) === m.url)?.id ?? m.asset ?? undefined;
  next.frames = r.scenes.map((s, i) => {
    const was = byId.get(s.id);
    const f: StoryboardFrame = clone(was ?? { n: i + 1, name: s.name, line_ids: [], treatment: 'board', asset_ids: [], purpose: '', music: 'hold', on_screen: null, blueprint: { ground: 'charcoal', style: 'paper', arrangement: 'solo', pieces: [], labels: [], speech: [], marks: [], arrows: [], camera: { move: 'hold', stops: [] }, sounds: [] } });
    f.n = i + 1;
    f.name = s.name;
    f.line_ids = s.lines.map((l) => l.id);
    f.on_screen = s.on_screen || null;
    f.purpose = s.shows;
    if (s.shots.trim()) {
      f.shots = s.shots.split('\n').filter(Boolean).map((row) => {
        const [at, ...rest] = row.split(':');
        const old = (was?.shots ?? []).find((x) => x.at === at!.trim());
        return { at: at!.trim(), shows: rest.join(':').trim(), asset_ids: old?.asset_ids ?? [], introduces: old?.introduces ?? null };
      });
    }
    if (f.blueprint) {
      f.blueprint.ground = s.look || f.blueprint.ground;
      if (s.style === 'cutouts' || s.style === 'paper') f.blueprint.style = s.style;
      if (s.motion) f.blueprint.arrangement = s.motion as never;
      f.blueprint.camera = { ...f.blueprint.camera, move: s.camera as never };
      const pieces = f.blueprint.pieces.filter((p) => !p.asset || s.media.some((m) => m.id === p.id));
      for (const m of s.media) {
        const asset = assetFor(m);
        const p = pieces.find((x) => x.id === m.id);
        if (p) Object.assign(p, { asset, treatment: m.treatment || undefined, crop: cropOf(m.crop), on: m.on });
        else pieces.push({ id: m.id, asset, treatment: m.treatment || undefined, crop: cropOf(m.crop), on: m.on });
      }
      f.blueprint.pieces = pieces;
      f.asset_ids = [...new Set(pieces.flatMap((p) => (p.asset ? [p.asset] : [])))];
    }
    return f;
  });
  return next;
}

export function sideOf(r: VideoRecipe): DramaSide {
  const lines = r.scenes.flatMap((s) => s.lines);
  const map = <T>(pick: (s: Scene) => T | null | undefined) => Object.fromEntries(r.scenes.flatMap((s) => (pick(s) != null && pick(s) !== '' ? [[s.id, pick(s) as T]] : [])));
  const hand = r.scenes.filter((s) => s.hand_edited && s.custom_html).map((s) => s.id);
  return {
    ids: r.scenes.map((s) => s.id),
    unvoiced: lines.filter((l) => !l.voiced).map((l) => l.id),
    stale: r.scenes.filter((s) => s.stale).map((s) => s.id),
    custom: map((s) => s.custom_html),
    ...(hand.length ? { hand } : {}),
    briefs: map((s) => s.design_brief),
    holds: map((s) => s.hold_ms || null),
    transitions: map((s) => (s.transition === 'cut' ? null : s.transition)),
    speeds: Object.fromEntries(lines.filter((l) => l.speed != null).map((l) => [l.id, l.speed as number])),
    durations: {},
    prompts: Object.fromEntries(r.scenes.flatMap((s) => s.media.filter((m) => m.prompt && m.asset).map((m) => [m.asset!, m.prompt!]))),
    voice: { voice_id: r.voice.voice_id, speed: r.voice.speed },
    captions: r.captions,
    music: { on: r.music.on, level_db: r.music.level_db },
    sfx_on: r.sfx.on,
    mix: r.mix,
    syncs: r.syncs,
  };
}

/** sound_cues.json from the recipe's music changes and sound effects (ambience and muffles kept as they were). */
export function cuesOf(prev: SoundCues | null, r: VideoRecipe): SoundCues {
  const level = r.music.level_db + r.mix.music_db;
  return {
    music: r.music.on ? r.music.changes.map((c) => ({ t: c.at_ms / 1000, action: (c.action === 'end' ? 'cut' : c.action) as SoundCues['music'][number]['action'], style: c.style, gain: Math.round(gainOf((c.level_db ?? 0) + level) * 1000) / 1000, ...(c.dur_ms != null ? { dur: c.dur_ms / 1000 } : {}) })) : [],
    stingers: r.sfx.on ? r.sfx.events.map((e) => ({ t: e.at_ms / 1000, kind: e.kind as SoundCues['stingers'][number]['kind'], dur: (e.dur_ms ?? 500) / 1000, gain: Math.round(gainOf(e.level_db + r.mix.sfx_db) * 1000) / 1000, id: e.what === e.kind ? null : e.what })) : [],
    ambience: prev?.ambience ?? [],
    ...(prev?.muffles ? { muffles: prev.muffles } : {}),
  };
}

export const captionText = (r: VideoRecipe) => joinCaption(r.caption);
export type { Asset };
