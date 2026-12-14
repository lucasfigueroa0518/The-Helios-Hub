/**
 * AI Events fixture: one small ranked Miami post (four picks) on PGlite with db/revisions_kit_slides_b.sql, and stubs
 * for every live dependency of the kit (renderer, storage, listing reads, pool, design model). Lifted from
 * tests/revisions-kit-ai-events.test.ts, which imports it; also the all-types battery's harness.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

import { unscheduleAiEventsPost } from '@/lib/ai-events/schedule';
import { buildAiEventsCityPost } from '@/lib/ai-events/post';
import type { CityPicks, PickedEvent } from '@/lib/ai-events/types';
import { createAiEventsKit, type AiEventsKitDeps } from '@/lib/revisions/kits/ai-events';
import type { AeRecipe } from '@/lib/revisions/kits/ai-events/recipe';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, editHtmlCases, type KitHarness } from './harness';

export const POST = '72000000-0000-4000-8000-000000000001';
export const REFS = { aiEventsPostId: POST };
export const WEEK = '2026-W50'; // Dec 7–13, 2026

export const ev = (n: number, o: Partial<PickedEvent> = {}): PickedEvent => ({
  id: `ev-${n}`,
  title: `Miami AI Builders Night ${n}`,
  start: `2026-12-${String(8 + (n % 4)).padStart(2, '0')}T23:30:00.000Z`,
  end: null,
  timezone: null,
  metro: 'miami',
  organizer: `Founders Club ${n}`,
  venue: `Venue ${n}`,
  city: 'Miami',
  price: { free: true, minCents: null, maxCents: null, currency: null },
  access: 'open',
  soldOut: false,
  waitlist: false,
  going: null,
  rsvpUrl: `https://lu.ma/ev-${n}`,
  image: `https://images.test/poster-${n}.jpg`,
  ...o,
});
export const PICKS = [1, 2, 3, 4].map((n) => ev(n));
export const POOL = [5, 6, 7].map((n) => ev(n, { title: n === 6 ? 'Vector Database Hack Night' : `Miami AI Builders Night ${n}` }));
export const ALL = new Map([...PICKS, ...POOL].map((e) => [e.id, e]));
export const listingText = (e: PickedEvent) => [e.title, `A night for builders.`, e.organizer, e.venue, e.city].join('\n');

/** db/revisions_kit_slides_b.sql (the caption lock column). */
export async function migrate(pg: PGlite): Promise<void> {
  await pg.exec(readFileSync(path.join(process.cwd(), 'db', 'revisions_kit_slides_b.sql'), 'utf8'));
}

/** The post row; returns a Query on `pg`. */
export async function insertPost(pg: PGlite): Promise<Query> {
  const render = buildAiEventsCityPost({ weekKey: WEEK, weekStart: '2026-12-07', weekEnd: '2026-12-13', metro: 'miami', picks: PICKS, totalCount: 9, look: 'spotlight' });
  const cities: CityPicks[] = [{ metro: 'miami', picks: PICKS, remainingCount: 5 }];
  const objects = render.slides.map((_, i) => `ai-events/miami-w50/slide-${String(i + 1).padStart(2, '0')}.jpg`);
  await pg.query(
    `INSERT INTO ai_events.posts (id, week_key, slug, ny_date, hook, look, event_ids, cities, render, caption, slide_objects, metro)
     VALUES ($1, $2, 'miami-w50', '2026-12-07', 'ranked', 'spotlight', $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, 'miami')`,
    [POST, WEEK, PICKS.map((p) => p.id), JSON.stringify(cities), JSON.stringify(render), render.caption, JSON.stringify(objects)],
  );
  const q: Query = async (text, params) => ({ rows: (await pg.query(text, params as unknown[])).rows as never[] });
  return q;
}

export function setup(o: { design?: unknown; unschedule?: AiEventsKitDeps['unschedule']; listing?: Map<string, PickedEvent> } = {}) {
  const calls = { renders: [] as string[], custom: [] as string[], claude: 0, prompts: [] as string[], routes: [] as Array<{ what: string; query?: string }>, made: [] as string[] };
  const deps: AiEventsKitDeps = {
    photoRoute: async (i) => (calls.routes.push({ what: i.what, ...(i.query ? { query: i.query } : {}) }), { url: 'https://found.test/new.jpg', credit: 'A. Person / Wikimedia Commons', source: 'commons' as const }),
    makeImage: async (i, m) => (m.spend(0.07), calls.made.push(i.brief), { url: 'https://signed.test/made.png', credit: 'AI-generated image', model: 'stub' }),
    renderSlide: async (slug) => (calls.renders.push(slug), [`ai-events/${slug}/slide-01.jpg`]),
    renderCustom: async (slug) => (calls.custom.push(slug), `ai-events/${slug}/slide-01.jpg`),
    imageCandidates: async (_q, id) => [`https://images.test/${id}-a.jpg`, `https://images.test/${id}-b.jpg`],
    poolEvents: async () => POOL.map((event, i) => ({ event, rank: 5 + i })),
    listingEvent: async (_q, id) => {
      const e = (o.listing ?? ALL).get(id);
      return e ? { event: e, text: listingText(e) } : null;
    },
    recentLooks: async () => ['glass', 'orb'],
    claude: async () => async (params) => {
      calls.claude += 1;
      calls.prompts.push(JSON.stringify(params.messages));
      return {
        id: 'm',
        type: 'message',
        role: 'assistant',
        model: 'stub',
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
        content: [{ type: 'tool_use', id: 't', name: 'submit_slide_design', input: o.design ?? { html: '<div class="p"><img src="{{poster}}" style="object-fit:contain"></div>', css: '.p{color:#fff}', note: 'poster left' } }],
      } as never;
    },
    price: () => 0.03,
    sign: async (p) => `https://signed.test/${p}`,
    unschedule: o.unschedule ?? (async () => ({ ok: true, note: 'unscheduled' })),
  };
  return { kit: createAiEventsKit(deps), calls };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

const setPostStatus = (q: Query, s: string) => q(`UPDATE ai_events.posts SET status = $2 WHERE id = $1::uuid`, [POST, s]);
const rankSlide = (r: AeRecipe, rank: number) => r.render.slides.find((s) => s.aiEvents?.role === 'rank' && s.aiEvents.rank === rank)!;

export const harness: KitHarness = {
  vertical: 'ai_events',
  async setup() {
    const { pg } = await openKitDb();
    await migrate(pg);
    const q = await insertPost(pg);
    const itemId = await contentItem(q, 'ai_events', POST, 'feed');
    // The live unschedule is DB-only (lib/ai-events/schedule.ts unscheduleAiEventsPost): it runs as is.
    // ev-4's listing was corrected after the post was built (its venue gained a hall), so write on s4 has listing
    // words to bring back; every other listing matches the post.
    const listing = new Map(ALL);
    listing.set('ev-4', { ...ALL.get('ev-4')!, venue: 'Venue 4 Hall' });
    const { kit, calls } = setup({ unschedule: unscheduleAiEventsPost, listing });
    return {
      q,
      kit,
      refs: REFS,
      itemId,
      calls: calls as unknown as Record<string, unknown>,
      async setStatus(s) {
        if (s === 'approved' || s === 'scheduled') {
          await setPostStatus(q, 'review');
          return setSpineStatus(q, itemId, 'ai_events', s, 'evening');
        }
        await setSpineStatus(q, itemId, 'ai_events', 'review', 'evening');
        await setPostStatus(q, s);
      },
      remove: async () => void (await q(`DELETE FROM ai_events.posts WHERE id = $1::uuid`, [POST])),
      changeFilesOutside: async () =>
        void (await q(`UPDATE ai_events.posts SET slide_objects = jsonb_set(slide_objects, '{0}', to_jsonb($2::text)) WHERE id = $1::uuid`, [POST, 'ai-events/miami-w50/slide-01.rebuilt.jpg'])),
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
      happy: { args: { path: 'slides/s2/place', value: 'Venue 2 Hall' } },
      badTarget: { args: { path: 'slides/s99/title', value: 'x' }, errors: ['not_found'] },
      missingField: { args: { path: 'slides/s2/title' }, errors: ['bad_args'] },
      lockedField: { na: 'no AI Events field has `locked` (lib/revisions/kits/ai-events/common.ts; caption/locked is a settable bool)' },
    },
    arrange: {
      happy: { args: { op: 'move', target: { element: 's4' }, to: 2 } },
      badTarget: { args: { op: 'remove', target: { element: 's99' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 's2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no AI Events slide is locked in place' },
    },
    write: {
      happy: { args: { target: { element: 's4' }, brief: 'use the listing words' } },
      badTarget: { args: { target: { element: 's99' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 's2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no AI Events field is locked' },
    },
    find: {
      happy: { args: { target: { element: 's2' } } },
      badTarget: { args: { target: { element: 's99' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args', 'not_found'] },
      lockedField: { na: 'no AI Events field is locked' },
    },
    design: {
      happy: { args: { target: { element: 's2' }, brief: 'poster on the left, text on the right' } },
      badTarget: { args: { target: { element: 's99' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 's2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no AI Events field is locked' },
    },
    swap_item: {
      happy: { args: { target: { element: 's3' }, topic: 'vector database' } },
      badTarget: { args: { target: { element: 's99' }, topic: 'vector database' }, errors: ['not_found', 'bad_args'] },
      missingField: { na: 'swap_item needs no topic or link: with neither it takes the next event in the week\'s pool (toolbox/tools/swap_item.ts)' },
      lockedField: { na: 'no AI Events field is locked' },
    },
    generate: {
      happy: { args: { target: { element: 's2' }, kind: 'image', brief: 'a glowing scene' } },
      badTarget: { args: { target: { element: 's99' }, kind: 'image', brief: 'x' }, errors: ['not_found', 'bad_args', 'failed'] },
      missingField: { args: { target: { element: 's2' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'a made image sets the no-AI rule aside; nothing locks the photo' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'slides/s2/alt_text', values: ['The builders night poster', 'A poster for the builders night'] },
  notes: {
    wording: { instruction: 'Rank 2: drop the number from the title', stageTag: 'copy', calls: [{ tool: 'set', input: { path: 'slides/s2/title', value: 'Miami AI Builders Night' } }] },
    visual: {
      instruction: 'Use another poster on the rank 2 slide',
      stageTag: 'layout',
      calls: [{ tool: 'find', input: { target: { element: 's2' } } }],
      expect(_env, row, now) {
        const img = (s: AeRecipe) => (rankSlide(s, 2).aiEvents as { pick: { image: string } }).pick.image;
        const was = img((row.snapshot as { recipe: AeRecipe }).recipe);
        if (img(now.recipe as AeRecipe) === was) throw new Error(`the rank 2 poster is still ${was}`);
      },
    },
    remake: {
      instruction: 'Swap the #3 event for the vector database hack night',
      stageTag: 'pick',
      calls: [{ tool: 'swap_item', input: { target: { element: 's3' }, topic: 'vector database' } }],
      expect(_env, _row, now) {
        const ids = (now.recipe as AeRecipe).eventIds;
        if (!ids.includes('ev-6')) throw new Error(`event ids ${ids.join(', ')} do not include ev-6`);
      },
    },
  },
  paid: { tool: 'design', input: { target: { element: 's2' }, brief: 'poster on the left, text on the right' } },
  signBucket: 'social-slides', // lib/revisions/kits/ai-events/live.ts stores slides in SLIDE_BUCKET; ai-events.ts live `sign` signs there
  sampleKey: 'ai-events/miami-w50/slide-02.jpg',
  worker: 'social',
};
