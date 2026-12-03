/**
 * Visual soundness build, owner D (2026-12-01, visual audit class 6 and the ref() bug): the layers code
 * owns respect frame cuts and the picture beneath them. Caption pages and the scrim's fades stay inside
 * their frame; the scrim's tone is the measured brightness under the band; the hand-off card never
 * crosses the caption band; `url(${ref()})` can no longer double. Offline: pure functions, the skin's
 * script in a fake DOM, synthetic pictures.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any = null;
async function kit(): Promise<any> {
  if (M) return M;
  await import('../explainers/world-kit/try.mjs').catch(() => null); // the CDN stub hooks
  M = {
    draw: await import('../explainers/world-kit/draw.js'),
    mount: await import('../explainers/world-kit/mount.mjs'),
    frames: await import('../explainers/world-kit/frames.mjs'),
    scrim: await import('../explainers/world-kit/caption-scrim.mjs'),
    handoff: await import('../explainers/world-kit/handoff.js'),
    bank: await import('../explainers/world-kit/handoff-bank.js'),
  };
  return M;
}
const SKIN_FILE = path.join(process.cwd(), 'explainers', 'frame-presets', 'helios', 'caption-skin.html');
const SKIN = fs.readFileSync(SKIN_FILE, 'utf8');

// ── ref() never doubles ────────────────────────────────────────────────────────────────────────
test('ref() returns url(#…) and a ref wrapped again in url(…) is repaired by el() and g()', async () => {
  const { draw } = await kit();
  draw.scope('f02-', 'paper');
  assert.equal(draw.ref('slot'), 'url(#f02-slot)');
  // the audited call (hallucination 02-define.js:75): the clip was silently off
  assert.equal(draw.g({ 'clip-path': `url(${draw.ref('slot')})` }, 'x'), '<g clip-path="url(#f02-slot)">x</g>');
  assert.equal(draw.el('rect', { fill: `url( ${draw.ref('a')} )` }), '<rect fill="url(#f02-a)"></rect>');
  assert.equal(draw.el('rect', { fill: draw.ref('a') }), '<rect fill="url(#f02-a)"></rect>', 'a plain ref is unchanged');
  assert.equal(draw.el('rect', { width: 4 }), '<rect width="4"></rect>');
});

test('mount repairs a hand-written url(url(#…)) before it scopes ids', async () => {
  const { mount } = await kit();
  const line = String(mount.frameHtml('02-x', 3)).split('\n').find((l) => l.includes('const ns ='))!;
  const ns = vm.runInNewContext(line.trim().replace(/^const ns = /, '').replace(/;$/, ''));
  assert.equal(ns('<g id="a" clip-path="url(url(#a))" fill="url(#b)"/>'), '<g id="f02_x-a" clip-path="url(#f02_x-a)" fill="url(#f02_x-b)"/>');
});

// ── Frame cuts reach the skin ──────────────────────────────────────────────────────────────────
test('frameCuts lists every frame end; mount fills the skin\'s CUTS hole', async () => {
  const { mount, frames } = await kit();
  const f = (number: number, duration: number) => ({ number, duration, fields: {} });
  assert.deepEqual(mount.frameCuts([f(1, 0), f(2, 4.7641), f(3, 2.59), f(8, 4.1)] as never), [4.764, 7.354, 11.454]);
  assert.match(SKIN, /^\s*var CUTS = \[\];$/m);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vis-d-'));
  fs.copyFileSync(path.join(process.cwd(), 'explainers', 'lint', 'fixtures', 'good', 'STORYBOARD.md'), path.join(root, 'STORYBOARD.md'));
  fs.mkdirSync(path.join(root, '.hyperframes'));
  fs.copyFileSync(SKIN_FILE, path.join(root, '.hyperframes', 'caption-skin.html'));
  mount.fillCaptionGrounds(root);
  const cuts = mount.frameCuts(frames.projectFrames(root));
  assert.ok(cuts.length >= 2);
  const filled = fs.readFileSync(path.join(root, '.hyperframes', 'caption-skin.html'), 'utf8');
  assert.match(filled, new RegExp(`^\\s*var CUTS = ${JSON.stringify(cuts).replace(/[[\].]/g, '\\$&')};$`, 'm'));
});

// ── The skin, run in a fake DOM ────────────────────────────────────────────────────────────────
type Ev = { id: string; v: any; at: number; d: number };
function runSkin({ groups, duration, cuts = [], scrim = [], dark = [] }: { groups: unknown[]; duration: number; cuts?: number[]; scrim?: unknown[]; dark?: unknown[] }) {
  const script = SKIN.split('<script>')[1].split('</script>')[0];
  const events: Ev[] = [];
  const tl: any = {
    set: (el: any, v: any, at: number) => (events.push({ id: el.id, v, at, d: 0 }), tl),
    to: () => tl,
    fromTo: (el: any, _a: any, b: any, at: number) => (events.push({ id: el.id, v: b, at, d: b.duration }), tl),
  };
  const node = () => ({ id: '', className: '', textContent: '', children: [] as unknown[], appendChild() {} });
  const els = new Map<string, any>();
  const document = {
    getElementById: (id: string) => els.get(id) ?? (els.set(id, { ...node(), id }), els.get(id)),
    createElement: () => new Proxy(node(), { set: (o: any, k: string, v) => { o[k] = v; if (k === 'id') els.set(v, o); return true; } }),
  };
  const src = script
    .replace('var GROUPS = [];', `var GROUPS = ${JSON.stringify(groups)};`)
    .replace('var DURATION = 0;', `var DURATION = ${duration};`)
    .replace('var DARK = [];', `var DARK = ${JSON.stringify(dark)};`)
    .replace('var SCRIM = [];', `var SCRIM = ${JSON.stringify(scrim)};`)
    .replace('var CUTS = [];', `var CUTS = ${JSON.stringify(cuts)};`);
  vm.runInNewContext(src, { document, gsap: { timeline: () => tl }, window: {}, Array, Number, String, Math, isFinite });
  return events;
}
const pageSpans = (events: Ev[]) => {
  const out: Record<string, [number, number]> = {};
  for (const e of events) {
    if (!/^caption-group-/.test(e.id)) continue;
    out[e.id] ??= [NaN, NaN];
    out[e.id][e.v.opacity ? 0 : 1] = e.at;
  }
  return Object.values(out);
};

test('a frame\'s last caption page ends on its cut: it never holds over the next frame or the close', () => {
  // frame 7's last word ends 0.2 s before the close (context window V24: held 1 s over the logo)
  const groups = [
    { frame: 7, words: [{ text: 'put', start: 44.6, end: 44.9 }, { text: 'it', start: 45, end: 45.1 }, { text: 'back.', start: 45.6, end: 46.221 }] },
    { frame: 8, words: [{ text: 'keep', start: 47.6, end: 47.9 }, { text: 'learning.', start: 48, end: 48.5 }] },
  ];
  const clamped = pageSpans(runSkin({ groups, duration: 51.412, cuts: [38.297, 46.421, 51.412] }));
  assert.equal(clamped[0][1], 46.421, 'ends on the cut into the close');
  assert.ok(Math.abs(clamped[1][1] - 49.7) < 1e-6, 'the close holds as before, inside its own frame');
  // without cuts (an old project): the hold is unchanged
  assert.ok(Math.abs(pageSpans(runSkin({ groups, duration: 51.412 }))[0][1] - 47.421) < 1e-6);
  // a voice running past the cut keeps its words up to their end, never longer
  const late = [{ frame: 7, words: [{ text: 'late.', start: 46, end: 46.6 }] }];
  assert.equal(pageSpans(runSkin({ groups: late, duration: 51.412, cuts: [46.421, 51.412] }))[0][1], 46.6);
});

test('the scrim switches on a cut and fades only inside its own frame', () => {
  const groups = [{ frame: 4, words: [{ text: 'hi', start: 8, end: 8.3 }] }];
  const cuts = [4.764, 7.354, 18.847, 28.645, 40.614];
  // inference: [7.354, 13.69] starts on frame 4's cut; [22.361, 28.645] ends on frame 6's (dark) cut;
  // [40.614, 40.75] ends 0.14 s into frame 7 with a cut-free ramp after it
  const ev = runSkin({ groups, duration: 54.775, cuts, scrim: [[7.354, 13.69], [22.361, 28.645], [40.614, 44.805]] }).filter((e) => e.id === 'caption-scrim');
  for (const e of ev) {
    const end = e.at + e.d;
    assert.ok(!cuts.some((c) => c > e.at + 1e-6 && c < end - 1e-6), `fade ${e.at}+${e.d} crosses a cut`);
  }
  assert.deepEqual(ev.filter((e) => e.d === 0).map((e) => [e.at, e.v.opacity]), [[7.354, 1], [28.645, 0], [40.614, 1]], 'on and off on the cuts');
  assert.ok(ev.some((e) => e.at === 13.69 && e.d === 0.25), 'a mid-frame edge still fades');
  // the ink switches with it: on the cut at a cut, halfway up the fade elsewhere
  const stage = runSkin({ groups, duration: 54.775, cuts, scrim: [[7.354, 13.69]] }).filter((e) => e.id === 'caption-stage');
  const at = (t: number) => [...stage].reverse().find((e) => e.at <= t + 1e-9)!.v.className;
  assert.doesNotMatch(at(7.3), /on-scrim/);
  assert.match(at(7.354), /on-scrim/);
  assert.match(at(13.8), /on-scrim/);
  assert.doesNotMatch(at(13.82), /on-scrim/);
});

test('a dark-tone window draws the dark gradient with paper words; the skin has both layers', () => {
  assert.match(SKIN, /<div id="caption-scrim-dark" class="caption-scrim is-dark"><\/div>/);
  assert.match(SKIN, /\.caption-scrim\.is-dark \{\s*background: linear-gradient\(to bottom, rgba\(23, 23, 23/);
  assert.match(SKIN, /\.caption-stage\.on-scrim-dark \.caption-line \{\s*color: #fbfaf6;/);
  assert.ok(SKIN.indexOf('.caption-stage.on-scrim-dark') > SKIN.indexOf('.caption-stage.on-scrim .'), 'paper words win on the dark gradient');
  const groups = [{ frame: 4, words: [{ text: 'hi', start: 13, end: 13.3 }] }];
  const ev = runSkin({ groups, duration: 20, cuts: [7.354, 19.281], scrim: [[12.723, 19.281, 'dark']] });
  assert.ok(ev.some((e) => e.id === 'caption-scrim-dark' && e.v.opacity === 1), 'the dark layer fades in');
  assert.ok(!ev.some((e) => e.id === 'caption-scrim' && e.v.opacity === 1), 'never the white one');
  const cls = ev.filter((e) => e.id === 'caption-stage').map((e) => e.v.className).join('|');
  assert.match(cls, /on-scrim-dark/);
  assert.doesNotMatch(cls.replace(/on-scrim-dark/g, ''), /on-scrim/);
});

// ── caption-scrim.mjs: the same clamp, measured tone, no pulsing ───────────────────────────────
test('caption-scrim pages end on the frame cut like the skin', async () => {
  const { scrim } = await kit();
  const words = [{ text: 'back.', start: 45.6, end: 46.221, frame: 7 }, { text: 'keep', start: 47.6, end: 47.9, frame: 8 }];
  assert.equal(scrim.captionPages(words, [46.421, 51.412])[0].end, 46.421);
  assert.equal(scrim.captionPages(words)[0].end, 47.421, 'no cuts: the old hold');
});

test('windows a mid-frame gap apart join (no pulsing); tones merge apart and never overlap', async () => {
  const { scrim } = await kit();
  // inference: [7.354, 13.69] and [15.207, 20.814] pulsed off for 1.5 s inside frame 4
  assert.ok(scrim.MERGE_GAP > 1.52);
  assert.deepEqual(scrim.frameWindows([[0, 6.336], [7.853, 11.493]], 7.354, 11.493), [[7.354, 18.847]]);
  // a dark page between two light ones keeps the light windows apart
  assert.deepEqual(scrim.frameWindows([[0, 1], [2, 3]], 10, 8, [[11.1, 11.9]]), [[10, 11.2], [11.9, 13.1]]);
  assert.equal(scrim.frameWindows([[0, 1], [2, 3]], 10, 8).length, 1);
  const out: any[] = scrim.toneWindows([[10, 11.3], [12, 13]], [[11.1, 11.9]], []);
  for (let i = 1; i < out.length; i++) assert.ok(out[i][0] >= out[i - 1][1] - 1e-9, 'no two scrims at once');
  assert.deepEqual(out, [[10, 11.3], [11.3, 11.9, 'dark'], [12, 13]]);
});

test('the measure reads the brightness under the words: a dusk room is dark, paper is light', async () => {
  const { scrim } = await kit();
  assert.ok(scrim.TONE_LUM > 0.17 && scrim.TONE_LUM < 0.21);
  const C = scrim.ZONE_CLIP;
  const still = (rgb: number[]) => {
    const data = new Uint8Array(C.width * C.height * 4);
    for (let i = 0; i < C.width * C.height; i++) data.set([...rgb, 255], i * 4);
    return data;
  };
  const m = (rgb: number[]) => scrim.zoneMeasure(still(rgb), C.width, C.height, 1, [[80, 276, 760, 386]], C, scrim.PAPER_INK, scrim.CLASH_CONTRAST, scrim.EDGE_DIFF, scrim.CROSS_SHARE, 2, scrim.TONE_LUM);
  const dusk = m([46, 52, 74]);
  assert.ok(scrim.clashes(dusk), 'ink words clash with a dusk room declared `room`');
  assert.equal(dusk.dark, 1);
  assert.ok(scrim.isDarkTone([dusk.dark]), 'so it gets the dark gradient, never a white fog');
  const paper = m([240, 234, 222]);
  assert.equal(paper.dark, 0);
  assert.ok(!scrim.isDarkTone([paper.dark]));
  assert.ok(!scrim.isDarkTone([]));
});

// ── The hand-off card never crosses the caption band ───────────────────────────────────────────
const stubWorld = (cast = false) => ({
  STATES: {},
  ROOM: () => ({ env: [], items: [] }),
  LENS: {
    a: () => ({ id: 'a', at: [0, 0, 0], svg: '<g data-who="a"><rect width="10" height="30"/></g>' }),
    b: () => ({ id: 'b', at: [40, 0, 0], svg: '<g data-who="b"><rect width="10" height="30"/></g>' }),
  },
  SIZES: { a: { w: 40, d: 30, h: 120 }, b: { w: 40, d: 30, h: 120 } },
  ...(cast ? { CAST: { hero: { body: 'orange', view: 'back' } } } : {}),
});

test('the hand-off exit masks everything riding on the sheet out of the caption band', async () => {
  const { handoff, bank, scrim } = await kit();
  assert.equal(handoff.CAPTION_FLOOR, scrim.BAND.y + scrim.BAND.height, 'one band');
  const { HIT, settle } = bank.handoffTiming(3.2);
  for (const key of bank.HANDOFF_KEYS) {
    const frame = handoff.handoffFrame(key, { world: stubWorld(true), duration: 3.2, term: 'context window', parts: ['a', 'b'], hero: { id: 'hero', kind: 'critter' } });
    for (let t = HIT + 0.02; t < settle; t += 1 / 30) {
      const svg = String(frame.draw(t));
      const sheet = /data-role="handoff-sheet" transform="translate\(0 (-?[\d.]+)\)"/.exec(svg);
      if (!sheet) continue;
      const y = Number(sheet[1]);
      const inSheet = svg.slice(sheet.index);
      const masked = /data-role="handoff-below-band" mask="url\(#([^)]+)\)"/.exec(inSheet);
      assert.ok(masked, `${key} ${t.toFixed(2)}: what rides on the sheet is masked`);
      assert.ok(inSheet.indexOf('data-role="title"') > masked!.index, `${key}: the card is inside the mask`);
      const grad = /<linearGradient id="[^"]*hbandfade" gradientUnits="userSpaceOnUse" x1="0" y1="(-?[\d.]+)" x2="0" y2="(-?[\d.]+)"/.exec(inSheet);
      assert.ok(grad, `${key}: the band fade`);
      // on screen, the mask is clear (black) down to the band's floor
      assert.ok(Math.abs(Number(grad![1]) + y - handoff.CAPTION_FLOOR) < 0.2, `${key}: transparent down to the floor`);
      assert.ok(Number(grad![2]) > Number(grad![1]));
    }
  }
});

test('gather-slide parts settle outside the card, inside the frame and under the band; the peek is from the front', async () => {
  const { handoff, bank } = await kit();
  const { HIT } = bank.handoffTiming(3.2);
  const frame = handoff.handoffFrame('gather-slide', { world: { ...stubWorld(), LENS: { ...stubWorld().LENS, c: () => ({ id: 'c', at: [80, 0, 0], svg: '<g data-who="c"><rect width="10" height="30"/></g>' }) }, SIZES: { ...stubWorld().SIZES, c: { w: 40, d: 30, h: 120 } } }, duration: 3.2, term: 'x', parts: ['a', 'b', 'c'] });
  const svg = String(frame.draw(HIT - 0.01));
  const feet = [...svg.matchAll(/transform="translate\((-?[\d.]+) (-?[\d.]+)\) rotate\(-?[\d.]+\) scale/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(feet.length, 3);
  const card = handoff.HANDOFF_CARD;
  for (const [x, y] of feet) {
    assert.ok(x > 100 && x < 980, `part foot x ${x} inside the frame`);
    assert.ok(y - 170 > card.cy + card.h / 2, `part at y ${y} sits under the card, not behind it`);
    assert.ok(y - 170 > handoff.CAPTION_FLOOR);
  }
  const peek = handoff.handoffFrame('peek-critter', { world: stubWorld(true), duration: 3.2, term: 'x', hero: { id: 'hero', kind: 'critter' } });
  const up = String(peek.draw(HIT - 0.05));
  assert.match(up, /data-who="hero"/);
  assert.doesNotMatch(up, /data-view="back"/, 'never a faceless back view');
});
