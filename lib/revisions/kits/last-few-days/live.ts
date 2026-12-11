/**
 * Live deps for the Last Few Days kit (kits/last-few-days.ts). Every service import is lazy. The run's own pieces
 * run behind each dep:
 *   render, article read, fact check, photo rung: the old revision path's live deps (descriptions/last-few-days-live.ts)
 *   write    the news writer (lib/news-writer writeStories('lfd')), with the person's request as its instruction
 *   caption  the caption writer (lib/lfd/caption-lines writeLfdCaptionLines) with the request riding along
 *   cover    the AI cover (lib/lfd/cover makeLfdAiCover: Jev direction, the cover prompt writer, fal image)
 *   pool     the newest run's lane heads (record.queues) resolved to their articles in intake.items, then open seeds
 */
import type { LfdKitDeps } from '../last-few-days';
import { designSlideLive, renderHtmlSlideLive, signedSlideUrl, withInstruction } from '../carousels/design-live';
import type { Metered } from '../carousels/common';

async function meteredWriter(m: Metered) {
  return (await import('@/lib/revisions/descriptions/carousels-live')).meteredNewsCreate(m);
}

const old = async () => (await import('@/lib/revisions/descriptions/last-few-days-live')).liveLastFewDaysDeps;

export const liveLfdKitDeps: LfdKitDeps = {
  renderSlides: async (input) => (await old()).renderSlides(input),
  renderHtml: renderHtmlSlideLive,
  imageUrl: async (key) => (key.startsWith('storage:') ? signedSlideUrl(key.slice('storage:'.length)) : /^https?:/.test(key) ? key : signedSlideUrl(key)),
  sourceText: async (s) => (await old()).sourceText(s),
  factCheck: async (copy, source, m) => (await old()).factCheck(copy, source, m),
  findPhoto: async (input, m) => (await old()).findPhoto(input, m),

  async rewrite({ pick, source, instruction }, m) {
    const [{ writeStories }, { copyOf, WRITER_SOURCE_CHARS }] = await Promise.all([import('@/lib/news-writer'), import('@/lib/lfd/run')]);
    const res = await writeStories('lfd', [{ key: 's1', headline: '', text: source.slice(0, WRITER_SOURCE_CHARS) }], { s1: '' }, { create: await meteredWriter(m) }, instruction ? { instruction } : {});
    if (m.stopped()) m.halt();
    const w = res.written.find((x) => x.key === 's1');
    return w ? copyOf(pick.key, w) : { dropped: res.dropped[0]?.reason ?? 'the writer wrote no story' };
  },

  async captionLines({ stories, instruction }, m) {
    const [{ writeLfdCaptionLines }, { readyFromSaved }] = await Promise.all([import('@/lib/lfd/caption-lines'), import('@/lib/memes/lfd-sim/post')]);
    const create = withInstruction(await meteredWriter(m), instruction);
    const r = await writeLfdCaptionLines(stories.map(readyFromSaved), create as never);
    if (m.stopped()) m.halt();
    return r.lines ? { lines: r.lines } : { error: r.reason ?? 'the caption writer returned nothing usable' };
  },

  async aiCover({ stories, photos, objectPath, brief }, m) {
    const [{ makeLfdAiCover }, { createJevAsk, jevCostUsd }, { meteredJev }, { mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([
      import('@/lib/lfd/cover'),
      import('@/lib/social/jev/client'),
      import('@/lib/revisions/descriptions/carousels-live'),
      import('@/lib/media-bucket'),
      import('@/lib/social/overnight/config'),
    ]);
    const bucket = mediaBucket(SLIDE_BUCKET);
    const falKey = process.env.FAL_API_KEY?.trim();
    const refs = await Promise.all(photos.map(async (p) => ({ ...p, url: p.url.startsWith('storage:') ? await bucket.sign(p.url.slice('storage:'.length), 900) : p.url })));
    const create = withInstruction(await meteredWriter(m), `A person reviewing this post asked for this cover: "${brief.trim()}". Write the image prompt for that.`);
    const r = await makeLfdAiCover(
      {
        jev: meteredJev(createJevAsk(), m, jevCostUsd),
        create: create as never,
        fal: falKey ? { apiKey: falKey, fetch: (input, init) => fetch(input, init) } : null,
        fetch: (input, init) => fetch(input, init),
        upload: (path, body, type) => bucket.upload(path, body, type ?? 'image/jpeg'),
        remainingUsd: () => 100,
      },
      { stories, photos: refs, prevHook: null, storyCount: stories.length, objectPath },
    );
    // The writer and Jev were charged as they ran; fal bills the image once queued.
    if (r.imageUsd > 0) m.spend(r.imageUsd);
    return r.image ? { object: r.image.object } : { error: r.fallback ?? 'no image came back' };
  },

  design: designSlideLive,

  async pool(q) {
    const out: Array<{ key: string; headline: string; url: string; outlet: string; body: string }> = [];
    const run = (await q(`SELECT record FROM lfd.runs WHERE status IN ('ok', 'partial') ORDER BY finished_at DESC NULLS LAST LIMIT 1`)).rows[0]?.record as
      | { queues?: Record<string, Array<{ key: string; headline: string }>> }
      | undefined;
    const heads = Object.values(run?.queues ?? {}).flat();
    // One query for every headline (intake.items is ~15k rows and not indexed on headline): newest sighting of each.
    const hits = new Map<string, { url: string; source_name: string; body: string }>();
    if (heads.length) {
      const { rows } = await q(
        `SELECT DISTINCT ON (headline) headline, url, source_name, body FROM intake.items WHERE headline = ANY($1::text[]) ORDER BY headline, last_seen_at DESC`,
        [[...new Set(heads.map((h) => h.headline))]],
      ).catch(() => ({ rows: [] as Array<Record<string, unknown>> }));
      for (const r of rows as Array<{ headline: string; url: string; source_name: string; body: string }>) hits.set(r.headline, r);
    }
    for (const h of heads) {
      const hit = hits.get(h.headline);
      if (hit?.url) out.push({ key: h.key, headline: h.headline, url: hit.url, outlet: hit.source_name, body: hit.body ?? '' });
    }
    const { readOpenSeeds } = await import('@/lib/lfd/seeds');
    for (const s of await readOpenSeeds(q as never, new Date()).catch(() => [])) out.push({ key: s.key, headline: s.headline, url: s.url, outlet: s.outlet, body: s.body });
    return out;
  },

  async readLink(url) {
    const [{ fetchBodyLive }, { storyKey }] = await Promise.all([import('@/lib/social/ingest/select/enrich'), import('@/lib/stories/sources/reels')]);
    const body = await fetchBodyLive(url).catch(() => null);
    if (!body || body.trim().length < 500) return null;
    const headline = (body.split('\n').map((l) => l.trim()).find((l) => l.length > 15) ?? url).slice(0, 140);
    return { key: storyKey(url), headline, outlet: new URL(url).hostname.replace(/^www\./, ''), body };
  },

  async ledger(q, now) {
    const { readUsedLedger } = await import('@/lib/photos/used');
    return readUsedLedger(q, now);
  },

  unschedule: async (q, postId) => (await old()).unschedule(q, postId),
};
