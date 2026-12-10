/**
 * The Real or AI? Stories' call to the web game, the "Challenge" design (Lucas 2026-12-01): only on a set's last reveal
 * (frame 4), only while TYPE_CONFIG.real_or_ai.gameCta is on. Reveals show only the verdict and the proof. Frame 4
 * rendered through the Stories renderer (headless Chromium, local files only) in four subject layouts: the renderer's
 * checks pass, every block stays in the safe band, nothing touches anything else or the subject, and the pill reads on
 * a bright photo. The JPEGs land in .stories-local/roa-cta/ for a look.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { promises as fsp, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import sharp from 'sharp';

import { TYPE_CONFIG } from '@/lib/content-type/config';
import { colorPasses, sampleRegion, type RawImage } from '@/lib/field-notes/render/contrast';
import type { BuildDeps } from '@/lib/stories/build/common';
import { buildRealOrAi } from '@/lib/stories/build/real-or-ai';
import { avoidSubject } from '@/lib/stories/render/avoid';
import { framesHtml, openRenderer } from '@/lib/stories/render/render';
import { fitText } from '@/lib/stories/render/text-fit';
import { FRAME_H, FRAME_W, SAFE_BOTTOM, SAFE_TOP, type Frame } from '@/lib/stories/render/types';
import { ctaLayout, DARE } from '@/lib/stories/roa/render/RoaSlide';
import { GAME_CTA, type RoaPoolPayload, type RoaRevealData } from '@/lib/stories/roa/types';
import { DEFAULT_SETTINGS } from '@/lib/stories/settings';

import { harnessDb } from './stories-harness';

const OUT = path.join(process.cwd(), '.stories-local', 'roa-cta');
const BRIGHT = path.join('.stories-local', 'roa-cta', 'bright.jpg');

const hex = (n: number) => n.toString(16).padStart(16, '0');
const row = (n: number, truth: 'real' | 'ai', subject: RoaPoolPayload['c']['subject'], difficulty: number): RoaPoolPayload => ({
  kind: 'roa',
  c: {
    imageKey: hex(n), truth, subject, trap: truth === 'real' ? 'too_perfect' : 'amateur', storagePath: `roa/candidates/${hex(n)}.jpg`,
    provenance: truth === 'real'
      ? { kind: 'commons', url: `https://commons.wikimedia.org/wiki/File:${n}.jpg`, licence: 'CC BY-SA 4.0', credit: 'Jane Doe', year: '2019', camera: { body: 'Nikon D7200', focalMm: 390, fNumber: 8, exposureS: 1 / 640, iso: 100 } }
      : { kind: 'generated', model: 'gpt-image-2', prompt: 'A phone photo of a quiet harbour at dawn, a little crooked', createdAt: '2026-11-30T08:00:00Z' },
  },
  screen: { pass: true, reasons: [], difficulty },
  reveal: '',
  payoff: truth === 'real' ? 'camera' : 'prompt',
  writtenOn: '2026-11-28',
});

async function built(gameCta?: boolean) {
  const { db } = await harnessDb();
  const pool = [row(1, 'real', 'animals', 0.9), row(2, 'ai', 'space', 0.8)];
  const deps = { db, sourceDb: db, settings: DEFAULT_SETTINGS, now: new Date('2026-12-01T12:00:00Z'), setId: randomUUID(), nyDate: '2026-12-01', pool: { stories: [], leads: [], roa: pool } } as unknown as BuildDeps;
  const jpeg = await sharp({ create: { width: 900, height: 1600, channels: 3, background: { r: 120, g: 140, b: 160 } } }).jpeg().toBuffer();
  const r = await buildRealOrAi(deps, { rand: () => 0.3, sign: async (p) => `https://x.test/${p}`, download: async () => jpeg, ...(gameCta === undefined ? {} : { gameCta }) });
  assert.ok(r.ok, JSON.stringify(r));
  return r.frames!;
}

test('a game-only row (no room for the Story text) is never in a Story, even as the hardest', async () => {
  const { db } = await harnessDb();
  const pool = [{ ...row(9, 'real', 'food', 0.99), gameOnly: true }, row(1, 'real', 'animals', 0.9), row(2, 'ai', 'space', 0.8)];
  const deps = { db, sourceDb: db, settings: DEFAULT_SETTINGS, now: new Date('2026-12-01T12:00:00Z'), setId: randomUUID(), nyDate: '2026-12-01', pool: { stories: [], leads: [], roa: pool } } as unknown as BuildDeps;
  const jpeg = await sharp({ create: { width: 900, height: 1600, channels: 3, background: { r: 120, g: 140, b: 160 } } }).jpeg().toBuffer();
  for (const rand of [0.05, 0.3, 0.7, 0.95]) {
    const r = await buildRealOrAi({ ...deps, setId: randomUUID() } as BuildDeps, { rand: () => rand, sign: async (p) => `https://x.test/${p}`, download: async () => jpeg });
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok(!JSON.stringify(r.frames).includes(row(9, 'real', 'food', 0).c.imageKey), `rand ${rand}: the game-only row is in the Story`);
  }
});

test('the flag is on (the game is live); only the last reveal (frame 4) carries the call to action; off, none do', async () => {
  assert.equal(TYPE_CONFIG.real_or_ai.gameCta, true);
  assert.deepEqual((await built()).map((f) => (f.copy as RoaRevealData).cta ?? null), [null, null, null, GAME_CTA], 'the default follows the flag');
  const off = await built(false);
  assert.deepEqual(off.map((f) => (f.copy as RoaRevealData).cta ?? null), [null, null, null, null]);
  const on = await built(true);
  assert.deepEqual(on.map((f) => f.role), ['roa_question', 'roa_reveal', 'roa_question', 'roa_reveal']);
  assert.deepEqual(on.map((f) => (f.copy as RoaRevealData).cta ?? null), [null, null, null, GAME_CTA]);
  assert.equal(GAME_CTA, 'Play today’s 5 at link in bio');
});

/** Frame 4 (round 2's reveal) of a set, on a bright photo, with or without the call to action. */
const FRAME4 = (cta: boolean, subject?: RoaRevealData['subject'], src = BRIGHT): RoaRevealData => ({
  role: 'roa_reveal', round: 2, photo: { src, credit: '', kind: 'scene' }, truth: 'real', payoff: 'camera',
  receipt: { head: 'Shot on', rows: ['Nikon D7200', '390 mm · f/8 · 1/640 s · ISO 100', 'April 2022 · Lake Nakuru, Kenya'] },
  proof: 'Kenya, 2022 · Jane Doe, CC BY-SA 4.0',
  ...(subject ? { subject } : {}),
  ...(cta ? { cta: GAME_CTA } : {}),
});
const asFrames = (ds: RoaRevealData[]): Frame[] => ds.map((data, i) => ({ series: 'real_or_ai', backdrop: 'black', style: 'polished', index: i + 1, total: ds.length, data }) as unknown as Frame);
const elements = (html: string) => html.split('<div class="st-host"').slice(1).map((h) => [...h.matchAll(/data-el="([a-z]+)"/g)].map((m) => m[1]!));

test('markup: the reveal is the verdict and the proof only; frame 4 adds the dare, the mark and the pill with Apple’s 🔗', async () => {
  await fsp.mkdir(OUT, { recursive: true });
  const bg = await sharp({ create: { width: 1080, height: 1920, channels: 3, background: { r: 246, g: 244, b: 238 } } }).jpeg({ quality: 90 }).toBuffer();
  await fsp.writeFile(BRIGHT, bg);
  const html = await framesHtml(asFrames([FRAME4(true), FRAME4(false)]));
  assert.deepEqual(elements(html), [['photo', 'verdict', 'proof', 'dare', 'brand', 'cta'], ['photo', 'verdict', 'proof']], 'no prompt, effort or camera payoff');
  assert.ok(html.includes(`${DARE[0]}<br/>${DARE[1]}`), 'the dare breaks after “you’d”');
  assert.match(html, /<span class="rs-pill tv-text" data-ink="#FFFFFF">Play today’s 5 at link in bio<span class="rs-link"><img class="hm-emoji" src="[^"]+\/__assets\/emoji-1f517\.png"/);
  assert.match(html, /rs-mcard--real"><b>REAL<\/b>/);
  assert.ok(!/🔗/u.test(html), "the 🔗 is Apple's image, never left as text (the worker's font would draw Android's)");
});

test('ctaLayout: the verdict on top when it fits above the subject, else just below it; only the dare gives way; the mark and the pill always stay', () => {
  assert.deepEqual(ctaLayout(undefined), { verdictTop: 262, cta: 'full', ctaBottom: 352 });
  assert.equal(ctaLayout({ top: 380, bottom: 600, left: 290, right: 790 }).cta, 'full');
  assert.deepEqual(ctaLayout({ top: 380, bottom: 760, left: 290, right: 790 }), { verdictTop: 784, cta: 'brand', ctaBottom: 352 });
  assert.equal(ctaLayout({ top: 620, bottom: 1000, left: 290, right: 790 }).verdictTop, 262);
  // Little room below: the dare goes, the mark and the pill stay (never the pill alone).
  assert.equal(ctaLayout({ top: 400, bottom: 1300, left: 290, right: 790 }).cta, 'brand');
  assert.equal(ctaLayout({ top: 300, bottom: 1600, left: 100, right: 980 }).cta, 'brand');
});

/** Where the subject sits (frame pixels) and what of the CTA shows: the band is 262–1568. */
const LAYOUTS: Array<{ name: string; subject?: RoaRevealData['subject']; shows: string[] }> = [
  { name: 'no-subject', shows: ['verdict', 'proof', 'dare', 'brand', 'cta'] },
  { name: 'subject-small-high', subject: { top: 380, bottom: 600, left: 290, right: 790 }, shows: ['verdict', 'proof', 'dare', 'brand', 'cta'] }, // verdict below, all of it
  { name: 'subject-high', subject: { top: 380, bottom: 760, left: 290, right: 790 }, shows: ['verdict', 'proof', 'brand', 'cta'] }, // verdict below; no dare
  { name: 'subject-mid', subject: { top: 640, bottom: 1000, left: 290, right: 790 }, shows: ['verdict', 'proof', 'brand', 'cta'] }, // verdict on top
];

/** The bright photo with its darker subject where the layout says it is (none: all bright, the hardest case for white ink). */
async function brightPhoto(name: string, s?: RoaRevealData['subject']): Promise<string> {
  const file = path.join('.stories-local', 'roa-cta', `bright-${name}.jpg`);
  const block = s && (await sharp({ create: { width: s.right - s.left, height: s.bottom - s.top, channels: 3, background: { r: 90, g: 110, b: 80 } } }).png().toBuffer());
  await sharp({ create: { width: 1080, height: 1920, channels: 3, background: { r: 246, g: 244, b: 238 } } })
    .composite(block && s ? [{ input: block, left: s.left, top: s.top }] : [])
    .jpeg({ quality: 90 }).toFile(file);
  return file;
}

test('render: frame 4 in four subject layouts passes the renderer; every block in the safe band, apart, off the subject', { timeout: 180_000 }, async () => {
  await fsp.mkdir(OUT, { recursive: true });
  const photos = await Promise.all(LAYOUTS.map((l) => brightPhoto(l.name, l.subject)));
  const frames = asFrames(LAYOUTS.map((l, i) => FRAME4(true, l.subject, photos[i])));
  const renderer = await openRenderer();
  try {
    const result = await renderer.render(frames, { outDir: OUT, name: 'frame4' });
    assert.deepEqual(result.problems, []);
    for (const f of result.frames) assert.deepEqual(f.problems, [], `frame ${f.index}`);
    for (const [i, f] of result.frames.entries()) await fsp.writeFile(path.join(OUT, `frame4-${LAYOUTS[i]!.name}.jpg`), f.jpeg);
  } finally {
    await renderer.close();
  }

  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: FRAME_W, height: FRAME_H } });
    await page.addInitScript(() => {
      (window as unknown as { __name: (f: unknown) => unknown }).__name = (f) => f;
    });
    const html = await framesHtml(frames);
    const ASSETS = path.join(process.cwd(), 'lib/stories/render/assets');
    await page.route('http://stories.local/**', async (route) => {
      const p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/__frames') return route.fulfill({ body: html, contentType: 'text/html' });
      const file = p.startsWith('/__assets/') ? path.join(ASSETS, path.basename(p)) : p.startsWith('/__local/') ? path.resolve(process.cwd(), p.slice(9)) : null;
      try {
        if (!file || !file.startsWith(process.cwd() + path.sep)) throw new Error('outside');
        await route.fulfill({ body: await fsp.readFile(file) });
      } catch {
        await route.fulfill({ status: 404, body: '' });
      }
    });
    await page.route(/^(?!http:\/\/stories\.local\/).*/, (route) => route.abort());
    await page.goto('http://stories.local/__frames', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      await Promise.all(['700 40px "Pragmatica Extended"', '500 40px Roboto', '700 40px Roboto', '400 40px Roboto'].map((f) => document.fonts.load(f)));
      await document.fonts.ready;
    });
    await page.evaluate(`[...document.querySelectorAll('.st-host')].map((h) => { (${fitText.toString()})(h); return (${avoidSubject.toString()})(h); })`);
    type Box = { x: number; y: number; w: number; h: number };
    type R = Box & { el: string; lines: number; px: number };
    const hosts = (await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.st-host')].map((host) => {
        const hb = host.getBoundingClientRect();
        return [...host.querySelectorAll<HTMLElement>('[data-el]')].filter((e) => e.dataset.el !== 'photo').map((e) => {
          const t = e.querySelector<HTMLElement>('.tv-text, .rs-pill') ?? e;
          const r = (e.dataset.el === 'cta' ? t : e).getBoundingClientRect();
          return { el: e.dataset.el!, x: r.left - hb.left, y: r.top - hb.top, w: r.width, h: r.height, lines: e.dataset.el === 'cta' ? 1 : t.getClientRects().length, px: parseFloat(getComputedStyle(t).fontSize) };
        });
      }),
    )) as R[][];
    const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const [i, els] of hosts.entries()) {
      const layout = LAYOUTS[i]!;
      assert.deepEqual(els.map((e) => e.el), layout.shows, layout.name);
      for (const e of els) assert.ok(e.y >= SAFE_TOP && e.y + e.h <= FRAME_H - SAFE_BOTTOM, `${layout.name}: ${e.el} in the safe band (y ${Math.round(e.y)}–${Math.round(e.y + e.h)})`);
      for (const [k, a] of els.entries()) for (const b of els.slice(k + 1)) assert.ok(!overlap(a, b), `${layout.name}: ${a.el} touches ${b.el}`);
      const s = layout.subject;
      if (s) for (const e of els) assert.ok(!overlap(e, { x: s.left, y: s.top, w: s.right - s.left, h: s.bottom - s.top }), `${layout.name}: ${e.el} is on the subject`);
      const pill = els.find((e) => e.el === 'cta')!;
      assert.ok(pill.w <= FRAME_W - 2 * 72 + 1, `${layout.name}: the pill fits the column (${Math.round(pill.w)} px)`);
    }
    // The pill on the brightest photo: text hidden, the pill's own orange judged against its white ink.
    await page.evaluate(() => document.body.classList.add('tv-hide-text'));
    const shots = await page.$$('.st-host');
    const pill = hosts[0]!.find((e) => e.el === 'cta')!;
    const { data: px, info } = await sharp(await shots[0]!.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const img: RawImage = { data: new Uint8Array(px), width: info.width, height: info.height, channels: info.channels as 3 };
    const c = colorPasses(sampleRegion(img, { x: pill.x + 30, y: pill.y + 8, w: pill.w - 140, h: pill.h - 16 }), '#FFFFFF', { large: true });
    assert.ok(c.mean > 2.9, `the pill: ${c.mean.toFixed(2)}:1`);
  } finally {
    await browser.close();
  }
});
