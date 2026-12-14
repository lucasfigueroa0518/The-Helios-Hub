/**
 * edit_html (agentic revision loop, Task 5): the shared tool that edits an element's HTML, and the hand-edited
 * refusal in the agent. A fake kit keeps its HTML in memory; the designer and the agent's client are stubbed.
 * Offline: no model, no paid service is ever called.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Query } from '@/lib/social/store/pg';

import { runAgentMessage, type AgentBlock, type AgentClient, type AgentRequest } from '@/lib/revisions/agent';
import { HAND_EDITED_NOTE, UNPLACED_NOTE, type HtmlStore, type KitCtx, type LoadedPost, type RevisionKit, type Snapshot } from '@/lib/revisions/kit';
import { clearRegistryForTest, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { claimNextRequested, createRequest, getRequest } from '@/lib/revisions/store';
import { adapterElementOf, editHtmlTool, viewElementOf, withHtml, type HtmlDesigner } from '@/lib/revisions/toolbox/tools/edit_html';

import { setupRevisionsDb } from './fixtures/revisions/pglite';

const refs = { postId: 'p1' };
type Slide = { headline: string; photo: string; html?: string };
type Recipe = { slides: Slide[]; caption: string; handEdited: string[] };

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const templateHtml = (s: Slide) => `<style>.h{color:#fff}</style><div class="h">${s.headline}</div><img src="{{photo}}">`;

/**
 * The kit's own target grammar, as a toolbox adapter has it: `slide:N` (1-based) is an alias of `slide-(N-1)`,
 * write and design default to slide 1, and `slides/N/customDesign` is served by field() but not listed in the view.
 */
const adapter = {
  elements: (r: Recipe) => [
    ...r.slides.map((_, i) => ({ id: `slide-${i}`, kind: 'slide', label: `Slide ${i + 1}`, fields: [{ path: `slides/${i}/headline` }, { path: `slides/${i}/photo` }] })),
    { id: 'caption', kind: 'caption', label: 'Caption', fields: [{ path: 'caption' }] },
  ],
  resolveTarget: (r: Recipe, t: { element?: string; path?: string }) => {
    const alias = /^slide:(\d+)$/.exec(t.element ?? '');
    if (alias) return Number(alias[1]) - 1 < r.slides.length ? { element: `slide-${Number(alias[1]) - 1}` } : null;
    if (t.element) return /^slide-\d+$|^caption$/.test(t.element) ? { element: t.element } : null;
    const m = /^slides\/(\d+)\//.exec(t.path ?? '');
    if (m && Number(m[1]) < r.slides.length) return { element: `slide-${m[1]}`, path: t.path };
    return t.path === 'caption' ? { element: 'caption', path: 'caption' } : null;
  },
  defaultTarget: (tool: string) => (tool === 'write' || tool === 'design' ? { element: 'slide-0' } : null),
  field: (_r: Recipe, p: string) => (/^slides\/\d+\/customDesign$/.test(p) ? { path: p } : null),
};

function fakeKit(o: { html?: boolean; designSystem?: string | ((post: LoadedPost) => string) } = {}) {
  const post = { status: 'review' as const, recipe: { slides: [{ headline: 'Old headline', photo: 'a.jpg' }, { headline: 'Second', photo: 'b.jpg' }], caption: 'cap', handEdited: [] } as Recipe, files: ['s0.png', 's1.png'] };
  const calls = { set: [] as string[], find: 0 };
  const loaded = (): LoadedPost => ({
    status: post.status,
    recipe: copy(post.recipe),
    files: [...post.files],
    view: {
      vertical: 'carousels',
      status: post.status,
      elements: [
        ...post.recipe.slides.map((s, i) => ({
          id: `slide-${i}`,
          kind: 'slide',
          label: `Slide ${i + 1}`,
          fields: [
            { path: `slides/${i}/headline`, kind: 'text' as const, value: s.headline },
            { path: `slides/${i}/photo`, kind: 'media' as const, value: s.photo },
          ],
        })),
        { id: 'caption', kind: 'caption', label: 'Caption', fields: [{ path: 'caption', kind: 'text' as const, value: post.recipe.caption }] },
      ],
    },
  });
  const slideOf = (element: string) => post.recipe.slides[Number(/^slide-(\d+)$/.exec(element)?.[1] ?? -1)];
  const store: HtmlStore = {
    elements: (p) => (p.recipe as Recipe).slides.map((_, i) => `slide-${i}`),
    elementOf: adapterElementOf(adapter as never),
    htmlOf: async (_ctx, element) => {
      const s = slideOf(element)!;
      return { html: s.html ?? templateHtml(s), placeholders: ['{{photo}}'], language: 'html' };
    },
    save: async (_ctx, element, html) => {
      slideOf(element)!.html = html;
      if (!post.recipe.handEdited.includes(element)) post.recipe.handEdited.push(element);
      return { ok: true, summary: `saved ${element}`, touched: [{ element, what: 'look' }], spentUsd: 0 };
    },
    handEdited: (p) => new Set((p.recipe as Recipe).handEdited),
    // A null clear of the custom design is open; new HTML through set is not.
    stillOpen: (path, value) => /\/photo$/.test(path) || path === 'caption' || (/\/customDesign$/.test(path) && value === null),
  };
  const kit: RevisionKit = {
    vertical: 'carousels',
    label: 'Fake carousels',
    stageTags: ['copy_write', 'design'],
    guide: { steps: 'S', design: 'D', rules: 'R', fields: 'F' },
    load: async () => loaded(),
    snapshot: async (): Promise<Snapshot> => ({ recipe: copy(post.recipe), files: [...post.files] }),
    restore: async (_q, _r, snap) => {
      post.recipe = copy(snap.recipe as Recipe);
      post.files = [...snap.files];
    },
    tools: {
      set: {
        estimateUsd: () => 0,
        async run(_ctx, a) {
          calls.set.push(a.path);
          const d = /^slides\/(\d+)\/customDesign$/.exec(a.path);
          if (d) {
            const s = post.recipe.slides[Number(d[1])]!;
            if (a.value === null) {
              delete s.html;
              post.recipe.handEdited = post.recipe.handEdited.filter((e) => e !== `slide-${d[1]}`);
            } else s.html = String(a.value);
            return { ok: true, summary: `set ${a.path}`, touched: [{ element: `slide-${d[1]}`, what: 'look' }], spentUsd: 0 };
          }
          const m = /^slides\/(\d+)\/(headline|photo)$/.exec(a.path);
          if (m) post.recipe.slides[Number(m[1])]![m[2] as 'headline' | 'photo'] = String(a.value);
          else if (a.path === 'caption') post.recipe.caption = String(a.value);
          else return { ok: false, error: 'not_found', note: 'no such path', spentUsd: 0 };
          return { ok: true, summary: `set ${a.path}`, touched: [{ element: m ? `slide-${m[1]}` : 'caption', what: 'words' }], spentUsd: 0 };
        },
      },
      // Free here so the refusal, not the money line, is what the agent meets.
      write: { estimateUsd: () => 0, run: async () => ({ ok: true, summary: 'wrote', touched: [{ element: 'slide-0', what: 'words' }], spentUsd: 0 }) },
      design: { estimateUsd: () => 0, run: async () => ({ ok: true, summary: 'designed', touched: [{ element: 'slide-0', what: 'look' }], spentUsd: 0 }) },
      find: {
        estimateUsd: () => 0,
        async run(_ctx, a) {
          calls.find += 1;
          const el = a.target.element ?? 'slide-0';
          slideOf(el)!.photo = 'found.jpg';
          return { ok: true, summary: 'found a photo', touched: [{ element: el, what: 'media' }], spentUsd: 0 };
        },
      },
    },
    factCheck: async () => ({ hard: [], soft: [] }),
    typeChecks: async () => ({ hard: [], soft: [] }),
    render: async () => ({ files: [...post.files], images: ['https://example.test/s0.png'] }),
    view: async () => ['https://example.test/s0.png'],
    unschedule: async () => ({ ok: true, note: '' }),
  };
  const designed: Parameters<HtmlDesigner>[0][] = [];
  const designer: HtmlDesigner = async (input, m) => {
    designed.push(input);
    m.spend(0.05);
    return { html: `<div class="h">Designed</div><img src="{{photo}}">` };
  };
  if (o.html !== false) withHtml(kit, store, designer, o.designSystem ?? 'DESIGN SYSTEM', 0.12);
  return { kit, post, store, calls, designed, designer, loaded };
}

const ctxOf = (post: LoadedPost): KitCtx & { spent: number } => {
  const meter = {
    spent: 0,
    spend(usd: number) {
      meter.spent += usd;
    },
  };
  return { q: null as never, refs, post, meter, attachments: [], now: () => new Date('2026-12-13T12:00:00Z'), get spent() {
    return meter.spent;
  } };
};

test('edit_html with html saves and marks hand-edited', async () => {
  const f = fakeKit();
  const tool = f.kit.tools.edit_html!;
  const args = { target: { element: 'slide-0' }, html: '<div class="h">Old headline</div><img src="{{photo}}" style="border-radius:24px">' };
  assert.equal(tool.estimateUsd(args, f.loaded()), 0);
  const r = await tool.run(ctxOf(f.loaded()), args);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.touched, [{ element: 'slide-0', what: 'look' }]);
  assert.equal(r.spentUsd, 0);
  assert.equal(f.post.recipe.slides[0]!.html, args.html);
  assert.deepEqual([...f.store.handEdited(f.loaded())], ['slide-0']);
  assert.equal(f.designed.length, 0, 'html as is never calls the designer');
});

test('edit_html with brief calls the designer with the current HTML', async () => {
  const f = fakeKit();
  const tool = f.kit.tools.edit_html!;
  const args = { target: { path: 'slides/0/headline' }, brief: 'round the photo corners' };
  assert.equal(tool.estimateUsd(args, f.loaded()), 0.12);
  const ctx = ctxOf(f.loaded());
  const r = await tool.run(ctx, args);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(f.designed.length, 1);
  assert.deepEqual({ ...f.designed[0], ctx: undefined }, { designSystem: 'DESIGN SYSTEM', brief: 'round the photo corners', current: templateHtml(f.post.recipe.slides[0]!), placeholders: ['{{photo}}'], language: 'html', element: 'slide-0', ctx: undefined });
  assert.equal(r.spentUsd, 0.05);
  assert.equal(ctx.spent, 0.05);
  assert.match(f.post.recipe.slides[0]!.html!, /Designed/);
});

test('fresh brief omits current', async () => {
  const f = fakeKit();
  const r = await f.kit.tools.edit_html!.run(ctxOf(f.loaded()), { target: { element: 'slide-1' }, brief: 'start over: a big number', fresh: true });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(f.designed.length, 1);
  assert.ok(!('current' in f.designed[0]!), 'a fresh redraw never sees the current HTML');
  assert.deepEqual(f.designed[0]!.placeholders, ['{{photo}}']);
});

test('edit_html needs exactly one of html and brief', async () => {
  const f = fakeKit();
  const tool = f.kit.tools.edit_html!;
  for (const a of [{ target: { element: 'slide-0' } }, { target: { element: 'slide-0' }, html: '<div>x {{photo}}</div>', brief: 'y' }, { target: { element: 'slide-0' }, html: '<div>x {{photo}}</div>', fresh: true }]) {
    const r = await tool.run(ctxOf(f.loaded()), a);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.error, 'bad_args', JSON.stringify(a));
  }
  const r = await tool.run(ctxOf(f.loaded()), { target: { element: 'caption' }, html: '<div>x</div>' });
  assert.equal(!r.ok && r.error, 'not_found', 'the caption has no HTML');
  assert.equal(f.post.recipe.handEdited.length, 0);
});

test('changed visible text sets factsChanged', async () => {
  const f = fakeKit();
  const tool = f.kit.tools.edit_html!;
  const same = await tool.run(ctxOf(f.loaded()), { target: { element: 'slide-0' }, html: '<style>.h{color:#f80}</style><div class="h">Old headline</div><img src="{{photo}}">' });
  assert.ok(same.ok && !same.factsChanged, 'a look-only edit is not a fact change');
  const changed = await tool.run(ctxOf(f.loaded()), { target: { element: 'slide-0' }, html: '<div class="h">Up 40% this year</div><img src="{{photo}}">' });
  assert.ok(changed.ok && changed.factsChanged, JSON.stringify(changed));
  assert.equal(tool.checksFacts?.({ target: { element: 'slide-0' }, html: 'x' }, f.loaded()), true, 'cost prices the fact check');
});

test('placeholder missing is bad_args', async () => {
  const f = fakeKit();
  const tool = f.kit.tools.edit_html!;
  const r = await tool.run(ctxOf(f.loaded()), { target: { element: 'slide-0' }, html: '<div class="h">No photo now</div>' });
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error, 'bad_args');
  assert.match(!r.ok ? r.note : '', /\{\{photo\}\}/);
  const s = await tool.run(ctxOf(f.loaded()), { target: { element: 'slide-0' }, html: '<div>x</div><img src="{{photo}}"><script>alert(1)</script>' });
  assert.equal(!s.ok && s.error, 'bad_args');
  assert.match(!s.ok ? s.note : '', /script/);
  // A designer's result goes through the same check.
  f.kit.tools.edit_html = editHtmlTool(f.store, async () => ({ html: '<div>lost the photo</div>' }), 'DS', 0.12);
  const d = await f.kit.tools.edit_html.run(ctxOf(f.loaded()), { target: { element: 'slide-0' }, brief: 'simpler' });
  assert.equal(!d.ok && d.error, 'bad_args');
  assert.equal(f.post.recipe.slides[0]!.html, undefined, 'nothing was saved');
  assert.equal(f.post.recipe.handEdited.length, 0);
});

test('Undo restores the template', async () => {
  const f = fakeKit();
  const snap = await f.kit.snapshot(null as never, refs);
  const r = await f.kit.tools.edit_html!.run(ctxOf(f.loaded()), { target: { element: 'slide-0' }, html: '<div class="h">Hand made</div><img src="{{photo}}">' });
  assert.ok(r.ok);
  assert.equal(f.store.handEdited(f.loaded()).size, 1);
  await f.kit.restore(null as never, refs, snap);
  assert.equal(f.store.handEdited(f.loaded()).size, 0);
  const back = await f.store.htmlOf(ctxOf(f.loaded()), 'slide-0');
  assert.ok(!('ok' in back));
  assert.equal(back.html, templateHtml(f.post.recipe.slides[0]!));
});

// ---- Through the agent ----

let ids = 0;
const tu = (name: string, input: unknown = {}): AgentBlock => ({ type: 'tool_use', id: `tu_${++ids}`, name, input });

function stub(turns: AgentBlock[][]) {
  const agentReqs: AgentRequest[] = [];
  let i = 0;
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const client: AgentClient = async (req) => {
    if (!req.tools) return { content: [{ type: 'text', text: JSON.stringify({ done: ['Slide 1 changed'], misses: [], unasked: [] }) }], stop_reason: 'end_turn', usage };
    agentReqs.push(JSON.parse(JSON.stringify(req)));
    if (i > turns.length + 5) throw new Error('scripted client ran out of turns');
    const turn = turns[i++] ?? [{ type: 'text', text: 'done' }];
    return { content: turn, stop_reason: turn.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage };
  };
  return { client, agentReqs };
}

/** Each tool_use's result in the last request, by tool name and call order. */
function results(s: { agentReqs: AgentRequest[] }): { name: string; content: string; error: boolean }[] {
  const blocks = s.agentReqs[s.agentReqs.length - 1]!.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])) as { type: string; id?: string; name?: string; tool_use_id?: string; content?: unknown; is_error?: boolean }[];
  const names = new Map(blocks.filter((b) => b.type === 'tool_use').map((b) => [b.id!, b.name!]));
  return blocks.filter((b) => b.type === 'tool_result').map((b) => ({ name: names.get(b.tool_use_id!) ?? '?', content: JSON.stringify(b.content), error: !!b.is_error }));
}

async function runWith(kit: RevisionKit, turns: AgentBlock[][]) {
  const { q, itemId } = await setupRevisionsDb();
  clearRegistryForTest();
  try {
    registerKit(kit);
    const s = stub(turns);
    const r = await createRequest(q as Query, { vertical: 'carousels', refs, itemId, by: 'tommy', instruction: 'Round the photo on slide 1', kind: 'message' });
    const row = (await claimNextRequested(q))!;
    assert.equal(row.id, r.id);
    await runAgentMessage({ q, client: s.client, notify: async () => {}, now: () => new Date('2026-12-13T12:00:00Z') }, row);
    return { s, row: (await getRequest(q, row.id))! };
  } finally {
    restoreRegistryForTest();
  }
}

const REPORT = { changes: [{ what: 'Slide 1 changed', errorCategory: 'layout', stageTag: 'design', tools: ['edit_html'] }] };

test('set on a hand-edited element\'s words is refused and points to edit_html', async () => {
  const f = fakeKit();
  const { s } = await runWith(f.kit, [
    [tu('edit_html', { target: { element: 'slide-0' }, html: '<div class="h">Old headline</div><img src="{{photo}}" style="border-radius:24px">' })],
    [tu('set', { path: 'slides/0/headline', value: 'New words' }), tu('set', { path: 'slides/1/headline', value: 'Other slide' })],
    [tu('write', { target: { element: 'slide-0' }, brief: 'shorter' }), tu('design', { target: { path: 'slides/0/headline' }, brief: 'bigger' })],
    [tu('render')],
    [tu('type_checks')],
    [tu('report', REPORT)],
  ]);
  const out = results(s);
  const sets = out.filter((r) => r.name === 'set');
  assert.equal(sets[0]!.error, true);
  assert.ok(sets[0]!.content.includes(HAND_EDITED_NOTE), sets[0]!.content);
  assert.ok(sets[0]!.content.includes('bad_args'));
  assert.equal(sets[1]!.error, false, 'a slide that is not hand-edited still takes set');
  for (const r of out.filter((x) => x.name === 'write' || x.name === 'design')) assert.ok(r.content.includes(HAND_EDITED_NOTE), r.content);
  assert.deepEqual(f.calls.set, ['slides/1/headline'], 'the refused set never reached the kit');
  assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline');
});

test('find still works on a hand-edited element', async () => {
  const f = fakeKit();
  const { s } = await runWith(f.kit, [
    [tu('edit_html', { target: { element: 'slide-0' }, html: '<div class="h">Old headline</div><img src="{{photo}}" style="border-radius:24px">' })],
    [tu('find', { target: { element: 'slide-0' }, query: 'a city at night' }), tu('set', { path: 'slides/0/photo', value: 'mine.jpg' })],
    [tu('render')],
    [tu('type_checks')],
    [tu('report', REPORT)],
  ]);
  const out = results(s);
  assert.equal(out.find((r) => r.name === 'find')!.error, false);
  assert.equal(out.find((r) => r.name === 'set')!.error, false, 'a path the store keeps open still takes set');
  assert.equal(f.calls.find, 1);
  assert.equal(f.post.recipe.slides[0]!.photo, 'mine.jpg');
});

test('a kit without html answers not_for_this_type', async () => {
  const f = fakeKit({ html: false });
  assert.equal(f.kit.html, undefined);
  const { s } = await runWith(f.kit, [
    [tu('edit_html', { target: { element: 'slide-0' }, html: '<div>x {{photo}}</div>' })],
    [tu('set', { path: 'slides/0/headline', value: 'New words' })],
    [tu('render')],
    [tu('type_checks')],
    [tu('report', REPORT)],
  ]);
  const out = results(s);
  const e = out.find((r) => r.name === 'edit_html')!;
  assert.equal(e.error, true);
  assert.ok(e.content.includes('not_for_this_type'), e.content);
  assert.equal(out.find((r) => r.name === 'set')!.error, false, 'no html store: nothing is hand-edited');
});

test('edit_html resolves its target the kit\'s way: an alias, an unnormalized path', async () => {
  const f = fakeKit();
  const tool = f.kit.tools.edit_html!;
  const a = await tool.run(ctxOf(f.loaded()), { target: { element: 'slide:2' }, html: '<div class="h">Two</div><img src="{{photo}}">' });
  assert.ok(a.ok, JSON.stringify(a));
  assert.deepEqual(a.touched, [{ element: 'slide-1', what: 'look' }]);
  const b = await tool.run(ctxOf(f.loaded()), { target: { path: '/slides/0/headline/' }, html: '<div class="h">One</div><img src="{{photo}}">' });
  assert.ok(b.ok, JSON.stringify(b));
  assert.deepEqual([...f.store.handEdited(f.loaded())].sort(), ['slide-0', 'slide-1']);
});

test('withHtml takes the design system as text or read from the post', async () => {
  const fixed = fakeKit();
  await fixed.kit.tools.edit_html!.run(ctxOf(fixed.loaded()), { target: { element: 'slide-0' }, brief: 'warmer' });
  assert.equal(fixed.designed[0]!.designSystem, 'DESIGN SYSTEM');
  const perPost = fakeKit({ designSystem: (post) => `LOOK FOR ${(post.recipe as Recipe).caption}` });
  await perPost.kit.tools.edit_html!.run(ctxOf(perPost.loaded()), { target: { element: 'slide-0' }, brief: 'warmer' });
  assert.equal(perPost.designed[0]!.designSystem, 'LOOK FOR cap');
});

test('viewElementOf normalizes paths and knows only the view', () => {
  const f = fakeKit();
  const post = f.loaded();
  assert.equal(viewElementOf(post, { path: '/slides/1/photo/' }, 'set'), 'slide-1');
  assert.equal(viewElementOf(post, { element: 'slide-0' }, 'write'), 'slide-0');
  assert.equal(viewElementOf(post, { element: 'nope' }, 'write'), null);
  assert.equal(viewElementOf(post, undefined, 'write'), null);
});

test('the refusal resolves like the kit: defaults, unnormalized paths, fields outside the view, aliases, unplaced targets; a null clear is open', async () => {
  const f = fakeKit();
  const { s } = await runWith(f.kit, [
    [tu('edit_html', { target: { element: 'slide-0' }, html: '<div class="h">Old headline</div><img src="{{photo}}" style="border-radius:24px">' })],
    // (a) no target: write and design default to slide 1, which is hand-edited.
    [tu('write', { brief: 'shorter' }), tu('design', { brief: 'bigger' })],
    // (b) an unnormalized path, (c) a field served outside the view (new HTML through set), (d) an alias of slide 1.
    [tu('set', { path: '/slides/0/headline/', value: 'x' }), tu('set', { path: 'slides/0/customDesign', value: '<div>x {{photo}}</div>' }), tu('write', { target: { element: 'slide:1' }, brief: 'shorter' })],
    // A target the kit can't place, while the post has hand-edited elements.
    [tu('set', { path: 'nowhere/x', value: 'y' })],
    // Clearing the custom design with null is open, and the slide takes set again after.
    [tu('set', { path: 'slides/0/customDesign', value: null })],
    [tu('set', { path: 'slides/0/headline', value: 'Back on the template' })],
    [tu('render')],
    [tu('type_checks')],
    [tu('report', REPORT)],
  ]);
  const out = results(s).filter((r) => r.name !== 'render' && r.name !== 'type_checks' && r.name !== 'report');
  const [edit, wDefault, dDefault, setSlash, setHtml, wAlias, setNowhere, clear, setAfter] = out;
  assert.equal(edit!.error, false);
  for (const r of [wDefault, dDefault, setSlash, setHtml, wAlias]) {
    assert.equal(r!.error, true, `${r!.name} ${r!.content}`);
    assert.ok(r!.content.includes(HAND_EDITED_NOTE), r!.content);
  }
  assert.equal(setNowhere!.error, true);
  assert.ok(setNowhere!.content.includes(UNPLACED_NOTE), setNowhere!.content);
  assert.equal(clear!.error, false, clear!.content);
  assert.equal(setAfter!.error, false, setAfter!.content);
  assert.deepEqual(f.calls.set, ['slides/0/customDesign', 'slides/0/headline'], 'only the clear and the set after it reached the kit');
  assert.equal(f.post.recipe.slides[0]!.headline, 'Back on the template');
  assert.deepEqual(f.post.recipe.handEdited, []);
});
