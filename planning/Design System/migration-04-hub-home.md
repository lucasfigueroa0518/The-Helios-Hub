# Migration 4: the Social Hub home (`/social`, Content)

The hub's front door: the Today header and day tabs, Today's Content, Idea pools, and Libraries. It moves onto
`components/ui` parts and `brand/` tokens. Subtract only: no new UX.

## Taken away
1. **The bordered pill day tabs** (Today / Tomorrow / Sat). They become the Track segmented control (pick 12), with the same three links.
2. **Grey borders on the Today's Content cards**, and the dashed border on cards not made yet. Each card becomes the framed post card
   (pick 4): a white sheet with a ring and a soft shadow, media inset, details below.
3. **The grey placeholder box** with an icon and "Not made yet" / "No preview" (the orange underlined link). It becomes the ghost
   title with a state pill, plus the shimmer while making (pick 8). The title stays the link.
4. **The bordered "Published" chip.** It becomes quiet grey text (pick 11). Needs you and Failed stay solid pills.
5. **"View on Instagram" as a separate line.** It becomes the quiet "Open on Instagram ↗" link used in the drawer.
6. **The old card buttons** (Make it, Approve, and the others on a card) become the flat and tinted buttons, as on opened posts.
   Same actions, same order.
7. **The 4-column grid of bordered pool cards** (banned: card grids for lists). Each pool becomes a one-line row card
   (pick 14): the type's dot and name, big, with the idea count in grey beside it, and the refill line on the right,
   with the arrow to its type page. Lucas, 2026-12-09: those are all a pool row needs, so it's easier to scan.
8. **Everything else on a pool card:** the three next ideas, "with content ready", and "The pool is empty."
9. **The grey frame and dividers around Libraries**, and the grey square behind each icon. Music pool and Photo bank become
   two row cards.

## Not touched
- What the page shows and in what order: header line, day tabs, Today's Content, Idea pools, Libraries.
- Every action, link and flag; Run today; the running chips and refresh; the data notes.
- How cards play video, page through slides and open in the drawer.

## How it was built
- The cards are the framed post card (`hx-card`). Their media is the design system's media frame, which moved to its
  own file (`components/ui/MediaFrame.tsx`) so the hub home ships it without the rest of `media.tsx`. The hub's
  `CardMedia` is now a thin wrapper that opens the post through `PostLink` (drawer, prefetch on intent).
- Cards not made yet draw the ghost title on the server (no JS). A slot whose run missed, or whose night has passed,
  keeps the quiet pill with its reason ("Not made"), as before; only a run in progress gets the making sheen.
- A made post with no stored media says "No preview", as before, not "Not made yet": on the card, and now in the drawer
  and the type page's side panel too (`MediaSpread` takes `ghostLabel`; a migration 2 slip).
- Parts gained three small options, with `/design` pixel-identical: `ListRow` takes `href` (the whole row is the
  link) and an icon as `pos`, or no `pos` at all; the segmented track also works as links (`aria-current`); the ghost
  pill takes a `label`.
- `badgeOf` (post state → badge) moved to `components/social-hub/post/badge-of.ts`, shared by the drawer and the cards.
- Layout only lives in `app/social/(hub)/hub-home.css` (guarded). The old pool, library, strip, gallery, card-media,
  run-chip and day-tab rules are gone from `hub-content.css`.

## Speed (production build, gzip)
| | Before | After |
|---|---|---|
| `/social` first-load JS | 151.0 KB | 150.4 KB |
| Hub CSS (every hub page) | 13.3 KB | 12.7 KB |
| `/social/calendar`, `/social/analytics` | 171.3, 139.9 KB | same |
| `/carousels`, `/explainers` | 192.4 KB | 192.2 KB |
| `/reels` | 193.8 KB | 193.6 KB |

Faster everywhere it moved: the card media is one shared part instead of two, cards not made yet render with no JS,
and about 0.6 KB of old CSS is gone from every hub page.
