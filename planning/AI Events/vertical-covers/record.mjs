// Records cover.html to 1080×1920 30fps MP4s plus a still of the settled frame.
// Run from the repo root: node "planning/AI Events/vertical-covers/record.mjs"
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, 'out');
mkdirSync(outDir, { recursive: true });

// Synthetic weeks: counts are made up, the shape matches a real Sunday post (AE-29).
const COVERS = [
  { id: 'nyc-switch', states: '118:NYC,17:Miami,35:Boston,61:SF', look: 'glass' },
];
const WEEK = 'NOV 30–DEC 6';
const FPS = 30;
const only = process.argv[2];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
for (const c of COVERS.filter((x) => !only || x.id === only)) {
  const url = new URL(pathToFileURL(path.join(here, 'cover.html')));
  url.search = new URLSearchParams({ states: c.states, look: c.look, week: WEEK, record: '1' }).toString();
  await page.goto(url.href);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const dur = await page.evaluate(() => window.__dur);
  const frames = Math.round((dur / 1000) * FPS);

  const mp4 = path.join(outDir, `${c.id}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'slow', '-movflags', '+faststart', mp4], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg ${code}`)))));
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.__seek(t), (i * 1000) / FPS);
    const buf = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;

  await page.evaluate((t) => window.__seek(t), dur - 500);
  await page.screenshot({ path: path.join(outDir, `${c.id}.png`) });
  console.log(`${c.id}: ${frames} frames → ${path.relative(process.cwd(), mp4)}`);
}
await browser.close();
