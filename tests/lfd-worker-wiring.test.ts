// tests/lfd-worker-wiring.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

test('the social worker runs Last Few Days in its own loop: the 3:00 slot, claims, publishing, insights', () => {
  const text = read('scripts/social_worker.ts');
  // The 3:00 slot reads each type's state (D16): Carousels make posts only while makesPosts.
  assert.match(text, /threeAmQueue\(today, lfd, carousel\.makes, plan \? isLfdDay\(plan, today\) : null\)/);
  assert.match(text, /lfdStore\.requestRun\(lfdQuery, 'scheduled'/);
  assert.match(text, /lfdStore\.claimRun\(lfdQuery\)/);
  assert.match(text, /carryOutLfdRun\(/);
  // Never cut off for length; only a hung run (no progress) is failed, and dead runs are reaped at boot.
  assert.match(text, /withHangGuard\(\s*carryOutLfdRun\(/);
  assert.doesNotMatch(text, /RUN_TIMEOUT_MS|timed out after 30 minutes/);
  assert.match(text, /lfd_run_hung/);
  assert.match(text, /lfdStore\.failRun\(lfdQuery, lfdClaimed\.id, reason\)/);
  assert.match(text, /store\.reapRunsAtStartup\(lfdQuery\)/);
  assert.match(text, /liveLfdDeps\(lfdQuery, \{ capUsd, trigger: run\.trigger, runId: run\.id \}\)/);
  assert.match(text, /publisherOwnsPublishing\(query, 'last_few_days'\)/);
  assert.match(text, /claimAndPublishLfd\(/);
  assert.match(text, /pollCarouselInsights\(query, client, new Date\(\), 200, 'last_few_days'\)/);
  // The carousel run is queued every night (refill, D3/D16); it makes stories only when the slot belongs to it.
  assert.match(text, /const making = slot\.queue === 'carousels';/);
  assert.match(text, /const plan = carouselNight\(\{\s*slot: night\?\.slot \?\? null,/);
  // Release and publish in Approval and Live (D1, gate.posts) while the single publisher doesn't drive the type;
  // approval follows the state (requiresApproval: Approval yes, Live no), never a hard-coded true or a stored key.
  assert.match(text, /const lfdGate = await readTypeGate\(lfdQuery, 'last_few_days', log\);\s+if \(lfdGate\.posts && !\(await publisherOwnsPublishing\(query, 'last_few_days'\)\)\)/);
  assert.match(text, /releaseDueLfd\(query, \{ requireApproval: requiresApproval\(lfdGate\.state\) \}\)/);
  assert.doesNotMatch(text, /releaseDueLfd\(query, \{ requireApproval: true \}\)/);
});

test('a deploy waits for a running Last Few Days run', () => {
  assert.match(read('scripts/gcp/deploy-social-worker.sh'), /UNION ALL SELECT 'last few days run ' \|\| id FROM lfd\.runs WHERE status = 'running'/);
});

test('the overnight doc has the Last Few Days clock row', () => {
  const doc = read('docs/social-overnight.md');
  assert.match(doc, /^\| Last Few Days \| `lfd` \| `helios-social`/m);
  assert.match(doc, /not on Last Few Days days while its `auto_run` is on/);
});
