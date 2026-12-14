/**
 * Field Notes fixture: one small post (cover, three tips, follow) on PGlite with the real schema files plus
 * db/revisions_kit_slides_b.sql, and stubs for every live dependency of the kit (planner, renderer, storage, photo
 * bytes, Writer, fact checker, designer). Lifted from tests/revisions-kit-field-notes.test.ts, which imports it; also
 * the all-types battery's harness.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

import { buildFieldNotesCaption, withSourceLinks } from '@/lib/field-notes/caption';
import { unscheduleFieldNotesPost } from '@/lib/field-notes/schedule';
import type { PoolPhoto, Slide, Tip } from '@/lib/field-notes/types';
import { FACT_CHECK_TOOL_NAME, WRITER_TOOL_NAME } from '@/lib/field-notes/write/prompts';
import { createFieldNotesKit, type FieldNotesKitDeps } from '@/lib/revisions/kits/field-notes';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, editHtmlCases, type KitHarness } from './harness';

export const POST = '73000000-0000-4000-8000-000000000001';
export const REFS = { fieldNotesPostId: POST };
export const tipId = (n: number) => `73000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
export const photo = (n: number) => `73000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;

export const tip = (n: number, o: Partial<Tip> = {}): Tip => ({
  id: tipId(n),
  createdAt: '2026-12-01T00:00:00Z',
  sourceKind: 'github',
  sourceUrl: `https://github.test/tool-${n}`,
  sourceLabel: `tool-${n}`,
  subject: `Tool ${n}`,
  leaf: 'skill',
  want: 'faster',
  tier: null,
  purposes: [],
  fresh: false,
  useWithResult: `Run tool-${n} to sort your inbox in seconds.`,
  untrustedContent: `Tool ${n} sorts your inbox. Install with \`npm i tool-${n}\`. Handles 300 mails a minute.`,
  score: 10 - n,
  status: n <= 3 ? 'drafted' : 'candidate',
  seededBy: null,
  ...o,
});
export const TIPS = [1, 2, 3, 4, 5].map((n) => tip(n, n === 5 ? { subject: 'Vector search helper', useWithResult: 'Use vector search helper to find notes fast.', untrustedContent: 'Vector search helper finds notes fast.' } : {}));
export const POOL: PoolPhoto[] = [
  ...[1, 2, 3, 4, 5].map((n): PoolPhoto => ({ photoId: photo(n), uploadedBy: 'x', uploadedAt: '2026-11-01', status: 'live', lastUsedPostSeq: null, rejectReason: null, kind: n === 1 ? 'people' : 'working', opener: n === 1 })),
  ...[6, 7, 8].map((n): PoolPhoto => ({ photoId: photo(n), uploadedBy: 'x', uploadedAt: '2026-11-01', status: 'live', lastUsedPostSeq: null, rejectReason: null, kind: n === 7 ? 'people' : 'scenery', opener: false })),
];

export const block = (role: 'hand' | 'headline' | 'body', text: string) => ({ role, text, region: { x: 100, y: 500, w: 880, h: 100 }, fill: 'white' as const, darken: 0.2 });
export const SLIDES: Slide[] = [
  { kind: 'cover', photoId: photo(1), blocks: [block('hand', 'field notes'), block('headline', '3 AI tips to try')] },
  ...[1, 2, 3].map((n): Slide => ({ kind: 'tip', photoId: photo(n + 1), blocks: [block('hand', 'skill'), block('headline', `Sort your inbox with tool ${n}`), block('body', `Tool ${n} sorts your inbox.`)] })),
  { kind: 'follow', photoId: photo(5), blocks: [block('hand', 'follow for more field notes'), block('headline', '@heliosgroup.ai')] },
];
export const CAPTION = buildFieldNotesCaption(
  withSourceLinks([1, 2, 3].map((n) => ({ tipId: tipId(n), name: `tool-${n}`, tryIt: `npm i tool-${n}` })), TIPS),
  'fn-7',
);

/** Puts the fixture's rows in `pg` (field_notes tips and one post), replacing any there. */
export async function seedInto(pg: PGlite): Promise<Query> {
  await pg.exec(`DELETE FROM field_notes.posts; DELETE FROM field_notes.tips;`);
  for (const t of TIPS)
    await pg.query(`INSERT INTO field_notes.tips (id, source_kind, source_url, subject, use_with_result, untrusted_content, score, status) VALUES ($1, 'github', $2, $3, $4, $5, $6, $7)`, [
      t.id, t.sourceUrl, t.subject, t.useWithResult, t.untrustedContent, t.score, t.status,
    ]);
  const objects = SLIDES.map((_, i) => `field-notes/fn-7/slide-${String(i + 1).padStart(2, '0')}.jpg`);
  await pg.query(
    `INSERT INTO field_notes.posts (id, tip_id, slug, ny_date, slides, photo_ids, tip_ids, caption, slide_objects)
     VALUES ($1, $2, 'fn-7', '2026-12-08', $3::jsonb, $4::uuid[], $5::uuid[], $6, $7::jsonb)`,
    [POST, tipId(1), JSON.stringify(SLIDES), SLIDES.map((s) => s.photoId), [1, 2, 3].map(tipId), CAPTION, JSON.stringify(objects)],
  );
  return async (text, params) => ({ rows: (await pg.query(text, params as unknown[])).rows as never[] });
}

/** A database with every schema, the revisions schema and db/revisions_kit_slides_b.sql. */
export async function openFieldNotesDb(): Promise<PGlite> {
  const { pg } = await openKitDb();
  await pg.exec(readFileSync(path.join(process.cwd(), 'db', 'revisions_kit_slides_b.sql'), 'utf8'));
  return pg;
}

export type Opts = { route?: { url: string; credit: string; source: 'bank' | 'commons' | 'nasa' } | null; writer?: (labels: string[]) => unknown; failAt?: (photoId: string, zoom: number) => boolean; unsupported?: boolean; design?: unknown; unschedule?: FieldNotesKitDeps['unschedule']; claims?: (prompt: string) => unknown[] | null };

export function setup(o: Opts = {}) {
  const calls = { routes: [] as Array<{ what: string; query?: string }>, made: [] as string[], draw: [] as string[], html: 0, uploads: [] as string[], fetched: [] as string[], claude: [] as string[], prompts: [] as string[] };
  const deps: FieldNotesKitDeps = {
    photoRoute: async (i) => (calls.routes.push({ what: i.what, ...(i.query ? { query: i.query } : {}) }), o.route === undefined ? { url: 'https://found.test/new.jpg', credit: 'A. Person / Wikimedia Commons', source: 'commons' as const } : o.route),
    makeImage: async (i, m) => (m.spend(0.07), calls.made.push(i.brief), { url: 'https://signed.test/made.png', credit: 'AI-generated image', model: 'stub' }),
    drawSlide: async (input) => {
      calls.draw.push(input.photoId ?? '');
      const blocks = [...(input.label ? [block('hand', input.label)] : []), ...(input.headline ? [block('headline', input.headline)] : []), ...(input.body ? [block('body', input.body)] : [])];
      return { jpeg: Buffer.from('jpeg'), blocks, placementFailed: false, problems: [] };
    },
    planSlide: async (input, p) => ({ placementFailed: o.failAt?.(input.photoId ?? '', p.frame?.zoom ?? 1) ?? false }),
    // The template's page as the planner lays it out: fonts as data, the photo and the logo as data URIs, the slide's words.
    slideHtml: async (input) => ({
      html: `<!doctype html><html><head><style>@font-face { font-family: 'Roboto'; src: url(data:font/woff2;base64,Rk9OVA==) format('woff2'); }\n.fn-slide { position: relative; }</style></head><body class=""><div class="fn-slide"><img class="fn-photo" src="data:image/jpeg;base64,UEhPVE8="><img class="fn-logo" data-logo="1" src="data:image/png;base64,TE9HTw=="><div class="fn-text">${input.headline ?? ''}</div></div></body></html>`,
      photo: 'data:image/jpeg;base64,UEhPVE8=',
      logo: 'data:image/png;base64,TE9HTw==',
    }),
    logoSrc: async () => 'data:image/png;base64,TE9HTw==',
    drawHtml: async () => (calls.html++, Buffer.from('html')),
    photoBytes: async (_q, id) => Buffer.from(`photo ${id}`),
    fetchImage: async (url) => (calls.fetched.push(url), Buffer.from('given')),
    upload: async (p) => void calls.uploads.push(p),
    sign: async (p) => `https://signed.test/${p}`,
    settings: async () => ({ darkenCap: 0.45, photoRestPosts: 8 }),
    pool: async () => POOL,
    nextSeq: async () => 20,
    tipPool: async () => TIPS.filter((t) => t.status === 'candidate'),
    tips: async (_q, ids) => TIPS.filter((t) => ids.includes(t.id)),
    tipByUrl: async (_q, url) => TIPS.find((t) => t.sourceUrl === url) ?? null,
    recentCovers: async () => ['5 AI tips to try'],
    claude: async () => async (params) => {
      const tool = (params.tools?.[0] as { name: string } | undefined)?.name ?? '';
      calls.claude.push(tool);
      calls.prompts.push(JSON.stringify(params.messages));
      let input: unknown;
      if (tool === WRITER_TOOL_NAME) input = o.writer?.(['tip-1']) ?? { slides: [{ tipId: 'tip-1', headline: 'Find any note fast', body: 'Vector search helper finds notes fast.', name: 'Vector search helper', tryIt: '' }], skipped: [] };
      else if (tool === FACT_CHECK_TOOL_NAME) input = { claims: o.claims?.(JSON.stringify(params.messages)) ?? [{ claim: 'sorts your inbox', tipId: 'x', kind: 'behavior', supported: !o.unsupported, evidence: 'sorts your inbox' }] };
      else input = o.design ?? { html: '<div class="s"><img src="{{photo}}"><h1>Sort your inbox</h1></div>', css: '.s{color:#fff}', note: 'big type' };
      return { id: 'm', type: 'message', role: 'assistant', model: 'stub', stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', id: 't', name: tool || 'submit_slide_design', input }] } as never;
    },
    price: () => 0.02,
    unschedule: o.unschedule ?? (async () => ({ ok: true, note: 'unscheduled' })),
  };
  return { kit: createFieldNotesKit(deps), calls };
}


// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

export const harness: KitHarness = {
  vertical: 'field_notes',
  async setup() {
    const pg = await openFieldNotesDb();
    const q = await seedInto(pg);
    const itemId = await contentItem(q, 'field_notes', POST, 'feed');
    // The type's REAL unschedule (lib/field-notes/schedule.ts: the slot cancelled, the approval withdrawn): database only.
    // The model fact check backs the swapped-in tip with a quote from ITS source (the default claim quotes tool 1's).
    const { kit, calls } = setup({ unschedule: (qq, id) => unscheduleFieldNotesPost(qq, id), claims: (p) => (p.includes('Vector search helper') ? [{ claim: 'finds notes fast', tipId: tipId(5), kind: 'behavior', supported: true, evidence: 'finds notes fast' }] : null) });
    const setPostStatus = (s: string) => q(`UPDATE field_notes.posts SET status = $2 WHERE id = $1::uuid`, [POST, s]);
    return {
      q,
      kit,
      refs: REFS,
      itemId,
      calls: calls as unknown as Record<string, unknown>,
      async setStatus(s) {
        if (s === 'approved' || s === 'scheduled') {
          await setPostStatus('review');
          return setSpineStatus(q, itemId, 'field_notes', s, 'afternoon');
        }
        await setSpineStatus(q, itemId, 'field_notes', 'review', 'afternoon');
        await setPostStatus(s);
      },
      remove: async () => void (await q(`DELETE FROM field_notes.posts WHERE id = $1::uuid`, [POST])),
      changeFilesOutside: async () =>
        void (await q(`UPDATE field_notes.posts SET slide_objects = jsonb_set(slide_objects, '{0}', to_jsonb('field-notes/fn-7/slide-01.pipeline.jpg'::text)) WHERE id = $1::uuid`, [POST])),
      close: () => pg.close(),
    };
  },
  tools: {
    browse: {
      happy: { args: { pool: 'photos' } },
      badTarget: { args: { pool: 'music' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool; nothing is locked' },
    },
    set: {
      happy: { args: { path: 'slides/s3/headline', value: 'Clear your inbox in seconds' } },
      badTarget: { args: { path: 'slides/s9/headline', value: 'x' }, errors: ['not_found'] },
      missingField: { args: { path: 'slides/s3/headline' }, errors: ['bad_args'] },
      lockedField: { na: 'no Field Notes field is locked (kits/field-notes.ts sets no `locked` on any FieldDef; the caption lock is a value, not a refusal)' },
    },
    arrange: {
      happy: { args: { op: 'move', target: { element: 's4' }, to: 2 } },
      badTarget: { args: { op: 'remove', target: { element: 's9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 's2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Field Notes slide is locked in place' },
    },
    write: {
      happy: { args: { target: { element: 's1' }, brief: 'new hook' } },
      badTarget: { args: { target: { element: 's9' }, brief: 'punchier' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 's3' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Field Notes field is locked' },
    },
    find: {
      happy: { args: { target: { element: 's3' } } },
      badTarget: { args: { target: { element: 's9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { query: 'scenery' }, errors: ['bad_args', 'not_found'] },
      lockedField: { na: 'no Field Notes field is locked' },
    },
    design: {
      happy: { args: { target: { element: 's2' }, brief: 'huge headline, photo as a strip' } },
      badTarget: { args: { target: { element: 's9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 's2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Field Notes field is locked' },
    },
    swap_item: {
      happy: { args: { target: { element: 's3' }, topic: 'vector search' } },
      badTarget: { args: { target: { element: 's9' }, topic: 'vector search' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { topic: 'vector search' }, errors: ['bad_args', 'not_found'] },
      lockedField: { na: 'no Field Notes field is locked' },
    },
    generate: {
      happy: { args: { target: { element: 's3' }, kind: 'image', brief: 'a glowing scene' } },
      badTarget: { args: { target: { element: 's9' }, kind: 'image', brief: 'x' }, errors: ['not_found', 'bad_args', 'failed'] },
      missingField: { args: { target: { element: 's3' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'a made image sets the no-AI rule aside; nothing locks the photo' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'slides/s3/headline', values: ['Clear your inbox in seconds', 'Empty your inbox without effort'] },
  notes: {
    wording: { instruction: 'Slide 2: say it sorts the inbox in one go', stageTag: 'writer', calls: [{ tool: 'set', input: { path: 'slides/s2/headline', value: 'Sort your inbox in one go' } }] },
    visual: { instruction: 'Another photo on the second tip', stageTag: 'photos', calls: [{ tool: 'find', input: { target: { element: 's3' } } }] },
    remake: { instruction: 'Replace the second tip with the vector search one', stageTag: 'tips', calls: [{ tool: 'swap_item', input: { target: { element: 's3' }, topic: 'vector search' } }] },
  },
  paid: { tool: 'write', input: { target: { element: 's1' }, brief: 'new hook' } },
  signBucket: 'social-slides', // lib/field-notes/live.ts: slides = mediaBucket(SLIDE_BUCKET)
  sampleKey: 'field-notes/fn-7/slide-02.jpg',
  worker: 'social',
};
