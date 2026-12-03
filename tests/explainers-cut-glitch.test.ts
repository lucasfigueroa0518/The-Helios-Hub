/**
 * Glitches at a cut (2026-12-02): a cut lands on its cue (the picture never flips back), the try's
 * cut checks (a look change at the cut, a hand-made transition after a change of picture), and the
 * build's fix rule (a fix is kept only when it clears an error and adds none). Offline.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { addedErrors, compositionFixed, fixKept } from '@/lib/explainers/render/build';

async function kit() {
  await import('../explainers/world-kit/try.mjs'); // registers the CDN stub
  const S: any = await import('../explainers/world-kit/shots.js');
  const C: any = await import('../explainers/world-kit/continuity.js');
  return { S, C };
}

const shotOf = (svg: string) => Number(/data-shot="(\d+)"/.exec(svg)?.[1] ?? NaN);

test('a cut lands on its cue: the shot on screen never steps back, even when the incoming shot starts empty', async () => {
  const { S } = await kit();
  const shots = [
    { at: 0, kind: 'wide', on: [540, 1000], picture: 'paths' },
    { at: 2, kind: 'close', on: [700, 900], zoom: 2.1, picture: 'paths' },
  ];
  // the incoming shot shows nothing for 0.1 s, then a card starts moving (the old slip rules flipped back here)
  const draw = (t: number) => S.shotFrame(t, shots, (shot: any) => (shot.kind === 'close' && t < 2.1 ? '' : `<rect x="${100 + 200 * Math.max(0, t - 2.08)}" y="900" width="80" height="80" fill="#000"/>`));
  const seq = Array.from({ length: 31 }, (_, k) => shotOf(String(draw(1.7 + k / 30))));
  for (let k = 1; k < seq.length; k++) assert.ok(seq[k] >= seq[k - 1], `shot stepped back at sample ${k}: ${seq.join('')}`);
  assert.equal(shotOf(String(draw(2 + 1 / 60))), 2, 'the incoming shot is on screen from its cue');
});

const label = (id: string, inner: string, wrap = '') => `<g${wrap}><g data-label="${id}" data-label-box="100 100 300 200">${inner}</g></g>`;

test('cut checks: a thing that changes its look at the cut, and one flown off by hand after a change of picture', async () => {
  const { C } = await kit();
  const card = '<rect x="100" y="100" width="200" height="100" fill="#fff"/><text x="120" y="150">First Man</text>';
  const bars = '<rect x="100" y="100" width="200" height="100" fill="#fff"/><rect x="120" y="140" width="120" height="12" fill="#ccc"/>';
  const base = { cuts: [{ i: 1, at: 2, picture: true }], end: 5, shotOf, drawAt: (t: number) => `<g data-shot="${t < 2 ? 1 : 2}"></g>` };
  // same look, held still: clean
  assert.deepEqual(C.cutGlitchProblems({ ...base, drawShot: () => label('card', card) }), []);
  // the same card drawn as bars in the incoming shot, at the same size
  const looks = C.cutGlitchProblems({ ...base, drawShot: (k: number) => label('card', k === 0 ? card : bars) });
  assert.equal(looks.length, 1);
  assert.match(looks[0], /card changes its look across the cut \(loses the words "First Man"/);
  // the outgoing picture's card flown off inside the new one
  const flown = C.cutGlitchProblems({ ...base, drawShot: (k: number, t: number) => label('card', card, k === 1 && t > 2.2 ? ' transform="translate(0 -400)"' : '') });
  assert.ok(flown.some((p: string) => /card from the outgoing picture flies off/.test(p)), flown.join('\n'));
  // words with no identity that stay up, then fade (a hand-made dissolve)
  const words = (op: number) => `<g opacity="${op}"><text x="300" y="400">First Man</text></g>`;
  const faded = C.cutGlitchProblems({ ...base, drawShot: (k: number, t: number) => (k === 0 ? words(1) : words(t > 2.3 ? 0 : 1)) });
  assert.ok(faded.some((p: string) => /words "First Man" stay up into the new picture/.test(p)), faded.join('\n'));
  // a camera cut on one picture may move things (no hand-made transition rule)
  assert.deepEqual(C.cutGlitchProblems({ ...base, cuts: [{ i: 1, at: 2, picture: false }], drawShot: (k: number, t: number) => label('card', card, t > 2.2 ? ' transform="translate(0 -400)"' : '') }), []);
  // the picture flipping back to a shot it left
  const flip = C.cutGlitchProblems({ ...base, drawShot: () => label('card', card), drawAt: (t: number) => `<g data-shot="${t < 2 || (t > 2.1 && t < 2.3) ? 1 : 2}"></g>` });
  assert.ok(flip.some((p: string) => /flips back to shot 1/.test(p)), flip.join('\n'));
});

test('cut checks: a thing drawn much bigger may gain detail across the cut, never lose it', async () => {
  const { C } = await kit();
  const a = C.lookOf('<rect fill="#fff"/><rect fill="#ccc"/>');
  const b = C.lookOf('<rect fill="#fff"/><text>Varghese</text>');
  assert.equal(C.lookChange(a, b, 2), '', 'the close-up shows the words the wide drew as bars');
  assert.match(C.lookChange(b, a, 2), /bigger shot drops the words "Varghese"/);
  assert.match(C.lookChange(b, a, 1), /loses the words "Varghese"/);
});

test('a builder fix is kept only when it clears an error and adds none', () => {
  const before = ['draw(1.20): label overlaps at 3.4s', 'shots 1 and 2 at 2.00s: card changes its look'];
  assert.equal(fixKept(before, ['draw(1.25): label overlaps at 3.5s']), true, 'numbers shift when a frame is edited');
  assert.equal(fixKept(before, before), false, 'nothing cleared');
  assert.equal(fixKept(before, ['draw(1.20): label overlaps at 3.4s', 'the hero is cut by the frame edge']), false, 'traded one error for another');
  assert.deepEqual(addedErrors(before, ['the hero is cut by the frame edge']), ['the hero is cut by the frame edge']);
  assert.equal(fixKept(['a'], []), true);
});

test('continuity: a name drawn as several copies is compared by colour only, never by one union shape', async () => {
  await import('../explainers/world-kit/try.mjs');
  const T: any = await import('../explainers/world-kit/try.mjs');
  const L: any = await import('../explainers/world-kit/layout-checks.mjs');
  const phone = (x: number, w = 80, h = 160) => `<g data-object="phone"><rect x="${x}" y="900" width="${w}" height="${h}" fill="#171717"/></g>`;
  const three = T.thingLooks(phone(100) + phone(300) + phone(500), { hueFamilies: L.hueFamilies });
  const one = T.thingLooks(phone(300, 240, 480), { hueFamilies: L.hueFamilies });
  assert.equal(three.phone.copies, 3);
  assert.equal(one.phone.copies, 1);
  const cut = (before: any, after: any) => ({ k: 3, at: 8.3, before: { shot: { kind: 'wide' }, things: before }, after: { shot: { kind: 'close' }, things: after } });
  assert.deepEqual(L.shotContinuityProblems([cut(three, one)]), [], 'three small phones, then one big one: not a reshaped phone');
  // one phone that really is redrawn another shape is still caught
  const wide = T.thingLooks(phone(300, 480, 160), { hueFamilies: L.hueFamilies });
  assert.match(L.shotContinuityProblems([cut(one, wide)])[0] ?? '', /phone is drawn another way after the cut/);
});

test('a fix that recomposes the frame is kept with the craft errors it adds (half its composition errors cleared, none new), never with a glitch (Lucas, 2026-12-02)', () => {
  const PANES = 'set the camera picture and the flat side in panes: besideShots(t, shots, { left, right }) (shots.js) in place of shotFrame';
  const before = [
    `07-tie: a screen-space shape covers 50% of the shot's subject cook (at most 25%): ${PANES} at 0.0–2.6s`,
    `07-tie: object phone is drawn in screen space over the lens picture: draw it in the world (an entity), or ${PANES} at 0.0–10.0s`,
    "07-tie: a screen-space shape is drawn over cook's face (50% of it): nothing is laid over a face (draw it beside the critter, or under the cast) at 0.0s",
    '07-tie: cook is cut by the left edge of the frame at rest (18% of it on screen): a critter is whole in the picture or wholly out of it at 8.0–10.0s',
  ];
  const craft = [
    '07-tie: fill: shot 1 (medium) covers at most 20% of the frame (by 0.90s): the subject with what it acts on covers at least 25% of the frame in every shot',
    "07-tie: prop chip crowds the right pane's edge (keep it inside the pane's safe area) at 2.8–3.6s",
  ];
  // every composition error cleared, craft added: kept
  assert.equal(compositionFixed(before, craft), true);
  assert.equal(fixKept(before, craft), true);
  // at least half the composition errors cleared, none new: kept; more than half left: undone
  assert.equal(fixKept(before, [before[1], ...craft]), true);
  assert.equal(fixKept(before, [before[0], before[1], ...craft]), false);
  // a glitch added: undone, however much composition it cleared
  for (const glitch of [
    '07-tie: continuity: shots 1 and 2 at 2.72s: wall_clock and plate swap sides',
    '07-tie: cut: the cut from it into 08-close: jump cut',
    '07-tie: the critter "cook" vanishes at 2.80s and comes back at 4.20s',
  ]) assert.equal(fixKept(before, [...craft, glitch]), false, glitch);
  // a frame with no composition error keeps the plain rule
  assert.equal(compositionFixed(craft, [craft[0]]), false);
  assert.equal(fixKept([before[3], craft[0]], [craft[0], craft[1]]), false);
});
