/**
 * The AI Events kit (CONTRACT.md §4): the shared toolbox (D24, TOOLBOX.md) on a ranked city carousel
 * (`ai_events.posts`). This file is the type's adapter and its own engines; the tools themselves are the toolbox's.
 *
 * The type has no model in its pipeline: copy, caption and ranking are code (lib/ai-events/post.ts, caption.ts), the
 * slides are drawn by lib/social/render/ai-events. So `set` reaches every stored field (D1), the writer re-runs the
 * type's own code builders, the photo finder takes the event's other listing images or a given image (G1), the
 * remake brings in another event from the week's ranked pool, and the designer (the only paid engine) draws a custom
 * slide in the look's design system (D5, D6). Event facts may only be corrected from the event's listing: the fact
 * check is hard. The caption is rebuilt by code from the picks unless a hand edit locked it (G2); `render` redraws
 * only touched slides to new versioned keys (old JPEGs are never overwritten) and rebuilds the caption (G3).
 */
import { updatePostRender } from '@/lib/ai-events/store';
import { eventRow } from '@/lib/ai-events/post';
import { isLook } from '@/lib/ai-events/looks';
import type { PickedEvent } from '@/lib/ai-events/types';
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { HubQuery } from '@/lib/social-hub/db';
import type { AeSlide, Post as RenderPost } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import type { CheckResult, KitCtx, RenderOut, RevisionKit, SetAside, Snapshot, Target, ToolResult, Touched } from '../kit';
import { notForThisType } from '../kit';
import { pickItem } from '../toolbox/pools';
import { slideHtmlStore } from '../toolbox/slide-html-store';
import { livePhotoRoute, type PhotoRoute } from '../toolbox/engines/bank-then-search';
import { liveImageMaker, makeImageFor, MADE_IMAGE_USD, type ImageMaker } from '../toolbox/engines/made-image';
import { bad, clone, createKit, errText, failed, isResult, notFor, notFound, ok, same, staleNote, withHtml, type Change, type Engines, type HtmlDesigner, type Metered, type TypeAdapter } from '../toolbox';
import { eventIdOf, pickProblems, postFactProblems, typeProblems, type ListingLookup } from './ai-events/checks';
import {
  captionDef,
  DESIGN_ESTIMATE_USD,
  designDocument,
  designSlide,
  freshId,
  givenUrl,
  meteredClient,
  numbersIn,
  rebuiltCaptionPatch,
  targetElement,
  type ClaudeCreate,
  type PriceFn,
} from './ai-events/common';
import { codeCaption, codeCopy, elementsOf, normalize, postIdOf, readAePost, recipeOf, statusOf, type AeRecipe, type AeRow, type AeSlideRow } from './ai-events/recipe';

export const AI_EVENTS_KIT_STAGE_TAGS = ['pick', 'copy', 'layout', 'render', 'caption'] as const;

/** A pool event (ai_events.pool, not excluded), with its pool rank. */
export type PoolEvent = { event: PickedEvent; rank: number };

export type AiEventsKitDeps = {
  /** Render and store ONE slide (a one-slide post) under `slug`; returns its storage path(s). Throws on a fit problem. */
  renderSlide: (slug: string, post: RenderPost) => Promise<string[]>;
  /** Render a custom slide's full HTML page and store it under `slug`; returns its storage path. */
  renderCustom: (slug: string, html: string) => Promise<string>;
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: PhotoRoute;
  /** An AI-made image, only when the person asks (generate). Default: the live maker; tests stub it. */
  makeImage?: ImageMaker;
  /** Other image URLs for an event (its listings' posters). */
  imageCandidates: (q: Query, eventId: string) => Promise<string[]>;
  /** The covers already stored for an event (no web request): what browse lists. Live fetching is `find`'s (imageCandidates). */
  storedCovers?: (q: Query, eventId: string) => Promise<string[]>;
  /** The week's ranked pool for the post's city, best first (excluded events left out). */
  poolEvents: (q: Query, weekKey: string, metro: string) => Promise<PoolEvent[]>;
  /** The event as its listing gives it, and the listing's text (title, description, organizer, venue, city). */
  listingEvent: (q: Query, eventId: string) => Promise<{ event: PickedEvent; text: string } | null>;
  /** True when the used-photo ledger names the poster (CI-32); absent: not checked. */
  posterUsed?: (q: Query, url: string) => Promise<boolean>;
  /** Looks of the latest 2 other posts (AE-13). */
  recentLooks: (q: Query, postId: string) => Promise<string[]>;
  /** The Claude create for `design` (live: the Anthropic SDK). */
  claude: () => Promise<ClaudeCreate>;
  price: PriceFn;
  /** A short-lived https URL for a stored slide JPEG. */
  sign: (path: string) => Promise<string>;
  unschedule: (q: Query, postId: string) => Promise<{ ok: boolean; note: string }>;
};

// ── the guide (static, cached in the system prompt; how the type is made, as principles) ─────────────────────

const GUIDE = {
  steps: `An AI Events post is one city's ranked carousel for one week, made with no model: the week's events are ranked (pins, partners, then score), the top ten form the city's list, and code builds every word from the picks. Slides in order: the cover (how many AI networking events the city has this week, "Ranked.", the week and the calendar call to action), three or four rank spotlights from #2 down to the last ranked event, the tease that holds #1 back for the website, and the closing slide for the free calendar. Each rank slide shows the event's day and time, title, host and venue from its listing, its icon chosen from the event's format, and the organizer's poster when it has one. The Instagram caption is built by code from the count, the city, what is true of #1 (selling out, free or big) and its day, the link line and 4 to 6 hashtags; a hand-edited caption is locked and kept when the slides change. The look (spotlight, glass, daylight, orb) is drawn for the whole post and is not repeated within two posts. Slides are drawn in a headless browser at 1080x1350 and stored as JPEGs; a changed slide is drawn again to a new file.`,
  design: `Helios design system for AI Events: orange (#FF5E1A) and green (#138510) are the only accents, on the look's own ground (spotlight: a lit stage from above on black; glass: obsidian with frosted panes and the mark low with a halo; daylight: editorial white with dark tiles and an orange glowing call to action; orb: a massive headline with the mark large on the right). Headlines are Pragmatica Extended bold with tight tracking; body text is Roboto. Rank slides set the event large with an outlined rank numeral (ghost: one huge numeral behind the poster; panorama: each numeral straddles the seam into the next slide); layouts are poster (the poster over the text), ambient (the poster on its own blurred light) or type (no poster). Posters are always shown whole. The Helios mark appears only on the closing slide, with clear space around it. No emoji, no exclamation marks, no clip art; icons are Lucide line icons.`,
  rules: `House rules (an edit may set them aside on this post; the review screen notes it): copy limits (title 80, host 36, place 36 characters), no emoji or exclamation marks, rank order follows the ranking, posters shown whole and not reused within 20 days, the look not repeated within two posts, #1 never named in the caption or on a slide, 4 to 6 hashtags. Never bends: an event's day, time, title, host and venue come only from that event's listing; a correction must use the listing's own words. The cover's count and week and any number in the caption come from the post's data.`,
  fields: `Paths: post/look (the whole post's look). slides/<id>/<field> per slide, where <id> is the slide's stable id (s1, s2, …; it stays with the slide when slides move). Cover: lead, lit, week, cta. Rank: rank (read-only: it ties the slide to its event; reorder with arrange move), when, title, host (stored with "Hosted by "), place, icon, image (the poster URL; empty for none), photo_credit (the credit of a found or made poster; the caption's Photos line prints it), layout (poster, ambient, type), treat (ghost, panorama, none). Tease: lead, lit, rank, label, cta. Closing: eyebrow, lead, lit, site, line, cta, handle. Every slide: alt_text, custom_html (a custom design that replaces the template for that slide; empty removes it). caption/text (the whole caption; editing it locks it), caption/hashtags, caption/locked (false rebuilds the caption from the picks). swap_item on a rank slide brings in another event from the week's ranked pool only (browse pool items lists them; a new link can't be used); arrange add with kind rank adds the next pool event, kind tease, cta or cover adds that fixed slide, kind custom adds a blank slide for design.`,
};

const DESIGN_SYSTEM = `AI Events design system.\n${GUIDE.design}`;

// ── the adapter ────────────────────────────────────────────────────────────

type RankSlide = Extract<AeSlide, { role: 'rank' }>;

/** The swap refusal's pointer: a swap picks only from this week's ranked pool, never a new link. */
const ONLY_POOL = "swap_item can only pick from this week's ranked events for this city (not a new link); browse with pool items lists them, with their ids and links.";

export function createAiEventsKit(deps: AiEventsKitDeps): RevisionKit {
  const read = async (q: Query, refs: ActionTarget) => readAePost(q, postIdOf(refs));

  /**
   * The row behind the post this message works on, read once per message: only its fixed facts (id, slug, city, week)
   * are used; the recipe the tools change is ctx.post.recipe (D25.1).
   */
  const rows = new WeakMap<KitCtx, Promise<AeRow | null>>();
  async function rowOf(ctx: KitCtx): Promise<AeRow> {
    let p = rows.get(ctx);
    if (!p) rows.set(ctx, (p = read(ctx.q, ctx.refs)));
    const row = await p;
    if (!row) throw new Error('This AI events post could not be found.');
    return row;
  }
  /** The row's fixed facts with the working recipe's picks (for the type's code builders and checks). */
  const withRecipe = (row: AeRow, r: AeRecipe): AeRow => ({ ...row, ...r });

  /** Writes a whole recipe in one guarded update (review posts only). Returns an error note, or null. */
  async function save(q: Query, row: AeRow, next: AeRecipe): Promise<string | null> {
    // The caption lock goes in the same guarded update as the post (S3): a refused save leaves it as it was.
    const lockChanged = next.captionLocked !== row.captionLocked;
    let saved: boolean;
    try {
      saved = await updatePostRender(q as unknown as HubQuery, row.id, row.renderVersion + 1, {
        runId: row.runId,
        eventIds: next.eventIds,
        cities: next.cities,
        render: next.render as unknown as RenderPost,
        caption: next.caption,
        slideObjects: next.slideObjects,
        ...(lockChanged ? { captionLocked: next.captionLocked } : {}),
      });
    } catch (e) {
      if (lockChanged && /caption_locked/.test(errText(e))) return `The caption lock could not be saved (${errText(e)}); db/revisions_kit_slides_b.sql adds its column.`;
      throw e;
    }
    if (!saved) return 'The post is no longer in review, so it was not changed.';
    if (next.look !== row.look) await q(`UPDATE ai_events.posts SET look = $2 WHERE id = $1::uuid AND status = 'review'`, [row.id, next.look]);
    return null;
  }

  const slideAt = (r: AeRecipe, id: string | null) => {
    const i = id ? r.render.slides.findIndex((s) => s.revId === id) : -1;
    return { i, slide: i >= 0 ? r.render.slides[i]! : null };
  };
  const touchedSlide = (s: AeSlideRow, what: Touched['what']): Touched => ({ element: s.revId!, what });
  const rankOf = (s: AeSlideRow) => (s.aiEvents?.role === 'rank' ? s.aiEvents.rank : null);
  const cityPicks = (next: AeRecipe, row: AeRow) => next.cities.find((c) => c.metro === row.metro) ?? next.cities[0];
  /** A slide field's patch entry. */
  const at = (id: string, field: string, value: unknown) => ({ path: `slides/${id}/${field}`, value });

  /** The week's ranked pool for the post's city, without the events already on the post. */
  async function poolOf(ctx: KitCtx, r: AeRecipe) {
    const row = await rowOf(ctx);
    if (!row.metro) throw new Error('This post has no city, so it has no ranked pool.');
    const shown = new Set(r.eventIds);
    return (await deps.poolEvents(ctx.q, row.weekKey, row.metro)).filter((p) => !shown.has(p.event.id));
  }

  /** Puts an event into rank `rank` of the recipe: the slide's pick, event_ids and the stored picks. */
  async function placeEvent(q: Query, row: AeRow, next: AeRecipe, slide: AeSlideRow, ev: PickedEvent, rank: number): Promise<string[]> {
    const notes: string[] = [];
    let image = ev.image ?? null;
    if (image && deps.posterUsed && (await deps.posterUsed(q, image).catch(() => false))) {
      notes.push('its poster was used in the last 20 days, so the slide is drawn without it');
      image = null;
    }
    const pick = eventRow({ ...ev, image });
    const a = slide.aiEvents as RankSlide;
    a.pick = pick;
    a.rank = rank;
    slide.altText = `#${rank} this week: ${[pick.when, pick.title, pick.host, pick.place].filter(Boolean).join(', ')}.`;
    while (next.eventIds.length < rank) next.eventIds.push('');
    next.eventIds[rank - 1] = ev.id;
    const c = cityPicks(next, row);
    if (c) {
      while (c.picks.length < rank) c.picks.push(ev);
      c.picks[rank - 1] = { ...ev, image };
    }
    return notes;
  }

  // ── the type's own engines (each returns a patch, or a whole change, through the toolbox) ──

  const engines: Engines<AeRecipe> = {
    /** No model: the words are rebuilt by the type's code (the listing for a rank slide, the builder for the rest). */
    async writer(ctx, { recipe: r, target }) {
      const row = withRecipe(await rowOf(ctx), r);
      const id = targetElement(target);
      if (id === 'caption') {
        const built = codeCaption(row);
        if (!built) return failed('The caption could not be built: the post has no picks.');
        const patch = rebuiltCaptionPatch(r, built);
        if (!patch) return ok('The caption already is the one the type\'s code builds from the picks.', []);
        return { patch, note: 'The caption was rebuilt by the type\'s code from the picks (for exact words, set caption/text).' };
      }
      const { slide } = slideAt(r, id);
      if (!slide?.aiEvents) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
      const a = slide.aiEvents;
      if (a.role === 'rank') {
        const eventId = eventIdOf(row, slide);
        const listing = eventId ? await deps.listingEvent(ctx.q, eventId) : null;
        if (!listing) return failed(`Slide ${id}'s event listing could not be read, so its words were not rebuilt.`);
        const fresh = eventRow({ ...listing.event, image: a.pick.image ?? null });
        const patch = (['when', 'title', 'host', 'place', 'icon'] as const).map((f) => at(id!, f, fresh[f] ?? ''));
        return { patch, note: 'The words were rebuilt from the event listing by the type\'s code (for exact words, use set).' };
      }
      if (a.role === 'cover' || a.role === 'tease' || a.role === 'cta') {
        const code = (() => { try { return codeCopy(row, a.role as 'cover' | 'tease' | 'cta'); } catch { return null; } })();
        if (!code) return failed('The post\'s city or week is unknown, so the fixed words could not be rebuilt.');
        return { patch: Object.entries(code).map(([k, v]) => at(id!, k, v)), note: 'The words were rebuilt by the type\'s code (for exact words, use set).' };
      }
      return failed(`Slide ${id} has no code-built words to rebuild; use set.`);
    },

    /** The event's other listing images, or the image the person gave (G1). */
    async photo(ctx, i) {
      const row = withRecipe(await rowOf(ctx), i.recipe);
      const id = targetElement(i.target);
      const { slide } = slideAt(i.recipe, id);
      if (!slide?.aiEvents || (slide.aiEvents.role !== 'rank' && slide.aiEvents.role !== 'city')) return notFound(`Slide ${id ?? '(none named)'} shows no event, so it has no poster to find.`);
      const a = slide.aiEvents;
      const given = givenUrl(i);
      if (given && 'error' in given) return bad(given.error);
      const setAside: SetAside[] = [];
      let url: string;
      let credit = '';
      if (given) {
        url = given.url;
        setAside.push({ rule: 'Rank slides show the event\'s own listing poster', where: `slide ${id}` });
      } else {
        const eventId = eventIdOf(row, slide);
        if (!eventId) return notFound(`I could not find which event slide ${id} shows.`);
        const used = new Set(i.recipe.render.slides.filter((s) => s !== slide).map((s) => (s.aiEvents as { pick?: { image?: string } } | undefined)?.pick?.image).filter(Boolean));
        const query = i.query?.trim();
        // Without search words, the event's other listing posters come first; with words, or when it has none, the
        // one photo route runs: the photo bank, then a targeted search of the open archives.
        const listed = query ? [] : [...new Set(await deps.imageCandidates(ctx.q, eventId))].filter((u) => u && u !== a.pick.image && !used.has(u));
        if (listed.length) url = listed[0]!;
        else {
          const title = (a as { title?: string }).title ?? '';
          const what = [title, (a as { place?: string }).place].filter(Boolean).join(', ') || String(slide.headline ?? '');
          const hit = await (deps.photoRoute ?? livePhotoRoute)({ what, ...(query ? { query } : {}), size: { width: 1080, height: 1350 }, exclude: new Set([a.pick.image ?? '', ...used].filter((u): u is string => !!u)) });
          if (!hit) return notFound(`No photo found for "${query || what.slice(0, 120)}" in the photo bank or the open archives, and the event has no other listing image; try other words.`);
          url = hit.url;
          credit = hit.credit;
          setAside.push({ rule: 'Rank slides show the event\'s own listing poster', where: `slide ${id}` });
        }
      }
      if (deps.posterUsed && (await deps.posterUsed(ctx.q, url).catch(() => false))) setAside.push({ rule: 'A poster is not reused within 20 days', where: `slide ${id}` });
      return { patch: [at(id!, 'image', url), at(id!, 'photo_credit', credit)], setAside };
    },

    /** An AI-made picture for a rank or city slide, only because the person asked for one. */
    async media(ctx, i, m) {
      if (i.kind !== 'image') return notFor('AI Events slides are stills; generate makes an image, not a clip.');
      const id = targetElement(i.target);
      const { slide } = slideAt(i.recipe, id);
      if (!slide?.aiEvents || (slide.aiEvents.role !== 'rank' && slide.aiEvents.role !== 'city')) return notFound(`Slide ${id ?? '(none named)'} shows no event, so it has no poster to make.`);
      const made = await makeImageFor(deps.makeImage ?? liveImageMaker, i.brief, `slide ${id}`, m);
      if (isResult(made)) return made;
      return { patch: [at(id!, 'image', made.image.url), at(id!, 'photo_credit', made.image.credit)], setAside: [...made.setAside, { rule: 'Rank slides show the event\'s own listing poster', where: `slide ${id}` }] };
    },

    /** One Claude call for a custom slide in the look's design system (D5, D6). */
    async designer(_ctx, { recipe: r, target, brief }, m: Metered) {
      const id = targetElement(target);
      const { slide } = slideAt(r, id);
      if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
      const a = slide.aiEvents as (AeSlide & { pick?: { image?: string } }) | undefined;
      const content = a ? Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'look')) : {};
      const poster = a?.pick?.image;
      const context = JSON.stringify({ look: r.look, slide: content, images: poster ? { '{{poster}}': 'the event poster (show it whole)' } : {} }, null, 2);
      const client = meteredClient(await deps.claude(), m, deps.price);
      const made = await designSlide(client, { designSystem: DESIGN_SYSTEM, slideContext: context, brief, ...(slide.customHtml ? { current: slide.customHtml } : {}) }, ['{{poster}}']);
      if (!made.ok) return failed(`The custom design could not be made: ${made.reason}.`, m.spent);
      return { patch: [at(id!, 'custom_html', made.html)] };
    },

    /** Another event from the week's ranked pool on a rank slide; the event ids and stored picks follow. */
    async remake(ctx, { recipe: next, target, url, item }) {
      const row = await rowOf(ctx);
      const id = targetElement(target);
      const { slide } = slideAt(next, id);
      if (!slide || slide.aiEvents?.role !== 'rank') return notFound(`Slide ${id ?? '(none named)'} is not a rank slide; only rank slides hold an event that can be swapped.`);
      const pool = await poolOf(ctx, next);
      const want = (item as { id?: string } | undefined)?.id;
      const u = url?.replace(/\/+$/, '').toLowerCase();
      const pick = want ? pool.find((p) => p.event.id === want) : u ? pool.find((p) => p.event.rsvpUrl.replace(/\/+$/, '').toLowerCase() === u) : undefined;
      if (!pick) return notFound(`No event in the week's pool matches that. ${ONLY_POOL}`);
      const rank = slide.aiEvents.rank;
      const notes = await placeEvent(ctx.q, row, next, slide, pick.event, rank);
      const setAside = pick.rank !== rank ? [{ rule: 'Rank slides follow the ranking', where: `slide ${id} (pool rank ${pick.rank} shown as #${rank})` }] : [];
      const change: Change<AeRecipe> = {
        next,
        summary: `Slide ${id} now shows "${pick.event.title}" from the week's pool${notes.length ? ` (${notes.join('; ')})` : ''}.`,
        touched: [touchedSlide(slide, 'words'), touchedSlide(slide, 'media')],
        setAside,
        factsChanged: true,
      };
      return { change };
    },
  };

  /** arrange: add (rank, tease, cta, cover, custom), remove, move, cover, duplicate; split and merge are not for this type. */
  async function arrange(ctx: KitCtx, next: AeRecipe, args: Parameters<NonNullable<TypeAdapter<AeRecipe>['arrange']>>[2]): Promise<Change<AeRecipe> | ToolResult> {
    const slides = next.render.slides;
    const objects = next.slideObjects;
    const id = targetElement(args.target);
    const { i, slide } = slideAt(next, id);
    const done = (summary: string, touched: Touched[], o: { factsChanged?: boolean } = {}): Change<AeRecipe> => ({ next, summary, touched, ...o });
    const moveTo = (from: number, to: number) => {
      const [s] = slides.splice(from, 1);
      const [o] = objects.splice(from, 1);
      slides.splice(to, 0, s!);
      objects.splice(to, 0, o ?? '');
    };
    const structure = slides.map((s) => touchedSlide(s, 'structure'));
    if (args.op === 'split' || args.op === 'merge') return notForThisType('AI Events slides each show one fixed thing (an event, the cover, the tease, the closing); add, remove or move slides instead.');
    if (args.op === 'add') {
      const row = withRecipe(await rowOf(ctx), next);
      const kind = (args.kind ?? 'custom').toLowerCase();
      const pos = args.to ? Math.max(0, Math.min(slides.length, args.to - 1)) : i >= 0 ? i + 1 : slides.length;
      const look = (isLook(next.look) ? next.look : 'spotlight') as AeSlide['look'];
      const ids = slides.map((s) => s.revId!);
      let added: AeSlideRow;
      const notes: string[] = [];
      if (kind === 'rank') {
        if (!row.metro) return failed('This post has no city, so it has no ranked pool to add from.');
        const pick = (await poolOf(ctx, next))[0];
        if (!pick) return notFound("Every event in the week's pool is already on the post.");
        const rank = Math.max(1, ...slides.map((s) => rankOf(s) ?? 0), next.eventIds.length) + 1;
        const layout = (slides.find((s) => s.aiEvents?.role === 'rank')?.aiEvents as { layout?: string } | undefined)?.layout ?? 'poster';
        added = { position: pos, layoutVariant: `ae_${look}_rank`, altText: '', aiEvents: { look, role: 'rank', rank, pick: eventRow(pick.event), layout: layout as never, treat: ['panorama'] }, revId: freshId(ids) };
        notes.push(...(await placeEvent(ctx.q, row, next, added, pick.event, rank)));
      } else if (kind === 'tease' || kind === 'cta' || kind === 'cover') {
        const copy = slides.find((s) => s.aiEvents?.role === kind);
        let data: AeSlide | null = copy ? clone(copy.aiEvents!) : null;
        if (!data) {
          const code = (() => { try { return codeCopy(row, kind); } catch { return null; } })();
          if (!code) return failed(`There is no ${kind} slide to copy and the post's city is unknown.`);
          if (kind === 'cover') data = { look, role: 'cover', cta: 'Free AI Events Calendar · Link in bio', cities: [], ...code } as AeSlide;
          else if (kind === 'tease') data = { look, role: 'tease', ...code } as AeSlide;
          else data = { look, role: 'cta', eyebrow: 'FREE TOOL', lead: 'Free AI events', lit: 'calendar', site: 'heliosgroup.ai', cta: 'Link in bio', handle: '@heliosgroup.ai', ...code } as AeSlide;
        }
        added = { position: pos, layoutVariant: `ae_${look}_${kind}`, altText: copy?.altText ?? '', aiEvents: data, revId: freshId(ids) };
      } else if (kind === 'custom') {
        added = { position: pos, layoutVariant: `ae_${look}_cta`, altText: '', aiEvents: { look, role: 'cta', eyebrow: '', lead: '', lit: '', site: '', line: '', cta: '', handle: '' }, customHtml: '<div></div>', revId: freshId(ids) };
        notes.push('it is blank until design fills it');
      } else return bad('kind must be rank, tease, cta, cover or custom.');
      slides.splice(pos, 0, added);
      objects.splice(pos, 0, '');
      return done(`Added a ${kind} slide at position ${pos + 1}${notes.length ? ` (${notes.join('; ')})` : ''}.`, [...structure, touchedSlide(added, 'structure')], { factsChanged: kind === 'rank' });
    }
    if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
    if (args.op === 'remove') {
      if (slides.length <= 2) return failed('A carousel needs at least 2 slides.');
      slides.splice(i, 1);
      objects.splice(i, 1);
      return done(`Removed slide ${id}.`, structure.filter((t) => t.element !== id));
    }
    if (args.op === 'move') {
      if (!args.to) return bad('move needs `to` (the 1-based position).');
      moveTo(i, Math.max(0, Math.min(slides.length - 1, args.to - 1)));
      return done(`Moved slide ${id} to position ${args.to}.`, structure);
    }
    if (args.op === 'cover') {
      moveTo(i, 0);
      return done(`Slide ${id} is now the first slide.`, structure);
    }
    // duplicate (the toolbox has already refused any other op)
    const copy = clone(slide);
    copy.revId = freshId(slides.map((s) => s.revId!));
    slides.splice(i + 1, 0, copy);
    objects.splice(i + 1, 0, '');
    return done(`Duplicated slide ${id} as ${copy.revId}.`, [...structure, touchedSlide(copy, 'structure')]);
  }

  async function snapshot(q: Query, refs: ActionTarget): Promise<Snapshot> {
    const row = await read(q, refs);
    if (!row) throw new Error('The AI events post is gone.');
    return { recipe: clone(recipeOf(row)), files: [...row.slideObjects] };
  }

  const targetIds = (targets?: Target[]) => (targets?.length ? new Set(targets.map((t) => targetElement(t)).filter((x): x is string => !!x)) : null);

  const adapter: TypeAdapter<AeRecipe> = {
    vertical: 'ai_events',
    label: 'AI events',
    stageTags: AI_EVENTS_KIT_STAGE_TAGS,
    guide: GUIDE,
    notFor: {
      time: 'AI Events slides are stills; there is no timeline.',
      voice: 'AI Events has no voice.',
      score: 'AI Events has no music or sound.',
      browse: 'AI Events slides are stills with no music, sound effects or voice.',
    },
    // A swap can only bring in an event already in the week's ranked pool (remake places pool events only), so a new
    // link can never work: no "ask for a link" in the refusals.
    rules: { browseLimit: 10, browseMax: 40, itemUnit: 'event', itemsTakeLinks: false },

    async load(q, refs) {
      const row = await read(q, refs);
      if (!row) return null;
      return { status: await statusOf(q, row), recipe: recipeOf(row), files: [...row.slideObjects] };
    },

    async write(ctx, next, prev) {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return 'This AI events post could not be found.';
      if (row.status !== 'review') return `This post is ${row.status}, so it cannot be changed here.`;
      const stale = staleNote(recipeOf(row), prev);
      if (stale) return stale;
      return save(ctx.q, row, next);
    },

    elements: elementsOf,

    resolveTarget(r, t) {
      const id = targetElement(t);
      if (!id) return null;
      if (id !== 'post' && id !== 'caption' && !slideAt(r, id).slide) return null;
      return { element: id, ...(t.path ? { path: t.path } : {}) };
    },

    guard(ctx) {
      const st = ctx.post.status;
      return st === 'published' || st === 'rejected' || st === 'preview' ? `This post is ${st}, so it cannot be changed here.` : null;
    },

    /** Positions, layout variants and the panorama numerals follow the order; a look change redraws every slide. */
    afterChange(_ctx, next, prev) {
      next.render = normalize(next.render, next.look);
      if (next.look !== prev.look) return next.render.slides.map((s) => touchedSlide(s, 'look'));
    },

    caption: captionDef<AeRecipe>(async (ctx, r) => codeCaption(withRecipe(await rowOf(ctx), r)) ?? r.caption),

    engines,
    arrange,

    pools: {
      /** The pool pick, with a refusal that says the swap only picks from this week's ranked events and how to see them. */
      async pickItem(ctx, _r, _target, a) {
        const list = await adapter.pools!.items!(ctx, undefined, 50);
        const pick = pickItem(list, { topic: a.topic, url: a.url }, { unit: 'event', links: false });
        return 'item' in pick ? { item: pick.item } : notFound(`${pick.none} ${ONLY_POOL}`);
      },
      async items(ctx, query, limit) {
        const hay = query ?? '';
        return (await poolOf(ctx, ctx.post.recipe as AeRecipe))
          .filter((p) => !hay || p.event.title.toLowerCase().includes(hay))
          .slice(0, limit)
          .map((p) => ({ id: p.event.id, poolRank: p.rank, title: p.event.title, when: eventRow(p.event).when, host: p.event.organizer, poster: p.event.image ?? null, url: p.event.rsvpUrl }));
      },
      async photos(ctx, query, limit) {
        const r = ctx.post.recipe as AeRecipe;
        const row = withRecipe(await rowOf(ctx), r);
        const out: Array<{ slide: string; url: string }> = [];
        for (const s of r.render.slides) {
          if (query && s.revId !== query) continue;
          const id = eventIdOf(row, s);
          if (!id) continue;
          for (const url of await (deps.storedCovers?.(ctx.q, id) ?? Promise.resolve<string[]>([])).catch(() => [])) out.push({ slide: s.revId!, url });
        }
        return out.slice(0, limit);
      },
    },

    // Cost first (CONTRACT.md): the designer is the only paid engine; the code writer, finder and remake are $0.
    estimates: { design: () => DESIGN_ESTIMATE_USD, find: () => 0, generate: () => MADE_IMAGE_USD },

    snapshot,

    async restore(q, refs, snap) {
      const row = await read(q, refs);
      if (!row) throw new Error('The AI events post is gone.');
      const want = clone(snap.recipe as AeRecipe);
      if (same(want, recipeOf(row))) return;
      const err = await save(q, row, want);
      if (err) throw new Error(err);
    },

    async factCheck(ctx, targets): Promise<CheckResult> {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return { hard: ['The post could not be read, so its facts could not be checked.'], soft: [] };
      const ids = targetIds(targets);
      const slides = row.render.slides.filter((s) => !ids || ids.has(s.revId!) || ids.has('post'));
      const lookup: ListingLookup = (eventId) => deps.listingEvent(ctx.q, eventId);
      const hard: string[] = [];
      const listingNumbers: string[] = [];
      for (const s of row.render.slides) {
        const a = s.aiEvents;
        if (!a || (a.role !== 'rank' && a.role !== 'city')) continue;
        const eventId = eventIdOf(row, s);
        const listing = eventId ? await lookup(eventId) : null;
        if (listing) listingNumbers.push(...numbersIn(listing.text));
        if (!slides.includes(s)) continue;
        if (!listing) {
          hard.push(`slide ${s.position + 1}: its event listing could not be read, so its facts could not be checked`);
          continue;
        }
        hard.push(...pickProblems(`slide ${s.position + 1}`, a.pick, listing));
      }
      hard.push(...postFactProblems(row, slides, !ids || ids.has('caption'), listingNumbers));
      return { hard, soft: [] };
    },

    async typeChecks(ctx) {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return { hard: ['The post could not be read.'], soft: [] };
      return typeProblems(row, await deps.recentLooks(ctx.q, row.id).catch(() => []));
    },

    async render(ctx, touched): Promise<RenderOut> {
      const row = await read(ctx.q, ctx.refs);
      if (!row) throw new Error('This AI events post could not be found.');
      const all = touched.some((t) => t.element === 'post' || t.what === 'structure');
      const ids = new Set(touched.map((t) => t.element));
      const next = clone(recipeOf(row));
      next.render = normalize(next.render, next.look);
      const version = row.renderVersion + 1;
      const redrawn: number[] = [];
      for (const [i, s] of next.render.slides.entries()) {
        if (!(all || ids.has(s.revId!) || !next.slideObjects[i])) continue;
        const slug = `${row.slug}/s${String(i + 1).padStart(2, '0')}-v${version}`;
        try {
          if (s.customHtml) {
            const poster = (s.aiEvents as { pick?: { image?: string } } | undefined)?.pick?.image ?? '';
            next.slideObjects[i] = await deps.renderCustom(slug, await designDocument(s.customHtml, { '{{poster}}': poster }));
          } else {
            const out = await deps.renderSlide(slug, { ...(next.render as unknown as RenderPost), slides: [{ ...s, position: 0 }] });
            if (!out[0]) throw new Error('no image came back');
            next.slideObjects[i] = out[0];
          }
        } catch (e) {
          throw new Error(`Slide ${i + 1} could not be drawn, so the post keeps its earlier images (${errText(e)}).`);
        }
        redrawn.push(i);
      }
      // G3: the caption follows the picks unless a hand edit locked it (G2).
      if (!next.captionLocked) next.caption = codeCaption(row) ?? next.caption;
      if (!same(next, recipeOf(row))) {
        const err = await save(ctx.q, row, next);
        if (err) throw new Error(err);
      }
      const images = await Promise.all(redrawn.map((i) => deps.sign(next.slideObjects[i]!)));
      return { files: [...next.slideObjects], images };
    },

    async view(ctx, target) {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return [];
      const id = targetElement(target);
      const picked = row.render.slides.map((s, i) => ({ s, i })).filter(({ s }) => !id || s.revId === id);
      return Promise.all(picked.filter(({ i }) => row.slideObjects[i]).map(({ i }) => deps.sign(row.slideObjects[i]!)));
    },

    unschedule: (q, refs) => deps.unschedule(q, postIdOf(refs)),
  };

  // A slide's HTML keeps the poster as {{poster}}; the render swaps it back (designDocument).
  const store = slideHtmlStore<AeRecipe>({
    adapter,
    slides: (r) => r.render.slides as unknown as Array<Record<string, unknown>>,
    renderPost: (r) => r.render,
    // Drawn as render draws one slide: alone, at position 0.
    slideHtml: async (post, i) => {
      const p = post as { slides: AeSlideRow[] };
      return (await import('@/lib/social/render/fit-check')).oneSlideHtml({ ...p, slides: [{ ...p.slides[i]!, position: 0 }] }, 0);
    },
    key: 'customHtml',
    elementOfSlide: (r, n) => r.render.slides[n - 1]!.revId!,
    placeholders: { poster: (post, i) => (post as { slides: AeSlideRow[] }).slides[i]?.aiEvents && ((post as { slides: AeSlideRow[] }).slides[i]!.aiEvents as { pick?: { image?: string } }).pick?.image || null },
    // The poster and the alt text stay open; custom_html only to clear it (null hands the slide back to the template); new HTML goes through edit_html.
    open: (p, v) => /^slides\/[^/]+\/(alt_text|image)$/.test(p) || (/^slides\/[^/]+\/custom_html$/.test(p) && (v === null || v === '')),
  });
  const designer: HtmlDesigner = async (input, m) => {
    const client = meteredClient(await deps.claude(), m, deps.price);
    const around = store.slideContext(input.ctx.post, input.element);
    const slide = around?.slide as (AeSlideRow & { aiEvents?: Record<string, unknown> }) | undefined;
    const content = slide?.aiEvents ? Object.fromEntries(Object.entries(slide.aiEvents).filter(([k]) => k !== 'look')) : {};
    const context = JSON.stringify({ look: (input.ctx.post.recipe as AeRecipe).look, slide: content, images: Object.fromEntries(input.placeholders.map((p) => [p, 'the event poster (show it whole)'])) }, null, 2);
    const brief = input.current ? `Change the slide's current HTML as asked, keeping everything else: ${input.brief}` : input.brief;
    const made = await designSlide(client, { designSystem: input.designSystem, slideContext: context, brief, ...(input.current ? { current: input.current } : {}) }, input.placeholders);
    if (!made.ok) throw new Error(made.reason);
    return { html: made.html };
  };
  return withHtml(createKit(adapter), store, designer, DESIGN_SYSTEM, DESIGN_ESTIMATE_USD);
}

/** Live deps: every import is lazy, so importing the kit loads no renderer, storage, model or HTTP client. */
export const aiEventsKit: RevisionKit = createAiEventsKit({
  async renderSlide(slug, post) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).renderSlide(slug, post);
  },
  async renderCustom(slug, html) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).renderCustom(slug, html);
  },
  async imageCandidates(q, eventId) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).imageCandidates(q, eventId);
  },
  async storedCovers(q, eventId) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).storedCovers!(q, eventId);
  },
  async poolEvents(q, weekKey, metro) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).poolEvents(q, weekKey, metro);
  },
  async listingEvent(q, eventId) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).listingEvent(q, eventId);
  },
  async posterUsed(q, url) {
    const { liveAeDeps } = await import('./ai-events/live');
    return (await liveAeDeps()).posterUsed!(q, url);
  },
  async recentLooks(q, postId) {
    const { rows } = await q(`SELECT look FROM ai_events.posts WHERE status <> 'rejected' AND id::text <> $1 ORDER BY ny_date DESC, created_at DESC LIMIT 2`, [postId]);
    return rows.map((r) => String(r.look));
  },
  async claude() {
    const { newAnthropic } = await import('@/lib/anthropic-client');
    const client = newAnthropic();
    return (params) => client.messages.create(params) as never;
  },
  async price(res, model) {
    const { livePrice } = await import('./ai-events/common');
    return livePrice(res, model);
  },
  async sign(path) {
    const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
    return mediaBucket(SLIDE_BUCKET).sign(path, 600);
  },
  async unschedule(q, postId) {
    const { unscheduleAiEventsPost } = await import('@/lib/ai-events/schedule');
    return unscheduleAiEventsPost(q, postId);
  },
});
