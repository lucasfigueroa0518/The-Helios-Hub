# Postmortem written before the failure: Sun 2026-11-29

Written Sat 2026-11-28, ~4 PM EST, by an audit session (read-only). The premise: it is Monday morning and
Sunday's runs failed. Each cause below was checked against the live system and marked:

- **BROKEN**: it will fail unless someone acts.
- **RISK**: it could fail, or I couldn't verify it.
- **RULED OUT**: checked, and it's fine.

All DB evidence comes from `BEGIN READ ONLY; …; ROLLBACK;` on `DATABASE_URL`. Times are New York.

**Not checked: the VMs over SSH.** `gcloud` refused with "Reauthentication failed. cannot prompt during
non-interactive execution". Unit state, disk and the deployed commit on both VMs are inferred from DB
heartbeats and run rows (§4). Tommy needs to run `gcloud auth login`. The two sessions that deploy
tonight need it too.

---

## ✅ Update ~7:45 PM: §7 re-check after the 00:20 UTC deploy: B1, B3 fixed on the VM

The social worker was redeployed 2026-11-29 00:20:15 UTC (7:20 PM EST) with `ALLOW_DIRTY=1` from this checkout
(HEAD `eedd02b0` = `e741b3ed` + the AI Events commit, plus the slotting session's uncommitted edits).

- **Code on the VM = this checkout.** md5 of 73 files matched with 0 differences and 0 missing. The set was every
  modified/untracked code file (`lib/social-hub/ring.ts` included), every file changed `e5070e50..eedd02b0`, plus
  `lib/stories/settings.ts` and `lib/ai-events/{config,clock,schedule}.ts`. If the slotting session edits again,
  the VM won't have those edits.
- **B3 RULED OUT (fixed):** `grep -rn monthlyWatch lib/stories` on the VM finds nothing. The 3 AM Morning Download
  won't be skipped by the cap, so **no `stories.settings` row is needed** (and none exists: the rows are
  pool_refreshed, publishing_live, require_approval, roa_daily, series, trivia_daily, trivia_game_launch, types).
- **B1 RULED OUT (fixed):** Sunday template = `stories/morning_download@480`, `ai_events@720`, `ai_events@870`, with no
  overrides on 11-29 or 11-30. `slot_source = template`.
- **AI Events clock:** boot log `nextAiEventsRunAt = now`, then `ai_events_run_skipped "2026-11-28 is not an AI
  Events day"` (expected: the date-based catch-up looked at Saturday). Offline,
  `nextAiEventsRunAt(00:20:24Z)` comes out to **2026-11-29T14:30:00Z = 9:30 AM Sunday**. `ai_events.settings`:
  auto_run true, days [0], run_cap 0.5, require_approval true, publishing_live true.
- **All six units `active`, all started at 00:20:15 UTC.** No error-priority journal lines since. The restart
  abandoned no runs: `lfd.runs … 'abandoned'` touched 0 rows, and the Stories `building → requested` reset touched 0 rows.
- **Field Notes:** `field_notes_run_skipped "the 2:00 AM check is 1040 min past"` is only the startup catch-up.
  Tonight's 2:00 AM run is still on the regular clock (R3 photos-short still applies).
- **Still open:** B4 (`auto_held ai_trivia 2026-11-30`; a person must click Generate) and H1 (approvals: MD by
  8:00 AM, Miami by 12:00 PM, Boston by 2:30 PM). R1 (Miami may have <2 ranked events) can only be seen at 9:30 AM.

**Go/no-go now:** Morning Download **GO** (needs approval by 8:00). AI Events **GO with conditions** (R1 + approval
by 12:00 / 2:30). Networking ingest **GO**. AI Trivia Monday is still **BROKEN** until someone clicks Generate.

## ⚠ Update ~6:30 PM: VM check (gcloud logged in): Morning Download is BROKEN again

- **Social VM `helios-social-worker` (northamerica-northeast1-a): all six units `active`/`enabled`, restarted
  2026-11-28 21:22 UTC (4:22 PM EST)** by a deploy from `tommy_heliosgroup_ai` (sshd/sudo log 21:16–21:22 UTC,
  `flock /tmp/helios-social-deploy.lock`).
- **That deploy shipped exactly `e5070e50`**, the commit *before* PR #93. The md5 of `lib/stories/settings.ts`,
  `lib/ai-events/schedule.ts`, `scripts/social_worker.ts` and 5 more files match `git show e5070e50:` exactly. None of the
  sibling sessions' working-tree edits are in it (`lib/social-hub/ring.ts` absent).
  - **The $25 Stories monthly watch is live again** (`settings.ts:78 monthlyWatchUsd: 25`, `build/index.ts:78`,
    `worker.ts:423`). November spend is $26.87, so **the 3 AM Morning Download set will be `skipped`**. This deploy
    also undid whatever let the Real or AI daily run at 9 AM.
  - AI Events still runs at **12:00 PM** (`AI_EVENTS_RUN_HOUR_LOCAL = 12`) with no city binding. With the new
    12:00/2:30 slots it books both, but Miami and Boston may swap.
  - `helios-stories` boot log: `auto_held ai_trivia 2026-11-30 slot 510` (B4 confirmed).
- Social VM disk: 49 GB, 22 GB free (55%), so **R4 (drama jobs disk) is RULED OUT**.
- **Orch VM `helios-orch-worker`: `helios-worker` active since 11-24 20:29 UTC**, disk 50%, 7.2 GB RAM free, no
  error-level journal lines today; `lib/networking/{schedule,ingest}.ts` and `lib/orchestration/handlers.ts` match
  `origin/main`. **R6 is RULED OUT.**

**Fix for B3 (pick one before 3:00 AM):**
1. *Fastest, no restart:* insert `stories.settings` `monthly_watch_usd = 100000`. The deployed `settings.ts:120` reads it
   (`typeof value === 'number' && value > 0`). It takes effect on the next tick, and the row is harmless once e741b3ed is
   deployed (that code no longer reads it).
2. *Proper:* redeploy the social worker from a **clean** tree at `origin/main` (`e741b3ed` or later). This checkout is
   dirty with both sessions' uncommitted edits, so either they commit first or the deploy runs from a clean copy.
   Don't use `ALLOW_DIRTY=1` with half-finished work. Finish before ~11:30 PM.

## 0. Go / no-go for Sunday

| Type | What Sunday needs | Verdict | Blocking items |
|---|---|---|---|
| **AI Events (Miami + Boston)** | 12 PM run, both posts booked, approved, posted | **NO-GO** | B1 slots before the run; B2 never booked a slot in its life; R1 Miami may have <2 events; human approval between noon and the slot |
| **Morning Download** | 3 AM set built; approved before ~8:15 AM; posted at 8:00 slot | **GO, two conditions** | B3 the cap fix lives only on an unmerged branch, so a deploy from main brings the cap back; H1 a person must approve by ~8:15 AM |
| **AI networking ingest** (orch VM, 9 AM) | weekly ingest + details | **GO** | none (R6 VM unverified by SSH) |
| Night runs that aren't Sunday slots but count as "attempted runs" (drama 12 AM, reels 1 AM, explainers + Field Notes 2 AM, intake, carousels 3 AM refill-only, Stories trivia/RoA daily) | every run ok | **GO except Field Notes** | R3 Field Notes has skipped "photos-short" 6 nights running; R4 drama disk |
| AI Trivia (Mon 11-30 slot, made Sunday) | not Sunday, but in the 10-day streak | **BROKEN for Monday** | B4 an auto-skipped row already blocks Monday's set |

Sunday's calendar in template mode: `social_hub.slot_template` weekday 0 holds `stories/morning_download@480`
(8:00 AM) and `ai_events@540` (9:00 AM). `slot_override` adds `ai_events@690` (11:30 AM, Tommy,
2026-11-28 16:38 UTC). No other type has a Sunday slot: Carousels are Paused, and Trial Reels, Explainers,
Drama, LFD and Field Notes have no Sunday template row.

---

## 1. The last 7 nights as real postmortems

Every miss from 11-21 to 11-28. Each one is a cause that has to be ruled out for Sunday.

| Date | Type | What happened | Evidence | Applies Sunday? |
|---|---|---|---|---|
| 11-22 (Sun) | AI Events | **No post went out.** Miami: "fewer than 2 ranked events", skipped. Boston: built, then `booked: [{scheduled: null, note: "No AI Events window is open on that day…"}]`. Four more manual or scheduled re-runs 13:27–14:43 skipped the same way. | `ai_events.runs` 11-22; `social_hub.schedule` has **0 ai_events rows ever** | **Yes: B1, B2, R1** |
| 11-26, 11-27, 11-28 | Morning Download | Skipped: `monthly watch reached ($25.55 of $25)` | `stories.sets` status `skipped` | **Yes: B3** |
| 11-28 | Real or AI? | Skipped, monthly watch (set made 11-26) | `stories.sets` | Same cause as B3 |
| 11-30 (made 11-28) | AI Trivia | Skipped, monthly watch. **This row now blocks Monday** | `stories.sets` (11-30, ai_trivia, skipped) plus `MAX_AUTO_SKIPS_PER_DAY = 1` | B4 |
| 11-20 → 11-25 | Morning Download | Built (`ready`) but **never approved, never posted**. The last MD to post was 10-15 | `stories.sets` status counts: 38 `ready`, 4 `published` (all ≤ 10-15) | **Yes: H1** |
| 11-23, 11-25, 11-26 | Explainers | Slot cancelled: "Nobody approved this explainer before its slot" | `social_hub.schedule` | Same pattern (H1); no Sunday slot |
| 11-25, 11-26 | AI Drama | Slot cancelled: not approved | same | H1 pattern |
| 11-24 | LFD | Not approved before slot | same | H1 pattern |
| 11-25, 11-27 | LFD | `slot-passed` (LFD is in Approval, not Live) | same | n/a Sunday |
| 11-25 03:00 | LFD | Scheduled run `failed`, `stop_reason abandoned` (worker restart mid-run; the VMs moved to Montreal 11-24) | `lfd.runs` | Deploy-mid-run, see R5 |
| 11-21 | AI Drama | Night skipped `pool_empty` (quota 1) | `reel_ai_drama.nights` | Pool now has 11 `pooled` pitches, ruled out for now |
| 11-24 11:33 | AI Drama | Auto job failed: "Preflight: Only 0.3 GB free on the jobs disk; a reel needs 3 GB." | `reel_ai_drama.jobs` | R4: disk not re-checkable without SSH |
| 11-22 → 11-27 | Field Notes | Every 2 AM run skipped: `photos-short: 3 photo(s) are ready and a post needs 5` | `field_notes.runs` | R3 |
| 11-25 | Trial Reels | Run `partial`: source "Awesome lists" failed | `reels.runs` | Harmless (quota 0, see below) |
| last 30 days | all | **Zero publish attempts** on the spine (`social_hub.publish_attempts`, 0 rows since 10-29). Nothing has posted through the publisher in a month | query | H1: the account hasn't actually posted |

Not misses, but worth knowing:

- Trial Reels have **no template slots at all**, so every night is "quota 0, no reel written". Confirm
  that's intended.
- Carousels are Paused (`social.auto_run=false`). Every 3 AM run is `refill-only`.

---

## 2a. Update ~5 PM: the AI Events wiring change in progress (uncommitted, not deployed)

What the AI Events session's working-tree diff does:

- **The run moves from 12:00 PM to 9:30 AM** (`AI_EVENTS_RUN_HOUR_LOCAL = 9`, `_MINUTE_ = 30`, `lib/ai-events/config.ts`).
  `firstAiEventsCheckAt` now runs right away when the worker starts after today's run time (by calendar date,
  not the old "12h" test). So a deploy or restart late on Sunday still catches up.
- **City→slot binding** (`cityOwnSlots`, `aiEventsCityAt`): in template mode the earlier AI Events slot of the day
  belongs to Miami and the later one to Boston. Boston can no longer take Miami's slot, which fixes B5.
- run-today counts the day's city posts (2), which fixes B6. The calendar labels say "AI Events Miami/Boston".
- `docs/social-overnight.md` now says: "live: Sunday 10:00 AM and 12:30 PM".

How this changes the findings:

| Finding | Before | After the change | Still needed |
|---|---|---|---|
| B1 slots before the run | BROKEN (9:00 / 11:30 vs 12:00) | **FIXED 5:30 PM, see below.** Originally: At 5 PM the live rows are still template `540` (9:00 AM) and override `690` (11:30 AM). With a 9:30 run, 9:00 has passed. Because the earlier slot is Miami's, **Miami can't book at all**; Boston gets 11:30. The code is now worse for Miami than today unless the slots move. | Set Sunday's AI Events slots to **10:00 AM and 12:30 PM**, the times the new doc names: template weekday 0 `540 → 600`, and the 11-29 override `690 → 750` (or a second template row at 750). Re-check with the query in §7. |
| B5 city mismatch | RISK | **Fixed in code** (tests added in `tests/ai-events-schedule.test.ts`) | Deploy |
| B6 count of 1 | RISK | **Fixed in code** | Deploy |
| B2 / approval | BROKEN (process) | **Tighter.** `releaseDueFor` cancels an unapproved slot the moment it comes due ("Nobody approved…"). The 60-minute late rule only applies to approved posts. Miami is built ~9:31 and posts at a drifted minute in 10:00–10:15, so **a person has about 30 minutes to approve Miami**. Boston has until 12:30–12:45. | Someone is at the hub Sunday 9:30–10:00 AM. Or put Miami later (e.g. 11:00) for a wider window. |
| **New: deploy fails or misses** | — | If the social worker isn't redeployed (gcloud is still logged out), the **old code runs at 12:00** against 10:00/12:30 slots. Miami's 10:00 has passed, and the old `chooseTemplateSlot` hands 12:30 to whichever post books first. One city at best, possibly in the wrong slot. | Deploy before tonight (it also needs B3's merge). Then check the boot log line `scheduled … nextAiEventsRunAt` reads 2026-11-29T14:30:00Z. |
| **New: ingest margin** | ingest 9:00, run 12:00 | The run is at 9:30. In the last 4 weeks the ingest finished 9:04–9:05 and event details 9:06–9:11 (`outreach.orchestration_jobs`), a margin of ~20 minutes. A late ingest just means ranking uses last week's pull (W49 already has 23 Miami / 33 Boston events). | RISK, low. Nothing to do |
| R1 Miami <2 events | RISK | Unchanged. Now if Miami skips, its 10:00 slot just stays empty, and Boston keeps its own slot | Decide whether a Miami no-post counts as healthy |
| Collisions | RULED OUT | Still clear: MD Stories at 8:00 (exempt from feed spacing), the orch ingest at 9:00 on the other VM, nothing else in the 9 AM hour on `helios-social` | — |

**Done ~5:30 PM (Tommy asked: slots 2 hours later):** the live Sunday AI Events slots are now **12:00 PM (Miami) and
2:30 PM (Boston)**. Both are weekly template rows (`slot_template` weekday 0, `720` and `870`), so every Sunday has both.
The 11-29 `add 690` override was deleted, because it would have made a third slot. This clears B1:
- With the new code (9:30 AM run), Miami has ~2.5 h and Boston ~5 h to be approved.
- With the old code, if the deploy slips, the noon run still books Miami into 12:00 (open until 12:15) and Boston into 2:30. The old code doesn't bind cities, so they could swap.

Updated Sunday human timeline: **approve MD by 8:00 AM → approve AI Events Miami by 12:00 PM → Boston by 2:30 PM.**

## 2. AI Events (as first audited: the 12:00 PM run on `helios-social`)

| # | Cause | Status | Evidence | Fix |
|---|---|---|---|---|
| **B1** | **Both Sunday slots are before the run.** Slots are 9:00 AM (template) and 11:30 AM (override). The run is at 12:00 PM (`AI_EVENTS_RUN_HOUR_LOCAL = 12`). `chooseSlotTime` → `driftMinute` only books inside `[slot, slot+15]` while that range is still open (`openWindowRange`), so at noon both are closed. Result: `chooseTemplateSlot` returns null, the run says "No AI Events window is open…", and nothing books. This is exactly how 11-22 failed. | **BROKEN** | `slot_template` (0, ai_events, 540); `slot_override` (2026-11-29, add, 690); `lib/social-hub/slots/book.ts:56-78`, `lib/ai-events/schedule.ts:110-125` | **Move both Sunday AI Events slots after noon** (e.g. 6:00 PM Miami and 7:00 PM Boston, the old windows), in Calendar → Schedules for the template row and the board for the 11-29 override. Or the AI Events session changes the run hour. Either way a person must approve between noon and the first slot. |
| **B2** | **AI Events has never booked a spine slot.** Every post is still in `review`. With `require_approval` always on, a post needs a person to Approve before its slot or it's cancelled. | **BROKEN (process)** | `social_hub.schedule WHERE vertical='ai_events'` = 0 rows; `ai_events.posts` all `review` | Someone (Tommy or Lucas) approves both posts on Sunday between ~12:10 PM and the first slot. Put it on a calendar. |
| B5 | City→slot mismatch: template mode books "next free ai_events slot" with no idea of city, so Boston can take the earlier slot | **RISK** (being fixed) | `lib/ai-events/schedule.ts` uses `postWindow()` only on the legacy path | AI Events session (Chat 1). Re-check after deploy. |
| B6 | Health/run-today counts AI Events quota as 1, not 2 | RISK (display only) | `lib/social-hub/run-today.ts` `quota: d.due ? 1 : 0` | AI Events session |
| R1 | Miami has fewer than 2 ranked events, so no Miami post (11-22 failure) | **RISK** | W48 had 3 Miami events and 1 cleared the bar. W49 (11-30→12-06) has **23 Miami / 33 Boston** in `networking.events` already, before Sunday's ingest. Ranking runs only at noon, so I can't tell ahead how many clear the gates. | Accept the risk. If Miami skips again, the day can't be "healthy" under today's rules. Decide whether a Miami skip with <2 events counts as a planned no-post. |
| — | State Paused/Approval/Live | RULED OUT | `ai_events.settings`: `auto_run=true`, `publishing_live=true` → **Live**; `days=[0]` | — |
| — | `run_cap_usd` | RULED OUT | $0.50; last runs cost $0.006–$0.036 (Jev only, no Claude) | — |
| — | Daily cap for 2 slots | RULED OUT | `readCaps` ignores `social_hub.settings.daily_caps` since D20 and uses `DEFAULT_CAPS`; `ai_events.maxCap = 2` (`lib/content-type/config.ts:186`) | — |
| — | Hang guard / reaping | RULED OUT | Only fails after 45 min of no output; last run took minutes | — |
| — | Late-slot cancel (60 min) | Follows from B1 | Once B1 is fixed, a slot >60 min late (e.g. approved too late) is cancelled, never posted | Approve early |
| — | Publisher posts it | RULED OUT | `publisher_mode = live`; `publisher_heartbeat` 2026-11-28 20:38 UTC lists `ai_events` | — |
| — | Run collides with another | RULED OUT | Alone in its hour; LFD/Field Notes don't run Sunday | — |

## 3. Morning Download (3:00 AM build on `helios-stories`, 8:00 AM slot)

| # | Cause | Status | Evidence | Fix |
|---|---|---|---|---|
| **B3** | **The Stories $25 monthly watch comes back on the next deploy.** Lucas's removal is commit `8f4cc839` on **`origin/stories/remove-monthly-watch`, not merged to `main`**. `origin/main` (and this checkout, `main-l2xadw` = `e5070e50`) still has `monthlyWatchUsd: 25` and the check in `lib/stories/build/index.ts:78` and `worker.ts:423`. No `monthly_watch_usd` row exists in `stories.settings`, so the $25 default applies. November Stories spend is **$26.87**. | **BROKEN if anyone deploys the social worker from main before 3 AM** (both other sessions plan to) | `git log origin/main..origin/stories/remove-monthly-watch`; `stories.cost_events` sum for 2026-11 | **Merge `stories/remove-monthly-watch` into main before any `deploy-social-worker.sh`** (the script restarts `helios-stories` and ships this working tree). Stopgap if a deploy must go first: insert `monthly_watch_usd = 1000` in `stories.settings` (`settings.ts:120` reads it). That's a setting change, so it's Tommy's call. |
| — | Is the VM running Lucas's branch right now? | **Likely yes** (unverified by SSH) | The Real or AI daily ran at **09:00 today** and spent $1.04 (+$0.29 trivia game check), with month spend already ≥ $25. On main's code `spendHeld` would have returned "monthly watch reached". The 9:00 run time also fits a worker restart ~9 AM, right after Lucas's 8:56 commit. | Confirm after `gcloud auth login`: `git log -1` in `/opt/helios-social/app` (or diff `lib/stories/worker.ts`) |
| **H1** | **Nobody approves before 8:15 AM.** Every set waits for a person (`require_approval`, D16). In template mode the set books inside [8:00, 8:15]; once that passes, it's skipped, never posted late (`lib/stories/schedule.ts` risk 6). MD sets 11-20 → 11-25 were all built and never approved; the last MD posted 10-15. | **RISK (process; the main reason slots sat empty last week)** | `stories.sets` | Someone approves the 11-29 MD set between ~3:15 AM and 8:00 AM. Or move the MD slot later (e.g. 9:30) to give a real window. |
| — | State | RULED OUT | `series.morning_download.auto=true`, `enabled=true`, days all 7; `types.stories.publishingLive=true` → **Live** | — |
| — | Daily cap | RULED OUT | `types.stories.dailyCapUsd = 2`; MD set builds cost $0.11–$0.74 | — |
| — | Pool empty or stale | RULED OUT | `stories.pool` morning_download: 30 open, 30 refreshed in the last day (03:00 today); intake ran ok every night (`intake.runs` 28/28 ok) | — |
| — | An earlier skip blocks the day | RULED OUT for 11-29 | No 11-29 MD row exists yet; `autoHeld` only counts that date's own skipped/failed rows | — |
| — | Slot missing | RULED OUT | template (0, stories, 480, morning_download) | — |
| — | Index / migration | RULED OUT | only `uq_stories_sets_live_slot` (multi-slot applied); `slot_by` columns present | — |
| — | Refill total | RULED OUT | Nightly refill totals $1.44–$4.58 of $5; reservations settle within minutes; MD's pool refresh isn't on the ledger | — |
| — | Meta token / account gate | RULED OUT as of 5:45 AM today | `social_hub.publishing_quota` read at 10:45 UTC 11-28 (needs a valid token): 0 of 100 used; reserve 5 | Expiry date not checked (no Graph call made) |

**Update ~6 PM: B3 resolved in code.** Lucas merged PR #93 (`e741b3ed`) into `origin/main`. This checkout
(`main-l2xadw`) is already at `e741b3ed`, and `lib/stories/*` has no `monthlyWatch` left. A deploy from here no longer
brings the cap back. **It isn't deployed**, but the VM most likely already runs Lucas's branch: the Real or AI daily
spent at 9:00 AM today past the $25 cap. Leftover risk: if the VM were on older code, the 3 AM MD would skip. Confirm on the VM
after `gcloud auth login`, or close the question with tonight's deploy.

## 4. Infrastructure (both VMs, every unit)

SSH was blocked (gcloud reauth), so liveness comes from what each unit last wrote:

| Unit (VM) | Last sign of life | Status |
|---|---|---|
| `helios-social` (social VM) | 3:00 carousel run, 2:00 Field Notes/Explainers schedule, 5:45 account sweep (quota row 11-28 10:45 UTC), intake 00:00/02:40 ok | RULED OUT (alive this morning) |
| `helios-stories` | Real or AI + trivia daily 09:00–09:10 today; pool refresh 03:00 | RULED OUT (alive) |
| `helios-reels` | 01:00 run ok today; insights poll 20:28 UTC | RULED OUT |
| `helios-explainers` | 02:00 idea cycle ok, job ok (target 11-30) | RULED OUT |
| `helios-reel-ai-drama` | night 11-28 00:13 | RULED OUT |
| `helios-publisher` | heartbeat 20:38 UTC, mode live | RULED OUT |
| `helios-worker` (`helios-orch-worker`) | `outreach.orchestration_workers` heartbeat 20:42 UTC, started 11-24 20:29 (post-move), lanes incl. `maintenance`, no lane paused; networking ingest done 11-01/08/15/22 at 9:00, 4–5 min each | RULED OUT (R6: code not SSH-verified) |

| # | Cause | Status | Fix |
|---|---|---|---|
| R5 | **A deploy tonight kills a run in flight.** LFD 11-25 03:00 was `abandoned` after a restart. Both other sessions will run `deploy-social-worker.sh` today, which restarts all six social units. | RISK | Finish deploys **before 11:30 PM** (the IG photo read runs at 11:45 PM; drama at 12:00 AM). The script refuses while runs are in flight unless `FORCE_DEPLOY=1`; don't force it. |
| R7 | Deploy ships uncommitted edits: the script refuses a dirty tree unless `ALLOW_DIRTY=1`, and two sessions are editing this checkout | RISK | Each session commits its own work, and the deploy runs from a tree holding both fixes **plus** `8f4cc839` (B3) |
| R4 | Drama jobs disk fills again (0.3 GB free on 11-24) | RISK (unverified) | After `gcloud auth login`: `df -h` on the social VM. Tonight's drama night targets Tue 12-01 (quota 1, slot 13:30) |
| R6 | Orch VM on old code / ingest broken | RISK (low) | Last 4 Sundays were clean and the heartbeat is current |
| — | Unapplied migration | RULED OUT | Latest schema files on main (`seed_requests_runner.sql`, `perf_2026_11_24_social_runs_summary.sql`): table, columns and indexes all present live |
| — | DST / timezone edge | RULED OUT | DST ended 11-01; nothing falls in a DST change before 2027-03-14 |
| — | Runs colliding | RULED OUT | Per-hour rule holds tonight: 12 AM drama + intake, 1 AM reels, 2 AM explainers + Field Notes, 2:40 intake top-up, 3 AM stories + carousels (refill only), Sun 9 AM ingest (other VM), 12 PM AI Events |
| — | Publisher mode wrong | RULED OUT | `live`, heartbeat fresh, drives all non-Stories types; Stories post themselves |

## 5. Other runs tonight (count toward "every attempted run worked")

| # | Type | Cause | Status | Evidence / fix |
|---|---|---|---|---|
| R3 | Field Notes (2 AM, builds for Tue 12-01) | `photos-short` skip again | **RISK (likely)** | 6 straight nights "3 photo(s) are ready and a post needs 5". `auto_run` was turned on today 15:58 UTC (state Approval). Decide whether a `skipped` run counts as healthy; if not, add photos or turn Field Notes back to Paused until the photo pool has 5. |
| B4 | AI Trivia (made Sun for **Mon 11-30**) | The 11-30 auto set was already `skipped` (monthly watch) on 11-28. `MAX_AUTO_SKIPS_PER_DAY = 1` → `autoHeld` → **no auto retry for 11-30** | **BROKEN for Monday** | A person clicks Generate for Monday's AI Trivia once the cap is gone (`lib/stories/schedule.ts:205-213`). Note `types.ai_trivia.publishingLive=false` (Approval), so it holds the slot but won't post to Instagram either way. |
| — | Real or AI? (Tue 12-01, made Sun) | Same block? | RULED OUT | No 12-01 row yet, so nothing is held (the cap must be gone, B3) |
| — | AI Drama (12 AM, for Tue 12-01) | Pool empty / cap | RULED OUT | 11 pitches `pooled`; `per_reel_cap_usd` $10, jobs cost $7–9; refill reserve $3 |
| — | Explainers (2 AM) | Nothing to fill | RULED OUT | Thu 12-03 is outside the 2-day lead; Mon 11-30 slot already booked (not approved yet, H1) |
| — | Carousels (3 AM) | Refill-only | RULED OUT | Paused by design |
| — | Trial Reels (1 AM) | Quota 0 | RULED OUT | No slots by design (confirm) |

---

## 6. What Tommy must do before tonight (in order)

1. **`gcloud auth login`** on this Mac. Every deploy needs it, and so does a VM re-check.
2. ~~Merge the monthly-watch removal~~ **Done** (PR #93, in this checkout). Still not deployed. See the B3 update in §3.
3. ~~Move Sunday's AI Events slots~~ **Done**: 12:00 PM Miami and 2:30 PM Boston, every Sunday (§2a).
4. **Finish both deploys before ~11:30 PM**, without `FORCE_DEPLOY`.
5. **Sunday morning, before 8:00 AM:** approve the Morning Download set (built ~3:10 AM).
6. **Sunday after ~9:35 AM:** approve AI Events Miami before 12:00 PM and Boston before 2:30 PM. A slot that
   comes due unapproved is cancelled at that moment.
7. Field Notes: decide whether to leave it on (it will probably skip `photos-short` at 2 AM) or pause it.
8. Monday's AI Trivia: click Generate on Sunday (B4).

## 7. Re-check after the other two sessions deploy

- [x] `slot_template` / `slot_override` for 11-29 ai_events read template 720 and 870 (12:00 PM / 2:30 PM), with no 11-29 override (verified 5:30 PM):
      `BEGIN READ ONLY; SELECT 'tmpl', weekday::text, start_minute FROM social_hub.slot_template WHERE vertical='ai_events' UNION ALL SELECT action, ny_date::text, start_minute FROM social_hub.slot_override WHERE vertical='ai_events' AND ny_date='2026-11-29'; ROLLBACK;`
- [x] Social worker `nextAiEventsRunAt` = 2026-11-29T14:30:00Z (9:30 AM EST). The boot log shows `now` (Saturday catch-up, skipped); 14:30Z was computed offline with the deployed clock.
- [x] Deployed social VM code includes 8f4cc839 **and** both sessions' changes. It was a dirty deploy, so this was checked by md5: 73 files, all match.
- [x] All six social units `active` since 00:20:15 UTC; the abandon sweeps touched 0 rows
- [x] `stories.settings` / code: no monthly watch (no `monthlyWatch` in `lib/stories` on the VM; no setting row)
- [x] run-today counts AI Events = 2 on Sunday (code: `quota: posts`, file md5 matches on the VM; not seen live)

*Status ~7:45 PM: all checked after the 2026-11-29 00:20 UTC deploy. See the update at the top.*
