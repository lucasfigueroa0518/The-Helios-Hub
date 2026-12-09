// One-off (2026-11-29): queue one Field Notes refill-only run in prod (finds and scores new tips under @4; makes no post).
// Run from the repo root: npx tsx "Content Review 2026-11-29/revised/work-files/scripts/_fn_refill_now.tmp.ts"
import { liveHubQuery } from '@/lib/social-hub/db';
import { requestRun } from '@/lib/field-notes/store';

async function main() {
  const id = await requestRun(liveHubQuery as never, 'manual', 0.5, { refillOnly: true, requestedBy: 'launch-prep-2026-11-29' });
  console.log(JSON.stringify({ queued: id }));
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
