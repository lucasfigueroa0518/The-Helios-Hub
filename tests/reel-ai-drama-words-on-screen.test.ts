// Words a frame is about are always on screen (job 3ee08069, frame 06 "initial-control"). A recreated document (a quote, no
// picture) on a whiteboard was drawn at its own full-frame spot inside its piece's smaller box: the sheet landed below the
// frame, a lone underline floated on the empty board, and the recompile couldn't help. These pin the source fix (the sheet
// is drawn whole inside its box, the box has the sheet's shape, its marks land on its own words) and the net (a frame whose
// words still leave the screen ships held still, or unmarked). Offline: pure functions and JSDOM, no model, no browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

import { applyPose, poseAt, preparePiece, solveTimeline, STAGE, WHITEBOARD_BOUNDS } from '../explainers/reel-ai-drama/kit/stage-layout.js';
import { bracketPhrases, fitInBox, MARKABLE_MOST, PRINT_W, printSize } from '../explainers/reel-ai-drama/kit/treatment-geometry.js';
import { printed } from '../explainers/reel-ai-drama/kit/components/stage.js';
import { safeOptions } from '../explainers/reel-ai-drama/kit/components/compiled.js';
import * as nk from '../explainers/reel-ai-drama/kit/components/index.js';
import { safeFixes } from '../lib/reel-ai-drama/production/run';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Box = { x: number; y: number; w: number; h: number };

const QUOTE = 'I would unequivocally have initial control of the company, but this will change quickly.';
/** The marker sketch of the frame (M3): a made drawing, square, opaque ink on transparent paper. */
const sketch = { id: 'M3', kind: 'person_photo', file: 'm3.png', made: true, made_kind: 'expression', width: 1024, height: 1024, people: ['Elon Musk'], flags: ['made', 'transparent'], regions: { faces: [], visible: { x: 0.05, y: 0.016, w: 0.93, h: 0.98 } } };
/** Frame 06 as the compiler hands it to the stage: the drawing, the note, the quote; cues on the voice's words. */
const frame06 = (camera: Any = { move: 'drift', stops: [{ at: 0, aim: 'musk' }, { at: 2.373, aim: 'whole' }, { at: 4.236, aim: 'quote' }] }) => ({
  ground: 'whiteboard',
  style: 'cutouts',
  arrangement: 'solo',
  duration: 9,
  seed: 6002,
  pieces: [
    { id: 'musk', media: sketch, at: 0, until: 4.236, role: 'lead' },
    { id: 'ceo', note: 'CEO', note_role: 'body', at: 2.373, until: 4.236 },
    { id: 'quote', treatment: 'document', opts: { text: QUOTE, speaker: 'Elon Musk' }, at: 4.236 },
  ],
  marks: [
    { kind: 'highlight', on: 'quote', target: 'text:initial control', at: 5.2 },
    { kind: 'underline', on: 'quote', target: 'text:this will change quickly', at: 6.4 },
  ],
  camera,
});

const inside = (b: Box, f: Box, slack = 2) => b.x >= f.x - slack && b.y >= f.y - slack && b.x + b.w <= f.x + f.w + slack && b.y + b.h <= f.y + f.h + slack;
const FRAME = { x: 0, y: 0, w: STAGE.W, h: STAGE.H };
const BOARD = { x: WHITEBOARD_BOUNDS.x0, y: WHITEBOARD_BOUNDS.y0, w: WHITEBOARD_BOUNDS.x1 - WHITEBOARD_BOUNDS.x0, h: WHITEBOARD_BOUNDS.y1 - WHITEBOARD_BOUNDS.y0 };
/** Where a piece rests at time t: the last moment at or before t that has it. */
const restAt = (layout: Any, id: string, t: number): Box | null => {
  const ms = layout.moments.filter((m: Any) => m.t <= t + 1e-6 && m.pieces.some((p: Any) => p.id === id));
  const p = ms.at(-1)?.pieces.find((x: Any) => x.id === id);
  return p ? { x: p.x, y: p.y, w: p.w, h: p.h } : null;
};

test('a recreated printout: its size is estimated from its words, and it fits whole and centred in any box', () => {
  const s = printSize('statement', QUOTE);
  assert.equal(s.w, PRINT_W);
  // Measured in Chromium (frame 06): 860 × ~309 for this statement.
  assert.ok(s.h > 280 && s.h < 340, `estimated height ${s.h}`);
  assert.ok(printSize('statement', `${QUOTE} ${QUOTE} ${QUOTE}`).h > s.h + 80, 'more words, a taller sheet');
  assert.ok(printSize('post', 'Hi').h < s.h, 'a short post is a short sheet');
  for (const box of [{ w: 699, h: 538 }, { w: 400, h: 900 }, { w: 1000, h: 200 }, { w: 2000, h: 2000 }]) {
    const f = fitInBox(860, 309, box);
    assert.ok(f.x >= 0 && f.y >= 0 && f.x + 860 * f.k <= box.w + 1e-6 && f.y + 309 * f.k <= box.h + 1e-6, `fits ${JSON.stringify(box)}`);
    assert.ok(f.k <= 1.25, 'never blown up past 1.25×');
  }
});

test('the words a mark targets become spans a mark can find, once, whatever their case', () => {
  assert.equal(bracketPhrases(QUOTE, ['initial control', '"this will change quickly"']), 'I would unequivocally have [[initial control]] of the company, but [[this will change quickly]].');
  assert.equal(bracketPhrases('Initial Control matters', ['initial control']), '[[Initial Control]] matters');
  assert.equal(bracketPhrases(QUOTE, ['not in it']), QUOTE, 'absent words: the text is unchanged');
  assert.equal(bracketPhrases(QUOTE, ['x'.repeat(MARKABLE_MOST + 1)]), QUOTE, 'too long to hold one line: left as words');
  assert.equal(bracketPhrases('[[initial control]] and initial control', ['initial control']), '[[initial control]] and [[initial control]]', 'not inside a span already');
  // The stage hands a recreation its box and its marked words; a sheet with a picture is untouched.
  const sheet = { text: QUOTE, fit: 699, x: 0, y: 0 };
  assert.deepEqual(printed(sheet, { w: 699, h: 300 }, ['initial control']), { ...sheet, text: bracketPhrases(QUOTE, ['initial control']), box: { w: 699, h: 300 } });
  const pictured = { text: QUOTE, media: { file: 'p.png' } };
  assert.equal(printed(pictured, { w: 699, h: 300 }), pictured);
});

test('frame 06 on the whiteboard: the quote\'s box has the sheet\'s shape, and every piece with words is inside the board and the camera', () => {
  const quote = preparePiece({ id: 'quote', treatment: 'document', opts: { text: QUOTE, speaker: 'Elon Musk' }, at: 4.236 } as never) as Any;
  const est = printSize('statement', QUOTE);
  assert.ok(Math.abs(quote.aspect - est.w / est.h) < 0.05, `box aspect ${quote.aspect} is the sheet's ${est.w / est.h}`);
  for (const seed of [6002, 6003, 1, 2, 3, 77]) {
    const layout = solveTimeline({ ...frame06(), seed, bounds: WHITEBOARD_BOUNDS } as never) as Any;
    for (const [id, from, to] of [['ceo', 2.373, 4.236], ['quote', 4.236, 9]] as const) {
      for (let t = from + 0.6; t < to - 0.05; t += 0.2) {
        const box = restAt(layout, id, t);
        assert.ok(box, `${id} is placed at ${t.toFixed(1)}s (seed ${seed})`);
        assert.ok(inside(box!, BOARD), `${id} stays on the board (seed ${seed}): ${JSON.stringify(box)}`);
        const seen = applyPose(poseAt(layout.camera.keys, t), box!);
        assert.ok(inside(seen, FRAME), `${id} is inside the camera at ${t.toFixed(1)}s (seed ${seed}): ${JSON.stringify(seen)}`);
      }
    }
  }
});

const dom = () => {
  const win = new JSDOM('<!doctype html><html><body><div id="w" data-opening-not></div></body></html>').window as Any;
  nk.installKit(win.document, { fonts: 'f/', textures: 't/' });
  return win;
};

test('frame 06 drawn: the document sheet sits whole inside its piece\'s box, and its marks land on its own words', () => {
  const win = dom();
  const doc = win.document;
  // JSDOM has no layout: a printout measures as the browser measured frame 06's (860 × 309), everything else as its style says.
  const proto = win.HTMLElement.prototype;
  const px = (v: string) => parseFloat(v) || 0;
  Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: Any) { return this.classList.contains('nk-print') ? 860 : this.classList.contains('nk-m') ? 200 : px(this.style.width); } });
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: Any) { return this.classList.contains('nk-print') ? 309 : this.classList.contains('nk-m') ? 44 : px(this.style.height); } });
  const s = nk.stage(doc, frame06() as never) as Any;
  doc.getElementById('w').append(s.el);
  for (const t of [5, 6.5, 8.5]) s.render(t);
  const holder = s.el.querySelector('[data-piece="quote"]');
  const base = { w: px(holder.style.width), h: px(holder.style.height) };
  const fitter = holder.querySelector('[data-fit]');
  assert.ok(fitter, 'the recreation is drawn in its box');
  assert.equal(fitter.style.visibility, '', 'and shown once fitted');
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(fitter.style.transform);
  assert.ok(m, fitter.style.transform);
  const [x, y, k] = m!.slice(1).map(Number);
  assert.ok(inside({ x, y, w: 860 * k, h: 309 * k }, { x: 0, y: 0, ...base }, 1), `sheet ${x},${y} ×${k} inside its ${base.w}×${base.h} box`);
  const sheet = fitter.querySelector('.nk-print');
  assert.ok(sheet && !/top:\s*700px/.test(sheet.getAttribute('style')), 'never at the full-frame spot');
  // Both marks found their words: nothing skipped, each on a word span of the sheet.
  assert.deepEqual(s.manifest().marks.map((e: Any) => e.kind), ['highlight', 'underline'], 'neither mark was skipped');
  assert.ok(s.marks.every((r: Any) => r && !r.skipped), 'both marks were drawn');
  const spans = [...sheet.querySelectorAll('[data-mark]')].map((e: Any) => e.textContent);
  assert.deepEqual(spans, ['initial control', 'this will change quickly']);
  assert.ok([...sheet.querySelectorAll('[data-mark]')].every((e: Any) => e.hasAttribute('data-focus')), 'each span is a mark\'s target');
  assert.ok(s.report.notes.every((n: string) => !/treatment_failed/.test(n)), s.report.notes.join('; '));
  delete proto.offsetWidth;
  delete proto.offsetHeight;
});

test('the net: a frame whose words still leave the screen, or whose mark marks nothing, is made safe; no model', () => {
  const frames = [{ n: 5, id: '05-six-weeks-of-bargaining' }, { n: 6, id: '06-initial-control' }];
  const problems = [
    'screen: [off_frame] 06-initial-control: "StatementI would unequivocally have init" is mostly off the edge (4.6s–8.2s)',
    'bounds: 06-initial-control: [text_cut_off] "StatementI would unequivocally have init" is cut off by the frame edge (4.4s–8.2s)',
    'screen: [mark_on_nothing] 06-initial-control: "underline on Statement" marks nothing visible (5.4s–8.2s)',
    'screen: [empty_frame] 05-six-weeks-of-bargaining: almost nothing on screen (1.0s–1.6s)',
  ];
  assert.deepEqual(safeFixes(problems, frames), { 6: ['still', 'unmarked'] });
  assert.deepEqual(safeFixes(['screen: [low_contrast] 06-initial-control: "x"'], frames), {}, 'other findings are not the safe layout\'s');
  // The safe layout: the plan as it was, the camera held on the whole stage, the marks dropped.
  const options = { pieces: [{ id: 'q' }], marks: [{ kind: 'underline', on: 'q' }], camera: { move: 'drift', stops: [{ at: 4, aim: 'q' }] }, labels: [{ text: 'L' }] };
  assert.deepEqual(safeOptions(options, ['still', 'unmarked']), { ...options, camera: { move: 'hold', stops: [] }, marks: [] });
  assert.deepEqual(safeOptions(options, ['unmarked']).camera, options.camera, 'unmarked alone keeps the camera');
  assert.deepEqual(safeOptions(options, []), options);
  // Held still, frame 06's words are all inside the frame through their whole time on screen.
  const layout = solveTimeline({ ...safeOptions(frame06(), ['still']), bounds: WHITEBOARD_BOUNDS } as never) as Any;
  for (const [id, from, to] of [['ceo', 2.373, 4.236], ['quote', 4.236, 9]] as const) {
    for (let t = from + 0.6; t < to - 0.05; t += 0.2) {
      const box = restAt(layout, id, t)!;
      assert.ok(inside(applyPose(poseAt(layout.camera.keys, t), box), FRAME), `${id} at ${t.toFixed(1)}s`);
    }
  }
});
