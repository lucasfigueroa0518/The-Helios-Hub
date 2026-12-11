/**
 * Offline tests for the Wild Card makers' render side (makers-contract.md §5): the frame kit, the
 * renderer's measurements on tiny HTML fixtures (real Playwright, no model), the composer loop on a
 * scripted model (render issues go back as the tool error; the last render ships flagged), the stub
 * composer, and the asset makers. Nothing here reaches Claude, a network or a database.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';
import type { Browser } from 'playwright';

import { LOOKS } from '@/lib/capabilities';
import { makeAssets, findDurable, imageSize } from '@/lib/wild-card/generator/assets';
import { composePost, renderComposerUser, stubComposerAnswer, SUBMIT_FRAMES } from '@/lib/wild-card/generator/composer';
import { critterCard } from '@/lib/wild-card/generator/critters';
import { expandIcons, framePage, icon, KIT_REFERENCE } from '@/lib/wild-card/generator/frame-kit';
import { stubPictureDeps, stubPng } from '@/lib/wild-card/generator/images';
import { MATERIAL_KINDS, MATERIALS, materialsCard } from '@/lib/wild-card/generator/materials';
import { MAX_COMPOSE_ATTEMPTS, type MadeAsset, type Words } from '@/lib/wild-card/generator/post-types';
import { closeBrowser, contrastRatio, openBrowser, renderFrames } from '@/lib/wild-card/generator/render';
import type { AssetRow, Charter, Element, Frame } from '@/lib/wild-card/generator/types';

// ---------- fixtures ----------

const HOOK = 'THE HOOK STAYS VERBATIM';

const words = (name: string, text: 'hook' | 'write'): Element => ({ name, kind: 'words', tags: ['message'], what: `${name} words`, text, says: text === 'write' ? 'something' : null, room: 'one line' });
const picture = (name: string): Element => ({ name, kind: 'picture', tags: ['identity'], what: `${name} picture`, text: null, says: null, room: null });

function charterOf(frames: Frame[], rows: AssetRow[] = []): Charter {
  return {
    id: 'test-charter',
    briefId: 'test',
    cardPostId: null,
    createdAt: '2026-12-05T00:00:00.000Z',
    model: 'stub',
    glance: {
      title: 'Test post',
      idea: 'An idea.',
      hook: HOOK,
      borrowedTrick: 'A trick.',
      format: frames.length > 1 ? 'carousel' : 'photo',
      cta: 'Comment below.',
      facts: [],
      factors: [],
      useOfPost: ['Uses it.'],
      borrowed: ['A thing.'],
      ours: ['Our thing.'],
      carry: [],
      captionCarries: [],
      forTheMaker: '',
      ourClaim: '',
      proof: 0,
      cover: '',
    },
    frames: { usesPost: 'Same skeleton.', frames },
    direction: { usesPost: 'Our look.', looks: ['helios-design-system'], color: ['Orange once.'], space: ['Lots of it.'], text: [], durableAssets: [], readingOrder: ['Hook first.'] },
    limits: { usesPost: 'Limits.', lines: [] },
    assets: { usesPost: 'Assets.', rows },
    checks: { usesPost: 'Checks.', weakSpots: [], facts: [], landing: [] },
  };
}

const ONE_FRAME = charterOf([{ n: 1, job: 'Hook.', seconds: null, elements: [words('hook', 'hook'), words('line', 'write'), picture('mark')] }]);
const WORDS: Words = { slots: [{ frame: 1, element: 'line', text: 'A short written line' }] };

/** A clean frame: every element once, words exact, inside the margins, text big enough. */
const CLEAN = `<div class="premium fill stack" style="padding:120px;gap:40px;justify-content:center">
  <h1 data-el="hook" class="headline" style="font-size:64px">${HOOK}</h1>
  <p data-el="line" style="font-size:36px">A short <br>written   line</p>
  <div data-el="mark" style="width:200px;height:200px"><i data-icon="sun" style="font-size:200px;color:var(--stage-orange)"></i></div>
</div>`;

let browser: Browser;
let tmp: string;
before(async () => {
  browser = await openBrowser();
  tmp = mkdtempSync(path.join(tmpdir(), 'wc-makers-render-'));
});
after(async () => {
  await closeBrowser(browser);
  rmSync(tmp, { recursive: true, force: true });
});

const outDir = (name: string) => path.join(tmp, name);

// ---------- frame kit ----------

test('frame kit: icons expand to inline SVG, unknown names are listed', () => {
  assert.match(icon('copy') ?? '', /^<svg[^>]*viewBox="0 0 24 24"/);
  assert.equal(icon('no-such-icon-xyz'), null);
  const r = expandIcons('<i class="big" data-icon="pencil" data-stroke="1.5"></i><i data-icon="nope-nope"></i>');
  assert.match(r.html, /<span class="icon big"[^>]*data-icon="pencil"[^>]*><svg[^>]*stroke-width="1.5"/);
  assert.deepEqual(r.unknown, ['nope-nope']);
});

test('frame kit: the shell carries fonts, tokens, the stage and the palette; the reference stays short and layout-free', () => {
  const { html } = framePage('<div>x</div>');
  assert.match(html, /font-family: 'Pragmatica Extended'.*file:\/\//);
  assert.match(html, /font-family: 'Gochi Hand'.*file:\/\//);
  assert.match(html, /--helios-orange:\s*#FF5E1A/);
  assert.match(html, /\.premium \{/);
  assert.match(html, /\.dc\[data-canvas="green"\]/);
  for (const cls of ['.bg-grid-paper', '.bg-warm-paper', '.bg-orange-flood', '.lfd-hook', '.panels', '.bubble', '.pic-fill', '.scrim']) assert.ok(html.includes(`${cls} {`) || html.includes(`${cls},`), `the shell has no ${cls}`);
  // No default Helios stage: the frame itself paints no ground.
  assert.doesNotMatch(/#frame \{[^}]*\}/.exec(html)![0], /background/);
  assert.ok(KIT_REFERENCE.split('\n').length <= 120, `KIT_REFERENCE is ${KIT_REFERENCE.split('\n').length} lines`);
  assert.doesNotMatch(KIT_REFERENCE, /<div|<p\b|<h1/i, 'no sample layouts in the reference');
  for (const m of MATERIALS) assert.ok(KIT_REFERENCE.includes(`- ${m.id} (`), `KIT_REFERENCE is missing ${m.id}`);
  assert.match(KIT_REFERENCE, /speech bubble/i);
  assert.match(KIT_REFERENCE, /scrim/);
});

test('materials: the card lists every material by id, look and kind, with no CSS', () => {
  const card = materialsCard();
  assert.match(card, /^# The materials card/);
  for (const m of MATERIALS) {
    assert.ok(card.includes(`- ${m.id} · ${m.look} · ${m.kind} · `), `the card is missing ${m.id}`);
    assert.ok(LOOKS.some((l) => l.id === m.look), `${m.id}: ${m.look} is not a look`);
    assert.ok((MATERIAL_KINDS as readonly string[]).includes(m.kind));
  }
  assert.equal(new Set(MATERIALS.map((m) => m.id)).size, MATERIALS.length);
  assert.doesNotMatch(card, /[{}]|var\(--|\.bg-/, 'no CSS on the architect\'s card');
  for (const id of ['font-pragmatica', 'font-roboto', 'font-gochi-hand', 'bg-white', 'bg-grid-paper', 'bg-orange-flood', 'bg-green-flood', 'bg-warm-paper', 'bg-helios-stage', 'type-lfd-cover']) {
    assert.ok(MATERIALS.some((m) => m.id === id), `missing ${id}`);
  }
});

// ---------- render ----------

test('render: a clean frame renders a PNG with no issues', async () => {
  const r = await renderFrames({ frames: [{ n: 1, html: CLEAN }], charter: ONE_FRAME, words: WORDS, outDir: outDir('clean'), browser });
  assert.deepEqual(r.issues, []);
  assert.equal(r.rendered.length, 1);
  assert.ok(existsSync(r.rendered[0]!.png));
  const size = imageSize(new Uint8Array(await import('node:fs/promises').then((f) => f.readFile(r.rendered[0]!.png))));
  assert.deepEqual(size, { width: 1080, height: 1350 });
});

test('render: catches every issue kind', async () => {
  const bad = `<div class="stage fill">
    <h1 data-el="hook" style="position:absolute;left:20px;top:300px;font-size:60px;white-space:nowrap">${HOOK}</h1>
    <p data-el="line" style="position:absolute;left:120px;top:600px;font-size:18px">A changed line</p>
    <div data-el="extra" style="position:absolute;left:120px;top:700px;width:200px;height:60px;font-size:40px;overflow:hidden">This box is far too small for its text</div>
    <div data-el="mark" style="position:absolute;left:900px;top:900px;width:400px;height:200px"></div>
    <img src="/no/such/file.png" style="position:absolute;left:200px;top:1000px;width:100px;height:100px">
    <i data-icon="not-an-icon-at-all"></i>
  </div>`;
  const charter = charterOf([
    { n: 1, job: 'Hook.', seconds: null, elements: [words('hook', 'hook'), words('line', 'write'), picture('mark'), picture('ghost')] },
  ]);
  const r = await renderFrames({ frames: [{ n: 1, html: bad }], charter, words: WORDS, outDir: outDir('bad'), browser });
  const kinds = new Set(r.issues.map((i) => `${i.kind}:${i.element ?? ''}`));
  for (const k of [
    'missing-element:ghost',
    'unknown-element:extra',
    'words-changed:line',
    'small-text:line',
    'edge:hook',
    'overflow:extra',
    'off-frame:mark',
    'broken-image:',
    'render-error:',
  ]) {
    assert.ok(kinds.has(k), `expected ${k}; got ${[...kinds].join(', ')}`);
  }
});

test('render: an element twice and a frame not submitted are flagged', async () => {
  const twice = CLEAN.replace('<div data-el="mark"', '<div data-el="line" style="display:none"></div><div data-el="mark"');
  const charter = charterOf([
    ONE_FRAME.frames.frames[0]!,
    { n: 2, job: 'More.', seconds: null, elements: [picture('mark2')] },
  ]);
  const r = await renderFrames({ frames: [{ n: 1, html: twice }], charter, words: WORDS, outDir: outDir('twice'), browser });
  assert.ok(r.issues.some((i) => i.kind === 'missing-element' && i.element === 'line' && /2 times/.test(i.message)));
  assert.ok(r.issues.some((i) => i.kind === 'render-error' && i.frame === 2));
});

test('render: white words over a pale picture are low-contrast; a scrim under them fixes it; words off the picture are not sampled', async () => {
  assert.ok(Math.abs(contrastRatio([255, 255, 255], [0, 0, 0]) - 21) < 0.01);
  const { writeFile } = await import('node:fs/promises');
  const pale = path.join(tmp, 'pale.png');
  await writeFile(pale, await stubPng(1080, 1350, [235, 235, 228]));
  const charter = charterOf([{ n: 1, job: 'Hook.', seconds: null, elements: [words('hook', 'hook'), words('line', 'write'), picture('mark')] }]);
  // The picture fills the bottom 700px; the line sits above it, pale on white, and is not sampled.
  const frame = (scrim: boolean) => `<div class="bg-white fill">
    <div style="position:absolute;left:0;right:0;bottom:0;height:700px">
      <img data-el="mark" class="pic-fill" src="${pale}" alt="">
      ${scrim ? '<div class="scrim" style="--scrim-h: 100%"></div>' : ''}
      <h1 data-el="hook" class="headline" style="position:absolute;left:120px;right:120px;bottom:120px;font-size:64px;color:#FFFFFF">${HOOK}</h1>
    </div>
    <p data-el="line" style="position:absolute;left:120px;top:120px;font-size:36px;color:#F4F4F4">A short written line</p>
  </div>`;
  const bad = await renderFrames({ frames: [{ n: 1, html: frame(false) }], charter, words: WORDS, outDir: outDir('contrast-bad'), browser });
  const low = bad.issues.filter((i) => i.kind === 'low-contrast');
  assert.equal(low.length, 1, JSON.stringify(bad.issues));
  assert.equal(low[0]!.element, 'hook');
  assert.match(low[0]!.message, /:1 against the picture/);
  const good = await renderFrames({ frames: [{ n: 1, html: frame(true) }], charter, words: WORDS, outDir: outDir('contrast-good'), browser });
  assert.deepEqual(good.issues.filter((i) => i.kind === 'low-contrast'), []);
});

// ---------- composer ----------

type Call = Anthropic.MessageCreateParamsNonStreaming;

function submitMessage(html: string, k: number): Anthropic.Message {
  return {
    id: `msg_${k}`,
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content: [{ type: 'tool_use', id: `toolu_${k}`, name: SUBMIT_FRAMES, input: { frames: [{ n: 1, html }] } }],
    stop_reason: 'tool_use',
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null, server_tool_use: null, service_tier: null },
  } as unknown as Anthropic.Message;
}

const lastToolResult = (p: Call): Anthropic.ToolResultBlockParam | undefined => {
  const last = p.messages[p.messages.length - 1];
  if (!last || typeof last.content === 'string') return undefined;
  return last.content.find((b): b is Anthropic.ToolResultBlockParam => b.type === 'tool_result');
};

const MISSING_MARK = CLEAN.replace(/<div data-el="mark"[\s\S]*?<\/i><\/div>/, '');

test('composer: render issues go back as the tool error, then a clean submit ships', async () => {
  const calls: Call[] = [];
  const r = await composePost({
    create: async (p) => {
      calls.push(structuredClone(p));
      return submitMessage(calls.length === 1 ? MISSING_MARK : CLEAN, calls.length);
    },
    charter: ONE_FRAME,
    words: WORDS,
    assets: [],
    images: [],
    outDir: outDir('compose-ok'),
    browser,
  });
  assert.equal(r.attempts, 2);
  assert.deepEqual(r.issues, []);
  const err = lastToolResult(calls[1]!);
  assert.equal(err?.is_error, true);
  assert.match(String(err?.content), /frame 1 · mark · missing-element/);
  // Cached system, one stable tool, top-level automatic caching.
  for (const p of calls) {
    assert.ok(Array.isArray(p.system) && (p.system[0] as { cache_control?: unknown }).cache_control);
    assert.deepEqual((p.tools ?? []).map((t) => ('name' in t ? t.name : '')), [SUBMIT_FRAMES]);
    assert.ok((p as unknown as { cache_control?: unknown }).cache_control);
  }
  assert.equal(JSON.stringify(calls[0]!.tools), JSON.stringify(calls[1]!.tools));
});

test('composer: after the last attempt the last render ships with its issues (no throw)', async () => {
  let n = 0;
  const r = await composePost({
    create: async () => submitMessage(MISSING_MARK, ++n),
    charter: ONE_FRAME,
    words: WORDS,
    assets: [],
    images: [],
    outDir: outDir('compose-flagged'),
    browser,
  });
  assert.equal(n, MAX_COMPOSE_ATTEMPTS);
  assert.equal(r.attempts, MAX_COMPOSE_ATTEMPTS);
  assert.equal(r.rendered.length, 1);
  assert.ok(r.issues.some((i) => i.kind === 'missing-element' && i.element === 'mark'));
});

test('composer: the user message carries the charter, the assets and the fix orders', () => {
  const assets: MadeAsset[] = [
    { element: 'mark', tool: 'Durable asset', status: 'ready', file: '/abs/logo.png', width: 10, height: 10, note: 'the logo', frame: null, source: 'explainers/logo.png', costUsd: 0 },
    { element: 'critter', tool: 'Explainers world kit', status: 'ready', file: '/abs/critter-f1.png', width: 300, height: 400, note: 'mood happy', frame: 1, source: null, costUsd: 0 },
    { element: 'critter', tool: 'Explainers world kit', status: 'ready', file: '/abs/critter-f2.png', width: 300, height: 400, note: 'mood sad', frame: 2, source: null, costUsd: 0 },
  ];
  const text = renderComposerUser({ charter: ONE_FRAME, words: WORDS, assets, fixOrders: ['Make the hook bigger.'] });
  assert.match(text, /### Frame 1: Hook\./);
  assert.match(text, /Words: "A short written line"/);
  assert.match(text, /- mark · Durable asset · ready: `\/abs\/logo\.png` \(10×10 px\)\. the logo Source: explainers\/logo\.png\./);
  assert.match(text, /- critter · Explainers world kit · ready, one file per frame[^\n]*\n {2}- frame 1: `\/abs\/critter-f1\.png` \(300×400 px\)\. mood happy\n {2}- frame 2: `\/abs\/critter-f2\.png`/);
  assert.match(text, /# Fix\n[\s\S]*- Make the hook bigger\./);
});

test('stub composer: its canned frames render with no issues', async () => {
  const charter = charterOf([
    { n: 1, job: 'Hook.', seconds: null, elements: [words('hook', 'hook'), words('line', 'write'), picture('mark')] },
    { n: 2, job: 'Turn.', seconds: null, elements: [words('turn', 'write'), picture('card')] },
  ]);
  const w: Words = { slots: [{ frame: 1, element: 'line', text: 'Line one' }, { frame: 2, element: 'turn', text: 'A longer turn line that wraps over more than one line at this size' }] };
  const r = await composePost({ create: async (p) => stubComposerAnswer(p), charter, words: w, assets: [], images: [], outDir: outDir('stub'), browser });
  assert.deepEqual(r.issues, []);
  assert.equal(r.attempts, 1);
  assert.equal(r.rendered.length, 2);
});

// ---------- assets ----------

const row = (element: string, tool: string, how: string): AssetRow => ({ element, tool, how, inputs: [], fallback: 'draw it plainly', usableWhen: 'always', okToShow: 'ours' });
const made = (charter: Charter, dir: string) => makeAssets({ charter, outDir: outDir(dir), browser, postId: 'test-post', originalSlides: [], pictures: stubPictureDeps() });

test('assets: the Helios logo resolves from the look note, feed and frame-kit rows go to the composer, unwired tools fall back', async () => {
  const LOGO = 'explainers/design/helios-design-system/assets/Helios-logo.png';
  assert.equal(findDurable(row('m', 'Durable asset', LOGO))?.path, LOGO);
  const charter = charterOf(ONE_FRAME.frames.frames, [
    row('mark', 'Durable asset', LOGO),
    row('card', 'Feed slides and carousels', 'A rounded card drawn in HTML.'),
    row('bubble', 'Wild Card frame kit', 'A speech bubble.'),
    row('clip', 'AI video clips', 'a clip'),
    row('news', 'Hand-drawn maps', 'a map of the city'),
  ]);
  const r = await made(charter, 'assets');
  assert.equal(r.assets.length, 5);
  const [logo, card, bubble, clip, news] = r.assets;
  assert.equal(logo!.status, 'ready');
  assert.ok(logo!.file && existsSync(logo!.file) && logo!.file.startsWith(outDir('assets')));
  assert.ok(logo!.width && logo!.height);
  assert.equal(logo!.source, LOGO);
  assert.equal(card!.status, 'composer');
  assert.equal(bubble!.status, 'composer');
  for (const a of [clip!, news!]) {
    assert.equal(a.status, 'fallback');
    assert.match(a.note, /not wired yet/);
  }
  assert.equal(r.costUsd, 0);
  assert.deepEqual(r.recognized, { added: [], wanted: [] });
});

test('assets: a world-kit critter row draws an opaque scene; a row with no body colour falls back', async () => {
  const charter = charterOf(ONE_FRAME.frames.frames, [
    row('ai-critter', 'Explainers world kit (drawn and animated frames)', 'Green #138510 critter from cast.js, half-lidded deadpan, arms shrug.'),
    row('blank-critter', 'Explainers world kit (drawn and animated frames)', 'a critter, somehow'),
  ]);
  const [ok, no] = (await made(charter, 'critter')).assets;
  assert.equal(ok!.status, 'ready', ok!.note);
  assert.equal(ok!.frame, null);
  assert.ok(ok!.file && existsSync(ok!.file));
  assert.match(ok!.note, /green/);
  assert.match(ok!.note, /arms shrug/);
  // Opaque: a finished scene, never a cut-out; the PNG's colour type carries no alpha (2 = RGB).
  const bytes = await import('node:fs/promises').then((f) => f.readFile(ok!.file!));
  assert.equal(bytes[25], 2);
  assert.equal(no!.status, 'fallback');
});

test('critters: two frames with different moods give two stills, one per frame; a repeated pose shares its file', async () => {
  const critter = (what: string): Element => ({ name: 'bot', kind: 'picture', tags: ['message'], what, text: null, says: null, room: null });
  const charter = charterOf(
    [
      { n: 1, job: 'Setup.', seconds: null, elements: [critter('The orange critter, mood happy, arms wave, holding a phone.')] },
      { n: 2, job: 'Turn.', seconds: null, elements: [critter('The orange critter, mood embarrassed, arms shrug.')] },
      { n: 3, job: 'Close.', seconds: null, elements: [critter('The orange critter, mood happy, arms wave, holding a phone.')] },
    ],
    [row('bot', 'Explainers world kit (drawn and animated frames)', 'The orange critter.')],
  );
  const stills = (await made(charter, 'critter-frames')).assets;
  assert.deepEqual(stills.map((a) => a.frame), [1, 2, 3]);
  assert.ok(stills.every((a) => a.status === 'ready' && a.file && existsSync(a.file)), JSON.stringify(stills));
  assert.notEqual(stills[0]!.file, stills[1]!.file);
  assert.equal(stills[0]!.file, stills[2]!.file);
  assert.match(stills[0]!.note, /mood happy, arms wave, holding a phone/);
  assert.match(stills[1]!.note, /mood embarrassed, arms shrug/);
  const card = await critterCard();
  assert.match(card, /^# The critter card/);
  for (const w of ['orange (the hero)', 'embarrassed', 'shrug (a shrug', 'phone']) assert.ok(card.includes(w), `the card is missing ${w}`);
});
