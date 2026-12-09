# Hub design system: decisions

Lucas's picks from the round-2 review, 2026-12-09. The review page is
`review/index.html` (published at https://claude.ai/artifact/JRhp5P4v4naQYTdyFbefUm).
The letters refer to the options on that page.

## The look
1. Direction: **Porcelain** (Stripe Dashboard, Vercel, Arc). Crisp white sheets on a cool off-white ground, hairline rings with soft low shadows, the Helios sun glowing faintly behind the page head, orange only for action, today and up next.
2. Working typeface: **Inter**. Pragmatica Extended stays on titles. This replaces Roboto.

## How content shows up
3. Thumbnail in lists: **B · Length and stack**. Videos show their length; series show their count on a stacked edge.
4. Post card: **A · Framed**. Media inset in the card, details below.
5. Video marker: **A · Length pill**. Length in a glass pill, bottom right. Hover still plays muted.
6. Series marker: **A · Dots**. Dots under the frame, arrows on hover.
7. Opened post: **C · Side by side**. Every slide in a row that scrolls sideways (as today).
8. Not made yet, making, failed: **C · Ghost title, plus shimmer**. The title set faintly where the media will go, with the state in a pill; while making, a soft sheen moves across it.

## The parts
9. Primary button: **B · Flat**. Plain orange, no top light or ring.
10. Secondary button: **B · Tinted**. Light grey fill, no ring.
11. State badge: **F · Loud only when urgent**. Needs you and Failed are solid orange and red pills; everything else is quiet grey text.
12. Segmented control: **A · Track**.
13. Type mark: **A · Dot**.
14. List row: **B · Separate cards**. Each row its own card, with a gap.
15. Number tile: **A · Label first**.
16. Menu: **A · With icons**.
17. Toast: **A · Dark**.
18. Text field: **E · Sunken well**. Recessed field with a soft inner shadow; white with an orange ring while typing.
19. Panel: **A · Ring and soft shadow**.

## Final calls
20. References: **Stripe Dashboard, Linear, Mercury** (agreed).
21. Banned list (agreed): grey borders on white; gradients except the sun glow (the primary button is now flat); card grids for lists; eyebrows; a third typeface; any new UX.
22. Scope and stops (agreed): the whole hub, with three stops: the review page (done), the `/design` gallery, then before and after shots for each pattern.

## Standing rule
UX work only subtracts. Nothing is added to a screen without Lucas's yes.

## Next
Write the brand core (`brand/`: guide, style.md, tokens.json, tokens.css, Tailwind preset) from these picks, re-skin the primitives, rebuild the hub components, and ship `/design` for the next sign-off.

## /design sign-off (2026-12-09)
Approved: everything on /design except four calls, which are open on /design/review:
1. Depth: Lucas wants it to feel like a glow, not a ring.
2. Button focus: the current offset ring is rejected.
3. Panel: rejected again; new directions are shown.
4. Inline confirm: rejected again; new directions are shown.

## Second round (2026-12-09)
- Button focus: B, Glow. `shadow.focus` is an orange glow on every control; no offset ring.
- Panel: D, Title outside. The title sits on the page; the white sheet holds only the content.
- Inline confirm: C, Small card. `ConfirmButton` opens a card under the button with the cost and today's spend as a line; on phones it sits at the bottom of the screen.
- Mobile: same parts and look; bigger touch targets, 16px field text, two-line rows, two-across tiles. Nothing added.
- Still open on /design/review: the Today ring as a glow (the depth ring Lucas meant was `shadow.today`, not the panel shadow).
- Today: B, Sun glow (`shadow.today`): gold close in, red further out. /design is now fully signed off; /design/review is retired.

## Guard rails (2026-12-09)
- `tests/brand-guard.test.ts`: guarded files (`components/ui/*.tsx` + `brand/guarded.txt`) may not use raw colours; hub CSS may only read tokens that exist.
- `npm run brand:snap -- [--check] /page …`: laptop and phone screenshots, baseline vs after, red-marked diffs in `brand/snapshots/` (gitignored).
- CLAUDE.md "How to work here" tells agents to build hub UI only from `components/ui` + `brand/`.


## Same or faster (2026-12-09)
Lucas: every page the design system touches must load the same or faster: JS, CSS, fonts and server time. The overhaul is the chance to make the hub faster. Each migration reports before/after numbers from a production build (`perf/lib/bundle-sizes.mjs`, CSS and font bytes) next to its shots, and takes away the old CSS, fonts and parts it replaces.
- **Inter stays (2026-12-09).** Lucas kept Inter over switching the design system to Roboto. It costs 48 KB on a browser's first visit to a design-system page, then nothing (cached for good). When the hub shell (sidebar) moves to Inter, drop Roboto from `app/layout.tsx` (37.5 KB on every page).

## Migration 2: the opened post (2026-12-09)
Lucas approved `migration-02-opened-post.md` with three calls:
1. Confirms: yes. Publish now, Make a new version, Reject, Archive and Take it off the calendar use the small confirm card under the bar, with the same words. A rerun on Explainers or AI Drama also draws today's spend. The slot picker stays a dialog.
2. The type-page panel shows every slide side by side, like the drawer and the full page.
3. Change all buttons: `ActionBar` is on the system parts everywhere it appears (type pages, the drawer, the post page, the calendar, Today, the lineup).
