/**
 * Wild Card fixture: one small two-frame carousel on PGlite (the real social_hub, revisions and wild_card schema files),
 * and a fake engine standing in for Lucas's makers (writer, composer, caption step, reviewer: canned results, each
 * charging a fixed amount to its tally); frame storage and downloads are stubs. Lifted from
 * tests/revisions-kit-wild-card.test.ts, which imports it; also the all-types battery's harness.
 *
 * Offline (CLAUDE.md Rule 1): the steps' Messages client throws; nothing leaves the process.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { PGlite } from '@electric-sql/pglite';

import { createWildCardKit, type WcRecipe, type WildCardKitDeps } from '@/lib/revisions/kits/wild-card';
import { createWildCardSteps, type StepEngine } from '@/lib/revisions/kits/wild-card/steps';
import type { Query } from '@/lib/social/store/pg';
import { schemaSql } from '@/lib/stories/local-db';
import type { Post, Words } from '@/lib/wild-card/generator/post-types';
import { framePath } from '@/lib/wild-card/hub/frames';

import { setSpineStatus, editHtmlCases, type KitHarness } from './harness';

export const POST = '7c000000-0000-4000-8000-000000000001';
export const REFS = { wildCardPostId: POST };

export const charter = {
  glance: { hook: 'Stop scrolling' },
  frames: {
    usesPost: 'x',
    frames: [
      { n: 1, job: 'The hook', seconds: null, elements: [{ name: 'headline', kind: 'words', tags: [], what: 'the headline', text: 'write', says: 'the claim', room: '≤ 8 words' }] },
      { n: 2, job: 'The punchline', seconds: null, elements: [{ name: 'punch', kind: 'words', tags: [], what: 'the punchline', text: 'write', says: 'the turn', room: '≤ 12 words' }] },
    ],
  },
};
export const htmlFor = (w: Words, n: number) => w.slots.filter((s) => s.frame === n).map((s) => `<p data-el="${s.element}" class="lit">${s.text.replace(/&/g, '&amp;')}</p>`).join('');
export const composedOf = (w: Words, dir: string) => ({
  frames: [1, 2].map((n) => ({ n, html: htmlFor(w, n) })),
  rendered: [1, 2].map((n) => ({ n, png: path.join(dir, `frame-${n}.png`) })),
  issues: [],
  attempts: 1,
  calls: [],
  stats: {} as never,
});
export const review = (facts = true) => ({ checks: [{ group: 'facts', check: 'Every number is in the charter', pass: facts, note: facts ? '' : 'frame 2 says 90%' }, { group: 'landing', check: 'The punchline lands', pass: false, note: 'a bit slow' }], fixes: [], stats: {} as never });

export function makePost(): Post {
  const words: Words = { slots: [{ frame: 1, element: 'headline', text: 'AI agents ship faster' }, { frame: 2, element: 'punch', text: 'Tools & taste win' }] };
  return {
    id: 'c-post', charterId: 'c', briefId: 'b', cardPostId: null, createdAt: '2026-12-10T00:00:00Z',
    charter: charter as never, words, assets: [], composed: composedOf(words, '/nowhere') as never, caption: 'The first caption #helios',
    review: review() as never, firstReview: null, flags: ['Landing check failed: The punchline lands Note: a bit slow'],
    recognized: { added: [], wanted: [] }, costUsd: 1.2, stats: [],
  };
}

export async function seed(o: { postedAt?: string } = {}) {
  const pg = new PGlite();
  for (const f of ['social_hub_schema.sql', 'revisions_schema.sql', 'wild_card_schema.sql']) await pg.exec(schemaSql(path.join(process.cwd(), 'db', f)));
  const q: Query = async (text, params) => ({ rows: (await pg.query<Record<string, unknown>>(text, params)).rows });
  const frames = [1, 2].map((n) => ({ path: framePath(POST, n), width: 1080, height: 1350 }));
  const post = makePost();
  await q(
    `INSERT INTO wild_card.posts (id, source, format, post, caption, frames, posted_at) VALUES ($1::uuid, 'night', 'carousel', $2::jsonb, $3, $4::jsonb, $5::timestamptz)`,
    [POST, JSON.stringify(post), post.caption, JSON.stringify(frames), o.postedAt ?? null],
  );
  const { rows } = await q(`INSERT INTO social_hub.content_items (vertical, format, native_ref) VALUES ('wild_card', 'feed', $1) RETURNING id`, [POST]);
  return { pg, q, itemId: String(rows[0]!.id), frames };
}

export type EngineCalls = { drawn: number[][]; writer: string[][]; composer: string[][]; caption: number; reviewer: number; downloads: string[]; stored: { numbers: number[]; tag?: string }[] };

/** The fake engine: canned makers that charge their tally, as Lucas's do. */
export function fakeEngine() {
  const calls: EngineCalls = { drawn: [], writer: [], composer: [], caption: 0, reviewer: 0, downloads: [], stored: [] };
  let facts = true;
  const engine: StepEngine = {
    async writeWords(o) {
      calls.writer.push(o.fix!.orders);
      o.tally!.costUsd += 0.1;
      const frame = /^frame (\d+)/.exec(o.fix!.orders[0]!)?.[1];
      return { words: { slots: o.fix!.words.slots.map((s) => (!frame || String(s.frame) === frame ? { ...s, text: `${s.text}, rewritten` } : s)) }, stats: {} as never };
    },
    async composePost(o) {
      calls.composer.push(o.fixOrders ?? []);
      o.tally!.costUsd += 0.2;
      return composedOf(o.words, o.outDir) as never;
    },
    async writeCaption(o) {
      calls.caption += 1;
      o.tally!.costUsd += 0.04;
      return { caption: `A new caption for “${o.words.slots[0]!.text}” #helios`, stats: {} as never };
    },
    async reviewPost(o) {
      calls.reviewer += 1;
      o.tally!.costUsd += 0.12;
      return review(facts) as never;
    },
    upload: async () => undefined,
    download: async (p) => (calls.downloads.push(p), Buffer.from('jpeg')),
  };
  return { engine, calls, failFacts: () => (facts = false) };
}

/** The real kit on the real steps, with the fake engine; `unschedule` defaults to a no-op stub (the kit test's). */
export function setup(o: { unschedule?: WildCardKitDeps['unschedule'] | null } = {}) {
  const fx = fakeEngine();
  const dataDir = mkdtempSync(path.join(tmpdir(), 'wc-kit-'));
  let tick = 0;
  const steps = createWildCardSteps({
    engine: fx.engine,
    create: async () => {
      throw new Error('no live model in tests');
    },
    dataDir,
    rootDir: process.cwd(),
    capUsd: 5,
    now: () => new Date(Date.UTC(2026, 11, 11, 12, 0, tick++)),
    log: () => undefined,
    fetchImage: async () => Buffer.from('a given picture'),
    // The renderer opens Chromium: stood in for by one PNG path per frame it was given.
    renderFrames: async ({ frames, outDir }) => {
      fx.calls.drawn.push(frames.map((f) => f.n));
      return { rendered: frames.map((f) => ({ n: f.n, png: path.join(outDir, `frame-${f.n}.png`) })), issues: [] };
    },
    storeFrames: async (postId, _pngs, so) => {
      fx.calls.stored.push({ numbers: so!.numbers!, tag: so!.tag });
      return so!.numbers!.map((n) => ({ path: framePath(postId, n, so!.tag), width: 1080, height: 1350 }));
    },
  });
  // null: the live unschedule (wildCardDescription: unscheduleItem on the spine, then sendBackForReview), DB-only.
  const unschedule = o.unschedule === null ? undefined : (o.unschedule ?? (async () => ({ ok: true, note: 'unscheduled' })));
  return { kit: createWildCardKit({ steps: async () => steps, ...(unschedule ? { unschedule } : {}) }), fx, dataDir };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

const framesOf = async (q: Query) => ((await q(`SELECT frames FROM wild_card.posts WHERE id = $1::uuid`, [POST])).rows[0]!.frames ?? []) as { path: string }[];

export const harness: KitHarness = {
  vertical: 'wild_card',
  async setup() {
    const { pg, q, itemId } = await seed();
    // The live unschedule: takes the slot and the approval off the spine and sends the post back to review.
    const { kit, fx } = setup({ unschedule: null });
    const setRow = (review: string, posted: string | null) =>
      q(`UPDATE wild_card.posts SET review_state = $2, posted_at = $3::timestamptz WHERE id = $1::uuid`, [POST, review, posted]);
    return {
      q,
      kit,
      refs: REFS,
      itemId,
      calls: fx.calls as unknown as Record<string, unknown>,
      async setStatus(s) {
        if (s === 'approved' || s === 'scheduled') {
          await setRow('approved', null);
          return setSpineStatus(q, itemId, 'wild_card', s, 't0900');
        }
        await setSpineStatus(q, itemId, 'wild_card', 'review', 't0900');
        if (s === 'published') return void (await setRow('approved', '2026-12-10T15:00:00Z'));
        if (s === 'rejected') return void (await setRow('archived', null));
        await setRow('waiting', null);
      },
      remove: async () => void (await q(`DELETE FROM wild_card.posts WHERE id = $1::uuid`, [POST])),
      async changeFilesOutside() {
        const now = await framesOf(q);
        await q(`UPDATE wild_card.posts SET frames = $2::jsonb WHERE id = $1::uuid`, [POST, JSON.stringify([now[0], { ...now[1], path: framePath(POST, 2, 'other') }])]);
      },
      close: () => pg.close(),
    };
  },
  tools: {
    set: {
      happy: { args: { path: 'frames/2/punch', value: 'Taste wins' } },
      badTarget: { args: { path: 'frames/9/punch', value: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { path: 'caption' }, errors: ['bad_args'] },
      lockedField: { args: { path: 'frames/1/file', value: 'wild-card/posts/x/frame-1.jpg' }, errors: ['bad_args'] },
    },
    write: {
      happy: { args: { target: { element: 'frame-1' }, brief: 'punchier headline' } },
      badTarget: { args: { target: { element: 'frame-9' }, brief: 'punchier' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'frame-1' } }, errors: ['bad_args'] },
      lockedField: { na: 'write remakes the caption, a frame or the post; no target of write is locked (the hook is not in the view)' },
    },
    design: {
      happy: { args: { target: { element: 'post' }, brief: 'a bolder, darker look' } },
      badTarget: { args: { target: { element: 'frame-9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'frame-2' } }, errors: ['bad_args'] },
      lockedField: { na: 'design remakes a frame or the post; no target of design is locked' },
    },
    find: {
      happy: { na: 'this fixture post has words only, no picture to swap; the swap itself is tested in revisions-kit-wild-card-pictures.test.ts' },
      badTarget: { args: { target: { element: 'frame-9' }, url: 'https://img.test/team.jpg' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'frame-2' } }, errors: ['bad_args'] },
      lockedField: { na: 'find puts a picture on one frame; no frame is locked' },
    },
    generate: {
      happy: { na: 'this fixture post has words only, no picture to replace; the AI picture is tested in revisions-kit-wild-card-pictures.test.ts' },
      badTarget: { args: { target: { element: 'frame-9' }, kind: 'image', brief: 'a robot' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'frame-2' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'generate puts a new picture on one frame; no frame is locked' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'caption', values: ['Shorter and sharper. #helios', 'Sharper still, and shorter. #helios'] },
  notes: {
    wording: {
      instruction: 'Frame 1 headline: say agents ship faster than teams',
      stageTag: 'writer',
      calls: [{ tool: 'set', input: { path: 'frames/1/headline', value: 'Agents ship faster than teams' } }],
      expect(_env, row, now) {
        const r = now.recipe as WcRecipe;
        const before = (row.snapshot as { recipe: WcRecipe }).recipe;
        if (r.post!.words.slots[0]!.text !== 'Agents ship faster than teams') throw new Error(`frame 1 says ${r.post!.words.slots[0]!.text}`);
        if (r.frames[0]!.path === before.frames[0]!.path) throw new Error('frame 1 was not drawn again');
        if (r.frames[1]!.path !== before.frames[1]!.path) throw new Error('frame 2 changed');
      },
    },
    // Wild Card has no photo tool (coverage.ts: its pictures are made for the post); a visual change is a frame remade
    // with design.
    visual: {
      instruction: 'Frame 2 looks flat: give it a darker background',
      stageTag: 'composer',
      calls: [{ tool: 'design', input: { target: { element: 'frame-2' }, brief: 'a darker background' } }],
      expect(_env, row, now) {
        const r = now.recipe as WcRecipe;
        const before = (row.snapshot as { recipe: WcRecipe }).recipe;
        if (r.frames[1]!.path === before.frames[1]!.path) throw new Error('frame 2 was not remade');
        if (r.frames[0]!.path !== before.frames[0]!.path) throw new Error('frame 1 changed');
      },
    },
    remake: {
      instruction: 'Remake the whole post with a sharper angle',
      stageTag: 'writer',
      calls: [{ tool: 'write', input: { target: { element: 'post' }, brief: 'a sharper angle throughout' } }],
      expect(_env, row, now) {
        const r = now.recipe as WcRecipe;
        const before = (row.snapshot as { recipe: WcRecipe }).recipe;
        if (r.frames.some((f, i) => f.path === before.frames[i]!.path)) throw new Error('not every frame was remade');
        if (r.caption === before.caption) throw new Error('the caption was not written again');
      },
    },
  },
  paid: { tool: 'write', input: { target: { element: 'caption' }, brief: 'warmer, one line' } },
  signBucket: 'social-slides', // lib/wild-card/hub/frames.ts defaultBucket: mediaBucket(SLIDE_BUCKET)
  sampleKey: framePath(POST, 2),
  worker: 'wild_card',
};
