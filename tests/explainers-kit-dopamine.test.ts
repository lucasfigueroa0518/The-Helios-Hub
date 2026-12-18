// The four kit-default "dopamine" upgrades (Lucas 2026-12-17): the camera lands before the cut and
// holds, a breath before the hit (anticipation held, hit times unmoved), the hit lands on a rendered
// frame, and a small camera punch on impacts (capped). Offline, no model.
import assert from 'node:assert/strict';
import test from 'node:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
async function kit(): Promise<Any> {
  await import('../explainers/world-kit/try.mjs'); // registers the CDN stub
  const D: Any = await import('../explainers/world-kit/draw.js');
  const M: Any = await import('../explainers/world-kit/motion.js');
  const SH: Any = await import('../explainers/world-kit/shots.js');
  const C: Any = await import('../explainers/world-kit/continuity.js');
  const O: Any = await import('../explainers/world-kit/objects.js');
  const SO: Any = await import('../explainers/world-kit/sound.mjs');
  const SY: Any = await import('../explainers/world-kit/sync.mjs');
  D.scope('t-', 'paper');
  return { ...M, ...C, ...SH, ...O, ...SO, ...SY };
}

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

test('the camera lands: a default move reaches its end pose by 0.8 of the shot and holds', async () => {
  const K = await kit();
  const { E, PUNCH, punchAt, punchTimes, shotCamera, shotLensAt, shotFrame, object, hopTo, poseAt, play, soundEvents, onFrame, FPS, syncTime } = K;
  assert.equal(typeof E.land, 'function');
  assert.ok(E.land(0.1) < 0.1, 'a gentle start');
  assert.ok(E.land(0.7) > 0.9, 'a long settle');
  const shot = { at: 0, kind: 'medium', camera: { pos: [0, -400, 160], target: [0, 0, 60], fov: 37 }, move: { kind: 'push', by: 60 } };
  const L = 3;
  const end = shotLensAt(shot, L, L);
  for (const local of [0.8 * L, 0.9 * L]) {
    const c = shotLensAt(shot, local, L);
    c.pos.forEach((v: number, i: number) => assert.ok(near(v, end.pos[i], 1e-6), `pos[${i}] held at ${local}s`));
  }
  const mid = shotLensAt(shot, 0.4 * L, L);
  assert.ok(Math.abs(mid.pos[1] - end.pos[1]) > 1, 'still moving mid-shot');
  // an explicit dur and curve stay as written
  const written = { ...shot, move: { kind: 'push', by: 60, dur: L, e: 'world' } };
  assert.ok(Math.abs(shotLensAt(written, 0.8 * L, L).pos[1] - shotLensAt(written, L, L).pos[1]) > 0.1);
  // a crop shot's push settles by 0.8 of the shot too
  const crop = { at: 0, kind: 'medium', on: [500, 900], push: 1.2 };
  assert.ok(near(shotCamera(crop, 0.8 * L, L).zoom, shotCamera(crop, L, L).zoom));
  assert.ok(shotCamera(crop, 0.4 * L, L).zoom < shotCamera(crop, L, L).zoom);
});

test('a breath before the hit: the hop crouch peaks by 0.12 and holds; launch and landing times unchanged', async () => {
  const K = await kit();
  const { E, PUNCH, punchAt, punchTimes, shotCamera, shotLensAt, shotFrame, object, hopTo, poseAt, play, soundEvents, onFrame, FPS, syncTime } = K;
  const box = object('server', [400, 1300]);
  const seg = hopTo(box, [700, 1300], { at: 1, dur: 1 });
  const ev = soundEvents([seg]);
  assert.deepEqual(ev.map((e: { t: number }) => e.t), [1.22, 1.78], 'whoosh at launch, impact at the landing');
  assert.equal(ev[1].kind, 'impact');
  const sq = (u: number) => poseAt(box, 1 + u, [seg]).sq;
  assert.ok(near(sq(0.12), sq(0.19), 1e-9), 'the crouch holds from 0.12 to 0.2');
  assert.ok(sq(0.06) < sq(0.12), 'it crouches first');
  assert.ok(near(poseAt(box, 1.2, [seg]).x, 400, 1e-6), 'still on the spot at launch');
  assert.ok(poseAt(box, 1.3, [seg]).lift > 0, 'airborne after launch');
  assert.ok(near(poseAt(box, 1.78, [seg]).x, 700, 1e-6), 'landed at 0.78');
});

test('the hit lands on the frame: event times snap to the first rendered frame at or after them', async () => {
  const K = await kit();
  const { E, PUNCH, punchAt, punchTimes, shotCamera, shotLensAt, shotFrame, object, hopTo, poseAt, play, soundEvents, onFrame, FPS, syncTime } = K;
  assert.equal(onFrame(1.0), 1.0);
  assert.equal(onFrame(1.01), 1.033);
  assert.equal(onFrame(2 / FPS), 0.067);
  // in reel time: a frame starting off the 30 fps grid still lands its hit on a rendered frame
  const local = onFrame(0.5, 3.01);
  assert.ok(near((3.01 + local) * FPS, Math.round((3.01 + local) * FPS), 0.02));
});

test('impacts snap only to move ends within 2 frames, never to a far ring-down end', async () => {
  const K = await kit();
  const { E, PUNCH, punchAt, punchTimes, shotCamera, shotLensAt, shotFrame, object, hopTo, poseAt, play, soundEvents, onFrame, FPS, syncTime } = K;
  const c = Array.from({ length: 6 * FPS + 1 }, (_, i) => {
    const t = i / FPS;
    return Math.round(t < 2 || t > 3 ? 0 : 200 * Math.sin(Math.PI * (t - 2)));
  });
  assert.equal(syncTime(c, { t: 2.5, kind: 'impact' }).moved, false, 'a landing written mid-move stays put');
  assert.ok(Math.abs(syncTime(c, { t: 3.04, kind: 'impact' }).t - 3) < 0.05, 'a near end still snaps');
});

test('the camera punch: up in a frame, settled in 0.2 s, no overshoot, capped', async () => {
  const K = await kit();
  const { E, PUNCH, punchAt, punchTimes, shotCamera, shotLensAt, shotFrame, object, hopTo, poseAt, play, soundEvents, onFrame, FPS, syncTime } = K;
  // at most one punch per 0.6 s; none in the first 2 frames after the cut
  assert.deepEqual(punchTimes([1.0, 1.3, 1.7, 2.5, 1.0], 0), [1.0, 1.7, 2.5]);
  assert.deepEqual(punchTimes([2.03, 2.4], 2), [2.4]);
  assert.deepEqual(punchTimes([0.5, 3.5], 1, 3), []);
  const times = [1.0];
  assert.equal(punchAt(1.0 - 1 / 30, times), 1, 'nothing a frame before');
  assert.ok(near(punchAt(1.0, times), 1 + PUNCH.amount), 'full on the land frame');
  let prev = punchAt(1.0, times);
  for (let f = 1; f <= 8; f++) {
    const v = punchAt(1.0 + f / 30, times);
    assert.ok(v <= prev + 1e-12 && v >= 1, 'falls with no overshoot');
    prev = v;
  }
  assert.equal(punchAt(1.0 + PUNCH.settle + 0.01, times), 1);
});

test('a shot punches on a landing drawn in it, and only there', async () => {
  const K = await kit();
  const { E, PUNCH, punchAt, punchTimes, shotCamera, shotLensAt, shotFrame, object, hopTo, poseAt, play, soundEvents, onFrame, FPS, syncTime } = K;
  const box = object('server', [400, 1300]);
  const seg = hopTo(box, [700, 1300], { at: 1, dur: 1 }); // lands at 1.78
  const shots = [{ at: 0, kind: 'wide' }];
  const scaleAt = (t: number) => Number(/scale\(([\d.]+)\)/.exec(shotFrame(t, shots, () => play(t, [seg])))?.[1]);
  const land = Math.ceil(1.78 * 30 - 1e-6) / 30;
  assert.ok(near(scaleAt(1.0), 1, 1e-4), 'no punch away from the hit');
  assert.ok(near(scaleAt(land), 1 + PUNCH.amount, 1e-4), 'punched on the land frame');
  assert.ok(scaleAt(land) <= 1.03 + 1e-4, 'never more than 3%');
  // a shot drawn with no objects has no hits to punch on
  assert.ok(near(Number(/scale\(([\d.]+)\)/.exec(shotFrame(land, shots, () => ''))?.[1]), 1, 1e-4));
});

test('the punch also lands on the frame\'s sound hits: mount wires them in, sound.mjs names the kinds', async () => {
  const { frameHtml } = await import('../explainers/world-kit/mount.mjs');
  const html = frameHtml('04-analogy', 9, 'paper');
  assert.ok(html.includes("import('./assets/sfx/hits.js')") && html.includes('.catch(() => [])'), 'hits load, and a missing file means no punch');
  assert.ok(/setEventHits\(SCORE \? \[\] : HITS\);[^\n]*\n\s*world\.innerHTML/.test(html), 'set before every draw (the energy layer owns the punches where it runs)');
  const { HIT_KINDS } = await import('../explainers/world-kit/sound.mjs');
  assert.deepEqual(HIT_KINDS, ['impact', 'pop', 'sting']);
  const { setEventHits, eventHits, punchTimes } = await import('../explainers/world-kit/continuity.js');
  setEventHits([1.2, 1.5, 2.4, Number.NaN]);
  assert.deepEqual(punchTimes(eventHits(), 0, 5), [1.2, 2.4], 'one punch per 0.6 s');
  setEventHits([]);
});
