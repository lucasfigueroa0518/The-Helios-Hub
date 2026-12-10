/**
 * Visual audit 2026-12-01, owner B: code checks that see everything drawn. Offline: the judging
 * functions run on small measured fixtures; the one browser test (the page measurement) skips when
 * no headless Chrome is installed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

async function kit() {
  const T: any = await import('../explainers/world-kit/try.mjs'); // registers the CDN stub
  const B: any = await import('../explainers/world-kit/bounds.mjs');
  const L: any = await import('../explainers/world-kit/layout-checks.mjs');
  const C: any = await import('../explainers/world-kit/continuity.js');
  return { T, B, L, C };
}

/** A measured scene with defaults (bounds.mjs measure's shape). */
const scene = (o: Record<string, unknown> = {}) => ({ critters: [], things: [], overlays: [], subject: null, connectors: [], texts: [], lenses: [], contact: false, ...o });
const one = (B: any, sc: any, shot: any = null) => B.sceneProblems([{ t: 1, shot, scene: sc }], 0);
const checks = (found: Array<{ check: string }>) => found.map((p) => p.check);
const thing = (o: Record<string, unknown>) => ({ kind: 'prop', type: 'prop', id: 'x', rect: [400, 900, 600, 1100], op: 1, set: false, parent: -1, critter: -1, text: '', icon: false, ...o });

test('bounds: text is judged against its box by its em box, not the font line box (the stopwatch digits)', async () => {
  const { B } = await kit();
  // a tall face: the line box reaches 10 px past a tight box while the glyphs sit inside it
  const digit = { label: '0', role: null, rect: [728, 781, 772, 863], em: [728, 792, 772, 851], box: [724, 791, 776, 850] };
  assert.deepEqual(B.textProblems([digit]), []);
  assert.match(B.textProblems([{ ...digit, em: [728, 760, 772, 840] }])[0], /runs outside its box/);
  // no em (handwritten words): the rect, as before
  assert.match(B.textProblems([{ ...digit, em: null }])[0], /runs outside its box/);
});

test('overlay: a tagged layer over the subject or a face, a measured screen-space cover, a world drawn then covered, a thing pasted over a lens picture', async () => {
  const { B } = await kit();
  const subject = { id: 'customer', rect: [500, 900, 900, 1500] };
  const panel = { kind: 'panel', rect: [560, 640, 940, 1520], op: 1, label: '', overSubject: true, overCritters: [], overThings: [] };
  assert.deepEqual(checks(one(B, scene({ subject, overlays: [panel] }))), ['overlay']);
  // the same panel under the subject (painted before it) covers nothing
  assert.deepEqual(one(B, scene({ subject, overlays: [{ ...panel, overSubject: false }] })), []);
  // a glow over a face, however small
  const cook = { who: 'cook', rect: [100, 1000, 500, 1500], face: [200, 1050, 400, 1250], seen: true };
  const glow = { kind: 'glow', rect: [250, 1100, 450, 1300], op: 0.9, label: '', overSubject: false, overCritters: ['cook'], overThings: [] };
  assert.match(one(B, scene({ critters: [cook], overlays: [glow] }))[0].message, /over cook's face/);
  // an older frame with no tags: the measured cover of the subject and of a face
  assert.match(one(B, scene({ subject: { ...subject, cover: { share: 0.56, by: 'a screen-space shape' } } }))[0].message, /covers 56% of the shot's subject customer/);
  assert.deepEqual(one(B, scene({ subject: { ...subject, cover: { share: 0.2, by: 'x' } } })), []);
  assert.match(one(B, scene({ critters: [{ ...cook, faceCover: { share: 0.5, by: 'a screen-space shape' } }] }))[0].message, /over cook's face \(50% of it\)/);
  // a critter on screen that no point shows: a veil over the world
  assert.match(one(B, scene({ critters: [{ ...cook, seen: false }] }))[0].message, /drawn but hidden under a layer/);
  // a real thing in screen space over a lens picture (not an entity of the world)
  const phone = thing({ kind: 'object', type: 'object', id: 'phone', rect: [580, 886, 865, 1488], inLens: false });
  assert.match(one(B, scene({ lenses: [[0, 0, 1080, 1920]], things: [phone] }))[0].message, /phone is drawn in screen space over the lens picture/);
  assert.deepEqual(one(B, scene({ lenses: [[0, 0, 1080, 1920]], things: [{ ...phone, inLens: true }] })), []);
  assert.deepEqual(one(B, scene({ lenses: [[0, 0, 540, 1920]], things: [phone] })), [], 'beside the lens pane, not over it');
});

test('close_fill: in a close or insert, a thing that is not the subject fills at most 25% of the frame', async () => {
  const { B } = await kit();
  const subject = { id: 'order_ticket', rect: [445, 755, 859, 1366] };
  const arm = { who: 'customer', rect: [-6186, -1399, 462, 5035], face: null, seen: true };
  const found = one(B, scene({ subject, critters: [arm] }), { kind: 'insert', subject: 'order_ticket' });
  assert.deepEqual(checks(found).filter((c) => c === 'close_fill'), ['close_fill']);
  assert.match(found.find((p: any) => p.check === 'close_fill').message, /customer fills 43% of the insert shot/);
  // a medium is not held to it; the subject itself, or the critter holding it, never counts
  assert.deepEqual(checks(one(B, scene({ subject, critters: [arm] }), { kind: 'medium' })).filter((c) => c === 'close_fill'), []);
  assert.deepEqual(checks(one(B, scene({ subject, critters: [{ ...arm, hasSubject: true }] }), { kind: 'insert' })).filter((c) => c === 'close_fill'), []);
  const counter = thing({ kind: 'entity', type: 'entity', id: 'counter', rect: [0, 1200, 1080, 1920] });
  assert.match(one(B, scene({ subject, things: [counter] }), { kind: 'close' })[0].message, /counter fills 38% of the close shot/);
  assert.deepEqual(one(B, scene({ subject, things: [{ ...counter, set: true }] }), { kind: 'close' }), [], 'the set is background');
});

test('cast_cut: any critter cut by the frame edge at rest, not only its face', async () => {
  const { B } = await kit();
  const at = (rect: number[], extra = {}) => ({ who: 'traveller', rect, face: null, seen: true, ...extra });
  assert.match(one(B, scene({ critters: [at([-300, 900, 100, 1400])] }))[0].message, /traveller is cut by the left edge of the frame at rest \(25% of it on screen\)/);
  assert.match(one(B, scene({ critters: [at([1053, 897, 1515, 1437])] }))[0].message, /right edge/);
  // a medium cutting at the waist (the bottom alone, most of it showing) is framing
  assert.deepEqual(one(B, scene({ critters: [at([300, 1200, 700, 2100])] })), []);
  assert.match(one(B, scene({ critters: [at([300, 1700, 700, 2400])] }))[0].message, /bottom edge/);
  // the subject of a close may run off the bottom
  assert.deepEqual(one(B, scene({ critters: [at([300, 1700, 700, 2400], { isSubject: true })] }), { kind: 'close' }), []);
  // a critter moving between samples is in transit, not cut
  const moving = (dx: number) => ({ t: 1 + dx / 100, shot: null, scene: scene({ critters: [at([-300 + dx, 900, 100 + dx, 1400])] }) });
  assert.deepEqual(B.sceneProblems([moving(-20), moving(0), moving(20)], 1), []);
});

test('contact: a prop is held or rests on something; a bound pair touches', async () => {
  const { B } = await kit();
  const hand = { who: 'student', rect: [100, 900, 400, 1400], face: null, seen: true };
  const held = thing({ id: 'phone', heldBy: 'student', rect: [395, 1000, 500, 1200] });
  assert.deepEqual(one(B, scene({ critters: [hand], things: [held] })), []);
  assert.match(one(B, scene({ critters: [hand], things: [{ ...held, rect: [600, 1000, 700, 1200] }] }))[0].message, /held by student but is 200 px from it/);
  const table = thing({ kind: 'entity', type: 'entity', id: 'table', rect: [300, 1300, 900, 1500] });
  const cup = thing({ id: 'cup', restsOn: 'table', rect: [500, 1200, 560, 1302] });
  assert.deepEqual(one(B, scene({ things: [table, cup] })), []);
  assert.match(one(B, scene({ things: [table, { ...cup, rect: [500, 1100, 560, 1200] }] }))[0].message, /rests on table but its base does not touch it/);
  // untagged and floating, in a frame drawn to the contact contract; an older frame is not judged
  const floating = thing({ id: 'icon', rect: [500, 600, 560, 660] });
  assert.match(one(B, scene({ contact: true, things: [table, floating] }))[0].message, /prop icon neither rests on anything nor is held/);
  assert.deepEqual(one(B, scene({ contact: false, things: [table, floating] })), []);
});

test('owner and plate: a bound mark near its owner and never before it; a name plate never empty', async () => {
  const { B } = await kit();
  const report = thing({ kind: 'entity', type: 'entity', id: 'report', rect: [100, 1000, 400, 1400] });
  const tag = thing({ kind: 'ui', type: 'label', id: null, owner: 'report', text: '20-page report', rect: [800, 640, 1000, 700] });
  assert.match(one(B, scene({ things: [report, tag] }))[0].message, /sits \d+ px from its owner report \(at most 64\)/);
  assert.deepEqual(one(B, scene({ things: [report, { ...tag, rect: [120, 1410, 380, 1460] }] })), []);
  assert.deepEqual(one(B, scene({ things: [report, { ...tag, ownerMax: 1000 }] })), [], 'its own limit (data-owner-max)');
  assert.match(one(B, scene({ things: [tag] }))[0].message, /on screen while its owner report is not/);
  const pill = thing({ kind: 'ui', type: 'pill', id: null, rect: [400, 900, 560, 960] });
  assert.match(one(B, scene({ things: [pill] }))[0].message, /an empty pill/);
  assert.deepEqual(one(B, scene({ things: [{ ...pill, text: 'AI' }] })), []);
  assert.deepEqual(one(B, scene({ things: [{ ...pill, icon: true }] })), []);
});

test('connector, rim and band: a route around text, a thing in or clear of its container, no shape in the caption band', async () => {
  const { B } = await kit();
  const pts = Array.from({ length: 41 }, (_, i) => [100 + i * 20, 1000, i / 40]);
  const text = { label: 'from page 12', rect: [400, 980, 600, 1020], ids: [], inConnector: -1 };
  assert.match(one(B, scene({ connectors: [{ target: null, label: 'route', pts }], texts: [text] }))[0].message, /route crosses the text "from page 12"/);
  assert.deepEqual(one(B, scene({ connectors: [{ target: 'reply', label: 'reply', pts }], texts: [{ ...text, ids: ['reply'] }] })), [], 'the text of its own target');
  assert.deepEqual(one(B, scene({ connectors: [{ target: null, label: 'route', pts }], texts: [{ ...text, rect: [80, 980, 110, 1020] }] })), [], 'its end may touch what it joins');
  // straddling the rim of its own container
  const windowBox = thing({ kind: 'ui', type: 'window', id: null, rect: [200, 800, 900, 1500] });
  const chip = thing({ kind: 'ui', type: 'chip', id: null, text: "I don't eat meat", rect: [300, 760, 600, 840], parent: 0 });
  assert.match(one(B, scene({ things: [windowBox, chip] }))[0].message, /straddles the rim of window/);
  assert.deepEqual(one(B, scene({ things: [windowBox, { ...chip, rect: [300, 820, 600, 900] }] })), []);
  // the caption band: a card, a face; never the set or the title card
  const card = thing({ kind: 'ui', type: 'card', id: null, text: 'answer', rect: [600, 400, 900, 700] });
  assert.match(one(B, scene({ things: [card] }))[0].message, /card "answer" is in the caption band/);
  assert.deepEqual(one(B, scene({ things: [{ ...card, set: true }] })), []);
  assert.deepEqual(one(B, scene({ things: [{ ...card, role: 'title' }] })), []);
  assert.match(one(B, scene({ critters: [{ who: 'cook', rect: [300, 300, 700, 900], face: [350, 320, 650, 560], seen: true }] }))[0].message, /cook's face is in the caption band/);
  assert.deepEqual(one(B, scene({ critters: [{ who: 'cook', rect: [758, 213, 2192, 1634], face: [1073, 437, 1853, 907], seen: true }] })).filter((p: any) => p.check === 'band'), [], 'a face off the side of the frame');
});

test('summarizeScene: one record per problem, with its time span and its own check id', async () => {
  const { B } = await kit();
  const m = (t: number, found: any[]) => ({ t, found });
  const out = B.summarizeScene([m(0, [{ check: 'band', message: 'x' }]), m(0.2, [{ check: 'band', message: 'x' }, { check: 'plate', message: 'y' }])]);
  assert.deepEqual(out, [{ check: 'band', message: 'x at 0.0–0.2s' }, { check: 'plate', message: 'y at 0.2s' }]);
});

test('continuity: sizes, sides and looks hold across a cut; carries are verified, never exempt', async () => {
  const { L } = await kit();
  const ink = L.hueFamilies([{ fill: '#171717', area: 10 }]);
  const blue = L.hueFamilies([{ fill: '#3B6FD4', area: 10 }]);
  const th = (box: number[], o = {}) => ({ box, hue: ink, ...o });
  const cut = (before: any, after: any, o = {}) => ({ k: 1, at: 2, before: { shot: { kind: 'medium' }, things: before }, after: { shot: { kind: 'medium' }, things: after }, ...o });
  // the camera doubles everything: no problem; the phone alone doubling again is a redraw
  const a = { desk: th([100, 1000, 500, 1200]), lamp: th([600, 800, 700, 1000]), phone: th([300, 900, 400, 1100]) };
  const zoom = (b: number[], z: number) => b.map((v) => v * z);
  assert.deepEqual(L.shotContinuityProblems([cut(a, { desk: th(zoom(a.desk.box, 1.5)), lamp: th(zoom(a.lamp.box, 1.5)), phone: th(zoom(a.phone.box, 1.5)) })]), []);
  const grown = L.shotContinuityProblems([cut(a, { desk: th(a.desk.box), lamp: th(a.lamp.box), phone: th([250, 800, 450, 1200]) })]);
  assert.ok(grown.some((p: string) => /phone changes size against the rest of the scene \(×2\.00/.test(p)), grown.join('\n'));
  // two things only: their sizes against each other
  assert.match(L.shotContinuityProblems([cut({ phone: th([100, 900, 200, 1100]), answer: th([500, 900, 700, 1000]) }, { phone: th([100, 900, 300, 1300]), answer: th([500, 900, 700, 1000]) })])[0], /phone and answer change size against each other/);
  // sides swap (the answer column from the phone's right to its left)
  const swap = L.shotContinuityProblems([cut({ phone: th([100, 900, 300, 1300]), answer: th([500, 900, 700, 1300]) }, { phone: th([600, 900, 800, 1300]), answer: th([100, 900, 300, 1300]) })]);
  assert.ok(swap.some((p: string) => /phone and answer swap sides/.test(p)), swap.join('\n'));
  // …unless a lens camera goes round the scene
  const cam = (x: number) => ({ kind: 'medium', camera: { pos: [x, -500, 100], target: [0, 0, 80] } });
  const turned = { k: 1, at: 2, before: { shot: cam(0), things: { phone: th([100, 900, 300, 1300]), answer: th([500, 900, 700, 1300]) } }, after: { shot: { ...cam(0), camera: { pos: [500, 400, 100], target: [0, 0, 80] } }, things: { phone: th([600, 900, 800, 1300]), answer: th([100, 900, 300, 1300]) } } };
  assert.deepEqual(L.shotContinuityProblems([turned]).filter((p: string) => /swap sides/.test(p)), []);
  // look: another shape or another colour; a critter's box may change shape (its arms)
  assert.match(L.shotContinuityProblems([cut({ window: th([100, 600, 650, 1360]) }, { window: th([100, 600, 860, 1200]) })])[0], /window is drawn another way after the cut \(its shape/);
  assert.match(L.shotContinuityProblems([cut({ laptop: th([100, 600, 500, 900]) }, { laptop: th([100, 600, 500, 900], { hue: blue }) })])[0], /its colour goes from dark to h/);
  assert.deepEqual(L.shotContinuityProblems([cut({ cat: th([100, 600, 500, 900], { critter: true }) }, { cat: th([100, 600, 800, 900], { critter: true }) })]), []);
  // a state change on purpose, another place, or a change of look is a new scene for that thing
  assert.deepEqual(L.shotContinuityProblems([cut({ laptop: th([100, 600, 500, 900], { state: 'closed' }) }, { laptop: th([100, 600, 500, 1300], { state: 'open' }) })]), []);
  assert.deepEqual(L.shotContinuityProblems([{ ...cut(a, { phone: th([0, 0, 900, 1900]), desk: th(a.desk.box), lamp: th(a.lamp.box) }), after: { shot: { place: 'park' }, things: {} } }]), []);
  // carries: drawn on both sides, one look, on the declared box
  assert.match(L.shotContinuityProblems([cut({ new_chat: th([100, 900, 500, 1300]) }, {}, { carry: 'new_chat' })])[0], /the carry new_chat is not drawn on the shot after of the cut/);
  assert.match(L.shotContinuityProblems([cut({ phone: th([100, 900, 300, 1300]) }, { phone: th([600, 900, 700, 1100]) }, { carry: { id: 'phone', box: [100, 900, 300, 1300] } })])[0], /the carry phone lands \d+ px from its declared box/);
  assert.deepEqual(L.shotContinuityProblems([cut({ phone: th([100, 900, 300, 1300]) }, { phone: th([110, 905, 310, 1305]) }, { carry: { id: 'phone', box: [100, 900, 300, 1300] } })]), []);
  // a screen-space thing on a lens picture is kept for carries only
  assert.deepEqual(L.shotContinuityProblems([cut({ a: th([0, 0, 100, 100], { screen: true }), b: th([200, 0, 300, 100]) }, { a: th([0, 0, 400, 400], { screen: true }), b: th([200, 0, 300, 100]) })]), []);
});

test('fill: every shot of a builder frame shows the subject with what it acts on over at least 25% of the frame', async () => {
  const { T, L } = await kit();
  assert.equal(L.FILL_MIN, 0.25);
  const rect = (w: number, h: number) => `<rect x="100" y="700" width="${w}" height="${h}" fill="#171717"/>`;
  const shots = [{ at: 0, kind: 'medium' }, { at: 1, kind: 'wide' }];
  const samples = [0.3, 0.6, 1.3, 1.6].map((t) => ({ t, svg: t < 1 ? rect(800, 900) : rect(300, 300) }));
  const shotAt = (t: number) => (t < 1 ? { i: 0, shot: shots[0] } : { i: 1, shot: shots[1] });
  const out = L.shotFillProblems(samples, { shotAt, scanOf: (s: string) => T.drawnElements(s) });
  assert.equal(out.length, 1, out.join('\n'));
  assert.match(out[0], /^fill: shot 2 \(wide\) covers at most \d+% of the frame/);
});

test('refs: a url(#id) or href to nothing, and a doubled url(url(…)), are caught', async () => {
  const { T } = await kit();
  assert.deepEqual(T.refProblems('<defs><clipPath id="c1"><rect width="9" height="9"/></clipPath></defs><g clip-path="url(#c1)"><rect/></g>'), []);
  assert.match(T.refProblems('<polygon fill="url(#f02-lwvn2j9)"/>')[0], /url\(#f02-lwvn2j9\) points at nothing/);
  assert.match(T.refProblems('<use href="#gone"/>')[0], /url\(#gone\) points at nothing/);
  assert.ok(T.refProblems('<g clip-path="url(url(#c1))"/><clipPath id="c1"/>').some((p: string) => /doubled url\(url/.test(p)));
});

test('thingLooks, continuityCuts and edgeCarryProblems read a drawing as the continuity check needs it', async () => {
  const { T, L } = await kit();
  const svg = (x: number, w: number, fill = '#171717') => `<g data-object="phone" data-state="on"><rect x="${x}" y="900" width="${w}" height="400" fill="${fill}"/></g><g data-carry="chat" data-carry-box="0 0 1 1"><rect x="600" y="900" width="200" height="200" fill="#ffffff"/></g><g data-prop="mug"><rect x="100" y="1300" width="60" height="80" fill="#FF5E1A"/></g>`;
  const looks = T.thingLooks(svg(100, 200), { hueFamilies: L.hueFamilies });
  assert.deepEqual(Object.keys(looks).sort(), ['chat', 'mug', 'phone']);
  assert.deepEqual(looks.phone.box, [100, 900, 300, 1300]);
  assert.equal(looks.phone.state, 'on');
  assert.equal(Object.keys(looks.mug.hue)[0].startsWith('h'), true);
  const draw = (t: number) => (t < 1 ? svg(100, 200) : svg(100, 600, '#3B6FD4'));
  const cuts = T.continuityCuts(draw, [{ at: 0, kind: 'medium' }, { at: 1, kind: 'medium', carry: 'chat' }], { hueFamilies: L.hueFamilies });
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].carry, 'chat');
  const out = L.shotContinuityProblems(cuts);
  assert.ok(out.some((p: string) => /phone/.test(p)), out.join('\n'));
  // across a frame cut: the carry declared on frame b's first shot
  const edge = (things: any, carry: any = null) => ({ things, carry });
  const a = { last: edge({ chat: { box: [600, 900, 800, 1100], hue: {} } }) };
  assert.deepEqual(T.edgeCarryProblems(a, { first: edge({ chat: { box: [600, 900, 800, 1100], hue: {} } }, 'chat') }, L.shotContinuityProblems), []);
  assert.match(T.edgeCarryProblems(a, { first: edge({}, 'chat') }, L.shotContinuityProblems)[0], /the carry chat is not drawn on the shot after/);
});

test('drawnElements: props are named things and bound labels know their owner; a label bound to its owner is not "over" it', async () => {
  const { T, L } = await kit();
  const scan = T.drawnElements('<g data-prop="mug"><rect x="0" y="0" width="10" height="10" fill="#fff"/></g><g data-owner="mug"><text x="0" y="20" font-size="30">mug</text></g>');
  assert.deepEqual(scan.elements[0].names, ['mug']);
  assert.equal(scan.elements[0].fill, '#fff');
  assert.deepEqual(scan.elements[1].owners, ['mug']);
  const svg = '<g data-object="laptop"><rect x="300" y="900" width="400" height="300" fill="#171717"/></g><g data-owner="laptop"><text x="360" y="1060" font-size="40" font-family="Roboto">chatbot</text></g>';
  const samples = [0.5, 0.7, 0.9].map((t) => ({ t, svg }));
  assert.deepEqual(L.textOverObjectProblems(samples, { scanOf: (s: string) => T.drawnElements(s) }), []);
  const loose = svg.replace('data-owner="laptop"', 'data-owner="phone"');
  assert.equal(L.textOverObjectProblems([0.5, 0.7, 0.9].map((t) => ({ t, svg: loose })), { scanOf: (s: string) => T.drawnElements(s) }).length, 1);
});

test('asGhost renames the tag contract markers, so a fading picture is never measured as drawn', async () => {
  const { C } = await kit();
  const ghost = C.asGhost('<g data-prop="mug" data-owner="mug" data-target="a" data-overlay="panel" data-subject="s" data-held-by="cat" data-rests-on="desk" data-words="named" data-shot="2" data-picture="p" data-owner-max="40"></g>');
  assert.doesNotMatch(ghost, /\sdata-(prop|owner|target|overlay|subject|held-by|rests-on|words|shot|picture)=/);
  assert.match(ghost, /data-ghost-held-by="cat"/);
});

test('CHECKS names every new check id (breakage, snake_case)', async () => {
  const { T } = await kit();
  for (const id of ['overlay', 'close_fill', 'cast_cut', 'contact', 'owner', 'plate', 'connector', 'rim', 'band', 'refs', 'continuity']) {
    assert.ok(T.CHECKS[id], id);
    assert.match(id, /^[a-z]+(_[a-z]+)*$/);
  }
});

test('bounds measure (needs the headless Chrome): whole critters, props, overlays and the subject cover are measured', async (t) => {
  const { B } = await kit();
  const drv = await B.driver();
  const chrome = B.findChrome();
  if (!drv || !chrome) {
    t.skip('no browser driver or headless Chrome here');
    return;
  }
  const svg = `<svg width="1080" height="1920" viewBox="0 0 1080 1920" xmlns="http://www.w3.org/2000/svg">
    <g data-lens="1 0 0 540 960"><g data-frame-kind="critter" data-frame-who="cat"><g data-who="cat">
      <g data-part="body"><rect x="100" y="1000" width="300" height="400" fill="#FF5E1A"/></g>
      <g data-part="face"><rect x="150" y="1050" width="200" height="150" fill="#FFFFFF"/></g>
      <g data-part="arm-r"><path d="M 400 1200 L 700 1200" stroke="#171717" stroke-width="30" fill="none"/></g>
    </g></g>
    <g data-frame-kind="entity" data-frame-who="desk"><rect x="500" y="1300" width="400" height="200" fill="#8B5A2B"/></g></g>
    <g data-prop="mug" data-rests-on="desk"><rect x="600" y="1220" width="60" height="80" fill="#3B6FD4"/></g>
    <g data-overlay="panel"><rect x="120" y="1040" width="260" height="200" fill="#FAFAFA"/></g>
  </svg>`;
  const browser = await drv.launch(chrome);
  try {
    const page = await browser.page();
    await page.goto('about:blank');
    await page.evaluate(() => {
      document.body.innerHTML = '<div id="w" style="position:absolute;left:0;top:0;width:1080px;height:1920px"></div>';
    });
    const [m] = await page.evaluate(B.measure, [{ svg, subject: 'cat' }]);
    const cat = m.scene.critters.find((c: any) => c.who === 'cat');
    assert.ok(cat.rect[2] >= 700, `the whole critter, arm included: ${cat.rect}`);
    assert.ok(cat.face && cat.faceCover.share > 0.5, JSON.stringify(cat.faceCover));
    assert.ok(m.scene.things.some((x: any) => x.kind === 'prop' && x.id === 'mug' && x.restsOn === 'desk'));
    assert.equal(m.scene.overlays[0]?.kind, 'panel');
    assert.equal(m.scene.contact, true);
    const found = B.sceneProblems([{ t: 1, shot: { kind: 'medium', subject: 'cat' }, scene: m.scene }], 0);
    assert.ok(found.some((p: any) => p.check === 'overlay' && /cat's face/.test(p.message)), JSON.stringify(found));
    assert.ok(!found.some((p: any) => p.check === 'contact'), JSON.stringify(found));
  } finally {
    await browser.close();
  }
});
