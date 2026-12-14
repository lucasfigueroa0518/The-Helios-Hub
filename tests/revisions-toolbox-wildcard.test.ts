/**
 * The shared toolbox's proof (TOOLBOX.md "Proof"): a Wildcard-shaped type defined here, in the test. A source
 * Instagram post is re-visualized as a Helios post (slides of headline, body, photo and design HTML, and a caption).
 * Its adapter is small and in memory; its ONLY engine of its own is `remake`. Every other tool comes from the
 * toolbox: set, write (general writer), find (general photo finder), design (general designer), swap_item (its
 * remake), arrange (its own method, or absent), browse, plus the agent's guards (snapshot, money-line OK, render/look
 * before report, undo) through the real agent loop. Offline: every model call is a stub (CLAUDE.md Rule 1).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import type { Query } from '@/lib/social/store/pg';

import { runAgentMessage, type AgentBlock, type AgentClient, type AgentRequest } from '@/lib/revisions/agent';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import { okMessage, undoMessage, type EngineDeps } from '@/lib/revisions/engine';
import type { KitCtx, RevisionKit, Snapshot, Target, ToolResult } from '@/lib/revisions/kit';
import { clearRegistryForTest, kitCoverageGaps, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { claimNextRequested, createRequest, getRequest, toolCallsOf } from '@/lib/revisions/store';
import type { PostSnapshot, RevisionRow } from '@/lib/revisions/types';
import { createKit, type ElementDef, type FieldDef, type MessagesCreate, type PhotoFinder, type TypeAdapter } from '@/lib/revisions/toolbox';

import { setupRevisionsDb } from './fixtures/revisions/pglite';

// ── The Wildcard-shaped type ──────────────────────────────────────────────────────────────────────────────────────

type Photo = { src: string; credit: string };
type Slide = { id: string; headline: string; body: string; photo: Photo | null; design: string | null };
type Source = { url: string; author: string; slides: { text: string; image: string }[] };
type Recipe = { source: Source; slides: Slide[]; caption: { text: string; locked: boolean } };
type Trend = { url: string; title: string; author: string; slides: { text: string; image: string }[] };

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const refs = { postId: 'w1' };

const TRENDS: Trend[] = [
  { url: 'https://instagram.com/p/robots-fold-laundry', title: 'Robots fold laundry at home', author: '@homebots', slides: [{ text: 'A robot folds a shirt', image: 'https://img.test/a.jpg' }, { text: 'It took two years', image: 'https://img.test/b.jpg' }] },
  { url: 'https://instagram.com/p/chip-shortage-ends', title: 'The chip shortage is over', author: '@chipwatch', slides: [{ text: 'Fabs are full again', image: 'https://img.test/c.jpg' }] },
];

function startRecipe(): Recipe {
  return {
    source: { url: 'https://instagram.com/p/origami-ai', author: '@paperlab', slides: [{ text: 'An AI folds paper cranes', image: 'https://img.test/o1.jpg' }, { text: 'Trained on 10k videos', image: 'https://img.test/o2.jpg' }] },
    slides: [
      { id: 's1', headline: 'AI learned origami', body: 'A model folds paper cranes from video alone.', photo: { src: 'https://img.test/o1.jpg', credit: '@PAPERLAB' }, design: null },
      { id: 's2', headline: 'Ten thousand videos', body: 'It watched 10k folding videos to learn.', photo: { src: 'https://img.test/o2.jpg', credit: '@PAPERLAB' }, design: null },
      { id: 's3', headline: 'What it means', body: 'Hands-on skills are next for robots.', photo: null, design: null },
    ],
    caption: { text: 'AI learned origami / Ten thousand videos / What it means\n\nInspired by @paperlab', locked: false },
  };
}

type Opts = { arrange?: boolean; remakeUsd?: number; status?: PostSnapshot['status']; guard?: () => string | null };

function wildcard(o: Opts = {}) {
  const store = { status: o.status ?? ('review' as PostSnapshot['status']), recipe: startRecipe(), files: ['s1-v0.png', 's2-v0.png', 's3-v0.png'] };
  const calls = { writes: 0, render: 0, remake: [] as { target: Target; topic?: string; url?: string; item?: unknown }[], unschedule: 0 };
  let version = 0;
  const slide = (r: Recipe, id: string) => r.slides.find((s) => s.id === id)!;

  const slideFields = (s: Slide): FieldDef<Recipe>[] => {
    const el = `slide-${s.id}`;
    return [
      { path: `slides/${s.id}/headline`, kind: 'text', max: 60, limit: '≤ 60 characters', what: 'words', element: el, facts: true, caption: true, get: (r) => slide(r, s.id).headline, apply: (r, v) => ((slide(r, s.id).headline = String(v)), null) },
      { path: `slides/${s.id}/body`, kind: 'text', max: 220, limit: '≤ 220 characters', what: 'words', element: el, facts: true, get: (r) => slide(r, s.id).body, apply: (r, v) => ((slide(r, s.id).body = String(v)), null) },
      {
        path: `slides/${s.id}/photo`,
        kind: 'media',
        what: 'media',
        element: el,
        get: (r) => slide(r, s.id).photo,
        apply: (r, v) => {
          if (v === null) return (slide(r, s.id).photo = null), null;
          const p = typeof v === 'string' ? { src: v, credit: 'SUPPLIED' } : { src: String((v as Photo).src), credit: String((v as Photo).credit ?? '') };
          if (!p.credit) return 'a photo needs its credit';
          slide(r, s.id).photo = p;
          return null;
        },
      },
      { path: `slides/${s.id}/design`, kind: 'text', what: 'look', element: el, design: true, get: (r) => slide(r, s.id).design ?? '', apply: (r, v) => ((slide(r, s.id).design = String(v) || null), null) },
    ];
  };

  const elements = (r: Recipe): ElementDef<Recipe>[] => [
    {
      id: 'source',
      kind: 'source',
      label: 'Source post',
      fields: [{ path: 'source/url', kind: 'text', what: 'words', element: 'source', locked: 'the source post is what this remakes; swap_item picks another', get: (x) => x.source.url, apply: () => 'locked' }],
    },
    ...r.slides.map((s, i) => ({ id: `slide-${s.id}`, kind: 'slide', label: `Slide ${i + 1}`, fields: slideFields(s) })),
    {
      id: 'caption',
      kind: 'caption',
      label: 'Caption',
      fields: [
        { path: 'caption/text', kind: 'text', max: 2200, limit: '≤ 2,200 characters', what: 'words', element: 'caption', facts: true, captionText: true, get: (x) => x.caption.text, apply: (x, v) => ((x.caption.text = String(v)), null) },
        { path: 'caption/locked', kind: 'bool', what: 'words', element: 'caption', get: (x) => x.caption.locked, apply: (x, v) => ((x.caption.locked = Boolean(v)), null) },
      ],
    },
  ];

  const adapter: TypeAdapter<Recipe> = {
    vertical: 'carousels', // the DB's revisions rows take a known vertical; the type is Wildcard-shaped all the same
    label: 'Wildcard',
    stageTags: ['remake', 'copy_write', 'photo_pick', 'design'],
    guide: { steps: 'A trending post is chosen, read, and re-made as Helios slides.', design: 'Dark canvas, orange and green only.', rules: 'Headlines are short.', fields: 'slides/<id>/headline, body, photo, design; caption/text.' },

    load: async () => ({ status: store.status, recipe: copy(store.recipe), files: [...store.files] }),
    async write(_ctx, next, prev) {
      if (store.status !== 'review') return `the post is ${store.status}`;
      if (JSON.stringify(store.recipe) !== JSON.stringify(prev)) return 'the post changed while this ran';
      store.recipe = copy(next);
      calls.writes += 1;
      return null;
    },
    elements,
    resolveTarget(r, t) {
      const el = t.element ?? '';
      const m = /^slide-(\w+)$/.exec(el) ?? /^slides\/(\w+)/.exec(t.path ?? '');
      if (m && r.slides.some((s) => s.id === m[1])) return { element: `slide-${m[1]}`, ...(t.path ? { path: t.path } : {}) };
      if (el === 'caption' || (t.path ?? '').startsWith('caption')) return { element: 'caption', ...(t.path ? { path: t.path } : {}) };
      if (el === 'source') return { element: 'source' };
      return null;
    },
    guard: (_ctx, _r, _tool) => o.guard?.() ?? null,
    caption: {
      get: (r) => r.caption,
      set: (r, text, locked) => void (r.caption = { text, locked }),
      rebuild: (_ctx, r) => `${r.slides.map((s) => s.headline).join(' / ')}\n\nInspired by ${r.source.author}`,
    },

    snapshot: async (): Promise<Snapshot> => ({ recipe: copy(store.recipe), files: [...store.files] }),
    restore: async (_q, _refs, snap) => {
      store.recipe = copy(snap.recipe as Recipe);
      store.files = [...snap.files];
    },
    render: async (_ctx, touched) => {
      calls.render += 1;
      version += 1;
      const ids = new Set(touched.map((t) => t.element));
      const all = touched.some((t) => t.what === 'structure' || t.element === 'post');
      store.files = store.recipe.slides.map((s) => (all || ids.has(`slide-${s.id}`) ? `${s.id}-v${version}.png` : (store.files.find((f) => f.startsWith(`${s.id}-`)) ?? `${s.id}-v${version}.png`)));
      return { files: [...store.files], images: store.files.map((f) => `https://render.test/${f}`) };
    },
    view: async () => store.files.map((f) => `https://render.test/${f}`),
    factCheck: async () => ({ hard: store.recipe.slides.some((s) => /WRONG/.test(`${s.headline} ${s.body}`)) ? ['a slide says something the source does not'] : [], soft: [] }),
    typeChecks: async () => ({ hard: store.recipe.slides.filter((s) => !s.headline.trim()).map((s) => `slide ${s.id} has no headline`), soft: [] }),
    unschedule: async () => {
      calls.unschedule += 1;
      store.status = 'review';
      return { ok: true, note: 'back to review' };
    },

    pools: {
      items: async (_ctx, query, limit) => TRENDS.filter((t) => !query || t.title.toLowerCase().includes(query)).slice(0, limit),
      photos: async (_ctx, _query, limit) => store.recipe.source.slides.map((s) => ({ url: s.image, text: s.text })).slice(0, limit),
    },
    engines: {
      // The type's one engine: re-visualize a source post (a whole new one from the pool, or one slide from this one).
      async remake(_ctx, i, m) {
        calls.remake.push({ target: i.target, topic: i.topic, url: i.url, item: i.item });
        m.spend(0.01);
        if (i.target.element) {
          const s = i.recipe.slides.find((x) => `slide-${x.id}` === i.target.element)!;
          const n = i.recipe.slides.indexOf(s);
          const src = i.recipe.source.slides[n] ?? i.recipe.source.slides[0]!;
          return { patch: [{ path: `slides/${s.id}/headline`, value: `Remade: ${src.text}`.slice(0, 60) }] };
        }
        const t = i.item as Trend | undefined;
        if (!t) return { ok: false, error: 'not_found', note: 'Wildcard remakes a trending post: ask for one from the pool.', spentUsd: 0 } satisfies ToolResult;
        const next = copy(i.recipe);
        next.source = { url: t.url, author: t.author, slides: t.slides };
        next.slides = t.slides.map((x, k) => ({ id: `n${k + 1}`, headline: x.text, body: `From ${t.author}.`, photo: { src: x.image, credit: t.author.toUpperCase() }, design: null }));
        next.caption = { text: `${next.slides.map((x) => x.headline).join(' / ')}\n\nInspired by ${t.author}`, locked: false };
        return { change: { next, summary: `Remade from ${t.url}.`, touched: [{ element: 'post', what: 'structure' }], factsChanged: true } };
      },
    },
    estimates: { swap_item: () => o.remakeUsd ?? 0.3 },
    rules: { minElements: 2, maxElements: 6, count: (r) => r.slides.length, unit: 'slides' },
    ...(o.arrange
      ? {
          async arrange(_ctx: KitCtx, r: Recipe, a: { op: string; target: Target; to?: number }) {
            const id = /^slide-(\w+)$/.exec(a.target?.element ?? '')?.[1];
            const i = r.slides.findIndex((s) => s.id === id);
            if (i < 0) return { ok: false, error: 'not_found', note: 'arrange needs a slide as its target.', spentUsd: 0 } as ToolResult;
            if (a.op === 'move') {
              const [s] = r.slides.splice(i, 1);
              r.slides.splice(Math.min(r.slides.length, (a.to ?? 1) - 1), 0, s!);
            } else if (a.op === 'remove') r.slides.splice(i, 1);
            else return { ok: false, error: 'not_for_this_type', note: `Wildcard slides can be moved or removed, not ${a.op}.`, spentUsd: 0 } as ToolResult;
            return { next: r, summary: `${a.op} slide ${id}`, touched: [{ element: 'post', what: 'structure' as const }] };
          },
        }
      : {}),
  };
  return { adapter, store, calls };
}

// ── Stubbed model calls (the general writer and designer, the photo finder) ─────────────────────────────────────

function fakeCreate() {
  const reqs: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const create: MessagesCreate = async (p) => {
    reqs.push(copy(p));
    // Calls name their one tool in `tools` (tool_choice is auto on Claude 5 models), so answer with that tool.
    const tool = (p.tool_choice as { name?: string } | undefined)?.name ?? (p.tools?.length === 1 ? (p.tools[0] as { name?: string }).name : undefined);
    const user = JSON.stringify(p.messages);
    let input: unknown = {};
    if (tool === 'submit_patch') {
      const paths = [...user.matchAll(/\\"path\\": \\"([^\\]+)\\"/g)].map((m) => m[1]!);
      const value = /make it long/.test(user) ? 'L'.repeat(80) : 'Tighter: AI folds cranes';
      // A path outside the part (the locked source) is dropped by the general writer before set ever sees it.
      input = { patch: [...paths.filter((x) => x.endsWith('/headline')).map((path) => ({ path, value })), { path: 'source/url', value: 'https://evil.test' }], note: 'tightened' };
    } else if (tool === 'submit_design') {
      input = { html: '<div style="width:1080px;height:1350px;background:#000;color:#ff6a00">10,000</div>', note: 'big number' };
    }
    return {
      id: `msg_${reqs.length}`,
      type: 'message',
      role: 'assistant',
      model: String(p.model),
      content: [{ type: 'tool_use', id: `tu_${reqs.length}`, name: tool ?? 'x', input }],
      stop_reason: 'tool_use',
      stop_sequence: null,
      usage: { input_tokens: 1200, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 2000 },
    } as unknown as Anthropic.Message;
  };
  return { create, reqs };
}

function fakeFinder() {
  const excludes: Set<string>[] = [];
  const find: PhotoFinder = async (need, exclude, m) => {
    excludes.push(new Set(exclude));
    m.spend(0.04);
    return { src: `https://img.test/found-${excludes.length}.jpg`, credit: 'REUTERS', kind: 'scene', ...(need.query ? {} : {}) };
  };
  return { find, excludes };
}

function kitOf(o: Opts = {}) {
  const w = wildcard(o);
  const c = fakeCreate();
  const f = fakeFinder();
  const kit = createKit(w.adapter, { create: c.create, findPhoto: f.find, designDocs: async () => 'HELIOS DESIGN SYSTEM (stub)' });
  return { ...w, kit, creates: c.reqs, excludes: f.excludes };
}

const noQuery: Query = async () => ({ rows: [] });
async function ctxOf(kit: RevisionKit, attachments: KitCtx['attachments'] = []): Promise<KitCtx & { spent: () => number }> {
  let spent = 0;
  const post = (await kit.load(noQuery, refs))!;
  return { q: noQuery, refs, post, meter: { spend: (n: number) => void (spent += n), get spent() { return spent; } }, attachments, now: () => new Date('2026-12-10T12:00:00Z'), spent: () => spent };
}
const run = <T extends keyof RevisionKit['tools']>(kit: RevisionKit, ctx: KitCtx, tool: T, args: unknown) => (kit.tools[tool] as { run(c: KitCtx, a: unknown): Promise<ToolResult> }).run(ctx, args);
const okOf = (r: ToolResult) => {
  assert.ok(r.ok, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};

// ── Every tool through createKit ────────────────────────────────────────────────────────────────────────────────

test('createKit: the tools a Wildcard adapter gets, read_post from elements(), and the ones it has none for are absent', async () => {
  const { kit } = kitOf();
  assert.deepEqual(Object.keys(kit.tools).sort(), ['browse', 'design', 'find', 'set', 'swap_item', 'write']);
  const ctx = await ctxOf(kit);
  const ids = ctx.post.view.elements.map((e) => e.id);
  assert.deepEqual(ids, ['source', 'slide-s1', 'slide-s2', 'slide-s3', 'caption']);
  const head = ctx.post.view.elements[1]!.fields[0]!;
  assert.deepEqual(head, { path: 'slides/s1/headline', kind: 'text', value: 'AI learned origami', limit: '≤ 60 characters' });
  assert.equal(ctx.post.view.elements[0]!.fields[0]!.limit, "can't be set: the source post is what this remakes; swap_item picks another");
  assert.ok(!('get' in head) && !('apply' in head) && !('facts' in head));
  const withArrange = kitOf({ arrange: true }).kit;
  assert.ok(withArrange.tools.arrange);
});

test('set: validates, refuses the locked source and the value it already has, rebuilds the unlocked caption, mirrors onto ctx.post', async () => {
  const { kit, store } = kitOf();
  const ctx = await ctxOf(kit);
  assert.match((await run(kit, ctx, 'set', { path: 'source/url', value: 'https://x.test' }) as { note: string }).note, /can't be set: the source post/);
  assert.equal((await run(kit, ctx, 'set', { path: 'slides/s1/headline', value: 'x'.repeat(61) }) as { error: string }).error, 'bad_args');
  assert.match((await run(kit, ctx, 'set', { path: 'slides/s1/headline', value: 'AI learned origami' }) as { note: string }).note, /already has that value/);
  assert.equal((await run(kit, ctx, 'set', { path: 'slides/s9/headline', value: 'x' }) as { error: string }).error, 'not_found');

  const r = okOf(await run(kit, ctx, 'set', { path: 'slides/s1/headline', value: 'Origami, by AI' }));
  assert.deepEqual(r.touched, [{ element: 'slide-s1', what: 'words' }, { element: 'caption', what: 'words' }]);
  assert.equal(r.factsChanged, true);
  assert.equal(store.recipe.slides[0]!.headline, 'Origami, by AI');
  assert.match(store.recipe.caption.text, /^Origami, by AI \/ Ten thousand videos/);
  assert.equal((ctx.post.recipe as Recipe).slides[0]!.headline, 'Origami, by AI', 'mirrored onto ctx.post.recipe');
  assert.equal(ctx.post.view.elements[1]!.fields[0]!.value, 'Origami, by AI', 'and onto the view');

  okOf(await run(kit, ctx, 'set', { path: 'caption/text', value: 'My own caption' }));
  assert.deepEqual(store.recipe.caption, { text: 'My own caption', locked: true });
  okOf(await run(kit, ctx, 'set', { path: 'slides/s2/headline', value: '10k videos' }));
  assert.equal(store.recipe.caption.text, 'My own caption', 'a locked caption is not rebuilt');
  okOf(await run(kit, ctx, 'set', { path: 'caption/locked', value: 'off' }));
  assert.match(store.recipe.caption.text, /^Origami, by AI \/ 10k videos/, 'unlocking rebuilds it');
});

test('write: the general writer, no caching, only the target\'s text fields; a field set refuses refuses the whole patch', async () => {
  const { kit, store, creates } = kitOf();
  const ctx = await ctxOf(kit);
  // An 80-character headline: set's check refuses it, so nothing is written (one validation path).
  const refused = await run(kit, ctx, 'write', { target: { element: 'slide-s2' }, brief: 'make it long' });
  assert.equal(refused.ok, false);
  assert.match((refused as { note: string }).note, /slides\/s2\/headline was refused: slides\/s2\/headline is 80 characters; it takes at most 60/);
  assert.ok(refused.spentUsd > 0, 'what the call cost is still said');
  assert.equal(store.recipe.slides[1]!.headline, 'Ten thousand videos');
  const wrote = okOf(await run(kit, ctx, 'write', { target: { element: 'slide-s2' }, brief: 'tighter' }));
  assert.equal(store.recipe.slides[1]!.headline, 'Tighter: AI folds cranes');
  assert.equal(store.recipe.source.url, 'https://instagram.com/p/origami-ai', 'the path outside the part was dropped');
  assert.deepEqual(wrote.touched, [{ element: 'slide-s2', what: 'words' }, { element: 'caption', what: 'words' }]);
  assert.equal(wrote.factsChanged, true);

  const req = creates[1]!;
  assert.equal(req.model, 'claude-sonnet-5-5');
  const tools = req.tools as Anthropic.Tool[];
  const system = req.system as Anthropic.TextBlockParam[];
  assert.doesNotMatch(JSON.stringify(req), /cache_control/, 'no caching under lib/revisions');
  assert.match(system[system.length - 1]!.text, /How Wildcard posts are made/);
  assert.match(JSON.stringify(req.messages), /tighter/);
  assert.match(JSON.stringify(req.messages), /slides\/s2\/body/);
  assert.doesNotMatch(JSON.stringify(req.messages).split('THE PART TO REWRITE')[1]!, /slides\/s2\/photo/, 'only text fields are editable');

  // A writer of the type's own that keeps to its fields lands, through set.
  const w = wildcard();
  const own = createKit({ ...w.adapter, engines: { ...w.adapter.engines, writer: async (_c, i, m) => (m.spend(0.02), { patch: i.fields.filter((f) => f.path.endsWith('headline')).map((f) => ({ path: f.path, value: 'Folded by AI' })) }) } });
  const ctx2 = await ctxOf(own);
  const r = okOf(await run(own, ctx2, 'write', { target: { path: 'slides/s2/headline' }, brief: 'shorter' }));
  assert.equal(r.factsChanged, true);
  assert.equal(r.spentUsd, 0.02);
  assert.equal(w.store.recipe.slides[1]!.headline, 'Folded by AI');
  assert.equal(own.tools.write!.estimateUsd({ target: {}, brief: 'x' }, ctx2.post), 0, 'a type writer prices itself (estimates)');
  assert.equal(kit.tools.write!.estimateUsd({ target: {}, brief: 'x' }, ctx.post), 0.05, 'the general writer has its price');
});

test('find: the general finder never reuses a photo on the post; a given link goes first with its credit; design: the general designer', async () => {
  const { kit, store, excludes, creates } = kitOf();
  const ctx = await ctxOf(kit, [{ id: 'att1', kind: 'image', url: 'https://uploads.test/mine.png', name: 'mine.png' }]);
  const r = okOf(await run(kit, ctx, 'find', { target: { element: 'slide-s3' }, query: 'paper crane robot' }));
  assert.deepEqual(r.touched, [{ element: 'slide-s3', what: 'media' }]);
  assert.deepEqual(store.recipe.slides[2]!.photo, { src: 'https://img.test/found-1.jpg', credit: 'REUTERS' });
  assert.ok(excludes[0]!.has('https://img.test/o1.jpg') && excludes[0]!.has('https://img.test/o2.jpg'));
  assert.equal(r.spentUsd, 0.04);

  const given = okOf(await run(kit, ctx, 'find', { target: { element: 'slide-s1' }, attachment_id: 'att1' }));
  assert.deepEqual(store.recipe.slides[0]!.photo, { src: 'https://uploads.test/mine.png', credit: 'SUPPLIED · MINE.PNG' });
  assert.deepEqual(given.setAside, [{ rule: 'photos come through the finder, licence checked', where: 'Slide 1' }]);
  assert.equal(excludes.length, 1, 'a given photo calls no finder');
  assert.equal((await run(kit, ctx, 'find', { target: { element: 'slide-s1' }, attachment_id: 'nope' }) as { error: string }).error, 'not_found');

  const d = okOf(await run(kit, ctx, 'design', { target: { element: 'slide-s2' }, brief: 'one big number' }));
  assert.match(store.recipe.slides[1]!.design ?? '', /10,000/);
  assert.deepEqual(d.touched, [{ element: 'slide-s2', what: 'look' }]);
  assert.deepEqual(d.setAside, [{ rule: "the template's fixed design", where: 'Slide 2' }]);
  const dreq = creates[creates.length - 1]!;
  const sys = dreq.system as Anthropic.TextBlockParam[];
  assert.equal(sys.length, 1);
  assert.doesNotMatch(JSON.stringify(dreq), /cache_control/);
  assert.match(sys[0]!.text, /WILDCARD DESIGN SYSTEM[\s\S]*HELIOS DESIGN SYSTEM \(stub\)/);
  assert.match(JSON.stringify(dreq.messages), /one big number/);
  assert.equal((await run(kit, ctx, 'design', { target: { element: 'caption' }, brief: 'x' }) as { error: string }).error, 'not_for_this_type');
});

test('swap_item: its own remake, a pool pick by topic or link (whole remake), a slide re-visualized (patch), refusal copy', async () => {
  const { kit, store, calls } = kitOf();
  const ctx = await ctxOf(kit);
  const none = await run(kit, ctx, 'swap_item', { topic: 'quantum weather' });
  assert.equal((none as { error: string }).error, 'not_found');
  assert.match((none as { note: string }).note, /No waiting item matches "quantum weather". Ask the person for a link/);
  assert.equal(calls.remake.length, 0);

  const one = okOf(await run(kit, ctx, 'swap_item', { target: { element: 'slide-s2' } }));
  assert.equal(store.recipe.slides[1]!.headline, 'Remade: Trained on 10k videos');
  assert.equal(one.factsChanged, true);

  const whole = okOf(await run(kit, ctx, 'swap_item', { topic: 'laundry robots' }));
  assert.equal((calls.remake[1]!.item as Trend).url, TRENDS[0]!.url);
  assert.equal(store.recipe.source.url, TRENDS[0]!.url);
  assert.deepEqual(store.recipe.slides.map((s) => s.id), ['n1', 'n2']);
  assert.deepEqual(whole.touched, [{ element: 'post', what: 'structure' }]);
  assert.equal(whole.spentUsd, 0.01);

  okOf(await run(kit, ctx, 'swap_item', { url: 'http://www.instagram.com/p/chip-shortage-ends/' }));
  assert.equal(store.recipe.source.author, '@chipwatch', 'a link matches the pool item it names');
});

test('browse and arrange: pools and the N/A answer; arrange by the type, with the min/max house rule set aside', async () => {
  const { kit } = kitOf({ arrange: true });
  const ctx = await ctxOf(kit);
  const items = okOf(await run(kit, ctx, 'browse', { pool: 'items', query: 'CHIP', limit: 500 }));
  assert.deepEqual((items.data as Trend[]).map((t) => t.url), [TRENDS[1]!.url]);
  const music = await run(kit, ctx, 'browse', { pool: 'music' });
  assert.equal((music as { error: string }).error, 'not_for_this_type');

  const moved = okOf(await run(kit, ctx, 'arrange', { op: 'move', target: { element: 'slide-s3' }, to: 1 }));
  assert.deepEqual((ctx.post.recipe as Recipe).slides.map((s) => s.id), ['s3', 's1', 's2']);
  assert.equal(moved.setAside, undefined);
  const removed = okOf(await run(kit, ctx, 'arrange', { op: 'remove', target: { element: 'slide-s1' } }));
  assert.equal(removed.setAside, undefined);
  const below = okOf(await run(kit, ctx, 'arrange', { op: 'remove', target: { element: 'slide-s2' } }));
  assert.deepEqual(below.setAside, [{ rule: 'at least 2 slides', where: 'post' }]);
  assert.equal((await run(kit, ctx, 'arrange', { op: 'juggle', target: {} }) as { error: string }).error, 'bad_args');
  assert.equal((await run(kit, ctx, 'arrange', { op: 'split', target: { element: 'slide-s3' } }) as { error: string }).error, 'not_for_this_type');
});

test('the guard refuses every changing tool and writes nothing; a failed save leaves ctx.post as it was', async () => {
  let blocked: string | null = 'the post went to Instagram';
  const { kit, store } = kitOf({ guard: () => blocked });
  const ctx = await ctxOf(kit);
  for (const [tool, args] of [['set', { path: 'slides/s1/body', value: 'x' }], ['write', { target: { element: 'slide-s1' }, brief: 'b' }], ['find', { target: { element: 'slide-s1' } }], ['design', { target: { element: 'slide-s1' }, brief: 'b' }], ['swap_item', { target: { element: 'slide-s1' } }]] as const) {
    const r = await run(kit, ctx, tool, args);
    assert.equal(r.ok, false, tool);
    assert.match((r as { note: string }).note, /went to Instagram/, tool);
  }
  assert.equal(ctx.spent(), 0, 'nothing was paid');
  blocked = null;
  store.status = 'approved';
  const r = await run(kit, ctx, 'set', { path: 'slides/s1/body', value: 'New body' });
  assert.match((r as { note: string }).note, /could not be saved \(the post is approved\)/);
  assert.equal((ctx.post.recipe as Recipe).slides[0]!.body, 'A model folds paper cranes from video alone.');
});

// ── Coverage ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A Wildcard post has the slide-post leaves (slides of words, photo and look, a caption). */
const WILDCARD_LEAVES = TYPE_LEAVES.carousels;

test('coverage: the Wildcard kit can make every leaf a slide post has; without arrange, the structure leaf is the gap', () => {
  const gaps = (kit: RevisionKit) => WILDCARD_LEAVES.filter((leaf) => !(LEAF_TOOLS[leaf] ?? []).some((t) => !!kit.tools[t]));
  const full = kitOf({ arrange: true }).kit;
  assert.deepEqual(gaps(full), []);
  assert.deepEqual(kitCoverageGaps(full), [], 'the registry check agrees');
  assert.deepEqual(gaps(kitOf().kit), ['4.1']);
});

// ── Through the real agent loop ────────────────────────────────────────────────────────────────────────────────

let ids = 0;
const tu = (name: string, input: unknown = {}): AgentBlock => ({ type: 'tool_use', id: `tu_${++ids}`, name, input });

function script(turns: AgentBlock[][]) {
  const agentReqs: AgentRequest[] = [];
  let i = 0;
  const client: AgentClient = async (req) => {
    const usage = { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (!req.tools) return { content: [{ type: 'text', text: '{"done": ["the change"], "misses": [], "unasked": []}' }], stop_reason: 'end_turn', usage };
    agentReqs.push(copy(req));
    // The agent has no nudge limit now, so a script that runs dry must end the run, not loop it.
    if (i > turns.length + 5) throw new Error('scripted client ran out of turns');
    const turn = turns[i++] ?? [{ type: 'text', text: 'done' }];
    return { content: turn, stop_reason: 'tool_use', usage };
  };
  return { client, agentReqs };
}

const engineDeps = (q: Query): EngineDeps => ({ q, notify: async () => {}, now: () => new Date('2026-12-10T12:00:00Z') });

async function withKit(kit: RevisionKit, fn: (x: { q: Query; itemId: string }) => Promise<void>) {
  const { q, itemId } = await setupRevisionsDb();
  clearRegistryForTest();
  try {
    registerKit(kit);
    await fn({ q, itemId });
  } finally {
    restoreRegistryForTest();
  }
}

async function message(q: Query, itemId: string, client: AgentClient, instruction: string): Promise<RevisionRow> {
  await createRequest(q, { vertical: 'carousels', refs, itemId, by: 'tommy', instruction, kind: 'message' });
  const row = (await claimNextRequested(q))!;
  await runAgentMessage({ q, client, notify: async () => {}, now: () => new Date('2026-12-10T12:00:00Z') }, row);
  return (await getRequest(q, row.id))!;
}

test('agent: every tool on the Wildcard kit in one message; snapshot first, report refused until render/type_checks and a passing check; Undo puts it back', async () => {
  const w = kitOf({ arrange: true });
  const before = copy({ recipe: w.store.recipe, files: w.store.files });
  await withKit(w.kit, async ({ q, itemId }) => {
    const s = script([
      [tu('read_post'), tu('browse', { pool: 'items' }), tu('browse', { pool: 'voices' })],
      [tu('set', { path: 'slides/s1/headline', value: 'AI folds cranes now' })],
      [
        tu('cost', {
          steps: [
            { tool: 'write', args: { target: { element: 'slide-s2' }, brief: 'tighter' } },
            { tool: 'find', args: { target: { element: 'slide-s3' } } },
            { tool: 'design', args: { target: { element: 'slide-s2' }, brief: 'one big number' } },
            { tool: 'swap_item', args: { target: { element: 'slide-s1' } } },
          ],
        }),
      ],
      [
        tu('write', { target: { element: 'slide-s2' }, brief: 'tighter' }),
        tu('find', { target: { element: 'slide-s3' }, query: 'crane' }),
        tu('design', { target: { element: 'slide-s2' }, brief: 'one big number' }),
        // swap_item brings in a new item: it quotes the person asking for it (agent.ts structureRefusal).
        tu('swap_item', { target: { element: 'slide-s1' }, because: 'swap slide 1 for a new one' }),
      ],
      [tu('arrange', { op: 'move', target: { element: 'slide-s3' }, to: 1 }), tu('generate', { target: { element: 'slide-s1' }, kind: 'image', brief: 'x' })],
      [tu('report', { changes: [{ what: 'too early', errorCategory: 'other', stageTag: 'remake', tools: ['set'] }] })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Reworked the slides', errorCategory: 'wording_style', stageTag: 'remake', tools: ['set', 'find', 'design', 'swap_item', 'arrange'] }] })],
    ]);
    const row = await message(q, itemId, s.client, 'Punch it up, give slide 3 a photo and swap slide 1 for a new one');
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.deepEqual((row.snapshot as Snapshot).recipe, before.recipe, 'the snapshot is the post before the first change');

    const log = await toolCallsOf(q, row.id);
    const by = (tool: string, n = 0) => log.filter((c) => c.tool === tool)[n]!;
    assert.deepEqual(log.map((c) => c.tool), ['read_post', 'browse', 'browse', 'set', 'cost', 'write', 'find', 'design', 'swap_item', 'arrange', 'generate', 'report', 'render', 'type_checks', 'report']);
    assert.equal(by('browse', 0).ok, true);
    assert.equal(by('browse', 1).ok, false, 'no voices pool');
    assert.equal(by('set').ok, true);
    for (const t of ['write', 'find', 'design', 'swap_item', 'arrange']) assert.equal(by(t).ok, true, `${t}: ${by(t).summary}`);
    assert.equal(by('generate').ok, false);
    assert.match(by('generate').summary ?? '', /not for this type/);
    assert.equal(by('report', 0).ok, false);
    assert.match(by('report', 0).summary ?? '', /report refused: still needs render/);

    const r = w.store.recipe;
    assert.deepEqual(r.slides.map((x) => x.id), ['s3', 's1', 's2']);
    assert.equal(r.slides[2]!.headline, 'Tighter: AI folds cranes');
    assert.equal(r.slides[1]!.headline, 'Remade: An AI folds paper cranes');
    assert.deepEqual(r.slides[0]!.photo, { src: 'https://img.test/found-1.jpg', credit: 'REUTERS' });
    assert.match(r.slides[2]!.design ?? '', /10,000/);
    assert.deepEqual(row.setAside, [{ rule: "the template's fixed design", where: 'Slide 2' }]);
    assert.ok(row.spendUsd > 0);

    const undo = await undoMessage(engineDeps(q), itemId, row.id, 'tommy');
    assert.ok(undo.ok, undo.note);
    assert.deepEqual({ recipe: w.store.recipe, files: w.store.files }, before);
  });
});

test('agent: a paid step over the money line waits for the OK (free changes stay), then runs; a fact that fails is rolled back', async () => {
  const w = kitOf({ remakeUsd: 2.5 });
  await withKit(w.kit, async ({ q, itemId }) => {
    const s = script([
      [tu('set', { path: 'slides/s3/body', value: 'Hands are next.' })],
      [tu('cost', { steps: [{ tool: 'swap_item', args: { topic: 'laundry' } }] }), tu('swap_item', { topic: 'laundry', because: 'Remake it from the laundry robots post' })],
    ]);
    const first = await message(q, itemId, s.client, 'Remake it from the laundry robots post');
    assert.equal(first.status, 'waiting_ok', first.note ?? '');
    // The estimate is spent so far (the agent's own turns, a fraction of a cent here) plus the plan: $2.50 + the $0.02 fact check
    // + the visual check before any check has run (at most ~$0.02 by token count, agent.ts checkUsdOf).
    assert.ok(first.estimateUsd! >= 2.52 && first.estimateUsd! < 2.55, String(first.estimateUsd));
    assert.equal(w.store.recipe.slides[2]!.body, 'Hands are next.');
    assert.equal(w.calls.remake.length, 0, 'the paid step waited');

    assert.ok((await okMessage(engineDeps(q), itemId, first.id, 'tommy')).ok);
    const s2 = script([
      [tu('swap_item', { topic: 'laundry', because: 'Remake it from the laundry robots post' })],
      [tu('set', { path: 'slides/n1/body', value: 'It is WRONG about this.' })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Remade from the laundry robots post', errorCategory: 'other', stageTag: 'remake', tools: ['swap_item'] }] })],
    ]);
    const claimed = (await claimNextRequested(q))!;
    await runAgentMessage({ q, client: s2.client, notify: async () => {}, now: () => new Date() }, claimed);
    const done = (await getRequest(q, first.id))!;
    assert.equal(done.status, 'applied', done.note ?? '');
    assert.equal(w.store.recipe.source.url, TRENDS[0]!.url);
    assert.equal(w.store.recipe.slides[0]!.body, 'From @homebots.', 'the change that failed the fact check was undone');
    const log = await toolCallsOf(q, first.id);
    assert.equal(log.find((c) => c.tool === 'set' && /rolled back/.test(c.summary ?? ''))?.ok, false);
  });
});
