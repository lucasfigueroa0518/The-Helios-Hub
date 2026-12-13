/**
 * The shared toolbox (lib/revisions/toolbox), unit by unit: set's validation (kind, options, max, locked, already
 * that value, the caption lock and rebuild), engine patches going through set (an engine can't write what set
 * refuses), commit mirroring onto ctx.post, afterChange, the guard, pools, the meter wrapper, tool presence and
 * lazyKit. Offline: no model is called.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import type { Query } from '@/lib/social/store/pg';

import type { KitCtx, RevisionKit, ToolResult, Touched } from '@/lib/revisions/kit';
import {
  applyPatch,
  buildDesignRequest,
  buildWriterRequest,
  clampLimit,
  createKit,
  designProblems,
  isResult,
  lazyKit,
  matchesQuery,
  metered,
  pickItem,
  readWriterReply,
  realTools,
  validate,
  type ElementDef,
  type FieldDef,
  type TypeAdapter,
} from '@/lib/revisions/toolbox';

type Note = { title: string; body: string; mood: string; size: number; color: string; photo: string | null; truth: string; caption: { text: string; locked: boolean }; derived: string };

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const refs = { postId: 'n1' };
const start = (): Note => ({ title: 'Hello world', body: 'Body text', mood: 'calm', size: 3, color: '#ff6a00', photo: null, truth: 'real', caption: { text: 'Hello world!', locked: false }, derived: 'HELLO WORLD' });

function noteType(over: Partial<TypeAdapter<Note>> = {}, o: { guard?: () => string | null; failWrite?: string } = {}) {
  const store = { recipe: start() };
  const writes: { next: Note; prev: Note }[] = [];
  const f = (path: string, kind: FieldDef<Note>['kind'], key: keyof Note, extra: Partial<FieldDef<Note>> = {}): FieldDef<Note> => ({
    path,
    kind,
    what: 'words',
    element: 'note',
    get: (r) => r[key],
    apply: (r, v) => (((r as Record<string, unknown>)[key] = v), null),
    ...extra,
  });
  const elements = (): ElementDef<Note>[] => [
    {
      id: 'note',
      kind: 'note',
      label: 'The note',
      fields: [
        f('title', 'text', 'title', { max: 20, limit: '≤ 20 characters', facts: true, caption: true }),
        f('body', 'text', 'body', { facts: true }),
        f('mood', 'enum', 'mood', { options: ['calm', 'loud'], what: 'look' }),
        f('size', 'number', 'size', { what: 'look', knockOnUsd: (v) => (Number(v) > 5 ? 0.4 : 0), apply: (r, v) => (Number(v) > 9 ? 'size goes up to 9' : ((r.size = Number(v)), null)) }),
        f('color', 'color', 'color', { what: 'look' }),
        f('photo', 'media', 'photo', { what: 'media' }),
        f('truth', 'text', 'truth', { locked: 'the truth follows the draw' }),
      ],
    },
    {
      id: 'caption',
      kind: 'caption',
      label: 'Caption',
      fields: [
        { path: 'caption/text', kind: 'text', what: 'words', element: 'caption', captionText: true, get: (r) => r.caption.text, apply: (r, v) => ((r.caption.text = String(v)), null) },
        { path: 'caption/locked', kind: 'bool', what: 'words', element: 'caption', get: (r) => r.caption.locked, apply: (r, v) => ((r.caption.locked = Boolean(v)), null) },
      ],
    },
  ];
  const adapter: TypeAdapter<Note> = {
    vertical: 'field_notes',
    label: 'Notes',
    stageTags: ['write'],
    guide: { steps: 'S', design: 'D', rules: 'R', fields: 'F' },
    load: async () => ({ status: 'review', recipe: copy(store.recipe), files: [] }),
    async write(_ctx, next, prev) {
      if (o.failWrite) return o.failWrite;
      writes.push({ next: copy(next), prev: copy(prev) });
      store.recipe = copy(next);
      return null;
    },
    elements,
    resolveTarget: (_r, t) => (t.element === 'note' || t.path === 'title' || t.path === 'body' ? { element: 'note', ...(t.path ? { path: t.path } : {}) } : t.element === 'caption' ? { element: 'caption' } : null),
    guard: () => o.guard?.() ?? null,
    afterChange(_ctx, next, prev) {
      if (next.title === prev.title) return;
      next.derived = next.title.toUpperCase();
      return [{ element: 'derived', what: 'look' }];
    },
    caption: { get: (r) => r.caption, set: (r, text, locked) => void (r.caption = { text, locked }), rebuild: (_c, r) => `${r.title}!` },
    snapshot: async () => ({ recipe: copy(store.recipe), files: [] }),
    restore: async (_q, _r, s) => void (store.recipe = copy(s.recipe as Note)),
    render: async () => ({ files: [], images: [] }),
    view: async () => [],
    factCheck: async () => ({ hard: [], soft: [] }),
    typeChecks: async () => ({ hard: [], soft: [] }),
    unschedule: async () => ({ ok: true, note: '' }),
    ...over,
  };
  return { adapter, store, writes };
}

const q: Query = async () => ({ rows: [] });
async function ctxOf(kit: RevisionKit): Promise<KitCtx> {
  let spent = 0;
  return { q, refs, post: (await kit.load(q, refs))!, meter: { spend: (n) => void (spent += n), get spent() { return spent; } }, attachments: [], now: () => new Date() };
}
const set = (kit: RevisionKit, ctx: KitCtx, path: string, value: unknown) => kit.tools.set!.run(ctx, { path, value });
const note = (r: ToolResult) => (r.ok ? '' : r.note);
const err = (r: ToolResult) => (r.ok ? 'ok' : r.error);

test('validate: each kind, options, the machine limit', () => {
  const d = (kind: FieldDef<unknown>['kind'], extra: Partial<FieldDef<unknown>> = {}) => ({ path: 'p', kind, ...extra });
  assert.deepEqual(validate('abc', d('text', { max: 3 })), { value: 'abc' });
  assert.deepEqual(validate('abcd', d('text', { max: 3 })), { note: 'p is 4 characters; it takes at most 3' });
  assert.deepEqual(validate(null, d('text')), { value: '' });
  assert.deepEqual(validate({ a: 1 }, d('text')), { note: 'p takes text' });
  assert.deepEqual(validate('LOUD', d('enum', { options: ['calm', 'loud'] })), { value: 'loud' });
  assert.deepEqual(validate('quiet', d('enum', { options: ['calm', 'loud'] })), { note: 'p is one of: calm, loud' });
  assert.deepEqual(validate('-3 dB', d('number')), { value: -3 });
  assert.deepEqual(validate('x', d('number')), { note: 'p takes a number' });
  assert.deepEqual(validate('1.5s', d('time')), { value: 1500 });
  assert.deepEqual(validate(-1, d('time')), { note: 'p cannot be negative' });
  assert.deepEqual(validate('off', d('bool')), { value: false });
  assert.deepEqual(validate('maybe', d('bool')), { note: 'p is on or off' });
  assert.deepEqual(validate('#FF6A00', d('color')), { value: '#ff6a00' });
  assert.ok('note' in validate('orange', d('color')));
  assert.deepEqual(validate('orange', d('color', { options: ['orange', 'green'] })), { value: 'orange' });
  assert.deepEqual(validate({ src: 'https://a.test/x.jpg', credit: 'AP' }, d('media')), { value: { src: 'https://a.test/x.jpg', credit: 'AP' } });
  assert.ok('note' in validate({ credit: 'AP' }, d('media')));
  assert.deepEqual(validate(null, d('media')), { value: null });
  assert.ok('note' in validate(undefined, d('text')));
});

test('set: options, max, locked, the type\'s own rule, already that value, unknown path; touched and facts come from the def', async () => {
  const { adapter, store, writes } = noteType();
  const kit = createKit(adapter);
  const ctx = await ctxOf(kit);
  assert.equal(note(await set(kit, ctx, 'mood', 'quiet')), 'mood is one of: calm, loud');
  assert.equal(note(await set(kit, ctx, 'title', 'x'.repeat(21))), 'title is 21 characters; it takes at most 20');
  assert.equal(note(await set(kit, ctx, 'truth', 'fake')), "truth can't be set: the truth follows the draw");
  assert.equal(note(await set(kit, ctx, 'size', 12)), 'size: size goes up to 9');
  assert.equal(note(await set(kit, ctx, 'body', 'Body text')), 'body already has that value.');
  const missing = await set(kit, ctx, 'nope/field', 'x');
  assert.equal(err(missing), 'not_found');
  assert.match(note(missing), /There is no field nope\/field\. Fields near it: title, body/);
  assert.equal(writes.length, 0, 'nothing refused was written');

  const loud = await set(kit, ctx, 'mood', 'LOUD');
  assert.ok(loud.ok);
  assert.deepEqual(loud.touched, [{ element: 'note', what: 'look' }]);
  assert.equal(loud.factsChanged, undefined);
  assert.equal(store.recipe.mood, 'loud');
  const body = await set(kit, ctx, '/body/', 'New body');
  assert.ok(body.ok && body.factsChanged);
  assert.equal(kit.tools.set!.estimateUsd({ path: 'size', value: 7 }, ctx.post), 0.4, 'a field\'s knock-on cost is the estimate');
  assert.equal(kit.tools.set!.estimateUsd({ path: 'size', value: 2 }, ctx.post), 0);
});

test('set: the caption is rebuilt from its fields while unlocked, locked when set by hand, rebuilt again when unlocked', async () => {
  const { adapter, store } = noteType();
  const kit = createKit(adapter);
  const ctx = await ctxOf(kit);
  const t = await set(kit, ctx, 'title', 'Hi there');
  assert.ok(t.ok);
  assert.deepEqual(t.touched, [{ element: 'note', what: 'words' }, { element: 'caption', what: 'words' }, { element: 'derived', what: 'look' }]);
  assert.deepEqual(store.recipe.caption, { text: 'Hi there!', locked: false });
  assert.ok((await set(kit, ctx, 'caption/text', 'Mine')).ok);
  assert.deepEqual(store.recipe.caption, { text: 'Mine', locked: true });
  assert.ok((await set(kit, ctx, 'title', 'Again')).ok);
  assert.equal(store.recipe.caption.text, 'Mine');
  assert.ok((await set(kit, ctx, 'caption/locked', false)).ok);
  assert.deepEqual(store.recipe.caption, { text: 'Again!', locked: false });
});

test('commit: one write with (next, prev), afterChange first, mirrored onto ctx.post; a failed save or afterChange keeps everything', async () => {
  const { adapter, writes } = noteType();
  const kit = createKit(adapter);
  const ctx = await ctxOf(kit);
  const before = copy(ctx.post.recipe as Note);
  assert.ok((await set(kit, ctx, 'title', 'New')).ok);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0]!.prev, before);
  assert.equal(writes[0]!.next.derived, 'NEW', 'afterChange ran before the write');
  assert.equal((ctx.post.recipe as Note).derived, 'NEW');
  assert.equal(ctx.post.view.elements[0]!.fields[0]!.value, 'New');

  const failing = noteType({}, { failWrite: 'the post left review' });
  const k2 = createKit(failing.adapter);
  const c2 = await ctxOf(k2);
  const r = await set(k2, c2, 'title', 'New');
  assert.equal(note(r), 'the change could not be saved (the post left review), so nothing was changed');
  assert.equal((c2.post.recipe as Note).title, 'Hello world');

  const throwing = noteType({ afterChange: () => { throw new Error('tiles broke'); } });
  const k3 = createKit(throwing.adapter);
  const c3 = await ctxOf(k3);
  assert.match(note(await set(k3, c3, 'title', 'New')), /could not be finished \(tiles broke\)/);
  assert.equal(throwing.writes.length, 0);
});

test('the guard refuses before anything runs', async () => {
  let why: string | null = 'the frame went to Instagram';
  const { adapter, writes } = noteType({}, { guard: () => why });
  const kit = createKit(adapter);
  const ctx = await ctxOf(kit);
  const r = await set(kit, ctx, 'body', 'x');
  assert.equal(err(r), 'failed');
  assert.equal(note(r), 'the frame went to Instagram');
  why = null;
  assert.ok((await set(kit, ctx, 'body', 'x')).ok);
  assert.equal(writes.length, 1);
});

test('patches go through set: an engine can\'t write what set refuses, and nothing of a refused patch is kept', async () => {
  const ctx0 = await ctxOf(createKit(noteType().adapter));
  const { adapter } = noteType();
  for (const [patch, why] of [
    [[{ path: 'body', value: 'fine' }, { path: 'truth', value: 'fake' }], /truth was refused: truth can't be set/],
    [[{ path: 'title', value: 'x'.repeat(40) }], /at most 20/],
    [[{ path: 'mood', value: 'angry' }], /one of: calm, loud/],
    [[{ path: 'ghost', value: 'x' }], /no field ghost/],
    [[{ value: 'x' }], /without a path/],
  ] as const) {
    const r = copy(start());
    const out = await applyPatch(adapter, ctx0, r, patch as never, 'writer');
    assert.ok(isResult(out) && !out.ok, JSON.stringify(patch));
    assert.match(out.note, why);
  }
  const same = await applyPatch(adapter, ctx0, copy(start()), [{ path: 'body', value: 'Body text' }], 'writer');
  assert.ok(isResult(same) && !same.ok && /nothing new came back from the writer/.test(same.note));

  // Through the write tool with a type writer that strays onto the locked field.
  const t = noteType({ engines: { writer: async (_c, _i, m) => (m.spend(0.03), { patch: [{ path: 'body', value: 'ok' }, { path: 'truth', value: 'fake' }] }) } });
  const kit = createKit(t.adapter);
  const ctx = await ctxOf(kit);
  const w = await kit.tools.write!.run(ctx, { target: { element: 'note' }, brief: 'change it' });
  assert.equal(err(w), 'bad_args');
  assert.equal(w.spentUsd, 0.03, 'the refusal still says what the writer cost');
  assert.equal(t.writes.length, 0);
  assert.equal(t.store.recipe.body, 'Body text');
  assert.equal(err(await kit.tools.write!.run(ctx, { target: { element: 'note' }, brief: '  ' })), 'bad_args');
  assert.equal(err(await kit.tools.write!.run(ctx, { target: { element: 'ghost' }, brief: 'x' })), 'not_found');
});

test('the meter wrapper: spends, then once the meter stops every spend re-throws the same stop', () => {
  let total = 0;
  const stop = new Error('ceiling');
  const meter = { spend: (n: number) => { if (total + n > 1) throw stop; total += n; }, get spent() { return total; } };
  const m = metered(meter);
  m.spend(0.5);
  assert.equal(m.spent, 0.5);
  assert.equal(m.stopped(), false);
  assert.throws(() => m.spend(0.6), (e) => e === stop);
  assert.equal(m.stopped(), true);
  assert.throws(() => m.spend(0.01), (e) => e === stop);
  assert.throws(() => m.check(), (e) => e === stop);
  assert.equal(total, 0.5);
});

test('pools: a link exactly or as one of the item\'s links, a topic by words over two letters, else the first; the limit clamp', () => {
  const items = [
    { title: 'AI chips get cheaper', url: 'https://news.test/chips' },
    { title: 'Robots fold laundry', url: 'https://news.test/robots', links: ['https://ig.test/p/laundry'] },
  ];
  assert.equal((pickItem(items, { url: 'http://www.news.test/robots/' }) as { item: unknown }).item, items[1]);
  assert.equal((pickItem(items, { url: 'https://ig.test/p/laundry' }) as { item: unknown }).item, items[1]);
  assert.deepEqual(pickItem(items, { url: 'https://other.test/x' }), { none: 'No waiting item has the link https://other.test/x.' });
  assert.equal((pickItem(items, { topic: 'the laundry robots' }) as { item: unknown }).item, items[1]);
  assert.deepEqual(pickItem(items, { topic: 'AI' }, { unit: 'story' }), { none: 'No waiting story matches "AI". Ask the person for a link.' }, 'two-letter words never match');
  assert.deepEqual(pickItem(items, {}), { item: items[0], by: 'first' });
  assert.deepEqual(pickItem([], { topic: 'x' }), { none: 'There is no waiting item to swap in. Ask the person for a link.' });
  assert.equal(clampLimit(undefined), 12);
  assert.equal(clampLimit(0), 1);
  assert.equal(clampLimit(500), 50);
  assert.ok(matchesQuery(items[0], 'chips') && !matchesQuery(items[0], 'robots') && matchesQuery(items[1], 'ig.test'));
});

test('presence: a tool the type supplies nothing for is absent; `without` drops a general one; `overrides` replaces one', async () => {
  const plain = createKit(noteType().adapter);
  assert.deepEqual(Object.keys(plain.tools).sort(), ['design', 'find', 'set', 'write']);
  const trimmed = createKit(noteType({ without: ['find', 'design'] }).adapter);
  assert.deepEqual(Object.keys(trimmed.tools).sort(), ['set', 'write']);
  const special = { estimateUsd: () => 0, run: async () => ({ ok: true as const, summary: 'special', touched: [] as Touched[], spentUsd: 0 }) };
  // The override is the test's own: a whole tool replaced.
  const over = createKit(noteType({ overrides: { set: special }, pools: { music: async () => ['a'] }, time: async () => ({ ok: false, error: 'bad_args', note: 'no', spentUsd: 0 }) }).adapter);
  assert.equal(over.tools.set, special);
  assert.ok(over.tools.browse && over.tools.time);
  const ctx = await ctxOf(over);
  assert.equal(err(await over.tools.browse!.run(ctx, { pool: 'photos' })), 'not_for_this_type');
  assert.equal(err(await over.tools.time!.run(ctx, { op: 'warp' as never, what: 'x', at_ms: 0 })), 'bad_args');
  assert.equal(err(await over.tools.time!.run(ctx, { op: 'place', what: 'x', at_ms: -5 })), 'bad_args');
  assert.equal(note(await over.tools.time!.run(ctx, { op: 'place', what: 'x', at_ms: 5 })), 'no', 'a refusal from the type stands as it is');
  // find on a part with no photo field answers not_for_this_type; design on a part with no design field too.
  const ctx2 = await ctxOf(plain);
  assert.equal(err(await plain.tools.design!.run(ctx2, { target: { element: 'note' }, brief: 'x' })), 'not_for_this_type');
});

test('lazyKit builds the real kit on first call only, shows only its declared tools, and never prices before it is built', async () => {
  let built = 0;
  const shape = { tools: realTools(createKit(noteType().adapter)), notFor: { voice: 'Notes have no voiceover.' } };
  const lazy = lazyKit('field_notes', 'Notes', ['write'], { steps: '', design: '', rules: '', fields: '' }, shape, async () => {
    built += 1;
    return createKit(noteType().adapter);
  });
  assert.equal(built, 0);
  assert.deepEqual(Object.keys(lazy.tools).sort(), [...shape.tools, 'voice'].sort(), 'only the declared tools (and the reasons) are on the lazy kit');
  const before = { status: 'review' as const, recipe: start(), view: { vertical: 'field_notes' as const, status: 'review' as const, elements: [] }, files: [] };
  assert.throws(() => lazy.tools.write!.estimateUsd({ target: { element: 'note' }, brief: 'x' }, before), /not built yet/, 'no $0 for a paid step before the build');
  const post = await lazy.load(q, refs);
  assert.equal(built, 1);
  assert.ok(lazy.tools.write!.estimateUsd({ target: { element: 'note' }, brief: 'x' }, post!) > 0, 'the general writer is priced once built');
  assert.equal((post!.recipe as Note).title, 'Hello world');
  const ctx = { q, refs, post: post!, meter: { spend: () => {}, spent: 0 }, attachments: [], now: () => new Date() };
  assert.ok((await lazy.tools.set!.run(ctx, { path: 'body', value: 'lazy' })).ok);
  const v = await lazy.tools.voice!.run(ctx, { target: {} });
  assert.ok(!v.ok && v.error === 'not_for_this_type' && v.note === 'Notes have no voiceover.');
  assert.equal(lazy.tools.voice!.notForThisType, 'Notes have no voiceover.');
  assert.deepEqual(realTools(await lazy.built()), [...shape.tools]);
  assert.equal(built, 1);
});

test('the general engines\' requests: tools → system (cached) → the per-call suffix (never cached); replies are read narrowly', () => {
  const w = buildWriterRequest({ label: 'Notes', guide: { steps: 'S', design: 'D', rules: 'R', fields: 'F' }, post: [], element: 'note', fields: [{ path: 'title', value: 'x', max: 20 }], brief: 'shorter' });
  const wt = w.tools as Anthropic.Tool[];
  assert.ok(wt[wt.length - 1]!.cache_control);
  const ws = w.system as Anthropic.TextBlockParam[];
  assert.equal(ws.length, 2);
  assert.ok(!ws[0]!.cache_control && ws[1]!.cache_control);
  assert.doesNotMatch(JSON.stringify(w.messages), /cache_control/);
  assert.doesNotMatch(JSON.stringify(w.system), /shorter/, 'the request is never in the cached prefix');
  // Same type, different part and request: the cached prefix is byte-identical.
  const w2 = buildWriterRequest({ label: 'Notes', guide: { steps: 'S', design: 'D', rules: 'R', fields: 'F' }, post: [{ x: 1 }], element: 'caption', fields: [], brief: 'longer' });
  assert.equal(JSON.stringify([w.tools, w.system]), JSON.stringify([w2.tools, w2.system]));

  const d = buildDesignRequest({ label: 'Notes', typeDesign: 'D', docs: 'DOCS', size: { w: 1080, h: 1920 }, part: { words: {} }, brief: 'bold' });
  assert.ok((d.system as Anthropic.TextBlockParam[])[0]!.cache_control);
  assert.match((d.system as Anthropic.TextBlockParam[])[0]!.text, /1080 by 1920[\s\S]*NOTES DESIGN SYSTEM\nD[\s\S]*DOCS/);
  assert.doesNotMatch(JSON.stringify(d.messages), /cache_control/);

  assert.deepEqual(designProblems('<div onclick="x()"><script></script><img src="https://evil.test/a.png"></div>', []), ['it has a script', 'it has an event handler', 'it links outside files (https://evil.test/a.png)']);
  assert.deepEqual(designProblems('<img src="https://img.test/ok.jpg">', ['https://img.test/ok.jpg']), []);

  const reply = { content: [{ type: 'tool_use', id: 't', name: 'submit_patch', input: { patch: [{ path: 'title', value: 'New' }, { path: 'truth', value: 'fake' }, { path: 'body', value: 3 }], note: 'n' } }] } as unknown as Anthropic.Message;
  assert.deepEqual(readWriterReply(reply, new Set(['title', 'body'])), { patch: [{ path: 'title', value: 'New' }], note: 'n' });
});
