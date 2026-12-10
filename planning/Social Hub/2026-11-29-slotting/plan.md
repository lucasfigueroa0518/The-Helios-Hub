# Slotting per content type + one pool (Bald-Eagle-Iteration, 2026-11-29)

Owner of decisions: Tommy (approves for Lucas). Builds on `../2026-11-28-slotting/` (S1–S18, CONTRACT.md).
Status: **Stage 6, contract then build** (Stages 2–3 skipped: ordering logic, parts already mapped; 5 = the 11-28 flow, unchanged). Deploy deadline tonight: 11:30 PM, clean tree, Tommy's go.

## Qualms (Lucas, quoted)
- "Slotting logic needs to be fixed for each content type, not just main page previewing. Evergreen vs.
  time-sensitive have different logics."
- "You need to resolve the logic for made vs. ideas in the pools. Bring them back together." Ideas decide what gets
  posted; having a post/video made is a **state** of the idea (a visual mark), not a separate tab. An explicit
  evergreen / time-sensitive tag per content type.
- Open from 11-28: Trivia served-first vs a pin.

## Shape published early (the Calendar session reads these; do not rename)
1. **Freshness tag.** `TYPE_CONFIG[v].freshness: 'evergreen' | 'time_sensitive'` in `lib/content-type/config.ts`
   (explicit, one per type). Read it through `poolFreshness(v)` (`lib/content-type/pool-rules.ts`, signature unchanged).
   `ringRule` reads the same function. A test pins evergreen ⇔ lead days > 0 so the two never drift.
   Values: evergreen = Text on Screen (`reels`), `explainers`, `reel_ai_drama`, `field_notes`, `ai_trivia`,
   `real_or_ai`; time-sensitive = `stories` (Morning Download), `carousels`, `last_few_days`, `ai_events`.
2. **Made state.** A pool row carries `made: PoolMade | null`:
   `PoolMade { postId: string; state: PoolRowState; stateWord: string; when: string | null; madeDaysAgo: number }`.
   `state` reuses `madeRowState` (making / failed / ready / needs_you / scheduled / posted). Null = not made yet.
   Calendar dimming needs only `poolFreshness(post.vertical)` and the post's own status. It does not need the pool row.

## Gaps per content type (read-only audit 2026-11-29, verified spot-checks)
| Type | Class | Night reads ring? | Gap |
|---|---|---|---|
| Explainers | evergreen | partly | **G1** `scheduleApproved` (`explainers/publish/schedule.ts:257`, every worker loop) books approved and rejoined renders by approval time, outside the ring, before the 2 AM fill competes. **G2** an unmade winner over the render/spend cap still takes a seat (`cycle.ts:579`). |
| AI Drama | evergreen | partly | G1 the same, via `scheduleApprovedDrama` (`reel-ai-drama/publish/schedule.ts:255`). G2 the same, including refused requests (`night.ts:203`). |
| Text on Screen | evergreen | yes | **G8** unmade candidates are only tonight's timely ideas plus a 2-slate carryover (`reels/.../scoring.ts:99`). Older open ideas never compete. |
| Carousels | time-sensitive | partly | **G6** a fresh story with a made post for another day is dropped entirely, not offered as unmade. The ring only loads when `promoteLib` is set (`scripts/social_daily.ts:174`). |
| Morning Download | time-sensitive | yes | **G7** the shortlist and Opus rerank can cut a pin (`stories/build/morning-download.ts:268`). Made sets never enter the ring (`made:false`, `stories/build/index.ts:211`). For time-sensitive that only matters on the set's own day. |
| Are you smarter than AI? | evergreen | yes | **G3** made sets never compete (`made:false`). Only approved sets rejoin, and they take the first free day ignoring score (`stories/unslot.ts:45`). Page and night disagree. **G4** served questions go ahead of pins (`ai-trivia.ts:75`), and the lean reorder can move a pin. |
| Real or AI? | evergreen | yes | G3 the same. |
| Field Notes | evergreen | yes (tips) | **G5** made posts never re-enter (`made:false`, `field-notes/sources/select.ts:259`). There is no rejoin, and a day counts as filled by date, not score. **G9** tip expiry is an age cut on an evergreen type (`select.ts:238`). |
| Last Few Days | time-sensitive (reuse) | no, own `orderForNight` | G7b a dragged story outside the shortlist disappears (`lfd/run.ts:625`). Otherwise it matches "reuse allowed, no window". |
| AI Events | time-sensitive | no, by design | Weekly city posts with their own pins/drags/archive. No gap. |

## Made + Ideas in one pool, per-type paths (memory: "each content type has its own paths")
- **Linked by idea id:** Text on Screen, Explainers, AI Drama, Carousels (when `story_id`), Field Notes (`tip_id`,
  first tip only). The made mark goes on the idea's row; the row sorts by the ring (made = tie-winner).
- **No source idea:** Stories sets (Morning Download, Trivia, Real or AI: per series × day), Last Few Days and AI Events
  (whole-list posts), Carousels with no `story_id`, Field Notes date posts. These need their own row in the same list
  (see Q3).
- **Field Notes multi-tip post:** the mark goes on every tip in `row.tips`, not only the first.
- Same `PoolScreen` for all; tabs become `Pool | Settings`. Post actions (Approve, Reject, Reschedule, Post now,
  Regenerate) open from the row's mark into the existing PostPanel. No new panels ("every pool runs the same").
- Copy that says "the Made tab" (`content-type/state.ts:53`, `publishing/actions/*`) changes to "the pool".

## Inventory (Stage 4)
- **Stays:** ring order and S1–S18; PostPanel and IdeaPanel; MadeRow visuals as the mark; 30-day made window; 7-day
  time-sensitive stale rule; pins / drags / archive.
- **Goes:** the Made tab; Explainers/Drama approval-time booking outside the ring (G1); seats spent with no slot filled (G2).
- **New:** `freshness` tag in TYPE_CONFIG; `PoolRow.made`; rows for made posts with no idea; made sets/posts in the
  Stories and Field Notes rings.

## Decisions (round 1, Tommy: "1 yes all tonight, 2 yes, 3 yes")
- **T1 Fix G1–G7 tonight**, one social-worker redeploy before 11:30 PM. G8 and G9 recorded, not tonight.
- **T2 A pin beats a served Trivia question.** Served questions lead among the unpinned; the opponent lean never moves a pin.
- **T3 One pool.** A made post with no source idea gets its own row in the same list, with the made mark, in ring
  order; a multi-tip Field Notes post marks every tip it holds.
- Lead's small call (not a product change): a made post/set holding several ideas scores as the mean of its items
  (`groupScore`, ring.ts), and a set the night would make is scored the same way over the items it would take.

## Built by the lead (2026-11-29 4:45 PM)
- `TYPE_CONFIG[v].freshness` (config.ts); `poolFreshness` reads it; `ringRule` reads `poolFreshness`; `groupScore`
  in ring.ts; `tests/content-type-freshness.test.ts` (tag ⇔ lead days).

## Build (2026-11-29 evening)
- Builders A–D met R1–R7; tsc clean project-wide.
- Lead: hub Approve on Explainers / AI Drama books only the render's own day; a night render whose day passed waits
  for the ring (`approvedBooking`, `approvedDramaBooking`, wired in `lib/publishing/actions/live.ts`). A person's own
  render (no target day) still books today on Approve.
- Integration review fixes: Field Notes made posts compete only once their own day passed and a post in review still
  fills its own day (no double make); Carousels older made post superseded when a fresh one is made; Stories pins win
  the made-set ring; Morning Download pins keep the media check; refused Explainers topics return to the pool; AI Events
  post rows show under every city.
- Also fixed (Tommy, 2026-11-29): the Content page's later days used today's slot count per type, so a type with no
  slot today (Sunday) showed none on Tuesday. `DayQuotas.byDate` + `quotaOn` (day-rank.ts, queries/day.ts).
- Known, not tonight: Field Notes Approve of a post whose day passed still books from today (R1 pattern); G8, G9.
- Tommy, 2026-11-30 ("Yes, top"): a made post waiting for approval with no idea row sits in a Needs you band at
  the top of every pool, above Up next and out of the ordered list (PoolScreen). Idea rows with a Needs you mark keep
  their ring place.
