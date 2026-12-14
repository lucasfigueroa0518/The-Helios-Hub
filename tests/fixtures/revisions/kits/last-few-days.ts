/**
 * Last Few Days fixture: one small post (three stories) on PGlite with db/revisions_kit_slides_a.sql, and stubs for
 * every live dependency of the kit (renderer, article read, fact check, news writer, caption writer, photo rung, AI
 * cover, design call, story pool). Lifted from tests/revisions-kit-last-few-days.test.ts, which imports it; also the
 * all-types battery's harness.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { buildPost, composeCaption, creditsFor } from '@/lib/lfd/post';
import type { StoryCopy } from '@/lib/lfd/types';
import { readyFromSaved, type SavedStory } from '@/lib/memes/lfd-sim/post';
import { createLastFewDaysKit, type LfdKitDeps, type LfdRecipe } from '@/lib/revisions/kits/last-few-days';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, editHtmlCases, ctxOf, type KitHarness } from './harness';

export const SLUG = 'lfd-2026-12-10';
export const OBJECTS = [1, 2, 3, 4, 5].map((i) => `lfd/${SLUG}/slide-0${i}.jpg`);

export function stories(): SavedStory[] {
  const base = { lane: 'major' as const, origin: 'feed' as const, major: 90, net: null, lead: null };
  return [
    { ...base, key: 'k1', url: 'https://a.test/1', outlet: 'The Verge', setup: 'Big week:', headline: 'Anthropic ships Claude Haiku 5.5', highlight: 'Haiku 5.5', names: ['Anthropic'], body: 'It is faster and cheaper than before', photo: { src: 'https://img.test/one.jpg', credit: 'Anthropic', kind: 'scene', focus: { x: 0.5, y: 0.5 } }, photoSource: 'lead' },
    { ...base, key: 'k2', url: 'https://a.test/2', outlet: 'Wired', setup: '', headline: 'OpenAI opens a London office', highlight: '', names: ['OpenAI'], body: 'The office will hire 200 people', photo: { src: 'https://img.test/logo.png', credit: 'OpenAI', kind: 'logo' }, photoSource: 'finder' },
    { ...base, key: 'k3', url: 'https://a.test/3', outlet: 'Reuters', setup: '', headline: 'Nvidia posts record revenue', highlight: '', names: ['Nvidia'], body: 'Data center sales doubled', photo: { src: 'https://img.test/three.jpg', credit: 'Jane Doe / CC BY', kind: 'person' }, photoSource: 'finder' },
  ];
}

export const slidesSql = () => readFileSync(path.join(process.cwd(), 'db', 'revisions_kit_slides_a.sql'), 'utf8');

export async function seed(o: { status?: string; caption?: 'template' | 'model'; noLockColumn?: boolean } = {}) {
  const { pg, q } = await openKitDb();
  if (!o.noLockColumn) {
    await pg.exec(slidesSql());
    await pg.exec(slidesSql()); // idempotent
  }
  const st = stories();
  const ready = st.map(readyFromSaved);
  const render = buildPost(ready, new Date('2026-12-10T12:00:00Z'));
  const caption = o.caption === 'model'
    ? ['Swipe to catch up on the week', 'Haiku got faster. OpenAI is hiring in London.', creditsFor(ready)].join('\n\n')
    : composeCaption(ready, null).caption;
  render.caption = caption;
  const { rows } = await q(
    `INSERT INTO lfd.posts (slug, ny_date, status, idea_ids, stories, render, caption, slide_objects, fit_problems, short)
     VALUES ($1, '2026-12-10', $2, $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, '[]'::jsonb, true) RETURNING id::text AS id`,
    [SLUG, o.status ?? 'review', st.map((s) => s.key), JSON.stringify(st), JSON.stringify(render), caption, JSON.stringify(OBJECTS)],
  );
  await q(
    `INSERT INTO lfd.posts (slug, ny_date, status, idea_ids, stories, render, caption) VALUES ('lfd-2026-12-06', '2026-12-06', 'published', '{}', $1::jsonb, '{}'::jsonb, 'c')`,
    [JSON.stringify([{ headline: 'old', body: 'old', photo: { src: 'https://img.test/last-post.jpg', credit: 'x', kind: 'scene' } }])],
  );
  return { pg, q, id: rows[0]!.id as string };
}

export function stubs(o: { grounded?: boolean; unschedule?: LfdKitDeps['unschedule'] } = {}) {
  const calls = { rendered: [] as number[], keys: [] as string[], html: [] as string[], finds: [] as Array<{ exclude: string[]; hint?: string }>, routes: [] as Array<{ what: string; query?: string; exclude: string[] }>, rewrites: [] as Array<string | undefined>, checks: [] as string[], covers: [] as string[] };
  let ids = 0;
  const deps: LfdKitDeps = {
    async renderSlides({ slides }) {
      calls.rendered.push(...slides.map((s) => s.slide));
      calls.keys.push(...slides.map((s) => s.key));
      return slides.map((s) => ({ slide: s.slide, file: s.key, fitProblems: [], renderProblems: [], png: null }));
    },
    async renderHtml(_html, key) {
      calls.html.push(key);
      return { file: key, png: null, problems: [] };
    },
    imageUrl: async (key) => `https://signed.test/${key}`,
    sourceText: async () => 'The full article text. '.repeat(40),
    async factCheck(copy, _s, m) {
      m.spend(0.001);
      calls.checks.push(copy.key);
      return o.grounded === false ? { ok: false, why: '"a claim": not in the source' } : { ok: true, why: '' };
    },
    async rewrite(input, m) {
      m.spend(0.05);
      calls.rewrites.push(input.instruction);
      return { key: input.pick.key, setup: '', headline: 'Fresh words for the story', highlight: 'Fresh words', names: [], body: 'The new body says the same facts', photo: { kind: '', query: '', subjects: [], alts: [] } } as StoryCopy;
    },
    // The one photo route (bank, then a targeted archive search): revisions' find calls it, never findPhoto.
    async photoRoute(input) {
      calls.routes.push({ what: input.what, ...(input.query ? { query: input.query } : {}), exclude: [...(input.exclude ?? [])] });
      return { url: 'https://img.test/new.jpg', credit: 'A. Person / Wikimedia Commons', source: 'commons' as const };
    },
    async findPhoto(input, m) {
      m.spend(0.02);
      calls.finds.push({ exclude: [...input.exclude], ...(input.hint ? { hint: input.hint } : {}) });
      return { photo: { src: 'https://img.test/new.jpg', credit: 'Reuters / CC BY 4.0', kind: 'scene' }, trace: ['finder: stub'] };
    },
    async captionLines(_i, m) {
      m.spend(0.02);
      return { lines: { recaps: [{ emoji: '⚡', recap: 'Haiku got faster' }, { emoji: '🇬🇧', recap: 'OpenAI hires in London' }, { emoji: '📈', recap: 'Nvidia had a record quarter' }] } };
    },
    async aiCover(input, m) {
      m.spend(0.12);
      calls.covers.push(input.objectPath);
      return { object: input.objectPath };
    },
    async design(input, m) {
      m.spend(0.04);
      return { html: `<div>${input.brief}</div>` };
    },
    pool: async () => [
      { key: 'k1', headline: 'Anthropic ships Claude Haiku 5.5', url: 'https://a.test/1', outlet: 'The Verge', body: 'x' },
      { key: 'p1', headline: 'Google opens Gemini to schools', url: 'https://g.test/1', outlet: 'CNBC', body: 'Google said...'.repeat(50) },
      { key: 'p2', headline: 'Meta buys a robotics startup', url: 'https://m.test/1', outlet: 'Bloomberg', body: 'Meta said...'.repeat(50) },
    ],
    readLink: async (url) => ({ key: 'link1', headline: 'A story from a link', outlet: 'link.test', body: 'Body text. '.repeat(80), url }),
    ledger: async () => ({ urls: new Set(['https://img.test/recent.jpg']) }) as never,
    unschedule: o.unschedule ?? (async () => ({ ok: true, note: 'unscheduled' })),
    newId: () => `id${++ids}`,
  };
  return { deps, calls };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

const setPostStatus = (q: Query, id: string, s: string) => q(`UPDATE lfd.posts SET status = $2 WHERE id = $1::uuid`, [id, s]);

export const harness: KitHarness = {
  vertical: 'last_few_days',
  async setup() {
    const { pg, q, id } = await seed();
    const itemId = await contentItem(q, 'last_few_days', id, 'feed');
    // The live unschedule takes the post off the calendar and its approval back; the stub does the same on the spine.
    const { deps, calls } = stubs({
      unschedule: async (qq) => {
        await setSpineStatus(qq, itemId, 'last_few_days', 'review', 'morning');
        return { ok: true, note: 'unscheduled' };
      },
    });
    return {
      q,
      kit: createLastFewDaysKit(deps),
      refs: { lfdPostId: id },
      itemId,
      calls: calls as unknown as Record<string, unknown>,
      async setStatus(s) {
        if (s === 'approved' || s === 'scheduled') {
          await setPostStatus(q, id, 'review');
          return setSpineStatus(q, itemId, 'last_few_days', s, 'morning');
        }
        await setSpineStatus(q, itemId, 'last_few_days', 'review', 'morning');
        await setPostStatus(q, id, s);
      },
      remove: async () => void (await q(`DELETE FROM lfd.posts WHERE id = $1::uuid`, [id])),
      changeFilesOutside: async () =>
        void (await q(`UPDATE lfd.posts SET slide_objects = jsonb_set(slide_objects, '{0}', to_jsonb($2::text)) WHERE id = $1::uuid`, [id, `lfd/${SLUG}/slide-01.meme.jpg`])),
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
      happy: { args: { path: 'stories/2/headline', value: 'OpenAI opens a big London office with Google nearby' } },
      badTarget: { args: { path: 'stories/9/headline', value: 'x' }, errors: ['not_found'] },
      missingField: { args: { path: 'stories/2/headline' }, errors: ['bad_args'] },
      lockedField: { na: 'no Last Few Days field has `locked` (lib/revisions/kits/last-few-days.ts; caption/locked is a settable bool, not a locked field)' },
    },
    arrange: {
      happy: { args: { op: 'move', target: { element: 'story-3' }, to: 1 } },
      badTarget: { args: { op: 'remove', target: { element: 'story-9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'story-2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Last Few Days slide is locked in place' },
    },
    write: {
      happy: { args: { target: { path: 'stories/2/headline' }, brief: 'name the city' } },
      badTarget: { args: { target: { element: 'story-9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'stories/2/headline' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Last Few Days field is locked' },
    },
    find: {
      happy: { args: { target: { element: 'story-2' }, query: 'a London street' } },
      badTarget: { args: { target: { element: 'story-9' }, query: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { query: 'a London street' }, errors: ['bad_args', 'not_found'] },
      lockedField: { na: 'no Last Few Days field is locked' },
    },
    generate: {
      happy: { args: { target: { element: 'cover' }, kind: 'image', brief: 'a glowing chip' } },
      badTarget: { args: { target: { element: 'story-9' }, kind: 'image', brief: 'x' }, errors: ['not_found', 'bad_args', 'failed'] },
      missingField: { args: { target: { element: 'cover' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'no Last Few Days field is locked' },
    },
    design: {
      happy: { args: { target: { element: 'follow' }, brief: 'a bold follow card' } },
      badTarget: { args: { target: { element: 'story-9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'follow' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Last Few Days field is locked' },
    },
    swap_item: {
      happy: { args: { target: { element: 'story-2' }, topic: 'meta robotics' } },
      badTarget: { args: { target: { element: 'story-9' }, topic: 'meta robotics' }, errors: ['not_found', 'bad_args'] },
      missingField: { na: 'swap_item needs no topic or link: with neither it takes the best story in the pool (toolbox/tools/swap_item.ts)' },
      lockedField: { na: 'no Last Few Days field is locked' },
    },
    // The cover and story slides carry a photo by its real address, which an edit_html refuses (outside file); the
    // "follow" slide is plain HTML (kit test: story-2 / follow).
    edit_html: {
      ...editHtmlCases(),
      happy: {
        args: async (env) => {
          const ctx = await ctxOf(env);
          const read = await env.kit.html!.htmlOf(ctx, 'follow');
          if ('ok' in read) throw new Error(`the HTML could not be read: ${read.note}`);
          return { target: { element: 'follow' }, html: `${read.html}<!-- hand edit -->` };
        },
      },
    },
  },
  freeSet: { path: 'stories/1/body', values: ['It is much faster than before', 'It runs faster and costs less'] },
  notes: {
    wording: { instruction: 'Story 2 headline: say they are hiring in London', stageTag: 'write', calls: [{ tool: 'set', input: { path: 'stories/2/headline', value: 'OpenAI is hiring in London' } }] },
    visual: {
      instruction: 'Swap the story 2 photo for a London street',
      stageTag: 'photo',
      calls: [{ tool: 'find', input: { target: { element: 'story-2' }, query: 'a London street' } }],
      expect(_env, _row, now) {
        const src = (now.recipe as LfdRecipe).stories[1]!.photo.src;
        if (src !== 'https://img.test/new.jpg') throw new Error(`story 2 photo is ${src}`);
      },
    },
    remake: {
      instruction: 'Replace story 2 with the Meta robotics story',
      stageTag: 'pick',
      calls: [{ tool: 'swap_item', input: { target: { element: 'story-2' }, topic: 'meta robotics' } }],
      expect(_env, _row, now) {
        const key = (now.recipe as LfdRecipe).stories[1]!.key;
        if (key !== 'p2') throw new Error(`story 2 is ${key}, not the Meta story p2`);
      },
    },
  },
  paid: { tool: 'write', input: { target: { path: 'stories/2/headline' }, brief: 'name the city' } },
  signBucket: 'social-slides', // lib/revisions/kits/last-few-days/live.ts imageUrl → signedSlideUrl (SLIDE_BUCKET); lib/lfd/live.ts uploads to SLIDE_BUCKET
  sampleKey: `lfd/${SLUG}/slide-02.jpg`,
  worker: 'social',
};
