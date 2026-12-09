// One-off (2026-11-29): archive every unpublished Social Hub post before the 10-day autonomous run.
// Uses the hub's own soft delete (spine.deleteItem): the row stays, the post leaves the hub, its idea reopens.
// Usage: npx tsx scripts/_hub_archive_purge.tmp.ts [--apply]
import { loadDataset } from '@/lib/social-hub/load';
import { liveHubQuery } from '@/lib/social-hub/db';
import { contentKey } from '@/lib/social-hub/lifecycle';
import { deleteItem, ensureContentItem, type SpineQuery } from '@/lib/social-hub/spine';

const APPLY = process.argv.includes('--apply');
const TODAY_NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

// Kept or under revision (Lucas, 2026-11-29). Prod job ids only; local reels are not on the prod spine.
const KEEP_JOBS = new Set([
  'cd171e72-cd70-4e64-bce9-b205989cfb3c', // The Witness Changes Sides (keep, pending the Officiant call)
  '4ad951a0-d3ac-4992-a656-195a9f6f3faa', // The CEO Chair Jensen Wouldn't Give Up (revise)
  'aadbe506-bb5f-4e96-bc69-7f3d0f60707e', // The Officiant and the Bride (revise)
]);
const LIVE = new Set(['published', 'publishing']);

const q: SpineQuery = liveHubQuery as unknown as SpineQuery;
const nyDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(iso)) : null);

async function main() {
const ds = await loadDataset(liveHubQuery);
const plan: Record<string, { archive: number; kept: number; live: number; today: number }> = {};
const todo: Array<{ vertical: any; format: any; ref: string; ideaRef: string | null; name: string }> = [];
for (const p of ds.posts) {
  const key = contentKey(p);
  if (!key || key.kind !== 'content') continue;
  const row = (plan[p.vertical] ??= { archive: 0, kept: 0, live: 0, today: 0 });
  if (LIVE.has(p.status)) { row.live++; continue; }
  if (KEEP_JOBS.has(key.ref) || KEEP_JOBS.has(p.refs.jobId ?? '')) { row.kept++; continue; }
  if ((p.vertical === 'stories' || p.vertical === 'ai_events') && nyDay(p.generatedAt) === TODAY_NY) { row.today++; continue; }
  row.archive++;
  todo.push({ vertical: p.vertical, format: p.format, ref: key.ref, ideaRef: p.idea?.id?.split(':').pop() ?? null, name: p.name });
}
console.log(`today (NY) ${TODAY_NY}; posts ${ds.posts.length}`);
console.table(plan);
if (!APPLY) { console.log('dry run; pass --apply'); process.exit(0); }

let done = 0, refused = 0;
for (const t of todo) {
  const id = await ensureContentItem(q, { vertical: t.vertical, format: t.format, nativeRef: t.ref, ideaRef: t.ideaRef });
  if (await deleteItem(q, id, 'purge-2026-11-29')) done++; else refused++;
}
console.log(`archived ${done}, refused (live) ${refused}`);
process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
