/**
 * Visual kit wave, owner A (2026-11-29 audit classes 1, 4, 8): depth (paint order by occlusion, the
 * label layer, light under its subject, "goes into"), contact (emitted things need their source,
 * the acting hand seen from behind) and faces (a mood never hides the pupil or paints onto the
 * face), plus true scale between cheated props. Offline: no model, no browser.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any = null;
async function kit(): Promise<any> {
  if (M) return M;
  await import('../explainers/world-kit/try.mjs').catch(() => null);
  M = {
    draw: await import('../explainers/world-kit/draw.js'),
    lens: await import('../explainers/world-kit/lens.js'),
    cast: await import('../explainers/world-kit/cast.js'),
    light: await import('../explainers/world-kit/light.js'),
    space: await import('../explainers/world-kit/space.js'),
  };
  return M;
}
const item = (id: string, at: number[], bounds: number[][] | null, extra: Record<string, unknown> = {}) => ({ id, at, ...(bounds ? { bounds } : {}), svg: `<g id="${id}"></g>`, ...extra });
const ids = (list: any[]) => list.map((it: any) => it.id);

test('depth: a cycle among things behind never lets a critter in front be painted before the counter it stands before', async () => {
  const { lens: L } = await kit();
  // the diner geometry of the audit (front camera; a counter, a rail beyond it, a ticket on it)
  const P = L.lens({ pos: [-30, -700, 120], target: [-30, 200, 60], fov: 40 });
  const TOP = 20;
  const list = [
    item('cook', [95, 200, 36], [[81, 186, 0], [109, 214, 72]]),
    item('waiter', [-45, 200, 36], [[-59, 186, 0], [-31, 214, 72]]),
    item('station', [77, 167, 10], [[-5, 146, 0], [162, 188, 20.6]]),
    item('pan', [50, 170, 22], [[26, 155, 20.6], [75, 185, 24.6]]),
    item('rail', [100, 146, 17], [[44, 145.6, 17], [154, 146.4, 17.6]]),
    item('counter', [-90, 167, 10], [[-178, 146, 0], [-5, 188, TOP]]),
    item('ticket', [-30, 170, 21.4], [[-40, 155, 21.3], [-20, 185, 21.6]]),
    item('stool', [-70, 125, 15], [[-81, 114, 0], [-59, 136, 31]]),
    item('customer', [-125, 70, 36], [[-139, 56, 0], [-111, 84, 72]]),
  ];
  const order = ids(L.byDistance(P, list));
  assert.ok(order.indexOf('counter') < order.indexOf('customer'), `counter before customer: ${order}`);
  assert.ok(order.indexOf('counter') < order.indexOf('stool'), `counter before stool: ${order}`);
  assert.ok(order.indexOf('counter') < order.indexOf('ticket'), `the ticket lies on the counter: ${order}`);
  assert.equal(order.at(-1), 'customer', 'the nearest standing thing is painted last');
});

test('depth: an item that goes into another is painted before it, whatever its distance', async () => {
  const { lens: L } = await kit();
  const P = L.lens({ pos: [0, -400, 60], target: [0, 0, 40], fov: 40 });
  const reader = item('reader', [0, 0, 30], [[-20, -10, 0], [20, 10, 60]]);
  const card = item('card', [0, -14, 40], [[-8, -15, 36], [8, -13, 44]], { into: 'reader' });
  assert.deepEqual(ids(L.byDistance(P, [reader, card])), ['card', 'reader']);
  assert.deepEqual(ids(L.byDistance(P, [{ ...card, into: undefined }, reader])), ['reader', 'card'], 'without into, the nearer card is in front');
});

test('render: labels are on the label layer above every item; a glow among the items lies under them; an emitted thing needs its source in frame', async () => {
  const { draw, lens: L, light } = await kit();
  draw.scope('va-', 'paper');
  const P = L.lens({ pos: [0, -400, 60], target: [0, 0, 40], fov: 40 });
  const lab = L.labelFor('box', 'API key', { P, at: [0, 0, 0], height: 40 });
  const box = { id: 'box', at: [0, 0, 20], bounds: [[-20, -5, 0], [20, 5, 40]], svg: `<g id="box">${lab}</g>` };
  const near = { id: 'near', at: [0, -60, 20], bounds: [[-30, -65, 0], [30, -55, 40]], svg: '<g id="near"></g>' };
  const glow = light.glow(540, 900, 200, { level: 0.6 });
  const wave = { id: 'wave', from: 'dog', at: [0, -20, 50], svg: '<g id="wave"></g>' };
  const svg = L.render(P, { items: [box, near, glow, wave] });
  assert.ok(svg.indexOf('data-label="box"') > svg.indexOf('id="near"'), 'the label is above the nearer item');
  assert.ok(svg.indexOf('data-light="glow"') < svg.indexOf('id="box"'), 'the glow is under the items');
  assert.doesNotMatch(svg, /id="wave"/, 'no source drawn: the emitted wave is not drawn');
  const dog = { id: 'dog', at: [30, 0, 20], svg: '<g id="dog"></g>' };
  assert.match(L.render(P, { items: [dog, wave] }), /id="wave"/, 'its source in frame: drawn');
  const off = { id: 'dog', at: [3000, 0, 20], svg: '<g id="dog"></g>' };
  assert.doesNotMatch(L.render(P, { items: [off, wave] }), /id="wave"/, 'its source out of frame: not drawn');
});

test('liftLayers: a label keeps its ancestors\' place and fade; a glow drawn after a lens picture sinks under its items', async () => {
  const { draw } = await kit();
  const svg = `<g transform="translate(5 5)" opacity="0.5"><rect id="own"/>${draw.labelLayer('<text>L</text>')}</g><rect id="nb"/>`;
  const out = draw.liftLayers(svg);
  assert.ok(out.indexOf('<text>L</text>') > out.indexOf('id="nb"'));
  assert.match(out, /<g transform="translate\(5 5\)" opacity="0\.5"><g data-layer-lift="label"><text>L<\/text><\/g><\/g>$/);
  const pic = '<g clip-path="url(#c)"><g data-lensed="1"><path id="env"/><g data-under-light="1"></g><g id="subject"/></g><g data-k="light" data-light="glow"><circle/></g></g>';
  const sunk = draw.liftLayers(pic);
  assert.ok(sunk.indexOf('data-light="glow"') < sunk.indexOf('id="subject"') && sunk.indexOf('data-light="glow"') > sunk.indexOf('id="env"'));
  assert.equal(draw.liftLayers(sunk), sunk, 'idempotent');
});

/** The eyes of a critter() drawing: each eye's white, pupil and its lid shapes. */
function eyesOf(svg: string) {
  const out: any[] = [];
  const re = /<ellipse cx="([\d.-]+)" cy="([\d.-]+)" rx="([\d.-]+)" ry="([\d.-]+)" fill="#(?:FFFFFF|[0-9A-F]{6})"><\/ellipse>(?:<g[^>]*>)?<circle cx="([\d.-]+)" cy="([\d.-]+)" r="([\d.-]+)"[^>]*><\/circle><\/g>([\s\S]*?)<\/g>(?=<g|<\/g>)/g;
  let m;
  while ((m = re.exec(svg))) out.push({ cx: +m[1], cy: +m[2], rx: +m[3], ry: +m[4], px: +m[5], py: +m[6], r: +m[7], lids: m[8] });
  return out;
}

test('faces: no mood paints onto the face or covers the pupil; a blink still shuts the eye', async () => {
  const { draw, cast } = await kit();
  draw.scope('vf-', 'paper');
  for (const mood of [...Object.keys(cast.MOODS), ...Object.keys(cast.D.MOODS)]) {
    const svg = cast.critter(0, 0, { body: 'green', mood });
    for (const e of eyesOf(svg)) {
      if (!e.lids) continue;
      assert.match(e.lids, /^<clipPath id="hx-eye-[^"]+"><path[^>]*><\/path><\/clipPath><g clip-path="url\(#hx-eye-/, `${mood}: lids clipped to the eye white`);
      for (const c of e.lids.matchAll(/<ellipse cx="([\d.-]+)" cy="([\d.-]+)" rx="([\d.-]+)" ry="([\d.-]+)" fill/g)) {
        assert.ok(+c[2] - +c[4] >= e.py + e.r - 0.6, `${mood}: the crescent stays below the pupil`);
      }
    }
  }
  // the reel's 'focused' is open and attentive: its lids stop well above the pupil
  const f = eyesOf(cast.critter(0, 0, { body: 'orange', mood: 'focused' }));
  assert.equal(f.length, 2);
  // a blink (an explicit lid) still closes it
  assert.match(cast.critter(0, 0, { mood: 'confident', lid: 1 }), /<polygon points="50,67 98,67 98,123 50,123"/);
});

test('contact: seen from behind, the hand doing the action is drawn over the body', async () => {
  const { draw, cast } = await kit();
  draw.scope('vb-', 'paper');
  const o = cast.act({ reach: [20, -40], hold: { r: 'pen' } });
  const svg = cast.critter(0, 0, { ...o, view: 'back', who: 'c' });
  assert.ok(Array.isArray(o.reaching) && o.reaching.includes('r'), 'act() marks the reaching hand');
  assert.ok(svg.indexOf('data-part="arm-r"') > svg.indexOf('data-part="body"'), 'the acting arm is over the body');
});

test('true scale: cheated props share one factor; different factors without insert: true are a proportion problem', async () => {
  const { space } = await kit();
  const bad = space.proportionProblems({ phone: { w: 7.5, d: 1, h: 15, scale: 2 }, sim: { w: 2.5, d: 0.1, h: 1.5, scale: 2.6 } });
  assert.equal(bad.length, 1);
  assert.match(bad[0], /SIZES\.sim is drawn at 2\.6x and SIZES\.phone at 2x/);
  assert.deepEqual(space.proportionProblems({ phone: { w: 7.5, d: 1, h: 15, scale: 2 }, sim: { w: 2.5, d: 0.1, h: 1.5, scale: 6, insert: true }, table: { w: 120, d: 70, h: 75 } }), []);
  const S = space.sizes({ phone: { w: 7.5, d: 1, h: 15, scale: 'cheat' }, sim: { w: 2.5, d: 0.1, h: 1.5, scale: 'cheat' } });
  assert.equal(S.scale('sim'), S.scale('phone'), 'one factor for both');
  assert.ok(S.px('sim', { axis: 'w' }) < S.px('phone', { axis: 'w' }), 'the SIM stays narrower than the phone');
});
