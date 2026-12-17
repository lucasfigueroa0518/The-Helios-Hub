/**
 * The Explainers finish (2026-12-17): the AI 101 card (frame 3) is cut out so the definition runs straight into the
 * scene, a hook sound from the approved library lands on the first frame in strict rotation, and the audio is mastered to the shared reel loudness.
 * Offline: pure functions, plus one real ffmpeg run on a tiny synthetic clip (skipped when ffmpeg is missing).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { cardWindow, FINISH_RECORD, finishArgs, finishExplainerVideo, HOOK_CHOICE, jobHook, pickHook, readHookLibrary, secondsBefore, snapToFrame, type Hook } from '@/lib/explainers/render/finish';
import { applyFilter, measureArgs, parseMeasured, REEL_LOUDNESS } from '@/lib/reels/loudness';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ex-finish-'));
const BOARD = (d2 = '5.555s', d3 = '2.603s') =>
  `---\nformat: 1080x1920\n---\n\n## Visual arc\n\n- duration: 99s\n\n## Frame 2 — Quick definition\n\n- duration: ${d2}\n- hold: 0.15s\n\n## Frame 3 — Hand-off\n\n- duration: ${d3}\n\n## Frame 4 — The scene plays\n\n- duration: 13s\n\n## Frame 5 — Settle\n\n- duration: 10s\n`;

test('cut: the AI 101 card (frame 3) sits between the paced end of the definition and the start of the scene', () => {
  assert.equal(secondsBefore(BOARD(), 4), 5.555 + 2.603, 'frames 2 and 3, not the Visual arc section');
  assert.deepEqual(cardWindow(BOARD()), { from: 5.555, to: 5.555 + 2.603 });
  assert.deepEqual(cardWindow(`## Frame 1 — Opener\n- duration: 0.8s\n${BOARD()}`), { from: 0.8 + 5.555, to: 0.8 + 5.555 + 2.603 }, 'an opener stays; only the card goes');
  assert.equal(cardWindow('## Frame 2 — A\n- duration: 5s\n## Frame 3 — B\n- duration: 3s\n'), null, 'no frame after the card');
  assert.equal(cardWindow('## Frame 2 — A\n- duration: 5s\n## Frame 4 — S\n- duration: 3s\n'), null, 'no card frame: nothing to cut');
  assert.equal(secondsBefore('## Frame 2 — A\n- shots: x\n## Frame 4 — S\n- duration: 3s\n', 4), null, 'an earlier frame with no duration');
  // Snapped down to the frame grid: the token reel's cut at 8.158 s lands on frame 244 at 30 fps.
  assert.equal(snapToFrame(8.158, 30), 244 / 30);
  assert.equal(snapToFrame(8.0, 30), 8.0);
  assert.equal(snapToFrame(1, 0), 1, 'an unreadable fps falls back to 30');
});

test('hook: strict rotation by job seq; one library sound per job, kept across re-renders', () => {
  const lib: Hook[] = [{ id: 'a', files: ['a.mp3'] }, { id: 'b', files: ['b.mp3'] }, { id: 'c', files: ['c.mp3'] }];
  assert.deepEqual([40, 41, 42, 43].map((s) => pickHook(lib, s)!.id), ['b', 'c', 'a', 'b'], 'consecutive reels never share a hook');
  assert.equal(pickHook([], 4), null);
  assert.equal(pickHook(lib, null, 'proj')!.id, pickHook(lib, null, 'proj')!.id, 'no seq: stable by the project');
  const dir = tmp();
  assert.equal(jobHook(dir, lib, 41)!.id, 'c');
  assert.equal(jobHook(dir, lib, 99)!.id, 'c', 'a re-render keeps the hook the job already has');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, HOOK_CHOICE), 'utf8')).id, 'c');
});

test('hook library: only approved entries whose files exist; an empty or broken file is no library', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'hit.mp3'), 'x');
  const file = path.join(dir, 'hooks.json');
  fs.writeFileSync(file, JSON.stringify({ hooks: [{ id: 'hit', files: ['hit.mp3'] }, { id: 'gone', files: ['missing.mp3'] }, { id: 'bad' }] }));
  assert.deepEqual(readHookLibrary(file).map((h) => h.id), ['hit']);
  assert.equal(readHookLibrary(file)[0]!.files[0], path.join(dir, 'hit.mp3'));
  fs.writeFileSync(file, '{not json');
  assert.deepEqual(readHookLibrary(file), []);
  assert.deepEqual(readHookLibrary(path.join(dir, 'none.json')), []);
  // The shipped library: Lucas's four picks, every file present.
  assert.deepEqual(readHookLibrary().map((h) => h.id), ['bass-slam', 'swell-bass-hit', 'whoosh-bass-slam', 'shutter-bass-slam']);
});

test('finish args: picture and sound lose the same card window, faded at the splice; the hook mixes on the first frame', () => {
  const a = finishArgs({ raw: 'raw.mp4', out: 'out.mp4', cut: { from: 4.9, to: 7.0667 }, hook: { files: ['h1.mp3', 'h2.mp3'], gainsDb: [-2, 3.5] } });
  const f = a[a.indexOf('-filter_complex') + 1]!;
  assert.match(f, /\[0:v\]trim=end=4\.9000,setpts=PTS-STARTPTS\[v0\];\[0:v\]trim=start=7\.0667,setpts=PTS-STARTPTS\[v1\]/);
  assert.match(f, /\[0:a\]atrim=end=4\.9000,.*afade=t=out:st=4\.8800:d=0\.02\[a0\]/);
  assert.match(f, /\[0:a\]atrim=start=7\.0667,.*afade=t=in:d=0\.02\[a1\]/);
  assert.match(f, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[v\]\[bed\]/);
  assert.match(f, /\[1:a\].*volume=-2\.00dB\[h0\];\[2:a\].*volume=3\.50dB\[h1\]/);
  assert.match(f, /\[bed\]\[h0\]\[h1\]amix=inputs=3:normalize=0:duration=first,alimiter=limit=0\.95\[a\]/);
  assert.deepEqual(a.filter((x) => x.endsWith('.mp3')), ['h1.mp3', 'h2.mp3']);
  const none = finishArgs({ raw: 'raw.mp4', out: 'out.mp4', cut: null, hook: null });
  assert.equal(none[none.indexOf('-filter_complex') + 1]!, '[0:v]null[v];[0:a]aresample=48000,aformat=channel_layouts=stereo[bed];[bed]anull[a]');
});

test('loudness: -13 LUFS, -1.5 dBTP; two passes, exact gain plus a limiter, one dynamic pass without a measurement', () => {
  assert.deepEqual(REEL_LOUDNESS, { I: -13, TP: -1.5, LRA: 11 });
  assert.ok(measureArgs('v.mp4').includes('loudnorm=I=-13:TP=-1.5:LRA=11:print_format=json'));
  const out = `[Parsed_loudnorm_0 @ x]\n{\n\t"input_i" : "-17.52",\n\t"input_tp" : "-1.61",\n\t"input_lra" : "4.00",\n\t"input_thresh" : "-27.9",\n\t"output_i" : "-13.0",\n\t"target_offset" : "0.12"\n}\n`;
  const m = parseMeasured(out)!;
  assert.equal(m.input_i, '-17.52');
  assert.equal(applyFilter(m), 'volume=4.52dB,alimiter=limit=0.7943:attack=1:release=50:level=false', 'the exact gain to -13, then a limiter at -2 dBFS');
  assert.equal(parseMeasured('no json here'), null);
  assert.equal(applyFilter(null), 'loudnorm=I=-13:TP=-1.5:LRA=11');
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('finish end to end: the card is cut out, the hook lands, the audio is mastered, and nothing is cut twice', { skip: !hasFfmpeg && 'ffmpeg missing' }, () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'renders'));
  const video = path.join(dir, 'renders', 'video.mp4');
  const mk = (args: string[]) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]).status, 0);
  mk(['-f', 'lavfi', '-i', 'testsrc=size=90x160:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=10', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  const hook = path.join(dir, 'hit.wav');
  mk(['-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.3', hook]);
  fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), BOARD('2.5s', '1.5s'));
  const r = finishExplainerVideo(dir, { seq: 7, library: [{ id: 'hit', files: [hook] }] });
  assert.equal(r.finished, true, r.warnings.join('; '));
  assert.deepEqual(r.cut, { from: 2.5, to: 4 });
  assert.equal(r.hook, 'hit');
  assert.equal(r.mastered, true);
  const dur = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]).stdout.toString());
  assert.ok(Math.abs(dur - 8.5) < 0.15, `10 s minus the 1.5 s card, got ${dur}`);
  assert.ok(fs.existsSync(path.join(dir, 'renders', 'video.raw.mp4')), 'the uncut render is kept');
  const size = fs.statSync(video).size;
  const again = finishExplainerVideo(dir, { seq: 7, library: [{ id: 'hit', files: [hook] }] });
  assert.equal(again.finished, true);
  assert.equal(fs.statSync(video).size, size, 'a finished video is not cut twice');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, FINISH_RECORD), 'utf8')).hook, 'hit');
});

test('finish fails open: no card and no hook only masters; a failed cut restores the render', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'renders'));
  const video = path.join(dir, 'renders', 'video.mp4');
  fs.writeFileSync(video, 'mp4');
  fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), '## Frame 2 — A\n- duration: 5s\n');
  const r = finishExplainerVideo(dir, { seq: 1, library: [], run: () => ({ status: 1, stdout: '', stderr: 'no ffmpeg' }) });
  assert.equal(r.finished, false);
  assert.match(r.warnings[0]!, /no AI 101 card/);
  assert.equal(fs.readFileSync(video, 'utf8'), 'mp4', 'a failed master leaves the render');
  fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), BOARD());
  const failing = () => ({ status: 1, stdout: '', stderr: 'boom' });
  const r2 = finishExplainerVideo(dir, { seq: 1, library: [], run: failing });
  assert.equal(r2.finished, false);
  assert.ok(r2.warnings.some((w) => /cut and hook failed/.test(w)) && r2.warnings.some((w) => /no approved sound/.test(w)));
  assert.equal(fs.readFileSync(video, 'utf8'), 'mp4', 'the render is back where it was');
});
