# Calendar: every made post stays on its day (Bald-Eagle-Iteration, 2026-11-29)

Owner of decisions: Tommy (approves for Lucas). Builds on `../Calendar Look-back/PLAN.md` (posted cards on past days,
one-click drawer). Status: **Built, checked live, approved by Tommy and committed (2026-11-29).**
Reads from the slotting session (do not redefine): `poolFreshness(v)` in `lib/content-type/pool-rules.ts`; made state
`PoolMade` (pool UI only). See `../2026-11-29-slotting/plan.md` §"Shape published early".

## The ask (quoted)
- Lucas: time-sensitive posts that were made for a day and not posted stay on that day, dimmed and transparent.
- Tommy: "my altitude for this edit is too low, since it should work for every content type … all posts created from
  that day backward should appear … so that you can look back at past posts. This is not just for AI events posts."
- Tommy: "the only thing that's left saved on the calendar after a day is what was posted … any generated content
  should be saved, and then maybe a label saying whether it was posted or not should be there."
- Tommy: the card shows "the actual content piece itself", "a short description (like a headline-type thing), the date
  it was generated, and maybe a little analytics view of that post itself."
- Tommy: "all posts in the past should be dimmed, and by that logic they should all be made."
- Tommy: "you'll see it throughout the week, and then, if you want to look back, you can go into the month view, click
  into a certain week, and then see that week and all of its posts."

## Grounding (read from code + one read-only data probe)
- Past days: `lib/social-hub/views/week.ts` `boardModel` books a slot only with a post in scheduled / publishing /
  published / ready, and `WeekBoard.tsx:174` then filters a past column to `status === 'posted'` cards. So any post
  that was made for a past day and didn't go out disappears (failed, skipped, or still `scheduled`/`ready` after its
  day). `CalendarScreen.tsx` `ON_BOARD` drops failed / skipped / cancelled before the board sees them.
- A post's day is `HubPost.nyDate` ("posted, else scheduled"). A made post that was never booked has no day.
- Card data already on hand: `name` (headline), `thumb`, `generatedAt`, `lead` (lead metric vs typical). The drawer
  (PostLink → PostView) already has full analytics.
- Live today (2026-11-29, read-only): both AI Events posts made at the 9:30 AM run (Miami, Boston, "Nov 30–Dec 6") are
  `ready` with **no slot and no day**, so they sit in Ready to place, not on a Sunday slot.

## Decisions
- **D1 Altitude:** every content type, not only time-sensitive and not only AI Events (Tommy). Overrides the narrower
  Lucas wording; still reads `poolFreshness` only if a type-specific difference is decided below.
- **D2 Past = dimmed, all made:** every card on a past day is dimmed; every one is a made post (Tommy).
- **D3 Label:** each past card says whether it posted (Tommy).
- **D4 Card face:** the content (thumb), a short headline, the date it was made, a small analytics view (Tommy).
- **D5 Look back:** the week shows its own posts; Month → click a week → that week's board (Tommy).

- **D6 One home per post = its slot:** "a post should be attached to a slot that it was posted on. If a post is made
  but not posted, it should still be attached to that slot, the slot that it filled." A post shows once: its posted
  slot, else the last slot it filled; a made post never booked shows on the day it was made (Tommy: "you have it right").
- **D7 Which not-posted posts show:** failed, skipped, and booked-but-never-went, each with its reason ("Didn't post ·
  failed: quota"). Rejected or deleted posts stay off (Tommy agreed).
- **D8 Analytics on the card:** "views, likes, comments, shares … like what you see simply at the bottom of an
  Instagram post." No vs-typical ratio on the card. Click still opens the full drawer.

- **D9 Card → side view:** "it should just be something you click into that opens like a side … view of the post
  with that information and content inside of it. I feel like we already built that." It is the post drawer
  (`PostLink` → `PostDrawer` → `PostView`). Every past card, posted or not, opens it. The chip stays a chip
  (time · type · Posted / Didn't post). The drawer gains "Made <date>" and the IG row (D8) at the top of Performance.
- **D10 Today's missed slots dim too:** a booked slot on today that is past its time (slot or later booked time, +15
  min drift) and didn't post is drawn like a past one: dimmed, "Didn't post" (Tommy: "yes").
- **D11 AI Events:** "it's fixed aside from that" (the slotting changes). Check in the app only; no AI-Events code.

## Defaults taken (reversible)
- A made post that was never booked and is still waiting has no day; it stays in Ready to place (it can still be
  booked), not on the day it was made. Shown on a day only once it holds or held a slot.
- `cancelled` (unscheduled or pulled by a person) stays off the past days with rejected/deleted (D7).
- Month: each week row gets a small "open this week" link in a left gutter → `?view=week&week=<that row's Monday>`.

## Build (stages 5–6 skipped: one owner, no shared contract; the shapes below are the contract)
- `lib/social-hub/views/week.ts`: new `CardStatus` `'missed'` ("Didn't post", plus the post's note). Past days and
  today's passed slots book failed / skipped / still-scheduled / ready posts on their slot; unslotted posts on a past
  day (posted or not) are placed at their booked time, else posted time. `BoardPost.statusNote`.
- `CalendarScreen.tsx`: board posts include failed / skipped; `slim()` carries `statusNote`.
- `WeekBoard.tsx` + `SlotCard.tsx` + `DayAgenda.tsx`: past shows posted + missed, all dimmed; every one opens the
  drawer; tag Posted / Didn't post; counts "N posted · M didn't".
- `PostView.tsx`: "Made <date>" line; IG row (views, likes, comments, shares) when posted.
- Month gutter link. Offline tests in `tests/week-board-model.test.ts`.

## Built (2026-11-29, not committed — waiting on Tommy's look)
- `lib/social-hub/views/week.ts`: `CardStatus` `'missed'`; `missedText`, `pastCount`; columns carry `posted` / `missed`.
  A slot whose time passed (past day, or today past its due time + 15 min) keeps its made post: published wins, else
  a held one, else a failed / skipped one. `unslottedPast` (was `unslottedPosted`) places past posts whose slot is gone.
- `CalendarScreen.tsx`: board reads failed / skipped too; `slim()` carries `statusNote`; Month rows get a week link.
- `SlotCard.tsx`, `DayAgenda.tsx`, `WeekBoard.tsx`: missed cards open the post drawer; chip tag "✓ number" / "Didn’t
  post"; past headers "N posted · M didn’t". The chip no longer shows the vs-typical ratio (D8).
- `PostView.tsx`: "· Made <date>" on the when line; IG row (views, likes, comments, shares where the format has them).
- CSS: past and missed cards dimmed (0.62, full on hover/focus); missed also dashed and transparent; month week gutter;
  fixed the old weekday header gap ("S un") by scoping the padding to `> span`.

## Verification
- New `tests/calendar-made-posts.test.ts` (6) + `week-board-model` + `social-hub-lead-number`: 71/71 pass.
- `tsc --noEmit`: one error, in `components/content-type/ContentTypePage.tsx` (the slotting session's work in
  progress), none in calendar files.
- Fixture preview (1280px): past cards are dimmed drawer links; Month shows a week link per row
  (`?week=<Monday>`) and that URL renders the week's board. The client-side click on the link didn't navigate
  within the wait (the machine's load average was ~900 from parallel test runs); not confirmed.
- Live calendar: not checked. The page needs sign-in, and a read-only live board probe failed: every vertical's read
  timed out under the load. The earlier "AI Events posts have no slot" finding came from a partial read, so treat it
  as unconfirmed.
- No worker code touched: no redeploy needed. No DB writes, no Claude or web_search calls.

## Live check (2026-11-29, localhost:3000, read-only) and the fix it led to
- November data: nothing published; every booked slot ended `cancelled`. 75 of all cancels ever are the sweep's "Nobody
  approved this … before its slot" (the main "made, didn't post" case); others are a person unscheduling, rejected,
  deleted, hard-published. The first build kept every cancel off, so past days read "Nothing made".
- Fix: a missed-slot cancel (`adapters/common.ts` `missedSlotNote`: not approved in time, `slot-passed`, `paused-passed`,
  matching `unslot.ts` `missedSlotSql`) stays on its slot as "Didn't post · not approved before its slot". Other cancels
  stay off. `cancelNote` no longer folds every "approv" text into "Not approved before its slot" (a person's
  unschedule now shows its own words). A post back in Ready to place after a missed slot keeps that slot on the board
  (`lastMissedBooking`, from `tries`, which now carry slot + day; `lifecycle.ts`, `types.ts`).
- Seen live: week of Nov 2 shows one dimmed dashed "Didn't post" Text on Screen card Mon–Sat, "0 posted · 1 didn't";
  today shows AI Events Miami 12:00 and Boston 2:30 as "Didn't post · not approved before its slot" (D11: they did not go
  out; nobody approved them). Clicking a card opens the post drawer.
- This week's Mon–Sat stay empty: their misses were deleted by `purge-2026-11-29` (D7 keeps deleted off), and Explainer /
  AI Drama Reels can't be read locally (their DB on 127.0.0.1:54329 isn't running).
- Tests: calendar 8/8; with adapters, foundations, week-board 94/94.
