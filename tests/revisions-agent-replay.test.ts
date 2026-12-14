/**
 * Replays of the two Morning Download messages of 2026-12-14 that cost $3.00 and $3.61 (revisions 22779ea3 and
 * 8b2c76e6, 51 and 57 tool calls): white theme across the post and a new photo of the Anthropic CEO. Every design and
 * edit_html call failed with the same API 400, and the agent kept calling them, re-rendering and chasing the same
 * check miss. The scripts follow the real tool sequences (revisions.tool_calls); the check texts are the real ones.
 * Offline: a stubbed client and a fake Stories kit, no model and no paid service is called.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Query } from '@/lib/social/store/pg';

import { apiErrorOf, brokenKeyOf, runAgentMessage, sameMissText, type AgentBlock, type AgentClient, type AgentDeps, type AgentRequest } from '@/lib/revisions/agent';
import type { LoadedPost, RevisionKit, Snapshot, ToolResult } from '@/lib/revisions/kit';
import { clearRegistryForTest, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { claimNextRequested, createRequest, getRequest, toolCallsOf } from '@/lib/revisions/store';
import type { RevisionRow } from '@/lib/revisions/types';

import { setupRevisionsDb } from './fixtures/revisions/pglite';

/** The API error every designer call got that night (request id aside). */
const API_400 = `400 {"type":"error","error":{"type":"invalid_request_error","message":"tool_choice: type \\"tool\\" and \\"any\\" are not supported for this model."},"request_id":"req_011Ci1C1DdagcH6dWw2jBKiW"}`;
const DESIGNER_FAILED = `the designer failed (${API_400}), so nothing was changed`;

/** The check's own words for the one thing it kept seeing, from the eight renders of 22779ea3 (worded fresh each time). */
const GREEN = [
  'The date line on the opener ("THURSDAY, DECEMBER 10") and the closer\'s "THAT\'S TODAY\'S DOWNLOAD" label are now green. That green appears nowhere else in the white theme and was not requested.',
  "The 'THURSDAY, DECEMBER 10' date and the 'THAT'S TODAY'S DOWNLOAD' label are now green, a new accent color that clashes with the white and orange theme.",
  "The 'THURSDAY, DECEMBER 10' date line on the opener and the 'THAT'S TODAY'S DOWNLOAD' label on the closer turned green, which clashes with the white and orange palette.",
  "Opener and closer date/label text ('THURSDAY, DECEMBER 10', 'THAT'S TODAY'S DOWNLOAD') became green, a color nobody asked for.",
  'The opener date line ("THURSDAY, DECEMBER 10") and the closer\'s "THAT\'S TODAY\'S DOWNLOAD" label turned green, which was not requested and sits oddly with the white and orange palette.',
  'Opener and closer accent colors changed: the date line and the "THAT\'S TODAY\'S DOWNLOAD" label turned green, a color not asked for and not part of a white theme.',
  'The date line on the opener and the "That\'s today\'s download" label on the closer are now green. The rest of the accents are orange or black, so the green looks off-palette and wasn\'t requested.',
];
const RING = [
  'The Helios logo circle on the opener and closer lost its white outline ring.',
  'The Helios logo lost its white ring border in the opener and closer.',
  'The HELIOS logo lost its white ring border on the opener and closer.',
];
const OTHERS = [
  "The photo credit on the Amodei frame changed from 'Photo' to 'Photo: Bloomberg'.",
  'The new Amodei photo is a cropped, darker stage shot with a black background, so the CEO frame looks heavy against the white theme.',
  'The photo_log entries for stories 1 and 2 were repointed from YouTube URLs to stored jpg frame images.',
  'The story counters were changed to "/ 03", but the post still has four story frames and the opener still says "4 STORIES".',
];

const WHITE_THEME = 'I want a full visual refresh. go with the white color theme across the post and give me a new image of the anthropic ceo';
const WHITE_THEME_2 = 'I want the whole post to be the white theme. and a new photo of anthropic ceo';
const CEO_URL = 'https://upload.wikimedia.org/wikipedia/commons/e/e4/Dario_Amodei_at_TechCrunch_Disrupt_2023_01_%28cropped%29.jpg';

// ---- A Morning Download (Stories) post: opener, four stories, closer ----

type Frame = { kind: string; backdrop: string; credit: string; photo: string; html?: string };
type Recipe = { frames: Frame[] };
const ELEMENTS = ['opener', 'story-1', 'story-2', 'story-3', 'story-4', 'closer'];

function storiesKit(o: { designer: 'broken' | 'works'; throwFromEditHtml?: boolean }) {
  const frames: Frame[] = ELEMENTS.map((id) => ({ kind: id.replace(/-\d$/, ''), backdrop: 'orange', credit: 'Photo', photo: `${id}.jpg` }));
  const post = { recipe: { frames } as Recipe, files: ELEMENTS.map((id, i) => `0${i + 1}-${id}.v0.jpg`) };
  const calls = { designer: 0, render: 0, arrange: [] as string[], find: 0 };
  let version = 0;
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const loaded = (): LoadedPost => ({
    status: 'review',
    recipe: copy(post.recipe),
    files: [...post.files],
    view: {
      vertical: 'stories',
      status: 'review',
      elements: post.recipe.frames.map((f, i) => ({
        id: ELEMENTS[i] ?? `frame-${i + 1}`,
        kind: f.kind,
        label: `Frame ${i + 1}`,
        fields: [
          { path: `frames/${i + 1}/backdrop`, kind: 'enum' as const, value: f.backdrop },
          { path: `frames/${i + 1}/photo/credit`, kind: 'text' as const, value: f.credit },
        ],
      })),
    },
  });
  const indexOf = (element: string | undefined) => ELEMENTS.indexOf(element ?? '');
  const touched = (i: number, what: 'look' | 'words' | 'media' = 'look') => [{ element: ELEMENTS[i]!, what }];
  /** The real designer path (toolbox/commit.ts paid()): a thrown API error becomes a failed result naming it. */
  const designer = async (): Promise<ToolResult | null> => {
    calls.designer += 1;
    if (o.designer === 'broken') return { ok: false, error: 'failed', note: DESIGNER_FAILED, spentUsd: 0 };
    return null;
  };
  const kit: RevisionKit = {
    vertical: 'stories',
    label: 'Morning Download',
    stageTags: ['design', 'photo_pick'],
    guide: { steps: 'STEPS', design: 'DESIGN', rules: 'RULES', fields: 'FIELDS' },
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
          const m = /^frames\/(\d+)\/(backdrop|photo\/credit)$/.exec(a.path);
          const f = m ? post.recipe.frames[Number(m[1]) - 1] : undefined;
          if (!m || !f) return { ok: false, error: 'not_found', note: 'no such path', spentUsd: 0 };
          if (m[2] === 'backdrop') f.backdrop = String(a.value);
          else f.credit = String(a.value);
          return { ok: true, summary: `Set ${a.path}.`, touched: touched(Number(m[1]) - 1), spentUsd: 0 };
        },
      },
      browse: { estimateUsd: () => 0, run: async () => ({ ok: true, summary: '4 from photos', touched: [], spentUsd: 0, data: { items: [CEO_URL] } }) },
      find: {
        estimateUsd: () => 0.07,
        async run(ctx, a) {
          calls.find += 1;
          if (!a.url) return { ok: false, error: 'failed', note: `No photo found for "${a.query}" in the photo bank or the open archives; try other words. The original was kept.`, spentUsd: 0 };
          ctx.meter.spend(0.0001);
          const i = indexOf(a.target.element);
          post.recipe.frames[i]!.photo = a.url;
          return { ok: true, summary: `New photo: frames/${i + 1}/photo, frames/${i + 1}/photo_log.`, touched: touched(i, 'media'), spentUsd: 0.0001 };
        },
      },
      arrange: {
        estimateUsd: () => 0,
        async run(_ctx, a) {
          calls.arrange.push(String(a.op));
          return { ok: true, summary: `${a.op} done`, touched: touched(5), spentUsd: 0 };
        },
      },
      design: {
        estimateUsd: () => 0,
        async run(_ctx, a) {
          const failed = await designer();
          if (failed) return failed;
          const i = indexOf(a.target.element);
          post.recipe.frames[i]!.html = `designed: ${a.brief}`;
          return { ok: true, summary: `Made a custom design for Frame ${i + 1}.`, touched: touched(i), spentUsd: 0 };
        },
      },
      edit_html: {
        estimateUsd: () => 0,
        async run(_ctx, a) {
          const i = indexOf(a.target.element);
          if (!a.html) {
            if (o.throwFromEditHtml && o.designer === 'broken') {
              calls.designer += 1;
              throw new Error(API_400);
            }
            const failed = await designer();
            if (failed) return failed;
          }
          post.recipe.frames[i]!.html = a.html ?? `edited: ${a.brief}`;
          return { ok: true, summary: `Frame ${i + 1} is now drawn from its own HTML.`, touched: touched(i), spentUsd: 0 };
        },
      },
    },
    factCheck: async () => ({ hard: [], soft: [] }),
    typeChecks: async () => ({ hard: [], soft: [] }),
    render: async (_ctx, t) => {
      calls.render += 1;
      version += 1;
      const changed = new Set(t.map((x) => x.element));
      post.files = post.files.map((f, i) => (changed.has(ELEMENTS[i]!) ? f.replace(/\.v\d+\./, `.v${version}.`) : f));
      return { files: [...post.files], images: post.files.map((f) => `https://example.test/${f}?token=t`) };
    },
    view: async () => ELEMENTS.map((id) => `https://example.test/${id}.jpg`),
    unschedule: async () => ({ ok: true, note: 'back to review' }),
  };
  return { kit, post, calls };
}

// ---- The scripted client (the check call has no tools; its verdicts come in order, the last repeats) ----

let ids = 0;
const tu = (name: string, input: unknown = {}): AgentBlock => ({ type: 'tool_use', id: `tu_${++ids}`, name, input });
type V = { done: string[]; misses: string[]; unasked: string[] };
const seesOnly = (...unasked: string[]): V => ({ done: ['Every frame has the white backdrop', 'Frame 4 has a new photo of Dario Amodei'], misses: [], unasked });
const PASS: V = { done: ['Every frame has the white backdrop', 'Frame 4 has a new photo of Dario Amodei'], misses: [], unasked: [] };

function stub(turns: AgentBlock[][], verdicts: V[]) {
  const agentReqs: AgentRequest[] = [];
  const checkReqs: AgentRequest[] = [];
  let i = 0;
  const client: AgentClient = async (req) => {
    const usage = { input_tokens: 30_000, output_tokens: 150 };
    if (!req.tools) {
      checkReqs.push(req);
      const v = verdicts[Math.min(checkReqs.length - 1, verdicts.length - 1)]!;
      return { content: [{ type: 'text', text: JSON.stringify(v) }], stop_reason: 'end_turn', usage: { input_tokens: 25_000, output_tokens: 1500 } };
    }
    agentReqs.push(JSON.parse(JSON.stringify(req)));
    if (i >= turns.length) throw new Error('scripted client ran out of turns');
    const turn = turns[i++]!;
    return { content: turn, stop_reason: 'tool_use', usage };
  };
  return { client, agentReqs, checkReqs, turnsUsed: () => i };
}

const logs: { message: string; fields?: Record<string, unknown> }[] = [];
const deps = (q: Query, client: AgentClient): AgentDeps => ({ q, client, notify: async () => {}, now: () => new Date('2026-12-14T07:00:00Z'), log: (message, fields) => void logs.push({ message, fields }) });

async function replay(kit: RevisionKit, client: AgentClient, instruction: string): Promise<RevisionRow> {
  const { q, itemId } = await setupRevisionsDb();
  clearRegistryForTest();
  try {
    registerKit(kit);
    const r = await createRequest(q, { vertical: 'stories', refs: { postId: 'p1' }, itemId, by: 'tommy', instruction, kind: 'message' });
    const row = (await claimNextRequested(q))!;
    assert.equal(row.id, r.id);
    await runAgentMessage(deps(q, client), row);
    const done = (await getRequest(q, row.id))!;
    (done as RevisionRow & { log?: Awaited<ReturnType<typeof toolCallsOf>> }).log = await toolCallsOf(q, row.id);
    return done;
  } finally {
    restoreRegistryForTest();
  }
}
const logOf = (row: RevisionRow) => (row as RevisionRow & { log: Awaited<ReturnType<typeof toolCallsOf>> }).log.map((c) => ({ ...c, summary: c.summary ?? '' }));
const resultsOf = (req: AgentRequest) =>
  req.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => (b as { type: string }).type === 'tool_result') as { content: unknown; is_error?: boolean }[];
const text = (c: unknown) => JSON.stringify(c);

/** The opening of both runs: read, view, six white backdrops, find refused before cost, cost, three finds by words, browse, find by link. */
const OPENING = (): AgentBlock[][] => [
  [tu('read_post'), tu('view')],
  ELEMENTS.map((_, i) => tu('set', { path: `frames/${i + 1}/backdrop`, value: 'white' })),
  [tu('find', { query: 'Dario Amodei Anthropic CEO', target: { element: 'story-4' } })],
  [tu('cost', { steps: [{ tool: 'find', args: { query: 'Dario Amodei Anthropic CEO', target: { element: 'story-4' } } }] })],
  [tu('find', { query: 'Dario Amodei Anthropic CEO', target: { element: 'story-4' } })],
  [tu('find', { query: 'Dario Amodei', target: { element: 'story-4' } })],
  [tu('browse', { pool: 'photos', query: 'Amodei' })],
  [tu('find', { query: 'Anthropic chief executive portrait', target: { element: 'story-4' } })],
  [tu('find', { url: CEO_URL, target: { element: 'story-4' } })],
];

// ---- Pure pieces ----

test('apiErrorOf: the designer\'s 400 is an API error with a short form; a refusal, bad_args or "no photo found" is not', () => {
  assert.equal(apiErrorOf(`failed: ${DESIGNER_FAILED}`), '400 tool_choice: type "tool" and "any" are not supported for this model.');
  assert.equal(apiErrorOf(`failed: ${DESIGNER_FAILED.replace('req_011Ci1C1DdagcH6dWw2jBKiW', 'req_other')}`), apiErrorOf(`failed: ${DESIGNER_FAILED}`), 'the request id is not part of the error');
  assert.equal(apiErrorOf('failed: the writer failed (529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}})'), '529 Overloaded');
  assert.equal(apiErrorOf('failed: overloaded_error'), 'overloaded_error');
  for (const no of ['failed: No photo found for "Dario Amodei" in the photo bank or the open archives; try other words. The original was kept.', 'bad_args: frames/4/photo/focus already has that value.', 'failed: the page could not be read (404 Not Found)', 'refused: no structural change was asked for']) {
    assert.equal(apiErrorOf(no), null, no);
  }
});

test('brokenKeyOf: edit_html with html as is calls no model, so it is never counted; a brief is', () => {
  assert.equal(brokenKeyOf('edit_html', { html: '<div>x</div>', target: { element: 'closer' } }), null);
  assert.equal(brokenKeyOf('edit_html', { brief: 'dark label', target: { element: 'closer' } }), 'edit_html');
  assert.equal(brokenKeyOf('design', { brief: 'x' }), 'design');
  assert.equal(brokenKeyOf('render', {}), null);
});

test('sameMissText: the check\'s seven wordings of the green label are one miss; the logo ring and the photo credit are others', () => {
  for (const a of GREEN) for (const b of GREEN) assert.ok(sameMissText(a, b), `${a}\n${b}`);
  for (const a of RING) for (const b of RING) assert.ok(sameMissText(a, b), `${a}\n${b}`);
  for (const g of GREEN) {
    for (const r of RING) assert.ok(!sameMissText(g, r), `${g}\n${r}`);
    for (const x of OTHERS) assert.ok(!sameMissText(g, x), `${g}\n${x}`);
  }
});

// ---- (a) The designer throws the real 400 ----

test('(a) replay 22779ea3: the designer\'s 400 twice breaks design, a third call is refused free, and once edit_html breaks too the message ends failed, not paused for money', async () => {
  const f = storiesKit({ designer: 'broken' });
  const turns: AgentBlock[][] = [
    ...OPENING(),
    [tu('render')], // check 1: green, ring
    [tu('set', { path: 'frames/4/photo/credit', value: 'Photo: TechCrunch / Wikimedia Commons' })],
    [tu('design', { brief: 'White theme opener: date line dark, not green; restore the logo ring', target: { element: 'opener' } }), tu('design', { brief: 'White theme closer: label dark, not green; restore the logo ring', target: { element: 'closer' } })],
    [tu('edit_html', { brief: 'Date line dark grey instead of green, logo ring back', target: { element: 'opener' } })],
    [tu('design', { brief: 'Closer: label dark instead of green', target: { element: 'closer' } })], // refused: broken
    [tu('read_guide', { section: 'design' })],
    [tu('render')], // check 2: green again (streak 2)
    [tu('find', { url: 'https://assets.bwbx.io/images/users/iqjWHBFdfxIU/iBy5YfpU7x_s/v16/1200x800.jpg', target: { element: 'story-4' } }), tu('edit_html', { brief: 'Make the green label dark grey and restore the logo ring. Nothing else.', target: { element: 'closer' } }), tu('set', { path: 'frames/4/photo/credit', value: 'Photo: Bloomberg' })],
    // What the live run did next (seq 26-51): more renders, report refusals and ten more designer calls. Never reached.
    ...Array.from({ length: 30 }, () => [tu('design', { brief: 'White closer: sign-off label in dark text', target: { element: 'closer' } }), tu('render')]),
  ];
  const s = stub(turns, [seesOnly(GREEN[0]!, RING[0]!), seesOnly(GREEN[1]!, RING[1]!, OTHERS[1]!), seesOnly(GREEN[2]!)]);
  logs.length = 0;
  const row = await replay(f.kit, s.client, WHITE_THEME);

  assert.equal(row.status, 'failed', row.note ?? '');
  assert.notEqual(row.status, 'waiting_ok');
  assert.equal(row.estimateUsd ?? null, null, 'no money pause');
  assert.match(row.note ?? '', /Stopped: a tool broke/);
  assert.match(row.note ?? '', /design \(400 tool_choice: type "tool" and "any" are not supported for this model\.\)/);
  assert.match(row.note ?? '', /edit_html with a brief/);
  assert.match(row.note ?? '', /Done so far: Every frame has the white backdrop; Frame 4 has a new photo of Dario Amodei\./);
  assert.match(row.note ?? '', /Nothing more was spent once it broke/);
  assert.match(row.note ?? '', /system outage/);

  // The designer ran four times (design twice, edit_html twice); the third design call never reached it.
  assert.equal(f.calls.designer, 4);
  const log = logOf(row);
  const refused = log.find((c) => c.tool === 'design' && c.summary.startsWith('broken:'));
  assert.ok(refused, 'the third design call is refused as broken');
  assert.equal(refused.spendUsd, 0, 'at no cost');
  assert.match(text(resultsOf(s.agentReqs[14]!).at(-1)!.content), /design is broken right now \(400 tool_choice.*don't call it again in this message/);
  // The set after the edit_html that broke it, in the same turn, did not run.
  assert.equal(log.at(-1)!.tool, 'edit_html');
  assert.ok(log.length <= 26, `far fewer calls than the live 51 (${log.length})`);
  assert.equal(s.checkReqs.length, 2, 'two checks, not eight');
  assert.equal(f.calls.render, 2);
  assert.equal(s.turnsUsed(), 17, 'the scripted tail after the stop never ran');
  // The new photo found in the last turn was not rendered yet, so the post is put back whole (as A4 does).
  assert.match(row.note ?? '', /A change after the last check was not rendered yet, so nothing is kept\. The post was put back as it was before this message\./);
  assert.equal(f.post.recipe.frames[0]!.backdrop, 'orange');
  assert.ok(logs.some((l) => l.message === 'revision_agent_tool_broken' && l.fields?.tool === 'design'));
  assert.ok(logs.some((l) => l.message === 'revision_agent_broken_stop'));
});

test('(a) replay 8b2c76e6: edit_html throwing the 400 counts the same; the run ends before the blank closer and the arrange loop', async () => {
  const f = storiesKit({ designer: 'broken', throwFromEditHtml: true });
  const turns: AgentBlock[][] = [
    ...OPENING(),
    [tu('render')], // check 1
    [tu('set', { path: 'frames/4/photo/credit', value: 'Photo: TechCrunch / Wikimedia Commons' }), tu('type_checks')],
    [tu('render')], // check 2: streak 2
    [tu('edit_html', { brief: 'Change only the date line color from green to the dark text color.', target: { element: 'opener' } }), tu('edit_html', { brief: "Change only the \"THAT'S TODAY'S DOWNLOAD\" label color from green to dark.", target: { element: 'closer' } })],
    [tu('design', { brief: 'On the white backdrop, keep the date line dark.', target: { element: 'opener' } })],
    [tu('render')], // live check 3: now refused free (nothing changed since check 2)
    [tu('design', { brief: 'White backdrop: label dark instead of green, logo ring back.', target: { element: 'closer' } })], // design broken: every route is
    // What the live run did next: a blank closer from html as is, a rewritten closer, then arrange remove/add five times.
    [tu('edit_html', { html: '<div style="position:absolute;inset:0;background:#fff"></div>', target: { element: 'closer' } })],
    [tu('arrange', { op: 'remove', target: { element: 'closer' } })],
  ];
  const s = stub(turns, [seesOnly(GREEN[4]!, RING[0]!), seesOnly(GREEN[5]!), seesOnly(GREEN[6]!, RING[1]!)]);
  const row = await replay(f.kit, s.client, WHITE_THEME_2);

  assert.equal(row.status, 'failed', row.note ?? '');
  assert.match(row.note ?? '', /Stopped: a tool broke/);
  assert.match(row.note ?? '', /edit_html with a brief \(its designer\) \(400 tool_choice/);
  const log = logOf(row);
  assert.equal(log.at(-1)!.tool, 'design');
  assert.ok(log.length <= 25, `far fewer calls than the live 57 (${log.length})`);
  // The third render came after only failed calls: refused free, so it never paid for the same check again (cost-review cut 2).
  assert.equal(s.checkReqs.length, 2);
  assert.ok(log.some((c) => c.tool === 'render' && !c.ok && /nothing has changed since the last check/.test(c.summary ?? '')));
  assert.deepEqual(f.calls.arrange, []);
  assert.equal(f.post.recipe.frames[5]!.html, undefined, 'the closer was never blanked');
  // Ended right after a checked render: the work stays (Undo puts it back).
  assert.match(row.note ?? '', /What was changed so far is on the post; Undo puts it back\./);
  assert.equal(f.post.recipe.frames[0]!.backdrop, 'white');
});

test('(a) a broken designer leaves edit_html with html as is running, and a failure that is not the API never breaks a tool', async () => {
  const f = storiesKit({ designer: 'broken' });
  const turns: AgentBlock[][] = [
    [tu('read_post')],
    [tu('edit_html', { brief: 'dark label', target: { element: 'closer' } }), tu('edit_html', { brief: 'dark label', target: { element: 'closer' } }), tu('edit_html', { brief: 'dark label', target: { element: 'closer' } })],
    [tu('cost', { steps: [] })],
    [tu('find', { query: 'nobody', target: { element: 'story-4' } }), tu('find', { query: 'nobody', target: { element: 'story-4' } }), tu('find', { query: 'nobody', target: { element: 'story-4' } })],
    [tu('edit_html', { html: '<div><p>THAT\'S TODAY\'S DOWNLOAD</p></div>', target: { element: 'closer' } })],
    [tu('render')],
    [tu('type_checks')],
    [tu('report', { changes: [{ what: 'Closer label dark', errorCategory: 'other', stageTag: 'design', tools: ['edit_html'] }] })],
  ];
  const s = stub(turns, [{ done: ['Closer label is dark'], misses: [], unasked: [] }]);
  const row = await replay(f.kit, s.client, 'make the closer label dark');
  assert.equal(row.status, 'applied', row.note ?? '');
  const log = logOf(row);
  const edits = log.filter((c) => c.tool === 'edit_html');
  assert.deepEqual(edits.map((c) => c.summary.split(':')[0]), ['failed', 'failed', 'broken', 'Frame 6 is now drawn from its own HTML.'.split(':')[0]]);
  assert.equal(f.calls.designer, 2);
  assert.equal(f.calls.find, 3, '"no photo found" three times is not an outage');
  assert.ok(log.filter((c) => c.tool === 'find').every((c) => c.summary.startsWith('failed:')));
});

// ---- (b) Structure stays: arrange remove on the closer for a recolor message ----

test('(b) replay 8b2c76e6: arrange remove and add on the closer are refused on a white-theme message; the post keeps all six frames', async () => {
  const f = storiesKit({ designer: 'works' });
  const turns: AgentBlock[][] = [
    ...OPENING(),
    [tu('arrange', { op: 'remove', target: { element: 'closer' } })],
    // Quoting the person's own words does not help when they ask for a new photo, not a new frame.
    [tu('arrange', { op: 'add', to: 6, kind: 'closer', target: { element: 'story-4' }, because: 'a new photo of Anthropic CEO' })],
    [tu('arrange', { op: 'remove', target: { element: 'story-4' }, because: 'remove the closer' })],
    [tu('render')],
    [tu('type_checks')],
    [tu('report', { changes: [{ what: 'Every frame white', errorCategory: 'other', stageTag: 'design', tools: ['set'] }, { what: 'New CEO photo', errorCategory: 'other', stageTag: 'photo_pick', tools: ['find'] }] })],
  ];
  const s = stub(turns, [PASS]);
  const row = await replay(f.kit, s.client, WHITE_THEME_2);
  assert.equal(row.status, 'applied', row.note ?? '');
  assert.deepEqual(f.calls.arrange, [], 'no arrange ran');
  const arranges = logOf(row).filter((c) => c.tool === 'arrange');
  assert.equal(arranges.length, 3);
  assert.ok(arranges.every((c) => !c.ok && /^refused: because/.test(c.summary ?? '')), JSON.stringify(arranges.map((c) => c.summary)));
  assert.match(arranges[0]!.summary ?? '', /because is missing/);
  assert.match(arranges[1]!.summary ?? '', /does not ask to add, remove or replace an element/);
  assert.match(arranges[2]!.summary ?? '', /is not in the person's message/);
  assert.equal(f.post.recipe.frames.length, 6);
  assert.match(text(resultsOf(s.agentReqs[10]!).at(-1)!.content), /keeps every element it has unless the person asked to add, remove or replace one/);
});

// ---- (c) The same miss three times: the fourth render is refused ----

test('(c) the check sees the green label three renders in a row with only field changes between: the fourth render is refused free; an edit_html opens it again', async () => {
  const f = storiesKit({ designer: 'works' });
  const turns: AgentBlock[][] = [
    [tu('read_post')],
    ELEMENTS.map((_, i) => tu('set', { path: `frames/${i + 1}/backdrop`, value: 'white' })),
    [tu('render')], // check 1
    [tu('set', { path: 'frames/4/photo/credit', value: 'Photo: TechCrunch / Wikimedia Commons' })],
    [tu('render')], // check 2
    [tu('set', { path: 'frames/4/photo/credit', value: 'Photo: Bloomberg' })],
    [tu('render')], // check 3
    [tu('set', { path: 'frames/4/photo/credit', value: 'Photo' })],
    [tu('render')], // refused: no check paid
    [tu('render')], // still refused
    [tu('edit_html', { brief: 'Date line and sign-off label in the dark text colour, not green. Nothing else.', target: { element: 'opener' } })],
    [tu('render')], // check 4 passes
    [tu('type_checks')],
    [tu('report', { changes: [{ what: 'Every frame white', errorCategory: 'other', stageTag: 'design', tools: ['set', 'edit_html'] }, { what: 'New CEO photo', errorCategory: 'other', stageTag: 'photo_pick', tools: ['find'] }] })],
  ];
  const s = stub(turns, [seesOnly(GREEN[0]!, RING[0]!), seesOnly(GREEN[3]!, OTHERS[0]!), seesOnly(GREEN[2]!, RING[2]!), PASS]);
  logs.length = 0;
  const row = await replay(f.kit, s.client, 'make the whole post the white theme');
  assert.equal(row.status, 'applied', row.note ?? '');
  const renders = logOf(row).filter((c) => c.tool === 'render');
  assert.equal(renders.length, 6);
  assert.deepEqual(renders.map((c) => c.ok), [true, true, true, false, false, true]);
  for (const r of renders.slice(3, 5)) {
    assert.match(r.summary, /the last three checks saw the same thing/);
    assert.equal(r.spendUsd, 0);
  }
  assert.match(text(resultsOf(s.agentReqs[9]!).at(-1)!.content), /change something first: the last three checks saw the same thing \(The 'THURSDAY, DECEMBER 10' date line/);
  assert.equal(s.checkReqs.length, 4, 'the refused renders paid for no check');
  assert.equal(f.calls.render, 4, 'and drew nothing');
  // Per-turn spend in the logs: every agent turn and every check, with its price and tokens.
  const turnLogs = logs.filter((l) => l.message === 'revision_agent_turn');
  assert.equal(turnLogs.length, s.agentReqs.length);
  assert.deepEqual(turnLogs.map((l) => l.fields?.turn), turnLogs.map((_, i) => i + 1));
  for (const l of turnLogs) {
    assert.equal(l.fields?.inputTokens, 30_000);
    assert.equal(l.fields?.outputTokens, 150);
    assert.ok(Number(l.fields?.usd) > 0);
    assert.ok(Array.isArray(l.fields?.tools));
  }
  assert.ok(Number(turnLogs.at(-1)!.fields?.images) > 0, 'the latest render\'s images are counted');
  const checkLogs = logs.filter((l) => l.message === 'revision_agent_check');
  assert.equal(checkLogs.length, 4);
  assert.equal(checkLogs[0]!.fields?.inputTokens, 25_000);
  assert.deepEqual(checkLogs.map((l) => l.fields?.pass), [false, false, false, true]);
});

test('(c) a successful edit_html between checks starts the streak over: no render is refused', async () => {
  const f = storiesKit({ designer: 'works' });
  const fix = (n: number) => [tu('edit_html', { brief: `try ${n}: label dark`, target: { element: 'closer' } })];
  const turns: AgentBlock[][] = [[tu('read_post')], fix(1), [tu('render')], fix(2), [tu('render')], fix(3), [tu('render')], fix(4), [tu('render')], [tu('type_checks')], [tu('report', { changes: [{ what: 'Label dark', errorCategory: 'other', stageTag: 'design', tools: ['edit_html'] }] })]];
  const s = stub(turns, [seesOnly(GREEN[0]!), seesOnly(GREEN[1]!), seesOnly(GREEN[2]!), { done: ['Label dark'], misses: [], unasked: [] }]);
  const row = await replay(f.kit, s.client, 'make the closer label dark');
  assert.equal(row.status, 'applied', row.note ?? '');
  assert.ok(logOf(row).filter((c) => c.tool === 'render').every((c) => c.ok));
  assert.equal(s.checkReqs.length, 4);
});

// ---- (d) Report before the check passes ----

test('(d) report after a missed check is refused, as live (22779ea3 seq 29, 35, 37, 45, 47)', async () => {
  const f = storiesKit({ designer: 'works' });
  const rep = { changes: [{ what: 'Switched every frame to the white backdrop.', errorCategory: 'other', stageTag: 'design', tools: ['set'] }] };
  const turns: AgentBlock[][] = [
    [tu('read_post')],
    ELEMENTS.map((_, i) => tu('set', { path: `frames/${i + 1}/backdrop`, value: 'white' })),
    [tu('render')],
    [tu('report', rep)],
    [tu('type_checks')],
    [tu('report', rep)],
    [tu('design', { brief: 'Date line dark, not green', target: { element: 'opener' } })],
    [tu('render'), tu('type_checks')],
    [tu('report', rep)],
  ];
  const s = stub(turns, [seesOnly(GREEN[0]!), { done: ['Every frame has the white backdrop'], misses: [], unasked: [] }]);
  const row = await replay(f.kit, s.client, 'make the whole post the white theme');
  const reports = logOf(row).filter((c) => c.tool === 'report');
  assert.equal(reports.length, 3);
  assert.match(reports[0]!.summary, /report refused: still needs type_checks after the last change/);
  assert.match(reports[1]!.summary, /report refused: the check on the latest render has not passed\. It still sees: changed without being asked: The date line on the opener/);
  assert.ok(reports[2]!.ok);
  assert.equal(row.status, 'applied', row.note ?? '');
});

// ---- (e) A healthy run ----

test('(e) a healthy run of the same message: a working designer and a passing check finish applied in a few calls', async () => {
  const f = storiesKit({ designer: 'works' });
  const turns: AgentBlock[][] = [
    [tu('read_post'), tu('view')],
    ELEMENTS.map((_, i) => tu('set', { path: `frames/${i + 1}/backdrop`, value: 'white' })),
    [tu('cost', { steps: [{ tool: 'find', args: { url: CEO_URL, target: { element: 'story-4' } } }] })],
    [tu('find', { url: CEO_URL, target: { element: 'story-4' } }), tu('design', { brief: 'White opener: date line in the dark text colour', target: { element: 'opener' } })],
    [tu('render'), tu('type_checks')],
    [tu('report', { changes: [{ what: 'Every frame white', errorCategory: 'other', stageTag: 'design', tools: ['set', 'design'] }, { what: 'New CEO photo', errorCategory: 'other', stageTag: 'photo_pick', tools: ['find'] }] })],
  ];
  const s = stub(turns, [PASS]);
  const row = await replay(f.kit, s.client, WHITE_THEME);
  assert.equal(row.status, 'applied', row.note ?? '');
  const log = logOf(row);
  assert.equal(log.length, 14);
  assert.ok(log.every((c) => c.ok));
  assert.equal(s.agentReqs.length, 6);
  assert.equal(s.checkReqs.length, 1);
  assert.equal(f.calls.designer, 1);
  assert.equal(f.post.recipe.frames[4]!.photo, CEO_URL);
});
