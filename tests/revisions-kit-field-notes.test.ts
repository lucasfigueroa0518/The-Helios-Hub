/**
 * Revisions that do anything: the Field Notes kit on PGlite with the real schema files plus
 * db/revisions_kit_slides_b.sql. Offline: the planner, the renderer, storage, photo bytes, the Writer, the fact
 * checker and the designer are stubs (canned tool answers). One small post: cover, three tips, follow.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildFieldNotesCaption, withSourceLinks } from '@/lib/field-notes/caption';
import type { PoolPhoto, Slide, Tip } from '@/lib/field-notes/types';
import { FACT_CHECK_TOOL_NAME, WRITER_TOOL_NAME } from '@/lib/field-notes/write/prompts';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createFieldNotesKit, type FieldNotesKitDeps } from '@/lib/revisions/kits/field-notes';
import type { FnRecipe } from '@/lib/revisions/kits/field-notes/recipe';
import type { Query } from '@/lib/social/store/pg';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const POST = '73000000-0000-4000-8000-000000000001';
const REFS = { fieldNotesPostId: POST };
const tipId = (n: number) => `73000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const photo = (n: number) => `73000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;

const tip = (n: number, o: Partial<Tip> = {}): Tip => ({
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
const TIPS = [1, 2, 3, 4, 5].map((n) => tip(n, n === 5 ? { subject: 'Vector search helper', useWithResult: 'Use vector search helper to find notes fast.', untrustedContent: 'Vector search helper finds notes fast.' } : {}));
const POOL: PoolPhoto[] = [
  ...[1, 2, 3, 4, 5].map((n): PoolPhoto => ({ photoId: photo(n), uploadedBy: 'x', uploadedAt: '2026-11-01', status: 'live', lastUsedPostSeq: null, rejectReason: null, kind: n === 1 ? 'people' : 'working', opener: n === 1 })),
  ...[6, 7, 8].map((n): PoolPhoto => ({ photoId: photo(n), uploadedBy: 'x', uploadedAt: '2026-11-01', status: 'live', lastUsedPostSeq: null, rejectReason: null, kind: n === 7 ? 'people' : 'scenery', opener: false })),
];

const block = (role: 'hand' | 'headline' | 'body', text: string) => ({ role, text, region: { x: 100, y: 500, w: 880, h: 100 }, fill: 'white' as const, darken: 0.2 });
const SLIDES: Slide[] = [
  { kind: 'cover', photoId: photo(1), blocks: [block('hand', 'field notes'), block('headline', '3 AI tips to try')] },
  ...[1, 2, 3].map((n): Slide => ({ kind: 'tip', photoId: photo(n + 1), blocks: [block('hand', 'skill'), block('headline', `Sort your inbox with tool ${n}`), block('body', `Tool ${n} sorts your inbox.`)] })),
  { kind: 'follow', photoId: photo(5), blocks: [block('hand', 'follow for more field notes'), block('headline', '@heliosgroup.ai')] },
];
const CAPTION = buildFieldNotesCaption(
  withSourceLinks([1, 2, 3].map((n) => ({ tipId: tipId(n), name: `tool-${n}`, tryIt: `npm i tool-${n}` })), TIPS),
  'fn-7',
);

// One database for the file (opening PGlite with every schema is slow); each test starts from the same rows.
let shared: Awaited<ReturnType<typeof openHubTestDb>>['pg'] | null = null;

async function seed() {
  if (!shared) {
    shared = (await openHubTestDb()).pg;
    await shared.exec(readFileSync(path.join(process.cwd(), 'db', 'revisions_kit_slides_b.sql'), 'utf8'));
  }
  const pg = shared;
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
  const q: Query = async (text, params) => ({ rows: (await pg.query(text, params as unknown[])).rows as never[] });
  return q;
}

type Opts = { writer?: (labels: string[]) => unknown; failAt?: (photoId: string, zoom: number) => boolean; unsupported?: boolean; design?: unknown };

function setup(o: Opts = {}) {
  const calls = { draw: [] as string[], html: 0, uploads: [] as string[], fetched: [] as string[], claude: [] as string[] };
  const deps: FieldNotesKitDeps = {
    drawSlide: async (input) => {
      calls.draw.push(input.photoId ?? '');
      const blocks = [...(input.label ? [block('hand', input.label)] : []), ...(input.headline ? [block('headline', input.headline)] : []), ...(input.body ? [block('body', input.body)] : [])];
      return { jpeg: Buffer.from('jpeg'), blocks, placementFailed: false, problems: [] };
    },
    planSlide: async (input, p) => ({ placementFailed: o.failAt?.(input.photoId ?? '', p.frame?.zoom ?? 1) ?? false }),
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
      let input: unknown;
      if (tool === WRITER_TOOL_NAME) input = o.writer?.(['tip-1']) ?? { slides: [{ tipId: 'tip-1', headline: 'Find any note fast', body: 'Vector search helper finds notes fast.', name: 'Vector search helper', tryIt: '' }], skipped: [] };
      else if (tool === FACT_CHECK_TOOL_NAME) input = { claims: [{ claim: 'sorts your inbox', tipId: 'x', kind: 'behavior', supported: !o.unsupported, evidence: 'sorts your inbox' }] };
      else input = o.design ?? { html: '<div class="s"><img src="{{photo}}"><h1>Sort your inbox</h1></div>', css: '.s{color:#fff}', note: 'big type' };
      return { id: 'm', type: 'message', role: 'assistant', model: 'stub', stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', id: 't', name: tool || 'submit_slide_design', input }] } as never;
    },
    price: () => 0.02,
    unschedule: async () => ({ ok: true, note: 'unscheduled' }),
  };
  return { kit: createFieldNotesKit(deps), calls };
}

async function ctxFor(kit: RevisionKit, q: Query, attachments: KitCtx['attachments'] = []): Promise<KitCtx> {
  const post = (await kit.load(q, REFS))!;
  return { q, refs: REFS, post, meter: createCostMeter(100), attachments, now: () => new Date() };
}
const recipe = async (kit: RevisionKit, q: Query) => (await kit.load(q, REFS))!.recipe as FnRecipe;
const okRes = (r: ToolResult) => {
  assert.ok(r.ok, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const statusOf = async (q: Query, id: string) => String((await q(`SELECT status FROM field_notes.tips WHERE id = $1`, [id])).rows[0]?.status);
const headline = (r: FnRecipe, id: string) => r.slides.find((s) => s.revId === id)!.blocks.find((b) => b.role === 'headline')?.text;

test('every Field Notes leaf has a tool in the kit', () => {
  const { kit } = setup();
  for (const leaf of TYPE_LEAVES.field_notes) assert.ok(LEAF_TOOLS[leaf]!.some((t) => t in kit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf]!.join(', ')}`);
  assert.equal(kit.vertical, 'field_notes');
});

test('load: stable ids, each tip slide\'s tip, name and tryIt read back from the caption, every field in the view', async () => {
  const q = await seed();
  const { kit } = setup();
  const post = (await kit.load(q, REFS))!;
  const r = post.recipe as FnRecipe;
  assert.deepEqual(r.slides.map((s) => s.revId), ['s1', 's2', 's3', 's4', 's5']);
  assert.equal(r.slides[2]!.tipId, tipId(2));
  assert.equal(r.slides[2]!.name, 'tool-2');
  assert.equal(r.slides[2]!.tryIt, 'npm i tool-2');
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  for (const p of ['slides/s1/headline', 'slides/s2/body', 'slides/s2/try_it', 'slides/s2/photo', 'slides/s2/frame_zoom', 'slides/s2/darken', 'slides/s5/handle', 'caption/text', 'caption/locked']) assert.ok(paths.includes(p), p);
});

test('set changes only the addressed field; a how-to-try field rebuilds the unlocked caption', async () => {
  const q = await seed();
  const { kit } = setup();
  const before = await recipe(kit, q);
  const r = okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s3/headline', value: 'Clear your inbox in seconds' }));
  assert.deepEqual(r.touched, [{ element: 's3', what: 'words' }]);
  let after = await recipe(kit, q);
  for (const [i, s] of after.slides.entries()) if (s.revId !== 's3') assert.deepEqual(s, before.slides[i]);
  assert.equal(headline(after, 's3'), 'Clear your inbox in seconds');
  assert.deepEqual(after.slides[2]!.blocks.filter((b) => b.role !== 'headline'), before.slides[2]!.blocks.filter((b) => b.role !== 'headline'));
  assert.equal(after.caption, before.caption);
  const r2 = okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s3/try_it', value: 'npx tool-2' }));
  assert.ok(r2.touched.some((t) => t.element === 'caption'));
  after = await recipe(kit, q);
  assert.match(after.caption, /2\. tool-2: npx tool-2/);
  assert.deepEqual(after.slideObjects, before.slideObjects);
});

test('G2: a hand-edited caption is locked; later slide edits and a render keep it', async () => {
  const q = await seed();
  const { kit } = setup();
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/text', value: 'Our words.' }));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/name', value: 'tool one' }));
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'words' }]);
  let r = await recipe(kit, q);
  assert.equal(r.caption, 'Our words.');
  assert.equal(r.captionLocked, true);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption/locked', value: false }));
  r = await recipe(kit, q);
  assert.equal(r.captionLocked, false);
  assert.match(r.caption, /1\. tool one: npm i tool-1/);
});

test('snapshot, change, restore gives the same recipe, files and tip statuses', async () => {
  const q = await seed();
  const { kit } = setup();
  const snap = await kit.snapshot(q, REFS);
  okRes(await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: 's3' } }));
  okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'move', target: { element: 's4' }, to: 2 }));
  await kit.render(await ctxFor(kit, q), [{ element: 's3', what: 'words' }]);
  assert.equal(await statusOf(q, tipId(2)), 'candidate');
  assert.equal(await statusOf(q, tipId(4)), 'drafted');
  await kit.restore(q, REFS, snap);
  const back = await kit.snapshot(q, REFS);
  assert.deepEqual(back.recipe, snap.recipe);
  assert.deepEqual(back.files, snap.files);
  assert.equal(await statusOf(q, tipId(2)), 'drafted');
  assert.equal(await statusOf(q, tipId(4)), 'candidate');
});

test('G4 render: redraws only the touched slide into a new versioned folder; the rest keep their files', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const before = await recipe(kit, q);
  // A value the field already has is refused (bad_args) by the shared set, so the edit names new words.
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s4/body', value: 'Tool 3 sorts your whole inbox.' }));
  const out = await kit.render(await ctxFor(kit, q), [{ element: 's4', what: 'words' }]);
  assert.equal(calls.draw.length, 1);
  assert.match(out.files[3]!, /^field-notes\/fn-7\/r\d+\/slide-04\.jpg$/);
  assert.notEqual(out.files[3], before.slideObjects[3]);
  for (const i of [0, 1, 2, 4]) assert.equal(out.files[i], before.slideObjects[i]);
  assert.deepEqual(calls.uploads, [out.files[3]]);
  assert.deepEqual(out.images, [`https://signed.test/${out.files[3]}`]);
  // A second render of the same slide gets yet another file name.
  const again = await kit.render(await ctxFor(kit, q), [{ element: 's4', what: 'words' }]);
  assert.notEqual(again.files[3], out.files[3]);
  // A move touches the structure: every slide is drawn again.
  okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'move', target: { element: 's4' }, to: 2 }));
  calls.draw.length = 0;
  await kit.render(await ctxFor(kit, q), (await recipe(kit, q)).slides.map((s) => ({ element: s.revId!, what: 'structure' as const })));
  assert.equal(calls.draw.length, 5);
});

test('find: the type\'s photo pick, reframed when the centre crop will not read', async () => {
  const q = await seed();
  // Every pool photo fails at the centre crop; reframes read.
  const { kit } = setup({ failAt: (_id, zoom) => zoom === 1 });
  const res = okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 's3' } }));
  const s = (await recipe(kit, q)).slides[2]!;
  assert.notEqual(s.photoId, photo(3));
  assert.ok(s.frame && s.frame.zoom > 1, 'a reframe is stored');
  assert.deepEqual(res.touched, [{ element: 's3', what: 'media' }]);
  // The cover asked for scenery: allowed, the face rule is set aside (soft).
  const { kit: k2 } = setup();
  const cov = okRes(await k2.tools.find!.run(await ctxFor(k2, q), { target: { element: 's1' }, query: 'scenery' }));
  assert.ok(cov.setAside?.some((x) => /faces/.test(x.rule)));
  const tc = await k2.typeChecks(await ctxFor(k2, q));
  assert.ok(tc.soft.some((x) => /faces/.test(x.rule)));
  assert.deepEqual(tc.hard, []);
});

test('G1: find takes a person-supplied photo link; render draws from it', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 's2' }, url: 'https://up.test/team.jpg' }));
  const s = (await recipe(kit, q)).slides[1]!;
  assert.equal(s.photoUrl, 'https://up.test/team.jpg');
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'media' }]);
  assert.deepEqual(calls.fetched, ['https://up.test/team.jpg']);
});

test('swap_item brings a waiting tip through the Writer (metered), rebuilds the caption and moves tip statuses', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const res = okRes(await kit.tools.swap_item!.run(ctx, { target: { element: 's3' }, topic: 'vector search' }));
  assert.deepEqual(calls.claude, [WRITER_TOOL_NAME]);
  assert.equal(res.spentUsd, 0.02);
  const r = await recipe(kit, q);
  assert.equal(r.slides[2]!.tipId, tipId(5));
  assert.equal(headline(r, 's3'), 'Find any note fast');
  assert.ok(r.tipIds.includes(tipId(5)) && !r.tipIds.includes(tipId(2)));
  assert.match(r.caption, /Vector search helper: steps at https:\/\/github\.test\/tool-5/);
  assert.equal(await statusOf(q, tipId(5)), 'drafted');
  assert.equal(await statusOf(q, tipId(2)), 'candidate');
  const bad = await kit.tools.swap_item!.run(await ctxFor(kit, q), { target: { element: 's1' } });
  assert.equal(bad.ok, false);
});

test('write: the Writer\'s free fact gate refuses a number the source does not hold; nothing changes', async () => {
  const q = await seed();
  const { kit } = setup({ writer: () => ({ slides: [{ tipId: 'tip-1', headline: 'Sort 9000 mails a minute', body: 'Tool 2 sorts your inbox.', name: 'tool-2', tryIt: 'npm i tool-2' }] }) });
  const before = await recipe(kit, q);
  const r = await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 's3' }, brief: 'punchier' });
  assert.equal(r.ok, false);
  assert.equal(r.spentUsd, 0.02);
  assert.deepEqual(await recipe(kit, q), before);
  // The cover headline is the type's own code ($0).
  const c = okRes(await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 's1' }, brief: 'new hook' }));
  assert.equal(c.spentUsd, 0);
});

test('fact check: a number not in the tip\'s source is hard; the model check runs only when the free one passes', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/headline', value: 'Sort 9000 mails a minute' }));
  let fc = await kit.factCheck(await ctxFor(kit, q), [{ element: 's2' }]);
  assert.ok(fc.hard.some((h) => /9000/.test(h)));
  assert.deepEqual(calls.claude, []);
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/headline', value: 'Sort 300 mails a minute' }));
  fc = await kit.factCheck(await ctxFor(kit, q), [{ element: 's2' }]);
  assert.deepEqual(fc.hard, []);
  assert.deepEqual(calls.claude, [FACT_CHECK_TOOL_NAME]);
  const strict = setup({ unsupported: true });
  fc = await strict.kit.factCheck(await ctxFor(strict.kit, q), [{ element: 's2' }]);
  assert.ok(fc.hard.some((h) => /unsupported/.test(h)));
});

test('type checks: house rules are soft (text colour, darkening over the cap, reframe zoom); slide count is hard', async () => {
  const q = await seed();
  const { kit } = setup();
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/text_color', value: 'off_black' }));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s3/darken', value: 0.8 }));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s4/frame_zoom', value: 1.5 }));
  const tc = await kit.typeChecks(await ctxFor(kit, q));
  for (const re of [/white/, /cap/, /1\.15/]) assert.ok(tc.soft.some((x) => re.test(x.rule)), String(re));
  assert.deepEqual(tc.hard, []);
  for (let i = 0; i < 6; i++) okRes(await kit.tools.arrange!.run(await ctxFor(kit, q), { op: 'duplicate', target: { element: 's2' } }));
  assert.ok((await kit.typeChecks(await ctxFor(kit, q))).hard.some((h) => /at most 10/.test(h)));
});

test('design: one metered call stores a custom slide; render draws its HTML; unsafe designs are refused', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const res = okRes(await kit.tools.design!.run(ctx, { target: { element: 's2' }, brief: 'huge headline, photo as a strip' }));
  assert.equal(res.spentUsd, 0.02);
  assert.match((await recipe(kit, q)).slides[1]!.customHtml!, /\{\{photo\}\}/);
  await kit.render(await ctxFor(kit, q), [{ element: 's2', what: 'look' }]);
  assert.equal(calls.html, 1);
  assert.equal(calls.draw.length, 0);
  const bad = setup({ design: { html: '<div onclick="x()"></div>', css: '' } });
  const before = await recipe(bad.kit, q);
  assert.equal((await bad.kit.tools.design!.run(await ctxFor(bad.kit, q), { target: { element: 's2' }, brief: 'x' })).ok, false);
  assert.deepEqual(await recipe(bad.kit, q), before);
});

test('tools the type has no use for say so; a post out of review is not changed', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  // Each tool the type lacks answers in the type's own words (and is not counted as coverage).
  const gen = await kit.tools.generate!.run(ctx, { target: { element: 's2' }, kind: 'image', brief: 'x' });
  assert.equal(!gen.ok && gen.note, "Field Notes uses only the team's own real photos; it makes no AI images. Use find or design.");
  const time = await kit.tools.time!.run(ctx, { op: 'place', what: 'x', at_ms: 0 });
  assert.equal(!time.ok && time.note, 'Field Notes slides are stills; there is no timeline.');
  for (const t of ['generate', 'time', 'voice', 'score'] as const) assert.ok(kit.tools[t]!.notForThisType, t);
  const split = await kit.tools.arrange!.run(ctx, { op: 'split', target: { element: 's2' } });
  assert.equal(!split.ok && split.error, 'not_for_this_type');
  await q(`UPDATE field_notes.posts SET status = 'published' WHERE id = $1`, [POST]);
  assert.equal((await kit.tools.set!.run(await ctxFor(kit, q), { path: 'slides/s2/headline', value: 'x' })).ok, false);
});

test('S3: a refused save leaves the caption lock as it was (the lock is in the same guarded update)', async () => {
  const q = await seed();
  const { kit } = setup();
  // The slides update refuses (as when a rebuild bumped render_version under it); every other statement runs.
  const refusing: Query = async (text, params) => (/SET slides = \$2::jsonb/.test(text) ? { rows: [] } : q(text, params));
  const before = await recipe(kit, q);
  assert.equal(before.captionLocked, false);
  const r = await kit.tools.set!.run(await ctxFor(kit, refusing), { path: 'caption/text', value: 'Our own words.' });
  assert.equal(r.ok, false, 'the save was refused');
  const { rows } = await q(`SELECT caption_locked FROM field_notes.posts WHERE id = $1`, [POST]);
  assert.equal((rows[0] as { caption_locked: boolean }).caption_locked, false, 'the lock did not flip on a refused save');
  assert.deepEqual(await recipe(kit, q), before);
});
