/**
 * Render cost levers 1 and 3 (planning/Explainer Reels/render-cost-study.md, 2026-12-01): every builder
 * dispatch opens with the commands its Bash may run, then a card generated from the kit's source (and,
 * for frame builders, the world as built); the files builders always read first come inline. Offline.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { builderCard, builderMessage, dispatchHead, sceneBuilderMessage, SCENE_BUILDER_MESSAGE, storyboardSection } from '@/lib/explainers/render/build';
import { BUILDER_COMMANDS_LINE, checkSnapCommand } from '@/lib/explainers/render/policy';

const KIT = path.join(process.cwd(), 'explainers', 'world-kit');

test('the commands line says exactly what the builder policy runs', () => {
  const commands = [...BUILDER_COMMANDS_LINE.matchAll(/`(node [^`]+)`/g)].map((m) => m[1].replace('<frame-id>', '04-analogy').replace('<t1,t2,…>', '1.5,3'));
  assert.ok(commands.length >= 4);
  for (const c of commands) assert.deepEqual(checkSnapCommand(c), { allow: true }, c);
  for (const c of ['cat STORYBOARD.md', 'ls assets/kit', 'grep -n x assets/kit/set.js']) {
    const d = checkSnapCommand(c);
    assert.ok(!d.allow && d.reason.includes('node assets/kit/snap.mjs world'), c);
  }
  assert.match(BUILDER_COMMANDS_LINE, /Read, Glob and Grep/);
});

test('the kit card lists every recurring name from source, the check limits, and stays small', async () => {
  const C: any = await import('../explainers/world-kit/kit-card.mjs');
  const { markdown, names } = await C.kitCard();
  assert.deepEqual(names, C.CARD_NAMES, 'every card name is a kit export');
  for (const n of C.CARD_NAMES) assert.match(markdown, new RegExp(`- \`${n}[(\`]`), n);
  assert.match(markdown, /`REACH_CM` = \{ side: [\d.]+/);
  assert.match(markdown, /`MAX_HIDDEN` = [\d.]+ \(lens\.js: occlusionProblems\)/);
  // it is in every turn of every builder: ~2.5k tokens at most
  assert.ok(markdown.length <= 10_000, `${markdown.length} chars`);
});

function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-card-'));
  fs.mkdirSync(path.join(dir, 'assets', 'world'), { recursive: true });
  fs.symlinkSync(KIT, path.join(dir, 'assets', 'kit'), 'dir');
  return dir;
}

test('every builder dispatch opens with the commands line; frame builders get the world digest', () => {
  const dir = project();
  const scene = dispatchHead(dir, 'scene-builder');
  assert.ok(scene.startsWith(`${BUILDER_COMMANDS_LINE}\n`));
  assert.match(scene, /<card>[\s\S]*`frontRoom\(/);
  assert.doesNotMatch(scene, /The world as built/);
  fs.writeFileSync(path.join(dir, 'assets', 'world', 'world.js'), "export const SETS = { den: { place: 'a den', mood: 'warm' } };\nexport const VIEWS = [{ fov: 40, place: 'den' }];\nexport function ROOM(P, R, state = {}, place = 'main') { return ''; }\n");
  const frame = dispatchHead(dir, 'frame-worker-tech');
  assert.ok(frame.startsWith(`${BUILDER_COMMANDS_LINE}\n`));
  assert.match(frame, /`SETS` = \{ den: \{ place: a den, mood: warm \} \}/);
  assert.match(frame, /`VIEWS` = \[\{ fov: 40, place: den \}\]/);
  assert.match(frame, /`ROOM`\(P, R, state = \{\}, place = 'main'\)/);
  // a world rewritten since (a requests round) is digested again
  fs.writeFileSync(path.join(dir, 'assets', 'world', 'world.js'), "export const SETS = { den: {}, porch: {} };\n");
  fs.utimesSync(path.join(dir, 'assets', 'world', 'world.js'), new Date(), new Date(Date.now() + 5000));
  assert.match(builderCard(dir, true), /`SETS` = \{ den: \{  \}; porch/);
  // no card script in the job's kit: the commands line alone (fail open)
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-card-bare-'));
  assert.equal(dispatchHead(bare, 'frame-worker-scene'), `${BUILDER_COMMANDS_LINE}\n\n`);
});

test('a frame builder gets what its role file has it read first inline; the scene builder its role file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-msg-'));
  const packets = path.join(dir, '.hyperframes', 'frame-packets');
  fs.mkdirSync(packets, { recursive: true });
  fs.writeFileSync(path.join(packets, '_role.md'), 'ROLE TEXT');
  fs.writeFileSync(path.join(packets, '04-analogy.md'), 'PACKET');
  fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), '# Storyboard\n\n## Visual arc\nARC\n\n## Anchor scene\nANCHOR\n\n## Frame 4 — x\n- look: world\n');
  assert.equal(storyboardSection(fs.readFileSync(path.join(dir, 'STORYBOARD.md'), 'utf8'), 'Anchor scene'), '## Anchor scene\nANCHOR');
  // only what exists is named and given
  let m = builderMessage(dir, '04-analogy', 'TASK');
  assert.match(m, /^Your role file \(.*\), your packet \(.*\) and STORYBOARD\.md's ## Visual arc and ## Anchor scene are below, complete: never Read them\./);
  fs.mkdirSync(path.join(dir, 'assets', 'timing'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets', 'world'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'timing', '04-analogy.json'), '{"words":[]}');
  fs.writeFileSync(path.join(dir, 'assets', 'world', 'identity.js'), 'export default identity({});');
  m = builderMessage(dir, '04-analogy', 'TASK');
  assert.match(m, /your timing file \(assets\/timing\/04-analogy\.json\) and assets\/world\/identity\.js are below, complete: never Read them/);
  for (const want of ['ROLE TEXT', 'PACKET', 'ARC', 'ANCHOR', '{"words":[]}', 'identity({})']) assert.ok(m.includes(want), want);
  assert.doesNotMatch(m, /## Frame 4/);
  assert.ok(m.endsWith('Final report: 8 lines max, including anything you could not fix.'));
  // the scene builder: by path until its role file is there, then inline
  assert.equal(sceneBuilderMessage(dir), SCENE_BUILDER_MESSAGE);
  const role = path.join(dir, '.claude', 'skills', 'helios-explainer-director');
  fs.mkdirSync(role, { recursive: true });
  fs.writeFileSync(path.join(role, 'scene-builder.md'), '# Role: scene builder');
  const s = sceneBuilderMessage(dir, 'FIX THESE');
  assert.match(s, /^Build the reel's world\. Your role file \(\.claude\/skills\/helios-explainer-director\/scene-builder\.md\) is below, complete: never Read it\./);
  assert.ok(s.includes('# Role: scene builder') && s.includes('FIX THESE') && s.endsWith('Final report: 10 lines max.'));
});

test('the world digest lists the objects new-props.js already draws, so frame builders take them instead of redrawing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-card-props-'));
  fs.writeFileSync(path.join(dir, 'world.js'), 'export const VIEWS = [{ pos: [0, 1, 2] }];\n');
  const { worldDigest } = await import('../explainers/world-kit/kit-card.mjs');
  assert.doesNotMatch(await worldDigest(path.join(dir, 'world.js')), /world's objects/, 'no new-props.js: no list');
  fs.writeFileSync(path.join(dir, 'new-props.js'), "export const NEW_PROPS = { lamp: { is: 'a desk lamp', states: ['off', 'on'], draw: () => '' } };\n");
  const digest = await worldDigest(path.join(dir, 'world.js'));
  assert.match(digest, /world's objects/);
  assert.match(digest, /`lamp`: a desk lamp \(states: off, on\)/);
});
