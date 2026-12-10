/**
 * The "Real or AI?" web game by hand (lib/stories/roa/game-days.ts). No model calls: building a day downloads pool
 * images, re-encodes them and uploads the copies to the public `roa-game` bucket. DATABASE_URL is the shared production
 * database, so every command but `show`, `export` and `supply` changes production: run them only when Lucas says so.
 *
 *   npx tsx scripts/roa_game.ts bucket                    create the public roa-game bucket (once)
 *   npx tsx scripts/roa_game.ts launch 2026-12-05         set Day 1's New York date (`launch off` turns the game off)
 *   npx tsx scripts/roa_game.ts build 2026-12-05          build (or fill) that date's day now, whatever the clock
 *   npx tsx scripts/roa_game.ts lock 2026-12-05           lock that date's full draft now (it then appears in the export)
 *   npx tsx scripts/roa_game.ts pull 2026-12-05 g_…       drop one draft image (the next build fills its slot)
 *   npx tsx scripts/roa_game.ts show 2026-12-05           the day's images: position, id, truth, pool key, file size
 *   npx tsx scripts/roa_game.ts export [after]            the export's JSON, as the website reads it
 *   npx tsx scripts/roa_game.ts reframe <date>             ask Jev for each image's subject box; sets subject and focus only
 *   npx tsx scripts/roa_game.ts supply                    images a day that reached the pool over the last 14 days
 */
import './stories_env';
import { liveStoriesDb } from '@/lib/stories/db';
import { ensureRoaGameBucket, createRoaGameStore } from '@/lib/stories/roa/game-image';
import {
  buildRoaGameDay, exportRoaDays, lockRoaDay, pullRoaImage, readRoaDay, readRoaLaunch, roaSupply, saveRoaLaunch,
} from '@/lib/stories/roa/game-days';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function main(): Promise<void> {
  const [cmd, a, b] = process.argv.slice(2);
  const db = liveStoriesDb;
  const now = new Date();
  const date = (v: string | undefined) => {
    if (!v || !ISO.test(v)) throw new Error('give a New York date, YYYY-MM-DD');
    return v;
  };
  switch (cmd) {
    case 'bucket':
      console.log(`roa-game bucket: ${await ensureRoaGameBucket()}`);
      return;
    case 'launch':
      console.log(`launch: ${await saveRoaLaunch(db, a === 'off' ? null : date(a), 'script')}`);
      return;
    case 'build': {
      const d = date(a);
      const launch = await readRoaLaunch(db);
      if (!launch) throw new Error('no launch date: set one first (launch YYYY-MM-DD)');
      if (d < launch) throw new Error(`${d} is before the launch date ${launch}`);
      console.log(JSON.stringify(await buildRoaGameDay({ db, now, log: console.log }, d, launch), null, 2));
      return;
    }
    case 'lock':
      console.log(`${date(a)}: ${(await lockRoaDay(db, date(a), now)) ? 'locked' : 'not locked (no full draft)'}`);
      return;
    case 'pull':
      if (!b) throw new Error('give the image id (show lists them)');
      await pullRoaImage(db, date(a), b, 'script', now, createRoaGameStore());
      console.log(`${b} pulled from ${a}`);
      return;
    case 'show': {
      const d = await readRoaDay(db, date(a));
      if (!d) throw new Error(`no game day on ${a}`);
      console.log(`Day ${d.day_number} · ${d.ny_date} · ${d.status}${d.live_at ? ' · live' : ''}`);
      for (const im of d.images) console.log(`  ${im.position}. ${im.id}  ${im.truth.padEnd(4)}  ${im.key}  ${im.image.bytes} B q${im.image.quality}  ${im.image.url}`);
      for (const l of d.log.slice(-10)) console.log(`  [${l.kind}] ${l.detail}`);
      return;
    }
    case 'export':
      console.log(JSON.stringify(await exportRoaDays(db, a ? date(a) : null), null, 2));
      return;
    case 'reframe': {
      const { liveSubjectOf, reframeRoaDay } = await import('@/lib/stories/roa/game-days');
      const fetchImage = async (url: string) => {
        const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      };
      console.log(`${date(a)}: ${JSON.stringify(await reframeRoaDay(db, date(a), now, liveSubjectOf(db as never), fetchImage))}`);
      return;
    }
    case 'supply':
      console.log(JSON.stringify(await roaSupply(db, now)));
      return;
    default:
      throw new Error('usage: roa_game.ts bucket | launch <date|off> | build <date> | lock <date> | pull <date> <id> | show <date> | export [after] | reframe <date> | supply');
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  },
);
