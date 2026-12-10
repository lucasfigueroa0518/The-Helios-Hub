/**
 * Visual soundness at the source (2026-12-01, planning/Explainer Reels/visual-audit-2026-12-01,
 * owner A): shots are cameras on one scene (a change of picture is a hard cut, shots carry their
 * tags, a lens shot's screen-space layers are marked as overlays), a close or an insert keeps other
 * cast out of its foreground, a critter's reach box, labels and marks bound to their owner, routes
 * that name their target and bend round text, the side-by-side split, code-owned legibility, one
 * drawing and one size per concept, contact and screen content on objects, the fit opt-out that
 * keeps the size, and the body rim that follows the body's lean. Offline: no model, no browser.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

async function kit() {
  const shots: any = await import('../explainers/world-kit/shots.js');
  const lens: any = await import('../explainers/world-kit/lens.js');
  const layout: any = await import('../explainers/world-kit/layout.js');
  const glass: any = await import('../explainers/world-kit/glass.js');
  const explain: any = await import('../explainers/world-kit/explain.js');
  const objects: any = await import('../explainers/world-kit/objects.js');
  const props: any = await import('../explainers/world-kit/props.js');
  const cast: any = await import('../explainers/world-kit/cast.js');
  const fit: any = await import('../explainers/world-kit/scene-fit.js');
  return { shots, lens, layout, glass, explain, objects, props, cast, fit };
}

const CAM = { pos: [0, -600, 120], target: [0, 0, 60], fov: 40 };
const rect = '<rect width="1" height="1"/>';
const thing = (lens: any, P: any, id: string, x: number, y: number, w = 80, h = 80) => ({ id, at: [x, y, h / 2], svg: lens.entity(P, id, [x - w / 2, y - w / 2, 0], [w, w, h], rect) });

test('shotFrame: a change of picture is a hard cut, never a dissolve; one picture still recomposes', async () => {
  const { shots } = await kit();
  const art = (name: string, x: number) => `<g data-carry="phone" data-carry-box="${x} 800 ${x + 200} 1200"><rect data-art="${name}" x="${x}" y="800" width="200" height="400"/></g>`;
  const list = [
    { at: 0, kind: 'medium', on: [518, 1085], zoom: 1, picture: 'ask' },
    { at: 2, kind: 'close', on: [518, 1085], zoom: 1, picture: 'answer' },
  ];
  const draw = (_s: any, _l: number, i: number) => [art(i === 0 ? 'a' : 'b', i === 0 ? 300 : 500)];
  const just = shots.shotFrame(2.05, list, draw);
  assert.doesNotMatch(just, /plus-lighter/);
  assert.doesNotMatch(just, /data-art="a"/);
  assert.match(just, /data-art="b"/);
  // the same two shots on one picture keep the old recompose (the carried thing glides)
  const one = list.map((s) => ({ ...s, picture: 'one' }));
  const mixed = shots.shotFrame(2.05, one, draw);
  assert.match(mixed, /data-art="b"/);
  assert.notEqual(mixed, just);
});

test('shotFrame: each shot carries data-shot, data-picture and data-subject', async () => {
  const { shots } = await kit();
  const list = [
    { at: 0, kind: 'wide', on: [518, 1085], picture: 'room' },
    { at: 2, kind: 'medium', camera: CAM, subject: 'box', cast: ['box'], place: 'lab' },
  ];
  const flat = shots.shotFrame(1, list, () => [rect]);
  assert.match(flat, /^<g data-shot="1" data-picture="room"/);
  const cam = shots.shotFrame(3, list, () => [rect]);
  assert.match(cam, /data-shot="2" data-picture="lab" data-subject="box"/);
});

test('a lens shot marks what it lays over its picture as an overlay; labels and the picture are not', async () => {
  const { shots } = await kit();
  const list = [{ at: 0, kind: 'medium', camera: CAM, subject: 'box', cast: ['box'] }];
  const svg = shots.shotFrame(1, list, () => [
    '<g data-lensed="1"><rect/></g>',
    '<g data-k="panel"><rect x="560" y="640" width="380" height="880"/></g>',
    '<g data-light="glow"><circle r="40"/></g>',
    '<g data-layer-lift="label" data-label="box"><text>box</text></g>',
  ]);
  assert.match(svg, /<g data-overlay="panel"><g data-k="panel">/);
  assert.match(svg, /<g data-overlay="glow"><g data-light="glow">/);
  assert.doesNotMatch(svg, /data-overlay="\w+"><g data-lensed/);
  assert.doesNotMatch(svg, /data-overlay="\w+"><g data-layer-lift/);
  assert.equal(shots.overlay('scrim', '<rect/>'), '<g data-overlay="scrim"><rect/></g>');
  assert.throws(() => shots.overlay('card', '<rect/>'), /kind is one of/);
});

test('render: a close or an insert draws no other cast thing nearer the lens than its subject', async () => {
  const { lens } = await kit();
  const P = lens.lens(CAM);
  const items = [thing(lens, P, 'slip', 0, 0, 20, 20), thing(lens, P, 'arm', 0, -300, 60, 100), thing(lens, P, 'shelf', 200, 200)];
  const insert = lens.render(P, { items, shot: { at: 0, kind: 'insert', camera: CAM, subject: 'slip', cast: ['slip', 'arm', 'shelf'] } });
  assert.match(insert, /data-frame-who="slip"/);
  assert.doesNotMatch(insert, /data-frame-who="arm"/);
  assert.match(insert, /data-culled="foreground" data-culled-who="arm"/);
  assert.match(insert, /data-frame-who="shelf"/, 'a thing behind the subject stays');
  const medium = lens.render(P, { items, shot: { at: 0, kind: 'medium', camera: CAM, subject: 'slip', cast: ['slip', 'arm', 'shelf'] } });
  assert.match(medium, /data-frame-who="arm"/, 'a medium keeps its foreground');
  // whoever holds the subject is never left out
  const holder = { id: 'arm', at: [0, -300, 50], svg: '<g data-frame-kind="critter" data-frame-who="arm"></g><g data-frame-kind="entity" data-frame-who="slip"></g>' };
  const held = lens.render(P, { items: [holder], shot: { at: 0, kind: 'insert', camera: CAM, subject: 'slip', cast: ['arm'] } });
  assert.match(held, /data-frame-who="arm"/);
});

test('critterAt: its reach box holds the body, both hands and what they hold; framedBoxes reads it', async () => {
  const { lens } = await kit();
  const P = lens.lens(CAM);
  const c = lens.critterAt(P, 0, 0, 0, { who: 'cook', reach: [700, 1100] });
  assert.ok(c.reach[0] <= c.box[0] && c.reach[1] <= c.box[1] && c.reach[2] >= c.box[2] && c.reach[3] >= c.box[3]);
  assert.match(c.svg, /data-frame-reach="/);
  const boxes = lens.framedBoxes(`<g data-lens="1 0 0 540 960">${c.svg}</g>`);
  const me = boxes.find((b: any) => b.who === 'cook');
  assert.ok(Array.isArray(me.reach) && me.reach.length === 4);
  // the critter's own group wraps the whole critter: its arms are inside data-who
  const at = c.svg.indexOf('data-who="cook"');
  assert.ok(at >= 0 && c.svg.indexOf('data-part="arm-l"') > at);
});

test('placeText with an owner: beside it, within reach, tagged; out of reach it says so', async () => {
  const { layout } = await kit();
  const owner = { id: 'phone', box: { x: 400, y: 900, w: 200, h: 300 } };
  const spot = layout.placeText({ w: 160, h: 50 }, { owner, avoid: [[380, 1230, 640, 1400]] });
  const gapX = Math.max(0, owner.box.x - (spot.x + spot.w), spot.x - (owner.box.x + owner.box.w));
  const gapY = Math.max(0, owner.box.y - (spot.y + spot.h), spot.y - (owner.box.y + owner.box.h));
  assert.ok(Math.hypot(gapX, gapY) <= (1.5 * 50 + layout.MIN_GAP) + 1e-6, `${Math.hypot(gapX, gapY)}`);
  assert.equal(spot.clear, true);
  assert.equal(spot.far, false);
  assert.deepEqual(spot.attrs, { 'data-owner': 'phone', 'data-owner-max': Math.round(1.5 * 50 + layout.MIN_GAP) }); // the limit travels with the tag, so the owner check uses the same reach
  const off = layout.placeText({ w: 160, h: 50 }, { owner: { id: 'far', box: [1500, 100, 1600, 200] } });
  assert.equal(off.far, true);
  assert.throws(() => layout.placeText({ w: 10, h: 10 }, { owner: 'phone' }), /carries its box/);
  assert.equal(layout.owned('phone', '<text/>'), '<g data-owner="phone"><text/></g>');
  assert.throws(() => layout.owned(null, '<text/>'), /owner is the id/);
});

test('split grows to left and right; beside() draws two panes, each clipped to its side', async () => {
  const { layout } = await kit();
  const S = layout.split({ axis: 'x' });
  assert.ok(S.left && S.right && !S.top);
  assert.ok(S.left.rect.x1 <= S.at && S.right.rect.x0 >= S.at);
  assert.ok(S.left.safe.x1 < S.right.safe.x0);
  assert.equal(S.camera('right', { pos: [0, 0, 0], target: [0, 1, 0] }).cx, 540 + (S.right.cx - 518));
  assert.match(S.divider(), /x1="518" y1="0" x2="518" y2="1920"/);
  assert.throws(() => S.place('top', [0, 0, 10, 10]), /no pane "top" \(left or right\)/);
  const svg = layout.beside({ left: (p: any) => `<rect data-side="${p.name}"/>`, right: '<rect data-side="right"/>' });
  assert.match(svg, /data-pane="left"[^>]*><rect data-side="left"\/>/);
  assert.match(svg, /data-pane="right"[^>]*><rect data-side="right"\/>/);
  assert.throws(() => layout.split({ axis: 'z' }), /axis is/);
  // the old top/bottom split is unchanged
  const Y = layout.split();
  assert.ok(Y.top && Y.bottom);
});

test('words: code decides real text or bars from the size on screen; named words are always text', async () => {
  const { glass, layout } = await kit();
  const small = glass.words('the answer', 100, 800, { size: 20 });
  assert.equal(small.text, false);
  assert.match(small.svg, /data-words="bars"/);
  assert.doesNotMatch(small.svg, /<text/);
  const named = glass.words('I do not eat meat', 100, 800, { size: 20, named: true, maxW: 300 });
  assert.equal(named.text, true);
  assert.match(named.svg, /data-words="named"/);
  assert.ok(named.size >= glass.MIN_TEXT);
  // under a 2× crop, 20 px words read (40 px on screen); a named word needs only what reads there
  const prev = layout.setView({ on: [518, 1085], zoom: 2, at: [518, 1085] });
  try {
    assert.equal(glass.words('the answer', 100, 800, { size: 20 }).text, true);
    assert.equal(glass.words('x', 0, 0, { size: 10, named: true }).size, glass.MIN_TEXT / 2);
  } finally {
    layout.setView(prev);
  }
  assert.equal(glass.words('on a solid', 0, 0, { size: 60, scale: 0.4 }).text, false);
});

test('route: bends round the boxes it does not join and names its target', async () => {
  const { glass } = await kit();
  const box = [400, 450, 600, 550];
  const line = { bend: 'line', glow: false, track: false, ends: false };
  const straight = glass.route([[0, 500], [1000, 500]], line);
  const bent = glass.route([[0, 500], [1000, 500]], { ...line, avoid: [box] });
  assert.notEqual(bent, straight);
  // every vertex of the bent path stays outside the box
  const nums = [...bent.matchAll(/d="([^"]+)"/g)].flatMap((m) => m[1].match(/-?[\d.]+/g)!.map(Number));
  for (let k = 0; k + 1 < nums.length; k += 2) assert.ok(!(nums[k] > 400 && nums[k] < 600 && nums[k + 1] > 450 && nums[k + 1] < 550), `${nums[k]},${nums[k + 1]}`);
  // a box holding an end of the route is what it joins: not avoided
  assert.equal(glass.route([[500, 500], [1000, 500]], { ...line, avoid: [box] }), glass.route([[500, 500], [1000, 500]], line));
  assert.match(glass.route([[0, 500], [1000, 500]], { target: 'phone' }), /^<g data-ui="route" data-target="phone"/);
});

test('tag and markOn are drawn through their owner and carry it', async () => {
  const { explain } = await kit();
  const reg = explain.identity({ answer: { icon: 'file-text', color: 'yellow' }, model: { icon: 'cpu', color: 'blue' } });
  const node = reg.node('answer', 500, 1000, { size: 120 });
  assert.equal(node.concept, 'answer');
  const t = explain.tag(node, 'answer');
  assert.match(t.svg, /data-owner="answer"/);
  assert.equal(t.owner, 'answer');
  const b = node.box;
  const d = Math.hypot(Math.max(0, b.x - (t.box.x + t.box.w), t.box.x - (b.x + b.w)), Math.max(0, b.y - (t.box.y + t.box.h), t.box.y - (b.y + b.h)));
  assert.ok(d <= 1.5 * t.box.h + 24 + 1e-6, `label ${d}px from its owner`);
  assert.equal(explain.tag(reg.node('answer', 500, 1000, { appear: 0 }), 'answer').svg, '', 'a label appears with its owner');
  assert.throws(() => explain.tag('answer', 300, 400), /drawn through the thing it names/);
  assert.throws(() => explain.tag(node, '  '), /never drawn/);
  const m = explain.markOn(node, 'cross');
  assert.match(m.svg, /data-mark="cross" data-target="answer" data-owner="answer"/);
  assert.ok(m.box.x >= b.x && m.box.x + m.box.w <= b.x + b.w);
  assert.throws(() => explain.markOn([10, 10], 'cross'), /never sits at raw coordinates/);
  const chip = reg.chip('model', 300, 600);
  assert.match(explain.connector(reg, 'answer', chip, node), /data-target="answer"/);
});

test('identity: one drawing and one size per concept in flat frames', async () => {
  const { explain, props } = await kit();
  const NEW_PROPS = { 'slate laptop': { states: ['open'], draw: () => ['<rect data-art="slate"/>'] } };
  const reg = explain.identity({
    laptop: { object: 'laptop', tone: 'blue', prop: 'slate laptop', size: 0.8 },
    phone: { object: 'phone', size: 0.6 },
    server: { object: 'server' },
  }, { props: NEW_PROPS });
  assert.throws(() => reg.object('laptop', [500, 900]), /drawn by the world/);
  const lap = reg.prop('laptop', 500, 900);
  assert.match(lap, /data-prop="slate laptop" data-concept="laptop"/);
  assert.match(lap, /scale\(0\.8000 0\.8000\)/);
  assert.equal(reg.object('phone', [300, 900]).size, 0.6);
  assert.throws(() => reg.object('phone', [300, 900], { size: 1.2 }), /drawn at size 0\.6 in every flat shot/);
  assert.equal(reg.object('phone', [300, 900], { depth: 0.5 }).size, 0.3);
  assert.equal(reg.object('server', [300, 900], { size: 1.3 }).size, 1.3, 'no size declared: the call chooses');
  assert.throws(() => reg.prop('phone', 0, 0), /no world drawing/);
  assert.throws(() => explain.identity({ laptop: { object: 'laptop', prop: 'slate laptop' } }), /pass the world's props/);
  assert.throws(() => explain.identity({ laptop: { object: 'laptop', prop: 'nope' } }, { props: NEW_PROPS }), /not in the world's NEW_PROPS/);
  assert.match(props.propFrom(NEW_PROPS, 'slate laptop', 0, 0, { on: 'desk' }), /data-rests-on="desk"/);
});

test('objects: contact (on, heldBy) and content drawn on the screen, clipped to it', async () => {
  const { objects, cast } = await kit();
  const ph = objects.object('phone', [500, 1200], { state: 'on', on: 'desk', screen: (r: any) => `<text data-x="answer" x="${r.x}" y="${r.y}">air</text>` });
  const svg = String(ph);
  assert.match(svg, /data-rests-on="desk"/);
  assert.match(svg, /data-screen="content"><text data-x="answer"/);
  assert.match(svg, /clip-path="url\(#[^)]*scr-/);
  assert.match(String(objects.object('phone', [500, 1200], { heldBy: 'cook' })), /data-held-by="cook"/);
  assert.throws(() => objects.object('phone', [0, 0], { on: 'desk', heldBy: 'cook' }), /never both/);
  assert.throws(() => objects.object('server', [0, 0], { screen: '<g/>' }), /has no screen/);
  assert.equal(cast.inHand('cook', '<rect/>'), '<g data-held-by="cook"><rect/></g>');
});

test('bodyRims lean with the body: the rim turns about the same pivot as the body tile', async () => {
  const { cast } = await kit();
  const C = { D: { raw: (_k: string, _key: string, _fn: unknown) => 'url(#rim)' } };
  const rims = [{ side: [1, 0], color: '#ffcc00', level: 0.8, width: 6 }];
  assert.doesNotMatch(cast.bodyRims(C, rims, {}), /rotate\(/);
  const leaning = cast.bodyRims(C, rims, { bodyTilt: 8 });
  assert.match(leaning, /data-part="body-light" transform="rotate\(8 0 -[\d.]+\)"/);
});

test('scene-fit: fit:false keeps the angle but not a subject under its kind\'s size; castCut sees a sliver', async () => {
  const { shots, lens, fit } = await kit();
  const far = { pos: [0, -3000, 120], target: [0, 0, 20], fov: 40 };
  const list = [{ at: 0, kind: 'close', camera: far, subject: 'cup', cast: ['cup'], fit: false }];
  const scene = {
    ground: 'room',
    shots: list,
    draw: (t: number) => shots.shotFrame(t, list, (shot: any, local: number, _i: number, { P }: any) => [lens.render(P, { items: [thing(lens, P, 'cup', 0, 0, 12, 12)], shot, local })]),
  };
  const ready = fit.prepareScene(scene, { duration: 3 });
  ready.draw(1);
  const cam = ready.fits().cameras[1];
  assert.ok(cam, 'the tiny subject is brought up to its kind');
  const d = (c: any) => Math.hypot(...c.pos.map((v: number, k: number) => v - c.target[k]));
  assert.ok(d(cam) < d(far));
  // the angle is kept: the camera moved along its own line of sight
  const dir = (c: any) => c.pos.map((v: number, k: number) => (v - c.target[k]) / d(c));
  dir(cam).forEach((v: number, k: number) => assert.ok(Math.abs(v - dir(far)[k]) < 1e-6));
  const rows = [[{ kind: 'critter', who: 'cook', box: [-50, 900, 120, 1200], reach: [-80, 900, 120, 1200] }, { kind: 'entity', who: 'cup', box: [400, 900, 500, 1000] }]];
  assert.equal(fit.castCut(rows, 'cup'), 1);
  assert.equal(fit.castCut([[{ kind: 'critter', who: 'cook', box: [100, 900, 300, 1200] }]], 'cup'), 0);
});
