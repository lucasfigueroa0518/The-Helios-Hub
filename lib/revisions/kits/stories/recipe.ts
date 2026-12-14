/**
 * The Stories-format recipe, shared by the three Stories kits (Morning Download `stories`, `ai_trivia`, `real_or_ai`).
 *
 * A post is one `stories.sets` row and its `stories.frames` rows; the recipe is exactly those (every column a revision
 * may change), so a snapshot is the recipe and its files, and restore writes it back as it was (frame ids included).
 *
 * Writes are guarded the way every Stories revision writes (lib/stories/repository.ts saveFrameRevision): the set must
 * still be `ready` with the payload the change was read from, and no frame that went to Instagram is touched. One
 * statement does the set, deleted, changed and added frames; a reorder parks the seqs above SEQ_PARK in that statement
 * and a second one brings them down (UNIQUE (set_id, seq) is checked row by row). Nothing in storage is ever removed:
 * a redrawn frame gets a new key and the old file stays for Undo.
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import { framePhoto, type Backdrop, type Frame, type FrameData, type Photo, type Series, type Style } from '@/lib/stories/render/types';
import type { SetStatus } from '@/lib/stories/repository';

import type { PostSnapshot } from '../../types';
import type { FieldKind, Snapshot, Target, TouchedWhat } from '../../kit';
import { clone, same, type ElementDef as ToolboxElementDef, type FieldDef as ToolboxFieldDef } from '../../toolbox';

export { clone, same };

export type SetRec = { id: string; series: Series; ny_date: string; status: SetStatus; style: Style; payload: Record<string, unknown> };
export type FrameRec = {
  id: string;
  seq: number;
  role: FrameData['role'];
  template: string | null;
  backdrop: Backdrop;
  copy: FrameData;
  photo: Photo | null;
  storage_path: string | null;
  jpeg_bytes: number | null;
  media: 'image' | 'video';
  poster_path: string | null;
  media_bytes: number | null;
  ig_container_id: string | null;
  ig_media_id: string | null;
};
/** The whole post as stored. */
export type SetRecipe = { set: SetRec; frames: FrameRec[] };

/** Statuses a kit writes in: built and in review. The engine sends approved or scheduled sets back first. */
export const WRITABLE: readonly SetStatus[] = ['ready'];
const SEQ_PARK = 1000;

export const setIdOf = (refs: ActionTarget) => refs.setId ?? '';
const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

/** The engine's status vocabulary (as today's description: stories.sets is the source of truth). */
export function statusOf(s: SetStatus): PostSnapshot['status'] {
  if (s === 'ready') return 'review';
  if (s === 'approved' || s === 'scheduled') return s;
  if (s === 'publishing' || s === 'published') return 'published';
  if (s === 'rejected' || s === 'failed' || s === 'skipped') return 'rejected';
  return 'preview';
}

export async function readRecipe(q: Query, setId: string): Promise<SetRecipe | null> {
  if (!isUuid(setId)) return null;
  const { rows: sets } = await q(`SELECT id::text AS id, series, to_char(ny_date, 'YYYY-MM-DD') AS ny_date, status, style, payload FROM stories.sets WHERE id = $1::uuid`, [setId]);
  if (!sets[0]) return null;
  const { rows } = await q(
    `SELECT id::text AS id, seq, role, template, backdrop, copy, photo, storage_path, jpeg_bytes, ig_container_id, ig_media_id,
            COALESCE(to_jsonb(frames)->>'media', 'image') AS media, to_jsonb(frames)->>'poster_path' AS poster_path,
            (to_jsonb(frames)->>'media_bytes')::int AS media_bytes
       FROM stories.frames WHERE set_id = $1::uuid ORDER BY seq`,
    [setId],
  );
  // A write that stopped between its two statements leaves parked seqs; the order still holds, so number them 1..n.
  const frames = (rows as FrameRec[]).map((r, i) => ({ ...r, seq: i + 1 }));
  return { set: sets[0] as SetRec, frames };
}

/** Every file the post points at (the frames' JPEGs, MP4s and posters). */
export function filesOf(r: SetRecipe): string[] {
  return r.frames.flatMap((f) => [f.storage_path, f.poster_path]).filter((p): p is string => Boolean(p));
}

export function snapshotOf(r: SetRecipe): Snapshot {
  return { recipe: clone(r), files: filesOf(r) };
}

const FRAME_COLS = ['seq', 'role', 'template', 'backdrop', 'copy', 'photo', 'storage_path', 'jpeg_bytes', 'media', 'poster_path', 'media_bytes'] as const;
const frameChanged = (a: FrameRec, b: FrameRec) => FRAME_COLS.some((k) => !same(a[k], b[k]));

/**
 * Write `next` over `prev` (the recipe the change was read from) in one guarded statement. False when the set left
 * review or changed underneath, or a frame that must change already went to Instagram; nothing is written then.
 */
export async function writeRecipe(q: Query, prev: SetRecipe, next: SetRecipe, statuses: readonly SetStatus[] = WRITABLE): Promise<boolean> {
  if (prev.set.id !== next.set.id) throw new Error('a recipe can only be written over its own set');
  const before = new Map(prev.frames.map((f) => [f.id, f]));
  const keep = new Set(next.frames.map((f) => f.id));
  const gone = prev.frames.filter((f) => !keep.has(f.id));
  for (const f of gone) if (f.ig_container_id || f.ig_media_id) return false;
  const changed = next.frames.filter((f) => before.has(f.id) && frameChanged(before.get(f.id)!, f));
  for (const f of changed) {
    const was = before.get(f.id)!;
    if (was.ig_container_id || was.ig_media_id) return false;
  }
  const added = next.frames.filter((f) => !before.has(f.id));
  const moved = next.frames.some((f) => before.get(f.id)?.seq !== f.seq) || gone.length > 0;
  const park = (seq: number) => (moved ? seq + SEQ_PARK : seq);
  const j = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
  const row = (f: FrameRec) => ({
    id: f.id, seq: park(f.seq), role: f.role, template: f.template, backdrop: f.backdrop, copy: f.copy, photo: f.photo,
    storage_path: f.storage_path, jpeg_bytes: f.jpeg_bytes, media: f.media, poster_path: f.poster_path, media_bytes: f.media_bytes,
  });
  // A reorder moves every kept frame, so all of them are parked, changed or not.
  const updates = moved ? next.frames.filter((f) => before.has(f.id)) : changed;
  const { rows } = await q(
    `WITH s AS (
       UPDATE stories.sets SET payload = $3::jsonb, updated_at = now()
        WHERE id = $1::uuid AND status = ANY($4::text[]) AND payload = $2::jsonb
        RETURNING id),
     del AS (
       DELETE FROM stories.frames f USING s WHERE f.set_id = s.id AND f.id = ANY($5::uuid[])
          AND f.ig_container_id IS NULL AND f.ig_media_id IS NULL RETURNING f.id),
     upd AS (
       UPDATE stories.frames f SET seq = x.seq, role = x.role, template = x.template, backdrop = x.backdrop, copy = x.copy,
              photo = x.photo, storage_path = x.storage_path, jpeg_bytes = x.jpeg_bytes, media = x.media,
              poster_path = x.poster_path, media_bytes = x.media_bytes
         FROM s, jsonb_to_recordset($6::jsonb) AS x(id uuid, seq int, role text, template text, backdrop text, copy jsonb, photo jsonb,
              storage_path text, jpeg_bytes int, media text, poster_path text, media_bytes int)
        WHERE f.id = x.id AND f.set_id = s.id AND f.ig_container_id IS NULL AND f.ig_media_id IS NULL
        RETURNING f.id),
     ins AS (
       INSERT INTO stories.frames (id, set_id, seq, role, template, backdrop, copy, photo, storage_path, jpeg_bytes, media, poster_path, media_bytes)
       SELECT x.id, s.id, x.seq, x.role, x.template, x.backdrop, x.copy, x.photo, x.storage_path, x.jpeg_bytes, x.media, x.poster_path, x.media_bytes
         FROM s, jsonb_to_recordset($7::jsonb) AS x(id uuid, seq int, role text, template text, backdrop text, copy jsonb, photo jsonb,
              storage_path text, jpeg_bytes int, media text, poster_path text, media_bytes int)
       RETURNING id)
     SELECT (SELECT count(*) FROM s)::int AS s, (SELECT count(*) FROM del)::int AS del, (SELECT count(*) FROM upd)::int AS upd, (SELECT count(*) FROM ins)::int AS ins`,
    [prev.set.id, j(prev.set.payload), j(next.set.payload), statuses, gone.map((f) => f.id), JSON.stringify(updates.map(row)), JSON.stringify(added.map(row))],
  );
  const got = rows[0] as { s: number; del: number; upd: number; ins: number } | undefined;
  if (!got || got.s !== 1) return false;
  if (moved) await q(`UPDATE stories.frames SET seq = seq - ${SEQ_PARK} WHERE set_id = $1::uuid AND seq > ${SEQ_PARK}`, [prev.set.id]);
  return true;
}

// ── Paths ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export const splitPath = (p: string) => p.split('/').map((s) => s.trim()).filter(Boolean);

export function getIn(o: unknown, keys: readonly string[]): unknown {
  let cur: unknown = o;
  for (const k of keys) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = Array.isArray(cur) ? cur[Number(k)] : (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** Set (or, with `undefined`, delete) one value deep inside a JSON object, making objects on the way. Mutates. */
export function setIn(o: Record<string, unknown>, keys: readonly string[], value: unknown): void {
  if (!keys.length) throw new Error('empty path');
  let cur: Record<string, unknown> | unknown[] = o;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i]!;
    const nextIsIndex = /^\d+$/.test(keys[i + 1]!);
    const at = Array.isArray(cur) ? cur[Number(k)] : cur[k];
    if (at === null || at === undefined || typeof at !== 'object') {
      const made = nextIsIndex ? [] : {};
      if (Array.isArray(cur)) cur[Number(k)] = made;
      else cur[k] = made;
      cur = made as Record<string, unknown>;
    } else cur = at as Record<string, unknown>;
  }
  const last = keys[keys.length - 1]!;
  if (Array.isArray(cur)) {
    if (value === undefined) cur.splice(Number(last), 1);
    else cur[Number(last)] = value;
  } else if (value === undefined) delete cur[last];
  else cur[last] = value;
}

// ── Frames ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A frame's element id in the view: its row id, stable across a reorder. */
export const elementOf = (f: Pick<FrameRec, 'id'>) => f.id;

/**
 * The frame a target names: its row id, `frame-<n>` / `<n>` / `frames/<n>` (the frame number), or `story <n>` (the n-th
 * story frame, as the frame shows it). A field path `frames/<n>/…` names its frame too.
 */
export function frameOf(r: SetRecipe, t: Target | string | undefined): FrameRec | undefined {
  const raw = typeof t === 'string' ? t : (t?.element ?? t?.path ?? '');
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  const byId = r.frames.find((f) => f.id.toLowerCase() === s);
  if (byId) return byId;
  const story = /^story[\s:_-]*(\d+)$/.exec(s);
  if (story) return r.frames.filter((f) => f.role === 'story')[Number(story[1]) - 1];
  const round = /^round[\s:_-]*(\d+)$/.exec(s);
  if (round) return r.frames.find((f) => f.role === 'roa_question' && (f.copy as { round?: number }).round === Number(round[1]));
  const m = /^(?:frames?[/\s:_-]*)?(\d+)(?:\/|$)/.exec(s);
  if (m) return r.frames.find((f) => f.seq === Number(m[1]));
  return undefined;
}

export function asFrame(r: SetRecipe, f: FrameRec): Frame {
  return { series: r.set.series, style: r.set.style, backdrop: f.backdrop, index: f.seq, total: r.frames.length, data: f.copy };
}

/** Renumber seq 1..n in array order. */
export function renumber(frames: FrameRec[]): FrameRec[] {
  return frames.map((f, i) => ({ ...f, seq: i + 1 }));
}

/** The photo column follows the copy (frames.photo is a copy of copy.photo / copy.logo). */
export function syncPhoto(f: FrameRec): FrameRec {
  return { ...f, photo: framePhoto(f.copy) ?? null };
}

// ── Fields ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type FieldDef = ToolboxFieldDef<SetRecipe>;
export type ElementDef = ToolboxElementDef<SetRecipe>;

/**
 * One editable field for the toolbox (D24): what the view shows and how `set` applies it. `value` is read from the
 * recipe the elements were built from (the toolbox rebuilds them on every lookup, so it is always the current one).
 */
export function field(path: string, kind: FieldKind, value: unknown, element: string, what: TouchedWhat, apply: FieldDef['apply'], extra: Partial<Pick<FieldDef, 'options' | 'limit' | 'facts' | 'locked' | 'design'>> = {}): FieldDef {
  return { path, kind, element, what, get: () => value, apply, ...extra };
}

/** A frame that went to Instagram is never changed: the reason its fields are locked, or undefined. */
export const sentReason = (...fs: Array<FrameRec | undefined>): string | undefined => {
  const f = fs.find((x) => x && (x.ig_container_id || x.ig_media_id));
  return f ? `frame ${f.seq} has already gone to Instagram` : undefined;
};

/** The same fields, locked when their frame (or any of `frames`) went to Instagram. */
export function lockSent(fields: FieldDef[], ...frames: Array<FrameRec | undefined>): FieldDef[] {
  const why = sentReason(...frames);
  return why ? fields.map((d) => ({ ...d, locked: d.locked ?? why })) : fields;
}

/** JSON with object keys sorted: jsonb hands keys back in its own order, so a re-read is compared this way. */
export { canon, sameStored as sameDeep } from '../../toolbox';

export const asText = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : null);
export const asNumber = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};
export const asBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : null);

/** Named crops and a free focus point, as object-position fractions. */
export const CROPS: Record<string, { x: number; y: number }> = {
  top: { x: 0.5, y: 0 },
  center: { x: 0.5, y: 0.5 },
  centre: { x: 0.5, y: 0.5 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
  right: { x: 1, y: 0.5 },
};
export function asFocus(v: unknown): { x: number; y: number } | null {
  if (typeof v === 'string' && CROPS[v.trim().toLowerCase()]) return { ...CROPS[v.trim().toLowerCase()]! };
  const o = typeof v === 'string' ? (() => { try { return JSON.parse(v) as unknown; } catch { return null; } })() : v;
  if (!o || typeof o !== 'object') return null;
  const x = asNumber((o as { x?: unknown }).x);
  const y = asNumber((o as { y?: unknown }).y);
  if (x === null || y === null || x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

/**
 * The custom design layer on a frame (D5, D6): HTML the `design` tool made, drawn to a transparent PNG at render time and
 * laid over the frame. It rides in the frame's copy (the templates never read it), so the recipe, the snapshot and
 * Undo carry it like any other field.
 */
export type Overlay = { html: string; brief: string; /** AI Trivia: the span it shows (ms into the clip); whole clip when absent. */ from_ms?: number; to_ms?: number };
export const overlayOf = (d: FrameData): Overlay | undefined => (d as { overlay?: Overlay }).overlay;
/**
 * A hand-edited frame (edit_html): its HTML (media as {{placeholders}}) is stored on the frame's copy with `handEdited`,
 * and the frame is drawn from it in place of its template. Rides in the copy, so Undo (the whole recipe) gives it back.
 */
export const handEditedHtml = (d: FrameData): string | null => {
  const c = d as { html?: unknown; handEdited?: unknown };
  return c.handEdited === true && typeof c.html === 'string' && c.html.trim() ? c.html : null;
};
