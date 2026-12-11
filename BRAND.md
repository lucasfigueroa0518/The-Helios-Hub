# Helios brands: which one applies

Helios has three looks. Pick by who sees the thing. Decided by Lucas, 2026-12-09.

| Who sees it | Brand | Source of truth | Where it lives here |
| --- | --- | --- | --- |
| **Clients and the public**: the website, decks, proposals, ads, client documents | **Classic Helios** | `HELIOS/CODE/helios-design-system` (built from the website) | Copy in `explainers/design/helios-design-system/`. Claude skill: `helios-design-system`. |
| **The team, inside the hub**: every screen of the hub app | **Hub brand** (Porcelain, a premium software tool) | `brand/` (`style.md`, `tokens.json`) | Parts in `components/ui`, every part on `/design`. |
| **Followers, in the feed**: the reels, carousels and stories the hub makes | **Content looks** | Each pillar's `<name>.look.ts`, beside the code that draws it | Registered in `lib/capabilities`. The default is `explainers/design/helios.look.ts`. |

## Classic Helios (client-facing)
- The classic Helios look the website sets: Roboto for working text, Pragmatica Extended for headlines, only the core
  colours (Helios orange `#FF5E1A`, Helios green `#138510`, and neutrals), and its own finish (the white editorial
  ground, and the dark premium stage).
- Never uses the hub brand: no Inter, no `brand/` tokens, no `components/ui` parts.

## Hub brand (internal tool)
- Read `brand/style.md` first. Inter for working text, Pragmatica Extended for page and section titles, white sheets on
  a cool ground, orange rationed to action, today and up next. Decisions: `planning/Design System/DECISIONS.md`.
- Only for the hub's own screens. Never for client-facing work or for content the hub makes.

## Content looks (what the hub makes)
- Every post starts from the classic Helios look (`helios.look.ts`, "the default every look starts from").
- Some pillars have creative liberties (Explainers, Reel AI Drama and others). Each liberty is written in that
  pillar's look note: what the look is for, what marks it, its assets, what breaks it. It holds for that pillar only.
- Never uses the hub brand.

## When sources disagree
- Each brand's own source wins inside its own situation. One brand's rules never override another's.
- The old hub design doc ("The Quiet Control Room") is retired: `planning/Design System/archive/DESIGN-v1-quiet-control-room.md`.
  `DESIGN.md` now points at `brand/`.
