/**
 * Revisions that do anything: the AI Drama kit. Contract: planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md §4;
 * leaves: coverage.ts TYPE_LEAVES.reel_ai_drama.
 *
 * The recipe (kits/explainers/video-core.ts, shared with Explainers) is the whole reel: its frames from the director's
 * plan (each with its script lines, on-screen labels, what it shows, picture beats, ground, style, arrangement,
 * camera move and its pictures with credit, crop, treatment and the words they land on), the voice and its
 * pronunciations, captions, the music cues over time, stingers, the mix, word pins, the post caption and hashtags,
 * and the cover (G7). It lives in the job's artifact rows and its kept working folder (kits/reel-ai-drama/files.ts).
 *
 *   set / arrange / time / score levels   never call a model.
 *   write                                 the type's own writer-revise (lib/reel-ai-drama/writing/writer.ts reviseScript).
 *   voice                                 HeyGen, the changed frames only.
 *   find                                  a picture from a link or an upload (G1), credit kept, into the inventory.
 *   generate                              a made picture (the production's own make step: drawn, never photoreal); stills only.
 *   find / generate on a frame with no picture (a frame `arrange add` or `split` made) add a new piece to it;
 *   voice with text on a frame with no line adds its first line.
 *   design                                a custom piece of code in a frame (the creative pass's custom pieces).
 *   edit_html                             a frame's whole module (assets/frames/<id>.js, kits/explainers/html-store.ts),
 *                                         by hand or by the scene designer; a hand-edited frame is written over its
 *                                         compiled module at render (rebuild.ts mountHandEdited), never compiled again.
 *   swap_item                             a new reel from another pool pitch for the same slot.
 *   render (G4)                           project files → voice → pace → compile → assemble → render, stored under
 *                                         new keys (kits/reel-ai-drama/rebuild.ts). Caption and cover render nothing.
 *
 * Scene-level tools need the working folder (kept FINISHED_KEEP_DAYS = 7 after delivery, D17); without it they
 * fail with a plain note, and only the caption and the cover can change.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Queryable } from '@/lib/explainers/db';
import { CAPTION_MAX_CHARS } from '@/lib/explainers/publish/config';
import type { SoundCues } from '@/lib/reel-ai-drama/render/sound-design';
import type { Asset } from '@/lib/reel-ai-drama/types';
import { DEFAULT_SETTINGS as DRAMA_DEFAULT_SETTINGS } from '@/lib/reel-ai-drama/settings';
import type { ActionTarget } from '@/lib/publishing/actions/types';

import type { ArgsOf, BrowsePool, CheckResult, KitCtx, RevisionKit, SetAside, Snapshot, Target, ToolImpl, ToolResult } from '../kit';

import { copyBack, copyOut, pruneCopies, SNAPSHOT_PATHS } from './explainers/files';
import { livePhotoRoute, type PhotoRoute } from '../toolbox/engines/bank-then-search';
import { bad, clone, lazyKit, moduleText, notFor, type LazyKit } from '../toolbox';
import { newId, numbersIn, sceneOf, type Scene, type VideoRecipe, type VideoRules } from './explainers/video-core';
import { createVideoKit, videoShape, type VideoSpec } from './explainers/video-kit';
import { addText, captionText, cuesOf, draftOf, dramaStatus, dropSheetsAfter, isJobId, planOf, readDramaJob, readRows, sheetSeqOf, sideOf, toRecipe, type DramaJob, type DramaRows, type Pointer } from './reel-ai-drama/files';
import { dramaModuleId, rebuildReel, type DramaSteps } from './reel-ai-drama/rebuild';
import type { HtmlDesignInput } from '../toolbox';

export const DRAMA_KIT_STAGE_TAGS = ['script', 'voice', 'frames', 'pictures', 'sound', 'timing', 'caption', 'cover'] as const;
export const DRAMA_FOLDER_GONE_NOTE =
  'This AI Drama reel’s working files are gone (a finished reel keeps them 7 days), so its frames, voice and sound cannot be changed now. Its caption and cover still can.';

export const DRAMA_RULES: VideoRules = {
  vertical: 'reel_ai_drama',
  transitions: ['cut', 'fade', 'push', 'whip'],
  houseTransitions: ['cut'],
  cameras: ['hold', 'push', 'drift', 'slide', 'tour'],
  looks: ['charcoal', 'kraft', 'whiteboard'],
  captionLooks: ['kit'],
  sfxKinds: ['hit', 'riser', 'whoosh', 'sub', 'silence', 'spot'],
  fixedBeats: [],
  lineLabels: true,
  cover: true,
  media: true,
  rebuildOnSpoken: true,
  captionMax: CAPTION_MAX_CHARS,
  hashtagsHouse: { min: 3, max: 6 },
  lengthHouse: { min: 30_000, max: 90_000 },
};

const GUIDE: RevisionKit['guide'] = {
  steps: [
    'An AI Drama reel tells one true AI story as a short documentary with paper cutouts. It is made in this order:',
    '1. Reporting and pictures: the story’s facts are gathered into a fact sheet; real photos, logos and documents are harvested with their credit; people are cut out.',
    '2. Script: the writer climbs the story in rungs of short spoken lines toward a peak and a landing, then a close question. Every line names the facts it rests on. A blind story editor reads it and the writer revises once.',
    '3. Direction: the director turns lines into frames. Each frame is a blueprint: a ground, a style, an arrangement of pieces (pictures with a treatment and the exact words they land on), labels, speech, marks, arrows, a camera move with stops, sounds. Pictures it lacks are searched for or made (drawn, never photoreal).',
    '4. Voice: HeyGen reads the script in one take, split per frame; respellings go to the voice only.',
    '5. Build: code compiles every frame from its blueprint, a sound designer places the music cues and stingers on words, the reel is assembled, rendered and checked.',
    'A word change re-voices its frame, which moves the timing of everything after it; the frames are compiled again from their blueprints (free), so pictures, labels and sounds stay on their words. A new picture needs only its frame compiled. Caption and cover need nothing re-made.',
  ].join('\n'),
  design: [
    'Paper and cutouts: real photographs cut out and laid on a charcoal, kraft or whiteboard ground, labels in the kit’s type, marks and arrows drawn by hand, one lead piece per frame.',
    'The camera moves between stops on spoken words; pieces enter on the words they illustrate. Made pictures are drawn or collaged, never photoreal; found pictures keep their credit.',
    'Music is the driving force: it starts at once, drops and swells on the story’s turns, and plays into the close.',
  ].join('\n'),
  rules: [
    'Every spoken line rests on the fact sheet; on-screen words name what the voice says.',
    'House rules (a revision may set them aside, and the review shows it): cuts between frames, 30–90 seconds, 3–6 hashtags, the close last.',
    'Credits for found pictures stay in the caption.',
  ].join('\n'),
  fields: [
    'scenes/<frame id>/name, on_screen, shows, shots, duration_ms, hold_ms, transition, camera, look (the ground), style, motion (the arrangement)',
    'scenes/<frame id>/lines/<line id>/text, on_screen, pause_ms, speed',
    'scenes/<frame id>/media/<piece id>/url, credit, treatment, crop, on, prompt (find or generate on a frame with no piece adds one)',
    'voice/voice_id, voice/speed, voice/pronounce/<word>; captions/on, captions/overrides/<line id>',
    'music/on, music/track, music/level_db, music/changes/<id>/…; sfx/on, sfx/events/<id>/…; mix/…; syncs/<id>/what',
    'caption/text, caption/hashtags, cover/at_ms, cover/url',
  ].join('\n'),
};

// ── Deps ───────────────────────────────────────────────────────────────────

export type DramaKitDeps = {
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: PhotoRoute;
  db(): Promise<Queryable>;
  /** The job's working project folder, or null when it is gone. */
  projectDir(jobId: string): string | null;
  /** The folder snapshots go in (beside the project). */
  jobDir(jobId: string): string | null;
  steps: DramaSteps;
  dramaCaption(db: Queryable, jobId: string): Promise<string | null>;
  /** The type's writer-revise on these lines with the brief as its note: the new script. */
  reviseLines(input: { job: DramaJob; rows: DramaRows; lineIds: string[]; brief: string }): Promise<{ draft: NonNullable<DramaRows['draft']>; usd: number }>;
  /** A picture from a link or an uploaded file into the inventory (credit kept). */
  findPicture(input: { job: DramaJob; rows: DramaRows; url?: string; file?: string; query?: string; credit?: string | null }): Promise<{ asset: Asset; usd: number }>;
  /** A made picture (the production's make step). */
  makePicture(input: { job: DramaJob; rows: DramaRows; brief: string; kind: 'image' | 'clip' }): Promise<{ asset: Asset; usd: number }>;
  /** A custom piece of code for a frame (the creative pass's custom piece). */
  designPiece(input: { job: DramaJob; rows: DramaRows; frame: number; brief: string }): Promise<{ code: string; usd: number }>;
  /** edit_html with a brief: a frame's whole module, from the module as it is (unless fresh). `code` is '' when none came back. */
  designModule(input: HtmlDesignInput & { job: DramaJob }): Promise<{ code: string; usd: number }>;
  musicStyles(): Promise<string[]>;
  sfxFor(query: string): Promise<{ kind: string; what: string } | null>;
  swap(input: { job: DramaJob; topic?: string; url?: string }): Promise<{ summary: string; data?: unknown }>;
  browse(input: { pool: BrowsePool; query?: string; limit: number; job: DramaJob; rows: DramaRows }): Promise<unknown[]>;
  /** Hard facts check of these lines against the fact sheet; empty when supported. */
  /**
   * `frames`: the words a frame's own code shows (a hand-edited module or a designed piece), checked as lines with the
   * frame's facts; an unsupported one comes back with its `frame:<id>` as line_id.
   */
  checkLines(input: { job: DramaJob; rows: DramaRows; lineIds: string[]; frames?: { id: string; text: string; fact_ids: string[] }[] }): Promise<{ line_id: string; why: string }[]>;
  frames(input: { projectDir: string | null; video: Pointer | null; sheet: Pointer | null; atMs?: number }): Promise<string[]>;
  unscheduleJob(db: Queryable, jobId: string): Promise<{ ok: boolean; note: string }>;
  /** What a new production may spend now (lib/reel-ai-drama/requests.ts dramaRunCostUsd: Settings `per_reel_cap_usd`). */
  perReelCapUsd?(): Promise<number>;
  now?: () => Date;
};

/** The most one made picture may spend: the make step's cap (live.ts makePicture, `makeAssets(..., { maxUsd })`). */
export const DRAMA_MAKE_CAP_USD = 0.4;

/**
 * A made picture is priced at what one really costs, the make step's own per-picture price (lib/reel-ai-drama/render/
 * make.ts MAKE_ESTIMATE_USD), not its $0.40 cap (Tommy, 2026-12-13: "Always the real cost"; the cap still stops it).
 */
export const DRAMA_MAKE_USD = 0.08; // = make.ts MAKE_ESTIMATE_USD (not imported: the kit stays light; a test pins them equal)
export const DRAMA_ESTIMATES = { voicePerLine: 0.05, write: 0.25, find: 0, generate: { image: DRAMA_MAKE_USD, clip: 0 }, design: 0.15, factsPerLine: 0.002, editModule: 0.25 };

/** What the scene designer follows on a Drama frame: the type's design and how its compiled module is built. */
export const DRAMA_MODULE_DESIGN = [
  'AI DRAMA DESIGN SYSTEM',
  'Paper and cutouts: real photographs cut out and laid on a charcoal, kraft or whiteboard ground, labels in the kit’s type, marks and arrows drawn by hand, one lead piece per frame.',
  'The camera moves between stops on spoken words; pieces enter on the words they illustrate. Made pictures are drawn or collaged, never photoreal; found pictures keep their credit.',
  'A compiled frame’s module is its data and one call, export default compiledFrame({...}): change the data (labels, speech, pieces, ground, camera stops) and keep the call and its imports. Picture addresses stay as they are.',
].join('\n');

/**
 * What a new AI Drama production costs (M2), at its real cost: what this reel really spent. Only a reel with no
 * recorded spend falls back to the cap a new reel runs under (live setting, this reel's cap, the shipped default
 * lib/reel-ai-drama/settings.ts DEFAULT_SETTINGS $10: the largest).
 */
export const dramaProductionUsd = (liveCapUsd: number | null | undefined, jobCapUsd: number | null | undefined, spentUsd?: number | null): number =>
  spentUsd != null && spentUsd > 0 ? Math.round(spentUsd * 100) / 100 : Math.max(liveCapUsd ?? 0, jobCapUsd ?? 0, DRAMA_DEFAULT_SETTINGS.per_reel_cap_usd);

/** `sheetSeq`: the newest contact_sheet row's seq when the snapshot was taken (absent on snapshots made before it was kept). */
type DramaSnap = { recipe: VideoRecipe; rows: Record<string, string | null>; caption: string | null; video: Pointer | null; sheet: Pointer | null; copy: string | null; sheetSeq?: number };
/** What a snapshot copies from the working folder: the build's files plus the sound plan. */
const DRAMA_SNAPSHOT_PATHS = [...SNAPSHOT_PATHS, 'sound_cues.json'];
/** The kit's own rows in their empty state (what restore writes when the snapshot had none). */
const emptyRows = (recipe: VideoRecipe) => ({ revision_recipe: JSON.stringify(sideOf(recipe)), cover: JSON.stringify({ cover_at_ms: null, cover_url: null }) });

/** Why `generate` refuses a clip: the make step makes stills only (live.ts makePicture). */
export const DRAMA_CLIP_NOTE = 'AI Drama reels are made from still pictures: the make step draws stills only, so a clip can’t be made here. Use generate with kind image (the camera moves over it).';

export function createReelAiDramaKit(deps: DramaKitDeps): RevisionKit {
  const jobIdOf = (refs: ActionTarget) => (isJobId(refs.jobId) ? refs.jobId : null);

  /** Read with the post (estimates are synchronous): the live per-reel cap and each reel's own cap. */
  let liveCap: number | null = null;
  const jobCaps = new Map<string, number>();
  const jobSpend = new Map<string, number>();

  async function load(refs: ActionTarget) {
    const id = jobIdOf(refs);
    if (!id) return null;
    const db = await deps.db();
    const job = await readDramaJob(db, id);
    if (!job) return null;
    jobCaps.set(job.id, Number(job.spend_cap_usd) || 0);
    jobSpend.set(job.id, Number(job.spend_usd) || 0);
    if (deps.perReelCapUsd) liveCap = await deps.perReelCapUsd().catch(() => liveCap);
    const [rows, st, cap] = await Promise.all([readRows(db, id), dramaStatus(db, id), deps.dramaCaption(db, id)]);
    if (!st) return null;
    const dir = deps.projectDir(id);
    const recipe = toRecipe(job, rows, dir && fs.existsSync(dir) ? dir : null, cap);
    return { db, job, rows, status: st.status, recipe, dir: recipe.folder ? dir : null };
  }
  const need = async (refs: ActionTarget) => {
    const got = await load(refs);
    if (!got) throw new Error('this AI Drama reel could not be found');
    return got;
  };

  const spec: VideoSpec = {
    rules: DRAMA_RULES,
    label: 'AI Drama reels',
    stageTags: DRAMA_KIT_STAGE_TAGS,
    guide: GUIDE,
    folderGoneNote: DRAMA_FOLDER_GONE_NOTE,

    store: {
      async read(_q, refs) {
        const got = await load(refs);
        return got && { status: got.status, recipe: got.recipe, files: [got.rows.video?.path, got.rows.sheet?.path].filter((x): x is string => Boolean(x)) };
      },
      async write(_q, refs, next, prev) {
        const { db, job, rows, dir } = await need(refs);
        const put = async (kind: string, content: string) => {
          if (!(await addText(db, job.id, kind, content))) throw new Error('the reel changed or started posting just now');
        };
        if (captionText(next) !== captionText(prev)) await put('post_caption', captionText(next));
        if (JSON.stringify(next.cover) !== JSON.stringify(prev.cover)) await put('cover', JSON.stringify({ cover_at_ms: next.cover?.at_ms ?? null, cover_url: next.cover?.url ?? null }));
        const body = (r: VideoRecipe) => JSON.stringify({ ...r, caption: null, cover: null, clock: null });
        if (body(next) === body(prev)) return;
        if (!dir) throw new Error(DRAMA_FOLDER_GONE_NOTE);
        if (rows.draft) {
          const d = draftOf(rows.draft, next);
          if (JSON.stringify(d) !== JSON.stringify(rows.draft)) await put('writer_draft', JSON.stringify(d, null, 2));
        }
        if (rows.plan) {
          const p = planOf(rows.plan, rows.side?.ids ?? rows.plan.frames.map((f) => `f${f.n}`), next, rows.inventory);
          if (JSON.stringify(p) !== JSON.stringify(rows.plan)) await put('director_plan', JSON.stringify(p, null, 2));
        }
        // What the production wrote is the facts' baseline: its numbers, and which lines a revision has edited since.
        const prodLines = rows.side?.known ? null : rows.draft?.rungs.flatMap((g) => g.lines) ?? [];
        const known = rows.side?.known ?? [...new Set((prodLines ?? []).flatMap((l) => [...numbersIn(`${l.text} ${l.on_screen ?? ''}`)]))];
        const was = new Map((rows.draft?.rungs.flatMap((g) => g.lines) ?? []).map((l) => [l.id, `${l.text}|${l.on_screen ?? ''}`]));
        const edited = new Set(rows.side?.edited ?? []);
        for (const sc of next.scenes) for (const l of sc.lines) if (was.get(l.id) !== `${l.text}|${l.on_screen ?? ''}`) edited.add(l.id);
        const side = { ...sideOf(next), known, edited: [...edited] };
        if (JSON.stringify(side) !== JSON.stringify(rows.side)) await put('revision_recipe', JSON.stringify(side));
        // The music track named by `score` leads the cues.
        const r = clone(next);
        if (r.music.track && r.music.changes[0]?.style !== r.music.track) {
          if (r.music.changes.length) r.music.changes[0]!.style = r.music.track;
          else r.music.changes.push({ id: 'm1', at_ms: 0, action: 'start', style: r.music.track, level_db: 0, dur_ms: null, anchor: null });
        }
        const file = path.join(dir, 'sound_cues.json');
        let prevCues: SoundCues | null = null;
        try {
          prevCues = JSON.parse(fs.readFileSync(file, 'utf8')) as SoundCues;
        } catch {
          /* none */
        }
        const cues = `${JSON.stringify(cuesOf(prevCues, r), null, 1)}\n`;
        if (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') !== cues : r.music.changes.length || r.sfx.events.length) fs.writeFileSync(file, cues);
      },
      async snapshot(q, refs, post) {
        const db = await deps.db();
        const id = jobIdOf(refs)!;
        const { rows } = await db.query<{ kind: string; content: string | null }>(
          `SELECT DISTINCT ON (kind) kind, content FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = ANY($2::text[]) ORDER BY kind, seq DESC`,
          [id, ['writer_draft', 'director_plan', 'inventory', 'revision_recipe', 'cover', 'post_caption']],
        );
        const r = await readRows(db, id);
        const dir = deps.projectDir(id);
        const jobDir = deps.jobDir(id);
        const copy = dir && jobDir && fs.existsSync(dir) ? copyOut(dir, jobDir, DRAMA_SNAPSHOT_PATHS) : null;
        // Copies no Undo can need any more go now (explainers/files.ts pruneCopies says which are kept).
        if (jobDir) await pruneCopies(q, jobDir, copy);
        const recipe = clone(post.recipe) as VideoRecipe;
        // A kit row in its empty state is what restore writes when the snapshot has none, so it is kept as none: a
        // snapshot after an Undo equals the one before.
        const empty = emptyRows(recipe);
        const kept = rows.filter((x) => !(x.kind in empty) || x.content !== empty[x.kind as keyof typeof empty]);
        const snap: DramaSnap = { recipe, rows: Object.fromEntries(kept.map((x) => [x.kind, x.content])), caption: r.caption, video: r.video, sheet: r.sheet, copy, sheetSeq: await sheetSeqOf(db, id) };
        return { recipe: snap, files: [r.video?.path, r.sheet?.path].filter((x): x is string => Boolean(x)) } satisfies Snapshot;
      },
      async restore(_q, refs, snap) {
        const s = snap.recipe as DramaSnap;
        const db = await deps.db();
        const id = jobIdOf(refs);
        if (!id) throw new Error('this AI Drama reel could not be found');
        const { rows } = await db.query<{ kind: string; content: string | null }>(
          `SELECT DISTINCT ON (kind) kind, content FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = ANY($2::text[]) ORDER BY kind, seq DESC`,
          [id, [...new Set([...Object.keys(s.rows), 'revision_recipe', 'cover', 'post_caption'])]],
        );
        const now = new Map(rows.map((x) => [x.kind, x.content]));
        for (const [kind, content] of Object.entries(s.rows)) {
          if (content == null || now.get(kind) === content) continue;
          if (!(await addText(db, id, kind, content))) throw new Error('the reel is posting, so it was not put back');
        }
        // Rows the revision added where there were none: the kit's own kinds go back to their empty state.
        const empty = emptyRows(s.recipe);
        for (const kind of ['revision_recipe', 'cover'] as const) {
          if (!(kind in s.rows) && now.has(kind) && now.get(kind) !== empty[kind] && !(await addText(db, id, kind, empty[kind]))) throw new Error('the reel is posting, so it was not put back');
        }
        if (!('post_caption' in s.rows) && now.has('post_caption') && s.caption == null) {
          const cap = captionText(s.recipe);
          if (now.get('post_caption') !== cap) await addText(db, id, 'post_caption', cap);
        }
        const dir = deps.projectDir(id);
        if (s.copy && dir) {
          if (!fs.existsSync(s.copy)) throw new Error('the copy of the working files is gone, so the reel could not be put back');
          copyBack(dir, s.copy, DRAMA_SNAPSHOT_PATHS);
          const cues = path.join(s.copy, 'sound_cues.json');
          if (fs.existsSync(cues)) fs.copyFileSync(cues, path.join(dir, 'sound_cues.json'));
        }
        const r = await readRows(db, id);
        if (s.video && r.video?.path !== s.video.path) {
          const { addVideo } = await import('./reel-ai-drama/files');
          if (!(await addVideo(db, id, s.video, s.sheet))) throw new Error('the reel is posting, so its video was not put back');
        }
        // The reel had no contact sheet: the revision's sheets come off, so it is back exactly as it was.
        if (!s.sheet && s.sheetSeq != null && (await readRows(db, id)).sheet && !(await dropSheetsAfter(db, id, s.sheetSeq))) throw new Error('the reel is posting, so its contact sheet was not put back');
      },
    },

    makers: {
      async write(ctx, recipe, target, brief) {
        const { job, rows } = await need(ctx.refs);
        if (!rows.draft) throw new Error('the reel has no script');
        // The caption is the post writer's: new caption words come back as the caption field.
        const lineIds = linesOf(recipe, target);
        if (!lineIds.length) throw new Error('write needs a line or a frame as the target');
        const out = await deps.reviseLines({ job, rows, lineIds, brief });
        const patch: { path: string; value: unknown }[] = [];
        const lines = out.draft.rungs.flatMap((g) => g.lines);
        for (const s of recipe.scenes) {
          for (const l of s.lines) {
            const n = lines.find((x) => x.id === l.id);
            if (!n) continue;
            if (n.text !== l.text) patch.push({ path: `scenes/${s.id}/lines/${l.id}/text`, value: n.text });
            if ((n.on_screen ?? null) !== (l.on_screen ?? null)) patch.push({ path: `scenes/${s.id}/lines/${l.id}/on_screen`, value: n.on_screen ?? '' });
          }
        }
        return { patch, spentUsd: out.usd };
      },
      async voice(ctx, recipe, lineIds) {
        const { dir } = await need(ctx.refs);
        if (!dir) throw new Error(DRAMA_FOLDER_GONE_NOTE);
        const frames = [...new Set(lineIds.map((id) => recipe.scenes.find((s) => s.lines.some((l) => l.id === id))?.number).filter((n): n is number => n != null))];
        // The script the voice reads is written from the newest rows first.
        const { rows } = await need(ctx.refs);
        if (rows.draft && rows.plan && rows.inventory) await deps.steps.writeProjectFiles(dir, { draft: rows.draft, plan: rows.plan, inventory: rows.inventory });
        const out = await deps.steps.voice({ projectDir: dir, frames, recipe });
        return { spentUsd: out.usd, notes: out.notes };
      },
      async music(_ctx, _recipe, want) {
        const styles = await deps.musicStyles();
        const q = (want.pick ?? want.query ?? '').toLowerCase();
        const hit = styles.find((s) => s.toLowerCase() === q) ?? styles.find((s) => s.toLowerCase().includes(q) || q.includes(s.toLowerCase()));
        if (!hit) throw new Error(`no music style matches "${want.pick ?? want.query}" (styles: ${styles.join(', ')})`);
        return { track: hit, mood: hit, spentUsd: 0 };
      },
      sfx: (_ctx, _r, want) => deps.sfxFor(want.pick ?? want.query ?? ''),
      async design(ctx, recipe, sceneId, brief) {
        const { job, rows } = await need(ctx.refs);
        const s = recipe.scenes.find((x) => x.id === sceneId);
        const out = await deps.designPiece({ job, rows, frame: s?.number ?? 1, brief });
        return { html: out.code, brief, spentUsd: out.usd };
      },
      async find(ctx, recipe, target, want) {
        const { job, rows } = await need(ctx.refs);
        let url = want.url;
        let credit: string | null = null;
        const query = want.query?.trim();
        // No link or upload: the one photo route, the photo bank then a targeted search of the open archives.
        if (!url && !want.attachment?.url && query) {
          const hit = await (deps.photoRoute ?? livePhotoRoute)({ what: query, query, size: { width: 1080, height: 1920 } });
          if (!hit) throw new Error(`no photo found for "${query}" in the photo bank or the open archives; try other words`);
          url = hit.url;
          credit = hit.credit;
        }
        const out = await deps.findPicture({ job, rows, url, file: want.attachment?.url, query, credit });
        return { patch: placePicture(recipe, target, out.asset), spentUsd: out.usd };
      },
      async generate(ctx, recipe, target, kind, brief) {
        if (kind !== 'image') throw new Error(DRAMA_CLIP_NOTE);
        const { job, rows } = await need(ctx.refs);
        const out = await deps.makePicture({ job, rows, brief, kind });
        return { patch: [...placePicture(recipe, target, out.asset), ...mediaPrompt(recipe, target, brief)], spentUsd: out.usd };
      },
      async swap(ctx, _recipe, want) {
        const { job } = await need(ctx.refs);
        const out = await deps.swap({ job, ...want });
        return { summary: out.summary, spentUsd: 0, data: out.data };
      },
      async browse(ctx, _recipe, pool, query, limit) {
        const { job, rows } = await need(ctx.refs);
        return deps.browse({ pool, query, limit, job, rows });
      },
    },

    pipeline: {
      async run(ctx, recipe, plan) {
        const { db, job, rows, dir } = await need(ctx.refs);
        if (plan.metadataOnly || plan.steps.every((s) => s === 'store')) {
          return { files: [rows.video?.path, rows.sheet?.path].filter((x): x is string => Boolean(x)), images: [], notes: [], spentUsd: 0, ran: [] };
        }
        if (!dir) throw new Error(DRAMA_FOLDER_GONE_NOTE);
        const out = await rebuildReel(deps.steps, db, job, dir, recipe, plan);
        const after = await readRows(db, job.id);
        const images = await deps.frames({ projectDir: dir, video: after.video, sheet: after.sheet }).catch(() => []);
        return { files: [after.video?.path, after.sheet?.path].filter((x): x is string => Boolean(x)), images, notes: out.notes, spentUsd: out.usd, ran: out.ran };
      },
      async view(ctx, recipe, target, atMs) {
        const { rows, dir } = await need(ctx.refs);
        const at = atMs ?? target?.at_ms ?? (target?.path?.startsWith('cover') ? recipe.cover?.at_ms ?? undefined : undefined) ?? recipe.clock?.scenes.find((s) => `scene:${s.id}` === target?.element)?.start_ms;
        return deps.frames({ projectDir: dir, video: rows.video, sheet: rows.sheet, atMs: at == null ? undefined : at + 200 });
      },
    },

    checks: {
      async facts(ctx, recipe, targets) {
        const { job, rows } = await need(ctx.refs);
        // The lines a revision has edited (the rest passed the production's own facts check), within the targets.
        const edited = new Set(rows.side?.edited ?? []);
        const inScope = (sid: string, lid: string) => !targets?.length || targets.some((t) => t.element === `scene:${sid}` || (t.path ?? '').includes(`/lines/${lid}`));
        const ids = recipe.scenes.flatMap((s) => s.lines.filter((l) => edited.has(l.id) && inScope(s.id, l.id)).map((l) => l.id));
        const hard = dramaNumbers(recipe, rows.side?.known ?? null, rows);
        // A frame's own code (hand-edited module, designed piece) shows words no line carries: they are checked too.
        const frameIn = (sid: string) => !targets?.length || targets.some((t) => t.element === `scene:${sid}` || (t.path ?? '').startsWith(`scenes/${sid}/`));
        const coded = recipe.scenes.filter((s) => s.custom_html && frameIn(s.id));
        hard.push(...dramaCodeNumbers(coded, rows.side?.known ?? null, rows));
        const frames = coded.map((s) => ({ id: `frame:${s.id}`, text: moduleText(s.custom_html!), fact_ids: [...new Set(s.lines.flatMap((l) => l.fact_ids))] })).filter((f) => f.text);
        if (ids.length || frames.length) {
          for (const u of await deps.checkLines({ job, rows, lineIds: ids, ...(frames.length ? { frames } : {}) })) {
            hard.push(u.line_id.startsWith('frame:') ? `frame ${u.line_id.slice(6)} shows words not in the fact sheet: ${u.why}` : `line ${u.line_id} is not in the fact sheet: ${u.why}`);
          }
        }
        return { hard, soft: [] };
      },
      type: (_ctx, recipe) => dramaTypeChecks(recipe),
    },

    async unschedule(_q, refs) {
      const id = jobIdOf(refs);
      if (!id) return { ok: false, note: 'This AI Drama reel could not be found.' };
      return deps.unscheduleJob(await deps.db(), id);
    },

    estimates: {
      voicePerLine: DRAMA_ESTIMATES.voicePerLine,
      write: DRAMA_ESTIMATES.write,
      music: 0,
      design: () => DRAMA_ESTIMATES.design,
      find: DRAMA_ESTIMATES.find,
      generate: DRAMA_ESTIMATES.generate,
      // A whole new production for the slot (M2), at what this one really cost.
      swap: (recipe) => dramaProductionUsd(liveCap, jobCaps.get(recipe.job_id), jobSpend.get(recipe.job_id)),
      // Every frame is compiled by code: a field change costs nothing until a voice is needed (voice says so).
      setUsd: () => 0,
    },

    // edit_html: a frame's compiled module, assets/frames/<storyboard id>.js. Its custom code is a custom piece until
    // edit_html saves a whole module there (hand-edited).
    html: {
      dirOf: (_ctx, recipe) => {
        const dir = deps.projectDir(recipe.job_id);
        return dir && fs.existsSync(dir) ? dir : null;
      },
      moduleIdOf: (dir, scene) => dramaModuleId(dir, scene),
      customIsModule: (scene) => Boolean(scene.hand_edited),
      designSystem: DRAMA_MODULE_DESIGN,
      designUsd: DRAMA_ESTIMATES.editModule,
      designer: async (input, m, ctx) => {
        const { job } = await need(ctx.refs);
        const out = await deps.designModule({ ...input, job });
        m.spend(out.usd);
        return { html: out.code };
      },
    },
  };
  return withPictureChecks(createVideoKit(spec));
}

/** The frame a find or generate target names (`scene:<id>`, `scenes/<id>/…`, or a frame number), and the piece if it names one. */
function targetScene(r: VideoRecipe, t: Target | undefined): { scene: Scene | null; piece: string | null } {
  const m = /^scenes\/([^/]+)(?:\/media\/([^/]+))?/.exec(t?.path ?? '');
  const key = m?.[1] ?? (t?.element ?? '').replace(/^scene:/, '');
  return { scene: key ? sceneOf(r, key) : null, piece: m?.[2] ?? null };
}

/**
 * Free refusals before a paid picture step: generate refuses a clip (stills only), and find or generate on the
 * code-built close (it takes no picture). A frame with no picture yet takes a new piece (placePicture).
 */
function withPictureChecks(kit: RevisionKit): RevisionKit {
  const closed = (ctx: KitCtx, target: Target | undefined): ToolResult | null => {
    const r = ctx.post.recipe as VideoRecipe;
    const { scene } = targetScene(r, target);
    return scene && scene.code_owned && !scene.media.length ? bad(`frame ${scene.number} (${scene.name}) is built by code and takes no picture; name another frame, e.g. ${pictureTargetHint(r)}`) : null;
  };
  const find = kit.tools.find;
  const generate = kit.tools.generate;
  const tools = { ...kit.tools };
  if (find) tools.find = { ...find, run: async (ctx, a) => closed(ctx, a.target) ?? find.run(ctx, a) } satisfies ToolImpl<ArgsOf<'find'>>;
  if (generate) {
    tools.generate = {
      ...generate,
      run: async (ctx, a) => (a.kind === 'clip' ? notFor(DRAMA_CLIP_NOTE) : (closed(ctx, a.target) ?? generate.run(ctx, a))),
    } satisfies ToolImpl<ArgsOf<'generate'>>;
  }
  return { ...kit, tools };
}

// ── Helpers ────────────────────────────────────────────────────────────────

function linesOf(r: VideoRecipe, t: Target): string[] {
  const line = /lines\/([^/]+)/.exec(t.path ?? '')?.[1];
  if (line) return [line];
  const sid = (t.element ?? t.path ?? '').replace(/^scene:/, '').replace(/^scenes\//, '').split('/')[0];
  const s = r.scenes.find((x) => x.id === sid);
  return s ? s.lines.map((l) => l.id) : [];
}

/** The piece a picture goes in: the one the path names, the frame's lead piece, or a new piece on a frame with none. */
function pieceFor(r: VideoRecipe, t: Target): { sid: string; pid: string } {
  const m = /^scenes\/([^/]+)\/media\/([^/]+)/.exec(t.path ?? '');
  if (m) return { sid: m[1]!, pid: m[2]! };
  const { scene: s } = targetScene(r, t);
  if (!s) throw new Error(`there is no frame ${t.element ?? t.path ?? '(none named)'}; name one as ${pictureTargetHint(r)}`);
  if (s.media[0]) return { sid: s.id, pid: s.media[0].id };
  if (s.code_owned) throw new Error(`frame ${s.number} is built by code (${s.name}) and takes no picture; name another frame, e.g. ${pictureTargetHint(r)}`);
  return { sid: s.id, pid: newId('pic', r.scenes.flatMap((x) => x.media.map((y) => y.id))) };
}

/** Put an inventory picture in the targeted piece (its url; the asset id follows the url at save). */
function placePicture(r: VideoRecipe, t: Target, a: Asset): { path: string; value: unknown }[] {
  const { sid, pid } = pieceFor(r, t);
  const url = a.url ?? `file:${a.file}`;
  return [{ path: `scenes/${sid}/media/${pid}/url`, value: url }, { path: `scenes/${sid}/media/${pid}/credit`, value: a.credit }];
}
/** A real picture target on this reel, for an error: scenes/<frame>/media/<piece>, or scene:<frame>. */
function pictureTargetHint(r: VideoRecipe): string {
  const s = r.scenes.find((x) => x.media.length);
  if (s) return `scenes/${s.id}/media/${s.media[0]!.id} or scene:${s.id}`;
  const any = r.scenes.find((x) => !x.code_owned) ?? r.scenes[0];
  return any ? `scene:${any.id}` : 'scene:<frame id> (read_post lists them)';
}
function mediaPrompt(r: VideoRecipe, t: Target, brief: string) {
  const { sid, pid } = pieceFor(r, t);
  return [{ path: `scenes/${sid}/media/${pid}/prompt`, value: brief }];
}

/** Hard: a number on screen or spoken that no line of the original script carried (the fact sheet is the writer's). */
export function dramaNumbers(recipe: VideoRecipe, baseline: string[] | null, rows: Pick<DramaRows, 'draft'>): string[] {
  const known = new Set<string>(baseline ?? []);
  if (!baseline) for (const l of rows.draft?.rungs.flatMap((g) => g.lines) ?? []) for (const n of numbersIn(`${l.text} ${l.on_screen ?? ''}`)) known.add(n);
  const out: string[] = [];
  for (const s of recipe.scenes) for (const l of s.lines) for (const n of numbersIn(`${l.text} ${l.on_screen ?? ''}`)) if (!known.has(n)) out.push(`line ${l.id} says "${n}", which the script never carried: check it against the fact sheet`);
  return out;
}

/**
 * Numbers a frame's own code shows that neither the script nor the production's plan and pictures carried (the
 * compiled module's words come from the plan and the inventory).
 */
export function dramaCodeNumbers(scenes: VideoRecipe['scenes'], baseline: string[] | null, rows: Pick<DramaRows, 'draft' | 'plan' | 'inventory'>): string[] {
  if (!scenes.length) return [];
  const known = new Set<string>([...(baseline ?? []), ...numbersIn(moduleText(JSON.stringify(rows.plan ?? {}))), ...numbersIn(moduleText(JSON.stringify(rows.inventory ?? {})))]);
  for (const l of rows.draft?.rungs.flatMap((g) => g.lines) ?? []) for (const n of numbersIn(`${l.text} ${l.on_screen ?? ''}`)) known.add(n);
  const out: string[] = [];
  for (const s of scenes) for (const n of numbersIn(moduleText(s.custom_html ?? ''))) if (!known.has(n)) out.push(`frame ${s.id}'s code shows "${n}", which the script, plan and pictures never carried: check it against the fact sheet`);
  return out;
}

export function dramaTypeChecks(recipe: VideoRecipe): CheckResult {
  const hard: string[] = [];
  const soft: SetAside[] = [];
  for (const s of recipe.scenes) for (const m of s.media) if (!m.url && !m.asset) hard.push(`frame ${s.number}: picture ${m.id} has nothing to show`);
  const total = recipe.clock?.total_ms ?? null;
  if (recipe.cover?.at_ms != null && total != null && recipe.cover.at_ms > total) hard.push(`the cover moment (${recipe.cover.at_ms} ms) is after the reel ends (${total} ms)`);
  const last = recipe.scenes.at(-1);
  if (last && last.beat !== 'close') soft.push({ rule: 'the close is the last frame', where: `scene:${last.id}` });
  for (const s of recipe.scenes) for (const m of s.media) if (!m.made && m.url && !m.credit) soft.push({ rule: 'found pictures carry their credit', where: `scenes/${s.id}/media/${m.id}` });
  return { hard, soft };
}

// ── The live kit ───────────────────────────────────────────────────────────

/** The live kit; importing this file loads no client (the real kit is built on first use). */
export const reelAiDramaKit: LazyKit = lazyKit(DRAMA_RULES.vertical, 'AI Drama reels', DRAMA_KIT_STAGE_TAGS, GUIDE, videoShape('AI Drama reels', DRAMA_RULES), async () =>
  createReelAiDramaKit((await import('./reel-ai-drama/live')).liveDramaKitDeps()),
);
