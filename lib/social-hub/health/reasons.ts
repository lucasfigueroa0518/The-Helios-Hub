/** Raw error → reason code (spec §4.2). Order matters: first match wins. No model involved. */
const RULES: ReadonlyArray<[RegExp, string]> = [
  // A run the worker's startup reap failed: the process died or restarted mid-run (stop_reason 'abandoned', no error).
  [/^abandoned\b/i, 'abandoned'],
  // The workers' own texts for a run or render they ended (2026-12-08 audit, root cause F), before the generic rules.
  [/^Worker restarted while this (render|job) was running|^The worker stopped while this run was in progress|^Run did not report a result; released as stale/i, 'abandoned'],
  [/^The worker never claimed this run/i, 'not_claimed'],
  [/no progress for \d+ minutes \(hung\)|hang backstop/i, 'hung'],
  [/^The daily script exited/i, 'crashed'],
  [/^Preflight: /, 'preflight'],
  [/is not a positive number|is not set\b|No HeyGen voice id is set/i, 'bad_setting'],
  [/^Cancelled by a person|^stopped by hand/i, 'stopped_by_hand'],
  [/^Runaway spend|\brun (cap|ceiling) \$|the run cap stopped/i, 'cap_hit'],
  [/^the draft failed a hard gate/i, 'gate_failed'],
  [/^writing failed|^Session A ended without a plan|^The checked script is unusable|^The analogy writer returned no usable analogy|^no stories survived/i, 'write_failed'],
  [/^Session B ended without a video|^The render failed|^The render produced no video|^hyperframes render/i, 'render_failed'],
  [/^ranking failed/i, 'ranking_failed'],
  [/upload failed/i, 'upload_failed'],
  [/x-api-key|authentication_error/i, 'auth'],
  [/no submit_candidates call|ended without calling|output cut off at max_tokens|unsupported Unicode escape/i, 'malformed_output'],
  // Before auth and cap rules: a 402 / empty balance is its own fix (add credits), not a sign-in problem.
  [/\b402\b|no available .{0,30}credits|out of credits|insufficient (credit|fund|balance)|credit balance is too low|payment required/i, 'out_of_credits'],
  [/watch reached|spend cap|cost.?cap|budget|capped|daily cap reached/i, 'cap_hit'],
  [/posts left in its 24-hour quota/i, 'ig_quota'],
  [/Instagram could not process|^container: |^publish: frame/i, 'ig_refused'],
  [/timed? ?out|timeout|ETIMEDOUT/i, 'timeout'],
  [/rate.?limit|\b429\b/i, 'rate_limited'],
  [/\b5\d\d\b|internal server error|service unavailable|bad gateway/i, 'service_5xx'],
  [/\b40[13]\b|unauthori[sz]ed|forbidden|access token|invalid token|expired token|permission/i, 'auth'],
  [/copy_does_not_fit|too long|over.?limit|length/i, 'too_long'],
  [/rejected_background|no (usable )?(photo|image)|background/i, 'no_photo'],
  [/json|parse|malformed|schema/i, 'malformed_output'],
  [/refus/i, 'refused'],
  [/not found|\b404\b/i, 'not_found'],
];

/**
 * A run that stopped because a person has to act first (upload photos, approve the questions): the slot stays empty, but
 * the night is short (yellow), not failed (red), and the hover says why (Lucas, 2026-11-27).
 */
export const BLOCKED_REASONS: ReadonlySet<string> = new Set(['photos_short', 'scoring_not_approved']);

export function reasonFor(_stage: string, raw: string | null | undefined): string {
  if (!raw) return 'other';
  for (const [re, code] of RULES) if (re.test(raw)) return code;
  return 'other';
}

/** Carousels already store a reason_code (lib/social/pipeline/types.ts ReasonCode). */
const CAROUSEL: Record<string, string> = {
  'over-limit': 'too_long',
  'cost-cap': 'cap_hit',
  'render-failed': 'render_failed',
  'service-error': 'service_5xx',
  'malformed-output': 'malformed_output',
  'needs-fresh-draft': 'needs_fresh_draft',
  'needs-fresh-caption': 'needs_fresh_caption',
  'unfixable-draft': 'unfixable_draft',
  refused: 'refused',
  'main-claim-false': 'claim_false',
  'unverifiable-claim': 'claim_unverifiable',
};
export function carouselReason(code: string): string {
  return CAROUSEL[code] ?? code.replace(/-/g, '_');
}

export const REASON_LABEL: Record<string, string> = {
  out_of_credits: 'ran out of API credits',
  awaiting_approval: 'is built but waiting for a person to approve it',
  cap_hit: 'hit its spend cap',
  timeout: 'timed out',
  rate_limited: 'was rate limited',
  service_5xx: 'service error',
  auth: 'sign-in or permission error',
  too_long: 'ran too long',
  no_photo: 'no usable photo',
  malformed_output: 'unreadable model output',
  refused: 'model refused',
  not_found: 'something it needed was missing',
  render_failed: 'render failed',
  needs_fresh_draft: 'needed a fresh draft',
  needs_fresh_caption: 'needed a fresh caption',
  unfixable_draft: 'draft could not be fixed',
  claim_false: 'main claim was false',
  claim_unverifiable: "claim couldn't be verified",
  reporter_error: "couldn't read this type's data",
  did_not_run: "didn't run",
  not_approved: 'nobody approved it before its slot',
  not_posted: "was booked but didn't go out",
  empty_slot: 'the slot had nothing to post',
  deleted_in_hub: 'it was deleted in the Social Hub and nothing replaced it',
  rejected_in_hub: 'a person rejected it and nothing replaced it',
  gone_in_hub: 'was deleted or rejected in the Social Hub after it was made',
  abandoned: 'was cut off when the worker crashed or restarted',
  no_picks: 'no event cleared the bar, so there was no post',
  no_tip: 'no usable tip was found, so there was no post',
  photos_short: 'not enough photos were ready, so there was no post',
  scoring_not_approved: 'the scoring questions are not approved yet, so there was no post',
  missed_window: 'was approved but missed its posting window',
  publish_failed: 'posting it to Instagram failed',
  ig_quota: "the Instagram account's 24-hour post quota was used up",
  ig_refused: 'Instagram refused it',
  retired: 'the series is retired',
  not_enough_material: 'not enough usable material',
  stuck: 'was left running: the worker stopped without ending it',
  unknown_reason: "stopped for a reason the Health tab doesn't know yet",
  not_claimed: 'the worker never picked it up',
  hung: 'stopped making progress and was ended',
  crashed: 'the script crashed before it finished',
  preflight: 'a check before any spend failed (keys, wallet, disk or tools)',
  bad_setting: 'a setting it needs is missing or invalid',
  stopped_by_hand: 'a person stopped it',
  cancelled: 'a person cancelled it',
  gate_failed: 'the draft failed a hard check',
  write_failed: 'writing failed',
  ranking_failed: 'ranking failed',
  upload_failed: 'an upload failed',
  review_backlog: 'too many posts were waiting for review',
  seed_unavailable: 'the seeded tip was missing or already used',
  insufficient_source: "the sources didn't support enough tips",
  out_of_stories: 'no story was usable',
  scoring_failed: 'story scoring failed',
  pool_empty: 'no pitch in the pool could be picked',
  paused: 'the type is paused',
  no_window: 'no posting window was open',
  snapshot_stale: 'the public events calendar has not been republished in over 8 days',
  other: 'unrecognized error',
};

const STAGE: Record<string, string> = {
  'jev-scoring': 'Scoring', reporter: 'Reporter', writer: 'Writer', editor: 'Editor', captioner: 'Captioner', 'fact-checker': 'Fact-checker',
  mechanical: 'Checks', design: 'Design', copy: 'Copy', frame: 'Frame', video: 'Video', song: 'Song', run: 'Run',
  publish: 'Publish', ideas: 'Ideas', render: 'Render', build: 'Build', report: 'Report', snapshot: 'Calendar snapshot',
};
export function stageLabel(stage: string): string {
  if (STAGE[stage]) return STAGE[stage]!;
  const words = stage.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
