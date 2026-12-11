# Helios Hub brand

The design system for the hub's own screens. It decides how every page looks;
it never decides what a page does. Decided by Lucas on 2026-12-09
(`planning/Design System/DECISIONS.md`).

This is one of three Helios brands, and only for the hub app. Client-facing work uses
classic Helios; content the hub makes uses its look notes. See `BRAND.md` at the repo root.

| File | What it is |
| --- | --- |
| `style.md` | The one-page style: references, space, type, depth, colour, motion, content, banned list. Read it first. |
| `tokens.json` | Every value: colour, type, space, radius, shadow, glow, motion, media shapes. The single source. |
| `tokens.css` | Generated. CSS variables (`--hx-color-orange`, …) scoped to the `.hx` class. |
| `tokens.ts` | Generated. The same values for code and charts, plus `cssVar(group, key)`. |
| `tailwind-preset.ts` | Tailwind theme that points at the CSS variables. |

After editing `tokens.json`, run `npm run brand:tokens`. `tests/brand-tokens.test.ts`
fails if the generated files drift.

## The layers
1. **Brand core** (this folder). Nothing below may invent a colour, size or shadow.
2. **Parts** (`components/ui`). Button, badge, segmented control, type mark, text field, menu, toast, panel, list row, number tile, and the media parts (thumbnail, post card, media frame, opened post, placeholder). Styles in `components/ui/hx.css`, built only from tokens.
3. **Hub components.** Page heads, pools, day columns and the rest, rebuilt from the parts.
4. **Page patterns.** Twelve patterns cover the hub's pages.

Content looks are not a layer of this brand. Reels, carousels and stories start from classic Helios and their own look notes (`*.look.ts`), never from here (`BRAND.md`).

## Using it
- Wrap a page (or a section during migration) in `className="hx"`, import `@/brand/tokens.css` and `@/components/ui/hx.css`, and load Inter as `--font-inter` (see `app/design/layout.tsx`).
- Build from the parts. If a part is missing, add it to `components/ui` and `/design` first, then use it.
- Every part shows every state on `/design`. That page is the sign-off stop before any page moves over.

## Recipe for agents
1. Read `style.md`.
2. Use only `components/ui` parts and `--hx-*` variables. No raw hex, px font sizes or shadows in page CSS.
3. Never add UX. Keep the flows and controls a page has; restyle them.
4. Screenshot the result and check it against the banned list before calling it done.

## Known gaps
- White text on flat Helios orange is about 2.9:1, below WCAG AA for small text. The primary button keeps it (Lucas's pick); it uses 500 weight and stays one per screen.
- The hub's media model has no video length yet. Thumbnails and cards show a play mark until one is passed in.
