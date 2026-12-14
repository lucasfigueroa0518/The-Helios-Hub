/**
 * What the three Stories kits share on the toolbox (D24): the adapter's load, guarded write, guard, snapshot, restore,
 * view and un-approve; the raw `frames/<n>/copy/…` and custom-layer fields; the still render with its custom design
 * layer; and the design engine (one model call that writes the layer's HTML).
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import { toStoryJpeg } from '@/lib/stories/render/render';
import { MAX_JPEG_BYTES, type FrameData } from '@/lib/stories/render/types';
import { frameObjectPath } from '@/lib/stories/storage';

import type { FieldKind, KitCtx, RenderOut, Snapshot, Target, Touched } from '../../kit';
import { failed, notFound, staleNote, type Engines, type TypeAdapter } from '../../toolbox';

import type { StoriesKitDeps } from './deps';
import { frameMarkup, handEditedPage, type MainPlaceholder } from './html-store';
import {
  asFrame,
  clone,
  elementOf,
  filesOf,
  frameOf,
  getIn,
  handEditedHtml,
  overlayOf,
  readRecipe,
  same,
  sameDeep,
  sentReason,
  setIdOf,
  setIn,
  snapshotOf,
  splitPath,
  statusOf,
  syncPhoto,
  WRITABLE,
  writeRecipe,
  type ElementDef,
  type FieldDef,
  type FrameRec,
  type Overlay,
  type SetRecipe,
} from './recipe';

/** Pool rows a change takes (marked used when it is saved, open again on Undo). */
export type PoolMarks = { series: 'ai_trivia' | 'real_or_ai'; keys(r: SetRecipe): string[] };

type Base = Pick<TypeAdapter<SetRecipe>, 'load' | 'write' | 'guard' | 'snapshot' | 'restore' | 'view' | 'unschedule'>;

/**
 * The adapter members every Stories kit shares. `write` re-reads the set for its guard (D25.1): it must still be in
 * review and be the recipe the tools worked from; one guarded statement writes it (recipe.ts writeRecipe), which also
 * refuses to touch a frame that went to Instagram. Pool rows a change takes are marked used just before that write
 * and opened again if it fails.
 */
export function storiesBase(deps: StoriesKitDeps, pool?: PoolMarks): Base {
  const keysOf = (r: SetRecipe) => (pool ? pool.keys(r) : []);
  return {
    async load(q, refs) {
      const r = await readRecipe(q, setIdOf(refs));
      return r ? { status: statusOf(r.set.status), recipe: r, files: filesOf(r) } : null;
    },
    guard: (_ctx, r) => (WRITABLE.includes(r.set.status) ? null : `This set is ${r.set.status}; it must be in review before it can change.`),
    async write(ctx, next, prev) {
      const fresh = await readRecipe(ctx.q, setIdOf(ctx.refs));
      if (!fresh) return 'this Story set could not be found';
      if (!WRITABLE.includes(fresh.set.status)) return `this set is ${fresh.set.status}; it must be in review before it can change`;
      const stale = staleNote(fresh, prev);
      if (stale) return stale;
      const out = settle(fresh, next);
      const had = keysOf(fresh);
      const taken = keysOf(out).filter((k) => !had.includes(k));
      if (taken.length) await deps.markPool(ctx.q, pool!.series, taken, true);
      if (await writeRecipe(ctx.q, fresh, out)) return null;
      if (taken.length) await deps.markPool(ctx.q, pool!.series, taken, false).catch(() => undefined);
      return 'the set changed or left review while this ran';
    },
    snapshot: snapshotPost,
    restore: (q, refs, snap) =>
      restorePost(q, refs, snap, pool ? async (now, was) => {
        // Pool rows a change took go back to the pool on Undo.
        const back = keysOf(now).filter((k) => !keysOf(was).includes(k));
        if (back.length) await deps.markPool(q, pool.series, back, false);
      } : undefined),
    view: (ctx, target) => viewImages(deps, ctx, target),
    unschedule: (q, refs) => deps.unschedule(q, setIdOf(refs)),
  };
}

/** `next` with every part that did not change taken from the stored copy (jsonb's key order), so only real changes are written. */
function settle(stored: SetRecipe, next: SetRecipe): SetRecipe {
  const byId = new Map(stored.frames.map((f) => [f.id, f]));
  return {
    set: sameDeep(stored.set, next.set) ? stored.set : next.set,
    frames: next.frames.map((f) => {
      const was = byId.get(f.id);
      return was && sameDeep(was, f) ? was : f;
    }),
  };
}

// ── Fields every Stories kit has besides its listed ones ───────────────────────────────────────────────────────────

/** Any JSON value: a raw copy key holds whatever the frame stores (lists and objects pass as they are; empty deletes it). */
export const ANY = { kind: 'text', accepts: 'json', clearable: true } as const;

/**
 * The fields read_post does not list: `frames/<n>/copy/<key…>` (D1: anything stored on the frame; the render's own
 * checks still decide whether it draws; the role is its template), and the frame's custom layer, which `design` writes
 * (`frames/<n>/overlay` its HTML, `frames/<n>/overlay/brief` what it was asked for). `lockRaw` names the raw keys a
 * type keeps out of reach.
 */
export function storiesField(r: SetRecipe, path: string, lockRaw?: (keys: string[]) => string | null): FieldDef | null {
  const keys = splitPath(path);
  if (keys[0] !== 'frames') return null;
  const f = frameOf(r, `frames/${keys[1] ?? ''}`);
  if (!f) return null;
  const sent = sentReason(f);
  const p = keys.join('/');
  const el = elementOf(f);
  if (keys[2] === 'copy' && keys.length > 3) {
    const copyKeys = keys.slice(3);
    const locked = sent ?? (copyKeys[0] === 'role' ? 'a frame\'s role is its template; use arrange to change which frames there are' : (lockRaw?.(copyKeys) ?? undefined));
    return {
      path: p, ...ANY, element: el, what: 'words', facts: true, ...(locked ? { locked } : {}),
      get: (rr) => getIn(frameOf(rr, `frames/${f.seq}`)?.copy, copyKeys),
      apply: (rr, value) => {
        const cur = rr.frames.find((x) => x.id === f.id)!;
        const copy = clone(cur.copy) as unknown as Record<string, unknown>;
        setIn(copy, copyKeys, value === null ? undefined : value);
        rr.frames[rr.frames.indexOf(cur)] = syncPhoto({ ...cur, copy: copy as unknown as FrameData });
        return null;
      },
    };
  }
  if (keys[2] === 'html' && keys.length === 3) {
    // A hand edit's HTML (edit_html writes it). Clearing it (null) goes back to the template; new HTML goes through edit_html.
    return {
      path: p, kind: 'text', element: el, what: 'look', ...(sent ? { locked: sent } : {}),
      get: (rr) => handEditedHtml(rr.frames.find((x) => x.id === f.id)!.copy) ?? '',
      apply: (rr, value) => {
        const cur = rr.frames.find((x) => x.id === f.id)!;
        if (value !== null && String(value ?? '').trim()) return 'a frame\'s own HTML is changed with edit_html';
        const copy = { ...cur.copy } as Record<string, unknown>;
        delete copy.html;
        delete copy.handEdited;
        rr.frames[rr.frames.indexOf(cur)] = { ...cur, copy: copy as unknown as FrameData };
        return null;
      },
    };
  }
  if (keys[2] === 'overlay' && (keys.length === 3 || (keys.length === 4 && keys[3] === 'brief'))) {
    const brief = keys.length === 4;
    return {
      path: p, kind: 'text', element: el, what: 'look', design: !brief, ...(sent ? { locked: sent } : {}),
      get: (rr) => {
        const o = overlayOf(rr.frames.find((x) => x.id === f.id)!.copy);
        return (brief ? o?.brief : o?.html) ?? '';
      },
      apply: (rr, value) => {
        const cur = rr.frames.find((x) => x.id === f.id)!;
        const copy = { ...cur.copy } as Record<string, unknown>;
        const was = overlayOf(cur.copy);
        const text = String(value ?? '');
        if (brief) {
          if (!was) return 'this frame has no custom layer; design makes one';
          copy.overlay = { ...was, brief: text };
        } else if (!text.trim()) delete copy.overlay;
        else copy.overlay = { brief: '', ...was, html: text } satisfies Overlay;
        rr.frames[rr.frames.indexOf(cur)] = { ...cur, copy: copy as unknown as FrameData };
        return null;
      },
    };
  }
  return null;
}

/** `resolveTarget` for a Stories kit: a field path names its field's element, else the frame it names; `own` maps an element id. */
export function storiesTarget(adapter: { elements(r: SetRecipe): ElementDef[]; field?(r: SetRecipe, p: string): FieldDef | null }, r: SetRecipe, t: Target, own: (id: string) => string | null = (id) => frameOf(r, id)?.id ?? null): { element: string; path?: string } | null {
  const path = t.path?.trim().replace(/^\/+|\/+$/g, '');
  const el = t.element?.trim() ? own(t.element.trim()) : null;
  if (el) return { element: el, ...(path ? { path } : {}) };
  if (!path) return null;
  const def = adapter.elements(r).flatMap((e) => e.fields).find((d) => d.path === path) ?? adapter.field?.(r, path) ?? null;
  if (def) return { element: def.element, path };
  const f = frameOf(r, path);
  return f ? { element: f.id, path } : null;
}

// ── Design (D5, D6) ────────────────────────────────────────────────────────────────────────────────────────────────

/** A model-written layer costs about one Sonnet call with the design text cached. */
export const DESIGN_ESTIMATE_USD = 0.06;

/**
 * The design engine. `frame` (the still kits, Morning Download and Real or AI?): the designer redraws the frame's whole
 * markup (its template's, media as placeholders) to the brief, and the result becomes the frame's own HTML
 * (`frames/<n>/design`), drawn in place of its template, so what it redraws replaces the template's copy of it. A layer
 * laid over the template could only add: "make the label bigger" drew a second label over the first (revision
 * 43bf4a43). Without `frame` (AI Trivia's clips): a custom layer kept on the frame as HTML (its overlay fields) and laid
 * over the clip at render; `from_ms`/`to_ms` place it in time, set with `time`.
 */
export function storiesDesigner(deps: StoriesKitDeps, designGuide: string, wordsOf: (f: FrameRec) => string, frame?: { main: MainPlaceholder; designSystem: string }): NonNullable<Engines<SetRecipe>['designer']> {
  return async (ctx, i, m) => {
    const f = frameOf(i.recipe, i.target);
    if (!f) return notFound('design needs a frame as its target (a frame id or number from read_post).');
    const sent = sentReason(f);
    if (sent) return failed(`${sent[0]!.toUpperCase()}${sent.slice(1)}.`);
    if (frame) {
      const cur = await frameMarkup(i.recipe, f, frame.main);
      const brief = `${i.brief}\n\nRedraw the whole frame: change what the brief asks for in place (a bigger label is the same label made bigger, not a second one) and keep the rest as it is. Its words: ${wordsOf(f)}`;
      const { html } = await deps.designHtml({ designSystem: frame.designSystem, brief, current: cur.html, placeholders: cur.placeholders, language: 'html', element: f.id, ctx }, m);
      m.check();
      if (!html?.trim()) return failed('The designer returned nothing, so the frame was not changed.');
      return { patch: [{ path: `frames/${f.seq}/design`, value: html.trim() }] };
    }
    const img = imageOf(f);
    const image = img ? await deps.sign(img).catch(() => null) : null;
    const { html } = await deps.design({ brief: i.brief, guide: designGuide, size: { w: 1080, h: 1920 }, words: wordsOf(f), image }, m);
    m.check();
    if (!html?.trim()) return failed('The designer returned nothing, so the frame was not changed.');
    return { patch: [{ path: `frames/${f.seq}/overlay`, value: html }, { path: `frames/${f.seq}/overlay/brief`, value: i.brief }] };
  };
}

// ── Render ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A new key next to the frame's usual one (the old file is never overwritten or removed). */
export function revKey(setId: string, f: FrameRec, ext: 'jpg' | 'mp4', id: string): string {
  return frameObjectPath(setId, f.seq, f.role, ext).replace(new RegExp(`\\.${ext}$`), `.rev${id}.${ext}`);
}

/** The custom design layer as a PNG, or null. */
export async function overlayPng(deps: StoriesKitDeps, d: FrameData): Promise<Buffer | null> {
  const o = overlayOf(d);
  return o?.html ? deps.htmlToPng(o.html) : null;
}

/**
 * One frame's JPEG: from its template (an old custom design layer on top), or, for a hand-edited frame, from its stored
 * HTML alone, drawn opaque at 1080×1920 with its media swapped in. The HTML is the whole frame: nothing is laid over it,
 * so a redrawn label never shows twice (revision 43bf4a43).
 */
export async function drawStill(deps: StoriesKitDeps, frame: ReturnType<typeof asFrame>, f: FrameRec): Promise<{ jpeg: Buffer; problems: string[] }> {
  const page = await handEditedPage(f);
  if (!page) return deps.renderStill(frame, await overlayPng(deps, f.copy));
  return { jpeg: await toStoryJpeg(await deps.htmlToPng(page, { opaque: true })), problems: [] };
}

/** A hand-edited band-clip frame's top layer: its HTML on a transparent page, the photo left out (the clip plays there). Null when not hand-edited. */
export async function handEditedOver(deps: StoriesKitDeps, f: FrameRec): Promise<Buffer | null> {
  const page = await handEditedPage(f, { over: true });
  return page ? deps.htmlToPng(page) : null;
}

/**
 * Redraw these still frames (and, for a Morning Download band-clip frame, its MP4, with the clip's level when set):
 * new keys, the frame's columns updated. Throws on a frame that doesn't draw cleanly (nothing is written then).
 */
export async function redrawStills(deps: StoriesKitDeps, r: SetRecipe, ids: ReadonlySet<string>, opts: { video?: (f: FrameRec) => Promise<Buffer | null> } = {}): Promise<{ next: SetRecipe; images: string[] }> {
  const next = clone(r);
  const images: string[] = [];
  const id = deps.newId();
  for (const [i, f] of next.frames.entries()) {
    if (!ids.has(f.id)) continue;
    const frame = asFrame(next, f);
    const { jpeg, problems } = await drawStill(deps, frame, f);
    if (problems.length) throw new Error(`frame ${f.seq} (${f.role}) did not draw cleanly: ${problems.join('; ')}`);
    if (jpeg.length > MAX_JPEG_BYTES) throw new Error(`frame ${f.seq}'s image is over Instagram's 8 MB`);
    const key = revKey(r.set.id, f, 'jpg', id);
    const mp4 = opts.video ? await opts.video(f) : null;
    if (mp4) {
      const vkey = revKey(r.set.id, f, 'mp4', id);
      await deps.upload(vkey, mp4, 'video/mp4');
      await deps.upload(key, jpeg, 'image/jpeg');
      next.frames[i] = { ...f, storage_path: vkey, jpeg_bytes: jpeg.length, media: 'video', poster_path: key, media_bytes: mp4.length };
    } else {
      await deps.upload(key, jpeg, 'image/jpeg');
      next.frames[i] = { ...f, storage_path: key, jpeg_bytes: jpeg.length, media: 'image', poster_path: null, media_bytes: null };
    }
    images.push(key);
  }
  return { next, images };
}

/** Write a render's result (the frames' new files) over the recipe it was drawn from; throws when the set moved. */
export async function saveRender(q: Query, before: SetRecipe, next: SetRecipe): Promise<void> {
  if (same(before, next)) return;
  if (!(await writeRecipe(q, before, next))) throw new Error('The set changed or left review while it rendered, so the new files were not saved.');
}

export async function signAll(deps: StoriesKitDeps, paths: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) out.push(await deps.sign(p).catch(() => p));
  return out;
}

/** The image a frame shows now: its JPEG, or a video frame's poster. */
export const imageOf = (f: FrameRec) => (f.media === 'video' ? f.poster_path : f.storage_path);

/** `view`: the current images, all frames or the one the target names. */
export async function viewImages(deps: StoriesKitDeps, ctx: KitCtx, target?: Target): Promise<string[]> {
  const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
  if (!r) return [];
  const one = target ? frameOf(r, target) : undefined;
  const frames = one ? [one] : r.frames;
  return signAll(deps, frames.map(imageOf).filter((p): p is string => Boolean(p)));
}

// ── Load, snapshot, restore ────────────────────────────────────────────────────────────────────────────────────────

export async function snapshotPost(q: Query, refs: ActionTarget): Promise<Snapshot> {
  const r = await readRecipe(q, setIdOf(refs));
  if (!r) throw new Error('This Story set could not be found.');
  return snapshotOf(r);
}

/**
 * Undo: the snapshot's recipe written back whole (frames by id, removed frames re-inserted, added ones dropped, the
 * payload as it was). `after` runs once it is written (pool rows a swap marked used go back to open).
 */
export async function restorePost(q: Query, refs: ActionTarget, snap: Snapshot, after?: (now: SetRecipe, was: SetRecipe) => Promise<void>): Promise<void> {
  const was = snap.recipe as SetRecipe;
  const now = await readRecipe(q, setIdOf(refs));
  if (!now) throw new Error('The Story set is gone.');
  if (now.set.id !== was.set.id) throw new Error('The snapshot is for another set.');
  const target: SetRecipe = { set: { ...now.set, payload: was.set.payload }, frames: was.frames.map((f) => ({ ...f, ig_container_id: null, ig_media_id: null })) };
  const cur = { ...now, frames: now.frames.map((f) => ({ ...f })) };
  if (same({ p: cur.set.payload, f: cur.frames.map(stripIg) }, { p: target.set.payload, f: target.frames.map(stripIg) })) return;
  if (!(await writeRecipe(q, now, target))) throw new Error('The set changed, left review or went to Instagram, so it could not be restored.');
  if (after) await after(now, was);
}
const stripIg = (f: FrameRec) => ({ ...f, ig_container_id: null, ig_media_id: null });

/** Every frame of the recipe touched for `what`. */
export const allFrames = (r: SetRecipe, what: Touched['what']): Touched[] => r.frames.map((f) => ({ element: f.id, what }));

/** The frame ids `render` must redraw for these touches. A post-level or structure touch redraws every frame. */
export function idsToRedraw(r: SetRecipe, touched: Touched[]): Set<string> {
  const ids = new Set(r.frames.map((f) => f.id));
  const out = new Set<string>();
  for (const t of touched) {
    if (ids.has(t.element) && t.what !== 'structure') out.add(t.element);
    else for (const id of ids) out.add(id);
  }
  return out;
}

export type { ElementDef, FieldDef, RenderOut };
