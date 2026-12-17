/**
 * Remaster a made Explainers reel that has only its video (no project folder): the same system a new reel
 * gets, applied to the picture as it is (Lucas, 2026-12-17). No model.
 *
 *   1. the finish (finish.ts finishArgs): the AI Lesson card (frame 3) cut out where the captions put it,
 *      snapped to the picture's own cuts, and the hook sound on the first frame;
 *   2. the energy layer (hook.js) on every frame but the close, in "video mode": each frame's score is
 *      made the way layer.mjs makes one (frameScore), from what code measures in the video: its motion
 *      peaks are the hits (the strongest after the frame's first 40% is its impact, its peak), its big
 *      whole-picture changes are its shot changes, and where the motion is gives each moment its spot.
 *      The camera moves the whole frame as one piece, captions and cards with it (a still copy of the
 *      caption band over a moving picture doubled and cut every card that crossed its edge, 2026-12-17:
 *      words are never doubled, ghosted or cut). Its moves are a quarter of the editable reels' and
 *      never show the frame's edge (VIDEO_CAM); no tilt (HyperFrames draws no video under a CSS 3D
 *      transform). The layer's hits stay out of the caption band. The close
 *      (no captions in these reels) is found as the white end card the reel ends on, and keeps no layer;
 *   3. the layer's sounds (scoreSound: whooshes, clicks, word ticks, the peaks' hits and chimes) mixed
 *      over the reel's own mix from the shared SFX library, then -13 LUFS.
 * The reel is already at reel speed (the stored video.mp4): times from the captions (1x) are divided
 * by REEL_SPEED, and nothing is sped again.
 *
 *   npx tsx --env-file=.env.local scripts/explainers_remaster_video.ts --video v.mp4 --captions caption_groups.json
 *     --out <dir> [--seq n]
 *
 * Writes <out>/reel.mp4 and <out>/work. Never touches the database or the bucket.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { HYPERFRAMES_ENV, WORLD_KIT_DIR } from '@/lib/explainers/render/workspace';
import { finishArgs, hookGainDb, pickHook, readHookLibrary } from '@/lib/explainers/render/finish';
import { REEL_SPEED } from '@/lib/explainers/reel-speed';
import { masterLoudness } from '@/lib/reels/loudness';
import { CENTER, MAX_MOMENTS, MIN_GAP, scoreSound } from '../explainers/world-kit/hook-plan.mjs';
import { frameScore, layerEvents, spotAt } from '../explainers/world-kit/layer.mjs';
import { eventsToCues, loadCatalog, mixArgs, resolveCues } from '../explainers/world-kit/sound.mjs';
import { soundShape } from '../explainers/world-kit/sync.mjs';
import { SFX_DIR } from '../explainers/design/sfx/library.mjs';

const RUNTIME = process.env.HOOK_RUNTIME ?? path.join(process.cwd(), 'explainers', 'runtime', 'node_modules');
const HF_BIN = path.join(RUNTIME, '.bin', 'hyperframes');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const run = (cmd: string, args: string[], o: { cwd?: string } = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...HYPERFRAMES_ENV }, ...o });
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(' ')} exited ${r.status}: ${(r.stderr || r.stdout || '').slice(-800)}`);
  return r;
};

/** The measuring size (as sync.mjs) and the change that counts (grey levels). */
const MW = 135, MH = 240, DELTA = 12;
/** A whole-picture change (a shot change): this share of the pixels. */
const SHOT = 0.35;
/** The caption band burned in at the top (px): the layer's hits land below it. */
const BAND = 580;
/** The video camera's share of the editable reels' moves, and its most zoom. */
const VIDEO_CAM = { share: 0.25, maxZoom: 1.04 };

type Measure = { fps: number; curve: number[]; where: ([number, number, number] | null)[]; luma: number[] };

/** Every frame's changed pixels (vs the frame before), where they are (frame px), and its mean grey. */
function measure(video: string): Measure {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=30,scale=${MW}:${MH},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
  const buf = r.stdout as Buffer;
  const size = MW * MH;
  const frames = Math.floor(buf.length / size);
  const curve: number[] = [], where: Measure['where'] = [], luma: number[] = [];
  const k = 1080 / MW;
  for (let f = 0; f < frames; f++) {
    const o = f * size;
    let sum = 0, n = 0, sx = 0, sy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < size; i++) {
      const v = buf[o + i]!;
      sum += v;
      if (f > 0 && Math.abs(v - buf[o - size + i]!) > DELTA) {
        const x = i % MW, y = Math.floor(i / MW);
        n++; sx += x; sy += y; sxx += x * x; syy += y * y;
      }
    }
    luma.push(sum / size);
    curve.push(n);
    if (n) { const cx = sx / n, cy = sy / n; where.push([Math.round((cx + 0.5) * k), Math.round((cy + 0.5) * k), Math.round(Math.sqrt(Math.max(0, sxx / n - cx * cx + (syy / n - cy * cy))) * k)]); }
    else where.push(null);
  }
  return { fps: 30, curve, where, luma };
}

/** The biggest change between a and b (s): the picture's own cut there; null when there is none. */
function cutIn(m: Measure, a: number, b: number): number | null {
  let best = -1, at = -1;
  for (let i = Math.max(1, Math.floor(a * 30)); i <= Math.min(m.curve.length - 1, Math.ceil(b * 30)); i++) if (m.curve[i]! > best) { best = m.curve[i]!; at = i; }
  return at > 0 && best > MW * MH * 0.15 ? at / 30 : null;
}

type Group = { frame: number; words: { text: string; start: number; end: number }[] };

(async () => {
  const video = path.resolve(arg('--video')!);
  const groups = (JSON.parse(fs.readFileSync(arg('--captions')!, 'utf8')) as { groups: Group[] }).groups;
  const out = path.resolve(arg('--out')!);
  const work = path.join(out, 'work');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const seq = arg('--seq') != null ? Number(arg('--seq')) : null;

  // ── where each frame is, at reel speed ───────────────────────────────────────────────────
  const words = new Map<number, { text: string; start: number; end: number }[]>();
  for (const g of groups) for (const w of g.words) words.set(g.frame, [...(words.get(g.frame) ?? []), { text: w.text, start: w.start / REEL_SPEED, end: w.end / REEL_SPEED }]);
  const nums = [...words.keys()].sort((a, b) => a - b);
  const first = (k: number) => words.get(k)![0]!.start;
  const last = (k: number) => words.get(k)!.at(-1)!.end;
  const src = measure(video);
  const srcDur = src.curve.length / 30;
  // The captions' clock can run behind the video (a reel whose opener was cut after its captions were
  // timed): the offset is measured, as the median gap between where the captions put each frame change
  // and the picture's nearest whole-picture cut.
  const cuts = src.curve.map((n, i) => (n > MW * MH * 0.25 ? i / 30 : -1)).filter((t) => t >= 0);
  const gaps = nums.slice(1).map((k, i) => {
    const b = (last(nums[i]!) + first(k)) / 2;
    const c = cuts.reduce((best, t) => (Math.abs(t - b) < Math.abs(best - b) ? t : best), Infinity);
    return Math.abs(c - b) < 1.5 ? b - c : null;
  }).filter((g): g is number => g != null).sort((a, b) => a - b);
  const offset = gaps.length ? r3(gaps[Math.floor(gaps.length / 2)]!) : 0;
  if (offset) for (const [k, list] of words) words.set(k, list.map((w) => ({ ...w, start: Math.max(0, w.start - offset), end: Math.max(0, w.end - offset) })));
  console.log(`captions run ${offset}s behind the video (${gaps.length} frame changes matched)`);

  // ── 1. the finish: the card out, the hook sound in ───────────────────────────────────────
  let cut: { from: number; to: number } | null = null;
  if (words.has(3) && words.has(2)) {
    const after = nums.find((k) => k > 3);
    const from = cutIn(src, last(2) - 0.1, first(3) + 0.1) ?? r3((last(2) + first(3)) / 2);
    const to = after ? cutIn(src, last(3), first(after) + 0.1) ?? r3((last(3) + first(after)) / 2) : null;
    if (to != null && to > from) cut = { from: r3(Math.round(from * 30) / 30), to: r3(Math.round(to * 30) / 30) };
  }
  const hook = pickHook(readHookLibrary(), seq, video);
  const finished = path.join(work, 'source.mp4');
  run('ffmpeg', finishArgs({ raw: video, out: finished, cut, hook: hook ? { files: hook.files, gainsDb: hook.files.map((f) => hookGainDb(f)) } : null }));
  const shift = (t: number) => (cut && t >= cut.to ? t - (cut.to - cut.from) : t);
  console.log(`cut ${JSON.stringify(cut)}, hook ${hook?.id ?? 'none'}`);

  // ── 2. the frames on the finished clock, and each one's score ────────────────────────────
  const m = measure(finished);
  const dur = r3(m.curve.length / 30);
  const kept = nums.filter((k) => k !== 3);
  const starts = kept.map((k, i) => {
    if (i === 0) return 0;
    if (kept[i - 1] === 2 && cut) return cut.from;
    const s = shift(first(k));
    return cutIn(m, shift(last(kept[i - 1]!)), s + 0.1) ?? Math.max(0, s - 0.15);
  });
  // the close: the white end card the reel ends on, when the captions do not name it (they step aside there)
  if (!kept.includes(8)) {
    let i = m.luma.length - 1;
    while (i > 0 && m.luma[i]! > 239) i--; // the card is white (about 242-245); the paper ground before it is about 230-236
    const from = r3((i + 1) / 30);
    if (dur - from > 1 && from > starts.at(-1)! + 1) { kept.push(8); starts.push(cutIn(m, from - 0.4, from + 0.2) ?? from); }
  }
  const segs = kept.map((k, i) => {
    const start = r3(starts[i]!), end = r3(starts[i + 1] ?? dur), len = r3(end - start);
    const slice = { fps: 30, curve: m.curve.slice(Math.round(start * 30), Math.round(end * 30) + 1), where: m.where.slice(Math.round(start * 30), Math.round(end * 30) + 1) };
    const mid = m.luma[Math.round(((start + end) / 2) * 30)] ?? 200;
    if (k === 8) return { frame: k, start, end, dark: mid < 90, S: null, sound: [] as { t: number; kind: string }[] };
    // the hits: the frame's motion peaks (the strongest MAX_MOMENTS, MIN_GAP apart); its whole-picture changes are shots
    const med = [...slice.curve].sort((a, b) => a - b)[Math.floor(slice.curve.length / 2)] ?? 0;
    const peaks: { t: number; n: number }[] = [];
    const shots: { at: number; kind: string }[] = [];
    for (let i = 3; i < slice.curve.length - 1; i++) {
      const n = slice.curve[i]!;
      if (n > MW * MH * SHOT) { shots.push({ at: r3(i / 30), kind: 'close' }); continue; }
      const local = slice.curve.slice(Math.max(0, i - 4), i + 5);
      if (n >= Math.max(...local) && n > Math.max(150, 2.5 * med)) peaks.push({ t: r3(i / 30), n });
    }
    const strongest = [...peaks].sort((a, b) => b.n - a.n).filter((p, j, all) => all.slice(0, j).every((q) => Math.abs(q.t - p.t) >= MIN_GAP)).slice(0, MAX_MOMENTS - 1);
    const impact = strongest.filter((p) => p.t > len * 0.4).sort((a, b) => b.n - a.n)[0];
    const events = strongest.map((p) => ({ t: p.t, kind: p === impact ? 'impact' : 'pop' }));
    const S = frameScore(events, shots, len);
    const w = (words.get(k) ?? []).map((x) => ({ text: x.text, start: r3(shift(x.start) - start), end: r3(shift(x.end) - start) }));
    const sound = scoreSound(S, { builder: events, words: w });
    // a hit never lands on the captions: one in the band moves just under it, smaller
    const spots = S.moments.map((mo: { t: number }) => spotAt(slice, mo.t) ?? CENTER).map((q: { x: number; y: number; r: number }) => {
      const r = Math.min(q.r, 220);
      return { x: q.x, y: Math.max(q.y, BAND + r * 1.1), r };
    });
    const beats = sound.events.filter((e: { kind: string }) => e.kind === 'tick').map((e: { t: number }) => e.t);
    const runtime = { ...S, beats, moments: S.moments.map((mo: { t: number; techniques: string[]; peak: boolean }, j: number) => ({ t: mo.t, techniques: mo.techniques, peak: mo.peak, at: spots[j] })) };
    return { frame: k, start, end, dark: mid < 90, S: runtime, sound: layerEvents(sound) };
  });
  fs.writeFileSync(path.join(out, 'segments.json'), JSON.stringify(segs.map(({ sound, ...s }) => ({ ...s, sounds: sound.length })), null, 1));

  // ── the picture: the layer around the finished video ─────────────────────────────────────
  const p = path.join(work, 'project');
  fs.mkdirSync(path.join(p, 'assets'), { recursive: true });
  fs.cpSync(WORLD_KIT_DIR, path.join(p, 'assets', 'kit'), { recursive: true, dereference: true, filter: (s) => fs.existsSync(s) });
  fs.copyFileSync(finished, path.join(p, 'assets', 'source.mp4'));
  fs.symlinkSync(RUNTIME, path.join(p, 'node_modules'), 'dir');
  fs.writeFileSync(path.join(p, 'assets', 'segments.js'), `export default ${JSON.stringify(segs.map(({ sound, ...s }) => s))};\n`);
  const vid = (id: string, start: number, style = '') => `<video id="${id}" src="assets/source.mp4" data-start="${start}" data-duration="${r3(dur - start)}" data-track-index="${id === 'v0' ? 0 : 3}" muted playsinline style="position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover;${style}"></video>`;
  // No motion trails, blur or colour split in video mode: the words are part of the picture here, and
  // words are never ghosted, smeared or split (hook.js keeps them sharp where it can tell them apart).
  fs.writeFileSync(path.join(p, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=1080, height=1920" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#000}#root{position:relative;width:1080px;height:1920px;overflow:hidden;background:#000}
#world,#cam,#fx{position:absolute;inset:0}#cam{transform-origin:0 0}</style>
</head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${dur}" data-width="1080" data-height="1920">
  <div id="world"><div id="cam">${vid('v0', 0)}</div><svg id="fx" width="1080" height="1920" viewBox="0 0 1080 1920" xmlns="http://www.w3.org/2000/svg"></svg></div>
  <svg width="0" height="0" style="position:absolute"><defs><filter id="vf" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"></filter></defs></svg>
  <script type="module">
    import { rigAt, hookCamera } from './assets/kit/hook.js';
    import SEGS from './assets/segments.js';
    const cam = document.getElementById('cam'), world = document.getElementById('world'), fx = document.getElementById('fx'), vf = document.getElementById('vf');
    const draw = (t) => {
      const seg = SEGS.find((s) => t >= s.start && t < s.end) ?? SEGS.at(-1);
      const S = seg.S, u = t - seg.start;
      if (!S) { cam.style.transform = ''; cam.style.filter = 'none'; world.style.transform = ''; fx.innerHTML = ''; return; }
      const c = rigAt(u, S);
      // the whole frame moves as one piece, a quarter as far, never past its own edge
      const z = Math.min(${VIDEO_CAM.maxZoom}, Math.max(1, 1 + (c.zoom - 1) * ${VIDEO_CAM.share}));
      const mx = (z - 1) * 540, my = (z - 1) * 960;
      const dx = Math.max(-mx, Math.min(mx, c.dx * ${VIDEO_CAM.share})), dy = Math.max(-my, Math.min(my, c.dy * ${VIDEO_CAM.share}));
      cam.style.transform = 'translate(' + (dx + 540) + 'px,' + (dy + 960) + 'px) scale(' + z + ') translate(-540px,-960px)';
      let f = '';
      if (Math.abs(c.sat - 1) > 0.01) f += '<feColorMatrix type="saturate" values="' + c.sat.toFixed(2) + '"/>';
      vf.innerHTML = f;
      cam.style.filter = f ? 'url(#vf)' : 'none';
      fx.innerHTML = hookCamera(u, S, '', { dark: seg.dark, video: true });
    };
    const clock = { t: 0 };
    const tl = gsap.timeline({ paused: true });
    tl.fromTo(clock, { t: 0 }, { t: ${dur}, duration: ${dur}, ease: 'none', onUpdate: () => draw(clock.t) }, 0);
    draw(0);
    window.__timelines = window.__timelines || {};
    window.__timelines['main'] = tl;
  </script>
</div></body></html>
`);
  fs.mkdirSync(path.join(p, 'renders'), { recursive: true });
  run(HF_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', 'renders/picture.mp4'], { cwd: p });

  // ── 3. the layer's sounds over the reel's own mix, then the master ───────────────────────
  const catalog = loadCatalog(SFX_DIR);
  const frames = segs.map((s) => ({ id: String(s.frame), start: s.start }));
  const byId = Object.fromEntries(segs.map((s) => [String(s.frame), s.sound]));
  const { cues } = eventsToCues(frames, byId, catalog);
  const { resolved } = resolveCues(catalog, cues, { speech: [], opener: { files: [], hit: null, until: 0 }, shapeOf: (s: { file: string }) => soundShape(path.join(SFX_DIR, s.file)) } as unknown as Parameters<typeof resolveCues>[2]);
  const layerWav = path.join(work, 'layer.wav');
  if (resolved.length) run('ffmpeg', mixArgs(resolved, dur, layerWav, SFX_DIR));
  const reel = path.join(out, 'reel.mp4');
  const ins = ['-y', '-v', 'error', '-i', path.join(p, 'renders', 'picture.mp4'), '-i', finished, ...(resolved.length ? ['-i', layerWav] : [])];
  const mix = resolved.length ? '[1:a][2:a]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95[a]' : '[1:a]anull[a]';
  run('ffmpeg', [...ins, '-filter_complex', mix, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', reel]);
  const mastered = masterLoudness(reel);
  console.log(`layer sounds ${resolved.length}; mastered ${mastered}; ${segs.length} frames; was ${r3(srcDur)}s, now ${dur}s`);
  console.log(`done ${reel}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
