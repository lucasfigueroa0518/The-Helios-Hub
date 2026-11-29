/**
 * Visual kit wave, owner C (2026-11-29, render review 3 classes 5 and 6): the caption scrim reads
 * where the words sit and anything drawn under or across them; the skin's ink follows the gradient;
 * split() owns a split screen's geometry and scene-fit fits a pane's shots to the pane; heroes stay
 * out of the caption band; bounds.mjs flags cut, overlapping and crowded items; build.ts finds 1–3
 * frame transients. Offline: pure functions on synthetic pictures and boxes.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any = null;
async function kit(): Promise<any> {
  if (M) return M;
  await import('../explainers/world-kit/try.mjs').catch(() => null); // the CDN stub hooks
  M = {
    scrim: await import('../explainers/world-kit/caption-scrim.mjs'),
    layout: await import('../explainers/world-kit/layout.js'),
    fit: await import('../explainers/world-kit/scene-fit.js'),
    bounds: await import('../explainers/world-kit/bounds.mjs'),
    draw: await import('../explainers/world-kit/draw.js'),
    build: await import('../lib/explainers/render/build'),
  };
  return M;
}
const SKIN = fs.readFileSync(path.join(process.cwd(), 'explainers', 'frame-presets', 'helios', 'caption-skin.html'), 'utf8');

// ── Caption scrim ────────────────────────────────────────────────────────────────────────────
test('the scrim pages captions exactly as the skin does (constants and metrics in step)', async () => {
  const { scrim } = await kit();
  const num = (name: string) => Number(new RegExp(`var ${name} = ([\\d.]+);`).exec(SKIN)?.[1]);
  assert.equal(num('MAX_WORDS'), scrim.PAGING.MAX_WORDS);
  assert.equal(num('MAX_CHARS'), scrim.PAGING.MAX_CHARS);
  assert.equal(num('HOLD_AFTER'), scrim.PAGING.HOLD_AFTER);
  assert.equal(num('MAX_LINES'), scrim.PAGING.MAX_LINES);
  assert.equal(num('FONT_PX'), scrim.PAGING.FONT_PX);
  assert.match(SKIN, /line-height: 1\.05;/);
  assert.deepEqual(JSON.parse(/var ADV = (\{.*?\});/.exec(SKIN)![1]), Object.fromEntries(Object.entries(scrim.ADV).map(([k, v]) => [k, v])));
});

test('caption pages break at a frame change and a sentence end, wrap in two lines, and sit in the band', async () => {
  const { scrim } = await kit();
  const w = (text: string, start: number, frame = 2) => ({ text, start, end: start + 0.3, frame });
  const pages = scrim.captionPages([w('an', 0), w('api', 0.4), w('key.', 0.8), w('it', 1.2), w('unlocks', 1.6), w('data', 2.0, 4)]);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].end, 1.2, 'a page stays until the next starts');
  assert.equal(pages[2].frame, 4);
  const long = scrim.captionPages(['extraordinarily', 'complicated', 'requests', 'everywhere'].map((t, i) => w(t, i * 0.3)));
  assert.ok(long.every((p: any) => p.boxes.length <= 2));
  for (const p of [...pages, ...long]) for (const b of p.boxes) assert.ok(b[0] >= 96 && b[2] <= 940 && b[1] >= 292 && b[3] <= 292 + 250);
  assert.equal(scrim.pageAt(pages, 1.3), pages[1]);
  assert.equal(scrim.pageAt(pages, 99), null);
});

/** A synthetic ZONE_CLIP still: paper, with `paint(x, y)` returning a colour or null (screen px). */
function still(scrim: any, paint: (x: number, y: number) => number[] | null) {
  const C = scrim.ZONE_CLIP;
  const data = new Uint8Array(C.width * C.height * 4);
  for (let y = 0; y < C.height; y++) {
    for (let x = 0; x < C.width; x++) {
      const c = paint(C.x + x, C.y + y) ?? [240, 234, 222];
      data.set([c[0], c[1], c[2], 255], (y * C.width + x) * 4);
    }
  }
  return data;
}
async function measure(paint: (x: number, y: number) => number[] | null, rects = [[80, 276, 760, 386]]) {
  const { scrim } = await kit();
  const C = scrim.ZONE_CLIP;
  return scrim.zoneMeasure(still(scrim, paint), C.width, C.height, 1, rects, C, scrim.PAPER_INK, scrim.CLASH_CONTRAST, scrim.EDGE_DIFF, scrim.CROSS_SHARE, 2);
}

test('the scrim: plain ground and a soft light pass; a thin cord through the words, a sign or a dark prop clash', async () => {
  const { scrim } = await kit();
  assert.equal(scrim.clashes(await measure(() => null)), false, 'plain paper');
  assert.equal(scrim.clashes(await measure((x) => [240 - x / 30, 234 - x / 30, 222 - x / 40])), false, 'a soft gradient of light');
  const cord = await measure((x) => (x >= 400 && x < 404 ? [20, 20, 20] : null));
  assert.equal(cord.cross, true, 'a 4 px cord crossing the line of words');
  assert.ok(cord.edge < scrim.EDGE_SHARE, 'too thin for the edge share alone');
  assert.equal(scrim.clashes(cord), true);
  // a mid-tone sign (fine contrast with the ink) whose edges run under the words
  const sign = await measure((x, y) => (x >= 200 && x < 420 && y >= 300 && y < 360 ? [104, 132, 176] : null));
  assert.equal(scrim.clashes(sign), true);
  // a cord that misses the words entirely (right of the line's zone) does not count
  assert.equal(scrim.clashes(await measure((x) => (x >= 900 && x < 904 ? [20, 20, 20] : null))), false);
});

test('scrim windows cover the caption page that clashed, merge across frames, never across a quiet frame', async () => {
  const { scrim } = await kit();
  assert.deepEqual(scrim.frameWindows([[1, 2.5]], 10, 8), [[11, 12.5]]);
  assert.deepEqual(scrim.frameWindows([0.25], 0, 5), [[0, 1.2]], 'a lone moment still grows to MIN_WINDOW');
  assert.deepEqual(scrim.mergeWindows([[1, 3], [3.5, 5]]), [[1, 5]]);
  assert.deepEqual(scrim.mergeWindows([[1, 3], [3.5, 5]], [[3, 3.5]]), [[1, 3], [3.5, 5]]);
  const pages = [{ start: 0, end: 1 }, { start: 1, end: 1.2 }];
  assert.ok(scrim.captionSampleTimes(pages, 0, 3).includes(1.1), 'a short page is measured at its middle');
  assert.ok(scrim.captionSampleTimes(pages, 0, 3).every((t: number) => t < 1.2), 'no words, no sample');
});

test('the skin turns the ink with the gradient: halfway up its fade-in and halfway down its fade-out', () => {
  assert.match(SKIN, /var SCRIM_INK = SCRIM\.map\(function \(win\) \{ return \[Math\.max\(0, Number\(win\[0\]\) - SCRIM_RAMP \/ 2\), Number\(win\[1\]\) \+ SCRIM_RAMP \/ 2\]; \}\);/);
  assert.match(SKIN, /inside\(SCRIM_INK, t\) \? " on-scrim"/);
  assert.match(SKIN, /SCRIM_INK\.forEach\(function \(win\) \{ marks\.push/);
  assert.ok(SKIN.indexOf('var SCRIM_RAMP') < SKIN.indexOf('var SCRIM_INK'));
});

test('freehand strokes measured offline have their real width', async () => {
  const { draw } = await kit();
  const d: string = draw.freehand([[100, 100], [300, 100]], { size: 12 });
  const ys = [...d.matchAll(/(-?\d+\.\d) (-?\d+\.\d)/g)].map((m) => Number(m[2]));
  assert.ok(Math.max(...ys) - Math.min(...ys) >= 10, `stroke height ${Math.max(...ys) - Math.min(...ys)}`);
});

// ── Split screen ────────────────────────────────────────────────────────────────────────────
test('split(): two padded panes either side of the divider, inside the safe area; clip, camera, fit, place', async () => {
  const { layout } = await kit();
  const S = layout.split();
  assert.equal(S.at, 1085);
  assert.deepEqual(S.top.safe, { x0: 96, x1: 940, y0: 570, y1: 1085 - 4 - layout.PANE_PAD });
  assert.deepEqual(S.bottom.safe, { x0: 96, x1: 940, y0: 1085 + 4 + layout.PANE_PAD, y1: 1600 });
  const svg = S.clip('bottom', '<g data-frame-kind="entity" data-frame-who="k"></g>');
  assert.match(svg, /data-pane="bottom"/);
  assert.deepEqual(layout.paneSafeOf(svg, 'k'), S.bottom.safe);
  // a pane drawn by hand (an older frame): its clip rect, padded and kept in the safe area
  const raw = '<clipPath id="t"><rect x="0" y="0" width="1080" height="1081"></rect></clipPath><g clip-path="url(#t)"><g><g data-frame-who="op"></g></g></g><g data-frame-who="out"></g>';
  assert.deepEqual(layout.paneSafeOf(raw, 'op'), { x0: 96, y0: 570, x1: 940, y1: 1081 - layout.PANE_PAD });
  assert.equal(layout.paneSafeOf(raw, 'out'), null, 'outside the clipped group');
  assert.equal(S.camera('top', { pos: [0, 0, 0], target: [0, 1, 0] }).cy, 960 + (S.top.cy - 1085));
  const f = S.fit('bottom', [0, 0, 2000, 400]);
  assert.ok(f.scale < 1 && Math.abs(f.dx + 1000 * f.scale - S.bottom.cx) < 1e-6);
  const p = S.place('bottom', { x: 300, y: 1050, w: 100, h: 100 });
  assert.equal(p.y, S.bottom.safe.y0);
  const r = S.row('bottom', [{ w: 100 }, { w: 100 }]);
  assert.ok(r.fits && r.at[0].x >= S.bottom.safe.x0 && r.at[1].x + 100 <= S.bottom.safe.x1);
});

test('scene-fit: a subject is fitted to its pane; heroes are slid below the caption band within the subject\'s room', async () => {
  const { fit } = await kit();
  const pane = { x0: 96, y0: 570, x1: 940, y1: 1045 };
  const plan = fit.framePlan([[300, 900, 600, 1300]], 'medium', { centre: [518, 1085], safe: pane, contain: true });
  assert.ok(plan && plan.zoom === 1 && plan.dy < 0, 'slid up into the top pane');
  const rows = [[{ kind: 'critter', who: 'hero', box: [600, 380, 900, 1000] }, { kind: 'entity', who: 'sub', box: [200, 900, 400, 1200] }]];
  assert.equal(fit.heroIntrusion(rows[0], 'sub'), 570 - 380);
  assert.equal(fit.heroSlide(rows, 'sub'), 200, 'the face goes below the band (+margin)');
  const tight = [[{ kind: 'critter', who: 'hero', box: [600, 380, 900, 1000] }, { kind: 'entity', who: 'sub', box: [200, 900, 400, 1560] }]];
  assert.equal(fit.heroSlide(tight, 'sub'), 30, 'never past the subject\'s own room');
  const dressing = [[{ kind: 'entity', who: 'lamp', box: [600, 200, 700, 400] }, { kind: 'entity', who: 'sub', box: [200, 900, 400, 1200] }]];
  assert.equal(fit.heroSlide(dressing, 'sub'), 0, 'set dressing may sit under the captions');
  assert.equal(fit.heroSlide(dressing, 'sub', { cast: ['lamp'] }) > 0, true, 'a thing the shot casts is a hero');
});

// ── Bounds net ──────────────────────────────────────────────────────────────────────────────
test('bounds items: cut by the frame or a pane edge, overlapping, crowding; moving things judged only at a pane', async () => {
  const { bounds } = await kit();
  const pane = { rect: [0, 1089, 1080, 1920], pane: 'bottom' };
  const it = (kind: string, type: string, label: string, rect: number[], extra: any = {}) => ({ kind, type, label, rect, parent: -1, clip: null, visible: true, ...extra });
  const one = (items: any[]) => bounds.itemProblems([{ t: 1, items }], 0);
  assert.ok(one([it('object', 'object', 'server', [-100, 600, 150, 900])]).some((p: string) => /prop server is cut by the frame edge/.test(p)));
  assert.ok(one([it('object', 'object', 'card', [600, 1050, 800, 1250], { clip: pane })]).some((p: string) => /cut by the bottom pane's edge/.test(p)));
  assert.ok(one([it('ui', 'pill', 'x', [300, 1093, 500, 1150], { clip: pane })]).some((p: string) => /crowds the bottom pane's edge/.test(p)));
  // moving: frame edges are motion's, a pane's edge is a wall
  const moving = (dy: number) => [it('object', 'object', 'box', [300, 1050 + dy, 500, 1200 + dy], { clip: pane })];
  const sliding = (dx: number) => [it('object', 'object', 'box', [-50 + dx, 600, 150 + dx, 800])];
  const out = bounds.itemProblems([{ t: 0.8, items: moving(-20) }, { t: 1, items: moving(0) }, { t: 1.2, items: moving(20) }], 1);
  assert.ok(out.some((p: string) => /pane's edge/.test(p)));
  assert.deepEqual(bounds.itemProblems([{ t: 0.8, items: sliding(-20) }, { t: 1, items: sliding(0) }, { t: 1.2, items: sliding(20) }], 1), []);
  // overlaps: partial collides; one resting in the other, or drawn inside it, does not
  assert.ok(one([it('ui', 'chip', 'a', [100, 100, 300, 160]), it('ui', 'chip', 'b', [250, 120, 450, 180])]).some((p: string) => /overlap/.test(p)));
  assert.deepEqual(one([it('ui', 'card', 'a', [100, 100, 500, 400]), it('ui', 'chip', 'b', [150, 150, 300, 200])]), []);
  assert.deepEqual(one([it('ui', 'card', 'a', [100, 100, 500, 400]), it('ui', 'chip', 'b', [450, 150, 600, 200], { parent: 0 })]), []);
  assert.deepEqual(one([it('ui', 'chip', 'a', [100, 100, 300, 160]), it('ui', 'chip', 'b', [250, 120, 450, 180], { visible: false })]), [], 'hidden under another sheet');
  // one piece drawn as two groups (the same box) is one piece
  assert.deepEqual(one([it('ui', 'concept', '', [100, 100, 200, 200]), it('ui', 'tile', '', [102, 102, 198, 198])]), []);
  // spacing: an even row with one gap far under the rest
  const row = [0, 160, 320, 450].map((x, k) => it('ui', 'chip', `c${k}`, [100 + x, 900, 220 + x, 950]));
  assert.ok(one(row).some((p: string) => /c2" and chip "c3".*crowd/.test(p)));
  assert.deepEqual(one([0, 160, 320, 480].map((x, k) => it('ui', 'chip', `c${k}`, [100 + x, 900, 220 + x, 950]))), []);
});

// ── Transient net ───────────────────────────────────────────────────────────────────────────
test('findTransients: a 1–3 frame pop between matching neighbours; steady change and still frames are not', async () => {
  const { build } = await kit();
  const size = 100;
  const video = (frames: number[][]) => Uint8Array.from(frames.flat());
  const flat = (v: number) => Array(size).fill(v);
  const blip = video([flat(10), flat(10), flat(10), flat(200), flat(10), flat(10), flat(10)]);
  const hits = build.findTransients(blip, size);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].frame, 3);
  assert.equal(hits[0].len, 1);
  assert.equal(hits[0].t, 0.1);
  assert.equal(build.findTransients(video([flat(10), flat(10), flat(10), flat(10)]), size).length, 0);
  // a cut (A A B B) and a steady ramp are motion, not transients
  assert.equal(build.findTransients(video([flat(10), flat(10), flat(200), flat(200), flat(200)]), size).length, 0);
  assert.equal(build.findTransients(video([0, 40, 80, 120, 160, 200].map(flat)), size).length, 0);
  const two = build.findTransients(video([flat(10), flat(10), flat(200), flat(200), flat(10), flat(10)]), size);
  assert.equal(two.length, 1);
  assert.equal(two[0].len, 2);
  assert.deepEqual(build.transientNet('/nonexistent-project'), [], 'no video: nothing, never a throw');
});
