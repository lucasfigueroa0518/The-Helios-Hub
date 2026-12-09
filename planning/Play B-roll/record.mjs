// Records play.html (?v=1|2|3) to 1080×1920 30 fps MP4s with the sound design mixed in.
// Run from the repo root: node "planning/Play B-roll/record.mjs" [1|2|3]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const SFX_ROOT = path.resolve(here, '../../explainers/design/sfx');
const outDir = path.join(here, 'out');
mkdirSync(outDir, { recursive: true });
const FPS = 30;
const NAMES = { 1: 'play-split-slam', 2: 'play-tap-through', 3: 'play-phone-float' };
const versions = process.argv[2] ? [Number(process.argv[2])] : [1, 2, 3];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3 });
for (const v of versions) {
  const url = new URL(pathToFileURL(path.join(here, 'play.html')));
  url.search = `v=${v}&record=1`;
  await page.goto(url.href);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const { dur, sfx } = await page.evaluate(() => ({ dur: window.__dur, sfx: window.__sfx }));
  const frames = Math.round((dur / 1000) * FPS);
  const silent = path.join(outDir, `.${NAMES[v]}.video.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'slow', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg ${c}`)))));
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.__seek(t), (i * 1000) / FPS);
    const buf = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
  await page.evaluate((t) => window.__seek(t), dur - 200);
  await page.screenshot({ path: path.join(outDir, `${NAMES[v]}.png`) });

  // Mix: each cue trimmed, pitched (rate), gained and delayed onto one stereo bed, then limited.
  const args = ['-y', '-loglevel', 'error', '-i', silent];
  const chains = [];
  sfx.forEach(([at, file, gain, o = {}], i) => {
    args.push('-i', path.join(SFX_ROOT, file));
    const parts = [`aresample=48000`, `aformat=sample_fmts=fltp:channel_layouts=stereo`];
    if (o.from || o.to) parts.push(`atrim=${o.from ?? 0}:${o.to ?? 999}`, 'asetpts=PTS-STARTPTS');
    if (o.rate) parts.push(`asetrate=${Math.round(48000 * o.rate)}`, 'aresample=48000');
    if (o.to) parts.push(`afade=t=out:st=${Math.max(0, (o.to - (o.from ?? 0)) / (o.rate ?? 1) - 0.25)}:d=0.25`);
    const ms = Math.round(at * 1000);
    parts.push(`volume=${gain}`, `adelay=${ms}|${ms}`);
    chains.push(`[${i + 1}:a]${parts.join(',')}[s${i}]`);
  });
  const mix = `${sfx.map((_, i) => `[s${i}]`).join('')}amix=inputs=${sfx.length}:normalize=0:duration=longest,apad,atrim=0:${dur / 1000},afade=t=out:st=${dur / 1000 - 0.3}:d=0.3,alimiter=limit=0.89[a]`;
  args.push('-filter_complex', [...chains, mix].join(';'), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', path.join(outDir, `${NAMES[v]}.mp4`));
  execFileSync('ffmpeg', args);
  execFileSync('rm', [silent]);
  console.log(`v${v} ${NAMES[v]}: ${frames} frames, ${sfx.length} sound cues`);
}
await browser.close();
