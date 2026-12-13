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
import { MATERIALS } from '@/lib/wild-card/generator/materials';
import { bankRowLine, cutoutRows, liveArchitectSources, logoRows, lookNoteText, makeArchitectTools, selectOnly } from '@/lib/wild-card/generator/lookups';
import { briefFromUser, stubArchitectCreate, stubArchitectSources, stubCharterInput } from '@/lib/wild-card/generator/stub';
import { ARCHITECT_MODEL_DEFAULT, ARCHITECT_SEARCHES, CHECK_PREFIX, DURABLE_ASSET_TOOL, MAX_ASSETS, MAX_CHECKS_PER_GROUP, MAX_ELEMENTS_PER_FRAME, MAX_LIST_LINES, MAX_WORDS_PER_LINE, type CharterDraft } from '@/lib/wild-card/generator/types';
import { charterText } from '@/lib/wild-card/generator/maker-prompts';
import { wordsByFrame } from '@/lib/wild-card/generator/render';
import { validateCharter } from '@/lib/wild-card/generator/validate';
import { StepError } from '@/lib/wild-card/ideator/loop';
import { MAX_IMAGES_PER_CARD, type Brief, type PoolCard, type WorkingFactor } from '@/lib/wild-card/ideator/types';
import { claudeCostUsd, createSpendTally, SpendCapError, type MessagesCreate } from '@/lib/wild-card/trend/llm';
import type { Post } from '@/lib/wild-card/trend/types';

// ---------- fixtures ----------

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Keep, translate (resting on a recognized image) and leave: one of each. */
const FACTORS: WorkingFactor[] = [
  { what: 'One toggle answers the question', effect: 'The payoff is instant and visual', slide: 2, treatment: 'keep', whyLeave: '', recognized: '' },
  { what: 'A famous reaction image opens the post', effect: 'The joke lands before a word is read', slide: 1, treatment: 'translate', whyLeave: '', recognized: 'Distracted boyfriend' },
  { what: "The creator's face on every slide", effect: 'Followers trust a face they know', slide: 0, treatment: 'leave', whyLeave: "It is the creator's own face, not ours to take", recognized: '' },
];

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
    ourClaim: '',
    proof: 0,
    cover: '',
    factors: structuredClone(FACTORS),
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
/** A charter for the fixture brief (carousel, two facts, the three factors) that passes every rule. */
const good = (format: Brief['format'] = 'carousel', facts = 2, factors: readonly WorkingFactor[] = FACTORS): Input =>
  structuredClone(stubCharterInput({ format, facts, factors: factors.map((f) => ({ treatment: f.treatment, recognized: f.recognized })) })) as Input;

function fails(mutate: (x: any) => void, pattern: RegExp, b: Brief = brief()): void {
  const x = good(b.format, b.facts.length, b.factors);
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
  for (const format of ['photo', 'carousel'] as const) {
    const b = brief({ format });
    const r = validateCharter(good(format), b);
    assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  }
  const r = validateCharter(good(), brief());
  assert.ok(r.ok);
  const d = r.value;
  assert.equal('replace' in d, false);
  assert.deepEqual(d.facts.keep, [1]);
  assert.deepEqual(d.glance.carry.map((c) => c.factor), [1, 2]);
  assert.ok(d.glance.carry.every((c) => c.materials.length === 1));
  assert.equal(d.glance.captionCarries.length, 2);
  assert.deepEqual(d.direction.looks, [LOOKS[0]!.id]);
  assert.deepEqual(d.assets.rows.find((x) => x.element === 'blend-scene')?.inputs, ['brand-logo']);
  assert.ok(d.assets.rows.some((x) => x.element === 'recognized-image' && x.how === 'Distracted boyfriend'));
  assert.equal(d.frames.frames.length, 3);
  assert.equal(d.assets.rows[0]!.usableWhen, 'The label is legible at phone size');
  assert.equal(d.direction.durableAssets.length, 1);
  assert.deepEqual(d.changeNote.map((c) => c.field), ['facts']);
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
  fails((x) => x.frames.frames[1].elements.push(...Array.from({ length: MAX_ELEMENTS_PER_FRAME - 2 }, (_, i) => words(`extra-${i}`))), new RegExp(`frame 2 has ${MAX_ELEMENTS_PER_FRAME + 1} elements; keep at most ${MAX_ELEMENTS_PER_FRAME}`));
  {
    const x = good();
    x.frames.frames[1].elements.push(...Array.from({ length: MAX_ELEMENTS_PER_FRAME - 3 }, (_, i) => words(`extra-${i}`)));
    assert.ok(validateCharter(x, brief()).ok, `${MAX_ELEMENTS_PER_FRAME} elements fit one frame`);
  }
  fails((x) => (x.glance.caption_carries = Array.from({ length: MAX_LIST_LINES + 1 }, (_, i) => `Line ${i}`)), new RegExp(`glance\\.caption_carries has ${MAX_LIST_LINES + 1} lines; keep at most ${MAX_LIST_LINES}`));
  fails((x) => (x.glance.caption_carries[0] = longLine(26)), /glance\.caption_carries line 1 has 26 words/);
  fails((x) => (x.glance.borrowed = Array.from({ length: 7 }, (_, i) => `Line ${i}`)), /glance\.borrowed has 7 lines; keep at most 6/);
  fails((x) => (x.direction.text = Array.from({ length: 7 }, () => ({ role: 'r', font: 'f', size: 's', presence: 'p' }))), /direction\.text has 7 roles; keep at most 6/);
  fails((x) => (x.limits.lines = Array.from({ length: 11 }, () => ({ text: 'A limit', kind: 'check' }))), /limits\.lines has 11 limits; keep at most 10/);
  fails((x) => (x.assets.rows = Array.from({ length: MAX_ASSETS + 1 }, () => x.assets.rows[0])), new RegExp(`assets\\.rows has ${MAX_ASSETS + 1} rows; keep at most ${MAX_ASSETS}`));
  fails((x) => (x.checks.weak_spots = Array.from({ length: MAX_CHECKS_PER_GROUP + 1 }, () => `${CHECK_PREFIX}it holds`)), new RegExp(`checks\\.weak_spots has ${MAX_CHECKS_PER_GROUP + 1} lines; keep at most ${MAX_CHECKS_PER_GROUP}`));
  fails((x) => (x.checks.trick = [`${CHECK_PREFIX}the trick holds`]), /checks\.trick is gone/);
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
  // The brief's format is the one that counts: three frames are wrong for a photo.
  const three = validateCharter(good('carousel'), brief({ format: 'photo' }));
  assert.ok(!three.ok && three.errors.some((m) => /the format is photo, so plan exactly one frame \(there are 3\)/.test(m)));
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

test('validateCharter + charterText + wordsByFrame: a hook in parts, and a first frame with no words (G44)', () => {
  const two = brief({ hook: 'TOP LINE\nBOTTOM LINE' });
  fails(() => {}, /the hook has 2 parts, so frame 1 needs 2 words elements with text "hook"/, two);
  const x = good(two.format, two.facts.length, two.factors);
  x.frames.frames[0].elements.splice(1, 0, { ...x.frames.frames[0].elements[0], name: 'hook-bottom' });
  const r = validateCharter(x, two);
  assert.ok(r.ok, r.ok ? '' : r.errors.join('\n'));
  const { charter } = assembleCharter(r.value, two, { createdAt: '', model: '' });
  const text = charterText(charter, ['glance', 'frames']);
  assert.match(text, /Hook: every word on the first frame, 2 parts in reading order:\n {2}1\. TOP LINE\n {2}2\. BOTTOM LINE/);
  assert.match(text, /- hook-line \(words; [^)]*\): [^\n]*\n {2}Words: the hook's part 1 of 2, verbatim: "TOP LINE"/);
  assert.match(text, /- hook-bottom \(words; [^)]*\): [^\n]*\n {2}Words: the hook's part 2 of 2, verbatim: "BOTTOM LINE"/);
  const shown = wordsByFrame(charter, { slots: [] }).get(1)!;
  assert.equal(shown.get('hook-line'), 'TOP LINE');
  assert.equal(shown.get('hook-bottom'), 'BOTTOM LINE');

  const none = brief({ hook: '' });
  fails(() => {}, /the hook is empty \(the first frame has no words\), so frame 1 has no words element; drop "hook-line"/, none);
  const y = good(none.format, none.facts.length, none.factors);
  y.frames.frames[0].elements = y.frames.frames[0].elements.filter((el: { name: string }) => el.name !== 'hook-line');
  y.direction.reading_order = y.direction.reading_order.filter((n: string) => n !== 'hook-line');
  y.direction.text = y.direction.text.filter((t: { role: string }) => t.role !== 'hook-line');
  const ok = validateCharter(y, none);
  assert.ok(ok.ok, ok.ok ? '' : ok.errors.join('\n'));
  assert.match(charterText(assembleCharter(ok.value, none, { createdAt: '', model: '' }).charter, ['glance']), /Hook: none; the first frame has no words\./);
});

test('validateCharter + assembleCharter: the study that proves our claim stays, renumbered to the charter facts, with the cover line (G48, G49)', () => {
  const claimed = brief({ ourClaim: 'Switches help.', proof: 2, cover: 'Theirs: a toggle. Ours: the real toggle.' });
  fails(() => {}, /facts\.keep drops fact 2, the study that proves our claim/, claimed);
  const x = good();
  x.facts.keep = [2];
  const r = validateCharter(x, claimed);
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  if (!r.ok) return;
  const { charter } = assembleCharter(r.value, claimed, { createdAt: '', model: '' });
  assert.equal(charter.glance.proof, 1);
  assert.equal(charter.glance.facts[0]!.claim, claimed.facts[1]!.claim);
  const text = charterText(charter, ['glance']);
  assert.match(text, /Our claim: Switches help\.\nThe study behind it: fact 1/);
  assert.match(text, /What meets the eye first on the cover: Theirs: a toggle\. Ours: the real toggle\./);
  const plain = assembleCharter((validateCharter(good(), brief()) as { ok: true; value: Parameters<typeof assembleCharter>[0] }).value, brief(), { createdAt: '', model: '' }).charter;
  assert.equal(plain.glance.proof, 0);
  assert.doesNotMatch(charterText(plain, ['glance']), /Our claim:/);
});

test('validateCharter: a critter scene names each critter\'s body in its how or its element\'s lines (G51)', () => {
  const row = (x: any) => x.assets.rows.find((a: { element: string }) => a.element === 'setting-screen');
  const named = (id: string) => CAPABILITIES.find((c) => c.id === id)!.name;
  const lines = (x: any) => x.frames.frames.flatMap((f: { elements: { name: string; what: string }[] }) => f.elements).filter((el: { name: string }) => el.name === 'setting-screen');
  fails((x) => Object.assign(row(x), { tool: named('explainers-world-kit'), how: 'Place: the park. Mood happy, arms wave.' }), /assets row \d+ draws a critter scene, but neither its how nor the lines of "setting-screen" name a critter's body/);
  fails((x) => (row(x).fallback_makes = [{ tool: named('explainers-world-kit'), how: 'Place: the room. Mood curious.' }]), /fallback make 1 draws a critter scene/);
  const x = good();
  Object.assign(row(x), { tool: named('explainers-world-kit'), how: 'Place: the park. Full frame.' });
  for (const el of lines(x)) el.what = 'The orange critter in the middle, mood happy, arms wave';
  const r = validateCharter(x, brief());
  assert.ok(r.ok, r.ok ? '' : r.errors.join('\n'));
});

test('validateCharter: an X post card is a tool the architect can name (G50)', () => {
  const x = good();
  const row = x.assets.rows.find((a: { element: string }) => a.element === 'setting-screen');
  Object.assign(row, { tool: CAPABILITIES.find((c) => c.id === 'x-post-cards')!.name, how: 'https://x.com/example/status/1 dark' });
  const r = validateCharter(x, brief());
  assert.ok(r.ok, r.ok ? '' : r.errors.join('\n'));
});

test('validateCharter: fallback makes are tools that make a file, at most two, never the row repeated (G32)', () => {
  const row = (x: any) => x.assets.rows.find((a: { element: string }) => a.element === 'brand-logo');
  const named = (id: string) => CAPABILITIES.find((c) => c.id === id)!.name;
  fails((x) => {
    delete row(x).fallback_makes;
  }, /fallback_makes is missing/);
  fails((x) => (row(x).fallback_makes = [{ tool: named('feed-slides'), how: 'A drawn logo' }]), /makes no file/);
  fails((x) => (row(x).fallback_makes = [{ tool: DURABLE_ASSET_TOOL, how: 'The wordmark' }]), /makes no file/);
  fails((x) => (row(x).fallback_makes = [1, 2, 3].map((n) => ({ tool: named('ai-images'), how: `Prompt ${n}` }))), /3 fallback makes; keep at most 2/);
  fails((x) => (row(x).fallback_makes = [{ tool: row(x).tool, how: row(x).how }]), /repeats the row's own make/);
  const x = good();
  row(x).fallback_makes = [{ tool: named('verified-photo-finder'), how: 'The named company' }];
  const r = validateCharter(x, brief());
  assert.ok(r.ok, r.ok ? '' : r.errors.join('\n'));
  assert.deepEqual(r.value.assets.rows.find((a) => a.element === 'brand-logo')!.fallbackMakes, [{ tool: named('verified-photo-finder'), how: 'The named company' }]);
});

test('validateCharter: the hook is every word on frame 1, one element per part; no rule puts a CTA on the last frame', () => {
  fails((x) => (x.frames.frames[0].elements[0] = words('opener', ['hook'])), /the hook has 1 part, so frame 1 needs 1 words element with text "hook"/);
  fails((x) => (x.frames.frames[0].elements[0] = words('opener', ['hook'])), /"opener" in frame 1 has text "write"/);
  fails((x) => x.frames.frames[1].elements.push({ ...x.frames.frames[0].elements[0], name: 'hook-again' }), /"hook-again" carries the hook in frame 2/);
  fails(
    (x) => {
      const [hook] = x.frames.frames[0].elements.splice(0, 1);
      x.frames.frames[1].elements.push(hook);
    },
    /"hook-line" carries the hook in frame 2; the hook is the first frame's words/,
  );
  const noCta = good();
  noCta.frames.frames[2].elements[0].tags = ['message'];
  assert.ok(validateCharter(noCta, brief()).ok, 'a last frame without a cta element passes (G21)');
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

test('validateCharter: every check starts "Passes when"; looks is a non-empty list of house looks', () => {
  fails((x) => (x.checks.landing[0] = 'The hook reads fast'), /checks\.landing line 1 must start "Passes when "/);
  fails((x) => (x.direction.looks = ['neon-brutalism']), /direction\.looks holds "neon-brutalism", which is not a look id/);
  fails((x) => (x.direction.looks = []), /direction\.looks is empty/);
  fails(
    (x) => {
      delete x.direction.looks;
      x.direction.look = LOOKS[0]!.id;
    },
    /direction\.look is now direction\.looks/,
  );
  if (LOOKS.length > 1) {
    const two = good();
    two.direction.looks = [LOOKS[0]!.id, LOOKS[1]!.id];
    assert.ok(validateCharter(two, brief()).ok);
  }
});

test('validateCharter: one carry per kept or translated factor, none for a left one, material ids on the card', () => {
  fails((x) => delete x.glance.carry, /glance\.carry is missing/);
  fails((x) => (x.glance.carry = x.glance.carry.slice(1)), /factor 1 \(keep\) has no carry/);
  fails((x) => x.glance.carry.push({ ...x.glance.carry[0] }), /factor 1 has 2 carry entries; give it exactly one/);
  fails((x) => x.glance.carry.push({ factor: 3, how: 'Our own face instead', materials: [] }), /carries factor 3, which the brief leaves/);
  fails((x) => (x.glance.carry[0].factor = 9), /factor 9 is not a factor number; the brief's factors run 1 to 3/);
  fails((x) => (x.glance.carry[0].factor = 1.5), /factor 1\.5 is not a factor number/);
  fails((x) => (x.glance.carry[0].materials = ['bg-neon']), /material "bg-neon" is not on the materials card/);
  fails((x) => delete x.glance.carry[0].materials, /glance\.carry 1 materials is missing/);
  fails((x) => (x.glance.carry[0].how = ''), /glance\.carry 1 how is empty/);
  // A topic brief has no inspiring post, so no factors and no carry.
  const topic = brief({ cardPostId: null, factors: [] });
  assert.ok(validateCharter(good('carousel', 2, []), topic).ok);
  fails((x) => (x.glance.carry = [{ factor: 1, how: 'Something', materials: [] }]), /the brief has no working factors/, topic);
  // Tests may pass their own material ids.
  const own = good();
  own.glance.carry[0].materials = ['test-mat'];
  assert.equal(validateCharter(own, brief()).ok, false);
  assert.ok(validateCharter(own, brief(), ['test-mat', ...MATERIALS.map((m) => m.id)]).ok);
  assert.ok(validateCharter(own, brief(), { materialIds: ['test-mat', ...MATERIALS.map((m) => m.id)] }).ok);
});

test('validateCharter: asset inputs are a list; one naming an element names a picture or mark with its own row, never itself', () => {
  const blendRow = (x: Input) => x.assets.rows.find((r: { element: string }) => r.element === 'blend-scene');
  fails((x) => delete x.assets.rows[0].inputs, /assets row 1 inputs is missing/);
  fails((x) => (blendRow(x).inputs = [' ']), /input 1 is empty/);
  fails((x) => (blendRow(x).inputs = ['step-line']), /names "step-line", a words element; an input is a picture or a mark/);
  fails((x) => (blendRow(x).inputs = ['blend-scene']), /the row's own element; a picture can't be made from itself/);
  fails(
    (x) => {
      x.frames.frames[1].elements.push(picture('desk-photo'));
      blendRow(x).inputs = ['desk-photo'];
    },
    /names "desk-photo", which has no asset row/,
  );
  const ref = good();
  blendRow(ref).inputs = ['logos:openai', 'setting-screen'];
  assert.ok(validateCharter(ref, brief()).ok, 'a bank ref and another picture with a row are fine');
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

test('validateCharter: the change note covers the facts only, both ways; replace is gone', () => {
  fails((x) => (x.replace = { hook: 'A sharper hook', borrowed_trick: null, format: null }), /replace is gone/);
  fails((x) => x.change_note.push({ field: 'hook', change: 'A new hook', why: 'Stops more people' }), /field "hook" is not one of: facts/);
  fails((x) => x.change_note.push({ field: 'borrowed_trick', change: 'A new trick', why: 'Fits us' }), /field "borrowed_trick" is not one of: facts/);
  fails((x) => (x.change_note = []), /drops brief fact 2, so change_note needs a "facts" entry/);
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
      x.change_note = [];
    },
    /adds 1 fact, so change_note needs a "facts" entry/,
  );
  fails((x) => x.change_note.push({ ...x.change_note[0] }), /two entries for facts/);
  const nullReplace = good();
  nullReplace.replace = null;
  assert.ok(validateCharter(nullReplace, brief()).ok, 'replace: null is tolerated');
});

// ---------- assembleCharter ----------

function draft(over: (d: CharterDraft) => void = () => {}): CharterDraft {
  const r = validateCharter(good(), brief());
  assert.ok(r.ok);
  over(r.value);
  return r.value;
}

test('assembleCharter: copies the brief verbatim (factors too), takes carry and caption carries from the draft, orders facts, keeps the change note apart', () => {
  const b = brief();
  const d = draft((x) => {
    x.facts.keep = [2, 1];
    x.facts.added = [{ claim: 'Added fact', sourceUrl: 'https://example.com/added' }];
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
  assert.equal(charter.glance.hook, b.hook);
  assert.equal(charter.glance.borrowedTrick, b.borrowedTrick);
  assert.equal(charter.glance.format, b.format);
  assert.deepEqual(charter.glance.factors, b.factors);
  assert.notEqual(charter.glance.factors, b.factors, 'a copy, not the brief\'s own array');
  assert.equal(charter.glance.carry, d.glance.carry);
  assert.equal(charter.glance.captionCarries, d.glance.captionCarries);
  assert.deepEqual(charter.direction.looks, d.direction.looks);
  assert.deepEqual(assembleCharter(d, brief({ factors: undefined as unknown as WorkingFactor[] }), { createdAt: '', model: '' }).charter.glance.factors, []);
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
  assert.deepEqual(read, files.slice(0, MAX_IMAGES_PER_CARD).map((f) => path.join('/repo', 'runs/ig:A', f)));
  for (const p of rec.requests) {
    assert.equal(p.model, ARCHITECT_MODEL_DEFAULT);
    assert.deepEqual((p.tools ?? []).map((t) => t.name), ['web_search', 'open_look', 'bank_lookup', 'submit_charter']);
    const system = p.system as Anthropic.TextBlockParam[];
    assert.ok(Array.isArray(system) && system.length === 1);
    assert.equal(system[0]!.cache_control?.type, 'ephemeral');
    assert.match(system[0]!.text, /You are the architect of one post/);
    assert.match(system[0]!.text, /# The materials card/);
    assert.match(system[0]!.text, /# The critter card/);
    assert.equal('thinking' in p, false);
    assert.equal('tool_choice' in p, false);
  }
  assert.equal(JSON.stringify(rec.requests[0]!.tools), JSON.stringify(rec.requests[1]!.tools));
  assert.equal(JSON.stringify(rec.requests[0]!.system), JSON.stringify(rec.requests[1]!.system));
  const ws = rec.requests[0]!.tools!.find((t) => t.name === 'web_search') as unknown as { max_uses: number };
  assert.equal(ws.max_uses, ARCHITECT_SEARCHES);

  const first = rec.requests[0]!.messages[0]!.content as Anthropic.ContentBlockParam[];
  assert.equal(first.filter((x) => x.type === 'image').length, files.length);
  const text = (first[0] as Anthropic.TextBlockParam).text;
  assert.match(text, /# Tonight's brief[\s\S]*Hook: WHERE CAN YOU SWITCH THE AI OFF\?[\s\S]*# The inspiring post[\s\S]*Card ig:A[\s\S]*5 images of the post follow/);
  assert.match(text, /Why the inspiring post works:\n1\. \[keep\] One toggle answers the question/);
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
  assert.equal(r.charter.glance.borrowedTrick, b.borrowedTrick);
  assert.equal(r.charter.glance.facts.length, 1);
  assert.deepEqual(r.charter.glance.factors, b.factors);
  assert.deepEqual(r.charter.glance.carry.map((c) => c.factor), [1, 2]);
  assert.ok(r.charter.assets.rows.some((x) => x.element === 'recognized-image'));
  assert.deepEqual(r.changeNote.entries.map((x) => x.field), ['facts']);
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
  assert.deepEqual([...sources.banks], ['logos', 'cutouts', 'photos', 'recognized']);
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
  assert.deepEqual(briefFromUser('Format: reel\n\nFacts:\n1. a (x)\n2. b (y)\n\n# The inspiring post\n\n1. not a fact'), { format: 'reel', facts: 2, factors: [], proof: 0 });
  assert.deepEqual(briefFromUser('Format: photo\n\nFacts:\nNone.\n'), { format: 'photo', facts: 0, factors: [], proof: 0 });
  assert.equal(briefFromUser('Our claim: x helps\nThe study behind it: fact 2\nFormat: photo\n\nFacts:\n1. a (x)\n2. b (y)\n').proof, 2);
  const withFactors = 'Format: carousel\n\nWhy the inspiring post works:\n1. [keep] A\n   Does for the viewer: x\n2. [translate] B\n   Recognized image: Drake meme\n3. [leave] C\n   Why we leave it: theirs\n\nHook: h\n\nFacts:\nNone.\n';
  assert.deepEqual(briefFromUser(withFactors).factors, [
    { treatment: 'keep', recognized: '' },
    { treatment: 'translate', recognized: 'Drake meme' },
    { treatment: 'leave', recognized: '' },
  ]);
});

test('lab: one charter per item, all six sections, factors, carry, looks, inputs, factor checks, the change note apart, a failure shown', async () => {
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
  assert.match(html, /Why the post works/);
  assert.match(html, /class="slide-link" data-slide="2"/);
  assert.match(html, /<dt>Carry<\/dt>/);
  assert.match(html, /recognized: Distracted boyfriend/);
  assert.match(html, /Left: It is the creator/);
  assert.match(html, /class="chip mat"/);
  assert.match(html, /The caption carries/);
  assert.match(html, /<dt>Looks<\/dt>/);
  assert.match(html, /Made from/);
  assert.match(html, /brand-logo/);
  assert.match(html, /Working factors \(from code\)/);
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
