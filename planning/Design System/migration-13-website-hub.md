# Migration 13: Website Hub (`/seo`, `/traffic`)

SEO Performance and Traffic move onto `components/ui` parts and `brand/` tokens. Subtract only: no new UX.
Both pages are one client screen each (`seo-performance.tsx`, `traffic-performance.tsx`) with a hand-drawn chart
(`seo-chart.tsx`, `traffic-chart.tsx`) and a page stylesheet. Status: **approved and built 2026-12-09; awaiting the coordinator's clean build and guard.**

## Taken away: both pages

1. **The one big bordered card that holds the whole page** (title bar, grey rule, body). The title becomes the page
   head (Pragmatica, faint sun glow), with the property (SEO) or "heliosgroup.ai · Vercel Web Analytics" (Traffic)
   under it. The content below sits in white sheets (`Panel` look).
2. **The grey "Date range" / "Custom bounds" labels above the controls.** The controls speak for themselves.
3. **The bordered date-range pills** (24 hours … More / 62 days … More). They become the Track control. "More" stays
   last and shows the same two date fields.
4. **The bordered date fields.** They become sunken wells (`Input`). Traffic's min/max clamping is unchanged.
5. **The bordered dropdowns** (Search type, the property picker, Rows per page, Environment). They become small
   tinted buttons opening the same menu, as Analytics' "Ranked by" did.
6. **The washed, coloured metric tiles.** They become number tiles (label, value, and on Traffic the comparison,
   green up / red down as now). Each tile still turns its line on and off; the tile's 7px dot in the line's chart
   colour is filled when on and hollow when off, and an off tile's value goes grey.
7. **The chart's own colours.** Lines take the chart tokens (`--hx-chart-1…4`: clicks orange, impressions blue, CTR
   green, position purple; visitors orange, page views blue), grid and axis take `--hx-chart-grid` / `--hx-chart-axis`.
   The chart sits in a white sheet.
8. **Gradients in the chart** (the line fading from soft to full colour, the crosshair fade). Lines become solid;
   the crosshair becomes a hairline. See call A for the wash under each line.
9. **Grey borders** around the table, the bar panels, the search box and the pager. Sheets, hairlines and wells.
10. **Bordered icon buttons** (Sync now, Export, the pager arrows). Small tinted buttons, same icons, same words.

## Taken away: SEO

11. **The underline tabs** (Queries, Pages, Countries, Devices, Search appearance, Days). They become the Track control.
12. **The coloured status dot** before "Updated 3 hours ago". The text stays; while syncing it reads "Syncing…" and
    the Sync now icon spins, as now.

## Taken away: Traffic

13. **The pulsing green dot** before "Live from Vercel" (the one live signal on a screen is Up next; this one never
    changes). The words stay as quiet grey text.
14. **The bordered filter chips.** Each active filter becomes a small tinted button with its ✕; "Clear filters"
    becomes a quiet button.
15. **The bordered bar-list panels.** Each becomes a white sheet; its tabs (Pages | Routes, Referrers | UTM, Source |
    Medium | Campaign, Devices | Browsers) become small Track controls. The bar behind each row becomes a quiet
    tint instead of the hub's green wash. "Operating Systems" becomes "Operating systems" (sentence case).

## Calls for Lucas
- **A. The wash under each chart line.** The system bans gradients except the sun glow. Options: (1) keep a flat,
  very faint wash in the line's colour (recommended: the chart reads the same, no gradient); (2) no wash, lines only.
- **B. Tables stay tables.** SEO's breakdown is sortable, paged, column-aligned data, so it stays a table on a white
  sheet (as Analytics' call A). Recommended: yes.
- **C. Speed: draw the first numbers on the server.** Today both pages ship as one client screen that shows a
  spinner, then fetches its numbers. The page could fetch the default view (SEO: 3 months, web; Traffic: 7 days,
  production) on the server and stream it in, so the first paint is the page, not a spinner, and there's one fewer
  round trip. Everything after the first view works as now. Recommended: yes for SEO (reads our own warehouse);
  for Traffic only if the Vercel call is quick enough not to hold the page (measured before deciding).

## Lucas's calls (2026-12-09)
A: a flat, faint wash under each line. B: tables stay tables. C: yes, as recommended (SEO on the server; Traffic
only if the Vercel call measures quick enough). The annotated picture (`visuals/website-hub/subtract-list.html`) was approved with "Build it".

## Not touched
- What each page shows and in what order; every number, link, filter, sort, page size, export and range rule.
- Sync now's behaviour (queues the same worker job, same polling and messages). Not clicked while testing.
- The chart's shape, axes, crosshair, hover card, end dots and phone layout; clicking a bar to filter.
- The loading route (`loading.tsx`, the shared hub spinner) and the hub shell.

## Speed plan
- One shared stylesheet for both pages (`app/website-hub-hx.css`, imported by both layouts) instead of two page
  sheets: today 3.8 KB + 2.4 KB gzip, most of it the old card, tile and chart chrome. Expected well under half.
- Baseline and after numbers: from the coordinator's clean production build.

## How it was built
- Both screens are `<main className="app-shell hx wh">`: page head `hx-glow` + `hx-title`, Track (`hx-seg`), small
  buttons (`hx-btn--sm`), wells (`hx-input`), number tiles (`hx-tiles`/`hx-tile`, as buttons that toggle lines),
  white sheets (`hx-panel__body`). Layout lives in `app/website-hub-hx.css`, imported by both layouts with
  `brand/tokens.css` and `components/ui/hx.css`. `seo-hub.css` and `traffic-hub.css` are deleted.
- Pickers (property, search type, rows per page, environment) are `app/seo/wh-menu.tsx`: the design-system button
  and `hx-menu` card, same behaviour as the old `HeliosMenu` (outside click and Escape close; picking the current
  value is a no-op).
- Both charts keep their code; their classes are now one `wh-chart__*` set. Hues come from `--hx-chart-1/4/3/2`
  through one `--wh-hue` variable; both gradient stops take the full hue (solid lines); the area stops are a flat
  7% wash (call A); grid and axis use `--hx-chart-grid` / `--hx-chart-axis`; the crosshair is a hairline.
- Call C, SEO: `lib/seo/load-summary.ts` holds the summary read (moved out of `/api/seo/summary`, which now calls
  it). `/seo` reads the default view on the server and passes it in; the client skips that first fetch only. If the
  read fails, the client fetches as before. Traffic: not done. Its first view calls Vercel live and could not be
  timed signed out here; it stays client-fetched.
- Sync now is guarded against a double submit (a ref, as well as the disabled button). The pager clamps its page.
- Not done from the speed plan: merging the two charts into one file (94 lines differ; left alone to avoid risk).

## Checks
`tsc` clean; `tests/brand-guard.test.ts` pass; no raw colours or unknown `--hx-*` tokens in the new files.
Bug sweep on a temporary fixture page (deleted afterwards; sign-in isn't possible in the Browser pane), with no
console errors: double and rapid clicks on every range, tab, tile, menu, bar row, filter chip, Clear filters and
pager arrow (spammed past both ends: clamps at 1–25 and 126–141 of 141); menus close on outside click; the last
line can't be turned off; "Others" rows stay unclickable. Sync now was not clicked. Phone width: no sideways
scroll (fixed a grid overflow), tiles two across, the range track scrolls.
After shots: `visuals/website-hub/{seo,traffic}-after-{laptop,phone}.png` (fixture data, so numbers differ).
Signed in (local session cookie, shared recipe, Lucas allowed it): both real pages at laptop and phone load with no
console errors, no failed requests and no sideways scroll; shots `visuals/website-hub/*-real-*.png`. Nothing clicked.
The local dev server's SEO data is stale (synced 2026-11-03, through Oct 31) while `.env.local`'s database says it
synced today: `/api/seo/summary` on the same server, which uses the same read, returns the same old data, so the
dev server is pointed at an older database. Not this change.

## Speed (expected; coordinator measures)
- Page CSS: SEO 3.8 KB, Traffic 2.4 KB gzip → one shared 2.7 KB sheet (cached across both). The pages now also load
  `tokens.css` and `hx.css`, which the Social Hub already loads.
- SEO opens on its numbers: one client round trip and the spinner are gone from the first view.
- `HeliosMenu` (and its analytics-filter CSS dependency) is no longer imported by these pages.
