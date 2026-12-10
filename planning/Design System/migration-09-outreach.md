# Migration 9: Outreach Hub (`/hub/*`, `/campaigns/*`)

Campaigns, Queue, Inboxes, Analytics and Conversations, plus a campaign's own pages (Uploads, Prospect, Review,
Draft), move into `.hx` on `components/ui` parts and `brand/` tokens. Subtract only: no new UX. Every control keeps
its link, flag, endpoint and behaviour. **Approved by Lucas 2026-12-09.**

Pictures: `visuals/outreach/annotated-before.png` (numbers match this list) and `visuals/outreach/after-mockup.png`.
The local copy of the data has no Outreach rows, so the before shots show empty states; populated parts (campaign
rows, queue items, inbox rows, threads, campaign pages) are drawn from the code with the real tokens in the mockup.

## Taken away: every page
1. **The bordered white card around each whole page** and the box-in-box toolbars inside it (Analytics filters,
   campaign setup). Title and subtitle sit on the page in the page-title style with the faint sun glow; content
   sits in white sheets (`Panel`).
2. **ALL-CAPS labels and eyebrows** ("SENDING TODAY", "LEAD-LIST PLAYBOOK", table headers, stat labels; ~30 rules).
   Sentence case, quiet grey.
3. **Native selects, date fields, checkboxes' grey borders and the file-input look.** Selects become tinted buttons
   with the hub `Menu`; date and text fields become sunken wells (`Input`); the drop zone keeps its file input,
   restyled.
4. **Bordered pill toggles** (Analytics range/content, inbox drawer tabs, Draft mode/sort, campaign tabs, sender
   modal). They become the Track (`Segmented`); campaign tabs become Track links.
5. **Three button systems** (`btn--*`, Queue's `button--*`, round white outline buttons). One set: flat orange
   primary, grey-tint secondary, quiet text button, small icon button.
6. **Grey borders on tables.** Tables stay tables (sortable, column data) on a white sheet with hairlines.
7. **Glyph icons** ("→", "✓", "•", "⋯", "—" as placeholder kept as text only where it is a value). Lucide icons or
   nothing.
8. **Spinners** become the hub spinner/`Skeleton`; the hub loading page uses skeleton shapes.
9. **Drawers and modals** (inbox, queued draft, conversation thread, drilldown, campaign message, sender setup,
   merge/rename): same content, white sheet with `shadow.float`, hairlines between sections, Lucide close.

## Taken away: Campaigns
10. **The hero card's orange left bar and peach playbook box.** Same words and both buttons; the playbook becomes a
    plain sheet beside the intro, its badges quiet grey pills.
11. **Campaign rows** become `ListRow` cards: name + meta, state on the right (Paused/Terminated as grey text, a
    failure as the red pill), actions in the row's action slot. Tags stay under the title.

## Taken away: Queue
12. **The three grey stat boxes** become number tiles (no comparison). **Day columns**: white cells, today gets the
    sun glow instead of the blue ring, the far-off greyed column stays faint. Arrows become icon buttons.

## Taken away: Inboxes
13. **The empty grey progress bar and caps summary line.** It becomes a `Meter` with the same numbers in sentence case.

## Taken away: Analytics
14. **Stat cards with orange "Drill down →" text and chevrons** become clickable number tiles (whole tile opens the
    same drilldown). **"(Click any stat to drill down)"** goes (twice). Section icons ($, paper plane) go.
15. **The filter box's "Analytics Filters" title and funnel icon.** The filters sit in a row above the tiles.

## Taken away: Conversations
16. **The peach and green tinted tiles** become plain number tiles. Waiting chips become the orange Needs you pill.

## Taken away: a campaign
17. **Back link + title inside a card** become the page head with breadcrumbs (Outreach Hub / campaign).
18. **Draft status strip and board tiles** (Generated / Downloaded / Need review; Today / Drafting / Queue / Sent /
    Needs you) become number tiles; "Need review"/"Needs you" keeps the orange pill when above zero.
19. **The email card's grey frame** becomes a white sheet; Approve stays the orange button, Skip/Rewrite secondary.
20. **Cost estimate badge and upload-guide eyebrow** become quiet grey text.

## Calls for Lucas
- **A. Browser confirm boxes stay** (`window.confirm` on stage moves, Terminate, Archive, Replace sheet, remove row).
  Moving them to the hub's confirm card is a UX change; recommended: keep for now.
- **B. Start enrichment uses `ConfirmButton`?** The style rule says anything that spends asks first with the cost
  card. Today it has a cost estimate above it and no confirm. Recommended: no change in this migration (UX), list
  it as a follow-up.
- **C. Tables stay tables** (Inboxes, Analytics, Conversations desktop, leads, review sheet). Recommended: yes.

## Fixed while here (no visible change)
- **Double submits.** Only the email card's decisions are ref-locked today. Add a ref lock to every write: Create,
  Save delivery, Rename, Merge, Pause/Resume/Terminate/Archive (unguarded now), tag add/remove (three places, unguarded),
  Queue send now/retry/cancel/move, Inboxes sync/stage/claim/save/add, Analytics exclude/include, conversation reply,
  capacity save, upload remove (unguarded), file upload, Start enrichment, Go to Draft, Start drafting, Approve all,
  bulk send, Pause/Resume/Cancel run, message save, sender save/headshot, Replace sheet.
- **Export links** marked `aria-disabled` stay clickable; they will really be inert while disabled.
- Full sweep list added after building.

## Speed (planned, no visible change)
- **~20 KB gzip of Outreach-only CSS leaves the global `components.css`** that every hub page downloads, into
  `app/hub/outreach-hx.css` loaded only by `/hub` and `/campaigns` layouts. Rules shared with other pages
  (`card`, `btn`, `field`, menu, composer, plane, tag input) stay until their pages move.
- Drawers, modals, the tutorial, the sender modal and the launch overlay load on first use (`next/dynamic`).
- `import type` for the three client files that import types from DB modules (analytics, drilldown, tags header).
- Before/after JS, CSS, fonts and server ms measured by the coordinator in the clean build.

## Not touched
- What each page shows and in what order; every number, filter default, URL/API param and poll interval.
- Every write endpoint and its behaviour; Smartlead/Resend/enrichment logic; the worker. No live sends while testing.
- `/api/*` routes. `review/page.tsx` syncs the sheet on page load (a write on GET): noted, not changed here.
- The hub nav row (shared shell part).

## Lucas's calls (2026-12-09)
Approved as recommended: A, browser confirms stay; B, no confirm card on Start enrichment in this migration
(follow-up); C, tables stay tables.

## Change after build (Lucas, 2026-12-09)
- **Campaigns hero moved back toward the old design.** Item 10 is reversed: the hero is a white sheet again with the
  orange left edge, "Personalized Outreach." in orange, and the playbook in a peach (`orange-wash`) box. The paper
  plane flies across it as before. New type, buttons and tokens stay. Shot: `visuals/outreach/after.hub-hero.png`.

## Build notes (2026-12-09)
- Five file-disjoint parts; page CSS in `app/hub/css/{campaigns,queue-inboxes,analytics-conversations}.css` and
  `app/campaigns/[id]/css/{campaign,draft}.css`, loaded by `app/hub/layout.tsx` and the new `app/campaigns/[id]/layout.tsx`
  (both wrap pages in `.hx ox-root`).
- Ref locks on every write listed above (see file comments); the email card's existing `inFlightRef` locks kept.
- Drawers on first use: analytics drilldown, conversation thread, prospect's sender modal.
- `app/components.css`: 334 Outreach rules whose classes nothing uses any more were removed (script-checked against
  every .ts/.tsx in app, components, lib). Global CSS 23.7 KB → 17.6 KB gzip on every page.
- Visible changes beyond the list, from the build: "+" glyphs → Lucide Plus (labels "New Campaign", "Tag"); review
  email/verify chips grey except "invalid"; board tiles lose their warning/positive tints; skipped/cancelled
  conversation chips grey.
- Sweep (local, empty data): no write requests fired; menus close on outside click and Escape; drilldown opens once
  on double click and closes on Escape; queue and analytics filter spam sends no duplicate reads.
