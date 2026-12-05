/**
 * Offline tests for the post generator's architect (generator-contract.md §7): validateCharter's
 * rules, assembleCharter's copying, the architect loop on the stub, the client tools and the lab page.
 * Nothing here reaches Claude, a network or a database: the model is the stub or a script, the banks
 * are stand-ins, and the one "live" bank exercised reads local manifests (or a fake query).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import { CAPABILITIES, LOOKS } from '@/lib/capabilities';
import { architectTools, writeCharter } from '@/lib/wild-card/generator/architect';
import { assembleCharter } from '@/lib/wild-card/generator/assemble';
import { renderCharterLab } from '@/lib/wild-card/generator/lab';
import { bankRowLine, cutoutRows, liveArchitectSources, logoRows, lookNoteText, makeArchitectTools, selectOnly } from '@/lib/wild-card/generator/lookups';
import { briefFromUser, stubArchitectCreate, stubArchitectSources, stubCharterInput } from '@/lib/wild-card/generator/stub';
import { ARCHITECT_MODEL_DEFAULT, ARCHITECT_SEARCHES, CHECK_PREFIX, DURABLE_ASSET_TOOL, MAX_WORDS_PER_LINE, type CharterDraft } from '@/lib/wild-card/generator/types';
import { validateCharter } from '@/lib/wild-card/generator/validate';
import { StepError } from '@/lib/wild-card/ideator/loop';
import type { Brief, PoolCard } from '@/lib/wild-card/ideator/types';
import { claudeCostUsd, createSpendTally, SpendCapError, type MessagesCreate } from '@/lib/wild-card/trend/llm';
import type { Post } from '@/lib/wild-card/trend/types';

// ---------- fixtures ----------

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function brief(over: Partial<Brief> = {}): Brief {
  return {
    id: 'lab-2026-12-05-ig:A-idea-1',
    night: '2026-12-05',
    seed: null,
    ideaId: 'idea-1',
    cardPostId: 'ig:A',
    title: 'Where to switch the AI off',
    idea: 'Point: you can switch some AI off.\nWe say, in order:\n- Canva has a switch\n- Google does not\nStance: neutral.',
    format: 'carousel',
    tools: ['Feed slides and carousels'],
    borrowedTrick: 'A question answered by one toggle',
    hook: 'WHERE CAN YOU SWITCH THE AI OFF?',
    cta: 'Comment the tool you want a switch for.',
    facts: [
      { claim: 'Canva added an off switch for its generative AI.', sourceUrl: 'https://example.com/canva' },
      { claim: 'Google says AI Overviews cannot be turned off.', sourceUrl: 'https://example.com/google' },
    ],
    droppedFacts: [],
    forTheMaker: 'Draw the toggle; no screenshots.',
    stands: true,
    ...over,
  };
}

function poolCard(id: string, files: string[]): PoolCard {
  const post = {
    id,
    shortcode: id,
    permalink: `https://www.instagram.com/p/${id}/`,
    username: `page_${id}`,
    format: 'carousel',
    takenAt: '2026-12-01T00:00:00Z',
    caption: 'What if AI came with an off switch?',
    likes: 1000,
    comments: 50,
    views: null,
    media: [],
  } as unknown as Post;
  return {
    postId: id,
    input: {
      post,
      facts: { postId: id, username: post.username, followers: 50_000, accountKind: 'creator', usualEngagement: null, timesUsual: 3, isCollab: false, audio: null, ageDays: 3, format: 'carousel', slideCount: files.length, durationS: null, score: 3 },
      images: { postId: id, files },
      comments: [],
    },
    runDir: `runs/${id}`,
    judgement: { postId: id, judge: 'haiku', model: 'claude-haiku-5-5', answers: {}, inputTokens: 0, outputTokens: 0, costUsd: 0 },
    questionSet: 'q1',
    card: {
      postId: id,
      format: 'carousel',
      hook: { words: 'What if AI came with an off switch?', type: 'question' },
      skeleton: 'Question, toggle, payoff.',
      look: 'Empty slides, one toggle.',
      tone: 'calm',
      whyItWorked: ['A wish people already have'],
      borrowHow: 'Answer a wish with one toggle.',
      borrowWhat: 'The question-to-toggle payoff',
      audienceFit: 'Everyone who uses AI tools.',
      model: 'claude-opus-5-5',
      costUsd: 0,
    },
    strength: 0.8,
    addedAt: '2026-12-01T03:00:00Z',
    rescoredAt: '2026-12-04T03:00:00Z',
    thumb: null,
    note: null,
  } as unknown as PoolCard;
}

type Input = ReturnType<typeof stubCharterInput> & Record<string, any>;
/** A charter for the fixture brief (carousel, two facts) that passes every rule. */
const good = (format: Brief['format'] = 'carousel', facts = 2): Input => structuredClone(stubCharterInput({ format, facts })) as Input;

function fails(mutate: (x: any) => void, pattern: RegExp, b: Brief = brief()): void {
  const x = good(b.format, b.facts.length);
  mutate(x);
  const r = validateCharter(x, b);
  assert.equal(r.ok, false, `expected a failure matching ${pattern}`);
  if (!r.ok) assert.ok(r.errors.some((e) => pattern.test(e)), `no error matched ${pattern}; got:\n- ${r.errors.join('\n- ')}`);
}

const longLine = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const words = (name: string, tags = ['message']) => ({ name, kind: 'words', tags, what: 'A line', text: 'write', says: 'What it must say', room: 'One line' });
const picture = (name: string) => ({ name, kind: 'picture', tags: ['proof'], what: 'A picture', text: null, says: null, room: null });

function recording(inner: MessagesCreate): { create: MessagesCreate; requests: Anthropic.MessageCreateParamsNonStreaming[] } {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    requests,
    create: async (p) => {
      requests.push(structuredClone(p));
      return inner(p);
    },
  };
}

// ---------- validateCharter ----------

test('validateCharter: the stub charter passes for every format, and maps snake_case to the CharterDraft', () => {
  for (const format of ['photo', 'carousel', 'reel'] as const) {
    const b = brief({ format });
    const r = validateCharter(good(format), b);
    assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  }
  const r = validateCharter(good(), brief());
  assert.ok(r.ok);
  const d = r.value;
  assert.equal(d.replace.hook, null);
  assert.match(d.replace.borrowedTrick ?? '', /^Stub replacement/);
  assert.deepEqual(d.facts.keep, [1]);
  assert.equal(d.frames.frames.length, 3);
  assert.equal(d.assets.rows[0]!.usableWhen, 'The label is legible at phone size');
  assert.equal(d.direction.durableAssets.length, 1);
  assert.deepEqual(d.changeNote.map((c) => c.field), ['borrowed_trick', 'facts']);
  assert.equal(validateCharter(null, brief()).ok, false);
});

test('validateCharter: every line non-empty and within the word cap', () => {
  fails((x) => (x.glance.ours[0] = ''), /glance\.ours line 1 is empty/);
  fails((x) => (x.frames.frames[0].job = longLine(MAX_WORDS_PER_LINE + 5)), /frame 1 job has 30 words; cut it to 25/);
  fails((x) => (x.frames.uses_post = ' '), /frames\.uses_post is empty/);
  fails((x) => (x.limits.lines[0].text = longLine(26)), /limits line 1 text has 26 words/);
  fails((x) => (x.assets.rows[0].fallback = ''), /assets row 1 fallback is empty/);
  fails((x) => (x.change_note[0].why = ''), /change_note entry 1 why is empty/);
  fails((x) => (x.direction.text[0].font = ''), /direction\.text row 1 font is empty/);
  fails((x) => (x.frames.frames[0].elements[0].room = longLine(30)), /room has 30 words/);
});

test('validateCharter: caps on frames, elements, lists, text roles, limits, assets, checks and added facts', () => {
  fails((x) => (x.frames.frames = Array.from({ length: 13 }, (_, i) => ({ n: i + 1, job: 'A job', seconds: null, elements: [words(`w${i}`, i === 0 ? ['hook'] : ['cta'])] }))), /13 frames; plan at most 12/);
  fails((x) => x.frames.frames[1].elements.push(...[1, 2, 3, 4, 5].map((i) => words(`extra-${i}`))), /frame 2 has 7 elements; keep at most 6/);
  fails((x) => (x.glance.borrowed = Array.from({ length: 7 }, (_, i) => `Line ${i}`)), /glance\.borrowed has 7 lines; keep at most 6/);
  fails((x) => (x.direction.text = Array.from({ length: 7 }, () => ({ role: 'r', font: 'f', size: 's', presence: 'p' }))), /direction\.text has 7 roles; keep at most 6/);
  fails((x) => (x.limits.lines = Array.from({ length: 11 }, () => ({ text: 'A limit', kind: 'check' }))), /limits\.lines has 11 limits; keep at most 10/);
  fails((x) => (x.assets.rows = Array.from({ length: 13 }, () => x.assets.rows[0])), /assets\.rows has 13 rows; keep at most 12/);
  fails((x) => (x.checks.trick = Array.from({ length: 6 }, () => `${CHECK_PREFIX}it holds`)), /checks\.trick has 6 lines; keep at most 5/);
  fails(
    (x) => {
      x.facts.added = Array.from({ length: 4 }, (_, i) => ({ claim: `Fact ${i}`, source_url: 'https://example.com/x' }));
    },
    /facts\.added has 4 facts; add at most 3/,
  );
});

test('validateCharter: frames numbered 1…n; photo one frame, carousel two or more, reel seconds only on reels', () => {
  fails((x) => (x.frames.frames[2].n = 4), /frame 3 is numbered 4; number the frames 1 to 3/);
  fails((x) => (x.frames.frames = x.frames.frames.slice(2).map((f: any) => ({ ...f, n: 1, elements: [...f.elements, { ...good().frames.frames[0].elements[0] }] }))), /format is carousel, so plan at least two frames/);
  fails((x) => (x.frames.frames[0].seconds = 2), /frame 1 seconds must be null: only reel beats have seconds/);
  fails((x) => (x.frames.frames[1].seconds = null), /frame 2 needs seconds/, brief({ format: 'reel' }));
  // A replaced format is the one that counts: three frames are wrong for a photo.
  fails((x) => (x.replace.format = 'photo'), /the format is photo, so plan exactly one frame \(there are 3\)/);
  fails((x) => x.frames.frames.push({ n: 2, job: 'More', seconds: null, elements: [words('more', ['cta'])] }), /the format is photo, so plan exactly one frame/, brief({ format: 'photo' }));
  fails((x) => (x.frames.frames[1].elements = []), /frame 2 has no elements/);
});

test('validateCharter: element names unique, tags, and the words fields by kind', () => {
  fails((x) => (x.frames.frames[1].elements[0].name = 'hook-line'), /words element name "hook-line" is used in frame 1 and frame 2/);
  fails((x) => (x.frames.frames[1].elements[0].tags = []), /has no job tag/);
  fails((x) => (x.frames.frames[1].elements[0].tags = ['vibe']), /tag "vibe" is not one of/);
  fails((x) => (x.frames.frames[1].elements[0].text = null), /words element, so text must be "hook" .* or "write"/);
  fails((x) => (x.frames.frames[1].elements[0].says = null), /has text "write", so says needs one line/);
  fails((x) => (x.frames.frames[1].elements[0].room = null), /has text "write", so room needs one line/);
  fails((x) => (x.frames.frames[0].elements[0].says = 'Something'), /says must be null when text is "hook"/);
  fails((x) => (x.frames.frames[0].elements[0].room = null), /carries the hook, so room needs one line/);
  fails((x) => (x.frames.frames[0].elements[1].room = 'Half the frame'), /room must be null for a picture element/);
  fails((x) => (x.frames.frames[0].elements[1].kind = 'video'), /kind "video" is not one of/);
});

test('validateCharter: exactly one hook carrier, in frame 1; the last frame carries the CTA', () => {
  fails((x) => (x.frames.frames[0].elements[0] = words('opener', ['hook'])), /no element carries the hook/);
  fails((x) => x.frames.frames[1].elements.push({ ...x.frames.frames[0].elements[0], name: 'hook-again' }), /2 elements carry the hook/);
  fails(
    (x) => {
      const [hook] = x.frames.frames[0].elements.splice(0, 1);
      x.frames.frames[1].elements.push(hook);
    },
    /"hook-line" carries the hook in frame 2; the hook goes in frame 1/,
  );
  fails((x) => (x.frames.frames[2].elements[0].tags = ['message']), /the last frame \(3\) has no element tagged cta/);
});

test('validateCharter: asset rows name real non-words elements, and every picture, mark and sound has one', () => {
  fails((x) => (x.assets.rows[0].element = 'ghost'), /assets row 1 names "ghost", which is no element/);
  fails((x) => (x.assets.rows[0].element = 'step-line'), /"step-line", a words element; words need no asset/);
  fails((x) => (x.assets.rows = x.assets.rows.slice(1)), /"setting-screen" \(frame 1\) is a picture element with no asset row/);
  fails((x) => x.frames.frames[1].elements.push({ ...picture('sound-x'), kind: 'sound' }), /"sound-x" \(frame 2\) is a sound element with no asset row/);
  fails((x) => (x.assets.rows[0].tool = 'Magic wand'), /tool "Magic wand" is not one of our tools/);
  const ok = good();
  ok.assets.rows[0].tool = DURABLE_ASSET_TOOL;
  assert.ok(validateCharter(ok, brief()).ok);
});

test('validateCharter: every check starts "Passes when"; the look is a house look', () => {
  fails((x) => (x.checks.landing[0] = 'The hook reads fast'), /checks\.landing line 1 must start "Passes when "/);
  fails((x) => (x.direction.look = 'neon-brutalism'), /direction\.look "neon-brutalism" is not a look id/);
});

test('validateCharter: facts keep numbers, added links, and at least one fact when the brief had any', () => {
  fails((x) => (x.facts.keep = [1, 3]), /facts\.keep holds 3; keep numbers run 1 to 2/);
  fails((x) => (x.facts.keep = [1, 1]), /facts\.keep lists 1 twice/);
  fails((x) => (x.facts.added = [{ claim: 'A new fact', source_url: 'example.com' }]), /source_url "example\.com" is not an http\(s\) link/);
  fails(
    (x) => {
      x.facts.keep = [];
    },
    /the brief has 2 facts and the charter keeps none/,
  );
  fails((x) => (x.facts.keep = [1]), /keep numbers run|the brief has no facts/, brief({ facts: [] }));
  // A brief with no facts may end with none.
  const none = good('carousel', 0);
  assert.ok(validateCharter(none, brief({ facts: [] })).ok);
});

test('validateCharter: the change note, both ways, and replacements equal to the brief', () => {
  fails((x) => (x.change_note = x.change_note.filter((c: any) => c.field !== 'borrowed_trick')), /replace\.borrowed_trick replaces the brief's borrowed trick, so change_note needs a "borrowed_trick" entry/);
  fails((x) => x.change_note.push({ field: 'hook', change: 'A new hook', why: 'Stops more people' }), /change_note has a "hook" entry but replace\.hook is null/);
  fails((x) => (x.replace.hook = 'A sharper hook'), /replace\.hook replaces the brief's hook, so change_note needs a "hook" entry/);
  fails((x) => (x.change_note = x.change_note.filter((c: any) => c.field !== 'facts')), /drops brief fact 2, so change_note needs a "facts" entry/);
  fails(
    (x) => {
      x.facts.keep = [1, 2];
    },
    /change_note has a "facts" entry but the charter keeps every brief fact and adds none/,
  );
  fails(
    (x) => {
      x.facts.keep = [1, 2];
      x.facts.added = [{ claim: 'New', source_url: 'https://example.com/new' }];
      x.change_note = x.change_note.filter((c: any) => c.field !== 'facts');
    },
    /adds 1 fact, so change_note needs a "facts" entry/,
  );
  fails((x) => x.change_note.push({ ...x.change_note[0] }), /two entries for borrowed_trick/);
  fails((x) => (x.replace.hook = 'WHERE CAN YOU SWITCH THE AI OFF?'), /replace\.hook is the brief's own hook; use null to keep it/);
  fails((x) => (x.replace.format = 'carousel'), /replace\.format is the brief's own format \(carousel\); use null to keep it/);
  fails((x) => (x.replace.borrowed_trick = ''), /replace\.borrowed_trick is empty; use null to keep/);
});

// ---------- assembleCharter ----------

function draft(over: (d: CharterDraft) => void = () => {}): CharterDraft {
  const r = validateCharter(good(), brief());
  assert.ok(r.ok);
  over(r.value);
  return r.value;
}

test('assembleCharter: copies the brief verbatim, holds replacements, orders facts, keeps the change note apart', () => {
  const b = brief();
  const d = draft((x) => {
    x.facts.keep = [2, 1];
    x.facts.added = [{ claim: 'Added fact', sourceUrl: 'https://example.com/added' }];
    x.replace.format = 'reel';
  });
  const { charter, changeNote } = assembleCharter(d, b, { createdAt: '2026-12-05T10:00:00.000Z', model: ARCHITECT_MODEL_DEFAULT });
  assert.equal(charter.id, `${b.id}-charter`);
  assert.equal(charter.briefId, b.id);
  assert.equal(charter.cardPostId, 'ig:A');
  assert.equal(charter.model, ARCHITECT_MODEL_DEFAULT);
  assert.equal(charter.glance.title, b.title);
  assert.equal(charter.glance.idea, b.idea);
  assert.equal(charter.glance.cta, b.cta);
  assert.equal(charter.glance.forTheMaker, b.forTheMaker);
  assert.deepEqual(charter.glance.hook, { value: b.hook, replaced: false });
  assert.deepEqual(charter.glance.borrowedTrick, { value: d.replace.borrowedTrick, replaced: true });
  assert.deepEqual(charter.glance.format, { value: 'reel', replaced: true });
  assert.deepEqual(
    charter.glance.facts.map((f) => [f.claim, f.from]),
    [
      [b.facts[0]!.claim, 'brief'],
      [b.facts[1]!.claim, 'brief'],
      ['Added fact', 'architect'],
    ],
  );
  assert.equal(charter.frames, d.frames);
  assert.equal(charter.checks, d.checks);
  assert.deepEqual(changeNote, { charterId: charter.id, entries: d.changeNote });
  assert.equal('changeNote' in charter, false);
});

// ---------- the architect on the stub ----------

test('writeCharter: end to end on the stub: images attached, tools in order, cached system, spend counted', async () => {
  const rec = recording(stubArchitectCreate());
  const tally = createSpendTally();
  const read: string[] = [];
  const files = ['a-0.png', 'a-1.png', 'a-2.png', 'a-3.png', 'a-4.png'];
  const b = brief();
  const r = await writeCharter({
    create: rec.create,
    sources: stubArchitectSources(),
    brief: b,
    card: poolCard('ig:A', files),
    tally,
    readImage: async (f) => {
      read.push(f);
      return PNG;
    },
    rootDir: '/repo',
    now: new Date('2026-12-05T10:00:00Z'),
  });
  assert.equal(rec.requests.length, 2);
  assert.deepEqual(read, files.slice(0, 4).map((f) => path.join('/repo', 'runs/ig:A', f)));
  for (const p of rec.requests) {
    assert.equal(p.model, ARCHITECT_MODEL_DEFAULT);
    assert.deepEqual((p.tools ?? []).map((t) => t.name), ['web_search', 'open_look', 'bank_lookup', 'submit_charter']);
    const system = p.system as Anthropic.TextBlockParam[];
    assert.ok(Array.isArray(system) && system.length === 1);
    assert.equal(system[0]!.cache_control?.type, 'ephemeral');
    assert.match(system[0]!.text, /You are the architect of one post/);
    assert.equal('thinking' in p, false);
    assert.equal('tool_choice' in p, false);
  }
  assert.equal(JSON.stringify(rec.requests[0]!.tools), JSON.stringify(rec.requests[1]!.tools));
  assert.equal(JSON.stringify(rec.requests[0]!.system), JSON.stringify(rec.requests[1]!.system));
  const ws = rec.requests[0]!.tools!.find((t) => t.name === 'web_search') as unknown as { max_uses: number };
  assert.equal(ws.max_uses, ARCHITECT_SEARCHES);

  const first = rec.requests[0]!.messages[0]!.content as Anthropic.ContentBlockParam[];
  assert.equal(first.filter((x) => x.type === 'image').length, 4);
  const text = (first[0] as Anthropic.TextBlockParam).text;
  assert.match(text, /# Tonight's brief[\s\S]*Hook: WHERE CAN YOU SWITCH THE AI OFF\?[\s\S]*# The inspiring post[\s\S]*Card ig:A[\s\S]*4 images of the post follow/);
  assert.match(text, /Web searches for this charter: 4\./);

  assert.deepEqual(r.calls.map((c) => [c.name, c.ok]), [
    ['web_search', true],
    ['open_look', true],
    ['bank_lookup', true],
    ['submit_charter', true],
  ]);
  assert.equal(r.calls.find((c) => c.name === 'bank_lookup')!.note, '1 rows');
  assert.equal(r.charter.id, `${b.id}-charter`);
  assert.equal(r.charter.createdAt, '2026-12-05T10:00:00.000Z');
  assert.equal(r.charter.glance.borrowedTrick.replaced, true);
  assert.equal(r.charter.glance.facts.length, 1);
  assert.equal(r.changeNote.entries.length, 2);
  assert.equal(r.stats.turns, 2);
  assert.equal(r.stats.searches, 1);
  const usage = { input_tokens: 5_000, output_tokens: 1_200, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 1 } };
  const usage2 = { input_tokens: 3_000, output_tokens: 4_000, cache_read_input_tokens: 36_000, cache_creation_input_tokens: 0 };
  const expected = claudeCostUsd(ARCHITECT_MODEL_DEFAULT, usage as never) + claudeCostUsd(ARCHITECT_MODEL_DEFAULT, usage2 as never);
  assert.ok(Math.abs(r.stats.costUsd - expected) < 1e-12);
  assert.ok(Math.abs(tally.costUsd - r.stats.costUsd) < 1e-12);
});

test('writeCharter: no searches, no web_search tool; a seeded brief with no card sends no images', async () => {
  const rec = recording(stubArchitectCreate());
  const r = await writeCharter({ create: rec.create, sources: stubArchitectSources(), brief: brief({ cardPostId: null }), card: null, searches: 0 });
  assert.deepEqual((rec.requests[0]!.tools ?? []).map((t) => t.name), ['open_look', 'bank_lookup', 'submit_charter']);
  const first = rec.requests[0]!.messages[0]!.content as Anthropic.ContentBlockParam[];
  assert.equal(first.length, 1);
  assert.match((first[0] as Anthropic.TextBlockParam).text, /None: this brief comes from a topic Lucas gave/);
  assert.equal(r.charter.cardPostId, null);
  assert.equal(JSON.stringify(architectTools(['logos'], 2)), JSON.stringify(architectTools(['logos'], 2)));
});

test('writeCharter: an invalid submit gets the problems back; the corrected one is accepted', async () => {
  let n = 0;
  const inner = stubArchitectCreate();
  const create: MessagesCreate = async (p) => {
    n += 1;
    if (n === 2) {
      const m = await inner(p);
      const use = m.content[0] as Anthropic.ToolUseBlock;
      const bad = structuredClone(use.input) as Input;
      bad.checks.landing = ['The hook reads fast'];
      return { ...m, content: [{ ...use, input: bad }] } as Anthropic.Message;
    }
    return inner(p);
  };
  const rec = recording(create);
  const r = await writeCharter({ create: rec.create, sources: stubArchitectSources(), brief: brief(), card: null, searches: 0 });
  const submits = r.calls.filter((c) => c.name === 'submit_charter');
  assert.deepEqual(submits.map((c) => c.ok), [false, true]);
  assert.match(submits[0]!.note, /checks\.landing line 1 must start "Passes when "/);
  const reply = rec.requests[2]!.messages.at(-1)!.content as unknown as Array<Record<string, unknown>>;
  assert.equal(reply[0]!.is_error, true);
  assert.match(String(reply[0]!.content), /Fix these and call submit_charter again/);
});

test('writeCharter: refused before a call over the cap; a failure carries its spend', async () => {
  const tally = createSpendTally();
  tally.costUsd = 5;
  let calls = 0;
  await assert.rejects(
    writeCharter({ create: async (p) => (calls++, stubArchitectCreate()(p)), sources: stubArchitectSources(), brief: brief(), card: null, tally, capUsd: 1 }),
    SpendCapError,
  );
  assert.equal(calls, 0);
  const refusing: MessagesCreate = async (p) => ({ ...(await stubArchitectCreate()(p)), content: [], stop_reason: 'refusal' }) as Anthropic.Message;
  await assert.rejects(writeCharter({ create: refusing, sources: stubArchitectSources(), brief: brief(), card: null }), (e: unknown) => e instanceof StepError && e.stats.turns === 1 && e.stats.costUsd > 0);
});

// ---------- client tools ----------

test('bank_lookup: limit clamped, unknown banks refused, failures and empty answers', async () => {
  const asked: Array<[string, string, number]> = [];
  const tools = makeArchitectTools({
    sources: {
      banks: ['logos', 'photos', 'cutouts'],
      bankLookup: async (bank, query, limit) => {
        asked.push([bank, query, limit]);
        if (bank === 'photos') throw new Error('the photo bank is off');
        if (bank === 'cutouts') return [];
        return Array.from({ length: 20 }, (_, i) => ({ title: `Logo ${i}`, detail: i ? '' : 'wordmark', ref: i ? '' : 'logos/0.png' }));
      },
    },
  });
  const r = await tools.run('bank_lookup', { bank: 'logos', query: '  openai ', limit: 99 });
  assert.equal(r.isError, false);
  assert.deepEqual(asked[0], ['logos', 'openai', 15]);
  assert.equal(String(r.content).split('\n').length, 15);
  assert.match(String(r.content), /^- Logo 0 — wordmark · logos\/0\.png\n- Logo 1\n/);
  await tools.run('bank_lookup', { bank: 'logos', query: '', limit: 0 });
  assert.deepEqual(asked[1], ['logos', '', 1]);
  const unknown = await tools.run('bank_lookup', { bank: 'stock', query: 'x', limit: 5 });
  assert.equal(unknown.isError, true);
  assert.equal(unknown.content, 'No bank "stock"; use one of: logos, photos, cutouts.');
  assert.equal(asked.length, 2);
  const failed = await tools.run('bank_lookup', { bank: 'photos', query: 'desk', limit: 5 });
  assert.equal(failed.isError, true);
  assert.equal(failed.content, 'Lookup failed: the photo bank is off');
  assert.equal((await tools.run('bank_lookup', { bank: 'cutouts', query: 'x', limit: 5 })).content, 'No rows.');
  assert.equal((await tools.run('nope', {})).isError, true);
  assert.equal(bankRowLine({ title: 'A', detail: '', ref: 'x.png' }), '- A · x.png');
});

test('open_look: the whole note as text; an unknown look is an error listing the ids', async () => {
  const tools = makeArchitectTools({ sources: stubArchitectSources() });
  const look = LOOKS.find((l) => l.durableAssets.length && l.madeWith.length) ?? LOOKS[0]!;
  const r = await tools.run('open_look', { look: look.id });
  assert.equal(r.isError, false);
  const text = String(r.content);
  assert.equal(text, lookNoteText(look));
  assert.ok(text.includes(look.fits) && text.includes(look.signature) && text.includes(look.never));
  for (const a of look.durableAssets) assert.ok(text.includes(a.path));
  for (const id of look.madeWith) assert.ok(text.includes(CAPABILITIES.find((c) => c.id === id)?.name ?? id));
  assert.match(text, /Source of truth: /);
  const bad = await tools.run('open_look', { look: 'nope' });
  assert.equal(bad.isError, true);
  assert.match(String(bad.content), new RegExp(`^No look "nope"; use one of: ${LOOKS[0]!.id}`));
});

test('live banks: logos and cutouts read local manifests; photos runs SELECTs only and says when the bank is off', async () => {
  const logos = logoRows('openai', 3);
  assert.ok(logos.length >= 1 && logos[0]!.title.toLowerCase().includes('openai'));
  if (logos[0]!.ref) assert.ok(existsSync(path.join(process.cwd(), logos[0]!.ref)));
  assert.equal(logoRows('', 4).length, 4);
  for (const row of cutoutRows('', 50)) assert.ok(existsSync(path.join(process.cwd(), row.ref)), row.ref);

  const statements: string[] = [];
  const sources = liveArchitectSources({
    query: async (text) => {
      statements.push(text);
      return { rows: [{ ok: false }] };
    },
  });
  assert.deepEqual([...sources.banks], ['logos', 'cutouts', 'photos']);
  const tools = makeArchitectTools({ sources });
  const off = await tools.run('bank_lookup', { bank: 'photos', query: 'laptop desk', limit: 5 });
  assert.equal(off.isError, true);
  assert.match(String(off.content), /switched off as a finder source/);
  assert.ok(statements.length > 0 && statements.every((s) => /^\s*SELECT/i.test(s)));

  const guarded = selectOnly(async () => ({ rows: [] }));
  await assert.rejects(guarded('INSERT INTO x VALUES (1)'), /read-only/);
  await assert.rejects(guarded('SET default_transaction_read_only = on'), /read-only/);
  await assert.rejects(guarded('WITH x AS (DELETE FROM y RETURNING 1) SELECT 1'), /read-only/);
  assert.deepEqual(await guarded('WITH a AS (SELECT 1) SELECT updated_at FROM a'), { rows: [] });
});

// ---------- stub and lab ----------

test('stub: the brief\'s format and fact count are read back from the user message', () => {
  assert.deepEqual(briefFromUser('Format: reel\n\nFacts:\n1. a (x)\n2. b (y)\n\n# The inspiring post\n\n1. not a fact'), { format: 'reel', facts: 2 });
  assert.deepEqual(briefFromUser('Format: photo\n\nFacts:\nNone.\n'), { format: 'photo', facts: 0 });
});

test('lab: one charter per item, all six sections, changed marks, the change note apart, a failure shown', async () => {
  const b = brief();
  const r = await writeCharter({ create: stubArchitectCreate(), sources: stubArchitectSources(), brief: b, card: poolCard('ig:A', ['a.png']), readImage: async () => PNG, rootDir: '/repo' });
  const html = renderCharterLab({
    labId: 'test-lab',
    title: 'Charter lab test',
    pageDir: path.resolve('.wild-card/labs/test-lab'),
    items: [
      { key: b.id, brief: b, card: poolCard('ig:A', ['a.png']), result: r },
      { key: 'other', brief: brief({ id: 'other', title: 'Second' }), card: null, result: null, error: 'Architect: the model refused' },
    ],
  });
  for (const s of ['glance', 'frames', 'direction', 'limits', 'assets', 'checks']) assert.equal(html.split(`data-sec="${s}"`).length - 1, 1, s);
  assert.match(html, /For Lucas only: what changed from the brief and why/);
  assert.match(html, /class="changed"/);
  assert.match(html, /Brief had: A question answered by one toggle/);
  assert.match(html, /<s>Google says AI Overviews cannot be turned off\.<\/s>/);
  assert.match(html, /src="\.\.\/\.\.\/\.\.\/runs\/ig%3AA\/a\.png"/);
  assert.match(html, /Architect: the model refused/);
  assert.match(html, /data-v="right">Right<\/button>/);
  assert.equal(html.split('class="flag" data-flag="assets"').length - 1, 2); // section head + review block
  assert.match(html, /Copy all reviews/);
  assert.match(html, /wild-card-charter-lab:/);
});

test('submit_charter schema: no enum sits beside a type list (the API rejects it; use anyOf)', async () => {
  const { submitCharterTool } = await import('@/lib/wild-card/generator/prompts');
  const bad: string[] = [];
  const walk = (n: unknown, at: string): void => {
    if (!n || typeof n !== 'object') return;
    const o = n as Record<string, unknown>;
    if (Array.isArray(o.type) && 'enum' in o) bad.push(at);
    for (const [k, v] of Object.entries(o)) walk(v, `${at}.${k}`);
  };
  walk(submitCharterTool().input_schema, 'input_schema');
  assert.deepEqual(bad, []);
});

test('validateCharter: a picture may recur across frames under one name, with one asset row', () => {
  const x = good();
  const pic = x.frames.frames[0].elements.find((el: { kind: string }) => el.kind === 'picture');
  assert.ok(pic, 'the stub charter has a picture in frame 1');
  x.frames.frames[1].elements.push({ ...pic });
  const r = validateCharter(x, brief());
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  x.frames.frames[1].elements.push({ ...pic });
  const twice = validateCharter(x, brief());
  assert.ok(!twice.ok && twice.errors.some((m) => /uses the element name .* twice/.test(m)));
});
