/**
 * Where an Explainer's recipe lives, and its downstream steps.
 *
 * The recipe is read from the job's working folder (`<EXPLAINERS_JOBS_DIR>/<job>/project/`): STORYBOARD.md (frames
 * and their fields), SCRIPT.md (the spoken line of each frame), audio_meta.json (the voice's word times, the bed),
 * assets/frames/<id>.events.json (sound events), assets/bgm/choice.json (the track), plus the kit's own sidecar
 * assets/revision/recipe.json for what the pipeline has no file for (music changes over time, the mix, the
 * pronounce map, caption overrides, word pins, custom scenes, the beat each frame was planned as). The Instagram
 * caption and the video pointers are artifact rows (append-only). Without the folder, only the caption can change.
 *
 * The steps re-run after a change are the build's own, in its order (lib/explainers/render/build.ts):
 * audio.mjs (TTS, only the changed lines via --missing-only) → sync-durations → pace.mjs → music → sound.mjs →
 * captions.mjs → assemble-index.mjs → transitions → the HyperFrames render. A scene's look is rebuilt by the
 * Targeted Revisions scene rebuild (job.ts rebuildScene), or written from `design`. Every new video and contact
 * sheet is stored under a NEW key; old files are never overwritten or deleted.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { parseFrames } from '@/explainers/world-kit/frames.mjs';
import { ttsScript } from '@/explainers/reel-ai-drama/kit/pronounce.mjs';
import type { Queryable } from '@/lib/explainers/db';
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Snapshot } from '@/lib/revisions/kit';
import type { PostSnapshot } from '@/lib/revisions/types';
import type { Query } from '@/lib/social/store/pg';

import { clone } from '../../toolbox';
import { gainOf, type Clock, type ClockWord, type Line, type RenderPlan, type Scene, type SfxEvent, type VideoRecipe } from './video-core';

// ── Constants from the build ───────────────────────────────────────────────

export const SKILL_SCRIPTS = path.join('.claude', 'skills', 'faceless-explainer', 'scripts');
export const SIDECAR = path.join('assets', 'revision', 'recipe.json');
/** The bed's level in assembly (world-kit music.mjs BED_VOLUME). */
export const BED_VOLUME = 0.16;
/** The beats a reel is planned in: frame numbers at plan time (the eight fixed beats). */
export const EXPLAINER_BEATS = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'] as const;
export const OPENER_FRAME = 1;
export const HANDOFF_FRAME = 3;
export const CLOSE_FRAME = 8;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── The sidecar ────────────────────────────────────────────────────────────

export type Sidecar = {
  beats: Record<string, string>;
  unvoiced: string[];
  stale: string[];
  custom: Record<string, string>;
  /** Scenes whose custom code was hand-edited (edit_html): it is their master copy. */
  hand?: string[];
  briefs?: Record<string, string>;
  pauses: Record<string, number>;
  speeds: Record<string, number>;
  durations: Record<string, number>;
  cameras: Record<string, string>;
  motions: Record<string, string>;
  on_screen: Record<string, string>;
  voice: VideoRecipe['voice'];
  captions: VideoRecipe['captions'];
  music: Pick<VideoRecipe['music'], 'level_db' | 'changes'> & { on: boolean };
  sfx_on: boolean;
  mix: VideoRecipe['mix'];
  syncs: VideoRecipe['syncs'];
};

export function emptySidecar(voiceId: string | null): Sidecar {
  return {
    beats: {},
    unvoiced: [],
    stale: [],
    custom: {},
    pauses: {},
    speeds: {},
    durations: {},
    cameras: {},
    motions: {},
    on_screen: {},
    voice: { voice_id: voiceId, speed: 1, pronounce: [] },
    captions: { on: true, look: 'skin', overrides: [] },
    music: { on: true, level_db: 0, changes: [] },
    sfx_on: true,
    mix: { voice_db: 0, music_db: 0, sfx_db: 0, loudness_lufs: -14 },
    syncs: [],
  };
}

const readText = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};
const readJson = <T>(file: string): T | null => {
  const t = readText(file);
  if (t == null) return null;
  try {
    return JSON.parse(t) as T;
  } catch {
    return null;
  }
};
const writeIfChanged = (file: string, body: string) => {
  if (readText(file) === body) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};

// ── STORYBOARD.md and SCRIPT.md ────────────────────────────────────────────

type Frame = { number: number; name: string; id: string; src: string; duration: number; fields: Record<string, string> };
const said = (v: string | undefined) => (v ?? '').trim().replace(/^["“]|["”]$/g, '').trim();
const lineIdOf = (sceneId: string) => `v-${sceneId}`;
export const sceneIdOfLine = (lineId: string) => lineId.replace(/^v-/, '');

/** SCRIPT.md → the spoken text by frame number (the reading audio.mjs uses). */
export function scriptByFrame(md: string): Map<number, string> {
  const out = new Map<number, string>();
  let frame: number | null = null;
  for (const line of md.split(/\r?\n/)) {
    const h = /^#{2,3}\s+.*?\(frame\s+(\d+)\)/i.exec(line);
    if (h) {
      frame = Number(h[1]);
      continue;
    }
    if (frame == null || /^\s*\*\*/.test(line)) continue;
    const m = /^(?: {4,}|\t)(.+)$/.exec(line);
    if (m) out.set(frame, `${out.get(frame) ?? ''} ${m[1]!.trim()}`.trim());
  }
  return out;
}

/** The `- shots:` sub-bullets of a frame block, as plain lines. */
function shotsOf(block: string): string {
  const lines = block.split(/\r?\n/);
  const i = lines.findIndex((l) => /^-\s+shots:/.test(l.trim()));
  if (i < 0) return '';
  const out: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (/^\s{2,}-\s+/.test(l)) out.push(l.trim().replace(/^-\s+/, ''));
    else break;
  }
  return out.join('\n');
}

function frameBlocks(storyboard: string): { head: string; blocks: { number: number; text: string }[]; tail: string } {
  const re = /^##\s+Frame\s+(\d+).*$/gm;
  const heads = [...storyboard.matchAll(re)];
  if (!heads.length) return { head: storyboard, blocks: [], tail: '' };
  const head = storyboard.slice(0, heads[0]!.index);
  const blocks: { number: number; text: string }[] = [];
  let tail = '';
  heads.forEach((m, i) => {
    const start = m.index!;
    let end = i + 1 < heads.length ? heads[i + 1]!.index! : storyboard.length;
    let text = storyboard.slice(start, end);
    if (i === heads.length - 1) {
      // A non-frame `## ` section after the last frame stays after it.
      const other = /^##\s+(?!Frame\b).*$/m.exec(text.slice(m[0].length));
      if (other) {
        const cut = m[0].length + other.index;
        tail = text.slice(cut);
        text = text.slice(0, cut);
        end = start + cut;
      }
    }
    blocks.push({ number: Number(m[1]), text });
  });
  return { head, blocks, tail };
}

/** Put `- key: value` in a frame block (replacing the first one, or adding it after the last field). */
export function setBlockField(block: string, key: string, value: string | null): string {
  const lines = block.split('\n');
  const i = lines.findIndex((l) => new RegExp(`^-\\s+${key}:`, 'i').test(l.trim()));
  if (key === 'shots') {
    if (i >= 0) {
      let j = i + 1;
      while (j < lines.length && /^\s{2,}-\s+/.test(lines[j]!)) j += 1;
      lines.splice(i, j - i, ...(value == null || value === '' ? [] : ['- shots:', ...value.split('\n').map((s) => `  - ${s}`)]));
      return lines.join('\n');
    }
  } else if (i >= 0) {
    if (value == null || value === '') lines.splice(i, 1);
    else lines[i] = `- ${key}: ${value}`;
    return lines.join('\n');
  }
  if (value == null || value === '') return block;
  let last = -1;
  lines.forEach((l, k) => {
    if (/^-\s+[\w-]+:/.test(l.trim()) || /^\s{2,}-\s+/.test(l)) last = k;
  });
  const add = key === 'shots' ? ['- shots:', ...value.split('\n').map((s) => `  - ${s}`)] : [`- ${key}: ${value}`];
  lines.splice(last >= 0 ? last + 1 : 1, 0, ...add);
  return lines.join('\n');
}

const fmtSec = (ms: number | null) => (ms == null ? null : `${Math.round(ms / 10) / 100}s`);

/** The storyboard with the recipe's scenes: order, numbers, names and every field the recipe carries. */
export function writeStoryboard(storyboard: string, scenes: Scene[], prevScenes: Scene[]): string {
  const { head, blocks, tail } = frameBlocks(storyboard);
  const byId = new Map<string, string>();
  for (const b of blocks) {
    const f = parseFrames(b.text)[0] as Frame | undefined;
    if (f?.id) byId.set(f.id, b.text);
    else byId.set(`frame-${b.number}`, b.text);
  }
  const out = scenes.map((s) => {
    const prev = prevScenes.find((p) => p.id === s.id);
    let block = byId.get(s.id) ?? `## Frame ${s.number} — ${s.name}\n\n- duration: 3s\n- hold: 0s\n- transition_in: cut\n- status: outline\n- src: compositions/frames/${s.id}.html\n\n`;
    block = block.replace(/^##\s+Frame\s+\d+\s*[—–-]?\s*.*$/m, `## Frame ${s.number} — ${s.name}`);
    const put = (key: string, value: string | null, was: unknown, now: unknown) => {
      if (!prev || JSON.stringify(was) !== JSON.stringify(now)) block = setBlockField(block, key, value);
    };
    const voice = s.lines.map((l) => l.text).join(' ').trim();
    put('voiceover', voice ? `"${voice.replace(/"/g, "'")}"` : null, prev?.lines.map((l) => l.text).join(' ').trim(), voice);
    put('scene', s.shows || null, prev?.shows, s.shows);
    put('shots', s.shots || null, prev?.shots, s.shots);
    put('duration', fmtSec(s.duration_ms), prev?.duration_ms, s.duration_ms);
    put('hold', fmtSec(s.hold_ms), prev?.hold_ms, s.hold_ms);
    put('transition_in', s.transition, prev?.transition, s.transition);
    put('look', s.look || null, prev?.look, s.look);
    return block.endsWith('\n') ? block : `${block}\n`;
  });
  return `${head}${out.join('\n').replace(/\n{3,}/g, '\n\n')}${tail}`;
}

/** SCRIPT.md from the scenes: one `## Line N — Name (Frame N)` block per spoken scene; the preamble kept. */
export function writeScript(script: string, scenes: Scene[]): string {
  const first = script.search(/^#{2,3}\s+.*\(frame\s+\d+\)/im);
  const head = first >= 0 ? script.slice(0, first) : script.endsWith('\n') || !script ? script : `${script}\n\n`;
  const body = scenes
    .filter((s) => s.lines.some((l) => l.text.trim()))
    .map((s) => `## Line ${s.number} — ${s.name} (Frame ${s.number})\n\n    ${s.lines.map((l) => l.text.trim()).join(' ')}\n`)
    .join('\n');
  return `${head}${body}`;
}

// ── Reading the recipe ─────────────────────────────────────────────────────

type MetaVoice = { frame: number; path?: string; duration_s?: number; words?: { text: string; start: number; end: number }[] };
type Meta = { bgm?: { path: string; volume: number } | null; voices?: MetaVoice[]; sfx?: { file?: string }[] };
type EventJson = { t: number; kind: string; what?: string; dur?: number; gain_db?: number };

export type FolderRead = { scenes: Scene[]; sidecar: Sidecar; clock: Clock | null; music: { track: string | null; mood: string | null; on: boolean }; sfx: SfxEvent[] };

/** The scenes, sound and clock from a working folder (or, without one, from the stored storyboard). */
export function readFolder(projectDir: string | null, storedStoryboard: string | null, voiceId: string | null, opener: boolean): FolderRead | null {
  const storyboard = (projectDir && readText(path.join(projectDir, 'STORYBOARD.md'))) ?? storedStoryboard;
  if (!storyboard) return null;
  const script = scriptByFrame((projectDir && readText(path.join(projectDir, 'SCRIPT.md'))) ?? '');
  const side: Sidecar = { ...emptySidecar(voiceId), ...((projectDir && readJson<Partial<Sidecar>>(path.join(projectDir, SIDECAR))) || {}) };
  const meta = (projectDir && readJson<Meta>(path.join(projectDir, 'audio_meta.json'))) || null;
  const choice = (projectDir && readJson<{ name?: string; id?: string; style?: string }>(path.join(projectDir, 'assets', 'bgm', 'choice.json'))) || null;
  const blocks = new Map(frameBlocks(storyboard).blocks.map((b) => [b.number, b.text]));
  const frames = parseFrames(storyboard) as Frame[];
  const scenes: Scene[] = frames.map((f) => {
    const id = f.id || `frame-${f.number}`;
    const text = script.get(f.number) ?? said(f.fields.voiceover);
    const lid = lineIdOf(id);
    const line: Line | null = text
      ? { id: lid, text, on_screen: null, pause_ms: side.pauses[lid] ?? 0, speed: side.speeds[lid] ?? null, fact_ids: [], voiced: !side.unvoiced.includes(lid) }
      : null;
    const codeOwned = f.number === CLOSE_FRAME || f.number === HANDOFF_FRAME || (f.number === OPENER_FRAME && opener);
    return {
      id,
      number: f.number,
      name: f.name,
      beat: side.beats[id] ?? `b${f.number}`,
      code_owned: codeOwned,
      lines: line ? [line] : [],
      on_screen: side.on_screen[id] ?? f.fields.on_screen ?? '',
      shows: f.fields.scene ?? '',
      shots: shotsOf(blocks.get(f.number) ?? ''),
      duration_ms: Number.isFinite(f.duration) ? Math.round(f.duration * 1000) : null,
      hold_ms: Math.round((Number.parseFloat(f.fields.hold ?? '0') || 0) * 1000),
      transition: (f.fields.transition_in ?? 'cut').toLowerCase(),
      camera: side.cameras[id] ?? 'hold',
      look: (f.fields.look ?? '').toLowerCase(),
      motion: side.motions[id] ?? '',
      style: '',
      media: [],
      custom_html: side.custom[id] ?? null,
      ...(side.hand?.includes(id) && side.custom[id] ? { hand_edited: true } : {}),
      design_brief: side.briefs?.[id] ?? null,
      stale: side.stale.includes(id),
    };
  });
  const clock = clockOf(scenes, meta);
  const sfx: SfxEvent[] = [];
  if (projectDir) {
    for (const s of scenes) {
      const evs = readJson<EventJson[]>(path.join(projectDir, 'assets', 'frames', `${s.id}.events.json`)) ?? [];
      const start = clock?.scenes.find((x) => x.id === s.id)?.start_ms ?? 0;
      evs.forEach((e, i) =>
        sfx.push({ id: `${s.id}.${i + 1}`, at_ms: Math.round(start + (Number(e.t) || 0) * 1000), kind: e.kind, what: e.what ?? e.kind, dur_ms: e.dur != null ? Math.round(e.dur * 1000) : null, level_db: e.gain_db ?? 0, anchor: null }),
      );
    }
  }
  return {
    scenes,
    sidecar: side,
    clock,
    music: { track: choice?.name ?? choice?.id ?? null, mood: choice?.style ?? null, on: Boolean(meta?.bgm) && side.music.on },
    sfx,
  };
}

/** Scene spans from the durations; words from the voice (frame-relative). */
export function clockOf(scenes: Scene[], meta: Meta | null): Clock | null {
  if (!meta?.voices?.length && scenes.every((s) => s.duration_ms == null)) return null;
  let t = 0;
  const spans: Clock['scenes'] = [];
  const words: ClockWord[] = [];
  for (const s of scenes) {
    const d = s.duration_ms ?? 0;
    spans.push({ id: s.id, start_ms: t, end_ms: t + d });
    const v = meta?.voices?.find((x) => Number(x.frame) === s.number);
    (v?.words ?? []).forEach((w, i) => words.push({ scene: s.id, line: s.lines[0]?.id ?? null, index: i, text: w.text, start_ms: Math.round(t + w.start * 1000), end_ms: Math.round(t + w.end * 1000) }));
    t += d;
  }
  return { scenes: spans, words, total_ms: t };
}

/** Caption text and hashtags from the stored caption (a trailing hashtag line). */
export function splitCaption(caption: string): { text: string; hashtags: string[] } {
  const lines = caption.trimEnd().split('\n');
  const last = lines.at(-1)?.trim() ?? '';
  if (last && last.split(/\s+/).every((w) => /^#[\p{L}\p{N}_]+$/u.test(w))) return { text: lines.slice(0, -1).join('\n').trimEnd(), hashtags: last.split(/\s+/) };
  return { text: caption.trimEnd(), hashtags: [] };
}
export const joinCaption = (c: { text: string; hashtags: string[] }) => (c.hashtags.length ? `${c.text.trimEnd()}\n\n${c.hashtags.join(' ')}` : c.text.trimEnd());

// ── The database side (the Explainers handle) ──────────────────────────────

export type Pointer = { path: string; bytes: number | null; location: 'local' | 'bucket' };
/** `production_usd`: what making the reel really cost, its spend without the revision rebuilds recorded since (`revision:` events). */
export type JobInfo = { id: string; topic_id: string; status: string; stage: string | null; opener: string | null; requested_at: string; spend_usd: number; spend_cap_usd: number; production_usd?: number; topic: string; source: string | null };
export type Latest = { video: Pointer | null; sheet: Pointer | null; caption: string | null; storyboard: string | null };

const POSTING_SQL = (j: string) =>
  `EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.publish_attempts pa ON pa.content_item_id = ci.id
             WHERE ci.vertical = 'explainers' AND ci.native_ref = ${j}.id::text AND pa.status <> 'failed')
   OR EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.schedule sc ON sc.content_item_id = ci.id
             WHERE ci.vertical = 'explainers' AND ci.native_ref = ${j}.id::text AND sc.status IN ('publishing', 'published'))`;
const LATEST_SQL = (j: string, kind: string, col: string) =>
  `(SELECT a.${col} FROM explainers.artifacts a WHERE a.job_id = ${j}.id AND a.kind = '${kind}' ORDER BY a.seq DESC LIMIT 1)`;

export const jobIdOf = (refs: ActionTarget) => (UUID.test(refs.jobId ?? '') ? refs.jobId! : null);

export async function readJob(db: Queryable, refs: ActionTarget): Promise<JobInfo | null> {
  const id = jobIdOf(refs);
  if (!id) return null;
  const { rows } = await db.query<JobInfo & { spend_usd: string | number; spend_cap_usd: string | number; production_usd: string | number }>(
    `SELECT j.id::text AS id, j.topic_id::text AS topic_id, j.status, j.stage, j.opener, j.requested_at::text AS requested_at, j.spend_usd, j.spend_cap_usd,
            j.spend_usd - coalesce((SELECT sum(e.usd) FROM explainers.cost_events e WHERE e.job_id = j.id AND e.component LIKE 'revision:%'), 0) AS production_usd,
            coalesce(t.title, '') AS topic, t.source_url AS source
       FROM explainers.jobs j LEFT JOIN explainers.topics t ON t.id = j.topic_id WHERE j.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r || (refs.topicId && refs.topicId !== r.topic_id)) return null;
  return { ...r, spend_usd: Number(r.spend_usd), spend_cap_usd: Number(r.spend_cap_usd), production_usd: Number(r.production_usd) };
}

export async function latestOf(db: Queryable, jobId: string): Promise<Latest> {
  const { rows } = await db.query<{ kind: string; storage_path: string | null; content: string | null; bytes: string | number | null; storage_location: string | null }>(
    `SELECT DISTINCT ON (kind) kind, storage_path, content, bytes, storage_location FROM explainers.artifacts
      WHERE job_id = $1 AND kind IN ('video', 'contact_sheet', 'post_caption', 'storyboard') ORDER BY kind, seq DESC`,
    [jobId],
  );
  const by = new Map(rows.map((r) => [r.kind, r]));
  const pointer = (kind: string): Pointer | null => {
    const r = by.get(kind);
    return r?.storage_path ? { path: r.storage_path, bytes: r.bytes == null ? null : Number(r.bytes), location: r.storage_location === 'bucket' ? 'bucket' : 'local' } : null;
  };
  return { video: pointer('video'), sheet: pointer('contact_sheet'), caption: by.get('post_caption')?.content ?? null, storyboard: by.get('storyboard')?.content ?? null };
}

/** The engine's status words, decided as the Explainers description does. */
export async function statusOf(db: Queryable, job: JobInfo, latest: Latest): Promise<PostSnapshot['status']> {
  const { rows } = await db.query<{ posting: boolean; verdict: string | null; decision: string | null; booked: boolean }>(
    `SELECT (${POSTING_SQL('j')}) AS posting,
            (SELECT verdict FROM explainers.feedback WHERE job_id = j.id) AS verdict,
            (SELECT ap.decision FROM social_hub.content_items ci JOIN social_hub.approvals ap ON ap.content_item_id = ci.id WHERE ci.vertical = 'explainers' AND ci.native_ref = j.id::text LIMIT 1) AS decision,
            EXISTS (SELECT 1 FROM social_hub.content_items ci JOIN social_hub.schedule s ON s.content_item_id = ci.id WHERE ci.vertical = 'explainers' AND ci.native_ref = j.id::text AND s.status = 'scheduled') AS booked
       FROM explainers.jobs j WHERE j.id = $1`,
    [job.id],
  );
  const r = rows[0];
  if (r?.posting) return 'published';
  if (r?.verdict === 'rejected' || r?.decision === 'rejected') return 'rejected';
  if (job.status !== 'ok' || !latest.video) return 'preview';
  if (r?.booked) return 'scheduled';
  if (r?.verdict === 'approved' || r?.decision === 'approved') return 'approved';
  return 'review';
}

/** Add a post_caption row while the job is finished, not posting, and its caption is still `current`. */
export async function captionTo(db: Queryable, jobId: string, current: string | null, next: string): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>(
    `WITH guard AS (
       SELECT j.id FROM explainers.jobs j
        WHERE j.id = $1 AND j.status = 'ok'
          AND ${LATEST_SQL('j', 'post_caption', 'content')} IS NOT DISTINCT FROM $2::text
          AND NOT (${POSTING_SQL('j')})
        FOR UPDATE OF j
     ),
     ins AS (INSERT INTO explainers.artifacts (job_id, kind, content) SELECT g.id, 'post_caption', $3 FROM guard g RETURNING id)
     SELECT (SELECT count(*) FROM ins)::int AS n`,
    [jobId, current, next],
  );
  return Number(rows[0]?.n ?? 0) === 1;
}

/** Point the job at a video (and sheet) by ADDING rows, while it is finished and not posting. */
export async function pointAt(db: Queryable, jobId: string, video: Pointer, sheet: Pointer | null): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>(
    `WITH guard AS (SELECT j.id FROM explainers.jobs j WHERE j.id = $1 AND j.status = 'ok' AND NOT (${POSTING_SQL('j')}) FOR UPDATE OF j),
     vid AS (INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) SELECT g.id, 'video', $2, $3, $4 FROM guard g RETURNING id),
     cs AS (INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) SELECT g.id, 'contact_sheet', $5, $6, $7 FROM guard g WHERE $5::text IS NOT NULL RETURNING id)
     SELECT (SELECT count(*) FROM vid)::int AS n`,
    [jobId, video.path, video.bytes, video.location, sheet?.path ?? null, sheet?.bytes ?? null, sheet?.location ?? 'local'],
  );
  return Number(rows[0]?.n ?? 0) === 1;
}

/** The newest contact_sheet row's seq (0 when there is none): a snapshot keeps it, so Undo knows which sheets came after. */
export async function sheetSeqOf(db: Queryable, jobId: string): Promise<number> {
  const { rows } = await db.query<{ seq: string | number | null }>(`SELECT max(seq) AS seq FROM explainers.artifacts WHERE job_id = $1 AND kind = 'contact_sheet'`, [jobId]);
  return Number(rows[0]?.seq ?? 0);
}

/**
 * Undo of a post that had no contact sheet: the sheets added after the snapshot (`seq` past what it kept) are taken
 * off, so the post is back exactly as it was. Those rows are the revision's own renders (Undo is refused when the
 * files moved on outside it); the stored files stay in the bucket. Same guard as pointAt: finished, not posting.
 */
// Deleting rows here is accepted (lead, 2026-12-11): only the revision's own sheet pointers go, their files stay in the bucket, and a null placeholder row would show a broken sheet in the hub.
export async function dropSheetsAfter(db: Queryable, jobId: string, seq: number): Promise<boolean> {
  const { rows } = await db.query<{ ok: boolean }>(
    `WITH guard AS (SELECT j.id FROM explainers.jobs j WHERE j.id = $1 AND j.status = 'ok' AND NOT (${POSTING_SQL('j')}) FOR UPDATE OF j),
     del AS (DELETE FROM explainers.artifacts a USING guard g WHERE a.job_id = g.id AND a.kind = 'contact_sheet' AND a.seq > $2 RETURNING a.id)
     SELECT EXISTS (SELECT 1 FROM guard) AS ok, (SELECT count(*) FROM del)::int AS n`,
    [jobId, seq],
  );
  return Boolean(rows[0]?.ok);
}

// ── Writing the recipe back ────────────────────────────────────────────────

/** Every file a change can touch in the folder, from the recipe. Writes only what differs. */
export function writeFolder(projectDir: string, next: VideoRecipe, prev: VideoRecipe): void {
  const sb = path.join(projectDir, 'STORYBOARD.md');
  const sc = path.join(projectDir, 'SCRIPT.md');
  const scenesChanged = JSON.stringify(next.scenes) !== JSON.stringify(prev.scenes);
  if (scenesChanged) {
    const storyboard = readText(sb);
    if (storyboard != null) writeIfChanged(sb, writeStoryboard(storyboard, next.scenes, prev.scenes));
    const spoken = (r: VideoRecipe) => JSON.stringify(r.scenes.map((s) => [s.id, s.number, s.name, s.lines.map((l) => l.text)]));
    if (spoken(next) !== spoken(prev)) writeIfChanged(sc, writeScript(readText(sc) ?? '', next.scenes));
  }
  // Sound events, per scene, in scene time.
  if (JSON.stringify(next.sfx.events) !== JSON.stringify(prev.sfx.events) || scenesChanged) {
    const spans = next.clock?.scenes ?? [];
    const by = new Map<string, { t: number; kind: string; what: string; dur?: number; gain_db?: number }[]>();
    for (const e of next.sfx.events) {
      const span = spans.find((s) => e.at_ms >= s.start_ms && e.at_ms < s.end_ms) ?? spans.find((s) => s.id === e.id.split('.')[0]) ?? spans.at(-1);
      if (!span) continue;
      const list = by.get(span.id) ?? [];
      list.push({ t: Math.round(e.at_ms - span.start_ms) / 1000, kind: e.kind, what: e.what, ...(e.dur_ms != null ? { dur: e.dur_ms / 1000 } : {}), ...(e.level_db ? { gain_db: e.level_db } : {}) });
      by.set(span.id, list);
    }
    const ids = new Set([...prev.sfx.events.map((e) => e.id.split('.')[0]!), ...by.keys()]);
    for (const id of ids) {
      if (!next.scenes.some((s) => s.id === id)) continue;
      writeIfChanged(path.join(projectDir, 'assets', 'frames', `${id}.events.json`), `${JSON.stringify(by.get(id) ?? [], null, 1)}\n`);
    }
  }
  // Hand-set lengths are kept apart, so a re-pace never overrides them.
  const side = sidecarOf(next);
  const kept = readJson<Sidecar>(path.join(projectDir, SIDECAR))?.durations ?? {};
  side.durations = Object.fromEntries(Object.entries(kept).filter(([id]) => next.scenes.some((s) => s.id === id)));
  for (const s of next.scenes) {
    const was = prev.scenes.find((p) => p.id === s.id);
    if (was && was.duration_ms !== s.duration_ms && s.duration_ms != null) side.durations[s.id] = s.duration_ms;
  }
  writeIfChanged(path.join(projectDir, SIDECAR), `${JSON.stringify(side, null, 1)}\n`);
}

export function sidecarOf(r: VideoRecipe): Sidecar {
  const lines = r.scenes.flatMap((s) => s.lines);
  const map = <T>(pick: (s: Scene) => T | null | undefined) => Object.fromEntries(r.scenes.flatMap((s) => (pick(s) != null && pick(s) !== '' ? [[s.id, pick(s) as T]] : [])));
  const hand = r.scenes.filter((s) => s.hand_edited && s.custom_html).map((s) => s.id);
  return {
    beats: Object.fromEntries(r.scenes.map((s) => [s.id, s.beat])),
    unvoiced: lines.filter((l) => !l.voiced).map((l) => l.id),
    stale: r.scenes.filter((s) => s.stale).map((s) => s.id),
    custom: map((s) => s.custom_html),
    ...(hand.length ? { hand } : {}),
    briefs: map((s) => s.design_brief),
    pauses: Object.fromEntries(lines.filter((l) => l.pause_ms).map((l) => [l.id, l.pause_ms])),
    speeds: Object.fromEntries(lines.filter((l) => l.speed != null).map((l) => [l.id, l.speed as number])),
    durations: {},
    cameras: map((s) => (s.camera === 'hold' ? null : s.camera)),
    motions: map((s) => s.motion),
    on_screen: map((s) => s.on_screen),
    voice: r.voice,
    captions: r.captions,
    music: { on: r.music.on, level_db: r.music.level_db, changes: r.music.changes },
    sfx_on: r.sfx.on,
    mix: r.mix,
    syncs: r.syncs,
  };
}

// ── Snapshot of the working files ──────────────────────────────────────────

/** What a change can alter in the folder (copied before the first change, put back on Undo). */
export const SNAPSHOT_PATHS = ['STORYBOARD.md', 'SCRIPT.md', 'SCRIPT.tts.md', 'audio_meta.json', 'audio_engine_meta.json', 'caption_groups.json', 'index.html', 'compositions', path.join('assets', 'frames'), path.join('assets', 'voice'), path.join('assets', 'bgm'), path.join('assets', 'sfx'), path.join('assets', 'timing'), path.join('assets', 'revision')];

function walk(dir: string, rel = ''): string[] {
  if (!fs.existsSync(dir)) return [];
  const st = fs.statSync(dir);
  if (!st.isDirectory()) return [rel];
  return fs.readdirSync(dir).flatMap((n) => walk(path.join(dir, n), rel ? path.join(rel, n) : n));
}

/** Files an Undo moved aside (`*.after-undo-<stamp>`): kept on disk, never part of a snapshot. */
const AFTER_UNDO = /\.after-undo-/;
const changeable = (projectDir: string, paths: readonly string[]) => paths.flatMap((p) => walk(path.join(projectDir, p), p)).filter((rel) => !AFTER_UNDO.test(rel));
/** Where a job's snapshot copies live. */
export const snapshotsDir = (jobDir: string) => path.join(jobDir, 'revision-snapshots');

/**
 * Copy the changeable files to `<jobDir>/revision-snapshots/<content hash>`; returns that folder. The folder is named
 * by what it holds, so the same files are copied once (a step's snapshot that finds the folder as the last one left
 * it reuses that copy) and two snapshots of the same files are equal. The copy is made under a temporary name and
 * renamed when complete, so a folder with its MANIFEST.json is always a whole copy. `paths` adds files a type keeps
 * beside the build's own (AI Drama's sound_cues.json).
 */
export function copyOut(projectDir: string, jobDir: string, paths: readonly string[] = SNAPSHOT_PATHS): string {
  const files = changeable(projectDir, paths).sort();
  const hash = createHash('sha256');
  for (const rel of files) hash.update(`${rel}\0`).update(fs.readFileSync(path.join(projectDir, rel))).update('\0');
  const dest = path.join(snapshotsDir(jobDir), hash.digest('hex').slice(0, 32));
  if (fs.existsSync(path.join(dest, 'MANIFEST.json'))) return dest;
  const part = `${dest}.part-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  for (const rel of files) {
    const to = path.join(part, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(projectDir, rel), to);
  }
  fs.mkdirSync(part, { recursive: true });
  fs.writeFileSync(path.join(part, 'MANIFEST.json'), JSON.stringify(files));
  fs.rmSync(dest, { recursive: true, force: true }); // a half copy left by a crash (no MANIFEST.json)
  fs.renameSync(part, dest);
  return dest;
}

/** Put the copy back exactly: every file it holds, and files added since moved aside as `*.after-undo-<stamp>` (never deleted). */
export function copyBack(projectDir: string, copy: string, paths: readonly string[] = SNAPSHOT_PATHS): void {
  const had = new Set(readJson<string[]>(path.join(copy, 'MANIFEST.json')) ?? []);
  const stamp = `${path.basename(copy).slice(0, 12)}-${Date.now().toString(36)}`;
  for (const rel of changeable(projectDir, paths)) {
    if (!had.has(rel)) fs.renameSync(path.join(projectDir, rel), path.join(projectDir, `${rel}.after-undo-${stamp}`));
  }
  for (const rel of had) {
    const to = path.join(projectDir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(copy, rel), to);
  }
}

/**
 * Snapshot copies are a whole folder each, so they are cleaned up as soon as no Undo can need them. The rule, run at
 * every snapshot (the agent takes one before each changing step; the first of a message is the one its Undo uses):
 * a job keeps the copy just made and the copy of its NEWEST message that has a snapshot and is not undone. Every
 * other copy goes. That is safe because only the newest such message can be undone (store.ts laterChangedMessage
 * refuses an older one), and the step copies in between are needed only while their step runs (the agent's rollback
 * of that step), which is over by the next snapshot. So a job holds at most two copies: its newest message's (its
 * Undo works until it is undone or a newer message supersedes it) and the last step's. An older message whose newer
 * one is undone again says its copy is gone instead of restoring (restore checks). Never throws: a failed cleanup
 * leaves the copies, never the snapshot.
 */
export async function pruneCopies(q: Query, jobDir: string, made: string | null): Promise<void> {
  try {
    const dir = snapshotsDir(jobDir);
    if (!fs.existsSync(dir)) return;
    const prefix = `${dir}${path.sep}`;
    const { rows } = await q(
      `SELECT snapshot->'recipe'->>'copy' AS copy FROM revisions.requests
        WHERE kind = 'message' AND snapshot IS NOT NULL AND status <> 'undone' AND left(snapshot->'recipe'->>'copy', length($1)) = $1
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [prefix],
    );
    const keep = new Set([made, rows[0]?.copy as string | null | undefined].filter((x): x is string => Boolean(x)).map((x) => path.basename(x)));
    for (const name of fs.readdirSync(dir)) if (!keep.has(name)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  } catch (e) {
    console.warn(`[revisions] the old snapshot copies in ${jobDir} were not cleaned up: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** `sheetSeq`: the newest contact_sheet row's seq when the snapshot was taken (absent on snapshots made before it was kept). */
export type ExplainersSnapshot = { recipe: VideoRecipe; caption: string | null; video: Pointer | null; sheet: Pointer | null; copy: string | null; sheetSeq?: number };
export const asSnapshot = (s: ExplainersSnapshot): Snapshot => ({ recipe: s, files: [s.video?.path, s.sheet?.path].filter((x): x is string => Boolean(x)) });

// ── The downstream steps ───────────────────────────────────────────────────

export type CmdResult = { status: number | null; stdout: string; stderr: string };
/** One command in the project folder: node scripts, hyperframes or ffmpeg. */
export type Exec = (program: 'node' | 'hyperframes' | 'ffmpeg', args: string[], cwd: string) => CmdResult;

const okRun = (r: CmdResult) => r.status === 0;
const tail = (r: CmdResult) => (r.stderr || r.stdout || '').trim().slice(-300);

/**
 * Record only these frames' voice: their entries leave the voice engine's meta (and their untightened copies),
 * so `audio.mjs --missing-only` voices them and keeps every other voice; respellings go to the TTS copy only.
 */
export function recordFrames(projectDir: string, frameNumbers: number[], recipe: VideoRecipe, exec: Exec): string[] {
  const notes: string[] = [];
  const pad = (n: number) => String(n).padStart(2, '0');
  const engine = path.join(projectDir, 'audio_engine_meta.json');
  const neutral = readJson<{ voices?: { id: string; path?: string }[] }>(engine);
  if (neutral?.voices) {
    for (const v of neutral.voices.filter((x) => frameNumbers.includes(Number(x.id)))) {
      if (v.path) {
        const orig = path.join(projectDir, path.dirname(v.path), 'orig', path.basename(v.path));
        if (fs.existsSync(orig)) fs.renameSync(orig, `${orig}.before-revoice-${Date.now()}`);
      }
    }
    neutral.voices = neutral.voices.filter((x) => !frameNumbers.includes(Number(x.id)));
    fs.writeFileSync(engine, JSON.stringify(neutral));
  }
  const metaFile = path.join(projectDir, 'audio_meta.json');
  const meta = readJson<Meta>(metaFile);
  if (meta?.voices) {
    meta.voices = meta.voices.filter((v) => !frameNumbers.includes(Number(v.frame)));
    fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
  }
  let script = './SCRIPT.md';
  if (recipe.voice.pronounce.length) {
    fs.writeFileSync(path.join(projectDir, 'SCRIPT.tts.md'), ttsScript(readText(path.join(projectDir, 'SCRIPT.md')) ?? '', recipe.voice.pronounce));
    script = './SCRIPT.tts.md';
  }
  const r = exec('node', [path.join(SKILL_SCRIPTS, 'audio.mjs'), '--missing-only', '--script', script, '--storyboard', './STORYBOARD.md', '--hyperframes', '.', '--out', './audio_meta.json', ...(recipe.voice.voice_id ? ['--voice', recipe.voice.voice_id] : []), '--speed', String(recipe.voice.speed)], projectDir);
  if (!okRun(r)) throw new Error(`audio.mjs --missing-only failed: ${tail(r)}`);
  // Captions keep the real spelling.
  if (recipe.voice.pronounce.length) {
    const m = readJson<Meta>(metaFile);
    if (m?.voices) {
      for (const v of m.voices) for (const w of v.words ?? []) for (const p of recipe.voice.pronounce) if (w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === p.say.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) w.text = p.word;
      fs.writeFileSync(metaFile, JSON.stringify(m, null, 2));
    }
  }
  const got = new Set((readJson<Meta>(metaFile)?.voices ?? []).map((v) => Number(v.frame)));
  const missing = frameNumbers.filter((n) => !got.has(n));
  if (missing.length) throw new Error(`no voice came back for frame(s) ${missing.map(pad).join(', ')}`);
  return notes;
}

/** An ffmpeg volume curve for the bed: the level, then each change (drop, swell, cut, resume, end). */
export function musicFilter(recipe: VideoRecipe): string {
  const base = gainOf(recipe.music.level_db + recipe.mix.music_db);
  const parts: string[] = [];
  let level = base;
  const segs: { from: number; to: number | null; gain: number }[] = [];
  let from = 0;
  for (const c of recipe.music.changes) {
    const t = c.at_ms / 1000;
    const g = c.level_db != null ? gainOf(c.level_db + recipe.mix.music_db) : base;
    const next = c.action === 'drop' || c.action === 'cut' || c.action === 'end' ? 0 : c.action === 'swell' ? Math.min(3, g * 1.8) : g;
    if (c.dur_ms != null && (c.action === 'drop' || c.action === 'swell')) {
      segs.push({ from, to: t, gain: level }, { from: t, to: t + c.dur_ms / 1000, gain: next });
      from = t + c.dur_ms / 1000;
      continue;
    }
    segs.push({ from, to: t, gain: level });
    level = next;
    from = t;
  }
  segs.push({ from, to: null, gain: level });
  for (const s of segs) {
    const cond = s.to == null ? `gte(t,${s.from.toFixed(3)})` : `between(t,${s.from.toFixed(3)},${s.to.toFixed(3)})`;
    parts.push(`${cond}*${s.gain.toFixed(4)}`);
  }
  return `volume='${parts.join('+')}':eval=frame`;
}

/** Apply hand-set caption texts: rewrite the groups of those frames, in caption_groups.json and the captions composition. */
export function applyCaptionOverrides(projectDir: string, recipe: VideoRecipe): number {
  const file = path.join(projectDir, 'caption_groups.json');
  const groups = readJson<{ frame?: number; text: string; words?: { text: string }[] }[]>(file);
  if (!groups) return 0;
  const html = path.join(projectDir, 'compositions', 'captions.html');
  const before = JSON.stringify(groups).replace(/</g, '\\u003c');
  const next = clone(groups);
  let n = 0;
  if (!recipe.captions.on) next.splice(0, next.length);
  else {
    for (const o of recipe.captions.overrides) {
      const scene = recipe.scenes.find((s) => s.lines.some((l) => l.id === o.id));
      if (!scene) continue;
      const mine = next.filter((g) => g.frame === scene.number);
      if (!mine.length) continue;
      // The new text spread over that frame's groups, word counts kept as close as possible.
      const words = o.text.split(/\s+/).filter(Boolean);
      const sizes = mine.map((g) => g.text.split(/\s+/).filter(Boolean).length);
      const total = sizes.reduce((a, b) => a + b, 0) || 1;
      let k = 0;
      mine.forEach((g, i) => {
        const take = i === mine.length - 1 ? words.length - k : Math.round((sizes[i]! / total) * words.length);
        g.text = words.slice(k, k + take).join(' ');
        k += take;
      });
      n += 1;
    }
  }
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  const h = readText(html);
  if (h && h.includes(before)) fs.writeFileSync(html, h.replace(before, JSON.stringify(next).replace(/</g, '\\u003c')));
  return n;
}

export type StoredFile = { storagePath: string; bytes: number; location: 'local' | 'bucket' };

/** The per-line HeyGen price the cost page uses for an Explainer line (HeyGen returns no price per call). */
export const VOICE_USD_PER_LINE = 0.05;

export type PipelineDeps = {
  exec: Exec;
  /**
   * Record these frames' lines (the kit's voice maker: the Settings voice when the reel has none) and say what it
   * cost. Without it, render records with the recipe's voice and charges VOICE_USD_PER_LINE a frame.
   */
  recordVoice?(input: { projectDir: string; recipe: VideoRecipe; frames: number[] }): Promise<{ usd: number; notes: string[] }>;
  /** One scene rebuilt by the Targeted Revisions scene rebuild (job.ts rebuildScene); charges as it goes. */
  redoScene(input: { jobId: string; projectDir: string; frameId: string; frameNumber: number; note: string }, spend: (usd: number) => void): Promise<{ ok: boolean; error?: string }>;
  renderVideo(projectDir: string): Promise<string>;
  contactSheet?(projectDir: string, video: string): Promise<string | null>;
  /** Store a local file under a NEW key. Never called with a key that exists. */
  store(key: string, localPath: string): Promise<StoredFile>;
  newId(): string;
};

/** What a scene rebuild is asked to do: the scene's plan as the recipe has it now. */
export function sceneNote(s: Scene): string {
  return [
    `Make the frame match its plan as it is now.`,
    s.shows && `It shows: ${s.shows}.`,
    s.shots && `Picture beats: ${s.shots.replace(/\n/g, '; ')}.`,
    s.on_screen && `On-screen words: ${s.on_screen.replace(/\n/g, ' | ')}.`,
    s.look && `Look: ${s.look}.`,
    s.camera && s.camera !== 'hold' && `Camera: ${s.camera}.`,
    s.motion && `Motion: ${s.motion}.`,
    s.design_brief && `Designed as asked: ${s.design_brief}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** The steps the plan names, in the build's order. Returns what ran and the new files (stored under new keys). */
export async function runSteps(
  deps: PipelineDeps,
  job: { id: string },
  projectDir: string,
  recipe: VideoRecipe,
  plan: RenderPlan,
  spend: (usd: number) => void,
): Promise<{ ran: string[]; notes: string[]; video: Pointer | null; sheet: Pointer | null }> {
  const ran: string[] = [];
  const notes: string[] = [];
  const node = (label: string, args: string[], must = false) => {
    const r = deps.exec('node', args, projectDir);
    ran.push(label);
    if (!okRun(r)) {
      if (must) throw new Error(`${label} failed: ${tail(r)}`);
      notes.push(`${label}: ${tail(r)}`);
    }
    return r;
  };
  const skill = (n: string) => path.join(SKILL_SCRIPTS, n);
  const kit = (n: string) => path.join('assets', 'kit', n);
  const has = (s: string) => plan.steps.includes(s as never);

  if (has('voice') && plan.voiceLines.length) {
    const frames = [...new Set(plan.voiceLines.map((id) => recipe.scenes.find((s) => s.lines.some((l) => l.id === id))?.number).filter((n): n is number => n != null))];
    // HeyGen is paid: what the recording costs reaches the meter like the voice tool's (S1).
    if (deps.recordVoice) {
      const v = await deps.recordVoice({ projectDir, recipe, frames });
      spend(v.usd);
      notes.push(...v.notes);
    } else {
      notes.push(...recordFrames(projectDir, frames, recipe, deps.exec));
      spend(frames.length * VOICE_USD_PER_LINE);
    }
    ran.push('voice');
  }
  if (has('pace')) {
    node('sync-durations', [skill('audio.mjs'), 'sync-durations', '--audio-meta', './audio_meta.json', '--storyboard', './STORYBOARD.md'], true);
    node('pace', [kit('pace.mjs')], true);
    // Hand-set lengths, holds and pauses win over the pace's.
    const sb = path.join(projectDir, 'STORYBOARD.md');
    const text = readText(sb);
    if (text) {
      const handSet = readJson<Sidecar>(path.join(projectDir, SIDECAR))?.durations ?? {};
      const want = recipe.scenes.filter((s) => handSet[s.id] != null || s.hold_ms || s.lines.some((l) => l.pause_ms));
      const paced = parseFrames(text) as Frame[];
      let out = text;
      for (const s of want) {
        const f = paced.find((x) => x.id === s.id);
        if (!f) continue;
        const extra = s.lines.reduce((a, l) => a + l.pause_ms, 0);
        const dur = handSet[s.id] ?? Math.round(f.duration * 1000) + extra;
        const { blocks } = frameBlocks(out);
        const b = blocks.find((x) => x.number === f.number);
        if (b) out = out.replace(b.text, setBlockField(setBlockField(b.text, 'duration', fmtSec(dur)), 'hold', fmtSec(s.hold_ms)));
      }
      writeIfChanged(sb, out);
    }
  }
  if (has('scenes')) {
    for (const id of plan.scenes) {
      const s = recipe.scenes.find((x) => x.id === id);
      if (!s) continue;
      // The scene's own code (designed, or hand-edited with edit_html) is mounted as it is: never the paid rebuild,
      // which would write over it.
      if (s.custom_html) {
        writeIfChanged(path.join(projectDir, 'assets', 'frames', `${s.id}.js`), s.custom_html);
        node(`mount ${s.id}`, [kit('mount.mjs'), s.id]);
        continue;
      }
      if (s.code_owned && !s.design_brief) {
        node(`mount ${s.id}`, [kit('mount.mjs'), s.id]);
        continue;
      }
      const r = await deps.redoScene({ jobId: job.id, projectDir, frameId: s.id, frameNumber: s.number, note: sceneNote(s) }, spend);
      ran.push(`rebuild ${s.id}`);
      if (!r.ok) throw new Error(`scene ${s.id} could not be rebuilt: ${r.error ?? 'unknown'}`);
    }
  }
  if (has('music')) {
    const track = path.join(projectDir, 'assets', 'bgm', 'track.mp3');
    const base = path.join(projectDir, 'assets', 'bgm', 'track.base.mp3');
    if (fs.existsSync(track)) {
      if (!fs.existsSync(base)) fs.copyFileSync(track, base);
      const tmp = path.join(projectDir, 'assets', 'bgm', `track.${deps.newId()}.mp3`);
      const r = deps.exec('ffmpeg', ['-v', 'error', '-y', '-i', base, '-af', musicFilter(recipe), '-c:a', 'libmp3lame', '-q:a', '2', tmp], projectDir);
      ran.push('music');
      if (!okRun(r)) throw new Error(`the music level could not be applied: ${tail(r)}`);
      if (fs.existsSync(tmp)) fs.renameSync(tmp, track);
    }
    const metaFile = path.join(projectDir, 'audio_meta.json');
    const meta = readJson<Meta>(metaFile);
    if (meta && meta.bgm && !recipe.music.on) {
      meta.bgm = null;
      fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
    }
  }
  if (has('sfx')) {
    if (recipe.sfx.on) node('sound', [kit('sound.mjs')]);
    else {
      ran.push('sound off');
      const metaFile = path.join(projectDir, 'audio_meta.json');
      const meta = readJson<Meta & { sfx?: { file?: string }[] }>(metaFile);
      if (meta?.sfx) {
        meta.sfx = meta.sfx.filter((x) => !String(x.file ?? '').includes('events.wav'));
        fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
      }
    }
  }
  if (has('captions')) {
    node('captions', [skill('captions.mjs'), 'build', '--storyboard', './STORYBOARD.md', '--audio-meta', './audio_meta.json', '--hyperframes', '.', '--out', './caption_groups.json']);
    applyCaptionOverrides(projectDir, recipe);
  }
  if (has('mix')) {
    const metaFile = path.join(projectDir, 'audio_meta.json');
    const meta = readJson<Meta & { voices_volume?: number; mix?: unknown }>(metaFile);
    if (meta) {
      if (meta.bgm) meta.bgm.volume = Math.round(BED_VOLUME * gainOf(recipe.mix.music_db) * 1000) / 1000;
      meta.voices_volume = Math.round(gainOf(recipe.mix.voice_db) * 1000) / 1000;
      meta.mix = recipe.mix;
      fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
      ran.push('mix');
    }
  }
  if (has('assemble')) {
    node('assemble', [skill('assemble-index.mjs'), '--storyboard', './STORYBOARD.md', '--hyperframes', '.'], true);
    node('transitions', [skill('transitions.mjs'), 'inject', '--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
  }
  let video: Pointer | null = null;
  let sheet: Pointer | null = null;
  if (has('video')) {
    const local = await deps.renderVideo(projectDir);
    ran.push('render');
    const id = deps.newId();
    const v = await deps.store(`jobs/${job.id}/video.rev${id}.mp4`, local);
    video = { path: v.storagePath, bytes: v.bytes, location: v.location };
    const cs = deps.contactSheet ? await deps.contactSheet(projectDir, local).catch(() => null) : null;
    if (cs) {
      const s = await deps.store(`jobs/${job.id}/contact-sheet.rev${id}.jpg`, cs);
      sheet = { path: s.storagePath, bytes: s.bytes, location: s.location };
    }
  }
  return { ran, notes, video, sheet };
}
