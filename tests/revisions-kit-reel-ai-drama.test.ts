/**
 * Revisions that do anything: the AI Drama kit, on PGlite (the real reel_ai_drama and social hub schemas) and a tiny
 * three-frame working folder in a temp dir. Offline: the writer-revise, HeyGen, the picture finder and maker, the
 * custom-piece designer, the facts check, compile, assemble, render, the contact sheet and storage are stubs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type { Queryable } from '@/lib/explainers/db';
import { FINISHED_KEEP_DAYS } from '@/lib/reel-ai-drama/production/disk';
import type { DirectorPlan, WriterDraft } from '@/lib/reel-ai-drama/types';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, ToolResult } from '@/lib/revisions/kit';
import { DEFAULT_SETTINGS as DRAMA_DEFAULT_SETTINGS } from '@/lib/reel-ai-drama/settings';
import { OK_LINE_VIDEO_USD } from '@/lib/revisions/agent';
import { DRAMA_MAKE_CAP_USD, DRAMA_MAKE_USD, dramaProductionUsd, reelAiDramaKit } from '@/lib/revisions/kits/reel-ai-drama';
import { MAKE_ESTIMATE_USD } from '@/lib/reel-ai-drama/render/make';
import type { VideoRecipe } from '@/lib/revisions/kits/explainers/video-core';

import { DRAFT, fixture, JOB, OLD_VIDEO, REFS, type Fx } from './fixtures/revisions/kits/reel-ai-drama';

async function ctxOf(fx: Fx): Promise<KitCtx> {
  const post = await fx.kit.load(fx.q, REFS);
  assert.ok(post, 'the post loads');
  return { q: fx.q, refs: REFS, post, meter: createCostMeter(2), attachments: [], now: () => new Date('2026-12-10T12:00:00Z') };
}
const recipe = (ctx: KitCtx) => ctx.post.recipe as VideoRecipe;
const okOf = (r: ToolResult) => {
  assert.ok(r.ok, `tool failed: ${r.ok ? '' : `${r.error}: ${r.note}`}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const latest = async (db: Queryable, kind: string) =>
  (await db.query<{ content: string | null; storage_path: string | null }>(`SELECT content, storage_path FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = $2 ORDER BY seq DESC LIMIT 1`, [JOB, kind])).rows[0];

test('every AI Drama leaf has a tool; folders are kept 7 days (G5)', () => {
  for (const leaf of TYPE_LEAVES.reel_ai_drama) assert.ok(LEAF_TOOLS[leaf]!.some((t) => t in reelAiDramaKit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf]!.join(', ')}`);
  assert.equal(FINISHED_KEEP_DAYS, 7);
});

test('load: frames from the plan, lines from the script, pictures with credit, cues over time, caption', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const r = recipe(ctx);
  assert.deepEqual(r.scenes.map((s) => [s.id, s.lines.map((l) => l.id)]), [['f1', ['L1', 'L2']], ['f2', ['L3']], ['f3', []]]);
  assert.equal(r.scenes[2]!.code_owned, true, 'the close is code-built');
  assert.equal(r.scenes[0]!.media[0]!.credit, 'Wikimedia');
  assert.equal(r.music.changes[0]!.style, 'tension');
  assert.equal(r.sfx.events[0]!.at_ms, 3200);
  assert.equal(r.scenes[0]!.duration_ms, 4000);
  assert.deepEqual(r.caption.hashtags, ['#ai', '#chatbots', '#cars']);
});

test('set on a line adds a new script row, marks the line and its frame for voice and rebuild', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'It agreed to sell a car for a dollar.' }));
  const d = JSON.parse((await latest(fx.db, 'writer_draft'))!.content!) as WriterDraft;
  assert.equal(d.rungs[1]!.lines[0]!.text, 'It agreed to sell a car for a dollar.');
  assert.equal(d.rungs[0]!.lines[0]!.text, DRAFT.rungs[0]!.lines[0]!.text, 'other lines kept');
  assert.equal(recipe(ctx).scenes[1]!.stale, true, 'labels sit on words: the frame compiles again');
  const side = JSON.parse((await latest(fx.db, 'revision_recipe'))!.content!);
  assert.deepEqual(side.unvoiced, ['L3']);
  assert.ok((await fx.kit.typeChecks(ctx)).hard.some((h) => /not re-recorded/.test(h)));
});

test('G4: voice then render rebuilds the reel with the production steps into NEW files', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/f2/lines/L3' }, text: 'It sold a car for one dollar.' }));
  assert.deepEqual(fx.voiced, [[2]], 'HeyGen for frame 2 only');
  fx.steps.length = 0;
  const out = await fx.kit.render(ctx, v.touched);
  assert.deepEqual(fx.steps, ['project files', 'pace', 'compile', 'assemble', 'render']);
  const fresh = out.files.find((f) => /\/video\.rev\w+\.mp4$/.test(f));
  assert.ok(fresh && fresh !== OLD_VIDEO, 'a new name, never the old one');
  assert.equal((await latest(fx.db, 'video'))!.storage_path, fresh);
  assert.ok(out.files.some((f) => /contact-sheet\.rev\w+\.jpg$/.test(f)));
});

test('G7: the cover is chosen by arrange and set, saved as a cover row, and renders nothing', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const a = okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 2500 } }));
  assert.deepEqual(JSON.parse((await latest(fx.db, 'cover'))!.content!), { cover_at_ms: 2500, cover_url: null });
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'cover/url', value: 'https://img.test/cover.jpg' }));
  assert.deepEqual(JSON.parse((await latest(fx.db, 'cover'))!.content!), { cover_at_ms: 2500, cover_url: 'https://img.test/cover.jpg' });
  fx.steps.length = 0;
  await fx.kit.render(ctx, a.touched);
  assert.deepEqual(fx.steps, [], 'a cover change re-makes nothing');
});

test('find (G1: a link) and generate put a picture in the piece; the plan points at the new asset', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.find!.run(ctx, { target: { path: 'scenes/f1/media/p1' }, url: 'https://img.test/chat.png' }));
  let plan = JSON.parse((await latest(fx.db, 'director_plan'))!.content!) as DirectorPlan;
  assert.equal(plan.frames[0]!.blueprint!.pieces[0]!.asset, 'V2');
  assert.equal(plan.frames[1]!.blueprint!.pieces[0]!.asset, 'V1', 'the other frame keeps its picture');
  const g = okOf(await fx.kit.tools.generate!.run(ctx, { target: { path: 'scenes/f2/media/p1' }, kind: 'image', brief: 'a drawn price tag reading one dollar' }));
  assert.equal(g.spentUsd, 0.08);
  plan = JSON.parse((await latest(fx.db, 'director_plan'))!.content!) as DirectorPlan;
  assert.equal(plan.frames[1]!.blueprint!.pieces[0]!.asset, 'M1');
  assert.equal(recipe(ctx).scenes[1]!.media[0]!.prompt, 'a drawn price tag reading one dollar');
});

test('find with search words calls the photo route; its link and credit go into the inventory', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.find!.run(ctx, { target: { path: 'scenes/f1/media/p1' }, query: 'a car dealership lot' }));
  assert.deepEqual(fx.routes, ['a car dealership lot']);
  assert.deepEqual(fx.found, [{ url: 'https://found.test/route.jpg', credit: 'A. Person / Wikimedia Commons' }]);
});

test('time and score: music cues and stingers over time land in sound_cues.json', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'music:drop', at_ms: 5000, end_ms: 6000 }));
  okOf(await fx.kit.tools.score!.run(ctx, { op: 'music', query: 'pulse' }));
  const cues = JSON.parse(fs.readFileSync(path.join(fx.dir, 'sound_cues.json'), 'utf8'));
  assert.deepEqual(cues.music.map((m: { action: string; style: string | null }) => m.action), ['start', 'drop']);
  assert.equal(cues.music[0].style, 'pulse');
  assert.equal(cues.stingers.length, 1, 'the stinger kept');
  const bad = await fx.kit.tools.score!.run(ctx, { op: 'music', query: 'polka' });
  assert.ok(!bad.ok, 'an unknown style is refused, the music stays');
});

test('design writes a custom piece; write uses the type’s writer and asks for voice next', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const d = okOf(await fx.kit.tools.design!.run(ctx, { target: { element: 'scene:f2' }, brief: 'a receipt printing $1' }));
  assert.equal(d.spentUsd, 0.1);
  assert.match(recipe(ctx).scenes[1]!.custom_html!, /receipt/);
  const w = okOf(await fx.kit.tools.write!.run(ctx, { target: { element: 'scene:f1' }, brief: 'add the twist' }));
  assert.equal(w.spentUsd, 0.2);
  assert.match(w.summary, /run voice on L1, L2/);
});

test('facts are hard: changed lines go to the fact check; new numbers are flagged', async () => {
  const fx = await fixture({ unsupported: true });
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'It agreed to sell 40 cars for one dollar.' }));
  const f = await fx.kit.factCheck(ctx);
  assert.deepEqual(fx.checked, [['L3']], 'only the changed line is checked');
  assert.ok(f.hard.some((h) => /L3 is not in the fact sheet/.test(h)));
  assert.ok(f.hard.some((h) => h.includes('"40"')));
});

test('snapshot, change, restore gives back the original exactly', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const original = structuredClone(ctx.post.recipe);
  const cues = fs.readFileSync(path.join(fx.dir, 'sound_cues.json'), 'utf8');
  const snap = await fx.kit.snapshot(fx.q, REFS);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/f2/lines/L3' }, text: 'Changed words.' }));
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'music:drop', at_ms: 5000 }));
  okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } }));
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'New caption.' }));
  await fx.kit.render(ctx, v.touched);
  await fx.kit.restore(fx.q, REFS, snap);
  const back = await fx.kit.load(fx.q, REFS);
  assert.deepEqual(back!.recipe, original);
  assert.equal(fs.readFileSync(path.join(fx.dir, 'sound_cues.json'), 'utf8'), cues);
  assert.ok(back!.files.includes(OLD_VIDEO));
  // Exactly as it was: no revision sheet is left, and a snapshot now equals the first (same copy, no new kit rows).
  assert.deepEqual(back!.files, [OLD_VIDEO]);
  assert.deepEqual(await fx.kit.snapshot(fx.q, REFS), snap);
});

test('without the working folder: frame tools fail plainly; caption and cover still change', async () => {
  const fx = await fixture({ folder: false });
  const ctx = await ctxOf(fx);
  const r = await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'x' });
  assert.ok(!r.ok && r.error === 'failed' && /working files/.test(r.note));
  assert.ok(!(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/f2/lines/L3' }, text: 'x' })).ok);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'Still works.' }));
  okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } }));
});

test('M2: swap_item queues a whole new production, so it is priced at one production and needs the $2 OK', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  // This reel's cap is $6; a new reel runs under the per-reel cap (the shipped default is $10).
  const est = fx.kit.tools.swap_item!.estimateUsd({ target: {}, topic: 'chatbot' }, ctx.post);
  assert.equal(est, dramaProductionUsd(null, 6));
  assert.equal(est, DRAMA_DEFAULT_SETTINGS.per_reel_cap_usd);
  assert.ok(est > OK_LINE_VIDEO_USD, 'over the $7 video line: the agent waits for the OK');
  // A live per-reel cap above the default is what the new reel may spend.
  assert.equal(dramaProductionUsd(14, 6), 14);
});

test('S6: generate is priced at what one made picture really costs, the make step’s own estimate', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.generate!.estimateUsd({ target: { element: 'scene:f1' }, kind: 'image', brief: 'a dealer' }, ctx.post), DRAMA_MAKE_USD);
  // A clip is refused for free (stills only), so it is priced at nothing.
  assert.equal(fx.kit.tools.generate!.estimateUsd({ target: { element: 'scene:f1' }, kind: 'clip', brief: 'a dealer' }, ctx.post), 0);
  // The kit keeps its own copy (make.ts would pull image code into the hub); they must stay equal.
  assert.equal(DRAMA_MAKE_USD, MAKE_ESTIMATE_USD);
  assert.ok(DRAMA_MAKE_USD < DRAMA_MAKE_CAP_USD, 'the cap stays the ceiling, not the price');
});

// ── Fixes from the all-types battery (2026-12-11) ─────────────────────────────────────────────────────────────────

test('render records the lines a change left unvoiced and leaves them voiced, so type_checks passes', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const r = okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'It agreed to sell a car for a dollar.' }));
  assert.ok((await fx.kit.typeChecks(ctx)).hard.some((h) => /not re-recorded/.test(h)), 'unvoiced before render');
  await fx.kit.render(ctx, r.touched);
  assert.deepEqual(fx.voiced, [[2]]);
  const after = await ctxOf(fx);
  assert.equal(recipe(after).scenes[1]!.lines[0]!.voiced, true, 'render voiced it');
  assert.equal(recipe(after).scenes[1]!.stale, false);
  assert.ok(!(await fx.kit.typeChecks(after)).hard.some((h) => /not re-recorded/.test(h)), 'type_checks no longer asks for the voice');
});

test('time: a read-only field is refused; a pin no render applies is refused plainly', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const locked = await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'scenes/f2/number', at_ms: 1000 });
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.error, 'bad_args');
  const pin = await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'scenes/f2/name', at_ms: 1000 });
  assert.equal(pin.ok, false);
  if (!pin.ok) {
    assert.equal(pin.error, 'not_for_this_type');
    assert.match(pin.note, /AI Drama reels can't pin/);
  }
  assert.deepEqual((await ctxOf(fx)).post.recipe, ctx.post.recipe, 'nothing changed');
});

// ── edit_html: a frame's compiled module (agentic revision loop, Task 11) ──────────────────────────────────────

const F1_MODULE = "// Compiled from the director's plan.\nimport { compiledFrame } from '../kit/components/compiled.js';\nexport default compiledFrame({ \"treatment\": \"collision\", \"labels\": [\"The dealer\"] });\n";
const f1File = (fx: Fx) => path.join(fx.dir, 'assets', 'frames', '01-the-dealer.js');

test('drama edit_html writes custom[id], marks the frame hand-edited, and render mounts it over the compiled module', async () => {
  const fx = await fixture();
  fs.mkdirSync(path.dirname(f1File(fx)), { recursive: true });
  fs.writeFileSync(f1File(fx), F1_MODULE);
  const ctx = await ctxOf(fx);
  const got = await fx.kit.html!.htmlOf(ctx, 'scene:f1');
  assert.ok(!('ok' in got) && got.html === F1_MODULE && got.language === 'scene-module', 'htmlOf returns the frame’s module');
  const snap = await fx.kit.snapshot(fx.q, REFS);
  const next = F1_MODULE.replace('The dealer', 'The dealer, at 9 a.m.');
  const r = okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:f1' }, html: next }));
  assert.equal(r.factsChanged, true, 'new label words go to the fact check');
  // The check reads the module's words, not only the flag.
  await fx.kit.factCheck(ctx, [{ element: 'scene:f1' }]);
  assert.equal(fx.checkedFrames.at(-1)?.[0]?.id, 'frame:f1');
  assert.match(fx.checkedFrames.at(-1)![0]!.text, /The dealer, at 9 a\.m\./);
  const side = JSON.parse((await latest(fx.db, 'revision_recipe'))!.content!);
  assert.equal(side.custom.f1, next);
  assert.deepEqual(side.hand, ['f1']);
  assert.deepEqual([...fx.kit.html!.handEdited(ctx.post)], ['scene:f1']);

  fx.steps.length = 0;
  await fx.kit.render(ctx, r.touched);
  assert.deepEqual(fx.steps, ['project files', 'pace', 'compile', 'assemble', 'render']);
  assert.equal(fs.readFileSync(f1File(fx), 'utf8'), next, 'the edited module is what assemble mounts');
  const touches = JSON.parse(fs.readFileSync(path.join(fx.dir, 'assets', 'touches.json'), 'utf8'));
  assert.ok(!touches.custom.some((c: { id: string }) => c.id === 'rev-f1'), 'a whole module is not a custom piece');

  // Undo takes the mark off: the frame compiles from its blueprint again.
  await fx.kit.restore(fx.q, REFS, snap);
  assert.equal(fx.kit.html!.handEdited((await fx.kit.load(fx.q, REFS))!).size, 0);
});

test('drama design keeps writing a custom piece; edit_html with a brief rewrites the whole module', async () => {
  const fx = await fixture();
  fs.mkdirSync(path.dirname(f1File(fx)), { recursive: true });
  fs.writeFileSync(f1File(fx), F1_MODULE);
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.design!.run(ctx, { target: { element: 'scene:f1' }, brief: 'a receipt printing $1' }));
  // The piece is not the frame's module: edit_html still starts from the compiled module.
  const got = await fx.kit.html!.htmlOf(ctx, 'scene:f1');
  assert.ok(!('ok' in got) && got.html === F1_MODULE);
  const r = okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:f1' }, brief: 'bigger label' }));
  assert.equal(r.spentUsd, 0.2);
  assert.match(recipe(ctx).scenes[0]!.custom_html!, /compiledFrame[\s\S]*bigger label/);
  assert.equal(recipe(ctx).scenes[0]!.hand_edited, true);
});

test('drama: missing folder is a failed tool result', async () => {
  const fx = await fixture({ folder: false });
  const ctx = await ctxOf(fx);
  const r = await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:f1' }, html: F1_MODULE });
  assert.ok(!r.ok && r.error === 'failed' && r.note.includes('its working files are gone, so take another route'), !r.ok ? r.note : '');
});

test('drama: a false number only the edited module shows is caught by the fact check', async () => {
  const fx = await fixture({ unsupported: true });
  fs.mkdirSync(path.dirname(f1File(fx)), { recursive: true });
  fs.writeFileSync(f1File(fx), F1_MODULE);
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:f1' }, html: F1_MODULE.replace('The dealer', 'The dealer sold 7,777 cars') }));
  const facts = await fx.kit.factCheck(ctx);
  assert.ok(facts.hard.some((h) => h.includes('code shows "7,777"')), `numbers: ${facts.hard.join(' | ')}`);
  assert.ok(facts.hard.some((h) => /frame f1 shows words not in the fact sheet/.test(h)), 'the module’s words go to the type’s own text check');
});
