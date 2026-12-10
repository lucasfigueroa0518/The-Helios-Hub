# Caps audit: every limit that can stop, skip or shrink a social run (Sun 2026-11-29)

Written Sun 2026-11-29, ~4:30 PM EST, by a read-only audit session. It follows the Saturday postmortem
(`2026-11-28-tonight-postmortem.md`), where the Stories $25 monthly watch silently skipped Morning Download for 3 days.

**✅ Applied ~5:30 PM (Tommy: "Yes, apply all 7").** The 2× rule was approved, and settings changes 1–7 were written
in one transaction. Each was read back, and the app's own loaders parse them (`explainers` 45 / 50 / 1.5; drama 12 / dev 5,
no setting problems; Stories `ai_trivia` 8, `real_or_ai` 3 / refill 3; reels refill 3; total 20). LFD is 2 and Carousels 6.
`stories.settings.updated_by` = "Tommy (caps audit 2026-11-29)". No deploy was needed. **Item 0 (the reels $100 watch): Tommy decided to keep it.**

~~Nothing has been changed.~~ Every proposed value below is Tommy's call (on Lucas's behalf). Settings changes apply on
the next worker tick. Code changes need a social-worker redeploy before 11:30 PM, coordinated with the sibling sessions.

Evidence: `BEGIN READ ONLY; …; ROLLBACK;` on `DATABASE_URL`, plus code at HEAD `60f7b126`. Cost windows are the last 30 days
unless a row says otherwise. "Headroom" is cap ÷ 30-day max.

## The "generous" rule (proposed, needs Tommy's OK)

> **A money cap that can stop or shrink a scheduled run must be at least 2× the largest real cost that unit has had in
> the last 30 days.** Below 1.5× is **TIGHT** (fix now). 1.5–2× is **WATCH**. 2× or more is **OK**.
> The nightly refill total must be at least the sum of the per-type refill caps, so it never binds before a type's own cap.

Why max and not p90: a cap's job is to stop a runaway, not an ordinary expensive night. The p90 run already happens every
week or two, and the max is the run we know is normal. 2× max leaves room for a heavier news day and still catches a
real runaway. Count, time and disk limits aren't priced in dollars, so they get a product verdict instead.

## Go / no-go for tonight (Sun 11-29 night → Mon 11-30)

**GO on caps.** No cap skipped or stopped anything last night or today. Every Sunday miss was approval:
- Morning Download 11-29 built at 3:08 AM (`ready`, $0.45). Never approved, so the 8:00 AM slot passed.
- AI Events Miami (12:13) and Boston (14:45): both slots `cancelled`, "Nobody approved this AI Events post before its slot".
- **B4 is fixed.** Commit `60f7b126` changed `MAX_AUTO_SKIPS_PER_DAY` to count the day of the attempt. Monday's AI
  Trivia was rebuilt at 3:08 AM and is `ready` (slot 8:30 AM). It still needs approval, and `ai_trivia` is in Approval
  (`publishingLive=false`), so it won't post to Instagram either way.

**The one remaining monthly watch (M0, Text on Screen $100) can't bite tonight.** November is at about $28, and reels
have quota 0. It resets Dec 1, so it isn't a reason for a rushed deploy.

Three tight caps could still bite tonight. None has done so in the last 7 nights:

| Risk tonight | Cap | Last 30 days | What would happen |
|---|---|---|---|
| A heavy AI Trivia day | Stories `ai_trivia.dailyCapUsd` $2 | Hit once: $3.95 on 11-22 | The trivia set build is `skipped` and the day is held (one auto skip a day) |
| A long Explainers render | `per_reel_cap_usd` $20 (auto) | Max auto $19.64 (98% of the cap) | The job fails at the cap ("Spend cap reached in session B"). That happened 11-11 at the old $5 cap |
| AI Drama development | `nightly_dev_cap_usd` $2 (code default, no row) | $1.87, $1.94, $2.11 on the last three nights | The session stops early, so fewer new pitches. It doesn't skip a reel; the pool has 11 pitches |

Tonight's expected runs: drama 12 AM (quota filled through 12-01), intake 12 AM / 2:40 AM, reels 1 AM (quota 0), explainers
+ Field Notes 2 AM (Field Notes will skip `photos-short` again: 3 of 5 photos), Stories + carousels 3 AM (carousels
refill-only, Paused).

## The table

Columns: avg / p90 / max is real $ per run (or per day for day caps) over 30 days.

### Money caps

| # | Cap | Where it lives | Current | avg / p90 / max | What happens when hit | Headroom | Verdict | Proposed |
|---|---|---|---|---|---|---|---|---|
| **M0** | **Text on Screen monthly watch** | **code constant** `MONTHLY_WATCH_USD = 100` (`lib/reels/config.ts:200`), checked first in `executeRun` (`lib/reels/pipeline/run.ts:120-125`). No settings key | **$100 / month** | Sep $41.91 + 18 clips, Oct $49.34 + 30 clips, **Nov ≈ $24.30 ledger + 5 Kling clips (about $28)** | The **whole night is `skipped`** (`run_skipped_budget`), refill included. Every retry and every Run now click is blocked **until the 1st of next month**. The same shape as the Stories $25 watch | ~3.5× this month; **~1.1× of the planned full rate** (D-193: "three full reels a night is about $90/month") | **TIGHT by design**. It can't bite this month (reels are at quota 0). It would bite mid-month once reels ramp up | **Remove it** (code change + redeploy), as PR #93 did for Stories. The per-run refill cap and the make-step caps still bound a night. Or raise it to $250 |
| M1 | Explainers per render (auto) | `explainers.settings.per_reel_cap_usd`, stamped on each job | **$20** | 14.65 / 19.76 / 19.64 auto (21.55 click at $25) | The job **fails** mid-render and the slot goes empty | **1.0×** | **TIGHT** | **$45** |
| M2 | Explainers spend per day | `explainers.settings.daily_spend_cap_usd`; `lib/explainers/repository.ts:486` | **$25** | per target day max $20.49 | The night render is refused (`daily_spend_cap`). A retry after a failed render on the same day is blocked | **1.2×** | **TIGHT** | **$50** |
| M3 | AI Drama per reel (auto) | `reel_ai_drama.settings.per_reel_cap_usd`; the stop is `CAP_BACKSTOP = 2` × the cap (`lib/reel-ai-drama/production/run.ts:201,351`, MD-65: the cap itself is a warning) | $10 warn / **$20 stop** | 7.11 / 9.58 / 10.80 | Over $10: a warning only. At $20: the job stops | 1.85× of the stop | WATCH | **$12** (stop $24) |
| M3b | AI Drama daily spend | `daily_spend_cap_usd`, **code default $20** (no row; `settings.ts:95`), counted by `night_date` (`requests.ts:48`) | $20 | per night max $9.59 (1 job a night) | The night is `skipped` (`daily_spend_cap`) | 2.1× | OK at 1 reel a night. With 2 slots on one date it's 1.0× | **$30** if Drama ever takes 2 slots a day. The setter requires it to be ≥ per-reel cap |
| M4 | AI Drama nightly development | `nightly_dev_cap_usd`, **code default $2** (`lib/reel-ai-drama/settings.ts:96`), no row | **$2** | nights 0.36–2.11; last 3: 1.87–2.11 | The session stops before the next step, so fewer pitches. A person's Develop click is refused | **0.95×** (binding) | **TIGHT** | **$5** (settings row) |
| M5 | AI Drama refill | `reel_ai_drama.settings.pool_refill_cap_usd` | $3 | 1.27 / 2.01 / 2.11 | Same session, stops at whichever is lower (M4 binds first) | 1.4× | TIGHT | **$5** |
| M6 | Stories AI Trivia daily cap | `stories.settings.types.ai_trivia.dailyCapUsd`; `lib/stories/worker.ts:456`, `build/index.ts:81` | **$2** | per day 0.92 / 0.96 / **3.95** | Trivia writer and game day are held; the set build is `skipped`, and the day is held after 1 auto skip | **0.5×** | **TIGHT** | **$8** |
| M7 | Stories Real or AI daily cap | `types.real_or_ai.dailyCapUsd` | $2 | 0.90 / 1.23 / 1.42 | Same as M6 | 1.4× | TIGHT | **$3** |
| M8 | Stories (MD, GTN, FvP) daily cap | `types.stories.dailyCapUsd` | $2 | 0.28 / 0.56 / 0.86 | Same as M6, for Morning Download | 2.3× | OK | keep |
| M9 | Stories refill caps | `types.<t>.refill_cap_usd` | $2 each | trivia 0.37 / 0.52 / 0.59; RoA 0.93 / 1.13 / 1.26 | The candidate run stops when it reaches the cap | trivia 3.4×; RoA 1.6× | RoA WATCH | RoA **$3** |
| M10 | Text on Screen (reels) refill | `reels.settings.pool_refill_cap_usd` | $1.50 | 0.81 / 1.32 / 1.37 per run | The nightly idea run stops early (fewer ideas) | **1.1×** | **TIGHT** | **$3** |
| M11 | LFD run cap | `lfd.settings.run_cap_usd` | $1 | 0.37 / 0.77 / 0.81 scheduled | The run stops at the cap | 1.2× | TIGHT | **$2** |
| M12 | Carousels run cap | `social.settings.run_cap_usd` | $2.50 | builds 10-08→10-28: 1.22 / 2.21 / 2.84; 1 `cost-cap` stop | The build stops (`cost-cap`) | 0.9× | TIGHT (Paused now) | **$6** before un-pausing |
| M13 | Carousels refill | `social.settings.pool_refill_cap_usd` | $2 | 0.002 | Reserves $2 of the nightly total at 3 AM while it spends $0.002 | n/a | OK (see M14) | keep |
| M14 | **Nightly refill total** | `social_hub.settings.refill_total_cap_usd`; `lib/content-type/refill-total.ts` | **$5** | nights 1.87–4.58 settled | A refill that starts when the total is used up is **skipped** (`refill_total_capped`). One that starts near it gets a smaller cap. On 11-22 AI Trivia got $1.74 instead of $2 because carousels' $2 reservation was open at 3:00 AM | 1.1× of max night; per-type caps sum to $12.50 | **TIGHT** | **$20** (≥ the sum of the proposed per-type caps) |
| M15 | Explainers refill | `explainers.settings.pool_refill_cap_usd` | $1 | 0.17 / 0.42 / 0.61 | Idea cycle stops | 1.6× | WATCH | **$1.50** |
| M16 | AI Events run cap | `ai_events.settings.run_cap_usd` | $0.50 | 0.009 / 0.029 / 0.036 | Run stops | 14× | OK | keep |
| M17 | Field Notes run cap | `field_notes.settings.run_cap_usd` | $0.50 | 0.06 / 0.17 / 0.23 | Run stops | 2.1× | OK | keep |
| M18 | AI Events / Field Notes / LFD refills | `pool_refill_cap_usd` | $0.50 / $0.50 / $1 | ~$0 | — | high | OK | keep |
| M19 | Refill-cap setter clamp | `MAX_REFILL_CAP_USD = 5` (`lib/content-type/posting.ts:99`) | $5 | — | The hub refuses a refill cap above $5 | — | blocks M5 at $5 | keep (M5 = $5 fits) |
| M20 | Refill-total setter clamp | `MAX_REFILL_TOTAL_USD = 50` | $50 | — | — | — | OK | keep |
| — | Stories $25 monthly watch | removed in `e741b3ed` (PR #93) | gone | — | — | — | **RULED OUT**: no `monthlyWatch` left in `lib/stories`. `monthSpendUsd` remains with no callers; stale comments at `worker.ts:321,356`, `trivia/daily.ts:79` | — |
| — | Any other weekly/monthly $ watch | Drama `per_week` is retired, and its "weekly cap" comment (`cost.ts:62`) is stale: the window is the 22:00 night. Carousel monthly total and reels cost page are display only. `lib/billing-guard.ts` records GCP alerts; no social worker reads it | — | — | — | — | **RULED OUT** (only M0 remains) | — |

### Count, time and disk limits

| # | Limit | Where | Current | Last 30 days | What happens when hit | Verdict |
|---|---|---|---|---|---|---|
| C1 | `MAX_AUTO_SKIPS_PER_DAY` / `MAX_AUTO_FAILURES_PER_DAY` | `lib/stories/schedule.ts` | 1 skip / 3 failures per attempt day | Held Monday's Trivia (B4) until `60f7b126` | No more auto tries that day; a Generate click isn't held | OK now (fixed) |
| C2 | Field Notes photos minimum | Field Notes run | 5 photos | **Skipped every night since 11-19** (3 ready) | Run `skipped` (`photos-short`) | Not a $ cap. **Decide**: upload 2+ photos, or Pause Field Notes so a skip isn't a "miss" |
| C3 | Field Notes `max_pending_drafts` | `field_notes.settings` | 3 | Skipped twice (`pending-drafts`, 3 and 5 waiting) | Run `skipped` until someone approves or rejects | OK (approval rule) |
| C4 | AI Events minimum ranked events | AI Events run | 2 per city | Miami skipped 11-22 | No Miami post | Product rule; unchanged |
| C5 | Explainers `daily_render_cap` | `explainers.settings` | 2 (production mode only; mode is `development`) | not reached | Night render refused | OK |
| C6 | Type `maxCap` | `lib/content-type/config.ts` | 10 default; Trivia/RoA 1; AI Events 2; LFD 1; Drama 3 | — | Hub refuses more slots a day | OK |
| C7 | Publishing quota | `social_hub.settings.quota_reserve`, Meta 100/day | reserve 5 | 0–1 of 100 used | Publisher holds posts | OK |
| C8 | AI Drama jobs-disk preflight | drama job preflight | 3 GB free | failed once 11-24 (0.3 GB); now 22 GB free | Job `failed` at pick | OK now; re-check `df` weekly |
| C9 | Unapproved-at-slot cancel / 60-min late cancel | `releaseDueFor` (social hub) | at slot / +60 min | **Every miss this week** | Slot `cancelled` | Approval rule (H1), not a cap |
| C10 | Hang guards | per worker | e.g. 45 min no output | no hits found in run rows | Run failed | OK |
| C11 | AI Drama `daily_render_cap` | code default 2 | 2 | 30 days: not reached | The 3rd render of a day is refused (`maxCap` allows 3) | OK today (1 slot a day) |
| C12 | AI Drama harness breaker | `scripts/reel_ai_drama_worker.ts:165`, `production/jobs.ts:272` | 2 non-story failures in a row | not tripped (`auto=true`) | **Sets `auto=false`**. Nothing automatic runs until someone turns Generate back on. Logged as `auto_stopped` | Intentional (Lucas 11-07). A silent stop: **add to the Health tab** (sibling session), don't change it |
| C13 | AI Drama `NIGHT_TRIES` | `night.ts:92` | 2 tries per date | — | That date reports `already_ran_today` for good | OK |
| C14 | Explainers retry gate / once-a-day latch | `ideas/retry.ts`; worker 02:00 latch | 2 attempts 10 min apart; once a day | — | `retry_exhausted`. The night's refill stops too, and the skip isn't retried that day | OK |
| C15 | Unapproved posts leave the ring | `REJOIN_MAX_UNAPPROVED = 2`, `UNAPPROVED_MADE_DAYS = 7` (`content-type/unslot.ts:69,75`) | 2 missed slots / 7 days | likely hit this week (many unapproved) | The post silently drops out of the slot ring | Approval rule. Silent: add to Health |
| C16 | Field Notes catch-up window | `field-notes/clock.ts:44` | 2 h after 2:00 AM | — | A worker restart after 4 AM loses the night | OK; deploy before 11:30 PM |
| C17 | Morning Download needs 2 new stories | `stories/build/morning-download.ts:58` | 2 | not hit (pool 30 open) | Set `skipped` | OK |

### How close Text on Screen has come to the $100 watch (M0)

Counted the way `monthToDateUsd` counts: `reels.cost_events` plus Kling clips ($0.672 each before 10-06, $0.42 after),
from `prod_spend_since` 2026-09-30.

| Month | Ledger | Kling clips | Watch total | % of $100 |
|---|---|---|---|---|
| Sep (from 9-30) | $2.39 | 3 ($2.02) | $4.41 | 4% |
| **Oct** | $49.34 | 30 ($16.13) | **$65.47** | **65%** (peak; about $2.10 a day, steady all month) |
| Nov (to 11-29) | $24.30 | 5 ($2.10) | $26.40 | 26% |

It has **never tripped**: no `reels.runs` note starts with "Skipped: month-to-date". To reach $100 in a month takes about $3.30 a day,
roughly 1.5× October's pace. D-193's "three full reels a night" (~$90) would put it at 90%.

### Render caps (added ~6 PM, after Tommy asked)

| # | Cap | Where | Current | Real use (30 days) | What happens when hit | Verdict |
|---|---|---|---|---|---|---|
| R1 | Explainers renders per cycle | `daily_render_cap` row = 2; `ideas/cycle.ts:549,581` (`max(1, cap)`) | 2 per night cycle | 1 auto render per night; slots Mon and Thu only | The cycle renders at most 2 pool topics; the rest wait for the next night | OK (2× need) |
| R2 | Explainers renders per day (production) | `repository.ts:482`, `productionRendersForDay` | 2, **only when `mode = 'production'`** | mode is `development`, so it's off | Night render refused (`daily_render_cap`) | OK. Recheck if mode changes: in production, clicks on a date count too |
| R3 | AI Drama renders per day | `daily_render_cap`, **code default 2** (no row); `requests.ts:34,66`. It counts jobs by `night_date`, or by the date requested for clicks | 2 | Night jobs: 1 per date. 11-28 had 6 jobs (5 clicks, which bypass the cap). Slots Tue, Thu, Sat, 1 a day | The night's request is refused; the seat stays open and the ring moves on (`night.ts:213`) | OK. The night fills dates 2 days ahead, so the same day's clicks don't collide. The hub's posts-per-day setter raises it automatically (`hub-posting.ts:49`) |
| R4 | Render time | `lib/explainers/render/job.ts:401`, `lib/reel-ai-drama/render/video.ts:10` | 12 h hang backstop only (CI decision 11-10) | — | Job failed | OK |
| R5 | Morning Download video checks | `MD_VIDEO_CAP_USD = 0.5` (`lib/stories/video.ts:32`) | $0.50 per set | 0.155 avg / 0.202 max | Video checks stop; the story falls back to a photo. Not a skip | OK (2.5×) |
| R6 | LFD video finder / photo harvest | `DEFAULT_LFD_VIDEO_CAP_USD = 0.5`, `BUILDER_HARVEST_CAP_USD = 0.15` | $0.50 / $0.15 per post | not separately ledgered (inside LFD run $0.37–0.81) | Falls back to photos. Not a skip | OK, unverified |
| R7 | Drama visuals check | `visuals_check_cap_usd` (validator ≤ $0.35, ≤ per-reel cap) | code default | — | The check stops; the job carries on | OK |

**No render cap needs a change.** The count caps are 2× today's need, and the small render-step $ caps fall back to photos instead of skipping.

### Outside limits that stopped runs this month

These aren't our caps, but they stopped runs just as silently:

| Limit | When | Effect |
|---|---|---|
| TypeSafe (Jev) API credits | 11-10 | Every intake run and every Stories build failed `402 no available TypeSafe API credits` |
| Anthropic API key | 11-07 / 11-08 | Every Stories build failed `401 authentication_error` |

Neither has an alarm before it happens. Worth a balance check in the Health tab (sibling session).

## Proposed changes (all need Tommy's yes)

**Code (needs a social-worker redeploy):**

0. ~~**Remove the Text on Screen $100 monthly watch** (`lib/reels/config.ts:200`, `pipeline/run.ts:120-125`, and the note-only
   checks in `visual/run.ts:479` and `visual/video-run.ts:357`), as PR #93 did for Stories. It **can't bite tonight or this
   month** (about $28 of $100, quota 0), so my recommendation is **not tonight**. Ship it in the next planned deploy,
   ideally with Lucas's sign-off, since D-193 was his. Then nobody deploys in a rush before 11:30 PM.~~
   **Decided ~6:15 PM (Tommy): "dont touch it". The $100 watch stays as it is.** Peak use so far is 65% (Oct).


**Settings rows only. No deploy needed; each takes effect on the next tick:**

1. `explainers.settings`: `per_reel_cap_usd` 20 → **45**, `daily_spend_cap_usd` 25 → **50**, `pool_refill_cap_usd` 1 → **1.5**
2. `reel_ai_drama.settings`: `per_reel_cap_usd` 10 → **12** (stop at $24), add `nightly_dev_cap_usd` = **5**, `pool_refill_cap_usd` 3 → **5**
3. `stories.settings.types`: `ai_trivia.dailyCapUsd` 2 → **8**, `real_or_ai.dailyCapUsd` 2 → **3**, `real_or_ai.refill_cap_usd` 2 → **3**
4. `reels.settings.pool_refill_cap_usd` 1.5 → **3**
5. `lfd.settings.run_cap_usd` 1 → **2**
6. `social.settings.run_cap_usd` 2.5 → **6** (Paused today; matters on un-pause)
7. `social_hub.settings.refill_total_cap_usd` 5 → **20**

These caps only bind on outliers, so a normal night costs what it costs today. What rises is the most one bad run can
spend before it is stopped: for example, one Explainers render can go from $20 to $45.

Items 1–7 need no code change and no redeploy.

## Code notes

- **How each $ cap is measured:** Explainers `explainers.cost_events` by target date (`repository.ts:373`). Drama
  `reel_ai_drama.cost_events` by `night_date` (daily) and the 22:00 night start (dev). Stories `stories.cost_events` per
  type, by the day the set posts for (`repository.ts:499`, `build/index.ts:81`). Refill total `social_hub.refill_spend`.
  Text on Screen `reels.cost_events` + Kling clips since `prod_spend_since`. Carousels: the in-memory RunBudget →
  `social.runs.total_usd`.
- **The explainers ledger looks incomplete (unverified):** the 4 click renders on 11-28 show $15–18 each in
  `explainers.jobs.spend_usd`, but `explainers.cost_events` holds $11.42 that day. If clicks don't reach the ledger, the
  daily cap undercounts. It's lenient, not a skip risk, but the Cost page would be low.
- **Carousels reserve $2 of the refill total at 3 AM and spend $0.002.** With the total at $5, that reservation is what
  shrank AI Trivia's 11-22 refill to $1.74. M14's $20 removes the squeeze.
- **Drama's per-reel cap is a warning.** The stop is 2× (MD-65), so M3 is WATCH, not TIGHT.
- **Defaults vs rows:** `nightly_dev_cap_usd` ($2), drama `daily_spend_cap_usd` ($20) and `daily_render_cap` (2) have no
  settings rows, so the code default applies. Explainers' code defaults ($8 per reel, $10 a day) are overridden by
  rows ($20 / $25).
- Inventory source: one read-only code sweep (shared + reels read directly; Stories, Drama/Explainers and
  Carousels/LFD/FN/AE read by sub-audits; not every line number was re-checked).
