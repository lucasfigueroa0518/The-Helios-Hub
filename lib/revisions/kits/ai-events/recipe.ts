/**
 * The AI Events recipe (one `ai_events.posts` row): the render (every slide's AeSlide copy, its look and layout),
 * the caption and its hand-set lock (G2), the picks behind the rank slides (`event_ids`, `cities`) and the slide
 * JPEGs. Reads, the stable slide ids, the elements and fields (the toolbox builds the RecipeView from them) and the
 * field setters live here; no model, no render.
 */
import { buildRankedCaption, topTrait } from '@/lib/ai-events/caption';
import { LOOKS, isLook } from '@/lib/ai-events/looks';
import { eventDays, rankedCoverLead, RANKED, weekRangeLabel } from '@/lib/ai-events/post';
import { AI_EVENTS_CITIES, type AiEventsMetro, type CityPicks } from '@/lib/ai-events/types';
import { weekFromKey } from '@/lib/networking/pick/week';
import type { AeSlide, Post as RenderPost, SlideCopy } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import type { FieldKind, TouchedWhat } from '../../kit';
import type { ElementDef, FieldDef } from '../../toolbox';
import type { PostSnapshot } from '../../types';
import { captionFields, freshId, withPhotoCredits } from './common';

export const AE_ICONS = ['calendar', 'users', 'mic', 'code', 'presentation', 'utensils', 'ticket', 'graduation'] as const;
export const AE_LAYOUTS = ['poster', 'ambient', 'type'] as const;
export const AE_TREATS = ['ghost', 'panorama', 'none'] as const;

/** A slide as stored: the render's SlideCopy plus the kit's stable id and an optional custom design (D5). */
export type AeSlideRow = SlideCopy & { revId?: string; customHtml?: string; handEdited?: boolean };
export type AeRender = Omit<RenderPost, 'slides'> & { slides: AeSlideRow[] };

/** Everything that defines one post (D1). Opaque to the engine; the snapshot holds it whole. */
export type AeRecipe = {
  render: AeRender;
  caption: string;
  captionLocked: boolean;
  look: string;
  eventIds: string[];
  cities: CityPicks[];
  slideObjects: string[];
};

export type AeRow = AeRecipe & {
  id: string;
  slug: string;
  status: string;
  runId: string | null;
  weekKey: string;
  metro: string | null;
  renderVersion: number;
};

type Raw = {
  id: string;
  slug: string;
  status: string;
  run_id: string | null;
  week_key: string;
  metro: string | null;
  look: string;
  event_ids: string[] | null;
  cities: CityPicks[] | null;
  render: AeRender;
  caption: string;
  render_version: number | string;
  slide_objects: string[] | null;
  caption_locked: boolean | string | null;
};

/** The post's id from the action target. */
export const postIdOf = (refs: Readonly<Record<string, string>>) => refs.aiEventsPostId ?? '';

/**
 * One post. `caption_locked` is read through to_jsonb so the read works before db/revisions_kit_slides_b.sql adds
 * the column (it reads false then).
 */
export async function readAePost(q: Query, postId: string): Promise<AeRow | null> {
  const { rows } = await q(
    `SELECT id::text AS id, slug, status, run_id::text AS run_id, week_key, metro, look, event_ids, cities, render, caption, render_version, slide_objects,
            coalesce((to_jsonb(p) ->> 'caption_locked')::boolean, false) AS caption_locked
       FROM ai_events.posts p WHERE id::text = $1`,
    [postId],
  );
  const r = rows[0] as Raw | undefined;
  if (!r) return null;
  const render = withIds(r.render);
  const objects = Array.isArray(r.slide_objects) ? [...r.slide_objects] : [];
  while (objects.length < render.slides.length) objects.push('');
  return {
    id: r.id,
    slug: r.slug,
    status: r.status,
    runId: r.run_id,
    weekKey: r.week_key,
    metro: r.metro,
    renderVersion: Number(r.render_version),
    render,
    caption: r.caption,
    captionLocked: r.caption_locked === true || r.caption_locked === 'true',
    look: r.look,
    eventIds: [...(r.event_ids ?? [])],
    cities: Array.isArray(r.cities) ? r.cities : [],
    slideObjects: objects.slice(0, render.slides.length),
  };
}

export const recipeOf = (row: AeRow): AeRecipe => ({
  render: row.render,
  caption: row.caption,
  captionLocked: row.captionLocked,
  look: row.look,
  eventIds: row.eventIds,
  cities: row.cities,
  slideObjects: row.slideObjects,
});

/** Gives every slide a stable id (s1, s2 … by first position) that survives moves; ids already stored stay. */
export function withIds(render: AeRender): AeRender {
  const taken = new Set(render.slides.map((s) => s.revId).filter((x): x is string => !!x));
  const slides = render.slides.map((s, i) => {
    if (s.revId) return s;
    const id = taken.has(`s${i + 1}`) ? freshId(taken) : `s${i + 1}`;
    taken.add(id);
    return { ...s, revId: id };
  });
  return { ...render, slides };
}

/** Positions, the layout variant and the panorama's next-rank numeral follow the slide order. */
export function normalize(render: AeRender, look: string): AeRender {
  const slides = render.slides.map((s, i) => ({ ...s, position: i }));
  const ranks = slides.filter((s) => s.aiEvents?.role === 'rank');
  ranks.forEach((s, i) => {
    const a = s.aiEvents as Extract<AeSlide, { role: 'rank' }>;
    const next = ranks[i + 1]?.aiEvents as Extract<AeSlide, { role: 'rank' }> | undefined;
    if (next) a.next = next.rank;
    else delete a.next;
  });
  for (const s of slides) {
    if (!s.aiEvents) continue;
    if (isLook(look)) s.aiEvents.look = look;
    s.layoutVariant = `ae_${s.aiEvents.look}_${s.aiEvents.role}` as SlideCopy['layoutVariant'];
  }
  return { ...render, slides };
}

export async function statusOf(q: Query, row: Pick<AeRow, 'id' | 'status'>): Promise<PostSnapshot['status']> {
  if (row.status === 'rejected' || row.status === 'published' || row.status === 'preview') return row.status;
  const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'ai_events' AND native_ref = $1`, [row.id])).rows[0]?.id as string | undefined;
  if (!item) return 'review';
  const slot = await q(`SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`, [item]);
  if (slot.rows.length) return 'scheduled';
  const okd = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1 AND decision = 'approved'`, [item]);
  return okd.rows.length ? 'approved' : 'review';
}

// ── the city behind the post ───────────────────────────────────────────────

export function cityOf(row: Pick<AeRow, 'metro' | 'cities'>): { metro: AiEventsMetro; picks: CityPicks['picks']; remaining: number } | null {
  const metro = (row.metro ?? row.cities[0]?.metro) as AiEventsMetro | undefined;
  if (!metro || !AI_EVENTS_CITIES[metro]) return null;
  const c = row.cities.find((x) => x.metro === metro) ?? row.cities[0];
  return { metro, picks: c?.picks ?? [], remaining: c?.remainingCount ?? 0 };
}

/** The cover's N: every event on the calendar for the city that week. */
export function totalOf(row: Pick<AeRow, 'metro' | 'cities'>): number | null {
  const c = cityOf(row);
  if (!c) return null;
  return Math.max(c.picks.length + c.remaining, c.picks.length);
}

/** The caption the type's own code builds for this recipe (lib/ai-events/caption.ts buildRankedCaption). */
export function codeCaption(row: Pick<AeRow, 'metro' | 'cities'> & { render?: { slides: ReadonlyArray<{ photoCredit?: string }> } }): string | null {
  const c = cityOf(row);
  const top = c?.picks[0];
  if (!c || !top) return null;
  const city = AI_EVENTS_CITIES[c.metro];
  const caption = buildRankedCaption({ total: totalOf(row)!, city: city.short, hashtag: city.hashtag, top: { trait: topTrait(top), days: eventDays(top) } });
  // A found poster's credit rides on the caption (the AI Events template draws none): a CC BY / BY-SA photo needs it.
  return withPhotoCredits(caption, (row.render?.slides ?? []).map((s) => s.photoCredit));
}

/** The fixed copy the builder writes for a role (lib/ai-events/post.ts), for `write` and `arrange add`. */
export function codeCopy(row: Pick<AeRow, 'metro' | 'cities' | 'weekKey'>, role: 'cover' | 'tease' | 'cta'): Partial<AeSlide> | null {
  const c = cityOf(row);
  if (!c) return null;
  const city = AI_EVENTS_CITIES[c.metro];
  if (role === 'cover') {
    const week = weekFromKey(row.weekKey);
    return { lead: rankedCoverLead(totalOf(row)!, city.short), lit: RANKED.lit, week: weekRangeLabel(week.startDate, week.endDate) } as Partial<AeSlide>;
  }
  if (role === 'tease') return { lead: RANKED.tease.lead, lit: RANKED.tease.lit, rank: '#1', label: `${city.short.toUpperCase()}'S #1 THIS WEEK`, cta: RANKED.teaseCta } as Partial<AeSlide>;
  return { line: `Every ranked ${city.short} event, every RSVP link, updated weekly.` } as Partial<AeSlide>;
}

// ── fields ─────────────────────────────────────────────────────────────────

type Def = { kind: FieldKind; options?: readonly string[]; limit?: string; facts?: boolean; pick?: boolean; locked?: string };

const PICK: Record<string, Def> = {
  when: { kind: 'text', facts: true, pick: true },
  title: { kind: 'text', limit: '80 characters', facts: true, pick: true },
  host: { kind: 'text', limit: '36 characters after "Hosted by "', facts: true, pick: true },
  place: { kind: 'text', limit: '36 characters', facts: true, pick: true },
  icon: { kind: 'enum', options: AE_ICONS, pick: true },
  image: { kind: 'media', pick: true },
  /** The poster's credit (stored on the slide's photoCredit); the caption's Photos line prints it. */
  photo_credit: { kind: 'text', limit: 'short credit + licence, e.g. SOURCE · LICENCE' },
};

/** The editable fields of each slide role (every key the slide stores, D1). */
export const ROLE_FIELDS: Record<AeSlide['role'], Record<string, Def>> = {
  cover: { lead: { kind: 'text', facts: true }, lit: { kind: 'text' }, week: { kind: 'text', facts: true }, cta: { kind: 'text' } },
  rank: {
    // The rank ties the slide to its event (event_ids[rank - 1]): setting it would show one event's words over
    // another's listing, so it is read-only. Order changes go through arrange move; another event through swap_item.
    rank: { kind: 'number', facts: true, locked: "the rank ties the slide to its event in the ranking; use arrange move to change the slide order, or swap_item to show a different event" },
    ...PICK,
    layout: { kind: 'enum', options: AE_LAYOUTS },
    treat: { kind: 'enum', options: AE_TREATS },
  },
  city: { city: { kind: 'text' }, label: { kind: 'text' }, ...PICK, mentionsLabel: { kind: 'text' }, more: { kind: 'text', facts: true }, cta: { kind: 'text' } },
  tease: { lead: { kind: 'text' }, lit: { kind: 'text' }, rank: { kind: 'text' }, label: { kind: 'text' }, cta: { kind: 'text' } },
  cta: { eyebrow: { kind: 'text' }, lead: { kind: 'text' }, lit: { kind: 'text' }, site: { kind: 'text' }, line: { kind: 'text' }, cta: { kind: 'text' }, handle: { kind: 'text' } },
};
const COMMON: Record<string, Def> = { alt_text: { kind: 'text' }, custom_html: { kind: 'text', limit: 'an HTML fragment; empty removes the custom design' } };

const ae = (s: AeSlideRow) => s.aiEvents as (AeSlide & Record<string, unknown>) | undefined;

export function fieldDef(slide: AeSlideRow, field: string): Def | null {
  const a = ae(slide);
  if (!a) return COMMON[field] ?? null;
  return ROLE_FIELDS[a.role][field] ?? COMMON[field] ?? null;
}

export function getField(slide: AeSlideRow, field: string): unknown {
  const a = ae(slide);
  if (field === 'alt_text') return slide.altText ?? '';
  if (field === 'custom_html') return slide.customHtml ?? '';
  if (field === 'photo_credit') return slide.photoCredit ?? '';
  if (!a) return undefined;
  const def = fieldDef(slide, field);
  if (def?.pick) return (a.pick as Record<string, unknown> | undefined)?.[field] ?? '';
  if (field === 'treat') return Array.isArray(a.treat) && a.treat.length ? a.treat[0] : 'none';
  return a[field] ?? '';
}

/** Puts a value into one field of one slide (mutates `slide`). Returns an error note, or null when it was set. */
export function setField(slide: AeSlideRow, field: string, value: unknown): string | null {
  const def = fieldDef(slide, field);
  if (!def) return `Slide ${slide.revId} has no field "${field}".`;
  if (def.locked) return `${field} can't be set: ${def.locked}.`;
  if (def.kind === 'enum' && (typeof value !== 'string' || !def.options!.includes(value))) return `${field} must be one of ${def.options!.join(', ')}.`;
  if (def.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) return `${field} must be a number.`;
  if ((def.kind === 'text' || def.kind === 'media') && typeof value !== 'string') return `${field} must be text.`;
  if (field === 'alt_text') {
    slide.altText = value as string;
    return null;
  }
  if (field === 'photo_credit') {
    const credit = (value as string).trim();
    if (credit) slide.photoCredit = credit;
    else delete slide.photoCredit;
    return null;
  }
  if (field === 'custom_html') {
    const html = (value as string).trim();
    if (html) slide.customHtml = html;
    else {
      // Removing the custom design hands the slide back to the template: it is no longer hand-edited.
      delete slide.customHtml;
      delete slide.handEdited;
    }
    return null;
  }
  const a = ae(slide)!;
  if (def.pick) {
    const pick = (a.pick ?? {}) as Record<string, unknown>;
    const old = pick[field];
    if (value === '' && field !== 'title' && field !== 'when') delete pick[field];
    else pick[field] = value;
    a.pick = pick as never;
    // A new poster is not the one the credit was for.
    if (field === 'image') delete slide.photoCredit;
    // The alt text names the old words: it follows the change (as today's description does).
    if (typeof old === 'string' && old && typeof value === 'string' && slide.altText) slide.altText = slide.altText.split(old).join(value);
    return null;
  }
  if (field === 'treat') {
    if (value === 'none') delete a.treat;
    else a.treat = [value];
    return null;
  }
  a[field] = value;
  return null;
}

function slideLabel(s: AeSlideRow, i: number): string {
  const a = ae(s);
  const what = !a ? 'custom slide' : a.role === 'rank' ? `rank #${String(a.rank)}` : a.role === 'cta' ? 'closing slide' : a.role;
  return `Slide ${i + 1} (${what}${s.customHtml ? ', custom design' : ''})`;
}

const slideAt = (r: AeRecipe, id: string) => r.render.slides.find((s) => s.revId === id) ?? null;

/** What a change to a slide field touches, for render. */
const whatOf = (field: string, d: Def): TouchedWhat => (field === 'image' || field === 'photo_credit' ? 'media' : field === 'custom_html' || d.kind === 'enum' ? 'look' : 'words');

/** One slide's fields (every key the slide stores, D1), each read and set through getField/setField. */
function slideFields(s: AeSlideRow): FieldDef<AeRecipe>[] {
  const a = ae(s);
  const id = s.revId!;
  const defs = { ...(a ? ROLE_FIELDS[a.role] : {}), ...COMMON };
  return Object.entries(defs).map(([field, d]): FieldDef<AeRecipe> => ({
    path: `slides/${id}/${field}`,
    kind: d.kind,
    ...(d.options ? { options: [...d.options] } : {}),
    ...(d.limit ? { limit: d.limit } : {}),
    ...(d.locked ? { locked: d.locked } : {}),
    what: whatOf(field, d),
    element: id,
    ...(d.facts ? { facts: true } : {}),
    ...(field === 'custom_html' ? { design: true } : {}),
    get: (r) => {
      const x = slideAt(r, id);
      return x ? getField(x, field) : undefined;
    },
    apply: (r, v) => {
      const x = slideAt(r, id);
      return x ? setField(x, field, v === null ? '' : v) : `There is no slide ${id}.`;
    },
  }));
}

/** Every element of the post with every field (the RecipeView is built from these): the look, each slide, the caption. */
export function elementsOf(r: AeRecipe): ElementDef<AeRecipe>[] {
  const look: FieldDef<AeRecipe> = {
    path: 'post/look',
    kind: 'enum',
    options: [...LOOKS],
    what: 'look',
    element: 'post',
    get: (x) => x.look,
    apply: (x, v) => {
      if (!isLook(v)) return `The look must be one of ${LOOKS.join(', ')}.`;
      x.look = v;
      return null;
    },
  };
  return [
    { id: 'post', kind: 'post', label: 'Whole post', fields: [look] },
    ...r.render.slides.map((s, i) => ({ id: s.revId!, kind: ae(s)?.role ?? 'custom', label: slideLabel(s, i), fields: slideFields(s) })),
    { id: 'caption', kind: 'caption', label: 'Instagram caption', fields: captionFields<AeRecipe>() },
  ];
}
