# Migration 11: Trello (`/trello`)

Draft subtract list, 2026-12-09. Waiting on Lucas's yes before building.

Trello is its own small app inside the hub: workspace sidebar, top bar, boards (lists and cards you drag), the
card window with its side rail of pickers, and six views (Home, My cards, Due this week, Activity, Archived
boards, Profile). About 9,200 lines across `app/trello/*` and `components/trello/*`, all styled with a
Tailwind build that only Trello uses (`app/trello/trello.css`).

Facelift only. Every control keeps its place, link and behaviour. Board backgrounds that people pick
(colours and the Sunset/Peach/Rose/Lilac gradients) are their content, so they stay.

## Taken away

1. **Roboto 300 as the body face.** Working text becomes Inter 400/500/600 at the hub sizes. Pragmatica stays
   only on the view titles and the board name in the top bar.
2. **Every eyebrow and all-caps label** (~40: "Profile" above the title, "Nothing yet", board › list above a
   card's title, section labels in the card rail, board menu, settings and new-board/new-workspace dialogs,
   list footers, the sidebar's workspace headings). They become sentence-case quiet labels (13px, grey). The
   eyebrow above each view title goes; the title says the same thing.
3. **All-caps label chips** on cards and in the labels picker. Same colours, sentence case. (Label colours are
   people's content and stay.)
4. **Grey borders on white** (84 `border-neutral-*`, `.surface-card`, `.surface-modal`, `.hairline`). Cards,
   lists, panels and dialogs get the ring + soft shadow; dividers become hairlines (`color.line`).
5. **The white page.** The views and the board area with no picked background sit on the brand ground
   (`#f6f6f7`), content on white sheets.
6. **Trello's own Button** (`components/trello/ui/Button.tsx`): becomes the design-system `Button` (flat orange
   primary, grey-tint secondary). Same labels, same places.
7. **Bordered text fields** (composers, dialogs, pickers, search): become sunken wells that turn white with an
   orange ring while typing.
8. **Popovers and dialogs' grey frame**: become floating cards (`shadow.float`). Same contents, same triggers.
9. **The orange text selection and green eyebrow colour** in `trello.css`.
10. **Blue/grey focus rings**: become the orange focus glow.
11. **The native Workspace select** in the New board dialog: becomes the hub `Menu` on a tinted button. Same
    choices, same default.

Annotated before shots: `visuals/trello/subtract-list-annotated.png` (orange = item number, blue = call).
List names and board names in capitals are what people typed, so they stay.

## Calls for Lucas

- **A. Depth: re-skin, not rewrite (recommended).** Keep the Tailwind markup and remap Trello's colour, type,
  border and surface classes onto brand tokens, plus swap the parts listed above. A rewrite onto `hx-*` classes
  would drop Tailwind entirely (fastest CSS) but touches every one of 9,200 lines, including drag-and-drop, and
  is the likeliest way to break something. Recommended: re-skin now; Tailwind removal later, page by page.
- **B. Dark board themes stay.** Boards can be switched to a dark theme; that remap stays as it is (the system
  has no dark mode yet). Popovers and dialogs stay light, as now.
- **C. Board background swatches stay**, gradients included, because they are what people chose for their
  boards. The design system's "no gradients" rule covers our chrome, not their content.
- **D. Card-face motion.** framer-motion drives small enter/hover animations in 25 files. Where it only fades or
  lifts, it becomes a 150–200 ms CSS transition (same feel, less JS). Drag stays on dnd-kit. Recommended: yes.

## Not touched
- What each view, board, list and card shows, and in what order; every count, date, avatar and label colour.
- Drag-and-drop of cards and lists, keyboard shortcuts, filters, archiving, sharing, notifications, favourites.
- Every server action in `app/trello/actions/*` (no data or query changes beyond speed).
- The hub shell around the page (Shell session) and the sign-in redirect.

## Speed (to measure before building)
- Trello ships its own Tailwind stylesheet (base + utilities) on `/trello` only; measure its gzip size.
- framer-motion in 25 client files; see D.
- Server: `loadWorkspace` (453 lines) runs before anything paints behind a skeleton; check its queries for
  serial awaits that can run in parallel.
- Pickers, dialogs and the card window can load on first open (`next/dynamic`) instead of on page load.

## Write safety while testing
Trello has no preview mode and its data is live. Testing clicks only what reads; nothing that creates, moves,
edits or archives real cards. Every write button gets a pending guard (disabled while saving) by code review.

## Lucas's call (2026-12-09)
Approved all as listed: items 1–11, calls A–D. Asked for REALLY conservative edits.

## How it was built
- Re-skin (call A): the Tailwind markup stays. `app/trello/layout.tsx` wraps the page in `trello-root hx tr-hx` and
  imports `components/ui/hx.css`; every portaled popover and dialog (13 files, the `surface-modal` ones) also
  carries `hx tr-hx`, so tokens reach them.
- `app/trello/trello.css`: Inter 400 and the brand ground on `.trello-root`; the orange text selection is gone;
  `.eyebrow` is a quiet sentence-case label; a remap block at the end (scoped `.helios-ui .tr-hx`, light boards
  only via `:not(.dark *)`) turns `uppercase` off, makes the grey section labels 12px medium grey, gives cards
  and lists the panel ring, popovers and dialogs the float shadow, grey borders the hairline, text fields the
  sunken well (white + orange ring while typing), and hands focus to the orange glow.
- `components/trello/ui/Button.tsx` draws `.hx-btn` (same props); framer-motion is out of it (call D, start).
- Raw orange buttons (Create board, Send) and Cancel / New workspace use `.hx-btn` classes.
- New board: the native Workspace select is a Radix popover with `hx-menu` items (item 11); a ref stops a second
  click during the close animation from creating a second board.
- Page ground: `PageClient` root and `HomeView` no longer paint white.

Lucas, 2026-12-09: keep names as typed. Names styled in capitals by code now show as typed ("Personal", label "red"); names typed
in capitals ("HELIOS GROUP", "FIG TO DO") stay capitals.

## Checks
`tsc` clean for Trello files. Sweep (laptop + phone, signed in, read-only): New board double-clicked and
Esc'd 3x, Workspace menu opens/picks/closes, card title double-click opens one window, Labels clicked 4x fast
toggles cleanly, back/forward, no sideways scroll on phone. No console or page errors from Trello, no failed
requests; the only POST is the existing "recently viewed" record when a board opens.
Shots: `visuals/trello/before-after.html`.

## Speed
Not yet measured in a production build (coordinator's clean build). Expected: about the same. `hx.css` is new
on `/trello` (shared hub file, likely already cached from other hub pages); framer-motion leaves the Trello
Button but stays in 24 other files, so its chunk still loads. Deeper cuts (framer-motion out entirely,
pickers/dialogs on first open, Tailwind removal) are left for a later pass with Lucas's say.
