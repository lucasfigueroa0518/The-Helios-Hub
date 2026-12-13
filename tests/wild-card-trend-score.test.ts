/**
 * Wild Card Trend node, free half: the free rules, the lazy duration walk, the score math (a
 * hand-checked example), the fact sheet, and the media helpers on a tiny local video. Offline only.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import sharp from 'sharp';

import { buildFactSheet } from '@/lib/wild-card/trend/facts';
import { checkTools, durationProbe, extractFrames, probeDuration, savePostImages } from '@/lib/wild-card/trend/media';
import { applyFreeRules, applyRules, walkDurations } from '@/lib/wild-card/trend/rules';
import { median, normalCdf, rankForCut, scoreAll, scorePost } from '@/lib/wild-card/trend/score';
import type { Post } from '@/lib/wild-card/trend/types';

const NOW = new Date('2026-12-05T06:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

function post(over: Partial<Post>): Post {
  return {
    id: 'ig:X',
    shortcode: 'X',
    permalink: 'https://www.instagram.com/p/X/',
    username: 'page',
    source: 'watchlist',
    lane: 'page',
    format: 'photo',
    takenAt: daysAgo(3),
    caption: '',
    likes: 100,
    comments: 10,
    views: null,
    followers: 1000,
    durationS: null,
    isPaid: null,
    isCollab: null,
    audio: null,
    accountKind: null,
    media: [{ kind: 'image', url: 'https://cdn/x.jpg' }],
    thumbnailUrl: null,
    ...over,
  };
}
const reel = (over: Partial<Post>) => post({ format: 'reel', media: [{ kind: 'video', url: 'https://cdn/x.mp4', durationS: null }], ...over });
const reasonOf = (p: Post) => {
  const r = applyFreeRules(p, NOW);
  return r.outcome === 'reject' ? r.rejection.reason : r.outcome === 'wait' ? 'wait' : r.needsDuration ? 'keep:needs-duration' : r.commentsOnly ? 'keep:comments-only' : 'keep';
};

// ---------- free rules ----------

test('rules: age, paid, likes hidden', () => {
  assert.equal(reasonOf(post({})), 'keep');
  assert.equal(reasonOf(post({ takenAt: daysAgo(31) })), 'older-than-30d');
  assert.equal(reasonOf(post({ takenAt: daysAgo(29.9) })), 'keep');
  assert.equal(reasonOf(post({ takenAt: daysAgo(0.5) })), 'wait', 'under 24 h waits a night');
  assert.equal(reasonOf(post({ isPaid: true })), 'paid');
  assert.equal(reasonOf(post({ isPaid: null })), 'keep', 'unknown paid status is kept');
  assert.equal(reasonOf(post({ likes: null })), 'keep:comments-only', 'likes hidden → comments only');
  assert.equal(reasonOf(post({ likes: null, comments: null })), 'likes-hidden');
  // A rejection beats waiting: an old-format reel under 24 h that is too long never comes back.
  assert.equal(reasonOf(reel({ takenAt: daysAgo(0.2), durationS: 30 })), 'reel-over-10s');
});

test('rules: the 10-second rule for reels and carousel video slides', () => {
  assert.equal(reasonOf(reel({ durationS: 9.9 })), 'keep');
  assert.equal(reasonOf(reel({ durationS: 10 })), 'keep');
  assert.equal(reasonOf(reel({ durationS: 10.4 })), 'reel-over-10s');
  assert.equal(reasonOf(reel({ media: [{ kind: 'video', url: null, durationS: 12 }] })), 'reel-over-10s', 'media duration counts');
  assert.equal(reasonOf(reel({})), 'keep:needs-duration');
  assert.equal(reasonOf(reel({ media: [{ kind: 'video', url: null, durationS: null }] })), 'reel-no-file');
  const car = (media: Post['media']) => post({ format: 'carousel', media });
  assert.equal(reasonOf(car([{ kind: 'image', url: 'a' }, { kind: 'image', url: 'b' }])), 'keep');
  assert.equal(reasonOf(car([{ kind: 'image', url: 'a' }, { kind: 'video', url: 'v', durationS: 14 }])), 'carousel-video-over-10s');
  assert.equal(reasonOf(car([{ kind: 'image', url: 'a' }, { kind: 'video', url: null, durationS: null }])), 'carousel-video-no-file');
  assert.equal(reasonOf(car([{ kind: 'video', url: 'v', durationS: 4 }, { kind: 'video', url: 'w', durationS: null }])), 'keep:needs-duration');

  const r = applyRules([post({ id: 'a' }), post({ id: 'b', isPaid: true }), post({ id: 'c', takenAt: daysAgo(0.1) }), reel({ id: 'd' })], NOW);
  assert.deepEqual(r.passed.map((p) => p.id), ['a', 'd']);
  assert.deepEqual(r.waiting.map((p) => p.id), ['c']);
  assert.deepEqual(r.rejected, [{ postId: 'b', stage: 'rules', reason: 'paid' }]);
});

test('walkDurations: probes lazily in score order and stops once N have passed', async () => {
  const lengths: Record<string, number | null> = { r1: 25, r2: 6, r4: 8, r5: 3, r6: 2 };
  const ranked = [
    reel({ id: 'r1' }), // probe → 25 s → out
    reel({ id: 'r2' }), // probe → 6 s → in
    post({ id: 'p3' }), // photo → in, no probe
    reel({ id: 'r4', durationS: 7 }), // known → in, no probe
    reel({ id: 'r5' }), // never reached
    reel({ id: 'r6' }),
  ];
  const probed: string[] = [];
  const probe = async (p: Post) => {
    probed.push(p.id);
    return { ...p, durationS: lengths[p.id] ?? null, media: [{ ...p.media[0], file: `/tmp/${p.id}.mp4`, durationS: lengths[p.id] ?? null }] };
  };
  const out = await walkDurations(ranked, probe, { need: 3 });
  assert.deepEqual(out.passed.map((p) => p.id), ['r2', 'p3', 'r4']);
  assert.deepEqual(probed, ['r1', 'r2'], 'only two downloads');
  assert.equal(out.probed, 2);
  assert.deepEqual(out.rejected.map((r) => [r.postId, r.reason]), [['r1', 'reel-over-10s']]);
  assert.equal(out.passed[0].durationS, 6);

  // Same final set as filtering everything first.
  const eager = (await walkDurations(ranked, probe, { need: Infinity })).passed.slice(0, 3).map((p) => p.id);
  assert.deepEqual(eager, ['r2', 'p3', 'r4']);

  const failing = await walkDurations([reel({ id: 'bad' }), reel({ id: 'none' })], async (p) => {
    if (p.id === 'bad') throw new Error('HTTP 403');
    return p; // ffprobe read nothing
  });
  assert.deepEqual(failing.rejected.map((r) => [r.postId, r.reason]), [['bad', 'download-failed'], ['none', 'duration-unreadable']]);
});

// ---------- score ----------

test('score: hand-checked example (log space, robust z, shrink, percentile, bonuses)', () => {
  // Engagements 99, 199, 399, 799, 3999 → log(e + 1) = ln 100, ln 200, ln 400, ln 800, ln 4000.
  const page = [
    post({ id: 'a', likes: 99, comments: 0 }),
    post({ id: 'b', likes: 199, comments: 0 }),
    post({ id: 'c', likes: 396, comments: 1 }),
    post({ id: 'd', likes: 799, comments: 0 }),
    post({ id: 'e', likes: 3000, comments: 333, takenAt: daysAgo(2), username: 'duolingo' }),
  ];
  const s = scorePost(page[4], page, { now: NOW, love: true });
  // median = ln 400; deviations ln4, ln2, 0, ln2, ln10 → MAD = ln 2; spread = 1.48 ln 2 = 1.02586.
  // z = ln(4000/400) / (1.48 ln 2) = 2.302585 / 1.025858 = 2.24455; n = 5 → × 5/15 → 0.74818.
  // Φ(0.74818) ≈ 0.77282 → 77.28; +5 fresh (2 days) +5 love → 87.28. × usual = 3999 / 399.
  assert.equal(s.engagement, 3999);
  assert.ok(Math.abs(s.value - Math.log(4000)) < 1e-9);
  assert.equal(s.baselineN, 5);
  assert.ok(Math.abs(s.baselineMedian - Math.log(400)) < 1e-9);
  assert.ok(Math.abs(s.z - 2.24455) < 1e-4);
  assert.ok(Math.abs(s.shrunkZ - 0.74818) < 1e-4);
  assert.ok(Math.abs(s.percentile - 77.28) < 0.02, `percentile ${s.percentile}`);
  assert.equal(s.freshBonus, 5);
  assert.equal(s.loveBonus, 5);
  assert.ok(Math.abs(s.score - 87.28) < 0.02);
  assert.ok(Math.abs(s.timesUsual! - 3999 / 399) < 1e-9);
  assert.equal(s.aboveMedian, true);
  assert.equal(s.basis, 'engagement');

  // The median post: z 0 → percentile 50, not above the median; 9 days old → no fresh bonus.
  const mid = scorePost({ ...page[2], takenAt: daysAgo(9) }, page, { now: NOW, love: false });
  assert.equal(mid.z, 0);
  assert.ok(Math.abs(mid.percentile - 50) < 1e-6);
  assert.equal(mid.aboveMedian, false);
  assert.equal(mid.freshBonus, 0);
  assert.ok(Math.abs(mid.score - 50) < 1e-6);

  // Thin evidence: the same jump against 25 posts keeps 25/35 of the z instead of 5/15.
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7 && Math.abs(normalCdf(1.96) - 0.975) < 1e-3);
  assert.equal(median([3, 1, 2, 10]), 2.5);
});

test('score: search lanes use per-follower values; likes hidden falls back to comments', () => {
  const pool = [
    { id: 'a', likes: 100, comments: 0, followers: 1000 },
    { id: 'b', likes: 1000, comments: 0, followers: 100_000 },
    { id: 'c', likes: 50, comments: 0, followers: null }, // no followers: left out of a per-follower baseline
  ];
  const sc = post({ id: 'n', username: 'someone', source: 'sc-hashtag', lane: '#ai', likes: 999, comments: 0, followers: 1000 });
  const s = scorePost(sc, [...pool, sc], { now: NOW, love: false });
  assert.equal(s.basis, 'engagement-per-follower');
  assert.equal(s.baselineN, 3);
  assert.ok(Math.abs(s.value - Math.log(1000 / 1000)) < 1e-9);
  assert.equal(s.aboveMedian, true);

  const noFollowers = scorePost({ ...sc, followers: null }, [...pool, { ...sc, followers: null }], { now: NOW, love: false });
  assert.equal(noFollowers.basis, 'engagement');
  assert.equal(noFollowers.baselineN, 4);

  const hidden = post({ id: 'h', likes: null, comments: 40 });
  const page = [post({ id: '1', comments: 5 }), post({ id: '2', comments: 10 }), post({ id: '3', comments: 20 }), hidden];
  const hs = scorePost(hidden, page, { now: NOW, love: false });
  assert.equal(hs.basis, 'comments');
  assert.equal(hs.engagement, 120);
  assert.equal(hs.baselineN, 4);
  assert.ok(Math.abs(hs.timesUsual! - 120 / 45) < 1e-9, 'median of 15, 30, 60, 120');

  const all = scoreAll([sc, hidden], { '#ai': [...pool, sc], page }, { now: NOW, lovePages: new Set(['page']) });
  assert.equal(all[1].loveBonus, 5);
  assert.equal(all[0].loveBonus, 0);
  const mk = (postId: string, score: number, aboveMedian = true) => ({ ...all[0], postId, score, aboveMedian });
  assert.deepEqual(rankForCut([mk('b', 60), mk('low', 99, false), mk('a', 80)]).map((x) => x.postId), ['a', 'b'], 'below-median posts are never picked');
});

// ---------- facts ----------

test('fact sheet', () => {
  const page = [post({ id: 'a', likes: 99, comments: 0 }), post({ id: 'b', likes: 399, comments: 0 }), post({ id: 'c', likes: 3999, comments: 0 })];
  const car = post({
    id: 'c',
    likes: 3999,
    comments: 0,
    format: 'carousel',
    takenAt: daysAgo(2.04),
    audio: null,
    isCollab: false,
    media: [{ kind: 'image', url: 'a' }, { kind: 'video', url: 'v', durationS: 6.26 }, { kind: 'image', url: 'b' }],
  });
  const s = scorePost(car, page, { now: NOW, love: false });
  const f = buildFactSheet(car, s, NOW);
  assert.equal(f.postId, 'c');
  assert.equal(f.username, 'page');
  assert.equal(f.followers, 1000);
  assert.equal(f.usualEngagement, 399);
  assert.equal(f.timesUsual, 10.02);
  assert.equal(f.ageDays, 2);
  assert.equal(f.format, 'carousel');
  assert.equal(f.slideCount, 3);
  assert.equal(f.durationS, 6.3);
  assert.equal(f.isCollab, false);
  assert.equal(f.score, Math.round(s.score * 10) / 10);
  assert.equal(buildFactSheet(reel({ durationS: 7.04 }), s, NOW, { usualEngagement: null }).durationS, 7);
});

// ---------- media (local ffmpeg, no network) ----------

test('media: probe, frames and JPEGs ≤ 1568 px from a local 4 s video', async (t) => {
  const tools = await checkTools();
  if (!tools.ffmpeg || !tools.ffprobe) return t.skip('ffmpeg/ffprobe not installed');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-media-'));
  const video = path.join(dir, 'src.mp4');
  await promisify(execFile)('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1080x1920:rate=10:duration=4', '-pix_fmt', 'yuv420p', video]);
  const d = await probeDuration(video);
  assert.ok(d && Math.abs(d - 4) < 0.2);
  const frames = await extractFrames(video, path.join(dir, 'f'), { count: 5, durationS: d });
  assert.equal(frames.length, 5);
  const meta = await sharp(frames[0]).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.ok(Math.max(meta.width!, meta.height!) <= 1568);

  // savePostImages with a stub fetch serving local bytes: a reel (5 frames) and a 12-slide carousel (capped at 10).
  const bigPng = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } }).png().toBuffer();
  const vid = await readFile(video);
  const fetchImpl = (async (url: string) =>
    String(url).endsWith('.mp4')
      ? new Response(vid, { headers: { 'content-type': 'video/mp4' } })
      : new Response(bigPng, { headers: { 'content-type': 'image/png' } })) as typeof fetch;
  const runDir = path.join(dir, 'run');
  const r = await savePostImages(reel({ id: 'ig:R1' }), { runDir, fetchImpl });
  assert.equal(r.images.files.length, 5);
  assert.ok(r.post.durationS && Math.abs(r.post.durationS - 4) < 0.2);
  assert.ok(r.images.files[0].includes(path.join('media', 'ig_R1')));

  const slides = Array.from({ length: 12 }, (_, i) => ({ kind: 'image' as const, url: `https://cdn/${i}.png` }));
  const c = await savePostImages(post({ id: 'ig:C1', format: 'carousel', media: slides }), { runDir, fetchImpl });
  assert.equal(c.images.files.length, 10);
  const m = await sharp(c.images.files[0]).metadata();
  assert.equal(m.format, 'jpeg');
  assert.equal(m.width, 1568);

  const probed = await durationProbe({ runDir, fetchImpl })(reel({ id: 'ig:R2' }));
  assert.ok(probed.media[0].file && probed.durationS! > 3.8);
});
