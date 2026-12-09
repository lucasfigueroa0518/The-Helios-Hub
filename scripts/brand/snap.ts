/**
 * Before/after screenshots for design-system work, at laptop and phone widths.
 *
 *   npm run brand:snap -- /design /social-hub          # save baselines
 *   npm run brand:snap -- --check /design /social-hub  # compare with them
 *
 * Needs the dev server running (BASE_URL, default http://localhost:3000). Pages that
 * need a login only work where the dev bypass lets them through. Baselines and diffs
 * go to brand/snapshots/ (gitignored). Motion is reduced and videos paused, so
 * runs are repeatable.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const OUT = join(__dirname, '../../brand/snapshots');
const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SIZES = [{ name: 'laptop', width: 1280, height: 900, mobile: false }, { name: 'phone', width: 375, height: 812, mobile: true }];
/** A changed pixel differs by more than this on any channel; a page fails above MAX_SHARE changed. */
const TOLERANCE = 24;
const MAX_SHARE = 0.001;

function diff(a: PNG, b: PNG): { share: number; img: PNG } {
  const w = Math.max(a.width, b.width);
  const h = Math.max(a.height, b.height);
  const img = new PNG({ width: w, height: h });
  let changed = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inA = x < a.width && y < a.height;
      const inB = x < b.width && y < b.height;
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      let off = !inA || !inB;
      if (!off) for (let c = 0; c < 3; c++) if (Math.abs(a.data[ia + c] - b.data[ib + c]) > TOLERANCE) off = true;
      if (off) changed++;
      const g = inB ? Math.round((b.data[ib] + b.data[ib + 1] + b.data[ib + 2]) / 3) : 255;
      img.data[i] = off ? 255 : g;
      img.data[i + 1] = off ? 40 : g;
      img.data[i + 2] = off ? 40 : g;
      img.data[i + 3] = off ? 255 : 90;
    }
  }
  return { share: changed / (w * h), img };
}

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const paths = args.filter((a) => a.startsWith('/'));
  if (!paths.length) throw new Error('Give at least one page path, e.g. /design');
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const size of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.mobile, hasTouch: size.mobile, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      for (const p of paths) {
        await page.goto(BASE + p, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.querySelectorAll('video').forEach((v) => { v.pause(); v.currentTime = 0; }));
        const shot = PNG.sync.read(await page.screenshot({ fullPage: true, animations: 'disabled' }));
        const name = `${p.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-') || 'home'}.${size.name}`;
        const base = join(OUT, `${name}.png`);
        if (!check || !existsSync(base)) {
          writeFileSync(base, PNG.sync.write(shot));
          console.log(`saved   ${name}`);
          continue;
        }
        const { share, img } = diff(PNG.sync.read(readFileSync(base)), shot);
        writeFileSync(join(OUT, `${name}.after.png`), PNG.sync.write(shot));
        writeFileSync(join(OUT, `${name}.diff.png`), PNG.sync.write(img));
        const pct = (share * 100).toFixed(2);
        if (share > MAX_SHARE) failed++;
        console.log(`${share > MAX_SHARE ? 'changed' : 'same   '} ${name}  ${pct}% of pixels`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (check && failed) {
    console.log(`\n${failed} page(s) changed. Red marks in brand/snapshots/*.diff.png show where.`);
    process.exit(1);
  }
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
