/**
 * The Field Notes recipe (one `field_notes.posts` row): the slides (kind, photo, blocks) with the kit's extras kept on
 * each stored slide (a stable id, the tip behind a tip slide, its caption `name` and `tryIt`, the photo's reframe,
 * a darkening or text colour override, a custom design, a person-supplied photo link), the photos, the tips, the
 * caption and its hand-set lock (G2), and the slide JPEGs. No model, no render here.
 */
import { withPhotoCredits } from '../ai-events/common';
import { buildFieldNotesCaption, parseHowToTry, SOURCE_LINK_LABEL, withSourceLinks } from '@/lib/field-notes/caption';
import type { Reframe } from '@/lib/field-notes/render/photo';
import { FIELD_NOTES_HASHTAGS } from '@/lib/field-notes/caption';
import type { Block, BlockRole, Slide } from '@/lib/field-notes/types';
import type { Query } from '@/lib/social/store/pg';

import type { FieldKind, TouchedWhat } from '../../kit';
import type { ElementDef, FieldDef } from '../../toolbox';
import type { PostSnapshot } from '../../types';
import { captionFields, freshId } from '../ai-events/common';

export type TextColor = 'white' | 'off_black';

export type FnSlideRow = Slide & {
  revId?: string;
  tipId?: string;
  name?: string;
  tryIt?: string;
  frame?: Reframe;
  darken?: number;
  textColor?: TextColor;
  customHtml?: string;
  /** The custom HTML was written by edit_html: set, write and design no longer change this slide's look or words. */
  handEdited?: boolean;
  /** A photo a person supplied by link (G1); `photoId` is then empty. */
  photoUrl?: string;
  /** The credit of a photo found in the archives or AI-made: the caption's Photos line prints it. */
  photoCredit?: string;
};

export type FnRecipe = {
  slides: FnSlideRow[];
  tipIds: string[];
  caption: string;
  captionLocked: boolean;
  slideObjects: string[];
  /** The status of each tip on the post (so Undo gives back an approved tip's status too). */
  tipStatuses: Record<string, string>;
};

export type FnRow = FnRecipe & {
  id: string;
  seq: number;
  slug: string;
  status: string;
  renderVersion: number;
  fitProblems: string[];
  renderProblems: string[];
};

export const postIdOf = (refs: Readonly<Record<string, string>>) => refs.fieldNotesPostId ?? '';

const asArr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export async function readFnPost(q: Query, postId: string): Promise<FnRow | null> {
  const { rows } = await q(
    `SELECT id::text AS id, seq, slug, status, slides, tip_ids::text[] AS tip_ids, tip_id::text AS tip_id, caption, render_version, slide_objects,
            fit_problems, render_problems, coalesce((to_jsonb(p) ->> 'caption_locked')::boolean, false) AS caption_locked
       FROM field_notes.posts p WHERE id::text = $1`,
    [postId],
  );
  const r = rows[0] as Record<string, unknown> | undefined;
  if (!r) return null;
  const tipIds = asArr<string>(r.tip_ids).length ? asArr<string>(r.tip_ids) : r.tip_id ? [String(r.tip_id)] : [];
  const slides = withExtras(asArr<FnSlideRow>(r.slides), tipIds, String(r.caption ?? ''));
  const objects = asArr<string>(r.slide_objects);
  while (objects.length < slides.length) objects.push('');
  const tipStatuses: Record<string, string> = {};
  if (tipIds.length) {
    const t = await q(`SELECT id::text AS id, status FROM field_notes.tips WHERE id::text = ANY($1::text[])`, [tipIds]);
    for (const x of t.rows) tipStatuses[String(x.id)] = String(x.status);
  }
  return {
    id: String(r.id),
    seq: Number(r.seq),
    slug: String(r.slug),
    status: String(r.status),
    renderVersion: Number(r.render_version),
    slides,
    tipIds,
    caption: String(r.caption ?? ''),
    captionLocked: r.caption_locked === true || r.caption_locked === 'true',
    slideObjects: objects.slice(0, slides.length),
    tipStatuses,
    fitProblems: asArr<string>(r.fit_problems),
    renderProblems: asArr<string>(r.render_problems),
  };
}

export const recipeOf = (row: FnRow): FnRecipe => ({
  slides: row.slides,
  tipIds: row.tipIds,
  caption: row.caption,
  captionLocked: row.captionLocked,
  slideObjects: row.slideObjects,
  tipStatuses: row.tipStatuses,
});

/**
 * Stable ids, and each tip slide's tip, name and tryIt. A post made before this kit stores neither: the tips follow
 * `tip_ids` in slide order, and name and tryIt are read back from the caption's how-to-try lines (caption.ts).
 */
export function withExtras(slides: FnSlideRow[], tipIds: readonly string[], caption: string): FnSlideRow[] {
  const taken = new Set(slides.map((s) => s.revId).filter((x): x is string => !!x));
  const how = parseHowToTry(caption);
  let tip = 0;
  return slides.map((s, i) => {
    const out: FnSlideRow = { ...s };
    if (!out.revId) {
      out.revId = taken.has(`s${i + 1}`) ? freshId(taken) : `s${i + 1}`;
      taken.add(out.revId);
    }
    if (s.kind === 'tip') {
      const h = how[tip];
      if (out.tipId === undefined && tipIds[tip]) out.tipId = tipIds[tip];
      if (out.name === undefined && h) out.name = h.name;
      if (out.tryIt === undefined && h) out.tryIt = h.tryIt.startsWith(`${SOURCE_LINK_LABEL} `) ? '' : h.tryIt;
      tip += 1;
    }
    return out;
  });
}

/** The tip ids in slide order (one per tip slide that has one). */
export const tipIdsOf = (slides: readonly FnSlideRow[]) => [...new Set(slides.flatMap((s) => (s.kind === 'tip' && s.tipId ? [s.tipId] : [])))];

export async function statusOf(q: Query, row: Pick<FnRow, 'id' | 'status'>): Promise<PostSnapshot['status']> {
  if (row.status === 'rejected' || row.status === 'published' || row.status === 'preview') return row.status as PostSnapshot['status'];
  const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'field_notes' AND native_ref = $1`, [row.id])).rows[0]?.id as string | undefined;
  if (!item) return 'review';
  const slot = await q(`SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`, [item]);
  if (slot.rows.length) return 'scheduled';
  const okd = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1 AND decision = 'approved'`, [item]);
  return okd.rows.length ? 'approved' : 'review';
}

/** The caption the type's code builds (caption.ts): how-to-try lines from each tip slide, the Helios line, hashtags. */
export function codeCaption(slides: readonly FnSlideRow[], sources: readonly { id: string; sourceUrl: string | null }[], slug: string): string {
  const tipSlides = slides.filter((s) => s.kind === 'tip').map((s) => ({ tipId: s.tipId ?? '', name: s.name ?? '', tryIt: s.tryIt ?? '' }));
  // A found photo carries its licence's credit (CC BY / BY-SA need it on the post): the carousels' "Photos:" line.
  return withPhotoCredits(buildFieldNotesCaption(withSourceLinks(tipSlides, sources), slug), slides.map((s) => s.photoCredit));
}

// ── blocks ─────────────────────────────────────────────────────────────────

export const blockText = (s: FnSlideRow, role: BlockRole) => s.blocks.find((b) => b.role === role)?.text ?? '';

/** Sets (or adds, or with '' removes) the block of `role`. Its region and darkening are re-planned by `render`. */
export function setBlock(s: FnSlideRow, role: BlockRole, text: string): void {
  const i = s.blocks.findIndex((b) => b.role === role);
  if (!text) {
    if (i >= 0) s.blocks.splice(i, 1);
    return;
  }
  if (i >= 0) {
    s.blocks[i] = { ...s.blocks[i]!, text };
    return;
  }
  const block: Block = { role, text, region: { x: 100, y: 500, w: 880, h: 100 }, fill: 'white', darken: 0 };
  // Order inside the stack: hand, headline, body.
  const order: BlockRole[] = ['hand', 'headline', 'body'];
  const at = s.blocks.findIndex((b) => order.indexOf(b.role) > order.indexOf(role));
  s.blocks.splice(at < 0 ? s.blocks.length : at, 0, block);
}

// ── fields ─────────────────────────────────────────────────────────────────

type Def = { kind: FieldKind; options?: readonly string[]; limit?: string; facts?: boolean; caption?: boolean };

const PHOTO: Record<string, Def> = {
  photo: { kind: 'media', limit: 'a photo id from browse photos' },
  frame_zoom: { kind: 'number', limit: '1 to 1.15 (the reframe; more is allowed but soft)' },
  frame_x: { kind: 'number', limit: '0 (left) to 1 (right)' },
  frame_y: { kind: 'number', limit: '0 (top) to 1 (bottom)' },
  darken: { kind: 'number', limit: '0 to 1; empty value lets the renderer choose' },
  text_color: { kind: 'enum', options: ['white', 'off_black'] },
  custom_html: { kind: 'text', limit: 'an HTML fragment; empty removes the custom design' },
};
export const KIND_FIELDS: Record<FnSlideRow['kind'], Record<string, Def>> = {
  cover: { hand: { kind: 'text' }, headline: { kind: 'text', facts: true }, ...PHOTO },
  tip: {
    label: { kind: 'text' },
    headline: { kind: 'text', facts: true, limit: 'about 70 characters' },
    body: { kind: 'text', facts: true, limit: 'about 30 words' },
    name: { kind: 'text', facts: true, caption: true },
    try_it: { kind: 'text', facts: true, caption: true },
    ...PHOTO,
  },
  follow: { hand: { kind: 'text' }, handle: { kind: 'text' }, ...PHOTO },
};

export const fieldDef = (s: FnSlideRow, field: string): Def | null => KIND_FIELDS[s.kind]?.[field] ?? null;

export function getField(s: FnSlideRow, field: string): unknown {
  switch (field) {
    case 'hand':
    case 'label':
      return blockText(s, 'hand');
    case 'headline':
    case 'handle':
      return blockText(s, 'headline');
    case 'body':
      return blockText(s, 'body');
    case 'name':
      return s.name ?? '';
    case 'try_it':
      return s.tryIt ?? '';
    case 'photo':
      return s.photoUrl ?? s.photoId;
    case 'frame_zoom':
      return s.frame?.zoom ?? 1;
    case 'frame_x':
      return s.frame?.fx ?? 0.5;
    case 'frame_y':
      return s.frame?.fy ?? 0.5;
    case 'darken':
      return s.darken ?? s.blocks[0]?.darken ?? null;
    case 'text_color':
      return s.textColor ?? 'white';
    case 'custom_html':
      return s.customHtml ?? '';
    default:
      return undefined;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Puts a value into one field of a slide (mutates it). Returns an error note or null. `photo` must be checked by the caller. */
export function setField(s: FnSlideRow, field: string, value: unknown): string | null {
  const def = fieldDef(s, field);
  if (!def) return `Slide ${s.revId} (${s.kind}) has no field "${field}".`;
  if (def.kind === 'text' && typeof value !== 'string') return `${field} must be text.`;
  if (def.kind === 'enum' && (typeof value !== 'string' || !def.options!.includes(value))) return `${field} must be one of ${def.options!.join(', ')}.`;
  const num = (lo: number, hi: number) => (typeof value === 'number' && Number.isFinite(value) && value >= lo && value <= hi ? value : null);
  switch (field) {
    case 'hand':
    case 'label':
      setBlock(s, 'hand', (value as string).trim());
      return null;
    case 'headline':
    case 'handle':
      setBlock(s, 'headline', (value as string).trim());
      return null;
    case 'body':
      setBlock(s, 'body', (value as string).trim());
      return null;
    case 'name':
      s.name = (value as string).trim();
      return null;
    case 'try_it':
      s.tryIt = (value as string).trim();
      return null;
    case 'photo': {
      if (typeof value !== 'string' || !UUID.test(value)) return 'photo must be a photo id (browse photos); use find for a link.';
      s.photoId = value;
      delete s.photoUrl;
      delete s.photoCredit;
      delete s.frame;
      return null;
    }
    case 'frame_zoom': {
      const v = num(1, 2);
      if (v === null) return 'frame_zoom must be a number from 1 to 2.';
      s.frame = { ...(s.frame ?? { zoom: 1, fx: 0.5, fy: 0.5 }), zoom: v };
      return null;
    }
    case 'frame_x':
    case 'frame_y': {
      const v = num(0, 1);
      if (v === null) return `${field} must be a number from 0 to 1.`;
      s.frame = { ...(s.frame ?? { zoom: 1, fx: 0.5, fy: 0.5 }), [field === 'frame_x' ? 'fx' : 'fy']: v };
      return null;
    }
    case 'darken': {
      if (value === null || value === '') {
        delete s.darken;
        return null;
      }
      const v = num(0, 1);
      if (v === null) return 'darken must be a number from 0 to 1 (or empty for the renderer to choose).';
      s.darken = v;
      return null;
    }
    case 'text_color':
      if (value === 'white') delete s.textColor;
      else s.textColor = value as TextColor;
      return null;
    case 'custom_html': {
      const html = (value as string).trim();
      if (html) s.customHtml = html;
      else {
        // Removing the custom design hands the slide back to the template: it is no longer hand-edited.
        delete s.customHtml;
        delete s.handEdited;
      }
      return null;
    }
    default:
      return `Slide ${s.revId} has no field "${field}".`;
  }
}

const slideAt = (r: FnRecipe, id: string) => r.slides.find((s) => s.revId === id) ?? null;

/**
 * What a change to a slide field touches, for render. The reframe is the photo's crop, so it touches the photo
 * (media), as the photo pick that sets it does.
 */
const whatOf = (field: string, d: Def): TouchedWhat =>
  field === 'photo' || field.startsWith('frame_') ? 'media' : d.kind === 'text' && field !== 'custom_html' ? 'words' : 'look';

function slideField(id: string, field: string, d: Def): FieldDef<FnRecipe> {
  return {
    path: `slides/${id}/${field}`,
    kind: d.kind,
    ...(d.options ? { options: [...d.options] } : {}),
    ...(d.limit ? { limit: d.limit } : {}),
    what: whatOf(field, d),
    element: id,
    ...(d.facts ? { facts: true } : {}),
    ...(d.caption ? { caption: true } : {}),
    ...(field === 'custom_html' ? { design: true } : {}),
    // An empty darken lets the renderer choose.
    ...(field === 'darken' ? { clearable: true } : {}),
    get: (r) => {
      const s = slideAt(r, id);
      return s ? getField(s, field) : undefined;
    },
    apply: (r, v) => {
      const s = slideAt(r, id);
      return s ? setField(s, field, v === null && d.kind === 'text' ? '' : v) : `There is no slide ${id}.`;
    },
  };
}

/** Every element with every field (the toolbox builds the RecipeView from these): each slide, then the caption. */
export function elementsOf(r: FnRecipe): ElementDef<FnRecipe>[] {
  const label = (s: FnSlideRow, i: number) => `Slide ${i + 1} (${s.kind === 'tip' ? `tip${s.name ? `: ${s.name}` : ''}` : s.kind}${s.customHtml ? ', custom design' : ''})`;
  return [
    ...r.slides.map((s, i) => ({ id: s.revId!, kind: s.kind, label: label(s, i), fields: Object.entries(KIND_FIELDS[s.kind] ?? {}).map(([f, d]) => slideField(s.revId!, f, d)) })),
    { id: 'caption', kind: 'caption', label: 'Instagram caption', fields: captionFields<FnRecipe>() },
  ];
}

/**
 * The raw path a photo finder writes for a photo given by link (G1): not listed in the view (set takes a pool photo
 * id; a link goes through find), so `slides/<id>/photo_url` is reached only by a patch or a path typed exactly.
 */
export function rawField(r: FnRecipe, path: string): FieldDef<FnRecipe> | null {
  const m = /^slides\/([^/]+)\/(photo_url|photo_credit)$/.exec(path);
  if (!m || !slideAt(r, m[1]!)) return null;
  const id = m[1]!;
  if (m[2] === 'photo_credit') {
    return {
      path,
      kind: 'media',
      what: 'media',
      element: id,
      get: (x) => slideAt(x, id)?.photoCredit ?? '',
      apply: (x, v) => {
        const s = slideAt(x, id)!;
        if (typeof v !== 'string') return 'a credit is text.';
        if (v.trim()) s.photoCredit = v.trim();
        else delete s.photoCredit;
        return null;
      },
    };
  }
  return {
    path,
    kind: 'media',
    what: 'media',
    element: id,
    get: (x) => slideAt(x, id)?.photoUrl ?? '',
    apply: (x, v) => {
      const s = slideAt(x, id)!;
      // The render fetches the link https only (liveFetchImage): an http link would be placed and then fail the draw.
      if (typeof v !== 'string' || !/^https:\/\//i.test(v)) return 'a photo link must be an https link (the slide is drawn from https links only).';
      s.photoUrl = v;
      s.photoId = '';
      delete s.photoCredit;
      delete s.frame;
      return null;
    },
  };
}

export const FIXED_HASHTAGS: readonly string[] = FIELD_NOTES_HASHTAGS;
