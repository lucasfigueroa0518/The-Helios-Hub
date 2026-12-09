// Screenshots v1-real.html for each query string given: node shoot.mjs <port> <outName>=<query> ...
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.resolve('package.json'));
const { chromium } = require('playwright');
const [port, ...jobs] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1080 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
for (const job of jobs) {
  const i = job.indexOf('='); const out = job.slice(0, i), query = job.slice(i + 1);
  await page.goto(`http://127.0.0.1:${port}/planning/Instagram%20PFP/work/v1-real.html?${query ?? ''}`);
  await page.waitForSelector('body[data-done="1"]', { timeout: 15000 });
  await page.waitForTimeout(200);
  await page.locator('svg').first().screenshot({ path: path.resolve('planning/Instagram PFP', out) });
  console.log('shot', out);
}
await browser.close();
