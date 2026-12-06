/**
 * The "Real or AI?" web game days (lib/stories/roa/game-days.ts; the website's HUB-HANDOFF §3, §4, §6): the builder,
 * the reserve, the spoiler rules, the 11 pm lock, going live into the used-photo ledger, the pull, the export and its
 * route, and the supply check. Offline: PGlite, stub storage (real sharp re-encodes), no model, no network.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import sharp from 'sharp';

import { pendingHold } from '@/lib/photos/pending';
import type { UsedLedger, UsedPhotoEntry } from '@/lib/photos/used-match';
import { chooseRounds, revealCopy } from '@/lib/stories/build/real-or-ai';
import type { StoriesDb } from '@/lib/stories/db';
import { openPool } from '@/lib/stories/pool';
import { roaDayProblems, type HubRoaExport } from '@/lib/stories/roa/game-contract';
import {
  addDays, buildRoaGameDay, chooseGameImages, drawGameTruths, realOdds, exportRoaDay, exportRoaDays, goLiveRoaDays, lockRoaDay, lockRoaDue, pullRoaImage, readRoaDay, readRoaLaunch,
  reframeRoaDay, revealOf, roaDayToBuild, roaExportResponse, roaSupply, ROA_GAME_LAUNCH_KEY, saveRoaLaunch, type RoaGameBuildDeps, type RoaGameImage,
} from '@/lib/stories/roa/game-days';
import type { RoaGameStore } from '@/lib/stories/roa/game-image';
import type { RoaPoolPayload, Subject, Truth } from '@/lib/stories/roa/types';

import { harnessDb } from './stories-harness';

type Db = StoriesDb;

const LAUNCH = '2026-12-02';
/** 10:00 New York on Dec 1: tomorrow (the launch day) is built, nothing locks. */
const MORNING = new Date('2026-12-01T15:00:00Z');
/** 23:05 New York on Dec 1: tomorrow's full draft locks. */
const NIGHT = new Date('2026-12-02T04:05:00Z');
/** 00:30 New York on Dec 2: the day has started (live). */
const DAY_OF = new Date('2026-12-02T05:30:00Z');
const TOKEN = 'test-export-token';

const hex = (n: number) => n.toString(16).padStart(16, '0');
const SUBJECTS: Subject[] = ['nature_weather', 'animals', 'cities_architecture', 'travel_spots', 'space', 'vehicles', 'crowds_events', 'old_photos'];

function payload(n: number, truth: Truth, subject: Subject, difficulty: number, over: Partial<RoaPoolPayload['c']> = {}, extra: Partial<RoaPoolPayload> = {}): RoaPoolPayload {
  const imageKey = hex(n);
  return {
    kind: 'roa',
    c: {
      imageKey, truth, subject, trap: truth === 'real' ? 'too_perfect' : 'amateur', storagePath: `roa/candidates/${imageKey}.jpg`,
      provenance: truth === 'real'
        ? { kind: 'commons', url: `https://commons.wikimedia.org/wiki/File:${n}.jpg`, src: `https://upload.wikimedia.org/${n}.jpg`, licence: 'CC BY-SA 4.0', credit: 'Jane Doe', year: '2019', place: 'Kenya', camera: { body: 'Nikon D7200', focalMm: 390, fNumber: 8, exposureS: 1 / 640, iso: 100 } }
        : { kind: 'generated', model: 'gpt-image-2', prompt: 'A phone photo of a quiet harbour at dawn, a little crooked', createdAt: '2026-11-30T08:00:00Z' },
      ...over,
    },
    screen: { pass: true, reasons: [], difficulty, subjectBox: { x: 0.3, y: 0.3, w: 0.4, h: 0.3 } },
    reveal: '',
    payoff: truth === 'real' ? 'camera' : 'prompt',
    writtenOn: '2026-11-28',
    ...extra,
  };
}

async function addRow(db: Db, p: RoaPoolPayload): Promise<void> {
  await db.query(
    `INSERT INTO stories.pool (series, key, origin, ref, title, payload, score, refreshed_at) VALUES ('real_or_ai', $1, 'model', $2, $3, $4::jsonb, $5, now())`,
    [`roa:${p.c.imageKey}`, p.c.imageKey, `${p.c.truth} ${p.c.subject}`, JSON.stringify({ ...p, story_key: null, source: 'test', url: null, breakdown: null }), p.screen.difficulty],
  );
}

/** A small JPEG per pool image (distinct colours), as the stories bucket would return it. */
const sourceJpeg = (n: number) => sharp({ create: { width: 900, height: 1400, channels: 3, background: { r: (n * 37) % 255, g: (n * 91) % 255, b: (n * 53) % 255 } } }).jpeg().toBuffer();

function memStore(): RoaGameStore & { files: Map<string, Buffer>; removed: string[] } {
  const files = new Map<string, Buffer>();
  const removed: string[] = [];
  return {
    files,
    removed,
    async upload(path, body) {
      files.set(path, body);
    },
    async remove(paths) {
      removed.push(...paths);
      for (const p of paths) files.delete(p);
    },
    url: (path) => `https://project.supabase.co/storage/v1/object/public/roa-game/${path}`,
  };
}

let seq = 0;
function deps(db: Db, o: Partial<RoaGameBuildDeps> & { ledger?: UsedLedger } = {}): RoaGameBuildDeps & { store: ReturnType<typeof memStore> } {
  const store = (o.store as ReturnType<typeof memStore>) ?? memStore();
  return {
    db,
    now: o.now ?? MORNING,
    rand: o.rand ?? (() => 0.3), // every slot real unless a test says otherwise
    used: async () => o.ledger ?? { urls: new Set(), phashes: [], dhashes: [] },
    download: o.download ?? (async (path: string) => sourceJpeg(parseInt(/([0-9a-f]{16})/.exec(path)![1]!, 16))),
    store,
    newId: () => `g_${(++seq).toString(16).padStart(16, '0')}`,
    newPath: () => `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}.jpg`,
    // Never the live vision model in a test: a row with no box gets this stub's.
    subjectOf: o.subjectOf ?? (async () => ({ x: 0.1, y: 0.55, w: 0.3, h: 0.25 })),
    log: () => {},
    ...o,
  } as RoaGameBuildDeps & { store: ReturnType<typeof memStore> };
}

/** A pool of 8 real and 8 AI images on varied subjects, hardest first by number. */
async function seeded(): Promise<{ db: Db; pool: RoaPoolPayload[] }> {
  const { db } = await harnessDb();
  const pool: RoaPoolPayload[] = [];
  for (let i = 0; i < 8; i++) pool.push(payload(i + 1, 'real', SUBJECTS[i]!, 0.9 - i * 0.01));
  for (let i = 0; i < 8; i++) pool.push(payload(i + 101, 'ai', SUBJECTS[(i + 3) % 8]!, 0.85 - i * 0.01));
  for (const p of pool) await addRow(db, p);
  await saveRoaLaunch(db, LAUNCH);
  return { db, pool };
}

const used = async (db: Db) => new Set((await db.query<{ key: string }>(`SELECT key FROM stories.pool WHERE series = 'real_or_ai' AND used_at IS NOT NULL`)).rows.map((r) => r.key));

test('launch date: stored, and refused once a day has locked', async () => {
  const { db } = await seeded();
  assert.equal(await readRoaLaunch(db), LAUNCH);
  const { rows } = await db.query<{ key: string }>(`SELECT key FROM stories.settings WHERE key = $1`, [ROA_GAME_LAUNCH_KEY]);
  assert.equal(rows.length, 1);
  await buildRoaGameDay(deps(db), LAUNCH, LAUNCH);
  await lockRoaDue(db, NIGHT);
  await assert.rejects(saveRoaLaunch(db, '2026-12-10'), /already locked/);
});

test('roaDayToBuild: tomorrow after 3:30 once launched; today only on the launch day or a day under way', async () => {
  const { db } = await seeded();
  assert.equal(await roaDayToBuild(db, LAUNCH, MORNING), LAUNCH);
  assert.equal(await roaDayToBuild(db, LAUNCH, new Date('2026-12-01T07:00:00Z')), null, '2 am: before the builder starts');
  assert.equal(await roaDayToBuild(db, '2026-12-01', MORNING), '2026-12-01', 'launch today: today is built');
  assert.equal(await roaDayToBuild(db, '2026-12-20', MORNING), null, 'not launched yet');
  await buildRoaGameDay(deps(db), LAUNCH, LAUNCH);
  assert.equal(await roaDayToBuild(db, LAUNCH, MORNING), null, 'tomorrow is full');
});

test('builder: 5 distinct images with copies and random ids; the rows are reserved; the Stories never see them', async () => {
  const { db, pool } = await seeded();
  const d = deps(db, { rand: (() => { const r = [0.1, 0.9, 0.2, 0.8, 0.95]; let i = 0; return () => r[i++ % r.length]!; })() });
  const r = await buildRoaGameDay(d, LAUNCH, LAUNCH);
  assert.ok('images' in r && r.images === 5, JSON.stringify(r));
  const day = (await readRoaDay(db, LAUNCH))!;
  assert.equal(day.status, 'draft');
  assert.equal(day.day_number, 1);
  assert.deepEqual(day.images.map((i) => i.position), [1, 2, 3, 4, 5]);
  assert.deepEqual(day.images.map((i) => i.truth), ['real', 'ai', 'real', 'ai', 'ai'], 'each slot keeps its own draw');
  assert.equal(new Set(day.images.map((i) => i.key)).size, 5);
  assert.equal(new Set(day.images.map((i) => i.id)).size, 5);
  for (const im of day.images) {
    assert.match(im.id, /^g_[0-9a-f]{16}$/);
    assert.ok(!im.image.url.includes(im.key.slice(4)) && !im.image.path.includes(im.key.slice(4)), 'no pool key in the URL');
    assert.doesNotMatch(im.image.url, /real|ai[-_/]|commons|nasa|gpt|candidates/i);
    assert.ok(d.store.files.has(im.image.path));
    assert.equal(im.image.width, 1080);
    assert.equal(im.image.height, 1350);
  }
  // Hardest first within each truth, a new subject while one is left.
  assert.equal(day.images[0]!.key, 'roa:0000000000000001');
  assert.equal(new Set(day.images.map((i) => i.subject)).size, 5);
  // Reserved: used in the pool; openPool (what the Story build reads) offers none of them, so chooseRounds can't pick them.
  const reserved = await used(db);
  for (const im of day.images) assert.ok(reserved.has(im.key), `${im.key} reserved`);
  const open = (await openPool(db, 'real_or_ai')).roa ?? [];
  assert.equal(open.length, pool.length - 5);
  const story = chooseRounds(open, () => 0.4, () => []);
  for (const p of story.picks) assert.ok(!day.images.some((i) => i.key === `roa:${p.c.imageKey}`));
});

test('builder: never the ledger, a held photo, a posted Story or another game day; never both halves of a twin', async () => {
  const { db } = await harnessDb();
  await saveRoaLaunch(db, LAUNCH);
  const twinReal = payload(1, 'real', 'animals', 0.99, { trap: 'twin' });
  const twinAi = payload(2, 'ai', 'animals', 0.98, { trap: 'twin', twinOf: hex(1) });
  const inLedger = payload(3, 'real', 'space', 0.97);
  const heldByStory = payload(4, 'ai', 'vehicles', 0.96);
  const posted = payload(5, 'real', 'old_photos', 0.95);
  const fine = [6, 7, 8, 9, 10, 11].map((n, i) => payload(n, i % 2 ? 'ai' : 'real', SUBJECTS[i]!, 0.5 - i * 0.01));
  for (const p of [twinReal, twinAi, inLedger, heldByStory, posted, ...fine]) await addRow(db, p);
  // A posted Story holds image 5 (its pool row was left unused on purpose: the history check still refuses it).
  await db.query(
    `INSERT INTO stories.sets (series, ny_date, status, trigger, style, payload) VALUES ('real_or_ai', '2026-11-28', 'published', 'auto', 'polished', $1::jsonb)`,
    [JSON.stringify({ roa: { rounds: [{ key: `roa:${hex(5)}`, truth: 'real', difficulty: 0.9, provenance: posted.c.provenance }] } })],
  );
  const ledger: UsedLedger = {
    urls: new Set([(inLedger.c.provenance as { src: string }).src]),
    phashes: [],
    dhashes: [],
    pendingUrls: new Set([`storage:stories/${heldByStory.c.storagePath}`]),
  };
  const alternate = (() => { let i = 0; return () => (i++ % 2 ? 0.9 : 0.1); })();
  const r = await buildRoaGameDay(deps(db, { ledger, rand: alternate }), LAUNCH, LAUNCH);
  assert.ok('images' in r, JSON.stringify(r));
  const day = (await readRoaDay(db, LAUNCH))!;
  const keys = day.images.map((i) => i.key);
  assert.ok(!keys.includes(`roa:${hex(3)}`), 'ledger');
  assert.ok(!keys.includes(`roa:${hex(4)}`), 'held by a waiting item');
  assert.ok(!keys.includes(`roa:${hex(5)}`), 'posted Story');
  assert.ok(!(keys.includes(`roa:${hex(1)}`) && keys.includes(`roa:${hex(2)}`)), 'twin pair together');
  assert.ok(keys.includes(`roa:${hex(1)}`), 'the harder twin half is taken');
  const skips = day.log.filter((l) => l.kind === 'skip').map((l) => `${l.key} ${l.detail}`).join('\n');
  assert.match(skips, /0000000000000003 used-photo ledger/);
  assert.match(skips, /0000000000000004 used-photo ledger: chosen by an item waiting to post/);
  assert.match(skips, /0000000000000005 image key: already in a published set/);
  // The next day never repeats an image any game day holds.
  for (let n = 20; n < 26; n++) await addRow(db, payload(n, n % 2 ? 'ai' : 'real', SUBJECTS[n % 8]!, 0.3));
  await buildRoaGameDay(deps(db), '2026-12-03', LAUNCH);
  const next = (await readRoaDay(db, '2026-12-03'))!;
  assert.equal(next.images.length, 5);
  for (const im of next.images) assert.ok(!keys.includes(im.key));
  assert.equal(next.day_number, 2);
});

test('builder: a game-only row (no room for the Story text) is fair game', async () => {
  const { db } = await seeded();
  await db.query(`UPDATE stories.pool SET payload = payload || '{"gameOnly": true}'::jsonb WHERE key = 'roa:0000000000000001'`);
  const r = await buildRoaGameDay(deps(db, { rand: () => 0.1 }), LAUNCH, LAUNCH);
  assert.ok('images' in r && r.images === 5, JSON.stringify(r));
  assert.equal((await readRoaDay(db, LAUNCH))!.images[0]!.key, 'roa:0000000000000001', 'the hardest real image, game-only, leads');
});

test('framing: every image carries the vision subject box in copy fractions, focus at its centre; a row screened without one asks the model', async () => {
  const { db } = await seeded();
  // Row 1 was screened before the subject call: no box on the row.
  await db.query(`UPDATE stories.pool SET payload = payload #- '{screen,subjectBox}' WHERE key = 'roa:0000000000000001'`);
  const asked: string[] = [];
  const d = deps(db, { rand: () => 0.1, subjectOf: async (_jpeg, key) => (asked.push(key), { x: 0.05, y: 0.7, w: 0.4, h: 0.2 }) });
  const r = await buildRoaGameDay(d, LAUNCH, LAUNCH);
  assert.ok('images' in r, JSON.stringify(r));
  assert.deepEqual(asked, ['0000000000000001'], 'only the row without a box is asked');
  const day = (await readRoaDay(db, LAUNCH))!;
  for (const im of day.images) {
    const s = im.image.subject!;
    assert.ok(s && s.w > 0 && s.h > 0 && s.x >= 0 && s.y >= 0 && s.x + s.w <= 1 && s.y + s.h <= 1, `${im.key}: ${JSON.stringify(s)}`);
    assert.deepEqual(im.image.focus, { x: Number((s.x + s.w / 2).toFixed(4)), y: Number((s.y + s.h / 2).toFixed(4)) });
  }
  // The asked box sat low on the source: the crop follows it, so it is not cut off the copy.
  assert.ok(day.images[0]!.image.subject!.y + day.images[0]!.image.subject!.h <= 1);
  await lockRoaDay(db, LAUNCH, new Date('2026-12-02T05:00:00Z'));
  const out = await exportRoaDays(db, '2026-11-01');
  const ex = out.days[0]!.images[0]!.image;
  assert.deepEqual(Object.keys(ex).sort(), ['focus', 'height', 'subject', 'url', 'width']);
  assert.deepEqual(ex.subject, day.images[0]!.image.subject);
});

test('reframe: a built (even locked) day gets subject and focus from the model on its published copies; nothing else changes', async () => {
  const { db } = await seeded();
  await buildRoaGameDay(deps(db), LAUNCH, LAUNCH);
  await lockRoaDay(db, LAUNCH, new Date('2026-12-02T05:00:00Z'));
  const before = (await readRoaDay(db, LAUNCH))!;
  const fetched: string[] = [];
  const res = await reframeRoaDay(db, LAUNCH, new Date('2026-12-02T06:00:00Z'),
    async (_j, key) => (key.endsWith('1') ? null : { x: 0.2, y: 0.1, w: 0.5, h: 0.4 }),
    async (url) => (fetched.push(url), Buffer.from('jpeg')));
  const after = (await readRoaDay(db, LAUNCH))!;
  assert.deepEqual(fetched, before.images.map((i) => i.image.url), 'the copies as published');
  assert.equal(res.framed + res.kept, 5);
  assert.equal(after.status, 'locked');
  for (const [i, im] of after.images.entries()) {
    const was = before.images[i]!;
    const framed = !im.key.endsWith('1');
    if (framed) {
      assert.deepEqual(im.image.subject, { x: 0.2, y: 0.1, w: 0.5, h: 0.4 });
      assert.deepEqual(im.image.focus, { x: 0.45, y: 0.3 });
    } else assert.deepEqual(im.image, was.image, 'no answer keeps what it had');
    const strip = (x: typeof im) => ({ ...x, image: { ...x.image, subject: undefined, focus: undefined } });
    assert.deepEqual(JSON.parse(JSON.stringify(strip(im))), JSON.parse(JSON.stringify(strip(was))), 'nothing else changes');
  }
  assert.equal(after.log.at(-1)!.kind, 'note');
});

test('the website check: a subject box must be non-empty and inside 0–1', async () => {
  const { db } = await seeded();
  await buildRoaGameDay(deps(db), LAUNCH, LAUNCH);
  await lockRoaDay(db, LAUNCH, new Date('2026-12-02T05:00:00Z'));
  const day = (await exportRoaDays(db, '2026-11-01')).days[0]!;
  assert.deepEqual(roaDayProblems(day), []);
  for (const bad of [{ x: 0.5, y: 0, w: 0.6, h: 0.2 }, { x: 0, y: 0, w: 0, h: 0.2 }, { x: -0.1, y: 0, w: 0.2, h: 0.2 }]) {
    const d2 = JSON.parse(JSON.stringify(day));
    d2.images[0].image.subject = bad;
    assert.match(roaDayProblems(d2).join(' '), /image\.subject/, JSON.stringify(bad));
  }
});

test('chooseGameImages: draws are kept per slot (0 to 5 real), the other truth only when one runs out', () => {
  const pool = [1, 2, 3, 4, 5, 6].map((n) => payload(n, 'real', SUBJECTS[n]!, 0.9 - n / 100)).concat([payload(10, 'ai', 'space', 0.8)]);
  const all = chooseGameImages(pool, ['real', 'real', 'real', 'real', 'real'], () => null);
  assert.deepEqual(all.truths, ['real', 'real', 'real', 'real', 'real']);
  const none = chooseGameImages(pool, ['ai', 'ai', 'real', 'real', 'real'], () => null);
  assert.deepEqual(none.truths, ['ai', 'real', 'real', 'real', 'real']);
  assert.match(none.log.join(), /slot 2: no ai image left, took real/);
});

test('50/50 draw: the odds lean toward the truth the game is short of, never past 20–80%', () => {
  assert.equal(realOdds({ real: 0, ai: 0 }), 0.5);
  assert.equal(realOdds({ real: 5, ai: 5 }), 0.5);
  assert.equal(realOdds({ real: 2, ai: 4 }), 0.6);
  assert.equal(realOdds({ real: 11, ai: 24 }), 0.8, 'last week, 11 real of 35: capped at 80%');
  assert.equal(realOdds({ real: 24, ai: 11 }), 0.2);
  // Each slot's draw counts toward the next one's odds.
  assert.deepEqual(drawGameTruths(5, { real: 0, ai: 0 }, () => 0.6), ['ai', 'ai', 'ai', 'real', 'ai']);
  assert.deepEqual(drawGameTruths(3, { real: 0, ai: 10 }, () => 0.75), ['real', 'real', 'real']);
});

test('50/50 builder: a day after an all-AI day leans real', async () => {
  const { db } = await seeded();
  await buildRoaGameDay(deps(db, { rand: () => 0.9 }), LAUNCH, LAUNCH);
  assert.deepEqual((await readRoaDay(db, LAUNCH))!.images.map((i) => i.truth), ['ai', 'ai', 'ai', 'ai', 'ai']);
  const next = addDays(LAUNCH, 1);
  await buildRoaGameDay(deps(db, { rand: () => 0.6 }), next, LAUNCH);
  assert.deepEqual((await readRoaDay(db, next))!.images.map((i) => i.truth), ['real', 'real', 'real', 'ai', 'real']);
});

test('short pool: no day is built, nothing is reserved, it is logged and retried after an hour', async () => {
  const { db } = await harnessDb();
  await saveRoaLaunch(db, LAUNCH);
  for (const n of [1, 2, 3]) await addRow(db, payload(n, 'real', SUBJECTS[n]!, 0.8));
  const d = deps(db);
  const r = await buildRoaGameDay(d, LAUNCH, LAUNCH);
  assert.ok('short' in r && r.eligible === 3, JSON.stringify(r));
  const day = (await readRoaDay(db, LAUNCH))!;
  assert.equal(day.images.length, 0);
  assert.equal((await used(db)).size, 0);
  assert.equal(d.store.files.size, 0, 'copies made for a short day are removed');
  assert.equal(await roaDayToBuild(db, LAUNCH, new Date(MORNING.getTime() + 10 * 60_000)), null, 'not again within the hour');
  assert.equal(await roaDayToBuild(db, LAUNCH, new Date(MORNING.getTime() + 61 * 60_000)), LAUNCH);
  assert.deepEqual(await exportRoaDays(db, null), { days: [] });
  // Its date passes unfilled: missed, never exported.
  const out = await lockRoaDue(db, new Date('2026-12-03T15:00:00Z'));
  assert.deepEqual(out.missed, [LAUNCH]);
});

test('an image that cannot be copied is replaced by the next eligible row', async () => {
  const { db } = await seeded();
  const d = deps(db, { download: async (path) => { if (path.includes(hex(1))) throw new Error('storage 500'); return sourceJpeg(7); } });
  const r = await buildRoaGameDay(d, LAUNCH, LAUNCH);
  assert.ok('images' in r && r.images === 5, JSON.stringify(r));
  const day = (await readRoaDay(db, LAUNCH))!;
  assert.ok(!day.images.some((i) => i.key === `roa:${hex(1)}`));
  assert.match(day.log.map((l) => l.detail).join('\n'), /game copy failed: storage 500/);
  assert.ok(!(await used(db)).has(`roa:${hex(1)}`));
});

test('lock: not exported before 11 pm New York the night before; exported after; never changes', async () => {
  const { db } = await seeded();
  await buildRoaGameDay(deps(db), LAUNCH, LAUNCH);
  assert.deepEqual(await lockRoaDue(db, MORNING), { locked: [], missed: [] });
  assert.deepEqual(await exportRoaDays(db, null), { days: [] }, 'a draft is never exported');
  assert.deepEqual(await lockRoaDue(db, new Date('2026-12-02T03:55:00Z')), { locked: [], missed: [] }, '22:55: still a draft');
  assert.deepEqual(await lockRoaDue(db, NIGHT), { locked: [LAUNCH], missed: [] });
  const out = await exportRoaDays(db, null);
  assert.equal(out.days.length, 1);
  assert.equal(out.days[0]!.dayNumber, 1);
  assert.equal(out.days[0]!.nyDate, LAUNCH);
  // Locked: no build, no pull.
  assert.deepEqual(await buildRoaGameDay(deps(db), LAUNCH, LAUNCH), { skipped: `${LAUNCH} is locked` });
  await assert.rejects(pullRoaImage(db, LAUNCH, out.days[0]!.images[0]!.id, null), /locked/);
  assert.deepEqual(await exportRoaDays(db, null), out);
});

test('pull: the image leaves the draft, its row goes back to the Stories, and the next build fills the slot', async () => {
  const { db } = await seeded();
  const d = deps(db);
  await buildRoaGameDay(d, LAUNCH, LAUNCH);
  const before = (await readRoaDay(db, LAUNCH))!;
  const gone = before.images[2]!;
  const after = await pullRoaImage(db, LAUNCH, gone.id, 'lucas', MORNING, d.store);
  assert.equal(after.images.length, 4);
  assert.ok(!(await used(db)).has(gone.key), 'released to the Story pool');
  assert.deepEqual(d.store.removed, [gone.image.path]);
  assert.equal(await roaDayToBuild(db, LAUNCH, MORNING), LAUNCH);
  await buildRoaGameDay(d, LAUNCH, LAUNCH);
  const filled = (await readRoaDay(db, LAUNCH))!;
  assert.equal(filled.images.length, 5);
  assert.equal(filled.images[2]!.position, 3);
  assert.notEqual(filled.images[2]!.key, gone.key, 'a pulled image is never offered again');
  assert.deepEqual(filled.images.filter((i) => i.position !== 3).map((i) => i.id), before.images.filter((i) => i.position !== 3).map((i) => i.id));
});

test('live: the day goes into the used-photo ledger once its date starts, held until then', async () => {
  const { db } = await seeded();
  await buildRoaGameDay(deps(db), LAUNCH, LAUNCH);
  // Held while waiting: the pending read returns the day's pool files and the real images' source URLs.
  const query = (t: string, p?: unknown[]) => db.query(t, p) as never;
  const hold = await pendingHold(query, MORNING);
  const day = (await readRoaDay(db, LAUNCH))!;
  for (const im of day.images) {
    assert.ok(hold.urls.has(`storage:stories/${im.storagePath}`), `${im.key} held`);
    if (im.truth === 'real') assert.ok(hold.urls.has((im.provenance as { src: string }).src));
    assert.deepEqual(hold.owners.get(`storage:stories/${im.storagePath}`), [{ vertical: 'real_or_ai', id: `game-${LAUNCH}`, idea: null }]);
  }
  await lockRoaDue(db, NIGHT);
  const entries: UsedPhotoEntry[] = [];
  const record = async (e: UsedPhotoEntry[]) => (entries.push(...e), e.length);
  const hash = { read: async () => Buffer.from(''), hash: async () => ({ phash: 'ab'.repeat(8), dhash: 'cd'.repeat(8) }) };
  assert.deepEqual(await goLiveRoaDays(db, query, NIGHT, { record, hash }), [], 'not live before its date');
  assert.deepEqual(await goLiveRoaDays(db, query, DAY_OF, { record, hash }), [LAUNCH]);
  assert.equal(entries.length, 5 + day.images.filter((i) => i.truth === 'real').length);
  assert.ok(entries.every((e) => e.vertical === 'real_or_ai' && e.postId === `game-${LAUNCH}` && e.usedAt.getTime() === DAY_OF.getTime()));
  assert.deepEqual(await goLiveRoaDays(db, query, DAY_OF, { record, hash }), [], 'once');
  assert.ok((await readRoaDay(db, LAUNCH))!.live_at);
  const after = await pendingHold(query, DAY_OF);
  assert.ok(![...after.urls].some((u) => u.includes('roa/candidates')), 'live: the ledger holds it now, not the pending read');
});

test('reveal: the export carries exactly what revealCopy gives the Story frame', async () => {
  const effort = payload(1, 'real', 'animals', 0.9, {}, { payoff: 'effort', reveal: 'Three weeks in a hide for one dive' });
  const camera = payload(2, 'real', 'space', 0.9);
  const prompt = payload(3, 'ai', 'vehicles', 0.9);
  const origin = payload(4, 'ai', 'animals', 0.9, { provenance: { kind: 'dataset', dataset: 'Example', id: 'x1', model: 'some-model' } }, { payoff: 'origin' });
  for (const p of [effort, camera, prompt, origin]) {
    const story = revealCopy(p, 2, { src: 'https://x/y.jpg', credit: '', kind: 'scene' });
    const { role: _role, round: _round, photo: _photo, truth: _truth, subject: _subject, cta: _cta, ...frame } = story;
    assert.deepEqual(revealOf(p), frame, p.c.imageKey);
  }
  assert.deepEqual(revealOf(effort), { payoff: 'effort', line: 'Three weeks in a hide for one dive', proof: revealCopy(effort, 1, { src: '', credit: '', kind: 'scene' }).proof });
  assert.equal(revealOf(prompt).payoff, 'prompt');
  assert.equal(revealOf(origin).receipt!.head, 'Made with');
  assert.equal(revealOf(camera).receipt!.head, 'Shot on');
});

test('export route: 401 without the token, after filters, oldest first, locked only, 60 a call, the contract shape', async () => {
  const { db } = await seeded();
  assert.deepEqual(await roaExportResponse(db, null, null, TOKEN), { status: 401, body: { error: 'Unauthorized' } });
  assert.equal((await roaExportResponse(db, 'Bearer wrong', null, TOKEN)).status, 401);
  assert.equal((await roaExportResponse(db, `Bearer ${TOKEN}`, null, undefined)).status, 401, 'no token set on the server');
  assert.equal((await roaExportResponse(db, `Bearer ${TOKEN}`, '12/02/2026', TOKEN)).status, 400);

  // 63 locked days and one draft, written straight in (the shape the builder stores).
  const img = (d: number, n: number): RoaGameImage => ({
    id: `g_${(d * 10 + n).toString(16).padStart(16, '0')}`, position: n, key: `roa:${hex(d * 10 + n)}`, truth: n % 2 ? 'real' : 'ai', subject: 'animals', twinOf: null, difficulty: 0.5,
    image: { url: `https://project.supabase.co/storage/v1/object/public/roa-game/${d}-${n}.jpg`, width: 1080, height: 1350, focus: { x: 0.5, y: 0.4 }, path: `${d}-${n}.jpg`, bytes: 250_000, quality: 82 },
    reveal: n % 2 ? { payoff: 'camera', receipt: { head: 'Shot on', rows: ['Nikon D7200'] }, proof: 'Kenya, 2019 · Jane Doe' } : { payoff: 'prompt', prompt: 'A quiet harbour', proof: 'Made with gpt-image-2' },
    provenance: { kind: 'generated', model: 'gpt-image-2', prompt: 'A quiet harbour', createdAt: '2026-11-30T00:00:00Z' },
    storagePath: `roa/candidates/${hex(d * 10 + n)}.jpg`,
  });
  const date = (d: number) => new Date(Date.UTC(2027, 0, d)).toISOString().slice(0, 10);
  for (let d = 1; d <= 64; d++) {
    await db.query(
      `INSERT INTO stories.roa_game_days (day_number, ny_date, status, images) VALUES ($1, $2::date, $3, $4::jsonb)`,
      [d, date(d), d === 64 ? 'draft' : 'locked', JSON.stringify([1, 2, 3, 4, 5].map((n) => img(d, n)))],
    );
  }
  const all = (await roaExportResponse(db, `Bearer ${TOKEN}`, null, TOKEN)) as { status: number; body: HubRoaExport };
  assert.equal(all.status, 200);
  assert.equal(all.body.days.length, 60, 'at most 60 a call');
  assert.deepEqual(all.body.days.map((d) => d.dayNumber), Array.from({ length: 60 }, (_, i) => i + 1), 'oldest first');
  const rest = (await roaExportResponse(db, `Bearer ${TOKEN}`, date(60), TOKEN)) as { body: HubRoaExport };
  assert.deepEqual(rest.body.days.map((d) => d.nyDate), [date(61), date(62), date(63)], 'after filters; the draft is left out');

  // The contract: exactly these keys, nothing private (pool key, provenance, file path), and the website's checks pass.
  const seen = new Set<string>();
  for (const day of [...all.body.days, ...rest.body.days]) {
    assert.deepEqual(roaDayProblems(day, seen), [], day.nyDate);
    for (const im of day.images) seen.add(im.id);
    assert.deepEqual(Object.keys(day).sort(), ['dayNumber', 'images', 'nyDate']);
    for (const im of day.images) {
      assert.deepEqual(Object.keys(im).sort(), ['id', 'image', 'position', 'reveal', 'truth']);
      assert.deepEqual(Object.keys(im.image).sort(), ['focus', 'height', 'url', 'width']);
    }
  }
  assert.doesNotMatch(JSON.stringify(all.body), /roa:|provenance|candidates|storagePath|"path"/);
});

test('export: a day failing the website checks is left out; the checks catch each rule', async () => {
  const good = { dayNumber: 3, nyDate: '2026-12-04', images: [1, 2, 3, 4, 5].map((n) => ({ id: `g_${n}`, position: n, image: { url: `https://x.co/${n}.jpg`, width: 1080, height: 1350 }, truth: 'ai', reveal: { payoff: 'origin', receipt: { head: 'Made with', rows: ['m'] }, proof: 'Made with m' } })) };
  assert.deepEqual(roaDayProblems(good), []);
  const bad = (f: (d: typeof good) => void) => {
    const d = structuredClone(good);
    f(d);
    return roaDayProblems(d);
  };
  assert.ok(bad((d) => d.images.pop()).length);
  assert.ok(bad((d) => (d.images[1]!.position = 1)).length);
  assert.ok(bad((d) => (d.images[1]!.id = 'g_1')).length);
  assert.ok(bad((d) => (d.images[1]!.image.url = 'http://x.co/2.jpg')).length);
  assert.ok(bad((d) => (d.images[1]!.image.url = 'https://x.co/1.jpg')).length);
  assert.ok(bad((d) => ((d.images[1]!.image as { focus?: unknown }).focus = { x: 2, y: 0 })).length);
  assert.ok(bad((d) => ((d.images[1]!.reveal as { payoff: string }).payoff = 'camera')).length, 'camera on AI');
  assert.ok(bad((d) => ((d.images[1]!.reveal as { proof: string }).proof = 'x'.repeat(61))).length);
  assert.ok(bad((d) => ((d.images[1]!.reveal as unknown as { payoff: string; line?: string }).payoff = 'effort')).length, 'effort needs a line');
  assert.ok(bad((d) => ((d.images[1]!.reveal as { receipt: { rows: string[] } }).receipt.rows = [''])).length);
  assert.ok(roaDayProblems(good, new Set(['g_3'])).some((p) => /another day/.test(p)));
  // A stored day whose reveal went bad is not exported.
  const row = { day_number: 1, ny_date: '2026-12-02', images: [] as RoaGameImage[] };
  assert.equal(exportRoaDay(row), null);
});

test('supply: images a day that reached the pool over 14 days; seeds and screen fails left out', async () => {
  const { db } = await harnessDb();
  const now = new Date('2026-12-15T15:00:00Z');
  for (let n = 1; n <= 70; n++) await addRow(db, payload(n, 'real', 'animals', 0.5, {}, { writtenOn: `2026-12-${String(1 + (n % 14)).padStart(2, '0')}` }));
  await addRow(db, payload(200, 'real', 'animals', 0.5, {}, { writtenOn: '2026-12-10', seed: true } as Partial<RoaPoolPayload>));
  await addRow(db, payload(201, 'real', 'animals', 0.5, {}, { writtenOn: '2026-11-20' }));
  await db.query(`INSERT INTO stories.roa_archive (key, payload, reason) VALUES ('roa:${hex(300)}', $1::jsonb, 'cap'), ('roa:${hex(301)}', $1::jsonb, 'screen')`, [JSON.stringify({ writtenOn: '2026-12-05' })]);
  const s = await roaSupply(db, now);
  assert.deepEqual({ ...s }, { from: '2026-12-01', to: '2026-12-15', days: 14, reached: 71, perDay: 5.07, low: true });
});

test('the export path is public in the middleware (the route checks the token itself)', () => {
  assert.match(readFileSync('middleware.ts', 'utf8'), /pathname === '\/api\/public\/real-or-ai-game\/days'\) return true/);
});
