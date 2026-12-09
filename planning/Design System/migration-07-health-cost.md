# Migration 7: Health, a night, and Cost

`/social/health`, `/social/health/night/[date]` and `/social/analytics/cost` move onto `components/ui` parts and
`brand/` tokens. They share `hub-ops.css`, so they move together. Subtract only: no new UX.

## Taken away

**On all three pages**
1. **Eyebrows.** "Morning report · Thursday, October 8 · 7:30 AM", "October so far · production · usage only",
   "Best value this month", "Cost per interaction", "Rejection rate · 30 days". Each becomes the quiet meta line under
   the headline, or the panel's label on the page above the sheet (Panel, pick 19).
2. **Grey borders on every white box**: panels, hover cards, ⓘ cards, readiness cards, budget cards, funnel pills,
   chips, the delta pill, month pills, the ⓘ circle, the date and refill inputs. Sheets get the ring and soft shadow
   (`shadow.panel`); hover cards and ⓘ cards float (`shadow.float`).
3. **The bordered pill tracks** (14 / 30 nights; type, range and mode; By type / vendor / stage). Each becomes the
   Track segmented control (pick 12), same links and buttons. The chart's black "strong" variant goes; all tracks match.
4. **The chip pills under the headline** (bordered, the "best" one green-bordered). They become one quiet line with
   "·" between; the best one keeps green text (green = success on Health and Cost).
5. **Emoji and glyphs as icons**: 🔥, 🎯, ✦, the ✓ on months, ▲▼ in the chart hover card, ↑↓ on the waste delta.
   The emoji go (the words stay); ▲▼↑↓ become + and − before the number, same colours. (The words come from `lib/`
   models I don't own, so the page drops the emoji where it draws them.)
6. **The letter "i" in a bordered circle.** It becomes a ghost icon button (Lucide Info, 16px). One ⓘ part for both
   pages instead of two copies.
7. **Washed state pills** (Worked, Short, Failed, Didn't run; tags Back again, Healed, Fixed, Almost). Failed and Back
   again become the solid red badge (pick 11). The rest are quiet text: Worked and Fixed green, Short amber, the rest grey.
8. **Links with a thick green underline** (See items, Copy for Claude, night links, See posts ranked, Open the night).
   They become the quiet grey link used for "Open on Instagram", underlined on hover. Green stays for success only.
9. **Load and hover motion**: blocks and bars growing in one by one, chips rising, the green burst fading in, rings
   fading, the check wipe, dollar figures counting up, budget cards lifting, meters sliding in, blocks stretching on
   hover. All static; hover is the 150ms tint. The pulse on a problem that broke last night stays, as the page's one
   live signal.
10. **The 8px rounded type square.** It becomes the type dot (TypeMark, pick 13).
11. **Raw colours and off-scale sizes** (30, 44, 22, 20, 15px; `#a15c07`, `#b42318`, `#d4d4d4`…). Tokens only, at most
    four text sizes a screen.

**Health**
12. **The green radial burst** behind a clean night (banned gradient). Gone; the green lead words stay.
13. **The 30px Inter headline.** It becomes the Pragmatica page title (`hx-title`); the lede is the meta line.
14. **The black ring around last night's block.** It becomes the sun glow (`shadow.today`), the system's mark for now.
15. **Problems and Fixed as one bordered sheet with divided rows.** Each problem becomes its own row card (ListRow,
    pick 14): the dot where the number goes; title with the Back again badge; meta with the error · See items · Copy for
    Claude; strip and count on the right. Fixed rows are row cards too, with a still green check (Lucide) in place of
    the animated one, and Fixed / Almost as quiet text.
16. **Four bordered readiness cards with rings** (a card grid). They become one strip of number tiles (pick 15, label
    first): the type, then "96%" and "approved as-is". The ring drawings go; the hover card stays. *Call A.*

**A night**
17. **Each type in a bordered box with its title inside.** It becomes a Panel: type dot and name on the page, the verdict
    at the right of that line; the sheet holds the cause, checks, funnel and failures.
18. **The four grey filled check boxes with red and amber washes** (a box in a box). They become four columns split by
    hairlines in the sheet, label first; the state colour stays on the value text only.
19. **The bordered funnel pills.** One quiet line, "Scoring 30 → 12 · Writer 2 → 0", the broken stage in red text.

**Cost**
20. **The 11-option type filter wrapping onto two lines.** It becomes one track that scrolls sideways when it doesn't
    fit. *Call B.*
21. **Browser-default date boxes and the grey-bordered Apply.** Sunken wells (`Input`) and a flat primary button.
22. **The 44px total that counts up.** Still, at the KPI size (28px). The lede goes from 15 to 16px.
23. **The dashed grey projection mark on the pace bar.** A solid hairline tick.
24. **Month pills with ✓.** One quiet line: "Months closed under watch: Aug, Sep · Oct on track", under-watch months green.
25. **The chart's bordered sheet and the "what drove it" box.** Both become panel sheets; the split control is
    `Segmented`; gridlines and axis use the chart tokens.
26. **The nightly refill total's plain text box, plain Save / Cancel and unstyled errors** ("Unauthorized"). A sunken
    well, Save (primary, small) and Cancel (secondary, small), the error as the field's error line.
27. **Ten bordered budget cards in a grid, with a drawn check and a hover lift.** They become number tiles in one sheet
    (label first: dot and type; "$37 of $100"; "on pace for $150 · over watch"; the mini bar). Still links that filter;
    the chosen type gets the tint instead of a black border; on pace is a still green check.
28. **Worth's two bordered sheets with labels inside.** Two Panels, labels outside. Rows unchanged; the chosen row is the tint.
29. **The best-value card's green border and green halo.** A plain sheet; the per-interaction figure stays green. The
    thumbnail becomes the system Thumb (pick 3), unless that adds weight to the page.
30. **The caching card's border and count-up.** A plain sheet with a still figure.
31. **Waste's bordered delta pill and raw-red bar.** The delta is quiet text (green when down); the bar's three parts
    use the failed tokens, with inverse text.

## Not touched
- What each page shows and in what order; every number, word (bar the glyphs in 5), link, filter, hover card and click.
- 14 / 30 nights, Copy for Claude, the refill total save, every URL and param.
- The Performance | Cost tabs (`AnalyticsSubnav`, styled in `hub-analytics.css`: the Analytics migration's), the hub
  nav, breadcrumbs, `PageHead`, and the Health loading skeleton (`HubPageLoading`): shared files.
- Loaders, models and fixtures in `lib/` and `tests/`; the chart's series colours (they come from the model).

## Speed
Baseline first-load JS: `/social/health` 137.5 KB, `/social/analytics/cost` 143.8 KB. `hub-ops.css` about 5.6 KB gzip,
loaded only by these pages.
- **CSS:** `hx.css` is already on every hub page, so panel, pill, track, chip, hover-card, popover and keyframe rules
  go. What's left (layout only) moves to `hub-ops-hx.css`; expected well under half of today's file.
- **JS:** `CountUp` goes; one ⓘ part instead of two; `NightRows` and `ReadinessRings` share one hover-card hook instead
  of two copies; `ProblemsList` renders on the server with only Copy and ⓘ as client islands. Parts are used from
  server components, so no icon set ships to the browser beyond the ⓘ icon.
- Measured by the Calendar session in its one clean production build.

## How it was built (2026-12-09, Lucas approved the list as suggested: A tiles, B scrolling track)
- `hub-ops.css` is gone; the three pages and their previews load `hub-ops-hx.css` (layout and page marks only,
  `--hx-*` tokens only). Everything else is `hx.css`: `hx-title`, `hx-section-title`, `hx-seg`, `hx-panel`, `hx-list` /
  `ListRow`, `hx-tiles`, `hx-badge--failed`, `hx-btn`, `hx-input` / `hx-field`, `Segmented`, and the system `Thumb`.
- New small files: `health/hx.tsx` (type-dot hue, emoji stripping, `ToneWord`: Failed is the solid red badge, the rest
  quiet text), `health/useHoverCard.ts` (one hover-card hook for the night rows and readiness tiles), and
  `health/CopyBrief.tsx` (split out so `ProblemsList` renders on the server).
- `InfoPop` is the one ⓘ for both pages (Health's own copy is gone). `CountUp` is deleted; totals render still.
- Last night's block carries `shadow.today`. The one live signal is the pulse on a problem that broke last night
  (the system's `hx-pulse` keyframe; off with reduced motion). No load animation is left.
- Links are ink text, underlined on hover (the grey "Open on Instagram" style would vanish inside grey meta lines).
- Short is `--hx-color-amber`, which reads browner than the old block amber; a lighter amber mark token would fix it.
- Cost uses five text sizes (28 total, 24 tile values from the part, 16, 14, 13); Health and the night page use four
  plus the parts' 12px badge and tile line.

## Speed (not measured in a production build; the Calendar session's clean build does that)
- CSS for these pages: 5.6 KB → 4.2 KB gzip (`hub-ops.css` → `hub-ops-hx.css`). Less than hoped: the night rows,
  problems strip, chart, waste bar and budget tiles keep page-specific layout.
- JS: `CountUp` gone; one ⓘ part instead of two; one hover-card hook instead of two copies; `ProblemsList` and its
  Fixed rows now render on the server (only Copy for Claude and the ⓘ ship). Added to the client: `Segmented` (tiny)
  and the Lucide Info icon. The best-value thumbnail is the server-only system `Thumb`.

## Sign-off
- 2026-12-09: Lucas approved the Health pages (`/social/health`, the night page) as built.
- 2026-12-09: Lucas approved the Cost page (`/social/analytics/cost`) as built. Migration 7 is signed off.

## Speed fix (2026-12-09)
Cost shipped the server-only AI Drama SQL reader to the browser: the client charts import `model.ts`, which took
`cacheCovered` from `caching.ts`. `cacheCovered` and `CACHE_COVERED` now live in `cost-page/cache-covered.ts`
(caching.ts re-exports them). Cost JS 144.3 -> 143.4 KB (before migration 7: 143.9). Nothing on screen changes.
