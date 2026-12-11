/**
 * Live dependencies of the AI Events kit. Loaded only when a live tool runs (the kit imports this lazily), so tests
 * and the registry never load a renderer, storage or HTTP client. Reuses today's code: the one-slide render of
 * lib/revisions/descriptions/ai-events.ts (storeSlideJpegs with the fit check), the listing poster lookup
 * (lib/networking/covers), the ranking's event mapper (lib/ai-events/run.ts toPickedEvent) and the used-photo ledger.
 * No model is called here.
 */
import type { PickedEvent } from '@/lib/ai-events/types';
import type { Post as RenderPost } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import type { PoolEvent } from '../ai-events';
import { renderHtmlJpeg } from './common';

type Live = {
  renderSlide: (slug: string, post: RenderPost) => Promise<string[]>;
  renderCustom: (slug: string, html: string) => Promise<string>;
  imageCandidates: (q: Query, eventId: string) => Promise<string[]>;
  storedCovers?: (q: Query, eventId: string) => Promise<string[]>;
  poolEvents: (q: Query, weekKey: string, metro: string) => Promise<PoolEvent[]>;
  listingEvent: (q: Query, eventId: string) => Promise<{ event: PickedEvent; text: string } | null>;
  posterUsed: (q: Query, url: string) => Promise<boolean>;
};

let cached: Live | null = null;

async function eventsById(q: Query, ids: string[]) {
  const [{ mapEvent }, { toPickedEvent }] = await Promise.all([import('@/lib/networking/repository'), import('@/lib/ai-events/run')]);
  if (!ids.length) return new Map<string, { event: PickedEvent; text: string }>();
  const { rows } = await q(`SELECT e.* FROM networking.events e WHERE e.id::text = ANY($1::text[])`, [ids]);
  const { rows: listings } = await q(`SELECT event_id::text AS event_id, source, source_event_id, url FROM networking.event_listings WHERE event_id::text = ANY($1::text[])`, [ids]);
  const out = new Map<string, { event: PickedEvent; text: string }>();
  for (const row of rows) {
    const own = listings.filter((l) => l.event_id === String(row.id)).map((l) => ({ source: l.source, sourceEventId: l.source_event_id, url: l.url }));
    const stored = mapEvent(row as never, own);
    const event = toPickedEvent(stored);
    if (!event) continue;
    const text = [stored.title, stored.description, stored.organizerName, stored.hostName, stored.venueName, stored.city, ...(stored.sourceTags ?? [])].filter(Boolean).join('\n');
    out.set(stored.id, { event, text });
  }
  return out;
}

export async function liveAeDeps(): Promise<Live> {
  if (cached) return cached;
  const [{ checkRenderFit }, { storeSlideJpegs }, { mediaBucket }, { SLIDE_BUCKET }, { AI_EVENTS_SLIDE_PREFIX }] = await Promise.all([
    import('@/lib/social/render/fit-check'),
    import('@/lib/social/overnight/slides'),
    import('@/lib/media-bucket'),
    import('@/lib/social/overnight/config'),
    import('@/lib/ai-events/config'),
  ]);
  const bucket = mediaBucket(SLIDE_BUCKET);
  // The one-slide render and the image candidates are today's description's (descriptions/ai-events.ts liveDeps),
  // which it does not export; they are repeated here line for line rather than changing that file.
  cached = {
    renderSlide: (slug, post) =>
      storeSlideJpegs(slug, post, {
        prefix: AI_EVENTS_SLIDE_PREFIX,
        fitCheck: async (p, opts) => {
          const r = await checkRenderFit(p, opts);
          const problems = [...r.problems, ...r.violations.map((v) => `bounds: ${v.element} "${v.text}"`)];
          if (problems.length) throw new Error(`${problems.length} render problem(s): ${problems.slice(0, 3).join('; ')}`);
          return r;
        },
        upload: (p, b) => bucket.upload(p, b, 'image/jpeg'),
      }),
    async renderCustom(slug, html) {
      // A new folder per render version (the caller's slug carries it): a changed slide never reuses an old URL.
      const path = `${AI_EVENTS_SLIDE_PREFIX}/${slug}/slide-01.jpg`;
      await bucket.upload(path, await renderHtmlJpeg(html), 'image/jpeg');
      return path;
    },
    async storedCovers(q, eventId) {
      // The cover the event already carries: one query, no listing fetch (that is `find`'s job).
      const own = (await q(`SELECT signals->>'coverUrl' AS cover FROM networking.events WHERE id::text = $1`, [eventId])).rows[0]?.cover as string | undefined;
      const { safeHttpUrl } = await import('@/lib/networking/public-snapshot');
      const url = own ? safeHttpUrl(own) : null;
      return url ? [url] : [];
    },
    async imageCandidates(q, eventId) {
      const { resolveListingCover } = await import('@/lib/networking/covers');
      const urls: string[] = [];
      const own = (await q(`SELECT signals->>'coverUrl' AS cover FROM networking.events WHERE id::text = $1`, [eventId])).rows[0]?.cover as string | undefined;
      if (own) urls.push(own);
      const listings = (await q(`SELECT source, source_event_id, url FROM networking.event_listings WHERE event_id::text = $1`, [eventId])).rows;
      for (const l of listings) {
        try {
          const u = await resolveListingCover({ source: l.source, sourceEventId: l.source_event_id, url: l.url });
          if (u) urls.push(u);
        } catch {
          /* a listing that will not answer just has no candidate */
        }
      }
      const { safeHttpUrl } = await import('@/lib/networking/public-snapshot');
      return [...new Set(urls.map((u) => safeHttpUrl(u)).filter((u): u is string => !!u))];
    },
    async poolEvents(q, weekKey, metro) {
      const { rows } = await q(
        `SELECT event_id::text AS event_id, coalesce(pick_rank, rank) AS rank FROM ai_events.pool
          WHERE week_key = $1 AND metro = $2 AND excluded_by IS NULL AND coalesce(pick_rank, rank) IS NOT NULL
          ORDER BY coalesce(pick_rank, rank), event_id LIMIT 60`,
        [weekKey, metro],
      );
      const byId = await eventsById(q, rows.map((r) => String(r.event_id)));
      return rows.flatMap((r) => {
        const e = byId.get(String(r.event_id));
        return e ? [{ event: e.event, rank: Number(r.rank) }] : [];
      });
    },
    async listingEvent(q, eventId) {
      return (await eventsById(q, [eventId])).get(eventId) ?? null;
    },
    async posterUsed(q, url) {
      const [{ readUsedLedger }, { usedReason }] = await Promise.all([import('@/lib/photos/used'), import('@/lib/photos/used-guard')]);
      const ledger = await readUsedLedger(q as never, new Date());
      return !!(await usedReason(ledger, { url }, {}));
    },
  };
  return cached;
}
