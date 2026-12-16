import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isReelVideoKey, REEL_SPEED, speedArgs, speedUpReel, withReelSpeed } from '@/lib/explainers/reel-speed';
import type { ArtifactStore } from '@/lib/explainers/storage';

test('the speed is 1.15×', () => assert.equal(REEL_SPEED, 1.15));

test('only reel videos match: the render and a revision render', () => {
  assert.ok(isReelVideoKey('jobs/abc/video.mp4'));
  assert.ok(isReelVideoKey('jobs/abc/video.rev1a2b3c4d.mp4'));
  for (const k of ['jobs/abc/contact-sheet.jpg', 'jobs/abc/transcript.jsonl', 'jobs/abc/voice.mp4', 'jobs/abc/video.orig-1x.mp4', 'jobs/abc/video.mp4.json']) {
    assert.ok(!isReelVideoKey(k), k);
  }
});

test('picture and voice are both sped up, frame rate kept', () => {
  const args = speedArgs('in.mp4', 'out.mp4', { fps: '30/1', audio: true }).join(' ');
  assert.match(args, /setpts=PTS\/1\.15,fps=30\/1\[v\]/);
  assert.match(args, /atempo=1\.15\[a\]/);
  assert.match(args, /-map \[a\]/);
  const silent = speedArgs('in.mp4', 'out.mp4', { fps: '30/1', audio: false }).join(' ');
  assert.doesNotMatch(silent, /atempo|\[a\]|-c:a/);
});

function fakeStore(): ArtifactStore & { puts: [string, string][] } {
  const puts: [string, string][] = [];
  return { puts, put: async (key, file) => { puts.push([key, file]); return { storagePath: key, bytes: 1 }; }, localPath: (k) => k };
}

test('the store speeds up a reel video and passes every other file through', async () => {
  const inner = fakeStore();
  const store = withReelSpeed(inner, { speedUp: (f) => `${f}.fast` });
  await store.put('jobs/j/video.mp4', '/w/renders/video.mp4');
  await store.put('jobs/j/video.rev12345678.mp4', '/w/renders/video.mp4');
  await store.put('jobs/j/contact-sheet.jpg', '/w/snapshots/contact-sheet.jpg');
  assert.deepEqual(inner.puts, [
    ['jobs/j/video.mp4', '/w/renders/video.mp4.fast'],
    ['jobs/j/video.rev12345678.mp4', '/w/renders/video.mp4.fast'],
    ['jobs/j/contact-sheet.jpg', '/w/snapshots/contact-sheet.jpg'],
  ]);
});

test('a failed speed-up never blocks the reel: it is stored at 1×', async () => {
  const inner = fakeStore();
  const errors: string[] = [];
  const original = console.error;
  console.error = (m: string) => errors.push(m);
  try {
    await withReelSpeed(inner, { speedUp: () => { throw new Error('boom'); } }).put('jobs/j/video.mp4', '/w/renders/video.mp4');
  } finally {
    console.error = original;
  }
  assert.deepEqual(inner.puts, [['jobs/j/video.mp4', '/w/renders/video.mp4']]);
  assert.match(errors.join('\n'), /reel_speed_failed/);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;

test('a real clip comes out 1.15× shorter with its sound', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-speed-'));
  const src = path.join(dir, 'video.mp4');
  const make = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=108x192:rate=30:duration=2.3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src]);
  assert.equal(make.status, 0, String(make.stderr));
  const out = speedUpReel(src);
  assert.equal(out, path.join(dir, 'video.speed.mp4'));
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,r_frame_rate', '-of', 'json', out], { encoding: 'utf8' });
  const info = JSON.parse(probe.stdout);
  assert.ok(Math.abs(Number(info.format.duration) - 2.3 / 1.15) < 0.08, `duration ${info.format.duration}`);
  assert.ok(info.streams.some((s: { codec_type: string }) => s.codec_type === 'audio'));
  assert.equal(info.streams.find((s: { codec_type: string }) => s.codec_type === 'video').r_frame_rate, '30/1');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('AI Drama stores at 1.1× and re-fits the sped file before storing', async () => {
  const { DRAMA_REEL_SPEED } = await import('@/lib/reel-ai-drama/reel-speed');
  assert.equal(DRAMA_REEL_SPEED, 1.1);
  const inner = fakeStore();
  const order: string[] = [];
  const store = withReelSpeed(inner, { speed: 1.1, speedUp: (f) => (order.push(`speed ${f}`), `${f}.fast`), after: (f) => void order.push(`fit ${f}`) });
  await store.put('reel-ai-drama/jobs/j/video.mp4', '/w/renders/video.mp4');
  await store.put('reel-ai-drama/jobs/j/SCRIPT.md', '/w/SCRIPT.md');
  assert.deepEqual(order, ['speed /w/renders/video.mp4', 'fit /w/renders/video.mp4.fast']);
  assert.deepEqual(inner.puts.map(([, f]) => f), ['/w/renders/video.mp4.fast', '/w/SCRIPT.md']);
});

test('a real clip at 1.1× comes out 1.1× shorter', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-speed-'));
  const src = path.join(dir, 'video.mp4');
  const make = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=108x192:rate=30:duration=2.2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.2', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src]);
  assert.equal(make.status, 0, String(make.stderr));
  const out = speedUpReel(src, undefined, 1.1);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' });
  assert.ok(Math.abs(Number(probe.stdout) - 2.2 / 1.1) < 0.08, `duration ${probe.stdout}`);
  fs.rmSync(dir, { recursive: true, force: true });
});
