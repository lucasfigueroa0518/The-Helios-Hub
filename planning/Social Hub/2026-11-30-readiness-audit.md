# Readiness audit: tonight (Mon 11-30 night) → Tue 12-01 posts

Written Mon 2026-11-30, ~2:30 PM EST, after the Field Notes `no-tip` miss that the 11-28 postmortem and the 11-29
caps audit did not catch. Read-only: every DB read was `BEGIN READ ONLY; …; ROLLBACK;`, VM checks were read-only SSH,
and tonight's selection was simulated per type with the real pure functions fed live rows (scripts in the session
scratchpad). No live runs, no model, Meta or HeyGen calls.

## Why the last two audits missed it, and what this one adds

They checked **configuration**: settings, caps, slots, deploys, approvals. The Field Notes miss was a **data
contract** gap: the intake refill admitted tips scored `field-notes-score@3` into the best-30 pool by raw score, while
selection only takes `@4`. The pool read "30 tips"; 2 were usable. This audit adds, per type:

1. **Usable supply, counted with the downstream stage's own filter** (simulated), not raw counts.
2. **Stage A writes / stage B reads mismatches** (version, status, which table is the source of truth).
3. **Can the slot actually post?** (type state Live vs Approval, never-exercised publish paths.)

## Tue 12-01 at a glance

| Slot | Type | State | Tonight's build | Posts to Instagram? |
|---|---|---|---|---|
| 8:00 | Morning Download | Live | GO (3:00 AM) | Only if approved by 8:15 |
| 8:30 | Real or AI? (Story) | **Approval** | Set already `ready` | **No** while in Approval |
| 9:00 | Last Few Days | **Approval** | GO (3:00 AM; ~80 usable candidates vs 5 needed) | **No** while in Approval |
| 10:00 | Field Notes | **Approval** | GO (2:00 AM; 19 selectable tips with fix, 7 without; 26 photos) | **No** while in Approval |
| 1:30 PM | AI Drama | Live | Nothing (slot purged 11-29, see G2) | **No**: slot stays empty |

Tonight's other runs: intake 12 AM / 2:40 GO; Drama 12 AM builds Thu 12-03 GO; Text on Screen 1 AM GO (quota 0);
Explainers 2 AM renders for Thu 12-03 GO; Stories writers / RoA daily 3 AM GO; RoA web game Wed day builds 3:30 AM.
Platform: all 6 social units active, 0 restarts / OOM in 3 days, disk 56%, publisher heartbeat fresh with every
vertical, Meta sweep 0 errors today, quota 0/100, December rollover safe (month cuts are New York). VM code = HEAD
(md5, 1,695 files) except the undeployed Field Notes fix and an unrelated uncommitted drama setting.

## Why Mon 11-30's Explainer (1:00 PM) and AI Trivia (8:30 AM) didn't post

- **Explainer:** the reel for 11-30 was made Sat 11-28 2 AM (`idea_cycles` 11-30 `ok`, topic promoted) and booked.
  `purge-2026-11-29` rejected it Sun 9:46 AM and cancelled the slot ("Deleted from the Social Hub."). The 11-29 and
  11-30 2 AM cycles then skipped 11-30 as already made (the date's `ok` cycle row; G2), so nothing replaced it.
- **AI Trivia:** a set was built Sun 3:26 AM, then Lucas's `purge-2026-11-29` (Sun 9:47 AM, 161 items across every
  type) deleted it on the spine, so the hub shows "Not made yet". The purge wrote only the spine: `stories.sets` still
  says `ready`. (`ai_trivia` is also in Approval, so it could not have posted either way.)
- **G7 (same class): tomorrow's Real or AI? set (12-01, `160f8379…`) was purged the same way.** The hub shows nothing
  to approve, but `stories.sets` holds it as `ready`, and `liveSetsOn` (`lib/stories/schedule.ts`) counts any status
  but rejected/failed/skipped as the day's set, so tonight's 3 AM will **not** build a replacement. Fix: mark the
  purged `stories.sets` rows `rejected` (what a hub delete does), or a person clicks Generate for 12-01. Same for the
  purged trivia sets the made-set ring could pick for Thu.

## Gaps found (the class that bit us)

| # | Gap | Effect | Status | Fix |
|---|---|---|---|---|
| G1 | Field Notes intake admitted old-scorecard (@3) tips the selector refuses | `no-tip` 11-30 | **Fixed in code, not deployed** (`lib/field-notes/intake.ts`, test added; 316 FN tests pass) | Deploy before 11:30 PM |
| G2 | Drama night fill and Explainers cycle decide a date is done from their own run record, not from live bookings (`reel-ai-drama/night.ts:112-117`, `explainers/ideas/cycle.ts runCycleFor`) | The 11-29 purge cancelled Tue's drama booking; Tue 1:30 PM is never refilled | Open | Decision: should a deleted/purged booking be remade by the night? For Tue: a person places an approved made reel |
| G3 | Real or AI? supply: real-photo fetch fails (NASA HTTP 403 ×3) and the writer's search phrases fail the 1–6 word validator | 16 usable pool rows, **all AI, 0 real**; today's run pooled 0 rows for $1.02. Web game Wed/Thu builds 5/5 AI; ~6 rows left after Thu | Open | Lucas: fix the fetch and the word limit |
| G4 | The purge rejected LFD posts on the spine but left `lfd.posts.status='review'`; selection reads `lfd.posts` | 106 story ids treated as used; repeat check compares against unposted posts | Open (content quality, not a stop) | Mark the 3 rows rejected, or have `previousPosts` read spine rejections |
| G5 | Field Notes: tips on the 6 old review posts are `expired`, so posted-subject lists are empty; approving those posts won't update their tips | Low tonight (no overlap with tonight's picks) | Open | Reject the stale review posts, or reset their tips |
| G6 | Field Notes: a link stored at any status is blocked forever, yet the intake keeps re-scoring those stories at @4 (~25/run) | Wasted Jev spend; 547 links can never come back | Open (long-term) | Skip already-stored stories in the intake order, or let a re-scored @4 replace an expired @3 row |

## Risks that can't be ruled out offline

- **Posting is unexercised.** Last publish through the spine: 10-28. LFD, Field Notes, Drama, AI Events: never.
  Stories: last 10-15. Same shared code as the one carousel that posted, but first real post should be watched.
- **Approvals.** Every slot missed 11-17 → 11-30 was "nobody approved". Nothing books or posts unapproved.
- **Field Notes write/gates** haven't run live since 11-13 and the prompts changed 11-28; 5 of 12 past paid runs
  failed a hard gate. One try a night.
- **Explainers tonight repeats** "What is an algorithm…" (rendered 11-24, purged). Archive/pin before 2 AM if unwanted.
- **apt-daily-upgrade** fires ~1:30 AM NY inside the night window; has never restarted our units. Low.
- **No deploys 11:30 PM → 4:00 AM** (a restart abandons the running run; LFD 11-25).

## Human actions, in order

1. **Before 11:30 PM tonight:** deploy the Field Notes fix (`./scripts/gcp/deploy-social-worker.sh`).
2. **Decide tonight:** which of LFD, Field Notes, Real or AI? should post Tue (set Live in each Settings tab;
   approval is still required). AI Trivia: by Thu 8:45 AM.
3. **Tue ~3:30 → 8:00 AM:** approve Morning Download (by 8:15), RoA (8:30, if Live), LFD (by 9:00), Field Notes (by 10:00).
4. **Tue before 1:30 PM:** place + approve a made drama reel if Tue should post (G2).
5. **Tue 9:00:** watch the first spine publish (`social_hub.publish_attempts` → `published`, permalink).
6. **Thu by 1:00 / 1:30 PM:** approve the Explainer and Drama reels built tonight.

## Checks the Health tab should run every evening (it only looks back today)

- Any template slot in the next 36 h whose type isn't Live.
- Usable supply per type ≥ need, computed with the next stage's own filter (FN tips + photos, LFD candidates,
  RoA real/AI rows, drama pitches).
- Template slots with a cancelled booking that no night will refill (G2).
- Content made for tomorrow but not approved, with the deadline.
- Last successful publish per type; warn when a Live type hasn't published in N days.
- Scorecard version in code vs versions stored for the rows a consumer reads.
- Meta sweep errors / quota freshness.
