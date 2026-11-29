# Slot ring — shared contract (2026-11-28)

Decisions S1–S16 and premortem P1–P8 are in `plan.md` (same folder). This file names everything more than one owner
touches. Do not rename or re-shape anything here; if you need a change, stop and report it.

## Shared modules (owner: lead session — read-only for builders)

### `lib/social-hub/ring.ts` (pure)
- `RingEntry { id: string; score: number | null; made: boolean; madeFor?: string | null; enteredAt?: string | null }`
  - `made`: a post/video exists that is NOT booked/posting/posted and NOT rejected (approved or not, S2).
  - `madeFor`: the NY date it was made for (target day). A time-sensitive made post with no day: pass the NY date it
    was made (P1). Evergreen: any value; age never excludes it.
  - `enteredAt`: ISO time the idea entered the pool (freshness, time-sensitive only).
  - `score`: the type's real score scale (never a run rank or a position, P2).
- `ringRule(vertical): RingRule` — evergreen when `leadDaysFor(vertical) > 0`; `FRESH_DAYS` window for time-sensitive.
- `ringEligible(entry, rule, day)`, `ringOrder(entries, moves, rule, day, lead?)`, `ringQueue(entries, moves, lead?)`,
  `ringForNight(list, entryOf, night: NightQueue, rule, day)`, `curriculumLead(ideas)`.
- Order everywhere: pins → drags → standing lead (Explainers syllabus, S14) → score → tie: made first → given order.
  Pins and drags skip the freshness filter (P7).

### `lib/content-type/unslot.ts`
- `PAUSED_PASSED_REASON = 'paused-passed'`; `HOLD_REASONS` includes it; `MANUAL_HOLD_REASONS`.
- `REJOIN_SINCE`, `REJOIN_MAX_UNAPPROVED = 2`.
- `unslottedSql(itemIdSql, { rejoin?: boolean })`:
  - evergreen callers pass `{ rejoin: true }` (S6/S12/S16): a `slot-passed` hold no longer holds unless the booking
    predates REJOIN_SINCE or the item is unapproved with more than 2 passes. Manual holds always hold.
  - time-sensitive callers pass nothing (unchanged).
- `cancelPassedSlots(query, notLive, paused)` writes `paused-passed` for Paused types (publisher_worker.ts).

## Per-worker rules (every builder)
1. Build the candidate list = unmade pool ideas + made posts that are not booked/posting/posted, not rejected, not
   archived, and not held by `unslottedSql(…, { rejoin: <evergreen> })` — approved OR unapproved (S2). Evergreen made
   posts whose day passed are candidates (S6); time-sensitive made posts only for their own day (ringEligible).
2. Order with `ringForNight` (or `ringOrder`/`ringQueue` where the worker uses adjustments directly). Keep the worker's
   existing pins/drags/archive inputs; drop `runLead`-style leads except the Explainers syllabus.
3. Made winner → book it (never make again). Unmade winner → make it. Booking a rejoined post (target day passed)
   books from today on (P4). A booking failure skips to the next candidate, never stops the loop (P4).
4. A night filling several dates removes each winner before the next date; one live slot per content item (P5).
5. The type's own final pick stays and runs AFTER the ring order (Text on Screen knowledge lane + miss penalty,
   Morning Download news rerank, Real or AI difficulty, Field Notes multi-tip posts).
6. No live model/API call, no web_search, no DB writes from tests; tests are offline with stubbed queries
   (CLAUDE.md). Prompt-caching code is not touched. No commits, no branches, no deploys.

## Acceptance (each builder)
- `npx tsc --noEmit -p .` shows no errors in your files.
- Your type's existing tests pass, updated only where they pin behaviour these decisions change (say which and why).
- New offline tests in `tests/slot-ring-<type>.test.ts` covering: made vs unmade by score, tie → made, unapproved made
  competes, evergreen rejoin (and the cap via SQL text), time-sensitive stale made excluded, no double-booking across
  dates, booking failure continues.
- Report: files changed, behaviour changes, tests changed, anything you could not do.
