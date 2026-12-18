// Scene hooks: how a picture fills a slot (kit/hooks/scenes/fit.js, 2026-12-18). Pure; no model.
import assert from 'node:assert/strict';
import test from 'node:test';

import { assignSlots, fitRecipe, mainFace } from '@/explainers/reel-ai-drama/kit/hooks/scenes/fit.js';

const face = (x: number, y: number, w: number, h: number, name?: string) => ({ x, y, w, h, trusted: true, name });
const portrait = { kind: 'person_photo', width: 1200, height: 1600, regions: { faces: [face(0.4, 0.2, 0.2, 0.15, 'Ada Byron')], sharp_width_px: 1200, brightness: 0.5 } };
const inside = (r: { crop: { x: number; y: number; w: number; h: number } }) => r.crop.x >= -1e-9 && r.crop.y >= -1e-9 && r.crop.x + r.crop.w <= 1 + 1e-9 && r.crop.y + r.crop.h <= 1 + 1e-9;

test('a face photo is cropped on the face, tighter in a small slot than a big one', () => {
  const small = fitRecipe(portrait, { w: 300, h: 220 });
  const big = fitRecipe(portrait, { w: 1000, h: 1300 });
  assert.equal(small.mode, 'cover');
  assert.ok(inside(small) && inside(big));
  assert.ok(small.crop.h < big.crop.h, 'the small slot zooms in closer');
  const cx = small.crop.x + small.crop.w / 2;
  assert.ok(Math.abs(cx - 0.5) < 0.05, 'the face stays centred');
});

test('zoom never passes the picture’s sharpness', () => {
  const soft = { ...portrait, width: 400, height: 520, regions: { ...portrait.regions, sharp_width_px: 400 } };
  const r = fitRecipe(soft, { w: 700, h: 500 });
  assert.ok(r.mode !== 'cover' || r.crop.w * 400 >= 700 * 0.55 - 1);
});

test('the named face wins in a group photo too wide to keep together', () => {
  const m = { kind: 'event_photo', width: 3000, height: 1000, regions: { faces: [face(0.05, 0.3, 0.06, 0.18, 'A'), face(0.85, 0.3, 0.08, 0.2, 'Grace Hopper')], sharp_width_px: 3000 } };
  assert.equal(mainFace(m, 'Hopper')?.name, 'Grace Hopper');
  const r = fitRecipe(m, { w: 400, h: 500, person: 'Grace Hopper' });
  assert.ok(r.crop.x + r.crop.w > 0.85, 'the crop holds the named face');
});

test('a panorama with no faces in a portrait slot is shown whole over its blur', () => {
  const r = fitRecipe({ kind: 'place_photo', width: 4000, height: 1000, regions: { sharp_width_px: 4000 } }, { w: 600, h: 900 });
  assert.equal(r.mode, 'blurfill');
  assert.equal(r.ground, 'blur');
});

test('a logo is whole, never graded, sized by its shape, on a ground it reads on', () => {
  const wide = fitRecipe({ kind: 'logo', width: 1000, height: 200, regions: { brightness: 0.2, shape: { cells: '0110' } } }, { w: 600, h: 400 });
  const square = fitRecipe({ kind: 'logo', width: 500, height: 500, regions: { brightness: 0.9, shape: { cells: '0110' } } }, { w: 600, h: 400 });
  assert.equal(wide.filter, 'none');
  assert.deepEqual(wide.crop, { x: 0, y: 0, w: 1, h: 1 });
  assert.ok(wide.dest.w > square.dest.w);
  assert.equal(wide.ground, '#f4f1ea');
  assert.equal(square.ground, '#0b0b0b');
});

test('a bright photo is dimmed for a dark room and a dark one lifted for a bright room', () => {
  const bright = fitRecipe({ ...portrait, regions: { ...portrait.regions, brightness: 0.85 } }, { w: 400, h: 400, light: 0.1 });
  const dark = fitRecipe({ ...portrait, regions: { ...portrait.regions, brightness: 0.15 } }, { w: 400, h: 400, light: 0.9 });
  assert.match(bright.filter, /brightness\(0\.[67]/);
  assert.match(dark.filter, /brightness\(1\.[23]/);
});

test('interchangeable slots go to the pictures whose shapes suit them', () => {
  const wide = { kind: 'event_photo', width: 1600, height: 900, regions: {} };
  const tall = { kind: 'person_photo', width: 900, height: 1600, regions: { faces: [face(0.3, 0.2, 0.3, 0.2)] } };
  const idx = assignSlots([wide, tall], [{ w: 300, h: 600 }, { w: 640, h: 360 }]);
  assert.deepEqual(idx, [1, 0]);
});

test('a text-heavy picture keeps its sides; a file whose shape differs ignores the inventory faces', () => {
  const doc = fitRecipe({ kind: 'event_photo', flags: ['text_heavy'], width: 2000, height: 800, regions: { sharp_width_px: 2000 } }, { w: 500, h: 800 });
  assert.equal(doc.crop.w, 1);
  const cut = fitRecipe({ ...portrait, flags: ['cutout_made'] }, { w: 400, h: 400, img: { w: 1600, h: 900 } });
  assert.match(cut.why, /focus/);
});
