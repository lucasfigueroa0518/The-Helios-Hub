# Migration 14: Resource Tracker (`/resource-tracker`)

Both views (Networking calendar, Are you smarter than AI?) move onto `components/ui` parts and `brand/` tokens inside an
`.hx` wrapper. Subtract only: no new UX. Same URLs (`?view=`, `?range=`), same numbers, same order.

## Taken away
1. **The bordered page card** around everything (card header strip + body). The title "Resource Tracker" sits on the
   page in Pragmatica with the sun glow, the line under it in quiet grey; the content sits on the ground.
2. **The two bordered segmented pills.** The resource switch becomes the Track control in orange (it is "where you
   are"); the range becomes the plain Track control. Their icons (calendar, gamepad) go. Both become links with the
   same `?view=` / `?range=` URLs.
3. **The four bordered stat cards per view.** They become one number-tile strip (label, value, then the same grey
   sub line). Phone: two across.
4. **Grey borders and grey header rules on every chart and panel** (charts, Top events, By city, Most games played,
   Questions, Today and tomorrow). Each becomes a white sheet (`Panel` look); its title and grey sub line sit above it,
   with the legend, the Table button and the day arrows on the right of that head.
5. **The bordered "Table" / "Chart" pill.** It becomes a small quiet button.
6. **The blurred, bordered chart tooltip.** It becomes a floating card (`shadow.float`), same rows.
7. **Grey grid/axis/table lines.** They become hairlines (`color.line`); chart colours come from `brand` chart tokens
   (same hues as today: orange, blue, teal).
8. **The green chip on the correct option** and the blue "AI picked B" pill. Green is for success on Health/cost only,
   and state is quiet: the correct option becomes ink, semibold, with the check icon; "AI picked B" becomes grey text
   with its check or ✕ icon.
9. **The amber "Draft · 4 of 5" pill and the blue "AI right on 3 of 5" pill** in Today and tomorrow. Both become
   quiet grey text, as "Locked" already is.
10. **The "✓" text glyph** after the correct option in Today and tomorrow (glyphs as icons are banned). It becomes the
    same check icon as in Questions.
11. **The old spinner** while a view loads. It becomes the design system's skeleton of the page (tiles + sheets).
12. **The old date field and buttons** in Today and tomorrow. The date becomes a sunken well (`Input`), Save the flat
    primary button, Pull a small tinted button.

## Calls for Lucas
- **A. The ★ in the players grid** ("beat the AI") is a glyph. Recommended: swap for a 10px Lucide star, same place
  and meaning (the grid's note keeps saying "★ beat the AI" → "the star: beat the AI").
- **B. Pull and Save keep the browser's confirm box** ("Pull this question?…"). The system's confirm card is for
  spending money; replacing the box would be new UX. Recommended: keep.
- **C. Tables stay tables** (players grid, chart table view): numbers to read across, as on Analytics.

## Not touched
- What each view shows and in what order; every number, note, sub line and empty text.
- Chart shapes (bars, stacked bars, lines, end labels, crosshair, table view), heat cells, bar lists, the questions
  stepper, the launch date, Pull, the 11 pm lock and the builder.
- `/api/resource-tracker/*` and `/api/stories/trivia-game` (still used by Today and tomorrow).

## Speed
Today the whole page is one client component: HTML → JS → then it fetches the stats → then it draws (a waterfall,
and the spinner is all you see first). Plan, no visible change:
- The page reads the stats on the server (same functions the API calls) and draws tiles, bar lists, tables and
  questions as server markup. Only the charts, the questions stepper and Today and tomorrow stay client code.
- The view/range switches become links (no `useRouter`/`useSearchParams` client code); `loading.tsx` shows the skeleton.
- The stylesheet is rewritten on `hx` tokens and shrinks; it stays loaded by this route only.
- Double submits: Save and Pull get a guard that holds from the click (today two fast clicks can send two POSTs before
  the button disables).

Before/after numbers: added once built (coordinator's clean build). Shots: need a signed-in browser.

## Lucas's calls (2026-12-09)
Approved as recommended: A, the star icon; B, keep the browser confirm box; C, tables stay tables.
Visual: `visuals/resource-tracker/subtract-list.html` (built from `src.html` with tokens, hx.css and Pragmatica inlined).

## Built (2026-12-09)
Files: `app/resource-tracker/{page,loading,layout}.tsx`, `resource-tracker.tsx` (now a server file), `resource-tracker.css`,
`components/resource-tracker/{TrackerChart,GameDaysPanel,QuestionsStepper}.tsx`, `short-date.ts`.
- Stats read on the server in `page.tsx` (same `calendarStats` / `gameStats` calls as the API routes; those routes stay).
- Client code left: the chart, the questions stepper, Today and tomorrow. View/range are `next/link`s (replace, no scroll).
- Chart `extra` is now per-day data rows instead of a function, so the server can pass it.
- Save/Pull: a ref guard from the click plus try/finally, so a failed fetch can't leave the panel stuck busy.
- For the coordinator: these files go in `brand/guarded.txt`; layout imports `brand/tokens.css` + `components/ui/hx.css`.

## Bug sweep (2026-12-09, signed-in Playwright via the shared local-signin recipe)
- Rapid clicks across all range/view links: lands on the last one clicked, state matches URL. Double-click on a link,
  the Table toggle and the day arrows: no duplicate requests, no errors. Back/forward mid-load fine. No phone overflow.
- Fixed: the chart's table view and tooltip crashed on days without a value (`toFixed` of undefined; was in the old page too).
- Fixed: Today and tomorrow showed "Loading…" forever under its error when its load failed (old page too).
- Fixed: the skeleton bars were invisible (needed `hx-sheen`); the resource switch ran off the edge at 375 px.
- Save/Pull guard: in code (ref from the click + try/finally). Not clicked live: no draft day locally, and they write.
- Local env only: the calendar view errors with ECONNREFUSED 127.0.0.1:54329 (local networking DB not running) and
  `/api/stories/trivia-game` 500s (`stories.trivia_game_days` missing locally). Not from this change.
- No before shots of the old page: sign-in only became possible after the build. The annotated mockup stands in.
