# Health tab audit: every way a post or run can change, and what the tab says

Tue 2026-12-08, Claude. Read only: code reads plus `BEGIN READ ONLY … ROLLBACK` queries, no live calls.

## Why

On 12-07 the Health tab said "Are you smarter than AI? … slot had nothing to post", but a made set had held that
slot unapproved and was later moved to 12-10 by the Stories made-set ring. The tab didn't know the ring existed. That
case is fixed (`8ce4919e`, not pushed yet). This audit lists every other mechanism that can make, book, move,
cancel, re-date, skip, delete or post something, for every content type, and checks what the tab says for each.

How the tab works: `lib/social-hub/health/day/read.ts` reads run tables, `stories.sets` and `social_hub.schedule`.
`rules.ts` turns each row into a line, and `model.ts` adds "nothing was ready for this slot" for calendar slots with
no booking. Anything the tab doesn't read, or reads without the right context, becomes a wrong line.

## The six root causes

Nearly every gap comes down to one of these.

| | Root cause | Gaps it explains |
|---|---|---|
| A | **The tab judges a slot by the post's state now, not at slot time.** It never checks whether the post was approved before its slot. | slot-passed reads approved (1); late approval reads held (10); delete or reject after the slot rewrites history (5); an unschedule or a revision on an approved Stories set flips past days (11) |
| B | **Content that exists but has no booking is invisible.** Only booked or Stories rows count. | Field Notes unbooked posts (2); failed run-time bookings (LFD, AI Events, Explainers); a ring move off a Field Notes day |
| C | **Type state is read as of today.** | Approval-mode days flip red the day a type goes Live (6); a Paused type's slots read as misses (12); template edits rewrite past days' expected slots |
| D | **Person-started work counts as the night's runs.** | Click renders on Explainers and AI Drama (4) |
| E | **Live-only outcomes have no rule.** | Missed window, Hard publish / Force post, Stories publish failure (all latent until a type goes Live) |
| F | **Stop reasons the rules don't recognise.** | made-booked (3); refill-total-capped; no-tip; cap wording variants; abandoned renders (labels) |

## Gaps, most urgent first

### Firing now (seen in production since 11-29)

| # | Gap | Types | What the tab says | What it should say | Evidence |
|---|---|---|---|---|---|
| 1 | `slot-passed` is written for **every** due booking of a type not in Live, approved or not (`lib/content-type/unslot.ts:151`) | Field Notes, LFD (any type in Approval) | "was approved and held its slot", green | "nobody approved it before its slot" | All 4 slot-passed rows since 11-29 have no approval: FN 12-02 and 12-04, LFD 12-04 and **12-08 (today)**. The 12-04 checklist row trusted this |
| 2 | Field Notes books a slot only on approval, so a made, unapproved post has no booking | Field Notes | "nothing was ready for this slot" | "nobody approved it before its slot" | Post `b9dcbc8a` for 12-01; post `d96ba8ce` for 12-08 |
| 3 | Field Notes `made-booked:` skip (the ring booked a made post, so nothing new was needed) | Field Notes | Red "run skipped", "unrecognized error" | Green "had nothing new to make" | Runs on 12-02 and 12-03 |
| 4 | Renders are read with no trigger filter (`read.ts:89, 91`) | Explainers, AI Drama | A person's click render counts as the night's run, green or red | Count auto runs only, as Stories does | 10 Explainer and 2 AI Drama click renders since 11-29 |
| 5 | A Stories set deleted or rejected **after** its slot passed | Stories | "was rejected by a person, so the slot had nothing to post" | "nobody approved it before its slot" | 9 slot-days (MD 11-20…11-25, Trivia 11-25 and 11-26, RoA 11-21 and 11-24) |
| 5b | A hub delete reads as a reject (`rules.ts:182` takes status `rejected` before the deleted flag) | Stories | "was rejected by a person" | "was deleted in the Social Hub" | 12 sets from the 11-29 bulk delete |

### Imminent (fires on the first ordinary action)

| # | Gap | Types | Trigger |
|---|---|---|---|
| 6 | "Held its slot" uses **today's** Live setting (`read.ts:170`) | All Stories (and any type that goes Live) | The day a type goes Live, every past Approval-mode held day turns red "approved but didn't go out" |
| 7 | Silent "made nothing" nights: a spend-cap hold writes no cycle row; a cycle where every render was refused writes `ok`; an AI Drama night short on its cap writes `ok`; a failed run-time booking is only logged | Explainers, AI Drama, LFD, AI Events, Text on Screen | The run reads green or is absent, and the slot two days later says only "nothing was ready". AI Events even marks it "planned" |
| 8 | A person moves a post onto an existing slot on another day (`placement.ts:363`) or reschedules a Stories set | All | The old day reads "nothing was ready" instead of "moved by a person" |
| 9 | A ring-moved Stories set is later rejected or deleted | Trivia, RoA | Its old days fall back to "nothing was ready" (the new ring fix drops it) |
| 10 | Late approval: approved after its slot | Stories | Reads "held its slot" or "approved but didn't go out" instead of "nobody approved it" |
| 11 | Unschedule, and every Stories revision on an approved set (which unschedules it) | Stories | Past held days flip to "nobody approved it"; the planned "taken off by a person" line is never used for Stories |
| 12 | Paused type: template slots still expected, plus a `paused-hold` marker counted as a booking that can hide a real miss | All | Red empty slots while Paused; a hidden miss |

### Latent until a type goes Live

| # | Gap | What it would say |
|---|---|---|
| 13 | "Missed its window; place it again to post." cancels (LFD, FN, AI Events) | "nothing was ready" instead of "approved but didn't go out" |
| 14 | Hard publish / Force post (all feed types; reels write a NULL note) | Old slot reads "nothing was ready", and the actual post shows on no day |
| 15 | Stories publish failure | Slot "was not built", and the build day turns red with the publish error |
| 16 | Release blocked (video not ready, upload not queued), Text on Screen render failed | "didn't go out" with the cause lost |
| 17 | Publish now for a Stories set on a later day | "Posted" on the old day at the new time; nothing on the real day |

### Labels and smaller cases

- **Wrong reason codes on real misses** ("unrecognized error"):
  - Field Notes: `no-tip`, `insufficient_source`, run-cap failures;
  - Stories: "daily cap reached";
  - AI Drama: `daily_spend_cap` and `pool_empty`;
  - Text on Screen: the month-to-date budget skip;
  - Explainers and AI Drama: abandoned renders ("Worker restarted…").
- **`refill-total-capped` reads as "hit its spend cap"** for Carousels and Field Notes, and as "no event cleared the bar" for AI Events. AI Events `bad-cap` reads planned when it should be red.
- **Carousels:**
  - `cost-cap` is checked before `ok`, so a run that shipped reads red;
  - a make night that shipped 0 posts (`partial`) reads green.
- **Stuck runs read grey on past days.** An idea cycle or AI Drama night left `running` is never cleaned up.
- **Field Notes run day.** Field Notes runs count on their start day, so a lead-night miss is red even when a later run filled the day.
- **Stories:**
  - two sets on one series-day: the later `ready` one hides an earlier published one;
  - a retired series adds a second line to the Morning Download row.
- **AI Drama:**
  - a later fill deletes earlier skipped night rows, which erases a red;
  - a killed job is invisible.
- **Template edits.** Editing the template re-derives past days' expected slots. The last edit was 11-28.
- **Text on Screen** shows a Clean streak with zero calendar slots and nothing posted since 11-21.
- **Not covered at all:** web-game day builds and the daily pool writers. Decide whether they belong on the tab.

## Confirmed right

- Live "Nobody approved…" releases.
- Rejects, deletes and unschedules of booked feed posts.
- Feed-type rejoin. It inserts a new booking, so the old day keeps its evidence, unlike the Stories ring.
- Calendar slot drags and schedule saves.
- Retries.
- `refill-only`, `quota-filled` and `post-exists` skips.
- AI Events no-picks days.
- `photos-short`, abandoned runs.
- Stories builds, skips, failures, approvals held in Approval mode, and the new ring-move fix.

## Corrections to the perfect-day log

- **12-04:** "LFD and Field Notes held their slots (Approval mode)" is wrong. Neither was approved (gap 1).
- **12-08:** today's green Last Few Days square is wrong for the same reason.

## Proposed order of work

1. **Root cause A**, judging a slot by its state at slot time: gaps 1, 5, 10, 11, and 9 with it. This is the most common and fires every day in this test.
2. **Root cause B** for Field Notes, plus the `made-booked` label: gaps 2 and 3.
3. **Root cause D**, auto runs only: gap 4.
4. **Root cause C**, the Live and Paused state per day: gaps 6 and 12. Needed before any type goes Live.
5. **Root cause E**, the Live-only cancels: gaps 13 to 17. Also before going Live.
6. **Labels**, gaps 7 and 8, and the rest.
7. **A guard test.** It enumerates every status, stop reason and cancel note the workers can write, from the code's own constants and literals, and fails when `rules.ts` has no rule for one. A new kind of move then breaks the build instead of showing up as a wrong square.

## Progress

- **A** done (`d727e55a`): slots judged by their state at slot time.
- **B** done for Field Notes: a made post with no booking on its day fills its slot as "was made but nobody approved it before its slot" (12-01, 12-08), or "was deleted / rejected" when that happened before the slot. Other types' failed run-time bookings (LFD, AI Events, Explainers) are not read yet.
- **F** done, with the guard test (step 7) pulled forward, Tommy 12-08: "the point of this audit is so that there aren't any reasons the health tab doesn't recognize."
  - Every status, stop reason, skip text and cancel note the workers write has its own rule: `RUN_CODES`, `STORY_SKIPS`, `CANCEL_NOTES` and the status lists in `rules.ts`; known failure texts are named in `reasons.ts`.
  - `tests/social-health-vocabulary.test.ts` holds the full catalog, and reads the workers' code: a new code, skip text or cancel note with no rule fails the build.
  - Anything still unknown at run time is never dropped or guessed: it reads red "… for a reason the Health tab doesn't know yet: <its words>".
  - Also fixed on the way: `made-booked`, `refill-total-capped`, `no-tip`, `seed-unavailable`, `insufficient_source`, `bad-cap`, `paused`; carousels' `cost-cap` / `out-of-stories` judged by ok vs partial (a run that shipped reads green, a 0-post night red); Missed window and Hard publish / Force post cancels; Stories publish failures read as a publish miss, not a build failure; retired series read planned; runs, nights and renders left running past 12 h read "stuck".
  - Live check 11-29…12-08: no line reads "unrecognized" or "doesn't know yet".
- **D** done for renders: Explainers and AI Drama renders are read `trigger = 'auto'` only, so a person's click render is no longer the night's run (guarded in `tests/social-health-vocabulary.test.ts`). Live: 7 Explainer and 2 AI Drama click renders since 11-29 dropped off. **Not covered:** a person's "Run the idea cycle now" writes `explainers.idea_cycles` rows with no marker (the request row is cleared after it runs), and the renders it requests are stamped `auto`. Telling them apart needs a `trigger` column on `idea_cycles`, set by the worker (worker change + social VM deploy). Seen on 11-30 9:38 PM, 12-02 7:39 PM, 12-05 7:52 PM. **Forced cycles (12-08):** `explainers.idea_cycles.trigger` added (`db/idea_cycle_trigger_2026_12_08.sql`, existing rows `auto`); the worker stamps `click` when `force` (`cycleTrigger` in `lib/explainers/ideas/cycle.ts`). The Health tab reads `auto` cycles only and leaves out renders requested while a `click` cycle ran (they stay `auto` because the night's caps and lead-time dating count them). Tested in `tests/social-health-forced-cycle.test.ts`. The three earlier forced cycles stay `auto`; only cycles after the worker deploy are told apart.
