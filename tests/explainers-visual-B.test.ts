/**
 * Owner B visual audit (classes 2, 3, 7): no one-frame changes, shots inside a frame keep identity,
 * seams between frames move rather than crossfade, and the small glass/close defaults. Offline:
 * pure SVG functions only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

async function kit() {
  await import('../explainers/world-kit/try.mjs'); // registers the CDN stub
  const D: any = await import('../explainers/world-kit/draw.js');
  const M: any = await import('../explainers/world-kit/motion.js');
  const O: any = await import('../explainers/world-kit/objects.js');
  const C: any = await import('../explainers/world-kit/continuity.js');
  const S: any = await import('../explainers/world-kit/shots.js');
  const X: any = await import('../explainers/world-kit/explain.js');
  const G: any = await import('../explainers/world-kit/glass.js');
  return { D, M, O, C, S, X, G };
}

const FPS = 30;
const series = (f: (t: number) => number, t0: number, t1: number) => Array.from({ length: Math.round((t1 - t0) * FPS) + 1 }, (_, k) => f(t0 + k / FPS));
const maxStep = (xs: number[]) => Math.max(...xs.slice(1).map((x, k) => Math.abs(x - xs[k])));
const peaks = (xs: number[], floor: number) => xs.filter((x, k) => k > 0 && k < xs.length - 1 && x > floor && x >= xs[k - 1] && x > xs[k + 1]).length;

test('motion: one minimum ramp, rampIn and impulse never jump in a frame, tremble is smooth', async () => {
  const { M } = await kit();
  assert.equal(M.MIN_RAMP_FRAMES, 4);
  assert.ok(Math.abs(M.MIN_RAMP - 4 / 30) < 1e-9);
  assert.equal(M.rampIn(0, 0), 0);
  assert.equal(M.rampIn(M.MIN_RAMP, 0), 1);
  assert.ok(M.rampIn(M.MIN_RAMP / 2, 0, 0) < 1, 'a zero-length ramp still takes MIN_RAMP');
  const imp = series((t) => M.impulse(t, 1), 0, 1.5);
  assert.equal(imp[0], 0, 'an impulse starts from rest');
  assert.ok(maxStep(imp) < 0.45, `no one-frame jump (${maxStep(imp)})`);
  const tr = series((t) => M.tremble(t, { amp: 1, freq: 40 }), 0, 2);
  assert.ok(maxStep(tr) < 1.2, 'tremble frequency is capped: no per-frame jitter');
});

test('objects: stacked verbs on one object merge into one envelope, no frame jumps', async () => {
  const { O } = await kit();
  const o = O.object('server', [500, 1300]);
  const segs = [O.setState(o, 'busy', { at: 0.5 }), O.settle(o, { at: 0.5 }), O.nod(o, { at: 0.6 })];
  const sq = series((t) => O.poseAt(o, t, segs).sq, 0, 2);
  assert.ok(maxStep(sq) < 0.06, `per-frame squash change stays under the ramp limit (${maxStep(sq)})`);
  assert.equal(peaks(sq, 0.02), 1, 'hits landing together read as one squash');
  assert.ok(O.MERGE_HITS > 0);
});

test('objects: non-living things never nod or shear; 2D tilt is capped for rigid boxes', async () => {
  const { O } = await kit();
  const o = O.object('speaker', [500, 1300]);
  const n = O.nod(o, { at: 0 });
  const rots = series((t) => O.poseAt(o, t, [n]).rot, 0, n.dur);
  assert.ok(rots.every((r) => r === 0), 'a nod is a dip, never a rotation');
  assert.equal(O.RIGID_TILT, 2);
  const hero = O.object('box', [300, 1300]);
  const hop = O.hopTo(hero, [700, 1250], { at: 0 });
  const svgs = series((t) => {
    const m = /rotate\((-?[\d.]+)/.exec(O.play(t, [hop]));
    return m ? Math.abs(Number(m[1])) : 0;
  }, 0, hop.dur);
  assert.ok(Math.max(...svgs) <= O.RIGID_TILT + 1e-6, `drawn rotation within the rigid cap (${Math.max(...svgs)})`);
});

test('objects: a state switch blends over MIN_RAMP instead of flipping in one frame', async () => {
  const { O, M } = await kit();
  const o = O.object('laptop', [500, 1300]);
  const s = O.setState(o, 'off', { at: 1 });
  assert.ok(s.dur >= M.MIN_RAMP - 1e-9);
  const mid = O.play(1 + M.MIN_RAMP / 2, [s]);
  const end = O.play(1 + M.MIN_RAMP + 0.05, [s]);
  assert.ok(/opacity="0\.\d+"/.test(mid), 'mid-switch the new look is partly drawn over the old');
  assert.notEqual(mid, end);
});

test('continuity: specks are dropped; identities are found by carry, frame-who, key and label', async () => {
  const { C } = await kit();
  const speck = '<g transform="translate(10 10) scale(0.02)"><rect width="9" height="9"/></g>';
  const faint = '<g opacity="0.002"><rect width="9" height="9"/></g>';
  const kept = '<g transform="scale(0.5)"><rect width="9" height="9"/></g>';
  const out = C.dropSpecks(speck + faint + kept);
  assert.equal(out, kept, 'hidden means not drawn');
  // the scale is the size on screen: a photo drawn small inside a scaled-up phone stays (Image Classification, 2026-12-17)
  const nested = '<g transform="translate(400 900) scale(33)"><rect width="16" height="30"/><g transform="translate(8 9) scale(0.035)"><path d="M0 0h250v250z"/></g></g>';
  assert.equal(C.dropSpecks(nested), nested, 'a drawing nested in a scaled-up group is not a speck');
  const tiny = '<g transform="scale(0.5)"><g transform="scale(0.03)"><rect/></g></g>';
  assert.equal(C.dropSpecks(tiny), '<g transform="scale(0.5)"></g>', 'a group that is small on screen is still a speck');
  const svg = '<g data-carry="a" data-carry-box="0 0 10 10"><rect/></g><g data-frame-who="b" data-frame-box="20 20 40 40"><rect/></g>';
  const ids = C.identitiesOf(svg);
  assert.equal(ids.size, 2, 'one identity per carried thing and per framed object');
  assert.equal(C.visibleWeight('<g data-ui="ground"><rect/></g>'), 0, 'the ground is not content');
  assert.ok(C.visibleWeight('<rect/><circle/>') >= 2);
  assert.ok(!/data-who=/.test(C.asGhost('<g data-who="x"></g>')), 'a ghost is invisible to the checks');
});

test('shots: on the same camera, a carried thing glides and nothing pops at the cut', async () => {
  const { S } = await kit();
  const shots = [{ at: 0, kind: 'wide', on: [540, 960] }, { at: 2, kind: 'wide', on: [540, 960] }];
  const draw = (_s: any, _l: number, i: number) => [S.carried('chip', `<rect x="${i ? 700 : 200}" y="900" width="80" height="80"/>`, [i ? 700 : 200, 900, i ? 780 : 280, 980])];
  const x = (t: number) => {
    const svg = String(S.shotFrame(t, shots, draw));
    const m = [...svg.matchAll(/data-carry="chip"[^>]*?(?:transform="translate\((-?[\d.]+))?/g)];
    return m.length;
  };
  // the carried thing is drawn through the glide, never missing for a frame
  for (const t of series((t) => t, 1.9, 2 + S.RECOMPOSE.glide + 0.1)) assert.ok(x(t) >= 1, `drawn at ${t.toFixed(3)}`);
  const plain = S.plainCuts(() => String(S.shotFrame(2.05, shots, draw)));
  assert.notEqual(String(S.shotFrame(2.05, shots, draw)), plain, 'continuity changes the picture just after the cut');
  assert.equal(S.CUT_SLIP, undefined, 'a cut lands on its cue (2026-12-02)');
});

test('shots: a cut lands on its cue even when the incoming shot is still blank (2026-12-02: no slip, no flash)', async () => {
  const { S } = await kit();
  const shots = [{ at: 0, kind: 'wide', on: [540, 960] }, { at: 2, kind: 'close', on: [540, 960] }];
  const draw = (_s: any, local: number, i: number) => [i === 0 ? '<rect data-t="A" width="9" height="9"/>' : local > 0.2 ? '<rect data-t="B" width="9" height="9"/>' : ''];
  assert.doesNotMatch(String(S.shotFrame(2.1, shots, draw)), /data-t="A"/);
  assert.match(String(S.shotFrame(2.25, shots, draw)), /data-t="B"/);
});

test('explain: a connector draws only once both ends exist', async () => {
  const { D, X } = await kit();
  D.scope('vb-', 'paper');
  const reg = X.identity({ a: { icon: 'zap', color: 'teal', shape: 'disc', label: 'A' }, b: { icon: 'split', color: 'lilac', shape: 'tile', label: 'B' } });
  const half = reg.node('a', 300, 700, { appear: 1 });
  const growing = reg.node('b', 700, 900, { appear: 0.5 });
  const done = reg.node('b', 700, 900, { appear: 1 });
  assert.equal(X.connector(reg, null, half, growing), '', 'an end still appearing: no line yet');
  assert.notEqual(X.connector(reg, null, half, done), '');
  assert.notEqual(X.connector(reg, null, [300, 700], [700, 900]), '', 'raw points still draw');
});

test('glass: the phone keeps its bottom, clips to its screen, and a sent message leaves the input', async () => {
  const { D, G } = await kit();
  D.scope('vb-', 'paper');
  const svg = G.phone(116, 600, { messages: [{ text: 'Hi there' }] });
  assert.ok(!/<mask /.test(svg), 'no self-fade by default');
  assert.match(svg, /<clipPath /, 'content is clipped to the screen');
  const typing = G.messageField(100, 1000, 360, 70, { text: 'Hello', typed: 1, sent: 0 });
  const sent = G.messageField(100, 1000, 360, 70, { text: 'Hello', typed: 1, sent: 1 });
  assert.match(typing, /Hello/);
  assert.ok(!/>Hello</.test(sent) || /opacity="0(\.0+)?"/.test(sent), 'once sent, the text is gone from the field');
  assert.match(G.phone(116, 600, { input: { text: 'Hello', typed: 1 } }), /Hello/);
});

test('close: the ground ramps from the previous frame instead of popping', async () => {
  const { closeFrame }: any = await import('../explainers/world-kit/close.js');
  const f = closeFrame(undefined, { from: 'paper' });
  const at = (t: number) => String(typeof f.draw(t) === 'string' ? f.draw(t) : [].concat(f.draw(t)).join(''));
  const early = at(0.05);
  const late = at(1);
  assert.match(early, /data-role="ground-ramp"/, 'the paper ground is still there as the close opens');
  assert.ok(!/data-role="ground-ramp"/.test(late), 'the ramp is gone once done');
});

test('handoff: the exit pulls the sheet off over the next picture (no crossfade, no double draw)', async () => {
  const { handoffFrame }: any = await import('../explainers/world-kit/handoff.js');
  const world = {
    STATES: {},
    ROOM: () => ({ env: [], items: [] }),
    LENS: { a: () => ({ id: 'a', at: [0, 0, 0], svg: '<g data-who="a"><rect width="10" height="30"/></g>' }) },
    SIZES: { a: { w: 40, d: 30, h: 120 } },
  };
  const frame = handoffFrame('gather-slide', { world, duration: 3.2, term: 'x', parts: ['a'] });
  const ys = series((t) => {
    const m = /data-role="handoff-sheet" transform="translate\(0 (-?[\d.]+)\)"/.exec(String(frame.draw(t)));
    return m ? Number(m[1]) : NaN;
  }, 0, 3.2).filter((y) => !Number.isNaN(y));
  assert.ok(ys.length > 2, 'a sheet leaves the frame');
  assert.ok(ys.every((y, k) => k === 0 || y <= ys[k - 1]), 'the sheet only moves up');
  assert.ok(!/data-role="handoff-sheet"/.test(String(frame.draw(3.2))), 'the next picture stands alone at the end');
});
