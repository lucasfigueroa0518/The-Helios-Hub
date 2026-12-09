# Migration 1: the content-type page

One page template serves all ten types (Carousels, Explainer Reels, Stories, Real or AI,
Field Notes, AI Drama and the rest; Text on Screen too, under its own address). Code:
`components/content-type/**`, about 3,000 lines. Status: **approved and built** (2026-12-09), uncommitted. Lucas chose the spend line wired in.

Before shots: `brand/snapshots/social-preview-type-{carousels,explainers}.{laptop,phone}.png`
(from the fixture preview, `/social/preview/type/…`).

## Taken away
1. The beige box around the whole page. The page sits straight on the ground, which also gives phones about 32px more width.
2. The "BETA" chip next to every type's title.
3. The "← Social Hub" link above the title. The Content tab at the top goes to the same place.
4. The orange "Today" pill on today's card. The sun glow marks today.
5. Grey borders on the day cards and around the idea list.
6. The peach wash on the Up next rows and its header band, and the grey "Later" band. Up next is marked by orange numbers and the pulsing dot, as on `/design`.
7. The "Idea" badge on every row of the Ideas tab. Every row there is an idea; a badge shows only when a row is something else (making, failed, needs you).
8. The two-line instructions under Ideas / Made, cut to one line: "Best first. The top three fill the next open slots; drag to reorder."

## Swapped to the system (same job, new look)
- Day cards become panels; today gets the sun glow; a slot's post uses the thumbnail.
- Ideas / Made becomes the segmented control (orange, since it marks where you are in a pool).
- Idea rows become list-row cards: number, title, detail line, score; pin, archive and Make it show on hover (always on touch).
- Make it on a row opens the confirm card. **Open:** this page doesn't load today's spend, so the card would show only the cost, with no spend line. Wiring the line means one more small query.
- Buttons, empty states and loading skeletons become the system parts.

## Fixed on phones
- Row numbers come back (today they vanish and leave a blank gap).
- "Up next" stays on one line.
- Day cards fit the screen instead of the third one being cut off.

## Not touched
What the page does, the order of its sections, drag to reorder and pinning, the Settings tab's fields, and every link.
The "Generate this idea?" dialog (`GenerateConfirm`) stays for now. It handles going over the daily cap and needs its own pass.

## How it was built
- The page keeps its own classes and logic (drag to reorder, pins, undo). `components/content-type/type-page.css`, scoped to
  `.hx-type`, points the page's colour and size variables at the brand tokens and reshapes its pieces to match the parts.
  Text on Screen's other screens share those classes and are untouched.
- Make it on a row opens `ConfirmCard`. `lib/content-type/day-spend.ts` reads today's spend and daily cap with the same
  functions that enforce the caps (Explainers `spendForDay`, AI Drama `dramaSpendOn`). Field Notes caps each run, not
  each day, so its card shows the cost alone.
- Inter now loads app-wide (`app/layout.tsx`, not preloaded); only `.hx` pages use it.
- Guarded: the files listed in `brand/guarded.txt`.

## Speed (same or faster), measured 2026-12-09
Production builds of a clean worktree, `node perf/lib/bundle-sizes.mjs` (first-load JS, gzipped, layouts included).

| | Before | After |
|---|---|---|
| JS, /carousels, /field-notes, /ai-events | 192.5 KB | 192.7 KB (budget 193) |
| JS, /explainers, /reel-ai-drama | 192.7 KB | 192.7 KB |
| JS, /reels | 193.8 KB | 194.2 KB |
| Page CSS (gzipped source files) | ~28 KB | ~22 KB |
| Server work per load | page data | page data (today's spend is read only when Make it is clicked) |
| Fonts | Roboto + Pragmatica | + Inter, 48 KB, first visit only (cached for good after) |

- The page now loads one lean stylesheet (`components/content-type/type-base.css`; `/reels` has `app/reels/reels-page.css`), built by
  `scripts/brand/lean-css.mjs` from the six old files, keeping only rules the page's code can produce. Shrink it as parts move to components/ui.
- The Explainers, AI Drama and Text on Screen layouts no longer load whole stylesheets for every page under them; the sub-pages that use them import them.
- The confirm card lives in `components/ui/ConfirmCard.tsx`, so a page doesn't ship all of parts.tsx for it.
