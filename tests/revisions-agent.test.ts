/**
 * Revisions that do anything, Core (CONTRACT §11): the agent on PGlite with a fake kit and a stubbed client
 * that returns canned tool_use turns. Offline: no model, no paid service is ever called.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Query } from '@/lib/social/store/pg';

import { reviseVerbs } from '@/lib/revisions/actions';
import { CHECK_INSTRUCTION } from '@/lib/revisions/checker';
import { priceCall } from '@/lib/stories/cost';
import { AGENT_MODEL, checkUsdOf, frameIdOf, gapsOf, IMAGE_LONG_EDGE, normMiss, NOTHING_SEEN_MISS, OK_LINE_OTHER_USD, RETRY_FLOOR_USD, rungHint, OK_LINE_VIDEO_USD, okLineFor, mergeRenderImages, OLD_IMAGE_NOTE, imageForApi, priceAgentCall, pruneOldImages, runAgentMessage, UNPRICED_STEP_USD, type AgentBlock, type AgentClient, type AgentDeps, type AgentRequest } from '@/lib/revisions/agent';
import { okMessage, undoMessage, type EngineDeps } from '@/lib/revisions/engine';
import { TOOL_NAMES, notForThisType, type LoadedPost, type RevisionKit, type Snapshot } from '@/lib/revisions/kit';
import { clearRegistryForTest, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { claimNextRequested, createRequest, getRequest, listForItem, toolCallsOf } from '@/lib/revisions/store';
import { buildTools, TOOL_DEFS } from '@/lib/revisions/tools/schemas';
import type { PostSnapshot, RevisionRow, Vertical } from '@/lib/revisions/types';
import { claimAndRunRevisions } from '@/lib/revisions/worker';

import { setupRevisionsDb } from './fixtures/revisions/pglite';

const refs = { postId: 'p1' };

type Recipe = { slides: { headline: string }[]; caption: string };
type FakeOpts = { status?: PostSnapshot['status']; writeUsd?: number; writeSpend?: number; hardType?: (r: Recipe) => string[]; slides?: number; changedImages?: boolean };

function fakeKit(vertical: Vertical = 'carousels', o: FakeOpts = {}) {
  const n = o.slides ?? 2;
  const slides = [{ headline: 'Old headline' }, { headline: 'Second' }, ...Array.from({ length: Math.max(0, n - 2) }, (_, i) => ({ headline: `Slide ${i + 3}` }))].slice(0, n);
  const post = { status: o.status ?? ('review' as PostSnapshot['status']), recipe: { slides, caption: 'cap' } as Recipe, files: slides.map((_, i) => `s${i}-v0.png`) };
  const calls = { unschedule: 0, render: 0, restore: 0, events: [] as string[] };
  let version = 0;
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const loaded = (): LoadedPost => ({
    status: post.status,
    recipe: copy(post.recipe),
    files: [...post.files],
    view: {
      vertical,
      status: post.status,
      elements: [
        ...post.recipe.slides.map((s, i) => ({ id: `slide-${i}`, kind: 'slide', label: `Slide ${i + 1}`, fields: [{ path: `slides/${i}/headline`, kind: 'text' as const, value: s.headline }] })),
        { id: 'caption', kind: 'caption', label: 'Caption', fields: [{ path: 'caption', kind: 'text' as const, value: post.recipe.caption }] },
      ],
    },
  });
  const setPath = (path: string, value: string) => {
    const m = /^slides\/(\d+)\/headline$/.exec(path);
    if (m) post.recipe.slides[Number(m[1])]!.headline = value;
    else if (path === 'caption') post.recipe.caption = value;
    else return null;
    return m ? `slide-${m[1]}` : 'caption';
  };
  const kit: RevisionKit = {
    vertical,
    label: 'Fake carousels',
    stageTags: ['copy_write', 'photo_pick'],
    guide: { steps: 'STEPS TEXT', design: 'DESIGN TEXT', rules: 'RULES TEXT', fields: 'FIELDS TEXT' },
    load: async () => loaded(),
    snapshot: async (): Promise<Snapshot> => ({ recipe: copy(post.recipe), files: [...post.files] }),
    restore: async (_q, _r, snap) => {
      calls.restore += 1;
      post.recipe = copy(snap.recipe as Recipe);
      post.files = [...snap.files];
    },
    tools: {
      set: {
        estimateUsd: () => 0,
        async run(_ctx, a) {
          calls.events.push('set');
          const el = setPath(a.path, String(a.value));
          if (!el) return { ok: false, error: 'not_found', note: 'no such path', spentUsd: 0 };
          return { ok: true, summary: `set ${a.path}`, touched: [{ element: el, what: 'words' }], spentUsd: 0, factsChanged: a.path.endsWith('headline') };
        },
      },
      write: {
        estimateUsd: () => o.writeUsd ?? 0.5,
        async run(ctx, a) {
          ctx.meter.spend(o.writeSpend ?? 0.1);
          setPath(a.target.path ?? 'slides/0/headline', `written: ${a.brief}`);
          return { ok: true, summary: 'wrote', touched: [{ element: 'slide-0', what: 'words' }], spentUsd: o.writeSpend ?? 0.1, setAside: [{ rule: 'headline length', where: 'slide 1' }] };
        },
      },
      arrange: { estimateUsd: () => 0, run: async () => notForThisType('no arranging here') },
    },
    factCheck: async () => ({ hard: post.recipe.slides.some((s) => s.headline.includes('WRONG')) ? ['slide 1 number is not in the source'] : [], soft: [] }),
    typeChecks: async () => ({ hard: o.hardType?.(post.recipe) ?? [], soft: [] }),
    render: async (_ctx, touched) => {
      calls.render += 1;
      version += 1;
      const changed = new Set(touched.map((t) => t.element));
      post.files = post.files.map((f, i) => (changed.has(`slide-${i}`) ? `s${i}-v${version}.png` : f));
      // changedImages: like the slide kits, only the redrawn frames come back, as signed links to their new files.
      const images = o.changedImages ? post.files.filter((_, i) => changed.has(`slide-${i}`)).map((f) => `https://example.test/${f}?token=t`) : ['https://example.test/s0.png'];
      return { files: [...post.files], images };
    },
    view: async () => ['https://example.test/s0.png'],
    unschedule: async () => {
      calls.unschedule += 1;
      calls.events.push('unschedule');
      post.status = 'review';
      return { ok: true, note: 'back to review' };
    },
  };
  return { kit, post, calls };
}

let ids = 0;
const tu = (name: string, input: unknown = {}): AgentBlock => ({ type: 'tool_use', id: `tu_${++ids}`, name, input });

type V = { done: string[]; misses: string[]; unasked: string[] };
const pass = (done: string[] = ['Slide 1 headline changed']): V => ({ done, misses: [], unasked: [] });
const miss = (misses: string[], unasked: string[] = []): V => ({ done: [], misses, unasked });

/** A stub client: requests with tools get the next scripted turn; the check call (no tools) gets the next verdict (the last repeats). */
function stub(turns: AgentBlock[][], verdicts: V[] = [pass()], o: { free?: boolean } = {}) {
  const agentReqs: AgentRequest[] = [];
  const checkReqs: AgentRequest[] = [];
  let i = 0;
  const client: AgentClient = async (req) => {
    // `free`: the agent's own turns (and the check) cost $0, so a test can hold a step's price to the line exactly.
    const usage = o.free ? { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } : { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (!req.tools) {
      checkReqs.push(req);
      const v = verdicts[Math.min(checkReqs.length - 1, verdicts.length - 1)]!;
      return { content: [{ type: 'text', text: JSON.stringify(v) }], stop_reason: 'end_turn', usage };
    }
    agentReqs.push(JSON.parse(JSON.stringify(req)));
    // The agent has no nudge limit now, so a script that runs dry must end the run, not loop it.
    if (i > turns.length + 5) throw new Error('scripted client ran out of turns');
    const turn = turns[i++] ?? [{ type: 'text', text: 'done' }];
    return { content: turn, stop_reason: turn.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage };
  };
  return { client, agentReqs, checkReqs };
}

/** set → render (the check runs inside it and passes) → type_checks → report. */
const FINISH = (headline = 'New headline'): AgentBlock[][] => [
  [tu('read_post')],
  [tu('set', { path: 'slides/0/headline', value: headline })],
  [tu('render')],
  [tu('type_checks')],
  [tu('report', { changes: [{ what: 'Slide 1 headline changed', errorCategory: 'wording_style', stageTag: 'copy_write', tools: ['set'] }] })],
];

async function withKits(kits: RevisionKit[], fn: (ctx: { q: Query; itemId: string }) => Promise<void>) {
  const { q, itemId } = await setupRevisionsDb();
  clearRegistryForTest();
  try {
    for (const k of kits) registerKit(k);
    await fn({ q, itemId });
  } finally {
    restoreRegistryForTest();
  }
}

const notes: string[] = [];
const deps = (q: Query, client: AgentClient): AgentDeps => ({ q, client, notify: async (m) => void notes.push(m), now: () => new Date('2026-12-10T12:00:00Z') });
const engine = (q: Query): EngineDeps => ({ q, notify: async () => {}, now: () => new Date('2026-12-10T12:00:00Z') });

async function submit(q: Query, itemId: string, vertical: Vertical = 'carousels', instruction = 'Change the slide 1 headline'): Promise<RevisionRow> {
  const r = await createRequest(q, { vertical, refs, itemId, by: 'tommy', instruction, kind: 'message' });
  const claimed = await claimNextRequested(q);
  assert.equal(claimed?.id, r.id);
  return claimed!;
}

async function run(q: Query, itemId: string, client: AgentClient, vertical: Vertical = 'carousels'): Promise<RevisionRow> {
  const row = await submit(q, itemId, vertical);
  await runAgentMessage(deps(q, client), row);
  return (await getRequest(q, row.id))!;
}

const resultsOf = (req: AgentRequest) =>
  req.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => (b as { type: string }).type === 'tool_result') as { content: unknown; is_error?: boolean }[];
const text = (c: unknown) => JSON.stringify(c);

test('the tools array is TOOL_NAMES in order, the same bytes every call, no cache marks', () => {
  assert.deepEqual(TOOL_DEFS.map((t) => t.name), [...TOOL_NAMES]);
  const a = buildTools();
  const b = buildTools();
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(a.every((t) => !t.cache_control));
});

test('set → render (checked) → type_checks → report ends applied, with one snapshot, the change rows and the tool log; nothing is cached', async () => {
  const f = fakeKit();
  const g = fakeKit('stories');
  await withKits([f.kit, g.kit], async ({ q, itemId }) => {
    const s = stub(FINISH());
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(f.post.recipe.slides[0]!.headline, 'New headline');
    assert.deepEqual(row.snapshot, { recipe: { slides: [{ headline: 'Old headline' }, { headline: 'Second' }], caption: 'cap' }, files: ['s0-v0.png', 's1-v0.png'] });
    assert.deepEqual(row.afterFiles, ['s0-v1.png', 's1-v0.png']);
    const changes = (await listForItem(q, itemId)).filter((r) => r.kind === 'change');
    assert.equal(changes.length, 1);
    assert.equal(changes[0]!.messageId, row.id);
    assert.equal(changes[0]!.status, 'applied');
    assert.equal(changes[0]!.errorCategory, 'wording_style');
    assert.equal(changes[0]!.stageTag, 'copy_write');
    assert.equal(changes[0]!.instruction, 'Slide 1 headline changed');
    assert.equal(changes[0]!.before, null);
    const log = await toolCallsOf(q, row.id);
    assert.deepEqual(log.map((c) => c.tool), ['read_post', 'set', 'render', 'type_checks', 'report']);
    assert.ok(log.every((c) => c.ok));
    assert.ok(row.spendUsd > 0);
    assert.equal(s.checkReqs.length, 1);
    assert.equal(s.checkReqs[0]!.tools, undefined, 'the check sends no tools');

    // No caching: tools identical across turns, no cache_control anywhere in a request.
    const tools0 = JSON.stringify(s.agentReqs[0]!.tools);
    for (const r of s.agentReqs) {
      assert.equal(JSON.stringify(r.tools), tools0);
      assert.equal(r.system.length, 2);
      assert.match(r.system[1]!.text, /STEPS TEXT/);
      assert.doesNotMatch(r.system[0]!.text, /STEPS TEXT/);
      assert.doesNotMatch(JSON.stringify(r), /cache_control/);
    }
    assert.doesNotMatch(JSON.stringify(s.checkReqs[0]), /cache_control/);

    // Another vertical: the same tools bytes.
    const s2 = stub(FINISH());
    await q(`INSERT INTO social_hub.content_items (vertical, format, native_ref) VALUES ('stories', 'story', 's1')`);
    const storyItem = String((await q(`SELECT id FROM social_hub.content_items WHERE native_ref = 's1'`)).rows[0]!.id);
    const row2 = await run(q, storyItem, s2.client, 'stories');
    assert.equal(row2.status, 'applied', row2.note ?? '');
    assert.equal(JSON.stringify(s2.agentReqs[0]!.tools), tools0);
  });
});

test('report before render is refused; report with a hard type_checks item is refused', async () => {
  const f = fakeKit('carousels', { hardType: (r) => (r.slides[0]!.headline.length > 20 ? ['slide 1 headline overflows'] : []) });
  await withKits([f.kit], async ({ q, itemId }) => {
    const rep = { changes: [{ what: 'Headline', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }] };
    const s = stub([
      [tu('set', { path: 'slides/0/headline', value: 'A headline that is far too long' })],
      [tu('report', rep)],
      [tu('render')],
      [tu('type_checks')],
      [tu('report', rep)],
      [tu('set', { path: 'slides/0/headline', value: 'Short one' })],
      [tu('render'), tu('type_checks')],
      [tu('report', rep)],
    ]);
    const row = await run(q, itemId, s.client);
    const results = resultsOf(s.agentReqs[s.agentReqs.length - 1]!);
    assert.match(text(results[1]!.content), /refused.*render after the last change/);
    assert.equal(results[1]!.is_error, true);
    assert.match(text(results[4]!.content), /refused.*hard type_checks/);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(f.post.recipe.slides[0]!.headline, 'Short one');
  });
});

/** What `cost` adds for the before/after check before any check has run (its token counts at the model's price). */
const CHECK0 = checkUsdOf({ elements: [] }, 'Change the slide 1 headline', 1);
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

test('an estimate of $2.51 waits for an OK (free changes stay); OK resumes where it stopped; $2.50 runs', async () => {
  const f = fakeKit('carousels', { writeUsd: r6(2.49 - CHECK0) }); // + the $0.02 fact-check allowance + the check = $2.51
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([
      [tu('set', { path: 'caption', value: 'free change' })],
      [tu('cost', { steps: [{ tool: 'write', args: { target: { path: 'slides/0/headline' }, brief: 'punchier' } }] }), tu('write', { target: { path: 'slides/0/headline' }, brief: 'punchier' })],
    ], undefined, { free: true });
    const first = await run(q, itemId, s.client);
    assert.equal(first.status, 'waiting_ok', first.note ?? '');
    assert.equal(first.estimateUsd, 2.51);
    assert.equal(f.post.recipe.caption, 'free change');
    assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline', 'the paid step in the same turn did not run');
    assert.ok(first.snapshot);

    const ok = await okMessage(engine(q), itemId, first.id, 'tommy');
    assert.ok(ok.ok, ok.note);
    const queued = (await getRequest(q, first.id))!;
    assert.equal(queued.status, 'requested');
    assert.equal(queued.okUsd, 2.51);
    assert.equal(queued.okBy, 'tommy');

    const s2 = stub([
      [tu('write', { target: { path: 'slides/0/headline' }, brief: 'punchier' })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Caption and headline', errorCategory: 'wording_style', stageTag: 'copy_write', tools: ['set', 'write'] }] })],
    ]);
    const claimed = (await claimNextRequested(q))!;
    await runAgentMessage(deps(q, s2.client), claimed);
    const done = (await getRequest(q, first.id))!;
    assert.equal(done.status, 'applied', done.note ?? '');
    assert.equal(f.post.recipe.slides[0]!.headline, 'written: punchier');
    // The resumed conversation carries the first segment and says it was OK'd.
    const resumed = s2.agentReqs[0]!;
    assert.match(text(resumed.messages[0]!.content), /Change the slide 1 headline/);
    assert.match(text(resumed.messages[resumed.messages.length - 1]!.content), /OK'd spending up to \$2\.51/);
    assert.deepEqual((await toolCallsOf(q, first.id)).map((c) => c.tool), ["set", "cost", "write", "render", "type_checks", "report"], "the paid step that waited was not logged as run");
  });

  const g = fakeKit('carousels', { writeUsd: r6(2.48 - CHECK0) }); // + $0.02 + the check = $2.50
  await withKits([g.kit], async ({ q, itemId }) => {
    const s = stub([
      [tu('cost', { steps: [{ tool: 'write', args: { target: {}, brief: 'b' } }] })],
      [tu('write', { target: { path: 'slides/0/headline' }, brief: 'b' })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Headline', errorCategory: 'wording_style', stageTag: 'copy_write', tools: ['write'] }] })],
    ], undefined, { free: true });
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
  });
});

test('costFirstNote: the step\'s price and a one-line cost call with that step, long strings cut', async () => {
  const { costFirstNote } = await import('@/lib/revisions/agent');
  const note = costFirstNote('edit_html', { target: { element: 'closer' }, brief: 'x'.repeat(200) }, 0.07);
  assert.match(note, /about \$0\.07 for this step/);
  const line = note.slice(note.indexOf('cost {'));
  assert.ok(!line.includes('\n'));
  const call = JSON.parse(line.slice('cost '.length)) as { steps: { tool: string; args: { brief: string } }[] };
  assert.equal(call.steps[0]!.tool, 'edit_html');
  assert.equal(call.steps[0]!.args.brief.length, 60);
});

test('a paid step before cost is refused', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('write', { target: {}, brief: 'b' })], [tu('report', { changes: [] })]]);
    const row = await run(q, itemId, s.client);
    const said = text(resultsOf(s.agentReqs[1]!)[0]!.content);
    assert.match(said, /call cost/);
    // The step's price (write $0.50 + the $0.02 fact check) and a one-line cost call with this very step.
    assert.match(said, /about \$0\.52 for this step/);
    assert.ok(said.includes('cost {\\"steps\\":[{\\"tool\\":\\"write\\",\\"args\\":{\\"target\\":{},\\"brief\\":\\"b\\"}}]}'), said);
    // I1: report([]) with nothing made, no ask and nothing excused is refused (the loop tries again, never ends blocked).
    assert.match(text(resultsOf(s.agentReqs[2]!)[1]!.content), /try another route/);
    assert.notEqual(row.status, 'blocked');
    assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline');
  });
});

test('a change whose fact check fails hard is rolled back', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('set', { path: 'caption', value: 'kept' }), tu('set', { path: 'slides/0/headline', value: 'WRONG 90%' })], [tu('render'), tu('type_checks')], [tu('report', { changes: [{ what: 'Caption', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }] })]]);
    const row = await run(q, itemId, s.client);
    assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline');
    assert.equal(f.post.recipe.caption, 'kept', 'only that one change was rolled back');
    const r = resultsOf(s.agentReqs[1]!);
    assert.match(text(r[1]!.content), /rolled_back/);
    assert.equal(row.status, 'applied');
  });
});

test('a second ask is refused; the message ends asking with its question and two choices', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const ask = { question: 'Slide 2: bigger or bolder?', target: { element: 'slide-1' }, choices: ['Bigger', 'Bolder'] };
    const s = stub([[tu('ask', ask), tu('ask', ask)], [tu('report', { changes: [] })]]);
    const row = await run(q, itemId, s.client);
    const r = resultsOf(s.agentReqs[1]!);
    assert.equal(r[0]!.is_error, undefined);
    assert.match(text(r[1]!.content), /Only one question/);
    assert.equal(row.status, 'asking');
    assert.equal(row.question, 'Slide 2: bigger or bolder?');
    assert.deepEqual((row.plan as { choices: string[] }).choices, ['Bigger', 'Bolder']);
  });
});

test('okLineFor: video types $7, every other type $2.50', () => {
  assert.equal(OK_LINE_VIDEO_USD, 7);
  assert.equal(OK_LINE_OTHER_USD, 2.5);
  assert.equal(okLineFor('explainers'), 7);
  assert.equal(okLineFor('reel_ai_drama'), 7);
  assert.equal(okLineFor('carousels'), 2.5);
});

test('no request carries cache_control (system, tools, messages, the check)', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(FINISH());
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.ok(s.agentReqs.length > 0);
    for (const r of [...s.agentReqs, ...s.checkReqs]) assert.doesNotMatch(JSON.stringify(r), /cache_control/);
  });
});

test('no tool-call cap: 70 read_post calls and then a passing run ends applied', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([Array.from({ length: 70 }, () => tu('read_post')), ...FINISH()]);
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.ok((await toolCallsOf(q, row.id)).length > 70);
  });
});

test('text-only turns that keep spending pause for an OK (no reliance on the script running dry)', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    let calls = 0;
    const client: AgentClient = async () => {
      calls += 1;
      if (calls > 50) throw new Error('never paused');
      return { content: [{ type: 'text', text: 'thinking' }], stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 1_000_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
    };
    const row = await run(q, itemId, client);
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.ok(calls < 50);
  });
});

test('no nudge fail: three text-only turns in a row, then a passing run, ends applied', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const text1: AgentBlock[] = [{ type: 'text', text: 'thinking' }];
    const s = stub([text1, text1, text1, ...FINISH()]);
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
  });
});

test('Undo restores the snapshot (recipe and files equal to before) and takes back the change rows', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const before = JSON.parse(JSON.stringify({ recipe: f.post.recipe, files: f.post.files }));
    const row = await run(q, itemId, stub(FINISH()).client);
    assert.equal(row.status, 'applied');
    const out = await undoMessage(engine(q), itemId, row.id, 'tommy');
    assert.ok(out.ok, out.note);
    assert.deepEqual({ recipe: f.post.recipe, files: f.post.files }, before);
    const rows = await listForItem(q, itemId);
    assert.equal(rows.find((r) => r.id === row.id)!.status, 'undone');
    assert.ok(rows.filter((r) => r.kind === 'change').every((r) => r.status === 'undone'));
    assert.equal((await undoMessage(engine(q), itemId, row.id, 'tommy')).ok, false, 'a second undo changes nothing');
  });
});

test('Undo refuses while a later message changed the post; a waiting message with no change just ends undone', async () => {
  const f = fakeKit('carousels', { writeUsd: 5 });
  await withKits([f.kit], async ({ q, itemId }) => {
    const first = await run(q, itemId, stub(FINISH('First')).client);
    const second = await run(q, itemId, stub(FINISH('Second')).client);
    assert.equal(second.status, 'applied');
    const out = await undoMessage(engine(q), itemId, first.id, 'tommy');
    assert.equal(out.ok, false);
    assert.match(out.note, /later revision/);
    assert.equal(f.post.recipe.slides[0]!.headline, 'Second');

    const waiting = await run(q, itemId, stub([[tu('cost', { steps: [{ tool: 'write', args: {} }] })]]).client);
    assert.equal(waiting.status, 'waiting_ok');
    assert.equal(waiting.snapshot, null);
    const stop = await undoMessage(engine(q), itemId, waiting.id, 'tommy');
    assert.ok(stop.ok, stop.note);
    assert.equal((await getRequest(q, waiting.id))!.status, 'undone');
  });
});

test('locked posts are refused before any call; approved posts go back to review before the first change', async () => {
  const locked = fakeKit('carousels', { status: 'published' });
  await withKits([locked.kit], async ({ q, itemId }) => {
    const s = stub(FINISH());
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'failed');
    assert.match(row.note ?? '', /published/);
    assert.equal(s.agentReqs.length, 0);
  });
  const approved = fakeKit('carousels', { status: 'approved' });
  await withKits([approved.kit], async ({ q, itemId }) => {
    const row = await run(q, itemId, stub(FINISH()).client);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.deepEqual(approved.calls.events.slice(0, 2), ['unschedule', 'set']);
    assert.equal(approved.post.status, 'review');
    assert.equal((row.snapshot as Snapshot).recipe !== undefined, true);
    assert.match(row.note ?? '', /sent back to review/);
  });
});

test('a tool the type does not have answers not_for_this_type; set aside rules land on the row', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([
      [tu('arrange', { op: 'move', target: {} }), tu('generate', { target: {}, kind: 'image', brief: 'x' }), tu('cost', { steps: [] })],
      [tu('write', { target: { path: 'slides/0/headline' }, brief: 'b' })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Headline', errorCategory: 'bogus', stageTag: 'nope', tools: ['write'] }] })],
    ]);
    const row = await run(q, itemId, s.client);
    const r = resultsOf(s.agentReqs[1]!);
    assert.match(text(r[0]!.content), /not_for_this_type/);
    assert.match(text(r[1]!.content), /not_for_this_type/);
    assert.equal(row.status, 'applied');
    assert.deepEqual(row.setAside, [{ rule: 'headline length', where: 'slide 1' }]);
    const change = (await listForItem(q, itemId)).find((x) => x.kind === 'change')!;
    assert.equal(change.errorCategory, 'other');
    assert.equal(change.stageTag, 'copy_write');
  });
});

test('view never hands the model a video as a picture (live 2026-12-13: an Explainer with no contact sheet failed)', async () => {
  const f = fakeKit();
  f.kit.view = async () => ['https://example.test/jobs/j/video.mp4?token=x', 'https://example.test/s0.png?token=y'];
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('view')], [tu('report', { changes: [] })]]);
    await run(q, itemId, s.client);
    const shown = JSON.stringify(resultsOf(s.agentReqs[1]!));
    assert.doesNotMatch(shown, /video\.mp4/);
    assert.match(shown, /s0\.png/);
  });
});

test('a render that draws no frames (caption-only video change) is checked from the diff (audit A1)', async () => {
  const f = fakeKit();
  const render = f.kit.render;
  f.kit.render = async (ctx, touched) => ({ ...(await render(ctx, touched)), images: [] });
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'caption', value: 'New caption' })],
        [tu('render'), tu('type_checks')],
        [tu('report', { changes: [{ what: 'Caption rewritten', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }] })],
      ],
      [pass(['Caption rewritten'])],
    );
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(s.checkReqs.length, 1);
    const sent = text(s.checkReqs[0]!.messages);
    assert.match(sent, /judge from the diff/);
    assert.match(sent, /caption: \\"cap\\" → \\"New caption\\"/);
    assert.ok(s.agentReqs.length <= 4, 'no loop');
  });
});

test('a bare-string target reaches every tool as a target, never as none (audit A3)', async () => {
  const f = fakeKit('carousels', { writeUsd: 0.2 });
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([
      [tu('cost', { steps: [{ tool: 'write', args: { target: 'slides/1/headline' } }] })],
      [tu('write', { target: 'slides/1/headline', brief: 'shorter' })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Slide 2 headline', errorCategory: 'typo', stageTag: 'copy_write', tools: ['write'] }] })],
    ]);
    await run(q, itemId, s.client);
    assert.equal(f.post.recipe.slides[1]!.headline, 'written: shorter', 'slide 2 changed, not the default slide 1');
    assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline');
  });
});

test('the agent\'s own notDone never reaches the note: only excused elements do (the loop never ends unfinished)', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([
      [tu('set', { path: 'slides/0/headline', value: 'A' })],
      [tu('render'), tu('type_checks')],
      [tu('report', { changes: [{ what: 'Headline shortened', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }], notDone: ['Slide 2 keeps its photo: no other photo fits.'] })],
    ], [pass(['Headline shortened'])]);
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied');
    assert.match(row.note ?? '', /Changed: Headline shortened\./);
    assert.doesNotMatch(row.note ?? '', /Still not as asked|Slide 2 keeps its photo/);
    assert.equal((await listForItem(q, itemId)).filter((x) => x.kind === 'change').length, 1, 'only the change made is a change row');
  });
});

test('the worker runs a kit type\'s message through the agent, and fails plainly without an agent client', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const r = await createRequest(q, { vertical: 'carousels', refs, itemId, by: 'tommy', instruction: 'x', kind: 'message' });
    const base = { q, complete: async () => ({ text: '', usage: { input_tokens: 0, output_tokens: 0 } }), notify: async () => {}, now: () => new Date() };
    assert.equal(await claimAndRunRevisions(base), 1);
    const failed = (await getRequest(q, r.id))!;
    assert.equal(failed.status, 'failed');
    assert.match(failed.note ?? '', /revision agent/);

    const r2 = await createRequest(q, { vertical: 'carousels', refs, itemId, by: 'tommy', instruction: 'y', kind: 'message' });
    await claimAndRunRevisions({ ...base, agent: stub(FINISH()).client });
    assert.equal((await getRequest(q, r2.id))!.status, 'applied');
  });
});

test('revise stores attachments on a kit type; okRevision OKs a waiting message', async () => {
  const f = fakeKit('carousels', { writeUsd: 3 });
  await withKits([f.kit], async ({ q, itemId }) => {
    const verbs = reviseVerbs({ vertical: 'carousels', query: async () => q, itemOf: async () => itemId });
    const attachments = [{ id: 'a1', kind: 'image' as const, url: 'https://example.test/a.png', name: 'a.png' }];
    const bad = await verbs.revise!(refs, 'tommy', { instruction: 'Use this photo', attachments: [{ id: 'x', kind: 'image', url: 'http://insecure' }] } as never);
    assert.equal(bad.ok, false);
    const out = await verbs.revise!(refs, 'tommy', { instruction: 'Use this photo', attachments } as never);
    assert.ok(out.ok, out.note);
    const row = (await listForItem(q, itemId))[0]!;
    assert.deepEqual(row.attachments, attachments);

    const claimed = (await claimNextRequested(q))!;
    const s = stub([[tu('cost', { steps: [{ tool: 'write', args: {} }] })]]);
    await runAgentMessage(deps(q, s.client), claimed);
    assert.match(text(s.agentReqs[0]!.messages[0]!.content), /attachment_id|a1/);
    assert.equal((await getRequest(q, row.id))!.status, 'waiting_ok');
    const ok = await verbs.okRevision(refs, 'tommy', { messageId: row.id });
    assert.ok(ok.ok, ok.note);
    assert.equal((await verbs.okRevision(refs, 'tommy', { messageId: row.id })).ok, false);
  });
});

test('S4: a step whose estimate throws is never priced $0: cost counts it at the ceiling and waits for the OK', async () => {
  const f = fakeKit();
  f.kit.tools.write!.estimateUsd = () => {
    throw new Error('the kit is not built yet');
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('cost', { steps: [{ tool: 'write', args: { target: {}, brief: 'b' } }] }), tu('write', { target: { path: 'slides/0/headline' }, brief: 'b' })]], undefined, { free: true });
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.equal(row.estimateUsd, r6(UNPRICED_STEP_USD + CHECK0), 'the ceiling, plus the check');
    assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline', 'the unpriced step did not run');
    const calls = await toolCallsOf(q, row.id);
    assert.match(calls.find((c) => c.tool === 'cost')?.summary ?? '', /over the \$2\.50 line/);
  });
});

/* ── Pre-mortem fixes (A1–A8) ── */

const REP = { changes: [{ what: 'Headline', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }] };

test('A2: one cost call no longer unlocks every paid step; cost counts what was already spent', async () => {
  const f = fakeKit('carousels', { writeUsd: 1.25, writeSpend: 1.25 });
  await withKits([f.kit], async ({ q, itemId }) => {
    const w = tu('write', { target: { path: 'slides/0/headline' }, brief: 'b' });
    const s = stub([[tu('cost', { steps: [{ tool: 'write', args: {} }] })], [w], [tu('write', { target: {}, brief: 'c' })], [tu('write', { target: {}, brief: 'd' })]], undefined, { free: true });
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.equal(row.spendUsd, 2.5, 'the third write did not run');
    assert.equal(row.estimateUsd, 3.77);
  });
  const g = fakeKit('carousels', { writeUsd: 1.25, writeSpend: 1.25 });
  await withKits([g.kit], async ({ q, itemId }) => {
    const s = stub([[tu('cost', { steps: [{ tool: 'write', args: {} }] })], [tu('write', { target: {}, brief: 'b' })], [tu('cost', { steps: [{ tool: 'write', args: {} }] })]], undefined, { free: true });
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.equal(row.estimateUsd, r6(2.52 + CHECK0), 'spent $1.25 + about $1.27 more, plus the check');
  });
});

test('a paid step that pauses for an OK leaves its line for the box; cost reads a bare target as { element } (live 2026-12-13)', async () => {
  const f = fakeKit('carousels', { writeUsd: 1, writeSpend: 1 });
  f.kit.tools.write!.estimateUsd = (a: { target?: { element?: string } }) => (a.target?.element === 'slide:2' ? 3 : 0);
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([
      [tu('cost', { steps: [{ tool: 'write', args: { target: 'slide:2' }, what: 'Rewrite slide 2' }] })],
      [tu('write', { target: { element: 'slide:2' }, brief: 'b', what: 'Rewrite slide 2' })],
    ], undefined, { free: true });
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.ok((row.estimateUsd ?? 0) >= 3, 'cost priced the bare target, not $0');
    assert.deepEqual((row.plan as { okLines?: { what: string; usd: number }[] }).okLines?.map((l) => l.what), ['Rewrite slide 2']);
  });
});

test('A3: a post approved while the run went on goes back to review before the next change; one that went out stops the message', async () => {
  for (const status of ['scheduled', 'published'] as const) {
    const f = fakeKit();
    await withKits([f.kit], async ({ q, itemId }) => {
      const s = stub([
        [tu('set', { path: 'caption', value: 'one' })],
        [tu('set', { path: 'slides/0/headline', value: 'two' })],
        [tu('render'), tu('type_checks')],
        [tu('report', REP)],
      ]);
      const client: AgentClient = async (req) => {
        if (req.tools && s.agentReqs.length === 1) f.post.status = status;
        return s.client(req);
      };
      const row = await run(q, itemId, client);
      if (status === 'scheduled') {
        assert.equal(row.status, 'applied', row.note ?? '');
        assert.equal(f.calls.unschedule, 1);
        assert.deepEqual(f.calls.events, ['set', 'unschedule', 'set']);
        assert.match(row.note ?? '', /sent back to review/);
      } else {
        assert.equal(row.status, 'failed');
        assert.match(row.note ?? '', /became published/);
        assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline');
        // Ruling 2026-12-11: no restore on published/rejected; a kit's write guard is never bypassed.
        assert.equal(f.calls.restore, 0, 'a published post is not put back');
        assert.equal(f.post.recipe.caption, 'one', 'the change made before it went out stays on the post record');
        assert.match(row.note ?? '', /stay on the post record; the published copy was not touched/);
        assert.doesNotMatch(row.note ?? '', /put back as it was/);
      }
    });
  }
});

test('A4: a tool that throws is that tool\'s error; the message carries on', async () => {
  const f = fakeKit();
  let views = 0;
  f.kit.view = async () => {
    views += 1;
    throw new Error('the render folder is busy');
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('view', {})], ...FINISH()]);
    const row = await run(q, itemId, s.client);
    assert.equal(views, 1);
    assert.match(text(resultsOf(s.agentReqs[1]!)[0]!.content), /render folder is busy/);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(f.post.recipe.slides[0]!.headline, 'New headline');
  });
});

test('A4: the editor failing after a rendered change keeps the change; before a render it puts the post back', async () => {
  for (const rendered of [true, false]) {
    const f = fakeKit();
    await withKits([f.kit], async ({ q, itemId }) => {
      const turns: AgentBlock[][] = rendered ? [[tu('set', { path: 'slides/0/headline', value: 'Kept' })], [tu('render')]] : [[tu('set', { path: 'slides/0/headline', value: 'Kept' })]];
      const s = stub(turns);
      const client: AgentClient = async (req) => {
        if (req.tools && s.agentReqs.length === turns.length) throw new Error('overloaded');
        return s.client(req);
      };
      const row = await run(q, itemId, client);
      assert.equal(row.status, 'failed');
      assert.match(row.note ?? '', /could not be reached/);
      assert.equal(f.post.recipe.slides[0]!.headline, rendered ? 'Kept' : 'Old headline');
    });
  }
});

test('A5: images are downscaled to JPEG; only the latest render or view keeps its images', async () => {
  const sharp = (await import('sharp')).default;
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } }).png().toBuffer();
  const img = (await imageForApi(big, 'image/png'))!;
  assert.equal(img.media_type, 'image/jpeg');
  const meta = await sharp(Buffer.from(img.data, 'base64')).metadata();
  assert.equal(Math.max(meta.width!, meta.height!), IMAGE_LONG_EDGE);
  assert.equal(await imageForApi(Buffer.alloc(4_000_000), 'image/png'), null, 'unreadable and too big is left out');
  // Bytes sharp can't decode are left out, never sent raw under the extension's type (a 400 fails the whole request).
  assert.equal(await imageForApi(Buffer.alloc(0), 'image/png'), null, 'an empty file');
  assert.equal(await imageForApi(Buffer.from('<html>Not found</html>'), 'image/jpeg'), null, 'an error page saved as .jpg');
  assert.equal(await imageForApi(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'), null, 'a PNG header with nothing after it');
  assert.equal(await imageForApi(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(64)]), 'image/png'), null, 'a video under a picture name');

  const pic = { type: 'image', source: { type: 'url', url: 'https://x.test/a.png' } };
  const res = (id: string) => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [pic, { type: 'text', text: 'x' }] }] });
  const msgs = [{ role: 'user', content: [pic, { type: 'text', text: 'ask' }] }, res('1'), { role: 'assistant', content: [{ type: 'text', text: 'k' }] }, res('2')] as never[];
  pruneOldImages(msgs);
  const flat = JSON.stringify(msgs);
  assert.equal((msgs[0] as { content: unknown[] }).content[0], pic, 'the person\'s attachment stays');
  assert.equal(flat.split(OLD_IMAGE_NOTE).length - 1, 1, 'the older render became a note');
  assert.deepEqual(((msgs[3] as { content: { content: unknown[] }[] }).content[0]!.content)[0], pic, 'the latest stays');
});

test('A6: revise refuses a new message while another on the post is queued, running, waiting for an OK or asking after a run', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const verbs = reviseVerbs({ vertical: 'carousels', query: async () => q, itemOf: async () => itemId });
    assert.ok((await verbs.revise!(refs, 'tommy', { instruction: 'one' })).ok);
    for (const status of ['requested', 'running', 'waiting_ok']) {
      await q(`UPDATE revisions.requests SET status = $1`, [status]);
      const out = await verbs.revise!(refs, 'tommy', { instruction: 'two' });
      assert.equal(out.ok, false, status);
      assert.equal(out.status, 409);
    }
    await q(`UPDATE revisions.requests SET status = 'asking', plan = '{"agent":{}}'::jsonb`);
    const asking = String((await q(`SELECT id FROM revisions.requests`)).rows[0]!.id);
    assert.equal((await verbs.revise!(refs, 'tommy', { instruction: 'two' })).status, 409);
    assert.ok((await verbs.revise!(refs, 'tommy', { instruction: 'the answer', parentId: asking })).ok, 'the answer itself goes through');
    await q(`UPDATE revisions.requests SET status = 'applied'`);
    assert.ok((await verbs.revise!(refs, 'tommy', { instruction: 'three' })).ok);
  });
});

test('A7: a resume after an OK re-signs image attachment links in the run', async () => {
  const f = fakeKit('carousels', { writeUsd: 3 });
  await withKits([f.kit], async ({ q, itemId }) => {
    const old = 'https://sb.test/storage/v1/object/sign/photo-bank/revision-attachments/2026-12/a1.png?token=old';
    const r = await createRequest(q, { vertical: 'carousels', refs, itemId, by: 'tommy', instruction: 'use this', kind: 'message', attachments: [{ id: 'a1', kind: 'image', url: old }] });
    await runAgentMessage(deps(q, stub([[tu('cost', { steps: [{ tool: 'write', args: {} }] })]]).client), (await claimNextRequested(q))!);
    assert.equal((await getRequest(q, r.id))!.status, 'waiting_ok');
    assert.ok((await okMessage(engine(q), itemId, r.id, 'tommy')).ok);
    const s2 = stub([[tu('report', { changes: [] })]]);
    await runAgentMessage({ ...deps(q, s2.client), resignAttachment: async (u) => u.replace('token=old', 'token=new') }, (await claimNextRequested(q))!);
    const sent = text(s2.agentReqs[0]!.messages);
    assert.doesNotMatch(sent, /token=old/);
    assert.match(sent, /token=new/);
  });
});

test('A8: an agent turn is priced at the plain input and output rates (no cache-write modelling)', () => {
  const base = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  assert.equal(priceAgentCall(base), priceCall(AGENT_MODEL, base as never).usd);
  assert.equal(priceAgentCall({ ...base, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } } as never), priceCall(AGENT_MODEL, base as never).usd);
});

test('the check sees every frame this message rendered: a later render keeps an earlier one, a newer copy of a frame replaces it (live 2026-12-13)', () => {
  const u = (f: string) => `https://x.test/sign/stories/sets/s/${f}?token=t${f.length}`;
  const first = [u('05-story.revw7d.jpg')];
  const second = [u('01-opener.revbcf.jpg'), u('02-story.revbcf.jpg')];
  assert.deepEqual(mergeRenderImages(first, second), [u('01-opener.revbcf.jpg'), u('02-story.revbcf.jpg'), u('05-story.revw7d.jpg')]);
  assert.deepEqual(mergeRenderImages(mergeRenderImages(first, second), [u('05-story.revzz9.jpg')]), [u('01-opener.revbcf.jpg'), u('02-story.revbcf.jpg'), u('05-story.revzz9.jpg')]);
});

/* ── The check after every render: retry until it passes, the ladder, the per-retry OK (Task 4) ── */

const HEADLINE_REP = { changes: [{ what: 'Slide 1 headline changed', errorCategory: 'wording_style', stageTag: 'copy_write', tools: ['set'] }] };
/** The render results the agent got, in order, as text (from its last request, or a kept conversation). */
const renderResults = (s: { agentReqs: AgentRequest[] } | { messages: AgentRequest['messages'] }) => {
  const last = 'messages' in s ? s : s.agentReqs[s.agentReqs.length - 1]!;
  const ids = new Set(last.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => (b as { type: string; name?: string }).type === 'tool_use' && (b as { name: string }).name === 'render').map((b) => (b as { id: string }).id));
  return last.messages
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .filter((b) => (b as { type: string }).type === 'tool_result' && ids.has((b as { tool_use_id: string }).tool_use_id))
    .map((b) => text((b as { content: unknown }).content));
};

test('unchanged render: the check misses, the agent switches route, then it passes', async () => {
  const f = fakeKit();
  // set "succeeds" but the render keeps showing the old picture (B2).
  f.kit.render = async () => ({ files: [...f.post.files], images: ['https://example.test/s0.png'] });
  // edit_html on the slide is the different route (free: the HTML is given as is).
  f.kit.tools.edit_html = {
    estimateUsd: () => 0,
    async run(_ctx, a) {
      f.post.recipe.slides[0]!.headline = String(a.html);
      return { ok: true, summary: 'edited the slide HTML', touched: [{ element: 'slide-0', what: 'look' }], spentUsd: 0 };
    },
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const still = 'Slide 1 still shows the old headline.';
    const s = stub(
      [
        [tu('read_post')],
        [tu('set', { path: 'slides/0/headline', value: 'New headline' })],
        [tu('render')],
        [tu('set', { path: 'slides/0/headline', value: 'New headline!' })],
        [tu('render')],
        [tu('edit_html', { target: { element: 'slide-0' }, html: '<h1>New headline</h1>' })],
        [tu('render')],
        [tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      [miss([still]), miss([still]), pass()],
    );
    const row = await run(q, itemId, s.client);
    const renders = renderResults(s);
    assert.equal(renders.length, 3);
    assert.match(renders[0]!, /narrow tool/);
    assert.match(renders[1]!, /edit_html/);
    assert.match(renders[1]!, /do not repeat: set/);
    assert.match(renders[2]!, /Checked: everything asked for is made\. Call report\./);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(s.checkReqs.length, 3);
  });
});

test('unasked change blocks the pass', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'New headline' }), tu('set', { path: 'caption', value: 'oops' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
        [tu('set', { path: 'caption', value: 'cap' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      [{ done: ['Slide 1 headline changed'], misses: [], unasked: ['The caption changed.'] }, pass()],
    );
    const row = await run(q, itemId, s.client);
    const results = resultsOf(s.agentReqs[s.agentReqs.length - 1]!);
    assert.match(text(results[2]!.content), /Changed without being asked[\s\S]*The caption changed[\s\S]*put it back/);
    assert.match(text(results[4]!.content), /report refused: the check on the latest render has not passed.*changed without being asked: The caption changed/);
    assert.equal(results[4]!.is_error, true);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(f.post.recipe.caption, 'cap');
  });
});

test('declared follow-on is not unasked: the follows reach the checker request text', async () => {
  const f = fakeKit();
  const set = f.kit.tools.set!;
  f.kit.tools.set = {
    ...set,
    run: async (ctx, a) => {
      const r = await set.run(ctx, a);
      return r.ok ? { ...r, follows: [{ element: 'caption', what: 'words', why: 'the caption repeats the headline' }] } : r;
    },
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(FINISH());
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    const sent = text(s.checkReqs[0]!.messages);
    assert.match(sent, /Follow-on changes made on purpose/);
    assert.match(sent, /caption: words \(the caption repeats the headline\)/);
    assert.match(sent, /Change the slide 1 headline/, 'the person\'s words');
    assert.match(sent, /slides\/0\/headline: \\"Old headline\\" → \\"New headline\\"/, 'the diff');
  });
});

test('report refused before a passing check', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'New' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
        [tu('set', { path: 'slides/0/headline', value: 'New headline' })],
        [tu('report', HEADLINE_REP)],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      [miss(['The headline is cut short.']), pass()],
    );
    const row = await run(q, itemId, s.client);
    const results = resultsOf(s.agentReqs[s.agentReqs.length - 1]!);
    assert.match(text(results[3]!.content), /report refused: the check on the latest render has not passed.*cut short/);
    assert.match(text(results[5]!.content), /report refused: still needs render after the last change/, 'a new change wipes the old check');
    assert.equal(row.status, 'applied', row.note ?? '');
  });
});

test('report drops changes the checker did not see', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'New headline' })],
        [tu('render'), tu('type_checks')],
        [
          tu('report', {
            changes: [
              { what: 'Slide 1 headline changed', errorCategory: 'wording_style', stageTag: 'copy_write', tools: ['set'] },
              { what: 'Slide 2 photo swapped', errorCategory: 'photo_wrong', stageTag: 'photo_pick', tools: ['find'] },
            ],
          }),
        ],
      ],
      [pass(['Slide 1 now reads "New headline"'])],
    );
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    const changes = (await listForItem(q, itemId)).filter((r) => r.kind === 'change');
    assert.deepEqual(changes.map((c) => c.instruction), ['Slide 1 now reads "New headline"']);
    assert.equal(changes[0]!.errorCategory, 'wording_style');
    assert.doesNotMatch(row.note ?? '', /photo swapped/);
  });
});

test('rung hint climbs: a narrow tool, then edit_html, then a redraw, then widen; each names what was tried', async () => {
  assert.match(rungHint(1, ['set']), /narrow tool.*do not repeat: set$/);
  assert.match(rungHint(2, ['set', 'write']), /edit_html on the element.*do not repeat: set, write$/);
  assert.match(rungHint(3, ['set', 'edit_html']), /from scratch.*do not repeat: set, edit_html$/);
  assert.match(rungHint(4, ['set']), /widen it within the elements asked for.*never add or remove an element.*go round again/);
  assert.match(rungHint(7, []), /widen it/);
  assert.equal(normMiss('  Slide 1  still OLD.\n'), 'slide 1 still old');

  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'A' })],
        [tu('render')],
        [tu('set', { path: 'slides/0/headline', value: 'B' })],
        [tu('render')],
        [tu('cost', { steps: [{ tool: 'write', args: {} }] }), tu('write', { target: { path: 'slides/0/headline' }, brief: 'c' })],
        [tu('render')],
        [tu('set', { path: 'slides/0/headline', value: 'D' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      // The same miss, worded a little differently each time, is one miss.
      [miss(['Slide 1 still shows the old headline.']), miss(['slide 1 still shows the old headline']), miss(['Slide 1  still shows the old headline!']), pass()],
    );
    const row = await run(q, itemId, s.client);
    const r = renderResults(s);
    assert.match(r[0]!, /narrow tool[^"]*do not repeat: set/);
    assert.match(r[1]!, /use edit_html[^"]*do not repeat: set/);
    assert.match(r[2]!, /from scratch[^"]*do not repeat: set, write/);
    assert.equal(row.status, 'applied', row.note ?? '');
    // Four attempts (over three): a gap row for the developers, never a change row and never what the box shows.
    const rows = await listForItem(q, itemId);
    const gaps = rows.filter((x) => x.kind === 'gap');
    assert.equal(gaps.length, 1);
    assert.equal(gaps[0]!.messageId, row.id);
    assert.deepEqual((gaps[0]!.plan as { routes: string[]; attempts: number; misses: string[] }).routes, ['set', 'write']);
    assert.deepEqual((gaps[0]!.plan as { misses: string[] }).misses, ['Slide 1  still shows the old headline!'], 'the check\'s latest words');
    assert.equal((gaps[0]!.plan as { element: string }).element, 'slide-0');
    assert.equal((gaps[0]!.plan as { attempts: number }).attempts, 4);
    assert.equal(rows.filter((x) => x.kind === 'change').length, 1);
  });
});

/** A fake whose every set spends `usd` (the agent and the check are free), so each attempt costs exactly that. */
function meteredKit(vertical: Vertical, usd: number) {
  const f = fakeKit(vertical);
  const set = f.kit.tools.set!;
  f.kit.tools.set = { ...set, run: async (ctx, a) => (ctx.meter.spend(usd), set.run(ctx, a)) };
  return f;
}
const tries = (n: number, from = 0): AgentBlock[][] => Array.from({ length: n }, (_, i) => [tu('set', { path: 'slides/0/headline', value: `Try ${from + i}` }), tu('render')]);
const near = (a: number | null | undefined, b: number) => Math.abs((a ?? NaN) - b) < 1e-6;

test('a checker that always misses pauses at the line, then once per retry', async () => {
  const f = meteredKit('carousels', 0.6);
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(tries(20), [miss(['Slide 1 still shows the old headline.'])], { free: true });
    const first = await run(q, itemId, s.client);
    assert.equal(first.status, 'waiting_ok', first.note ?? '');
    // Attempts at $0.60: $2.40 is under the $2.50 line, so the fifth attempt ($3.00) is the first to pause.
    assert.equal(f.calls.render, 5);
    assert.ok(near(first.spendUsd, 3), String(first.spendUsd));
    assert.ok(near(first.estimateUsd, 3.6), `spent + the last attempt: ${first.estimateUsd}`);
    assert.match(first.note ?? '', /Paused before the next try.*Tried: set.*still sees: Slide 1 still shows the old headline/);
    assert.deepEqual((first.plan as { okLines?: { what: string; usd: number }[] }).okLines, [{ what: 'Try again', usd: 0.6 }]);

    assert.ok((await okMessage(engine(q), itemId, first.id, 'tommy')).ok);
    const s2 = stub(tries(20, 100), [miss(['Slide 1 still shows the old headline.'])], { free: true });
    await runAgentMessage(deps(q, s2.client), (await claimNextRequested(q))!);
    const again = (await getRequest(q, first.id))!;
    assert.equal(again.status, 'waiting_ok', again.note ?? '');
    assert.equal(f.calls.render, 6, 'one OK = exactly one more attempt');
    assert.ok(near(again.spendUsd, 3.6), String(again.spendUsd));
    assert.ok(near(again.estimateUsd, 4.2), String(again.estimateUsd));
  });
});

test('the pause note lists the routes tried, also when the check names only unasked changes (revision 22779ea3)', async () => {
  const f = meteredKit('carousels', 0.6);
  await withKits([f.kit], async ({ q, itemId }) => {
    // Every verdict is unasked-only: no miss collects the routes, and the note used to say "Tried: nothing yet".
    const s = stub(tries(20), [{ done: ['white theme'], misses: [], unasked: ['the logo ring was removed'] }], { free: true });
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.doesNotMatch(row.note ?? '', /nothing yet/);
    assert.match(row.note ?? '', /Tried: set\./);
    assert.match(row.note ?? '', /still sees: changed without being asked: the logo ring was removed/);
  });
});

test('explainers line is $7', async () => {
  const f = meteredKit('explainers', 0.6);
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(tries(20), [miss(['Scene 2 still shows the old title.'])], { free: true });
    const row = await run(q, itemId, s.client, 'explainers');
    assert.equal(row.status, 'waiting_ok', row.note ?? '');
    assert.equal(f.calls.render, 12, '$6.60 is under the $7 line; the twelfth attempt ($7.20) pauses');
    assert.ok(near(row.estimateUsd, 7.8), String(row.estimateUsd));
  });
});

test('a retry is never priced under the floor', async () => {
  const f = meteredKit('carousels', 0);
  await withKits([f.kit], async ({ q, itemId }) => {
    // The message already spent the line before this attempt, which itself costs nothing.
    const row = await submit(q, itemId);
    await q(`UPDATE revisions.requests SET spend_usd = 2.5 WHERE id = $1`, [row.id]);
    await runAgentMessage(deps(q, stub(tries(5), [miss(['x'])], { free: true }).client), { ...row, spendUsd: 2.5 });
    const paused = (await getRequest(q, row.id))!;
    assert.equal(paused.status, 'waiting_ok', paused.note ?? '');
    assert.equal(f.calls.render, 1);
    assert.ok(near(paused.estimateUsd, 2.5 + RETRY_FLOOR_USD), String(paused.estimateUsd));
  });
});

test('resume after a per-retry OK keeps the rung', async () => {
  const f = meteredKit('carousels', 2.6);
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(tries(5), [miss(['Slide 1 still shows the old headline.'])], { free: true });
    const first = await run(q, itemId, s.client);
    assert.equal(first.status, 'waiting_ok', first.note ?? '');
    const kept = (r: RevisionRow) => ({ messages: (r.plan as { agent: { messages: AgentRequest['messages'] } }).agent.messages });
    assert.match(renderResults(kept(first))[0]!, /narrow tool/);
    assert.ok((await okMessage(engine(q), itemId, first.id, 'tommy')).ok);
    const s2 = stub(tries(5, 10), [miss(['Slide 1 still shows the old headline'])], { free: true });
    await runAgentMessage(deps(q, s2.client), (await claimNextRequested(q))!);
    const r = renderResults(kept((await getRequest(q, first.id))!));
    assert.equal(r.length, 2, 'one attempt before the pause, one after the OK');
    assert.match(r[1]!, /use edit_html/, 'the second miss climbs to rung 2 across the pause');
  });
});

test('second fact refusal excuses the element and report can pass', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'WRONG 90%' })],
        [tu('set', { path: 'slides/0/headline', value: 'WRONG 95%' })],
        [tu('set', { path: 'caption', value: 'A new caption' })],
        [tu('render'), tu('type_checks')],
        [tu('report', { changes: [{ what: 'Caption rewritten', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }] })],
      ],
      [pass(['Caption rewritten'])],
    );
    const row = await run(q, itemId, s.client);
    const results = resultsOf(s.agentReqs[s.agentReqs.length - 1]!);
    assert.match(text(results[0]!.content), /You may try one other way/);
    assert.match(text(results[1]!.content), /leave it as it was; the check will not count it/);
    assert.match(text(s.checkReqs[0]!.messages), /Excused[^"]*slide-0/);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.match(row.note ?? '', /Left as it was \(the fact check refused the change twice\): slide-0/);
    assert.equal(f.post.recipe.slides[0]!.headline, 'Old headline');
  });
});

test('gap row written when edit_html was needed', async () => {
  const words = 'Make the headline bigger';
  // The check's own words and the elements that miss's routes touched, not the normalised key or every element.
  assert.deepEqual(gapsOf({ attempts: 2, misses: { 'the headline is still small': { seen: 2, routes: ['set', 'edit_html'], text: 'The headline is still small.', elements: ['slide-0'] }, other: { seen: 1, routes: ['set'], elements: ['caption'] } } }, words), [
    { element: 'slide-0', words, routes: ['set', 'edit_html'], misses: ['The headline is still small.'], attempts: 2 },
  ]);
  assert.deepEqual(gapsOf({ attempts: 2, misses: { 'x': { seen: 1, routes: ['set'] } } }, words), [], 'a narrow route and few tries is no gap');
  assert.equal(gapsOf({ attempts: 4, misses: {} }, words).length, 1, 'more than three attempts is a gap even with no named miss');

  // Through the loop: edit_html is not a tool until Task 5, so the route that fixes the miss is recorded on pass.
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'A' })],
        [tu('render')],
        [tu('cost', { steps: [{ tool: 'write', args: {} }] }), tu('write', { target: { path: 'slides/0/headline' }, brief: 'b' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      [miss(['The headline is still small.']), pass()],
    );
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    const plan = row.plan as { agent: { state: { misses: Record<string, { routes: string[] }> } } };
    assert.deepEqual(plan.agent.state.misses['the headline is still small']!.routes, ['set', 'write'], 'the fixing route counts for the miss');
    assert.equal((await listForItem(q, itemId)).filter((x) => x.kind === 'gap').length, 0, 'write is a narrow route: no gap');
  });
});

/* ── Fix round 1 ── */

test('past the line one OK covers exactly one retry, even when that retry costs less than the one before, or nothing', async () => {
  const f = fakeKit();
  let price = 0.6;
  const set = f.kit.tools.set!;
  f.kit.tools.set = { ...set, run: async (ctx, a) => (ctx.meter.spend(price), set.run(ctx, a)) };
  await withKits([f.kit], async ({ q, itemId }) => {
    const first = await run(q, itemId, stub(tries(20), [miss(['x'])], { free: true }).client);
    assert.equal(first.status, 'waiting_ok', first.note ?? '');
    assert.equal(f.calls.render, 5);
    for (const [cheaper, renders] of [[0.1, 6], [0, 7]] as const) {
      price = cheaper;
      assert.ok((await okMessage(engine(q), itemId, first.id, 'tommy')).ok);
      await runAgentMessage(deps(q, stub(tries(20, renders * 10), [miss(['x'])], { free: true }).client), (await claimNextRequested(q))!);
      const again = (await getRequest(q, first.id))!;
      assert.equal(again.status, 'waiting_ok', `a $${cheaper} retry pauses again: ${again.note}`);
      assert.equal(f.calls.render, renders, `one OK = one retry at $${cheaper}`);
      assert.ok(near(again.estimateUsd, again.spendUsd + Math.max(cheaper, RETRY_FLOOR_USD)), String(again.estimateUsd));
    }
  });
});

test('a pass that names nothing made, on a changed post, is a miss: the loop goes round again', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/0/headline', value: 'New' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
        [tu('set', { path: 'slides/0/headline', value: 'New headline' })],
        [tu('render'), tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      [{ done: [], misses: [], unasked: [] }, pass()],
    );
    const row = await run(q, itemId, s.client);
    const results = resultsOf(s.agentReqs[s.agentReqs.length - 1]!);
    assert.match(text(results[1]!.content), new RegExp(NOTHING_SEEN_MISS));
    assert.match(text(results[3]!.content), /report refused: the check on the latest render has not passed/);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal((await listForItem(q, itemId)).filter((x) => x.kind === 'change').length, 1);
  });
});

test('before images: stored files (storage keys) are fetched to temp files for the check; downloads only', async () => {
  const sharp = (await import('sharp')).default;
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer();
  const f = fakeKit();
  const fetched: [string, string][] = [];
  const fetchFile = async (v: Vertical, file: string) => {
    fetched.push([v, file]);
    const out = path.join(os.tmpdir(), `fetch-test-${fetched.length}.png`);
    fs.writeFileSync(out, png);
    return out;
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(FINISH());
    const row = await submit(q, itemId);
    await runAgentMessage({ ...deps(q, s.client), fetchFile }, row);
    assert.equal((await getRequest(q, row.id))!.status, 'applied');
    assert.deepEqual(fetched, [['carousels', 's0-v0.png'], ['carousels', 's1-v0.png']]);
    assert.equal(f.calls.render, 1, 'fetching never renders');
    const sent = text(s.checkReqs[0]!.messages);
    assert.match(sent, /Before image 1:/);
    assert.match(sent, /Before image 2:/);
  });
});

test('a tool that fails is a miss to work around, not something to report as undone', async () => {
  const f = fakeKit();
  f.kit.view = async () => {
    throw new Error('busy');
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('view', {})], ...FINISH()]);
    await run(q, itemId, s.client);
    const r = text(resultsOf(s.agentReqs[1]!)[0]!.content);
    assert.match(r, /take another route/);
    assert.doesNotMatch(r, /say in the report/);
  });
});

/* ── Final-review fixes (2026-12-14) ── */

test('C1: a gap write that throws (no migration yet) leaves the message applied and the change on the post', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    // Without db/revisions_agentic_loop.sql the insert breaks requests_kind_check.
    const bad: Query = async (sql, params) => {
      if (/INSERT INTO revisions\.requests/.test(sql) && /'gap'/.test(sql)) throw new Error('new row violates check constraint "requests_kind_check"');
      return q(sql, params);
    };
    const s = stub([...tries(4), [tu('type_checks')], [tu('report', HEADLINE_REP)]], [miss(['x']), miss(['x']), miss(['x']), pass()]);
    const logged: string[] = [];
    const row = await submit(q, itemId);
    await runAgentMessage({ ...deps(bad, s.client), log: (m) => void logged.push(m) }, row);
    const after = (await getRequest(q, row.id))!;
    assert.equal(after.status, 'applied', after.note ?? '');
    assert.equal(f.post.recipe.slides[0]!.headline, 'Try 3', 'the passed change stays');
    assert.equal(f.calls.restore, 0, 'nothing was put back');
    assert.ok(logged.includes('revision_agent_gap_failed'), logged.join(','));
  });
});

test('C2: a 10-slide post with one slide changed sends the checker one labelled before/after pair and the not-redrawn line', async () => {
  const sharp = (await import('sharp')).default;
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer();
  const f = fakeKit('carousels', { slides: 10, changedImages: true });
  const fetched: string[] = [];
  const fetchFile = async (_v: Vertical, file: string) => {
    fetched.push(file);
    const out = path.join(os.tmpdir(), `c2-test-${process.pid}-${fetched.length}.png`);
    fs.writeFileSync(out, png);
    return out;
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('set', { path: 'slides/3/headline', value: 'New' })], [tu('render')], [tu('type_checks')], [tu('report', HEADLINE_REP)]]);
    const row = await submit(q, itemId);
    await runAgentMessage({ ...deps(q, s.client), fetchFile }, row);
    assert.equal((await getRequest(q, row.id))!.status, 'applied');
    assert.deepEqual(fetched, ['s3-v0.png'], 'only the changed slide\'s before is fetched');
    const content = s.checkReqs[0]!.messages[0]!.content as { type: string; text?: string }[];
    assert.equal(content.filter((b) => b.type === 'image').length, 2, 'one pair');
    const labels = content.filter((b) => b.type === 'text').map((b) => b.text);
    assert.ok(labels.includes('s3-v1 before:'), labels.join(' | '));
    assert.ok(labels.includes('s3-v1 after:'), labels.join(' | '));
    assert.ok(labels.indexOf('s3-v1 before:') < labels.indexOf('s3-v1 after:'));
    assert.match(s.checkReqs[0]!.system[0]!.text, /not shown were not redrawn/i);
    assert.equal(s.checkReqs[0]!.system[0]!.text, CHECK_INSTRUCTION);
  });
});

test('C2: frame ids drop the version mark and the link; frames sort numerically (slide-2 before slide-10)', () => {
  assert.equal(frameIdOf('https://x.test/sign/b/sets/s/05-story.revw7d.jpg?token=t'), '05-story');
  assert.equal(frameIdOf('sets/s/slide-3.jpg'), 'slide-3');
  const u = (f: string) => `https://x.test/sets/${f}?t=1`;
  assert.deepEqual(mergeRenderImages([u('slide-10.reva.jpg')], [u('slide-2.revb.jpg'), u('slide-1.revb.jpg')]), [u('slide-1.revb.jpg'), u('slide-2.revb.jpg'), u('slide-10.reva.jpg')]);
});

test('I3: before stills are fetched once per message and their temp files are deleted when it finishes', async () => {
  const sharp = (await import('sharp')).default;
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer();
  const f = fakeKit('carousels', { slides: 3, changedImages: true });
  const made: string[] = [];
  const fetchFile = async (_v: Vertical, _file: string) => {
    const out = path.join(os.tmpdir(), `i3-test-${process.pid}-${made.length}.png`);
    fs.writeFileSync(out, png);
    made.push(out);
    return out;
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'slides/1/headline', value: 'A' })],
        [tu('render')],
        [tu('set', { path: 'slides/1/headline', value: 'B' })],
        [tu('render')],
        [tu('type_checks')],
        [tu('report', HEADLINE_REP)],
      ],
      [miss(['still small']), pass()],
    );
    const row = await submit(q, itemId);
    await runAgentMessage({ ...deps(q, s.client), fetchFile }, row);
    assert.equal((await getRequest(q, row.id))!.status, 'applied');
    assert.equal(s.checkReqs.length, 2);
    assert.equal(made.length, 1, 'two checks, one download');
    for (const p of made) assert.equal(fs.existsSync(p), false, `${p} was deleted`);
  });
});

test('I3: temp before files are deleted on a failed message too', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const f = fakeKit('carousels', { slides: 3, changedImages: true });
  const made: string[] = [];
  const fetchFile = async () => {
    const out = path.join(os.tmpdir(), `i3-fail-${process.pid}-${made.length}.png`);
    fs.writeFileSync(out, 'x');
    made.push(out);
    return out;
  };
  await withKits([f.kit], async ({ q, itemId }) => {
    let n = 0;
    const s = stub([[tu('set', { path: 'slides/1/headline', value: 'A' })], [tu('render')]], [miss(['x'])]);
    const client: AgentClient = async (req) => {
      if (req.tools && ++n > 2) throw new Error('down');
      return s.client(req);
    };
    const row = await submit(q, itemId);
    await runAgentMessage({ ...deps(q, client), fetchFile }, row);
    assert.equal((await getRequest(q, row.id))!.status, 'failed');
    assert.equal(made.length, 1);
    assert.equal(fs.existsSync(made[0]!), false);
  });
});

test('I1: report([]) with nothing made is refused unless an ask is open or the fact check excused the element', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('report', { changes: [] })], ...FINISH()]);
    const row = await run(q, itemId, s.client);
    const r = text(resultsOf(s.agentReqs[1]!)[0]!.content);
    assert.match(r, /report refused/);
    assert.match(r, /try another route/);
    assert.equal(row.status, 'applied', row.note ?? '');
  });
  const g = fakeKit();
  await withKits([g.kit], async ({ q, itemId }) => {
    // Two fact-check refusals excuse the element: then nothing made is a real outcome.
    const s = stub([[tu('set', { path: 'slides/0/headline', value: 'WRONG 1' })], [tu('set', { path: 'slides/0/headline', value: 'WRONG 2' })], [tu('report', { changes: [] })]]);
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'blocked', row.note ?? '');
    assert.match(row.note ?? '', /Left as it was/);
  });
});

test('the prompt no longer offers "report no changes" as a way out', async () => {
  const { SHARED_INSTRUCTIONS } = await import('@/lib/revisions/agent');
  assert.doesNotMatch(SHARED_INSTRUCTIONS, /If nothing could be changed, report no changes/);
  assert.match(SHARED_INSTRUCTIONS, /report with no changes only/);
});

test('swap_item on a hand-edited element is refused with the hand-edited note', async () => {
  const { HAND_EDITED_NOTE } = await import('@/lib/revisions/kit');
  const f = fakeKit();
  let swaps = 0;
  f.kit.tools.swap_item = { estimateUsd: () => 0, run: async () => ((swaps += 1), { ok: true, summary: 'swapped', touched: [{ element: 'slide-0', what: 'media' as const }], spentUsd: 0 }) };
  f.kit.html = { handEdited: () => new Set(['slide-0']), elementOf: (_p: unknown, t?: { element?: string }) => t?.element ?? null, stillOpen: () => false } as never;
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('swap_item', { target: { element: 'slide-0' }, brief: 'another', because: 'Replace slide 1 with another story' })], ...FINISH()]);
    // The message asks for a new item, so only the hand-edited rule stands in the way.
    await runAgentMessage(deps(q, s.client), await submit(q, itemId, 'carousels', 'Replace slide 1 with another story'));
    const r = text(resultsOf(s.agentReqs[1]!)[0]!.content);
    assert.ok(r.includes(HAND_EDITED_NOTE), r);
    assert.equal(swaps, 0);
  });
});

test('gapsOf also records fresh redraws, swap_item and a ladder that reached widening', () => {
  const words = 'w';
  const one = (routes: string[], seen = 2) => gapsOf({ attempts: 2, misses: { k: { seen, routes, text: 'K', elements: ['slide-0'] } } }, words).length;
  assert.equal(one(['set', 'edit_html (fresh)']), 1);
  assert.equal(one(['swap_item']), 1);
  assert.equal(one(['set', 'write'], 4), 1, 'the fourth rung is widening');
  assert.equal(one(['set', 'write'], 3), 0);
});

test('a fresh edit_html is recorded as its own route', async () => {
  const f = fakeKit();
  f.kit.tools.edit_html = { estimateUsd: () => 0, run: async () => ({ ok: true, summary: 'redrawn', touched: [{ element: 'slide-0', what: 'look' }], spentUsd: 0 }) };
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('set', { path: 'slides/0/headline', value: 'A' })], [tu('render')], [tu('edit_html', { target: { element: 'slide-0' }, brief: 'b', fresh: true })], [tu('render'), tu('type_checks')], [tu('report', HEADLINE_REP)]], [miss(['small']), pass()]);
    const row = await run(q, itemId, s.client);
    const plan = row.plan as { agent: { state: { misses: Record<string, { routes: string[] }> } } };
    assert.deepEqual(plan.agent.state.misses['small']!.routes, ['set', 'edit_html (fresh)']);
    assert.equal((await listForItem(q, itemId)).filter((x) => x.kind === 'gap').length, 1);
  });
});

test('cost prices the before/after check: the last check\'s recorded price once there is one', async () => {
  const f = fakeKit('carousels', { writeUsd: 0.5 });
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('cost', { steps: [{ tool: 'set', args: {} }] })], [tu('set', { path: 'caption', value: 'c' })], [tu('render')], [tu('cost', { steps: [{ tool: 'set', args: {} }] })], [tu('type_checks')], [tu('report', HEADLINE_REP)]]);
    await run(q, itemId, s.client);
    const first = JSON.parse((resultsOf(s.agentReqs[1]!)[0]!.content as { text: string }[])[0]!.text) as { usd: number; check_usd: number };
    assert.ok(first.check_usd > 0, 'before any check: priced from token counts');
    assert.equal(first.usd, first.check_usd, 'a free step plus one check');
    const last = s.agentReqs[s.agentReqs.length - 1]!;
    const costs = resultsOf(last).map((r) => (r.content as { type: string; text?: string }[])[0]?.text ?? '').filter((t) => t.includes('check_usd'));
    const second = JSON.parse(costs[1]!) as { check_usd: number };
    const recorded = priceCall(AGENT_MODEL, { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } as never).usd;
    assert.ok(near(second.check_usd, recorded), `${second.check_usd} vs ${recorded}`);
  });
});

test('an element excused after its change passed counts as done, not as nothing seen', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [
        [tu('set', { path: 'caption', value: 'Fixed caption' })],
        [tu('render')],
        [tu('set', { path: 'slides/0/headline', value: 'WRONG 1' })],
        [tu('set', { path: 'slides/0/headline', value: 'WRONG 2' })],
        [tu('render'), tu('type_checks')],
        [tu('report', { changes: [{ what: 'Caption fixed', errorCategory: 'typo', stageTag: 'copy_write', tools: ['set'] }] })],
      ],
      [pass(['Caption fixed']), { done: [], misses: [], unasked: [] }],
    );
    const row = await run(q, itemId, s.client);
    const all = text(resultsOf(s.agentReqs[s.agentReqs.length - 1]!));
    assert.doesNotMatch(all, new RegExp(NOTHING_SEEN_MISS));
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.match(row.note ?? '', /Caption fixed/);
  });
});

// ---- Structure only when asked (live 2026-12-14, revision 8b2c76e6: a white-theme request ended with the closer deleted) ----
// arrange add/remove and swap_item take `because`: an exact quote of the person asking for it, from this message.

/** The fake kit with a working arrange and swap_item that count their runs. */
function structKit() {
  const f = fakeKit('stories');
  const runs = { arrange: [] as string[], swap: 0 };
  f.kit.tools.arrange = { estimateUsd: () => 0, run: async (_ctx, a) => (runs.arrange.push(String(a.op)), { ok: true, summary: `${a.op} done`, touched: [{ element: 'slide-1', what: 'look' as const }], spentUsd: 0 }) };
  f.kit.tools.swap_item = { estimateUsd: () => 0, run: async () => ((runs.swap += 1), { ok: true, summary: 'swapped', touched: [{ element: 'slide-1', what: 'words' as const }], spentUsd: 0 }) };
  return { ...f, runs };
}

async function runWith(q: Query, itemId: string, client: AgentClient, instruction: string, parentId?: string): Promise<RevisionRow> {
  const r = await createRequest(q, { vertical: 'stories', refs, itemId, by: 'tommy', instruction, kind: 'message', parentId: parentId ?? null });
  const row = (await claimNextRequested(q))!;
  assert.equal(row.id, r.id);
  await runAgentMessage(deps(q, client), row);
  return (await getRequest(q, row.id))!;
}

/** Every phrasing from the 2026-12-14 review that asks for a structural change, each quoted from itself. */
const STRUCT_ASKS = [
  'Make it white. Remove the closer.',
  'Looks good overall. Delete slide 4.',
  'Great. Swap the second story for a fresher one.',
  'Thanks!\nAdd a slide about pricing',
  'Please make the cover pop. Also, Drop story 2',
  'Please Remove Story 3',
  'I want you to Swap the Nvidia story',
  'Make it white\nRemove the closer',
  'remove the openai story',
  'swap the gpt-5 story',
  'Replace the drama story with the Sam Altman one',
  'replace the openai devday event',
  'Story 3 should go',
  'The last slide is redundant, kill it',
  'The third story is a repeat, replace it',
  'This question is boring, swap it',
  'Give me a different trivia question',
  "I don't like the second tip, give me another one",
  'Cut it down to 6 slides',
  'Make it 8 slides instead of 10',
  'Too many slides, trim it',
  'We have too many stories, cut one',
  'This story is old news, use something fresher',
  'Use the next story in the pool',
  'Use a different topic',
  'add a cta at the end',
  'Remake it from the laundry robots post',
  'Swap the Nvidia story for another one',
];
/** The clause of each that asks (what the agent quotes). */
const QUOTES: Record<string, string> = {
  'Make it white. Remove the closer.': 'Remove the closer',
  'Looks good overall. Delete slide 4.': 'Delete slide 4',
  'Great. Swap the second story for a fresher one.': 'swap the second story for a fresher one',
  'Thanks!\nAdd a slide about pricing': 'Add a slide about pricing',
  'Please make the cover pop. Also, Drop story 2': 'drop story 2',
  'Make it white\nRemove the closer': 'remove the closer',
};

test('structureReason: every structural phrasing from the review passes when quoted, in any case, from multi-sentence messages', async () => {
  const { structureReason } = await import('@/lib/revisions/agent');
  for (const m of STRUCT_ASKS) assert.equal(structureReason(QUOTES[m] ?? m, m), null, m);
  // Curly quotes, case and spacing don't matter; the quote may carry its own quote marks and end punctuation.
  assert.equal(structureReason('“I don’t like the second tip,  give me another one.”', "I don't like the second tip, give me another one"), null);
});

test('structureReason: recolors, restyles and new photos are refused even when quoted; so is a quote not in the message or under two words', async () => {
  const { structureReason } = await import('@/lib/revisions/agent');
  const white = 'I want a full visual refresh. go with the white color theme across the post and give me a new image of the anthropic ceo';
  for (const q of ['go with the white color theme', 'a new image of the anthropic ceo', 'give me a new image', 'full visual refresh']) assert.match(structureReason(q, white) ?? '', /does not ask to add, remove or replace/, q);
  for (const [q, m] of [['swap the photo on story 3', 'swap the photo on story 3'], ['make the backdrop white', 'make the backdrop white'], ['Make it white', 'Make it white. Remove the closer.']]) assert.match(structureReason(q, m) ?? '', /does not ask/, q);
  assert.match(structureReason('remove the closer', white) ?? '', /is not in the person's message/);
  assert.match(structureReason('remove', 'remove the closer') ?? '', /under two words/);
  assert.match(structureReason(undefined, 'remove the closer') ?? '', /because is missing/);
});

test('arrange remove and add are refused on a recolor message without a quote, and the post keeps every element', async () => {
  const f = structKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('arrange', { op: 'remove', target: { element: 'slide-1' } })], [tu('arrange', { op: 'add', to: 2, kind: 'story', target: { element: 'slide-1' }, because: 'new image of the Anthropic CEO' })], ...FINISH()]);
    const row = await runWith(q, itemId, s.client, 'full visual refresh, white theme across the post, new image of the Anthropic CEO');
    const r1 = text(resultsOf(s.agentReqs[1]!)[0]!.content);
    const r2 = text(resultsOf(s.agentReqs[2]!).at(-1)!.content);
    assert.match(r1, /not_asked/);
    assert.match(r1, /because is missing/);
    assert.match(r1, /Never use arrange or swap_item to get past a check miss/);
    assert.match(r2, /not_asked/);
    assert.match(r2, /does not ask to add, remove or replace an element/);
    assert.deepEqual(f.runs.arrange, []);
    const log = await toolCallsOf(q, row.id);
    assert.ok(log.filter((c) => c.tool === 'arrange').every((c) => !c.ok));
  });
});

test('arrange runs with a quote of the ask ("remove the last story", or a later sentence); a move never needs one', async () => {
  const f = structKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('arrange', { op: 'remove', target: { element: 'slide-1' }, because: 'remove the last story' })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'remove the last story');
    assert.deepEqual(f.runs.arrange, ['remove']);
  });
  const g = structKit();
  await withKits([g.kit], async ({ q, itemId }) => {
    const s = stub([[tu('arrange', { op: 'remove', target: { element: 'slide-1' }, because: 'Remove the closer' })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'Make it white. Remove the closer.');
    assert.deepEqual(g.runs.arrange, ['remove']);
  });
  const h = structKit();
  await withKits([h.kit], async ({ q, itemId }) => {
    const s = stub([[tu('arrange', { op: 'move', to: 1, target: { element: 'slide-1' } })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'make the backdrop white');
    assert.deepEqual(h.runs.arrange, ['move']);
  });
});

test('a two-turn thread: an earlier "Remove slide 3" never opens the gate for a later recolor; an answer to the agent\'s question counts with its request', async () => {
  const f = structKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const first = await createRequest(q, { vertical: 'stories', refs, itemId, by: 'tommy', instruction: 'Remove slide 3', kind: 'message' });
    await q(`UPDATE revisions.requests SET status = 'applied' WHERE id = $1`, [first.id]);
    const s = stub([[tu('arrange', { op: 'remove', target: { element: 'slide-1' }, because: 'Remove slide 3' })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'Make the whole post white', first.id);
    assert.match(text(resultsOf(s.agentReqs[1]!)[0]!.content), /is not in the person's message/);
    assert.deepEqual(f.runs.arrange, []);
  });
  const g = structKit();
  await withKits([g.kit], async ({ q, itemId }) => {
    const asked = await createRequest(q, { vertical: 'stories', refs, itemId, by: 'tommy', instruction: 'Remove one of the stories', kind: 'message' });
    await q(`UPDATE revisions.requests SET status = 'asking', question = 'Which story: the second or the last?' WHERE id = $1`, [asked.id]);
    const s = stub([[tu('arrange', { op: 'remove', target: { element: 'slide-1' }, because: 'Remove one of the stories' })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'the last one', asked.id);
    assert.deepEqual(g.runs.arrange, ['remove']);
  });
});

test('swap_item is refused without a quote of the ask; with one it runs; a kit whose swap keeps the structure (Real or AI) is never gated', async () => {
  const f = structKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub([[tu('swap_item', { target: { element: 'slide-1' }, because: 'make every frame white' })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'make every frame white');
    assert.match(text(resultsOf(s.agentReqs[1]!)[0]!.content), /not_asked/);
    assert.equal(f.runs.swap, 0);
  });
  const g = structKit();
  await withKits([g.kit], async ({ q, itemId }) => {
    const s = stub([[tu('swap_item', { target: { element: 'slide-1' }, because: 'This question is boring, swap it' })], ...FINISH()]);
    await runWith(q, itemId, s.client, 'This question is boring, swap it');
    assert.equal(g.runs.swap, 1);
  });
  for (const m of ['Replace the image in round 2, it is obviously fake', 'The round 1 picture is blurry, replace it', 'Change the image on round 2', 'Round 3 is too easy, use a harder image', "Change round 2's image, it is too obviously AI"]) {
    const h = structKit();
    h.kit.swapKeepsStructure = true;
    await withKits([h.kit], async ({ q, itemId }) => {
      const s = stub([[tu('swap_item', { target: { element: 'slide-1' } })], ...FINISH()]);
      await runWith(q, itemId, s.client, m);
      assert.equal(h.runs.swap, 1, m);
    });
  }
});

test('the live Real or AI kit marks its swap as keeping the structure', async () => {
  const { realOrAiKit } = await import('@/lib/revisions/kits/real-or-ai');
  assert.equal(realOrAiKit.swapKeepsStructure, true);
});

test('render with nothing changed since the last check is refused free: no render, no check', async () => {
  const f = fakeKit();
  await withKits([f.kit], async ({ q, itemId }) => {
    const s = stub(
      [[tu('set', { path: 'slides/0/headline', value: 'A' })], [tu('render')], [tu('set', { path: 'nope', value: 'x' })], [tu('render')], [tu('set', { path: 'slides/0/headline', value: 'B' })], [tu('render')], [tu('type_checks')], [tu('report', { changes: [{ what: 'Slide 1 headline changed', errorCategory: 'wording_style', stageTag: 'copy_write', tools: ['set'] }] })]],
      [miss(['Slide 1 still old']), pass()],
    );
    const row = await run(q, itemId, s.client);
    assert.equal(row.status, 'applied', row.note ?? '');
    assert.equal(f.calls.render, 2, 'the render after only a failed set never drew');
    assert.equal(s.checkReqs.length, 2);
    assert.match(text(resultsOf(s.agentReqs[4]!).at(-1)!.content), /nothing has changed since the last check/);
  });
});

test('a check reply that cannot be read is asked once more before it counts as a miss', async () => {
  const { runChecker, UNREADABLE_MISS } = await import('@/lib/revisions/checker');
  const replies = ['not json at all', JSON.stringify({ done: ['x'], misses: [], unasked: [] })];
  let calls = 0;
  const client: AgentClient = async () => ({ content: [{ type: 'text', text: replies[Math.min(calls++, 1)]! }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } });
  const input = { request: 'r', attachments: [], before: [], after: [], diff: [], follows: [], excused: [], notes: [] };
  const ok = await runChecker(client, async () => null, input);
  assert.equal(calls, 2);
  assert.equal(ok.verdict.pass, true);
  assert.equal(ok.usage.input_tokens, 20, 'both calls are paid for');
  calls = 0;
  replies[1] = 'still not json';
  const bad = await runChecker(client, async () => null, input);
  assert.equal(calls, 2, 'only one retry');
  assert.deepEqual(bad.verdict.misses, [UNREADABLE_MISS]);
});

test('the widening rung never means adding or removing an element', () => {
  const h = rungHint(4, ['set', 'edit_html']);
  assert.match(h, /within the elements asked for/);
  assert.match(h, /never add or remove an element/);
  assert.doesNotMatch(h, /swap_item/);
});

test('design that blanks an element is refused before it saves; a template-drawn element counts as showing something', async () => {
  const { designTool } = await import('@/lib/revisions/toolbox/tools/design');
  const { blankProblem } = await import('@/lib/revisions/toolbox/tools/edit_html');
  assert.match(blankProblem('<div style="background:#fff"></div>', null) ?? '', /the new HTML shows nothing/);
  assert.equal(blankProblem('<div style="background:#fff"></div>', null, { request: 'a blank white closer' }), null);
  assert.equal(blankProblem('{"fill":"#fff"}', null), null, 'a JSON plate is no HTML: design.ts skips it, and it shows nothing only as HTML');
  assert.equal(typeof designTool, 'function');
});

test('edit_html that blanks an element (no words, no picture where it had them) is refused at save: the new HTML shows nothing', async () => {
  const { editHtmlTool, htmlProblems } = await import('@/lib/revisions/toolbox/tools/edit_html');
  const closer = `<div style="background:#000"><img src="https://example.test/logo.png"><p>THAT'S TODAY'S DOWNLOAD</p></div>`;
  const blank = '<div style="position:absolute;inset:0;background:#fff"></div>';
  assert.ok(htmlProblems(blank, { html: closer, placeholders: [], language: 'html' }).some((p) => /the new HTML shows nothing/.test(p)));
  assert.ok(!htmlProblems('<div style="background:#fff"><img src="https://example.test/logo.png"></div>', { html: closer, placeholders: [], language: 'html' }).some((p) => /shows nothing/.test(p)), 'a picture alone still shows something');
  assert.ok(!htmlProblems(blank, { html: '<div style="background:#000"></div>', placeholders: [], language: 'html' }).some((p) => /shows nothing/.test(p)), 'an element that was already blank may stay blank');
  const cur = { html: closer, placeholders: [], language: 'html' as const };
  const blankOf = (next: string, o: { request?: string; textOf?: (h: string) => string } = {}) => htmlProblems(next, cur, o).some((p) => /shows nothing/.test(p));
  // MEDIUM 6: words CSS draws, an icon by role or aria-label, and a plain card the person asked for all count as showing something.
  assert.ok(!blankOf('<style>.t::after{content:"MORNING DOWNLOAD"}</style><div class="t"></div>'), 'CSS content words');
  assert.ok(blankOf('<style>.t::after{content:""}</style><div class="t"></div>'), 'empty CSS content is still nothing');
  assert.ok(!blankOf('<div role="img" class="logo-mark"></div>'), 'role="img"');
  assert.ok(!blankOf('<div aria-label="Helios logo" class="logo-mark"></div>'), 'aria-label');
  assert.ok(!blankOf('<div style="background:#ff6a00"></div>', { request: 'make the closer a plain orange card, no text' }), 'the person asked for a plain card');
  assert.ok(blankOf('<div style="background:#ff6a00"></div>', { request: 'make the closer orange' }), 'a colour alone was not the ask');
  assert.ok(!blankOf('<div data-say="hi"></div>', { textOf: (h) => (h.includes('data-say') ? 'hi' : '') }), "the store's own textOf is used");
  let saves = 0;
  const store = {
    elements: () => ['closer'],
    elementOf: () => 'closer',
    htmlOf: async () => ({ html: closer, placeholders: [], language: 'html' as const }),
    save: async () => ((saves += 1), { ok: true as const, summary: 'saved', touched: [{ element: 'closer', what: 'look' as const }], spentUsd: 0 }),
    handEdited: () => new Set<string>(),
    stillOpen: () => false,
  };
  const tool = editHtmlTool(store as never, async () => ({ html: blank }), 'DS', 0);
  const ctx = { post: { view: { elements: [] } }, meter: { spend: () => {} } } as never;
  const r = await tool.run(ctx, { target: { element: 'closer' }, html: blank });
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.note, /the new HTML shows nothing/);
  assert.equal(saves, 0);
});
