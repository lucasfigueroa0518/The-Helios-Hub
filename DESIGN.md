---
name: Helios Social Hub
description: One place to run the Helios content machine, see what's going out, step in only where needed, learn what's working.
---

# Design: Helios Social Hub

This repo's screens are the hub, an internal tool with its own brand. **The look lives in `brand/`**, not here:

- `brand/style.md`: the one-page style (Porcelain: Inter, white sheets on a cool ground, orange for action, today
  and up next). Read it first.
- `brand/tokens.json`: every value. `components/ui`: the parts. `/design`: every part in every state.
- `planning/Design System/DECISIONS.md`: Lucas's picks.

Other Helios brands are not this one (`BRAND.md`): client-facing work uses classic Helios
(`explainers/design/helios-design-system/`), and the posts the hub makes use their look notes (`*.look.ts`).

The previous hub design doc ("The Quiet Control Room": Roboto, bordered flat panels, washed badges) is retired:
`planning/Design System/archive/DESIGN-v1-quiet-control-room.md`. Where it disagrees with `brand/`, `brand/` wins.

## Product rules that still hold
These come from the old doc and don't concern the look.
- Lead every page with its answer: today's lineup on Content, the account's direction on Analytics, the month's shape
  on Calendar. Controls sit in one quiet row above the answer, never before it.
- Give every number a comparison, a trend or a cost, in tabular figures.
- Say the consequence before an expensive or irreversible action (cost against the daily cap; reject frees the slot).
- Show why something is disabled as visible text, never screen-reader-only.
- No developer copy: no SH codes, phase names, table names or raw worker errors on rows.
- Don't sprawl tabs: Content, Calendar, Analytics, Health at the top; everything else is a drill.
