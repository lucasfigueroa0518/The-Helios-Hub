# What a "perfect day" means (10 perfect days in a row)

Draft, Sat 2026-12-05. Open questions for Tommy are at the bottom.

## Why this doc exists

The Health tab answers one question per content type per day: did every run work, and did every slot go out
(Health plan H1 to H9, `2026-11-29-health-tab/plan.md`). It doesn't check the rest of the system: idea pools,
revisions, insights, cost, the web game, or whether the Health tab itself is telling the truth. Under H9 the tab
also stopped counting to 10. This checklist is the scorecard for the whole system. A day is perfect only when
every line passes.

**The day being judged** is New York date D. Its window runs from the evening before (pool refills and the 11:45 PM
photo read on D−1) through the night runs and the day's posts, and ends with the next morning's insights sweep
(5:00 to 5:45 AM on D+1). Score D on the morning of D+1, after 6:00 AM.

**Pass / Fail / Excused.** Excused matches the Health tab's grey: an agreed rule chose not to act (no slot that day,
AI Events `no_picks`, a person paused the type). An excused line neither counts toward the streak nor breaks it.

---

## 1. Platform stayed up (the base everything else needs)

| # | Check | Pass when | Where to look |
|---|---|---|---|
| 1.1 | Social units ran all night | Every unit on `helios-social-worker` is `active`, with 0 restarts and 0 OOM kills between 10 PM D−1 and 9 PM D | `systemctl status` / `journalctl` on the VM (read-only SSH) |
| 1.2 | No deploy in the night window | No worker deploy or restart between 11:30 PM and 4:00 AM (a restart abandons the running run) | VM journal, deploy history |
| 1.3 | Publisher alive | `publisher_heartbeat` is under 5 min old all day and lists every Live vertical | Health tab publisher chip |
| 1.4 | VM code matches what we shipped | VM code = the deployed commit; no undeployed worker fix left waiting | `deploy-social-worker.sh` output / md5 check |
| 1.5 | No crashed or hung runs | No run left `running` past its hang guard and no run reaped at boot | Health tab ("cut off"), each type's `runs` table |

## 2. Idea pools refilled

| # | Check | Pass when | Where to look |
|---|---|---|---|
| 2.1 | Each pool refilled on time | Last refill is within the type's normal cadence: nightly (Text on Screen, Explainers, Carousels, the three Stories types), 10 PM while under 5 pitches (AI Drama), twice a week (Last Few Days), Sunday (AI Events), each run (Field Notes). No pool shows the stale note | Pool tab per type (`lib/social-hub/views/pools.ts`, `REFILL_CADENCE`) |
| 2.2 | Refills stayed in budget | No refill ended `refill_total_capped`. The night's refill total is at or under `refill_total_cap_usd` (set to $24 as of 12-05; the code default is $5). Any `refill_capped` is noted | `social_hub.refill_spend`, Cost page |
| 2.3 | **Usable** supply covers the next 2 days | Count what the next stage will actually take, using that stage's own filter, not the raw pool size. Field Notes: tips on the current scorecard plus photos. Real or AI?: real and AI rows both present. LFD: usable candidates. AI Drama: pitches. Every type has at least 2 days of usable supply | Readiness-audit method (`2026-11-30-readiness-audit.md`) |
| 2.4 | Shared feeds fresh | Intake ran at 12:00 AM and 2:40 AM, within its caps. The 11:45 PM Instagram photo read ran (or was skipped only because Meta isn't configured) | Worker logs, `intake` runs |
| 2.5 | Nothing wrong in the queue | No idea that was archived, deleted or already posted sits at the top of a pool. Pinned ideas stay pinned | Pool tab, spot-check the top 3 per type |

## 3. Night runs worked

One line per type with a run scheduled for D (or a run that fills D, for made-ahead types). This is the Health
tab's **run** half.

| # | Check | Pass when |
|---|---|---|
| 3.1 | Every scheduled run started on its clock | Text on Screen 1:00, Explainers 2:00, Field Notes 2:00 (its days), Carousels / LFD 3:00, Stories 3:00, AI Drama 12:00 AM, AI Events Sunday 5:30 AM (9:30 until 12-06) |
| 3.2 | Every run ended ok | Status `ok`, or `skipped` for a planned reason (`quota-filled`, `post-exists`). No `failed`, no cost-cap stop, no `photos-short` / `no-tip` / `pool_empty` |
| 3.3 | Made the right number | The run made `quota − placed` for the date it fills. When it made fewer, the reason is logged (`fill_reduced`) |
| 3.4 | Spend within run caps | No run hit its `run_cap_usd` / daily render cap unless that was planned |

## 4. Approved in time

| # | Check | Pass when |
|---|---|---|
| 4.1 | Everything made for D was reviewed before its slot | Each post for D is approved (or rejected and replaced) before its slot time. No slot cancelled with "Nobody approved" |
| 4.2 | Made-ahead content is waiting with a deadline | Explainers and AI Drama made for D+2 show in "Needs you" |

> Not every miss here is the system's fault. See open question Q1.

## 5. Slots filled and posted

The Health tab's **slot** half (H1: "filled" means it went out).

| # | Check | Pass when |
|---|---|---|
| 5.1 | Every calendar slot on D had a post | No template slot left empty 15 min past its time. No slot purged with nothing remade (readiness gap G2) |
| 5.2 | Every Live slot published | `social_hub.publish_attempts` = `published` with a permalink, within the lateness rule. Stories: every frame has an `ig_media_id` |
| 5.3 | Approval-mode slots held | Approved and kept their slot (`slot-passed` after approval counts as pass) |
| 5.4 | Posted the right thing | The permalink matches the post the hub shows on that slot. When a post was revised, the revised version went out (see 6.4) |
| 5.5 | Account gate never blocked us | No attempt failed on `quota_reserve`. Feed posts stayed at least 30 min apart |

## 6. Revisions worked (only when someone asked for one)

Excused on a day with no revision requests.

| # | Check | Pass when |
|---|---|---|
| 6.1 | Every request finished | Each revision requested on D ended `applied`, `undone`, or `blocked` with a plain note the person could act on. None stuck in `requested` / `running` (the worker gives up after 2 h, `STALE_RUNNING_MS`). None `failed` |
| 6.2 | Questions got answered | Any `asking` row was answered, and the change then ran |
| 6.3 | Only the named part changed | Before/after show that only the requested part (slide, photo, wording) moved. Nothing else on the post changed |
| 6.4 | The revised post is the one that ships | When the revised item was slotted, the posted media matches the after-state, not the original |
| 6.5 | Spend held | No revision went past its cap without a person allowing it (`paused_at_cap` / `paused_at_ceiling` means it waited, which passes) |
| 6.6 | Undo works | When someone clicked Undo or Restore original, the part went back and the post still renders |

## 7. Health tab told the truth

The tab is our main instrument, so check it against the records every day.

| # | Check | Pass when |
|---|---|---|
| 7.1 | D's squares match reality | Pick 2 types (rotate them). Their square colour and hover lines agree with the `runs` rows and slot rows for D |
| 7.2 | Today's square resolved | By the end of D every square is green, red or grey. None still "in progress" after its last slot |
| 7.3 | Every red has a problem entry | The Problems list holds every failed event, in plain words, with a working Copy-for-Claude brief |
| 7.4 | Deletes and purges show | A slot freed by a delete or purge shows its end state ("deleted", remade or empty). It never silently disappears |
| 7.5 | Page loads | Health, Today, Calendar and Cost load without errors (no 500s, no empty states caused by a failed read) |

## 8. Insights, cost and the side outputs

| # | Check | Pass when |
|---|---|---|
| 8.1 | Insights read | Per-type sweeps at 5:00 to 5:30 and the 5:45 account sweep ran with 0 Meta errors. Every post from D−1 has its first `media_insights` row. Stories reads every 2 h |
| 8.2 | Cost page agrees | D's spend on the Cost page matches the run rows, within a few cents. No type over its daily cap |
| 8.3 | Real or AI? web game | Tomorrow's 5-image day was built at 3:30, locked at 11 PM, and exported at `/api/public/real-or-ai-game/days`. No `roa-game: ALERT` line |
| 8.4 | Calendar and Today page match | Every post shows on the day it filled, posted or not. No "Not made yet" for something that was made |

## 9. Tomorrow is set up (checked the evening of D)

A day isn't perfect when it leaves tomorrow broken. These come from the readiness audit's evening list.

| # | Check | Pass when |
|---|---|---|
| 9.1 | Every slot in the next 36 h has a Live (or deliberately Approval) type behind it | |
| 9.2 | No slot is cancelled that no night will refill (G2) | |
| 9.3 | Usable supply for tonight's runs ≥ need (2.3, simulated) | |
| 9.4 | No undeployed worker fix and no planned deploy in the night window | |

---

## Daily log

Copy one row per day. A day counts toward the 10 only when every section is ✓ or excused.

| Date | 1 Platform | 2 Pools | 3 Runs | 4 Approvals | 5 Posted | 6 Revisions | 7 Health | 8 Insights/cost | 9 Tomorrow | Perfect? | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Fri 12-04 | ✓ (VM checked 12-06: all 6 units up all day, 0 restarts, no out-of-memory kills, VM up since 11-24) | ✗ Real or AI? has 1 unused image left | ✓ | ✗ Morning Download not approved | ✗ Morning Download 8:00 didn't go out; LFD and Field Notes held their slots (Approval mode) | ✗ LFD revision never applied: the follow-up lost context | ✓ matches the DB for LFD, Field Notes and Morning Download | ✓ | ⚠ AI Events Sun: approve between 9:30 and 12:00 | **No** | Scored 12-05 by Claude. Nothing has posted to Instagram since 10-28. Text on Screen has no calendar slots. Correction 12-08: LFD and Field Notes did NOT hold their slots; neither was approved, the tab's "held" line was wrong (2026-12-08-health-tab-move-audit.md gap 1) |
| Sat 12-05 | ✓ (VM checked 12-06: no crash, restart or out-of-memory kill. Three deploys at 7:50, 8:23 and 8:46 PM, about 2 min down each, all outside the night window. 1.4: main's code was missing from 7:50 to 8:46 PM, fixed the same evening) | ✗ Real or AI? started the 3 AM run with 1 unused. The run kept 10, but only 3 real. Refills $3.81 of $24 | ✓ every run ok | ✗ Morning Download 8:00, Real or AI? 8:30, AI Drama 5:19 PM not approved | ✗ nothing posted: all 3 slots cancelled "nobody approved it" | excused (no requests) | ✓ AI Drama and Stories match the records | ✓ insights read 05:45; game days 12-05 and 12-06 built and locked, 5 images each | ✗ AI Events 12:06 PM slot on 12-06 already cancelled (not approved) | **No** | Scored 12-06 by Claude. Every miss was an approval ("people"); the system ran clean except Real or AI? supply. The game has been 11 real of 40 over 8 days, so the 50/50 fix was built 12-06. 14 revision questions are still unanswered (Stories 11-01..03, Explainers 11-19, LFD 12-04) |
| Sun 12-06 | ✓ (VM checked 12-07: no crash, restart or out-of-memory kill; the only stop/start was the 5:41-5:43 PM deploy; VM up since 11-24). Two deploys, orch 4:03 PM and social 5:43 PM, both outside the night window; VM code matched the shipped commit after 5:43 PM. The social restart set off one extra AI Events run at 5:43 PM that skipped (post-exists, $0) | ✗ Real or AI? started the 12-07 3 AM run with only 6 unused. Every other pool refilled; refills $4.12 of $24 | ✓ every run ok (Text on Screen, Explainers, Carousels, Field Notes, Stories, AI Drama, AI Events 9:30) | ✗ Morning Download 8:00 and AI Events 12:06 and 2:35 PM not approved | ✗ nothing posted: all 3 slots cancelled "nobody approved it" | excused (no requests; the 14 old questions are still unanswered) | ✓ Morning Download and AI Events match the records; every 12-06 square resolved; every 12-06 red is in Problems (all approvals). Page loads (7.5) not checked | ✓ intake 12:00 and 2:40 AM ok; insights read 05:45; game day 12-07 locked 11 PM, 12-08 built 3:31 AM | ✓ | **No** | Scored 12-07 by Claude. Again every miss was an approval ("people"), plus Real or AI? supply going into the night. The 50/50 fix worked on its first night: the 12-07 run kept 14 (9 real, 5 AI) over 2 rounds, round 2 writing 10 real; the pool is now 7 real and 8 AI, and the 12-08 game draft is 4 real and 1 AI. The 12-07 game day (built before the fix) is 1 real, 4 AI |
| Mon 12-07 | ✓ (VM checked 12-08: no crash, restart or out-of-memory kill; the only stop/start was the 7:23-7:26 PM deploy of the video-frame fix, outside the night window) | ✓ refills $2.77; Real or AI? now 9 real and 10 AI unused | ✓ every run ok (Text on Screen 1:00, Explainers 2:00 nothing new, Carousels refill-only, Morning Download built 3:13, AI Drama 12:06 nothing new; no Field Notes night) | ✗ Morning Download 8:00, "Are you smarter than AI?" 8:30, Explainer 1:02 PM not approved | ✗ nothing posted (approvals) | ✗ the color fix on Morning Download frame 3 turned its video into a still with the old orange poster (fixed 9d5928d5, deployed 7:26 PM; frame 3 not redone yet). "Swap frame 2's story" ended Not changed (no such revision yet: the idea swap design). One question left unanswered | ✗ "Are you smarter than AI?" 8:30 shows "nothing to post: the set was skipped". The real story: the made set sat unapproved and moved to 12-10 at 3:28 AM 12-08, and the tab only sees the skipped row (same on 12-03). Every other square matches | ✓ intake 12:08 and 2:43 AM ok; insights 5:00 and 5:30; game day 12-08 locked 11 PM (4 real, 1 AI), 12-09 built 3:33 AM (3 real, 2 AI) | ✓ (Field Notes 12-08 10:00 has a post made 12-06 that books only once approved) | **No** | Scored 12-08 by Claude. With approvals set aside (the 10-day test is about the system, not posting), two system misses: the video-frame revision bug (fixed and deployed the same day) and the Health tab mislabelling a slid Stories set |

**Streak rule:** one failed line resets the count to 0. Fixing it afterwards doesn't un-fail the day, but write
down what was fixed so the same failure can't break the next streak.

## Open questions for Tommy

- **Q1. Human misses.** When a slot fails only because nobody approved it, does the day fail? Recommendation: yes,
  for the streak (the goal is that posts go out), but log it as "people" and not "system" so we can tell them apart.
- **Q2. Rescues.** When someone has to step in to save a slot (Generate by hand, place a reel, re-run a type), is
  the day still perfect? Recommendation: no. Ten perfect days should mean the system ran on its own, with approvals
  as the only human step.
- **Q3. Types in scope.** Do types still in Approval mode, or Paused (AI Trivia, Field Notes while
  `publishing_live` is off), count? Recommendation: each type is held to its state. Approval types pass on 5.3.
  Paused types are excused.
- **Q4. Who scores it, and when.** Recommendation: score every morning at about 9 AM for D−1. Section 9 is checked
  the evening before each night.
