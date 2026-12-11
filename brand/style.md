# Helios Hub style: Porcelain

One page. Agents read this before building any hub screen. Values live in
`tokens.json`; this file says how to use them.

For the hub's own screens only. Client-facing work uses classic Helios, and content the hub makes uses
its look notes (`BRAND.md`).

## References
Stripe Dashboard (sheets and calm data), Linear (tight type, finished states),
Mercury (warmth and air). Borrow their restraint, not their parts.

## Space
- White sheets on a cool off-white ground (`ground` #f6f6f7). Never a white page.
- 24px gutters between sheets; 16px inside a panel; rows 54px tall.
- List rows are separate cards with a 6px gap, never one long table on a page of content.
- Group by space first, then by a hairline. Never by a box inside a box.
- Leave the right side of a row for state and actions; titles get the room.

## Type
- Inter for all working text at 14px, tracked −1.1%. Numbers tabular.
- Pragmatica Extended only for page and section titles. Two typefaces, never three.
- Six text sizes exist (12, 13, 14, 16, 24, 28). Use four at most on one screen. The only smaller text is the 10px chip on a thumbnail.
- Weights 400, 500, 600. Titles 700 in Pragmatica only.
- Sentence case everywhere. No eyebrows, no all-caps labels.

## Depth
- Depth comes from light: a translucent 1px ring plus a soft, low shadow (`shadow.panel`).
- Panels: the title sits on the page above; the white sheet holds only the content (`Panel`).
- Floating things (menus, popovers, the confirm card) use `shadow.float`. Toasts are dark.
- Keyboard focus on controls is an orange glow (`shadow.focus`), never an offset ring.
- Today is marked with the sun glow (`shadow.today`): gold close in, red further out. It is never an orange ring.
- Text fields are sunken wells (`color.well` + `shadow.well`); they turn white with an orange ring while typing.
- Solid grey borders on white are banned. Hairlines are `color.line`, translucent.

## Confirming
- Anything that spends money asks first with `ConfirmButton`: a small card under the button with the cost and today's spend drawn as a line. Never a modal.

## Phones
- Same parts, same look; nothing is added for mobile. Touch targets grow to 40px, fields use 16px text so iOS doesn't zoom, list rows wrap to two lines, number tiles go two across, and the confirm card sits at the bottom of the screen.

## Colour
- Helios orange is the one accent, rationed to: where you act (primary button), where you are (today, the chosen tab), and what's next (up next).
- The primary button is flat orange. Secondary buttons are a quiet grey tint.
- State is quiet: only Needs you and Failed carry colour, as solid orange and red pills. Every other state is grey text.
- Content types are marked by a 7px dot in their hue, never by coloured text.
- The sun glow (`glow.sun`) sits faintly behind a page head. It is the only decorative gradient; the sheen on a post being made is the only moving one.
- Green means success only on Health and cost.

## Motion
- 150ms for hover and press, 200ms for panels, 350ms for slides. Ease out (`motion.ease`).
- One live signal per screen (the Up next pulse). Nothing bounces. Glows never animate.
- Reduced motion turns every animation off.

## Content
- The format sets the shape: 9:16 for reels and stories, 4:5 for carousels and images.
- Thumbnails show length on videos and a count on a stacked edge for series.
- Cards are framed: media inset, details below. Videos carry a length pill and play muted on hover.
- Series show dots, with arrows on hover; the opened post lays every slide side by side.
- Before media exists, the post's title sits faintly in its place with the state in a pill; while it's being made, a soft sheen moves across.

## Banned
- Grey borders on white.
- Any gradient except the sun glow and the moving sheen on something being made.
- Card grids for lists.
- Eyebrows (small caps labels above titles).
- A third typeface.
- Emoji or unicode glyphs as icons. Icons are Lucide at 1.75 stroke, 14–16px.
- Native selects and browser-default controls.
- New UX. The design system restyles what exists; cleanup only subtracts.
