# Migration 5: the Calendar (`/social/calendar`)

Two views: **Week** (the board on laptop, the day agenda on phone, then Ready to place and Gaps) and **Month** (numbers,
type filter, the month grid). They move onto `components/ui` parts and `brand/` tokens. Subtract only: no new UX.

## Taken away: Week

1. **The bordered pill Week / Month switch.** It becomes the Track segmented control, the same as the day tabs on Content.
2. **The bordered buttons** (Schedules, ‹ Today ›, Select). They become the tinted secondary buttons.
3. **The grey bordered "Drag in:" box and the bordered type chips inside it.** The chips become tinted pills with the
   type's dot, sitting on the page.
4. **The dashed grey border around each day column**, and the black border around today. Columns become plain white
   sheets (ring and soft shadow). Today is marked in orange: the orange date and the "now" line, as on `/design`.
5. **The type colour wash and coloured border on every slot.** Each slot becomes a white chip with a ring; the type
   still shows as its dot. The bordered Trial / Main tags become quiet grey text, still clickable.
6. **The dashed hour lines.** They become faint solid hairlines.
7. **The two lines of instructions under the board.** Cut to the legend only (Trial / Main, booked, Edited, "Times are
   New York"). The how-to ("Click a slot for details · drag to move · …") goes: the slots do what they look like.
8. **Ready to place and Gaps and warnings:** grey bordered boxes holding a grid of bordered cards (banned: card grids
   for lists). Each becomes a panel with its title outside and one row card per item; "Place…" becomes a tinted button.
9. **Phone:** the dashed day boxes become the Track control (Mon 5 … Sun 11), and the tinted, bordered slot rows
   become row cards. An open slot is a row with the ghost style instead of a dashed border.

## Taken away: Month

10. **The type filter chips' icons and grey borders.** Each chip keeps its dot and name as a tinted pill; All types is
    the dark selected pill, as now.
11. **The bordered "Day totals" dropdown.** It becomes a tinted button with the same menu (the Menu part).
12. **The grid's grey cell borders.** Days become separate white cells with a small gap; the busier-day shading stays.
    Today's black circle becomes orange.
13. **"Dots run in type order: … Day totals add up views …"** under the legend. The legend stays.

## Fixed while here
- The month grid's weekday headers read "S un", "M on" (the first letter and the rest are styled apart). They read
  "Sun", "Mon" again, one letter on phone as intended.

## Not touched
- What each view shows and in what order; the numbers row and its comparisons.
- Drag to move, drag in, drag back to remove, Select, Trial / Main switching, booking, Schedules and its settings,
  the slot detail sheet, Place…, undo and toasts.
- Every link, flag and filter; the preview note.

## Speed
Clean production build, as before: `/social/calendar` must stay at or under 171.3 KB, and hub CSS at or under 12.7 KB,
with the old `hub-calendar.css` rules removed as they move.

## Build notes: Week (2026-12-09)
- Header: Week / Month is the Track (`hx-seg`); ‹ Today › and Schedules are `hx-btn`; "Switch back…" is a ghost button.
- Board: tray pills, white day sheets (`--hx-shadow-panel`), today = sun glow + orange Today badge + orange now-line,
  solid hairlines, white slot chips with a ring, quiet Trial / Main words. Legend keeps Trial / Main, booked, Edited, NY time.
- Ready to place / Gaps: `hx-panel` head outside + `hx-list` of `ListRow` cards; Place… and fixes are tinted buttons.
- Phone: day strip is the Track; slot rows are row cards, an open slot a ring-only ghost. Drag row and Select stay desktop-only.
- Review fix (Lucas): when the week is wider than the window, sideways scrolling snaps to day edges, so no day sits
  half under the hour labels; the scroller has room on top so the columns' ring and today's glow aren't cut.
- New `app/social/(hub)/hub-calendar-hx.css` (guarded); the rules it replaces left `hub-calendar.css`. `WeekBoard`, `SlotCard`,
  `DayAgenda` guarded. `ListRow` takes `<li>` attributes (drag handlers); the hub `Menu` takes a `trigger` class.
- Speed gain: the 10 "most slots a day" numbers moved from `lib/content-type/config.ts` into `lib/content-type/caps.ts`
  (config reads them there), so the browser no longer loads every type's settings copy.

| Clean production build | Before | After |
|---|---|---|
| `/social/calendar` JS | 171.3 KB | 170.8 KB |
| `/social` (Content home) JS | 150.5 KB | 148.8 KB |
| Hub CSS (layout) | 12.7 KB | 12.7 KB |
| Calendar page CSS (gzip, minified) | 4.90 KB | 4.96 KB (month step removes more) |

`/design` snapshot: pixel-identical. Known, not from this change: `social-hub-reel-ai-drama-wiring` expects
`DEFAULT_CAPS.reel_ai_drama` to be 1, but `DEFAULT_CAPS` has read each type's maximum (3) since before this work.

## Build notes: Month (2026-12-09)
- Items 10–13 as written. Type chips are tinted pills sharing the drag row's chip style (dot + name, no icon);
  All types and a chosen type are the dark pill. Day totals is the Menu part on a tinted button. Days are white
  sheets with a 6px gap, the busier-day shading kept; another month's days are a quiet outline; today's number is
  an orange circle. The "Dots run in type order…" note is gone; the key stays (its shading swatch on brand tokens).
- Weekday headers read "Sun", "Mon" again (one letter on phone). The month screen now sits inside the `hx` scope,
  like the week, and its prev/next/Today are the same buttons as the week's.
- `hub-week.css` is now `hub-calendar-hx.css`: the month grid moved into it from `hub-calendar.css`, and shared
  sheet rules (day, phone row, month day) are written once. The drag warnings use the brand amber instead of two
  raw colours. Dead rules removed: `.sh-summary__vs .sh-delta`, `.sh-board__axis--gutter`, the duplicate phone hide.
- Review fix (both views' edge): at widths where the week nearly fits (e.g. 1280px), the last scroll stop left a
  sliver of a day beside the hours. The board now adds just enough room at its end that every stop lands on a
  day's edge, and opens on today or the last stop that keeps the right side full (WeekBoard scroll effect).

| Clean production build | Before (HEAD) | After |
|---|---|---|
| Calendar page JS | 171.3 KB | 170.9 KB |
| Calendar page CSS (gzip) | ~5.02 KB | 4.83 KB |
| Hub CSS, every page | 12.7 KB | 11.65 KB (Analytics' styles left the shared file) |
