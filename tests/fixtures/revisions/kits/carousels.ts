/**
 * Carousels fixture: one small carousel (cover, text slide, stat slide, follow slide) on PGlite, and stubs for every
 * live dependency of the kit (renderer, Editor, captioner, fact-checker, photo chain, design call, idea pool, run
 * queue). Lifted from tests/revisions-kit-carousels.test.ts, which imports it; also the all-types battery's harness.
 */
import { createCarouselsKit, type CarouselsKitDeps, type FactFlag, type FoundPhoto } from '@/lib/revisions/kits/carousels';
import type { Post as RenderPost, SlideCopy } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, editHtmlCases, type KitHarness } from './harness';

export const SLUG = 'post-2026-12-10-1';
export const OBJECTS = [1, 2, 3, 4].map((i) => `posts/${SLUG}/slide-0${i}.jpg`);
export const BLOCK = 'Photos: WIKIMEDIA COMMONS · CC BY-SA 4.0; OPENVERSE · CC0';

export function render(): RenderPost {
  const slides: SlideCopy[] = [
    { position: 0, layoutVariant: 'cover', headline: [{ text: 'Crusoe raises ', role: 'narrative' }, { text: '$3.9B', role: 'hook' }], altText: 'Crusoe raises $3.9B', photoUrl: 'https://img.test/cover.jpg', photoCredit: 'WIKIMEDIA COMMONS · CC BY-SA 4.0', photoKind: 'subject' },
    { position: 1, layoutVariant: 'text', headline: [{ text: 'The money goes to data centers', role: 'narrative' }], body: [{ text: 'Crusoe will build in ', role: 'narrative' }, { text: 'Texas', role: 'pivot' }, { text: ' first.', role: 'narrative' }], altText: 'The money goes to data centers', photoUrl: 'https://img.test/scene.jpg', photoCredit: 'OPENVERSE · CC0', photoKind: 'scene', photoPlacement: 'below' },
    { position: 2, layoutVariant: 'stat', title: [{ text: '$3.9B', role: 'hook' }], numberNote: 'raised', headline: [{ text: 'The biggest round this year', role: 'narrative' }], altText: 'The biggest round this year', canvas: 'green' },
    { position: 3, layoutVariant: 'follow', altText: 'Follow Helios', storySpecificLine: 'Follow Helios for more AI funding news like this.' },
  ];
  return { format: 'carousel', storyType: 'tech', source: 'TechCrunch', sourceUrl: 'https://example.com/a', publishedAt: '2026-12-10', issueNumber: 0, slides, caption: 'Crusoe raised $3.9B.', attributionBlock: BLOCK } as RenderPost;
}

export const DRAFT = {
  cover_options: [{ text: 'Crusoe raises $3.9B', facts: ['F1'] }, { text: 'Crusoe lands a $3.9B round', facts: ['F1'] }],
  chosen_cover: 1,
  follow_topic: 'AI funding news',
  slides: [
    { type: 'story', headline: { text: 'The money goes to data centers', facts: ['F2'] }, body: { text: 'Crusoe will build in Texas first.', facts: ['F2'] } },
    { type: 'stat', headline: { text: 'The biggest round this year', facts: ['F1'] }, body: null },
  ],
};
export const BRIEF = {
  the_news: { text: 'Crusoe raised $3.9B to build data centers, starting in Texas.' },
  numbers: [{ value: '$3.9B' }],
  quotes: [{ text: 'We are building the cleanest compute on earth' }],
  article_photos: [{ url: 'https://img.test/article-2.jpg', credit: 'Crusoe', caption: 'A Crusoe site in Texas' }],
};

export async function seed(status = 'review') {
  const { pg, q } = await openKitDb();
  const r = render();
  const { rows } = await q(
    `INSERT INTO social.posts (slug, story_id, title, status, brief, draft, render, caption, origin, slide_objects)
     VALUES ($1, 'story-1', 'Crusoe raises $3.9B', $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, 'pipeline', $7::jsonb) RETURNING id::text AS id`,
    [SLUG, status, JSON.stringify(BRIEF), JSON.stringify(DRAFT), JSON.stringify(r), r.caption, JSON.stringify(OBJECTS)],
  );
  return { pg, q, id: rows[0]!.id as string };
}

export type Calls = { rendered: Array<{ slide: number; key: string }>; html: string[]; finds: Array<{ slide: number; exclude: string[]; hint?: string }>; routes: Array<{ what: string; query?: string; exclude: string[] }>; made: string[]; rewrites: Array<{ slide: number; instruction: string }>; runs: string[]; factChecks: unknown[] };

export function stubs(o: { photo?: FoundPhoto | null; flags?: FactFlag[]; renderProblems?: string[]; unschedule?: CarouselsKitDeps['unschedule'] } = {}) {
  const calls: Calls = { rendered: [], html: [], finds: [], routes: [], made: [], rewrites: [], runs: [], factChecks: [] };
  const deps: CarouselsKitDeps = {
    async renderSlides({ slides }) {
      calls.rendered.push(...slides);
      return slides.map((s) => ({ slide: s.slide, file: s.key, fitProblems: [], renderProblems: o.renderProblems ?? [], png: null }));
    },
    async renderHtml(html, key) {
      calls.html.push(key);
      return { file: key, png: null, problems: [] };
    },
    imageUrl: async (key) => `https://signed.test/${key}`,
    async factCheck(input, m) {
      m.spend(0.01);
      calls.factChecks.push(input.draft);
      return { ok: true, flags: o.flags ?? [], mainClaimFalse: false };
    },
    // The one photo route (bank, then a targeted archive search): revisions' find calls it, never findPhoto.
    async photoRoute(input) {
      calls.routes.push({ what: input.what, ...(input.query ? { query: input.query } : {}), exclude: [...(input.exclude ?? [])] });
      const p = o.photo === undefined ? { url: 'https://img.test/new.jpg', credit: 'OPENVERSE · CC0' } : o.photo;
      return p ? { url: p.url, credit: p.credit, source: 'commons' as const, width: 1600, height: 1000 } : null;
    },
    async makeImage(input, m) {
      m.spend(0.07);
      calls.made.push(input.brief);
      return { url: 'https://signed.test/made.png', credit: 'AI-generated image', model: 'stub' };
    },
    async findPhoto(input, m) {
      m.spend(0.02);
      calls.finds.push({ slide: input.slide, exclude: [...input.exclude], ...(input.hint ? { hint: input.hint } : {}) });
      return o.photo === undefined ? { url: 'https://img.test/new.jpg', credit: 'OPENVERSE · CC0', source: 'stock', width: 1600, height: 1000, qid: null, subject: null } : o.photo;
    },
    async rewrite(input, m) {
      m.spend(0.03);
      calls.rewrites.push({ slide: input.slide, instruction: input.instruction });
      return { headline: 'Data centers get the money', body: 'Texas comes first.' };
    },
    async rewriteCaption(_i, m) {
      m.spend(0.03);
      return { caption: 'Crusoe raised $3.9B for data centers.\n\nSource: TechCrunch' };
    },
    async design(input, m) {
      m.spend(0.04);
      return { html: `<div class="slide">${input.brief}</div>` };
    },
    ideas: async () => [
      { storyId: 'story-1', title: 'Crusoe raises $3.9B', url: null, score: 9, posted: true },
      { storyId: 'story-2', title: 'Nvidia ships a new chip', url: 'https://n.test', score: 8, posted: false },
      { storyId: 'story-3', title: 'Meta opens a lab in Paris', url: 'https://m.test', score: 7, posted: false },
    ],
    addSeed: async (_q, url) => ({ storyId: 'seed-1', title: `Seed for ${url}` }),
    async startRun(_q, storyId) {
      calls.runs.push(storyId);
      return 'run-1';
    },
    ledger: async () => ['https://img.test/recent.jpg'],
    unschedule: o.unschedule ?? (async () => ({ ok: true, note: 'unscheduled' })),
    newId: (() => {
      let n = 0;
      return () => `id${++n}`;
    })(),
  };
  return { deps, calls };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

const setPostStatus = (q: Query, id: string, s: string) => q(`UPDATE social.posts SET status = $2 WHERE id = $1::uuid`, [id, s]);

export const harness: KitHarness = {
  vertical: 'carousels',
  async setup() {
    const { pg, q, id } = await seed();
    const itemId = await contentItem(q, 'carousels', id, 'feed');
    // The live unschedule takes the post off the calendar and its approval back; the stub does the same on the spine.
    const { deps, calls } = stubs({
      unschedule: async (qq) => {
        await setSpineStatus(qq, itemId, 'carousels', 'review', 'morning');
        return { ok: true, note: 'unscheduled' };
      },
    });
    return {
      q,
      kit: createCarouselsKit(deps),
      refs: { postId: id },
      itemId,
      calls: calls as unknown as Record<string, unknown>,
      async setStatus(s) {
        if (s === 'approved' || s === 'scheduled') {
          await setPostStatus(q, id, 'review');
          return setSpineStatus(q, itemId, 'carousels', s, 'morning');
        }
        await setSpineStatus(q, itemId, 'carousels', 'review', 'morning');
        await setPostStatus(q, id, s);
      },
      remove: async () => void (await q(`DELETE FROM social.posts WHERE id = $1::uuid`, [id])),
      changeFilesOutside: async () =>
        void (await q(`UPDATE social.posts SET slide_objects = jsonb_set(slide_objects, '{0}', to_jsonb($2::text)) WHERE id = $1::uuid`, [id, `posts/${SLUG}/slide-01.pipeline.jpg`])),
      close: () => pg.close(),
    };
  },
  tools: {
    browse: {
      happy: { args: { pool: 'items' } },
      badTarget: { args: { pool: 'voices' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool; nothing is locked' },
    },
    set: {
      happy: { args: { path: 'slides/2/body', value: 'Crusoe will build in Texas and Norway.' } },
      badTarget: { args: { path: 'slides/9/headline', value: 'x' }, errors: ['not_found'] },
      missingField: { args: { path: 'slides/2/headline' }, errors: ['bad_args'] },
      lockedField: { na: 'no carousel field is locked (CarouselsKit has no `locked` field)' },
    },
    arrange: {
      happy: { args: { op: 'move', target: { element: 'slide-3' }, to: 2 } },
      badTarget: { args: { op: 'remove', target: { element: 'slide-9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'slide-2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no carousel slide is locked in place' },
    },
    write: {
      happy: { args: { target: { path: 'slides/2/headline' }, brief: 'punchier' } },
      badTarget: { args: { target: { element: 'slide-9' }, brief: 'punchier' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'slides/2/headline' } }, errors: ['bad_args'] },
      lockedField: { na: 'no carousel field is locked' },
    },
    find: {
      happy: { args: { target: { element: 'slide-2' }, query: 'a data center at night' } },
      badTarget: { args: { target: { element: 'slide-9' }, query: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { query: 'a data center' }, errors: ['bad_args', 'not_found'] },
      lockedField: { na: 'no carousel field is locked' },
    },
    design: {
      happy: { args: { target: { element: 'slide-3' }, brief: 'a big bar chart of the round' } },
      badTarget: { args: { target: { element: 'slide-9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'slide-3' } }, errors: ['bad_args'] },
      lockedField: { na: 'no carousel field is locked' },
    },
    swap_item: {
      happy: { args: { target: { element: 'post' }, topic: 'meta paris' }, unchanged: 'a carousel swap starts a pinned run that makes a NEW post; this one stays' },
      badTarget: { args: { target: { element: 'post' }, topic: 'zzzz qqqq nothing matches' }, errors: ['not_found', 'bad_args'] },
      missingField: { na: 'swap_item needs no topic or link: with neither it takes the best idea in the pool (toolbox/tools/swap_item.ts)' },
      lockedField: { na: 'no carousel field is locked' },
    },
    generate: {
      happy: { args: { target: { element: 'slide-2' }, kind: 'image', brief: 'a glowing scene' } },
      badTarget: { args: { target: { element: 'slide-9' }, kind: 'image', brief: 'x' }, errors: ['not_found', 'bad_args', 'failed'] },
      missingField: { args: { target: { element: 'slide-2' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'a made image sets the no-AI rule aside; nothing locks the photo' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'slides/2/body', values: ['Crusoe will build in Texas and then Norway.', 'Crusoe builds in Texas before anywhere else.'] },
  notes: {
    wording: { instruction: 'Slide 2 headline: say the money goes to data centers first', stageTag: 'editor', calls: [{ tool: 'set', input: { path: 'slides/2/headline', value: 'Data centers get the money first' } }] },
    visual: {
      instruction: 'Swap the slide 2 photo for a data center at night',
      stageTag: 'photo',
      calls: [{ tool: 'find', input: { target: { element: 'slide-2' }, query: 'a data center at night' } }],
      expect(_env, _row, now) {
        const slides = (now.recipe as { render: RenderPost }).render.slides;
        if (slides[1]!.photoUrl !== 'https://img.test/new.jpg') throw new Error(`slide 2 photo is ${slides[1]!.photoUrl}`);
      },
    },
    remake: {
      instruction: 'Make this about the Meta Paris lab instead',
      stageTag: 'selection',
      calls: [{ tool: 'swap_item', input: { target: { element: 'post' }, topic: 'meta paris' } }],
      expect(env) {
        const runs = (env.calls as unknown as Calls).runs;
        if (runs.join() !== 'story-3') throw new Error(`expected one pinned run for story-3, got ${JSON.stringify(runs)}`);
      },
    },
  },
  paid: { tool: 'write', input: { target: { path: 'slides/2/headline' }, brief: 'punchier' } },
  signBucket: 'social-slides', // lib/revisions/kits/carousels/design-live.ts signedSlideUrl
  sampleKey: `posts/${SLUG}/slide-02.jpg`,
  worker: 'social',
};
