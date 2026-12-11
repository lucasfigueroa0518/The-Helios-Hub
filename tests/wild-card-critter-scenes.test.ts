/**
 * Wild Card critter scenes: the scene-line grammar (places, several critters on one line, shape
 * and room for words) and the drawn scene (an opaque picture, every critter whole inside it, the
 * critter's ink lines on a light or mid ground). Offline: the world kit and a headless browser
 * only, no model calls.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import type { Browser } from 'playwright';

import {
  type Box,
  CRITTER_BODIES,
  critterBodyIn,
  DEFAULT_PLACE,
  drawCritterScene,
  type KitWords,
  kitWords,
  loadKit,
  loadSceneKit,
  planScene,
  readSceneLine,
  renderSceneSvg,
  SCENE_EXTERIORS,
  SCENE_SHAPES,
  type SceneDrawing,
  type SceneKit,
  WORDS_SHARE,
} from '@/lib/wild-card/generator/critters';
import { closeBrowser, openBrowser } from '@/lib/wild-card/generator/render';

let browser: Browser;
let tmp: string;
let kit: SceneKit;
let w: KitWords;
before(async () => {
  kit = await loadSceneKit();
  w = kitWords(kit.cast);
  browser = await openBrowser();
  tmp = mkdtempSync(path.join(tmpdir(), 'wc-critter-scenes-'));
});
after(async () => {
  await closeBrowser(browser);
  rmSync(tmp, { recursive: true, force: true });
});

const read = (text: string) => readSceneLine(text, w);
const plan = (line: string, how = '') => planScene(read(how), read(line));

// ---------- the grammar ----------

test('grammar: one line names the place once, then each critter with its own mood, arms, prop and side', () => {
  const line = read('Place: the park. The orange critter on the left, mood curious, arms point; a green critter on the right, mood happy, arms wave, holding a phone.');
  assert.equal(line.place, 'park');
  assert.equal(line.unknownPlace, null);
  assert.deepEqual(line.critters.map((c) => [c.body, c.side]), [['orange', 'left'], ['green', 'right']]);
  assert.deepEqual(line.critters[0]!.said, ['mood curious', 'arms point']);
  assert.deepEqual(line.critters[1]!.said, ['mood happy', 'arms wave', 'holding a phone']);
  const p = planScene(read(''), line)!;
  assert.equal(p.place, 'park');
  assert.equal(p.critters.length, 2);
  assert.equal(p.shape, 'full');
  assert.equal(p.words, null);
  assert.deepEqual(p.notes, []);
});

test('grammar: no place named is the critter scenes room; a place in the row\'s how carries to every frame', () => {
  const p = plan('The orange critter, mood happy, arms wave.')!;
  assert.equal(DEFAULT_PLACE, 'room');
  assert.equal(p.place, 'room');
  assert.deepEqual(p.fixtures, []);
  assert.deepEqual(p.notes, []);
  const fromHow = plan('The orange critter, mood happy.', 'In the park, the orange critter.')!;
  assert.equal(fromHow.place, 'park');
  const room = plan('Place: the room with a window and a plant. The ink critter, arms shrug.')!;
  assert.equal(room.place, 'room');
  assert.deepEqual(room.fixtures, ['window', 'plant']);
});

test('grammar: a place the kit does not draw falls back to the room, with a note', () => {
  const line = read('Place: a submarine with a window. The orange critter, mood worried.');
  assert.equal(line.place, null);
  assert.equal(line.unknownPlace, 'submarine');
  const p = planScene(read(''), line)!;
  assert.equal(p.place, 'room');
  assert.deepEqual(p.fixtures, ['window']);
  assert.ok(p.notes.some((n) => /the kit draws no "submarine", so the scene is the room/.test(n)), p.notes.join(' | '));
  // room pieces named for an exterior are left to the exterior's own fixtures, with a note
  const street = plan('Place: the street with a desk. The green critter.')!;
  assert.equal(street.place, 'street');
  assert.deepEqual(street.fixtures, []);
  assert.ok(street.notes.some((n) => /desk is for the room/.test(n)), street.notes.join(' | '));
});

test('grammar: shape words and room for words', () => {
  const sq = plan('Square panel, room for words on top. The ink critter, arms think.')!;
  assert.equal(sq.shape, 'square');
  assert.equal(sq.words, 'top');
  const wide = plan('Wide panel; text at the bottom. The ink critter.')!;
  assert.equal(wide.shape, 'wide');
  assert.equal(wide.words, 'bottom');
  assert.equal(plan('Shape: full. The ink critter.')!.shape, 'full');
  assert.equal(plan('The ink critter.')!.shape, 'full');
  // the frame's line wins over the how; "square" as a place is the plaza, not the shape
  assert.equal(plan('Wide panel.', 'Square panel. The ink critter.')!.shape, 'wide');
  const plaza = plan('Place: the town square. The orange critter.')!;
  assert.equal(plaza.place, 'plaza');
  assert.equal(plaza.shape, 'full');
  assert.deepEqual(
    Object.fromEntries(Object.entries(SCENE_SHAPES).map(([k, v]) => [k, [v.w, v.h]])),
    { full: [1080, 1350], square: [1080, 1080], wide: [1080, 608] },
  );
});

test('body list: CRITTER_BODIES is the kit\'s own list; critterBodyIn reads a body with no kit load', async () => {
  assert.deepEqual([...CRITTER_BODIES].sort(), [...kitWords(await loadKit()).bodies].sort());
  assert.deepEqual([...SCENE_EXTERIORS].sort(), [...kit.set.EXTERIOR_KINDS].sort());
  assert.equal(critterBodyIn('A green critter, arms wave.'), 'green');
  assert.equal(critterBodyIn('Green #138510 critter from cast.js, half-lidded deadpan.'), 'green');
  assert.equal(critterBodyIn('a critter, somehow'), null);
});

// ---------- the drawn scene ----------

/** The rendered PNG's smallest alpha, and the RGB at each sample point, read back in the browser. */
async function pixels(file: string, points: [number, number][]): Promise<{ minAlpha: number; rgb: [number, number, number][] }> {
  const page = await browser.newPage();
  try {
    const src = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
    return await page.evaluate(
      async ({ src, points }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let minAlpha = 255;
        for (let i = 3; i < d.length; i += 4) if (d[i]! < minAlpha) minAlpha = d[i]!;
        const rgb = points.map(([x, y]) => {
          const i = (Math.round(y) * c.width + Math.round(x)) * 4;
          return [d[i]!, d[i + 1]!, d[i + 2]!] as [number, number, number];
        });
        return { minAlpha, rgb };
      },
      { src, points },
    );
  } finally {
    await page.close();
  }
}

const lum = ([r, g, b]: [number, number, number]) => {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
/** The critters' ink (#171717) against a ground colour. */
const inkContrast = (rgb: [number, number, number]) => (lum(rgb) + 0.05) / (lum([23, 23, 23]) + 0.05);

/** Points on a ring `gap` px outside a box, every `step` px, kept inside the frame. */
function ring(b: Box, gap: number, step: number, W: number, H: number): [number, number][] {
  const [x0, y0, x1, y1] = [b[0] - gap, b[1] - gap, b[2] + gap, b[3] + gap];
  const out: [number, number][] = [];
  for (let x = x0; x <= x1; x += step) out.push([x, y0], [x, y1]);
  for (let y = y0; y <= y1; y += step) out.push([x0, y], [x1, y]);
  return out.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H);
}

/** Every critter wholly inside the frame (and out of the words band); the PNG opaque; the ground round each critter light or mid. */
async function checkScene(d: SceneDrawing, name: string) {
  for (const c of d.critters) {
    const r = c.reach;
    assert.ok(r[0] >= 0 && r[1] >= 0 && r[2] <= d.width && r[3] <= d.height, `${c.body} critter runs off the frame: ${r.join(',')}`);
    if (d.wordsBand) assert.ok(!(r[1] < d.wordsBand[3] && r[3] > d.wordsBand[1]), `${c.body} critter is in the words band`);
  }
  assert.ok(!d.notes.some((n) => /runs off/.test(n)), d.notes.join(' | '));
  const file = path.join(tmp, `${name}.png`);
  await renderSceneSvg(browser, d, file);
  const bytes = readFileSync(file);
  assert.equal(bytes.readUInt32BE(16), d.width);
  assert.equal(bytes.readUInt32BE(20), d.height);
  const rings = d.critters.map((c) => ring(c.reach, 8, 6, d.width, d.height));
  const px = await pixels(file, rings.flat());
  assert.equal(px.minAlpha, 255, 'the scene is opaque');
  let at = 0;
  d.critters.forEach((c, i) => {
    const got = px.rgb.slice(at, at + rings[i]!.length);
    at += rings[i]!.length;
    const light = got.filter((rgb) => inkContrast(rgb) >= 3).length / got.length;
    assert.ok(light >= 0.9, `${name}: only ${Math.round(light * 100)}% of the ground round the ${c.body} critter is light or mid`);
  });
}

test('scene: one critter in the room is an opaque picture, whole inside the frame, its ink on a light ground', async () => {
  const p = plan('Place: the room with a window and a plant. The orange critter, mood happy, arms wave, holding a phone.')!;
  const d = drawCritterScene(kit, p);
  assert.deepEqual([d.width, d.height], [1080, 1350]);
  assert.equal(d.critters.length, 1);
  assert.deepEqual(d.fixtures, ['window', 'plant']);
  await checkScene(d, 'room-one');
});

test('scene: two critters outdoors share one scene, each whole and on its named side', async () => {
  const p = plan('Place: the park. The orange critter on the left, mood curious, arms point; a green critter on the right, mood happy, arms wave.')!;
  const d = drawCritterScene(kit, p);
  assert.deepEqual(d.critters.map((c) => c.body), ['orange', 'green']);
  const mid = (b: Box) => (b[0] + b[2]) / 2;
  assert.ok(mid(d.critters[0]!.box) < mid(d.critters[1]!.box));
  await checkScene(d, 'park-two');
});

test('scene: a square panel with room for words on top keeps every critter under the band', async () => {
  const p = plan('Place: the room with a shelf. An ink critter, mood thoughtful, arms think; a white critter, mood surprised, holding a mug. Square panel, room for words on top.')!;
  const d = drawCritterScene(kit, p);
  assert.deepEqual([d.width, d.height], [1080, 1080]);
  assert.deepEqual(d.wordsBand, [0, 0, 1080, WORDS_SHARE * 1080]);
  await checkScene(d, 'square-words');
});
