/**
 * The shared general photo finder: the hub's finder chain (lib/photos, the shared finder the carousels kit uses)
 * behind one function, plus the person's own photo (an attachment or a link) with its credit recorded as theirs,
 * never guessed. Patches the element's media field (the target's, else the element's first one).
 *
 * The live finder loads on first use; tests inject `findPhoto`.
 */
import type { Attachment, KitCtx, Target, ToolResult } from '../../kit';
import { failed, notFor } from '../results';
import type { Engines, FieldDef, FoundPhoto, Metered, Patch, PhotoFinder, ToolboxOptions, TypeAdapter } from '../types';

/** The finder's worst case for one photo (the shared finder's per-post cap). */
export const PHOTO_ESTIMATE_USD = 0.3;

/** The person's own photo (G1): an attachment or a link. A credit typed in the query as "credit: …" wins. */
export function suppliedPhoto(want: { url?: string; attachment?: Attachment; query?: string }): FoundPhoto | { error: string } | null {
  const typed = /credit\s*[:=]\s*(.+)$/i.exec(want.query ?? '')?.[1]?.trim();
  if (want.attachment) {
    const a = want.attachment;
    if (a.kind !== 'image' && !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(a.url)) return { error: `Attachment ${a.id} is a link, not an image; pass it as url.` };
    return { src: a.url, credit: typed || (a.name ? `SUPPLIED · ${a.name.toUpperCase()}` : 'SUPPLIED BY HELIOS'), kind: 'scene', licence: 'supplied by the reviewer' };
  }
  if (want.url) {
    let host: string;
    try {
      const u = new URL(want.url);
      if (!/^https?:$/.test(u.protocol)) return { error: 'The photo link must start with http:// or https://.' };
      host = u.hostname.replace(/^www\./, '');
    } catch {
      return { error: 'That photo link does not look right.' };
    }
    return { src: want.url, credit: typed || `SOURCE · ${host.toUpperCase()}`, kind: 'scene', licence: 'supplied by the reviewer (link)' };
  }
  return null;
}

let liveFinder: PhotoFinder | null = null;
/** The hub's shared photo finder (lib/photos), built once on first use. Its spend is charged to the meter after. */
export async function liveFindPhoto(): Promise<PhotoFinder> {
  if (liveFinder) return liveFinder;
  const [{ findPhotos }, { PHOTO_PROFILES }, { livePhotoDeps }] = await Promise.all([import('@/lib/photos/find'), import('@/lib/photos/profiles'), import('@/lib/photos/live')]);
  const deps = await livePhotoDeps();
  liveFinder = async (need, exclude, m) => {
    const profile = PHOTO_PROFILES.carousel;
    const budget = { usd: 0, capUsd: profile.capUsd };
    try {
      const found = await findPhotos(
        [{ id: 'revision', headline: need.headline, brief: need.copy.slice(0, 1200), copy: need.copy, query: need.query, kind: 'thematic', subjects: [], storyUrls: need.storyUrls.filter((u) => /^https?:\/\//i.test(u)), sourceName: null, storyDate: null, specificity: 'story' }],
        profile,
        deps,
        { exclude, budget },
      );
      const p = found.photos[0];
      return p && !exclude.has(p.src) ? { src: p.src, credit: p.credit, kind: p.kind, ...(p.focus ? { focus: p.focus } : {}) } : null;
    } finally {
      if (budget.usd > 0) m.spend(budget.usd);
    }
  };
  return liveFinder;
}

const textOf = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');

/** The general photo engine for a type. */
export function generalPhoto<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions = {}): NonNullable<Engines<R>['photo']> {
  return async (
    _ctx: KitCtx,
    i: { recipe: R; target: Target; query?: string; url?: string; attachment?: Attachment; exclude: ReadonlySet<string>; fields: FieldDef<R>[] },
    m: Metered,
  ): Promise<{ patch: Patch } | ToolResult> => {
    const media = i.fields.filter((f) => f.kind === 'media' && !f.locked);
    const field = media.find((f) => f.path === i.target.path) ?? media[0];
    if (!field) return notFor(`This part of a ${adapter.label} post has no photo.`);
    const given = suppliedPhoto({ url: i.url, attachment: i.attachment, query: i.query });
    if (given && 'error' in given) return { ok: false, error: 'bad_args', note: given.error, spentUsd: 0 };
    if (given) return { patch: [{ path: field.path, value: given }] };
    const words = i.fields.filter((f) => f.kind === 'text' && !f.design).map((f) => textOf(f.get(i.recipe))).filter(Boolean);
    const headline = words[0] ?? '';
    const query = i.query?.trim() || headline;
    if (!query) return { ok: false, error: 'bad_args', note: 'find needs a query: this part has no words to search from.', spentUsd: 0 };
    if (m.stopped()) m.halt();
    const find = opts.findPhoto ?? (await liveFindPhoto());
    const storyUrls = i.fields.filter((f) => /url|link|source/i.test(f.path)).map((f) => f.get(i.recipe)).filter((u): u is string => typeof u === 'string');
    const photo = await find({ headline, copy: words.join('\n'), query, storyUrls }, i.exclude, m);
    if (!photo) return failed('nothing usable was found; the photo stays', m.spent);
    if (i.exclude.has(photo.src)) return failed('the finder only found a photo already used; the photo stays', m.spent);
    return { patch: [{ path: field.path, value: photo }] };
  };
}
