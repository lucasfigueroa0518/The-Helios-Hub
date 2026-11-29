# Slotting + Make it — living plan (Bald-Eagle-Iteration, 2026-11-28)

Owner of decisions: Tommy (approves for Lucas). Status: **Stage 6, contract then build**; earlier: Stage 5 (Stages 2–3 skipped: parts are already mapped and this is ordering logic, not prompt craft).

## Qualms (meeting 2026-11-28, quoted)
- Lucas: "I've seen cases where there's made ideas and the slot is reserved for an idea that isn't made."
- Tommy: the next pick is random — "sometimes it's the next made one, sometimes the next slotted one."
- Make it on Morning Download → "No set is due today." Agreed: "Make it should just make it."
- Lucas, per type: Morning Download = freshest ideas (recent days); Last Few Days may reuse ideas;
  Explainers and Real AI Drama = best available idea; skipped (dud-predicted) explainer ideas can be retried.
- Direction: "ideas decide what gets posted"; "has a post/video made" is a **state** of the idea.

## System map (flow order) and where each qualm lands
| # | Part | Today | Qualm |
|---|------|-------|-------|
| 1 | Pool order (page list) | made ideas first (`views/pools.ts` poolLead) | — |
| 2 | Day ranking → today's slot cards (`views/day-rank.ts` dayRanking/quotaCandidates) | last run's picks, then score; made gets no boost | made loses to unmade (Lucas) |
| 3 | Night picker, per type (explainers cycle, drama night, reels slots, carousels run, stories build) | each its own order; made only counts if approved | random pick (Tommy) |
| 4 | Booking (`slots/book.ts`) | first made/approved takes earliest free slot | random pick (Tommy) |
| 5 | Make it / Run now (`run-today.ts`, `run-today-live.ts`) | gated on today's open slots / today's top-N | "No set is due today." |

Root cause: parts 1, 2 and 3 use three different orders.

## Decisions
- **S1 One order everywhere** (Tommy: "1 yes"). Page list, today's slot cards and every night worker read one
  shared ranking; type differences only via standard config.
- **S2 Made ideas compete, they don't auto-win** (Tommy: "An approved post (or any made post, as Lucas described)
  should be placed back into the competition ring with unmade ideas to figure out which will be used.")
  Any made post counts, approved or not. Rules for the ring differ for evergreen vs time-sensitive (open).
- **S3 Make it always makes** (Tommy: "3 yes, but again, understanding the different logic behind the 2 different
  types of content: evergreen and time-sensitive."). Books the next free slot if any, else waits in Made.
  Which slot it may take depends on evergreen vs time-sensitive (open).

## Evergreen vs time-sensitive, as built today (`lib/social-hub/lead.ts`, `lib/content-type/pool-rules.ts` poolFreshness)
- Evergreen = lead 2 days: Text on Screen, Explainers, AI Drama, Field Notes, Are you smarter than AI?, Real or AI?.
  Made 2 days before its posting day, books only that target day. Unmade ideas never expire.
- Time-sensitive = lead 0: Morning Download, Carousels, Last Few Days, AI Events (own weekly clock).
  Made the day it posts; source freshness measured from the run. Unmade ideas archived 30 days after entering.
- Neither has an age rule inside the competition: yesterday's made post and a fresh idea compete the same way.
- Conflict with D17/D18 (2026-11-20): resolved by S6.

## Decisions (round 2, Tommy: "1 yes 2 yes 3 yes")
- **S4 Evergreen ring:** score (plus pins and drags) decides between made and unmade; a tie goes to the made one.
- **S5 Time-sensitive ring:** a made post competes only for the day it was made for, then is stale. Unmade ideas
  compete only inside the type's freshness window: 2 days for Morning Download and Carousels. Last Few Days keeps reuse.
- **S6 D17/D18 amended:** an evergreen made post whose slot passed rejoins the ring automatically; a time-sensitive one
  does not (stale). Approved-while-Paused stays manual.

## Decisions (round 3)
- **S7 Flow approved** (Tommy: "1 yes").
- **S8 Full scope, night workers included** (Tommy: "I think he'll add the removal of the cap by the time the worker
  runs."). Social worker redeploy only after Lucas's cap removal (8f4cc839) is on main, and only on Tommy's go.
- **S9 No "dud" change** (Tommy: "ignore, the transcript must've misheard it."). `below_gate` behaviour unchanged.

## Process (Stage 5, approved)
```
open ideas (unmade) ─┐
made posts not booked/posted (any approval) ─┼─► eligibility (evergreen | time-sensitive rule)
                     │                        │
archived / rejected / paused-hold ── dropped  ▼
                                    ONE ranking: pins → drags → score → tie: made first
                                              ▼
              today's slots = booked posts, then the top of the ranking (slotsFromOrder)
                    ┌─────────────────────────┼─────────────────────────┐
               pool page list          Content page cards        night worker: winner made → book it;
                                                                 unmade → make it
```
| Step | Reads | Responsible for | Hands on |
|---|---|---|---|
| Eligibility | idea/post, type's freshness class, day | who may enter the ring (S4–S6) | candidate list |
| Ranking (one shared pure fn) | candidates, pins/drags/archives | the single order (S1, S4) | ordered ring |
| Slot fill | ring, booked posts, day's slot count | which candidates hold the day's slots | slot winners |
| Night worker | slot winners | book made winners, make unmade ones | posts, bookings |
| Make it | the card's idea | make it now, never refuse on slots (S3); evergreen books next free slot from its day on, time-sensitive a free slot today else waits in Made | post, maybe booking |

## Inventory (Stage 4)
- **Stays:** pins / drags / archive queue (`queue.ts` queueOrder), slot booking (`slots/book.ts`), lead days,
  spend caps, approval before posting, cancel at slot time if unapproved.
- **Goes:** last-run picks leading today's slots (`runLead` in dayRanking); "made only counts once approved" in the
  Explainers / AI Drama night; Make it's open-slot gate for Stories.
- **New:** freshness window per time-sensitive type (config); made posts inside the ring; stale rule for
  time-sensitive made posts; evergreen slot-passed posts rejoin.
- Freshness uses the idea's `createdAt` (when it entered the pool); no source-date field exists on HubIdea.

## Out of scope tonight
Merging Made/Ideas tabs; evergreen vs time-sensitive tag; dimmed past posts on calendar.

## Night-worker findings (read-only maps, 2026-11-28)
- **Explainers / AI Drama:** cleanest. One `queueOrder` call each (`explainers/publish/schedule.ts:280`,
  `reel-ai-drama/night.ts:140`). Made renders count only when approved (`PLACEABLE_RENDERS` :207, drama :207-210);
  night already books its own renders unapproved and cancels them at slot time if nobody approves (B2).
- **Text on Screen:** own picker (`reels/copy/slots.ts` fillSlots): knowledge lane for slot 1, per-night miss
  penalty, up to 4 tries, carryover videos marked reusable only inside a 2-slate window. Ring would replace `orderedForSlots`.
- **Carousels:** run's fresh shortlist + pins/drags (`social/overnight/promote.ts`); made posts reused only when
  their story comes up (SH-60). `score` field holds a run rank.
- **Morning Download:** final pick is the news chain's rerank (`stories/build/morning-download.ts:343`); pool order is
  input only. No "entered pool" column (only `refreshed_at`, overwritten each refresh); existing freshness 3 days.
- **Are you smarter than AI? / Real or AI?:** bypass pins/drags; Real or AI re-sorts by difficulty.
- **Field Notes:** a post holds 3+ tips (no single score); approved posts already roll forward to later days.
- **S6 catch:** `'slot-passed'` is also written when a Paused type's slot comes due (publisher sweep), and a Live
  slot nobody approved is cancelled with a different note. The row does not say which state the type was in.

## Contract (draft)
`lib/social-hub/ring.ts` (pure): `RingEntry {id, score, made, madeFor, enteredAt}`, `FRESH_DAYS` (stories 2,
carousels 2), `ringRule(vertical)`, `ringEligible`, `ringOrder` (filter + order, optional standing `lead`),
`ringQueue` (order only, pool page), `ringForNight` (worker list + NightQueue), `curriculumLead`.
Order: pins → drags → standing lead (syllabus) → score → tie: made first → given order.

## Decisions (round 4)
- **S10 S6 refined** (Tommy: "2, sure"): a made post rejoins only if its slot passed while the type was in Approval or
  Live; a slot that comes due while Paused gets its own mark and stays manual.
- **S11 Morning Download freshness** (Tommy: "3, yes"): use its existing 3-day refresh rule (`stories/pool.ts` FRESH_MS),
  no new column tonight. FRESH_DAYS for stories set to 3 to match.
- Open: Tommy asked "why would we not add the new slotting logic now?" for the other four night workers.

## Premortem (2026-11-28; fresh reviewer + own pass)
Fixes I take as given (no product call):
- P1 Carousels made post with no day (`adapters/carousels.ts:237` nyDate null) passes the time-sensitive stale rule forever → fall back to its made date.
- P2 Carousels night `score` is a run rank (`promote.ts:144`) → feed the ring `probOf`, never the rank.
- P3 New publisher reason for a slot that passed while Paused (`paused-passed`, in HOLD_REASONS); S6 rejoin only for rows written after deploy. Publisher worker joins the redeploy.
- P4 Rejoined post books from today on (target day is past); `scheduleApproved` `break` → `continue` (`explainers/publish/schedule.ts:229`).
- P5 A night filling run day/+1/+2 removes each winner before the next date; one live slot per content item.
- P6 `made` from `contentFor()` so a card never re-makes something already made (double spend).
- P7 Pins and drags skip the freshness filter.
- P8 Page + worker ship together (separate commit from AI Events work); `idea-seeding-pool-order.test.ts` updated; new tests for P1, P2, P4, P5, P7 and the rejoin loop.
- Known limit: Morning Download `createdAt` is `refreshed_at`; made MD sets are per-slot sets, not pool entries, so S2 changes nothing for Stories.

Open for Tommy: unapproved rejoin loop; Text on Screen reuse (SH-59); syllabus vs score; Make it target day.

## Decisions (round 5)
- **S12 Rejoin is evergreen only; time-sensitive made posts expire** (Tommy: "Only evergreen; if it is
  time-sensitive, after a week, if it has not been approved or used, it should go."). A time-sensitive made post
  not approved or used within 7 days leaves Made (archived, not deleted).
- **S13 Text on Screen follows S12** (Tommy: "Similar to my response to question 1."): evergreen, so old made videos
  compete (SH-59's 2-slate reuse window goes).
- **S14 Explainers syllabus leads** (Tommy: "3, yes"), then score with made and unmade together.
- Open: Make it target day for evergreen (Tommy asked for an explanation); unapproved evergreen rejoin loop guard.

## Decisions (round 6)
- **S15 Make it on an evergreen card books its normal day** (Tommy: "1 B"): two days ahead, or the next free day
  after that. Time-sensitive Make it: a free slot today, else waits in Made.
- **S16 Unapproved evergreen rejoin cap** (Tommy: "2 yes"): rejoins at most twice without approval, then stays in
  Made until approved.

## Integration review fixes (2026-11-28)
- Text on Screen rejoin cap counts Live "Nobody approved" cancels (shared `missedSlotSql`).
- Carousels keep the selection's order for fresh stories (company spread, `spreadByCompany`); made posts, seeds and
  drags slot in by real score, made first on ties.
- Stories Make it: evergreen series made for today + lead (S15); Morning Download with every slot taken says so (a
  time-sensitive set with no slot would only expire).
- Publisher reads each type's state at most every 5 minutes.

## Decisions (round 7)
- **S17 Unapproved made posts compete only within 7 days** (Tommy: "1. Yes."): `UNAPPROVED_MADE_DAYS = 7`
  (unslot.ts), applied in Explainers, AI Drama and Text on Screen night candidates; approved posts at any age.
- **S18 Deploy** (Tommy: "3 yes"): when the full suite is green, set `REJOIN_SINCE` to that moment and tell the AI
  Events session "ready" for one social-worker deploy (includes helios-publisher).
- Builders' small calls: Carousels stale-day story not remade, pinned stale Carousels post reused, Approval-mode
  approved rejoin uncapped — not objected to. Open: Trivia served questions ahead of a pin (Tommy asked).

## Status 2026-11-28 ~6:45 PM ET
- Built and offline-tested; full suite 6482/6498 (9 failures outside this change), tsc clean.
- REJOIN_SINCE = 2026-11-28T23:22:08Z. "Ready" sent to the AI Events session for the one social-worker deploy
  (includes helios-publisher). Nothing committed; Vercel side (page cards, pool list, Make it) needs a commit + push.
- Open: Trivia served-first vs a pin (kept served-first unless Tommy says "pin wins").
- Not tonight (meeting): merging Made/Ideas tabs, evergreen vs time-sensitive tag in the UI, dimmed past posts.
