# 2026-11-28: Tommy's three to-dos (from the Social Hub meeting with Lucas)

Source: Gemini notes + transcript, "Social hub meeting", 2026-11-28 10:32 EST
(Google Doc `1xk_wZnVEy2shN-U47gfnqRs8J39RwIw9QnMwrIS4hPc`, tommy@heliosgroup.ai).

**Goal set in the meeting:** 10 consecutive days of perfect runs, starting tomorrow (Sun 11/29).
A "healthy day" for a content type (Lucas) = every attempted run worked, AND if the type had a
slot that day, the slot was filled with the right idea.

Agreed order for today (Lucas): 1. AI events wiring, 2. slotting fix, 3. then an audit of tonight.

---

## Chat 1: AI events wiring (do first; it runs tomorrow, Sunday)

**What was said:** Networking events is the only type that posts twice in one day (Sunday).
Treat them as two separate pieces of content in two calendar slots, one mapped to Miami and one
to Boston. Lucas: "That runs tonight." Calendar should show "AI events Miami" and "AI events
Boston".

**What the code does today:**
- Engine is built: `lib/ai-events/` renders one post per city (Miami, Boston), Sunday 12:00 PM run
  inside `helios-social`. Legacy windows: Miami 6–7 PM, Boston 7–8 PM (`lib/ai-events/config.ts`).
- In **template mode** (`social_hub.settings.slot_source = 'template'`) `scheduleAiEventsPost`
  (`lib/ai-events/schedule.ts` ~L91) calls `chooseTemplateSlot(... AI_EVENTS_SLOT_VERTICAL ...)`,
  which picks the next free `ai_events` slot of the day **with no idea of the post's city**.
  `postWindow()` (metro → window) is only used on the legacy path. So in template mode Boston can
  take the 6 PM slot and Miami the 7 PM one, or one post can grab both orders by race.
- Slot shapes (`lib/social-hub/slots/types.ts`) carry `series` for Stories but nothing for city;
  `rules.ts` allows 2 ai_events slots/day (AE-29), `resolve.ts` errors on >2.
- `lib/social-hub/run-today.ts` counts AI Events quota as 1 (`quota: d.due ? 1 : 0`), not 2.

**Done looks like:** a Sunday with two AI Events slots books Miami into the earlier and Boston
into the later slot every time (or slots carry a city, like Stories carry a series); the calendar
labels them Miami / Boston; health/run-today counts 2 for the day; tests offline. Redeploy the
social worker (`./scripts/gcp/deploy-social-worker.sh`). Check that live `ai_events.settings`
(`auto_run`, `days`, `publishing_live`) and tomorrow's calendar actually have the two slots.

---

## Chat 2: Slotting logic fix

**What was said:**
- Lucas: "How do slots get filled? I've seen cases where there's made ideas and the slot is
  reserved for an idea that isn't made." Tommy: it sometimes doesn't pick the next idea; sometimes
  it's the next made one, sometimes the next slotted one.
- **Make it button:** Lucas pressed Make it on Morning Download and got "No set is due today."
  (`lib/social-hub/run-today.ts` L168) because the morning slot had passed. Agreed: Make it should
  just make it; disconnect it from the slot check.
- Per-type idea choice (Lucas): Morning Download = freshest ideas (recent days); Last Few Days may
  reuse ideas; Explainers and Real AI Drama = best available idea, and skipped (dud-predicted)
  explainer ideas can be retried.
- **Made vs Ideas:** made content isn't competing with unmade ideas. Ideas decide what gets
  posted; "has a video/post made" is a **state** of the idea (a visual mark), not a separate tab.
- Content types should be tagged **evergreen** vs **time-sensitive**. Time-sensitive: past unposted
  posts stay on their day in the calendar, dimmed/gray (week view currently shows nothing past
  that wasn't posted). Evergreen pools have no "past" section.

**Scope for today:** Make it button + "which idea fills a slot" (made ideas win, then per-type
rule). Tommy plans to ask the code how it works now, then state how it should work. The unified
Made/Ideas pool, evergreen/time-sensitive tag and dimmed past calendar are the bigger follow-up;
don't let them block tonight.

**Where to look:** `lib/content-type/` (`idea-queue.ts`, `pool-rules.ts`, `pool-view.ts`,
`posting.ts`, `state.ts`, `unslot.ts`), `lib/social-hub/queue*.ts`, `lib/social-hub/run-today.ts`,
`lib/social-hub/slots/` (`scheduler.ts`, `book.ts`). Remember the memory rule: every pool runs
the same (no per-type panels; type bits only via standard slots). Worker logic change → redeploy
the social worker.

---

## Chat 3: Audit for tonight (start read-only now; finish after 1 and 2 deploy)

**What was said:** Lucas: "Do an audit just on tonight to make sure nothing will stop tomorrow's
content from being made." Premortem: look for caps (Morning Download and Real AI hit a **monthly
story cap** yesterday/today; Lucas removed it), and use the last week of night-run data to see why
things didn't generate. Tonight/tomorrow: **Morning Download**, **AI networking** (ingest, Sun 9 AM
on `helios-orch-worker`), **AI Events** (Sun 12 PM). Also confirm everything set to run actually
runs.

**Approach: write the postmortem before the failure.** Assume it is Monday morning and Sunday's
runs failed: nothing generated, a slot sat empty, or the wrong idea posted. For each content type
due tonight/tomorrow, list every way that could have happened (caps, paused or off flags,
empty or stale pools, slot/calendar mismatch, worker down or on old code, expired Meta token,
spend ceilings, a migration not applied, clock/timezone edges, races between runs, a run
cancelled for being late), then check each one against the live system and mark it
ruled out / risk / broken. Look at the last 7 nights as real postmortems first: every past
failure is a cause that has to be ruled out for tomorrow. The output is that postmortem doc:
causes, evidence, fixes, and a go/no-go per type.

**Checklist (the minimum causes to rule out):**
- Both VMs up, units active, latest code deployed (`helios-social`, `helios-stories`,
  `helios-reels`, `helios-explainers`, `helios-reel-ai-drama`, orch worker for networking ingest).
- Per type: state (Paused/Approval/Live), `auto`/`auto_run`, days, `publishing_live`, spend caps
  (`run_cap_usd`, daily caps, `refill_total_cap_usd`, Stories caps), any remaining monthly/weekly
  caps (`lib/content-type/caps.ts`).
- Tomorrow's calendar: `slot_source`, Sunday's slots per type (incl. 2 AI Events), idea pools not
  empty for each slotted type.
- Last 7 nights: run rows / misses (`lib/content-type/run-misses.ts`, `run-status.ts`) and worker
  journal errors; list each failure with its cause.
- Meta/Instagram token valid; publisher mode as intended.
- Output: a short go/no-go per type for tomorrow, with fixes.

**Rules:** read-only DB checks only via `BEGIN READ ONLY; …; ROLLBACK;` (never `SET` on the
pooler). Do not trigger any live run or model call; this is inspection.

---

## Not today (from the meeting, Tommy's)
- Health tab + Analytics tab rework, due **tomorrow night** (cells = runs succeeded + slot filled
  with the right idea; fix the misleading "3 of 6" blurb and the two-days-ahead framing; cost
  analytics is low priority).
- Update Instagram name/bio: "For the AI community, AI news, lessons, and entertainment … built by
  the engineers at Helios Group" (Lucas said wait).
- Add a task card to Trello.
- Monday evening: W Core decisions meeting.
