/**
 * Live deps for the Carousels kit (kits/carousels.ts). Every service import is lazy, so importing the kit loads no
 * renderer, storage, model or Jev client. The type's own code runs behind each dep:
 *   render  the slide renderer (local Chromium) via the Last Few Days revision renderer, which draws the whole post and
 *           stores only the listed slides, each under its own NEW key (never overwriting a file)
 *   find    the old path's photo chain (descriptions/carousels-live.ts findPhoto: the shared finder, then today's search)
 *   write   the carousel Editor stage (lib/social/editor runEditor) with the person's request riding along
 *   caption the carousel captioner (lib/social/captioner runCaptioner) with the request riding along, then the
 *           mechanical Source line, as the pipeline joins them
 *   facts   the carousel Fact-checker (lib/social/factcheck runFactCheck)
 *   swap    a pinned run for the chosen story (lib/social/overnight/runs requestRun), the Regenerate path
 */
import type { CarouselsKitDeps, FactFlag } from '../carousels';

import { designSlideLive, renderHtmlSlideLive, signedSlideUrl, withInstruction } from './design-live';
import type { Metered } from './common';

async function meteredSonnet(m: Metered) {
  const [{ newAnthropic }, { liveMessagesCreate }, { meteredCreate }, { priceAnthropicMessages }] = await Promise.all([
    import('@/lib/anthropic-client'),
    import('@/lib/social/reporter/reporter'),
    import('@/lib/revisions/descriptions/carousels-live'),
    import('@/lib/anthropic-pricing'),
  ]);
  return meteredCreate(liveMessagesCreate(newAnthropic()), m, (res, params) =>
    Number(priceAnthropicMessages([res as never], { modelId: String((params as { model?: string }).model ?? '') }).costUsd));
}

export const liveCarouselsKitDeps: CarouselsKitDeps = {
  async renderSlides(input) {
    const { liveLastFewDaysDeps } = await import('@/lib/revisions/descriptions/last-few-days-live');
    return liveLastFewDaysDeps.renderSlides(input);
  },
  renderHtml: renderHtmlSlideLive,
  imageUrl: signedSlideUrl,

  async factCheck({ brief, draft }, m) {
    const [{ runFactCheck }, { fillDraft }] = await Promise.all([import('@/lib/social/factcheck/factcheck'), import('@/lib/social/writer/draft')]);
    type B = Parameters<typeof runFactCheck>[0];
    type D = Parameters<typeof fillDraft>[0];
    const r = await runFactCheck(brief as B, { submission: draft as D, filled: fillDraft(draft as D, brief as B) }, { create: await meteredSonnet(m) });
    if (m.stopped()) m.halt();
    if (!r.ok) return { ok: false, reason: r.detail || r.reason };
    const flags: FactFlag[] = r.flags.flags.map((f) => ({
      part: f.where.part,
      number: f.where.number,
      quoted: f.quoted_text,
      why: `"${f.quoted_text}" is not what the brief says${f.fix.kind === 'swap' && f.fix.replacement ? ` (the brief has "${f.fix.replacement}")` : ''}`,
    }));
    return { ok: true, flags, mainClaimFalse: r.flags.main_claim_false };
  },

  async findPhoto(input, m) {
    const { liveCarouselsDeps } = await import('@/lib/revisions/descriptions/carousels-live');
    return liveCarouselsDeps.findPhoto(input, m);
  },

  async rewrite({ brief, draft, slide, instruction }, m) {
    const [{ runEditor }, { fillDraft }] = await Promise.all([import('@/lib/social/editor/editor'), import('@/lib/social/writer/draft')]);
    type B = Parameters<typeof runEditor>[0];
    type D = Parameters<typeof runEditor>[1];
    const r = await runEditor(brief as B, draft as D, { create: withInstruction(await meteredSonnet(m), instruction) });
    if (m.stopped()) m.halt();
    if (!r.ok) return { error: r.detail || r.reason };
    const filled = fillDraft(r.draft, brief as B);
    if (slide === 1) return { headline: filled.cover };
    const s = filled.slides[slide - 2];
    if (!s) return { error: `the editor returned no slide ${slide}` };
    return { headline: s.headline.text, ...(s.body ? { body: s.body.text } : {}) };
  },

  async rewriteCaption({ brief, draft, instruction, seed }, m) {
    const [{ runCaptioner, joinCaption }, { fillDraft }, { buildSourceLine, withSourceLine, stripCaptionStrays }] = await Promise.all([
      import('@/lib/social/captioner/captioner'),
      import('@/lib/social/writer/draft'),
      import('@/lib/social/mechanical/checks'),
    ]);
    type B = Parameters<typeof runCaptioner>[0];
    type D = Parameters<typeof fillDraft>[0];
    const filled = fillDraft(draft as D, brief as B);
    const r = await runCaptioner(brief as B, { submission: draft as D, filled }, seed, { create: withInstruction(await meteredSonnet(m), instruction) });
    if (m.stopped()) m.halt();
    if (!r.ok) return { error: r.detail || r.reason };
    // The mechanical stage's F6 and F5, as the pipeline finishes a caption.
    return { caption: withSourceLine(stripCaptionStrays(joinCaption(r.value)), buildSourceLine(filled, brief as B)) };
  },

  design: designSlideLive,

  async ideas(q) {
    const { CAROUSEL_IDEAS_SQL } = await import('@/lib/social-hub/queries/carousels');
    const { rows } = await q(CAROUSEL_IDEAS_SQL);
    return (rows as Array<{ story_id: string; title: string; url: string | null; score: string | null; post_count: number; published: boolean; scheduled: boolean }>)
      .filter((r) => r.story_id)
      .map((r) => ({ storyId: r.story_id, title: r.title ?? '', url: r.url ?? null, score: Number(r.score ?? 0), posted: Number(r.post_count ?? 0) > 0 || Boolean(r.published) || Boolean(r.scheduled) }));
  },

  async addSeed(q, url) {
    const [{ addCarouselSeed }, { fetchBodyLive }, { createJevAsk }] = await Promise.all([
      import('@/lib/social/overnight/seeds'),
      import('@/lib/social/ingest/select/enrich'),
      import('@/lib/social/jev/client'),
    ]);
    const r = await addCarouselSeed(q, { url }, { fetchBody: fetchBodyLive, jev: createJevAsk() });
    return { storyId: r.id, title: r.title };
  },

  async recordedCosts(q) {
    // Medians of the most recent finished runs: the last 20 manual ones (a swap is one), and the stage costs of the last 50.
    const { rows } = await q(
      `WITH done AS (SELECT * FROM social.runs WHERE status = 'ok' AND total_usd > 0),
            r AS (SELECT * FROM done ORDER BY coalesce(finished_at, requested_at) DESC NULLS LAST LIMIT 50),
            m AS (SELECT * FROM done WHERE trigger = 'manual' ORDER BY coalesce(finished_at, requested_at) DESC NULLS LAST LIMIT 20),
            s AS (SELECT e.key, e.value::numeric AS usd FROM r, jsonb_each_text(coalesce(r.cost_by_stage, '{}'::jsonb)) e WHERE e.value ~ '^[0-9.]+$' AND e.value::numeric > 0)
       SELECT (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY total_usd) FROM m) AS swap,
              (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY usd) FROM s WHERE key = 'editor') AS write,
              (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY usd) FROM s WHERE key = 'captioner') AS caption,
              (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY usd) FROM s WHERE key = 'design') AS design,
              (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY usd) FROM s WHERE key = 'fact-checker') AS "factCheck"`,
    );
    const row = (rows[0] ?? {}) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const k of ['swap', 'write', 'caption', 'design', 'factCheck']) {
      const n = Number(row[k]);
      if (Number.isFinite(n) && n > 0) out[k] = Math.round(n * 100) / 100;
    }
    return out;
  },

  async startRun(q, storyId) {
    const [{ requestRun }, { DEFAULT_RUN_CAP_USD }] = await Promise.all([import('@/lib/social/overnight/runs'), import('@/lib/social/overnight/config')]);
    return requestRun(q, 'manual', { capUsd: DEFAULT_RUN_CAP_USD, hookPass: true, storyIds: [storyId] });
  },

  async ledger(q, now) {
    const { readUsedLedger } = await import('@/lib/photos/used');
    return (await readUsedLedger(q, now)).urls;
  },

  async unschedule(q, postId) {
    const { unschedulePost } = await import('@/lib/social/overnight/schedule');
    return unschedulePost(q, postId);
  },
};
