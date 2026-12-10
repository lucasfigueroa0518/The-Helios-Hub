# Migration 6: Analytics (`/social/analytics`, `/[type]`, `/compare`)

The overview (numbers, trend by type, by content type, top posts, audience), each type's page (numbers, what's
working, posts, sources) and Compare move onto `components/ui` parts and `brand/` tokens. Subtract only: no new UX.
The Cost page is not part of this migration.

## Taken away: all three pages

1. **The Performance | Cost underline tabs** (grey rule under them, green underline). They become the Track segmented
   control as links, the same as the day tabs on Content. Same two links.
2. **The bordered range pills** (7 days, 30 days, 90 days, All, Custom). They become the Track segmented control. Custom
   stays the last option and opens the same popover.
3. **The bordered date fields in the Custom popover.** They become sunken wells (`Field` + `Input`); "Show this range"
   becomes the flat primary button. The popover becomes a floating card (`shadow.float`).
4. **The bordered "Ranked by ▾" and "Grouped by ▾" dropdowns.** They become tinted buttons with the same menu, as
   Calendar's Day totals did. The post page's metric picker (`MetricChart`) gets the same button.
5. **The grey-bordered numbers strip with grey dividers.** It becomes number tiles (pick 15): label first with its
   sparkline beside it, then the value, then the comparison. The small arrow icons on comparisons go: the sign and
   the colour carry it. The tile of the metric things are ranked by keeps its darker label. Phone: two across, as now.
6. **Grey borders around the trend chart and every table.** Each becomes a white sheet (`Panel` look: ring and soft
   shadow); titles stay on the page above, as now. Table lines become hairlines (`color.line`), headers quiet grey.
7. **The icon in every type mark** (dot + icon + name) in tables, post rows, the chart's phone key and Compare. Type
   marks become the dot and name only (pick 13), in the brand type hues.
8. **The tinted squares with a type icon used as post thumbnails.** They become the design system's thumbnail
   (pick 3): length on videos, count on a stacked edge for series, the quiet empty frame when there's no media.
9. **The bordered "Show all 141", "Previous" and "Next" pills.** They become small tinted buttons.
10. **"Hover or tap for a day's numbers."** under the trend chart. The line that says what the chart counts stays.
11. **The compare tray's grey border.** It becomes a floating card (`shadow.float`); Clear becomes a quiet button,
    Compare stays the flat orange button.

## Taken away: a type's page

12. **The bordered Filters pill, filter chips and the pills inside the Filters popover.** Filters and each active
    filter become small tinted buttons (the ✕ stays); each field's choices become a Track control with their counts.
    "Clear all" becomes a quiet button.
13. **The bordered "few posts" chip** in What's working. It becomes quiet grey text (pick 11).
14. **"Click a group to see its posts."** at the end of the What's working note (the group names are links). The
    field's meaning and "descriptive, not causal" stay.
15. **The footer line** "11 metrics are tracked for text on screen; pick any under “Ranked by”."

## Taken away: Compare

16. **The bordered empty box** ("Pick at least two posts") and its bordered button. It becomes the empty-state part
    with a tinted "Back to Analytics" button. Same words.

## Taken away: Audience (overview, when the account has data)

17. **The grey figure grid.** The six account figures become number tiles without a comparison (label, value).
    Demographic bars and the online-hours map stay, drawn from tokens.

## Calls for Lucas
- **A. Tables stay tables.** By content type, What's working, Posts, Sources and Compare are sortable, column-aligned
  data, so they stay tables on a white sheet rather than becoming row cards. (Row cards are for lists of things to
  act on; these are numbers to read across.) Recommended: yes.
- **B. Hide types with no posts in the range** from "By content type" (the preview shows six rows of 0, n/a, —).
  Subtract only; the type pages stay one click away from the hub nav. Recommended: yes.
- **C. The compare tick box** stays the browser's checkbox, tinted ink, because the system has no checkbox part yet.

## Not touched
- What each page shows and in what order; every number, comparison and note not listed above.
- Sorting, paging, ranking, filters, grouping, the custom range, the compare tray (kept for the browser session)
  and the Compare table's best-value marks.
- The trend chart's lines, labels, crosshair, keys and phone layout; the What's working bars and median tick.
- The page head, breadcrumbs, data notes, refresh note and hub nav (shared parts, already moved).

## Speed
Baseline first-load JS: `/social/analytics` 139.9 KB, `/[type]` 139.2 KB, `/compare` 136.2 KB. Hub CSS 12.7 KB
(gzip). Nothing new on the load path: the tiles, track and sheets are CSS classes on server-drawn markup.
Savings found:
- **Analytics CSS loads on every hub page.** `hub-analytics.css` (2.4 KB gzip) is imported by the shared hub layout.
  The new rules move into `hub-analytics-hx.css`, imported by the analytics layout only, so Content, Calendar, Health
  and the post page drop it. (Needs the shared layout's import removed, and `.sh-pager`'s base rule moved next to
  Photos, which also uses it.)
- **The thumbnail ships with all of `media.tsx`** (a client file). If it moves to its own server file, as
  `MediaFrame` did, post rows draw it with no JS.
- The arrow icons on every comparison go.

## Lucas's calls (2026-12-09)
Approved as listed: A, tables stay tables; B, types with no posts in the range are left out of "By content type";
C, the compare tick box stays the browser's checkbox, tinted ink.

## How it was built
- Each screen is wrapped in `<div className="hx sh-ax">` (`display: contents`, as on Content). The compare tray, which
  the analytics layout draws outside the screens, carries `hx` itself.
- Range and filter choices are the Track control (`hx-seg`, counts in `hx-seg__n`). Custom and Filters open an
  `hx-menu` card through `hx-pop`; the date fields are `hx-field` + `hx-input` wells; "Show this range" is `Button`.
  A filter field with many choices wraps its track rather than scrolling choices out of sight; on a phone the range
  track scrolls sideways (`hx.css`) instead of breaking "7 days" over two lines.
- "Ranked by", "Grouped by" and the post page's metric picker keep the hub `Menu`, with its design-system trigger
  (`trigger="hx-btn hx-btn--sm"`), as Calendar did.
- Numbers are `hx-tiles` / `hx-tile` markup (the part's classes, so "no earlier period" and cost-going-up-is-bad still
  read right); Audience figures are tiles with no comparison.
- Tables sit in `hx-panel__body` sheets with no padding; their lines, headers and hover come from tokens, scoped to
  `.sh-ax`. Type marks are `TypeMark` (dot and name); chart lines, sparklines and bars use `--hx-type-hue-*`.
- Thumbnails are the design system's `Thumb` with `fromHubMedia` (imported from `media-base`, which is server-safe).
- Layout lives in `app/social/(hub)/hub-analytics-hx.css` (guarded), imported by the two analytics layouts (so Cost,
  under the same layout, gets the subnav rule too). `hub-analytics.css` is gone: the shared layout no longer imports
  it, and the rules other pages used (`.sh-pager`, `.sh-pill .sh-muted`, the phone `.sh-toolbar`) moved to
  `hub-content.css`.
- Performance | Cost (`cost/AnalyticsSubnav.tsx`) is the Track control as links, on Performance and on Cost.
- Thumbnails come from `components/ui/Thumb.tsx`, a server file, so post rows draw them with no JS.
- One stopgap: the sticky toolbar's background is the hub shell's own ground (`--color-bg`), so it doesn't show a
  band until the shell moves onto the brand ground (brand tokens only resolve inside `.hx`).

## Checks
`npx tsc --noEmit -p .` clean; `tests/brand-guard.test.ts` + `tests/social-hub-scope.test.ts` 22 pass, 0 fail; no raw
colours and no unknown `--hx-*` tokens in the files to guard. Checked in the browser at laptop and phone widths:
Custom popover, Filters popover, compare tick and tray, Compare with two posts, no sideways scroll on a phone.
After shots: `brand:snap -- --check` on the three preview pages (diffs in `brand/snapshots/`).

## Speed
No production build here; the Calendar session measures all migrations in one clean build. Expected: no new client
code on the load path (`Toolbar`, `Filters`, `TrendChart`, `CompareTray` were already client; they now use CSS
classes, not new parts), arrow icons off every comparison, and about 2.4 KB gzip of analytics CSS off every other
hub page now that the shared layout no longer imports `hub-analytics.css`, and the thumbnail comes from a server
file (`components/ui/Thumb.tsx`) instead of the client `media.tsx`.
