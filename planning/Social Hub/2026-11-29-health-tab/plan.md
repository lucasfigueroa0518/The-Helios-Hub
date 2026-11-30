# Health tab rework (Sun 2026-11-29): living plan

Status: **built 2026-11-29 evening, offline tests pass, checked in the running app (localhost). Not committed, not deployed.**

## Why (meeting 2026-11-28, `../2026-11-28-today-plan.md` §"Not today")
- Goal: **10 consecutive days of perfect runs, starting Sun 11/29.** The Health tab tracks that streak.
- Lucas's definition of a healthy cell (one content type × one day): "every attempted run that day worked, AND if
  the type had a slot that day, the slot was filled with the right idea."
- Fix the misleading "3 of 6" blurb and the "two days ahead" framing. Cost analytics is low priority.

## How the tab works today (mapped 2026-11-29)
- A column is a **night** (08:00 on N−1 → 07:30 on N), written by the 07:30 morning report
  (`lib/social-hub/health/job.ts`) into stored reports; the page adds a live rebuild of the newest night.
- A cell's colour is the worst of four checks (`verdict.ts`): **Made** (made ≥ target), **Ready** (slots covered on
  the *date the night fills*: N, or N+2 for made-ahead types via `quotaDay`), **Posted** (yesterday's slots
  posted), **Plumbing** (publisher alive, feeds fresh, spend near cap).
- So one cell mixes three different days: runs of the night, readiness two days out, and posts from yesterday.
  That is the "two days ahead" confusion.
- Headline "Last night, X of Y worked" counts types whose cell isn't red, so yellow counts as worked, and grey types
  drop out of Y. That is the "3 of 6" blurb.
- Spend per cell, a readiness (approval-rate) ring section, and a problems list with Copy-for-Claude briefs.
- Failure kinds a cell must be able to show (postmortem 11-28): skipped for a cap, `photos-short`, not approved so
  the slot was cancelled, `slot-passed`, run abandoned on restart, `no_picks` (Miami < 2 events).

## Tommy's qualms (his words)
- "Our biggest issue right now with the health tab is that it kind of was not exactly reporting what was actually
  happening. For example, it would say, 'made 2 of 4 of some content type' … It just seems like it's a little behind
  on what's actually going on with the app."
- "The health tab is potentially hallucinating reports rather than feeding us the live data in a presentable,
  ingestible way. It seems like the dialogue used is not really clear as well."
- "Each square should still count as that content type individually, as it is now."

### Evidence checked 2026-11-29 ~6 PM (read-only)
- The 07:30 report for 11-29 says Morning Download made 1 of 1, ready 1: looks fine. Reality: the set is `ready`,
  never approved, the 8:00 AM slot passed, **nothing posted**.
- AI Events today: run `ok` at 9:30, both slots (12:00, 2:30) **cancelled, "Nobody approved"**. Not on the stored
  report at all (the report for Sunday's posts is Monday's night).
- `publishingFor` reads `status <> 'cancelled'`, so every "Nobody approved" / `slot-passed` slot disappears from
  the report (11-27 LFD slot-passed, 11-28 AI Drama not approved: both invisible). Stories post themselves (not on
  `social_hub.schedule`), so their "posted" is always 0 of 0.
- "Explainers made 1 of 0" on 11-28: counts against a target two days out.
- Root causes: (a) a frozen 07:30 snapshot, (b) a "night" that straddles two days and checks a third, (c) counts
  instead of events, (d) cancelled slots and Stories posts never read.

## Decisions
- **H1. "Filled" means it went out.** A slot counts as filled when its post published (for a type in Approval
  mode: approved and holding its slot). A slot cancelled because nobody approved it is red, labelled "Nobody
  approved". Tommy: "I agree with question one."
- **H2. Planned no-post.** Grey (doesn't break the streak) when an agreed rule chose not to post (e.g. Miami
  `no_picks`: no event cleared the bar) or the type had no slot that day. Red when a slot existed and went empty
  for a fixable reason (cap skip, `photos-short`, abandoned on restart). Tommy: "Your recommendation looks correct."
- **H3. No "right idea" check.** The slotting system already decides which idea fills a type's slot, and Tommy has
  never seen a slot take the wrong content. The Health tab doesn't re-judge it: the slot half of a cell is only
  "did this type's slot that day get filled and go out". Tommy: "I've never seen the slot in the calendar pick the
  wrong content type."
- **H4. Three colours only: green, red, grey.** Yellow goes. Tommy: "we should drop the yellow and keep only the
  three colors."
- **H5. Each row stands alone.** A square counts for its own content type, as now. Tommy: "each square should still
  count as that content type individually, as it is now."
- **H6. Live, from the records, in plain words.** The page reads run rows and slot rows (cancelled ones and Stories
  sets included) every time it loads; no 07:30 snapshot. A square's hover is a short list of what happened that
  day ("2:04 AM run · worked", "8:00 AM slot · didn't post: nobody approved"), never "made X of Y".
- **H7. Headline says in words what broke today**, or "Today is clean ✓". Each row shows its own streak. Tommy:
  "first 2 q's yes".
- **H8. Today's square is "in progress"** (outlined) until it turns red on a miss, or green once its last slot posts.
- **H9. No 10-day counter.** Tommy: "forget the 10-day count".

## Open questions for Tommy
See the conversation; answers get recorded here with his words.

## Build contract (agreed shape: H1–H9)

New code lives in `lib/social-hub/health/day/` (pure rules + one read module). The 07:30 morning-report job,
stored reports and the night pages are left as they are (the worker and the scoreboard script still use them);
the Health page stops reading them.

```ts
type DayOutcome = 'ok' | 'failed' | 'planned' | 'pending';
type DayEvent = { vertical; day /* NY date */; kind: 'run' | 'slot'; at /* ISO */; outcome; text /* plain words */;
                  stage; reason /* reason code */; raw: string | null };
type DayTone = 'worked' | 'failed' | 'none' | 'live';
dayTone(events, isToday): any failed → failed; today with anything pending → live; any ok → worked; else none.
```

What counts as a run (scheduled runs plus renders, by the New York day they started):
| Type | Source | failed | worked | planned (grey) |
|---|---|---|---|---|
| Text on Screen | `reels.runs` | failed | ok, partial (note shown) | — |
| Carousels | `social.runs` daily | failed, cost-cap | ok, partial, skipped quota-filled | — |
| Explainers | `explainers.idea_cycles`, `explainers.jobs` | failed, capped | ok | — |
| Stories types | `stories.sets` auto builds | failed, skipped (cap) | built | — |
| Last Few Days | `lfd.runs` | failed (incl. abandoned) | ok, partial | — |
| AI Events | `ai_events.runs` build | failed | ok, skipped post-exists | skipped no picks |
| Field Notes | `field_notes.runs` build | failed, skipped photos-short | ok, partial, skipped post-exists/pending-drafts | — |
| AI Drama | `reel_ai_drama.nights`, `.jobs` | failed, capped, skipped pool_empty | ok, skipped quota_filled | — |

What counts as a slot (by the slot's New York date):
- `social_hub.schedule`, every status: published → ok; failed → failed; cancelled "Nobody approved…" → failed;
  cancelled `slot-passed` → ok (approved, held its slot in Approval mode; H1); cancelled paused / by a person /
  deleted → planned; scheduled or publishing → pending until 60 min after its time, then failed "didn't go out".
- `stories.sets` (Stories types post themselves): published → ok; ready past its slot → failed "nobody approved";
  approved past its slot → ok in Approval mode, failed while Live; skipped / failed → failed; rejected → planned.
- A calendar slot with nothing booked (from 2026-11-29 on, the day the calendar matches today's template): failed
  once 15 min past; pending before; planned for AI Events when that day's run found no event above the bar.

Page: rows per type (14 / 30 days ending today), hover = the day's events in plain words, row status + its own
streak (green days in a row; grey days neither count nor break it). Headline = what broke today, in words, or
"Today is clean ✓". Problems list built from the same failed events. Publisher becomes a chip (live heartbeat
only; there is no per-day history of it). Approval-rate rings unchanged.

## Build result (2026-11-29 ~7:30 PM)
Files: `lib/social-hub/health/day/{rules,model,read}.ts` (new), `lib/social-hub/health/load.ts`,
`app/social/(hub)/health/page.tsx`, `app/social/(hub)/preview/health/page.tsx`,
`components/social-hub/health/{HealthScreen,DayRows(new),ProblemsList}.tsx`, `app/social/(hub)/hub-ops.css`
(appended block), `lib/social-hub/health/{reasons,brief}.ts` (labels / wording),
`tests/social-health-day.test.ts` + `tests/fixtures/social-hub/health-day-fixture.ts` (new).
No worker code changed, so no VM redeploy. Tests: 9 new + 40 existing pass; `tsc` clean.

Checked live (read-only) on 11-29: Morning Download red ("8:00 AM … nobody approved it before its slot"),
AI Events red (both slots not approved), Field Notes red (photos-short), Text on Screen 11 clean days.

Known gaps:
- Explainer idea cycles store no skip reason, so one skipped for its spend cap reads as "nothing new to make".
- The empty-slot check runs from 2026-11-29 on (earlier days only show what has a record).
- The 07:30 morning-report job, stored reports and the `/health/night/[date]` pages still exist but the Health page
  no longer reads or links them. Remove them later if nobody misses them.
- Locally, Explainers / AI Drama read a local database (`EXPLAINERS_DATABASE_URL`), so on localhost those two rows
  show "Couldn't read". On Vercel (shared Supabase) they read normally.
- Reads run 4 at a time with one retry, because a 14-query burst timed out on the pooler.

## Review with Tommy (2026-11-29, after the build)
- Wording fix: a square is **one content type on one day** (row = type, column = day), as before. Only the day
  boundary changed (calendar day, not 08:00→07:30 "night").
- Open: the build's own calls Tommy hasn't made yet (partial runs, people's renders, AI Events grey rule).
- **H10. A "partial" run is a success (green).** "Partial" = the run finished its job but one of its inputs failed
  along the way (e.g. one news source didn't load). The hover keeps the note. Tommy: "seems like based on the ToS
  example you used, that was a successful run."
