/** The layout's awareness through time, and logos that key and show clean. Offline: no model, no network. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as L from '../explainers/reel-ai-drama/kit/stage-layout.js';
import { inkIsOneColour, keyBackground, showsOnlyLogoAsset } from '../lib/reel-ai-drama/harvest/regions';

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

test('the camera never leaves a logo past its size: a key that would is eased back', () => {
  const logo = { id: 'lg', kind: 'logo', at: 0, until: Infinity, vis: WHOLE };
  const placed = new Map([['lg', { x: 390, y: 810, w: 300, h: 300 }]]);
  const keys = [{ t: 0, s: 1, tx: 0, ty: 0 }, { t: 2, s: 2.4, tx: -756, ty: -1440 }];
  const ctx = { prep: [logo], placed };
  assert.ok(L.poseFaults(keys[1], 2, ctx) > 0, 'the push oversizes it');
  const { eased } = L.guardKeys({ keys, ...ctx, duration: 4 });
  assert.ok(eased > 0);
  assert.ok(keys[1]!.s <= L.logoZoomLimit(logo, placed.get('lg')) + 1e-3, `eased to ${keys[1]!.s}`);
  assert.equal(L.poseFaults(L.poseAt(keys, 2), 2, ctx), 0);
});

test('the camera never leaves a head half in the frame, at any key, arrival or word', () => {
  const person = { id: 'p', kind: 'person', at: 0, until: Infinity, vis: WHOLE, keep: WHOLE, head: { x: 0.1, y: 0.05, w: 0.35, h: 0.3 } };
  const placed = new Map([['p', { x: 40, y: 700, w: 600, h: 1100 }]]);
  // Pushed in on the right side of the frame: the head on the left is cut by the frame's edge.
  const keys = [{ t: 0, s: 1, tx: 0, ty: 0 }, { t: 1.5, s: 1.8, tx: -280, ty: -900 }];
  const ctx = { prep: [person], placed };
  assert.ok(L.poseFaults(keys[1], 1.5, ctx) > 0);
  L.guardKeys({ keys, ...ctx, duration: 3 });
  for (const t of [0, 0.75, 1.5, 3]) assert.equal(L.poseFaults(L.poseAt(keys, t), t, ctx), 0, `whole at ${t}`);
});

test('a key the rest pose already shows the same way is left alone', () => {
  const logo = { id: 'lg', kind: 'logo', at: 0, until: Infinity, vis: WHOLE };
  const placed = new Map([['lg', { x: 440, y: 900, w: 200, h: 120 }]]);
  const keys = [{ t: 0, s: 1.1, tx: -54, ty: -96 }];
  assert.equal(L.guardKeys({ keys, prep: [logo], placed, duration: 3 }).eased, 0);
  assert.equal(keys[0]!.s, 1.1);
});

test('a logo is capped in length and in area, however few things share its frame', () => {
  const wide = { kind: 'logo', vis: WHOLE };
  assert.ok(L.logoZoomLimit(wide, { w: 400, h: 70 }) * 400 <= L.LOGO_SCREEN.long + 1e-6);
  const square = { kind: 'logo', vis: WHOLE };
  const s = L.logoZoomLimit(square, { w: 300, h: 300 });
  assert.ok(s * s * 300 * 300 <= L.LOGO_SCREEN.area + 1e-3);
});

test('a lone logo aimed at with no zoom stays whole and inside its size (OpenAI announce)', () => {
  const media = { id: 'V61', kind: 'logo', width: 960, height: 952, flags: ['logo'], regions: {} };
  const lay = L.solveTimeline({ pieces: [{ id: 'announce', media, at: 0 }], camera: { move: 'push', stops: [{ at: 0, aim: 'announce' }, { at: 1.5, aim: 'whole' }] }, duration: 3.3 });
  for (let t = 0; t < 3.3; t += 0.1) {
    const pose = L.poseAt(lay.camera.keys, t);
    for (const m of lay.moments) for (const p of m.pieces) {
      const b = L.applyPose(pose, p);
      assert.ok(b.x >= -1 && b.x + b.w <= 1081 && b.y >= -1 && b.y + b.h <= 1921, `whole at ${t.toFixed(1)}: ${JSON.stringify(b)}`);
      assert.ok(Math.max(b.w, b.h) <= L.LOGO_SCREEN.long + 2, `no giant at ${t.toFixed(1)}: ${Math.round(b.w)}x${Math.round(b.h)}`);
    }
  }
});

test('pages with words to read have a reading width; pictures and last resorts do not', () => {
  assert.equal(L.readWidth({ kind: 'card', treatment: 'headline' }), L.READ_WIDTH.headline);
  assert.equal(L.readWidth({ kind: 'card', words: ['a', 'b'] }), L.READ_WIDTH.sheet);
  assert.equal(L.readWidth({ kind: 'print' }), 0);
  assert.equal(L.readWidth({ kind: 'logo', treatment: 'headline' }), 0);
  assert.equal(L.readWidth({ kind: 'card', treatment: 'headline' }, { lastResort: true }), 0);
});

// ── Keying ───────────────────────────────────────────────────────────────────────────────────────────

/** A W×H RGBA picture: white, with `ink` painted where `at(x, y)` says. */
function picture(W: number, H: number, at: (x: number, y: number) => [number, number, number] | null): Uint8Array {
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = at(x, y) ?? [255, 255, 255];
      d.set([...c, 255], (y * W + x) * 4);
    }
  }
  return d;
}
const alpha = (d: Uint8Array, W: number, x: number, y: number) => d[(y * W + x) * 4 + 3];

test('keying opens the letters: the inside of each o is ground, not ink', () => {
  // Three black rings in a row, a small wordmark: "ooo".
  const W = 120, H = 40;
  const centres = [20, 60, 100];
  const d = picture(W, H, (x, y) => (centres.some((cx) => { const r = Math.hypot(x - cx, y - 20); return r >= 7 && r <= 11; }) ? [0, 0, 0] : null));
  const out = keyBackground(d, W, H);
  assert.ok(out);
  for (const cx of centres) assert.equal(alpha(out!, W, cx, 20), 0, `counter of the o at ${cx}`);
  assert.equal(alpha(out!, W, 20, 11), 255, 'the ring stays');
});

test('keying keeps a big shape drawn inside a solid mark (a white letter on a blue disc)', () => {
  const W = 60, H = 60;
  const d = picture(W, H, (x, y) => {
    if (Math.hypot(x - 30, y - 30) > 24) return null;
    return Math.abs(x - 30) <= 7 && Math.abs(y - 30) <= 9 ? null : [30, 90, 220];
  });
  const out = keyBackground(d, W, H);
  assert.ok(out);
  assert.equal(alpha(out!, W, 30, 30), 255, 'the letter stays');
  assert.equal(alpha(out!, W, 2, 2), 0, 'the ground goes');
});

test('a one-colour mark cropped tight to its edges still keys, all its enclosed ground with it', () => {
  // A black ring touching all four sides, crossed by two bars: four enclosed quarters, as a knot drawn in strokes.
  const W = 78, H = 78;
  const d = picture(W, H, (x, y) => {
    const r = Math.hypot(x - 39, y - 39);
    return (r >= 34 && r <= 39.5) || (r < 34 && ((x >= 37 && x <= 41) || (y >= 37 && y <= 41))) ? [0, 0, 0] : null;
  });
  assert.equal(inkIsOneColour(d, W, H, [255, 255, 255]), true);
  const out = keyBackground(d, W, H);
  assert.ok(out, 'keyed although its ink runs along the border');
  for (const [x, y] of [[25, 25], [53, 25], [25, 53], [53, 53]]) assert.equal(alpha(out!, W, x, y), 0);
  assert.equal(alpha(out!, W, 39, 20), 255);
});

test('many colours are not one ink', () => {
  const W = 60, H = 20;
  const d = picture(W, H, (x) => (x < 20 ? [220, 40, 40] : x < 40 ? [40, 200, 60] : [30, 60, 220]));
  assert.equal(inkIsOneColour(d, W, H, [255, 255, 255]), false);
});

test('a photo that shows only a logo is a logo; one with a person or a sign in it is not', () => {
  assert.equal(showsOnlyLogoAsset({ shows: 'The OpenAI blossom logo in black on a white background.', people: [] }), true);
  assert.equal(showsOnlyLogoAsset({ shows: 'A Tesla logo on a showroom sign.', people: [] }), false);
  assert.equal(showsOnlyLogoAsset({ shows: 'The Meta logo behind Mark Zuckerberg.', people: ['Mark Zuckerberg'] }), false);
  assert.equal(showsOnlyLogoAsset({ shows: 'The Google logo.', people: [] }, [{ x: 0, y: 0, w: 1, h: 1 }]), false);
});
