# Migration 2: the opened post

Status: **built 2026-12-09, not committed.** Lucas's calls: 1 yes, 2 yes, 3 "change all buttons" (DECISIONS.md).
The proposal below is kept as written; **As built** at the end says where the build differs.

## Why this page
- Every type page opens it. Migration 1's leftover, the old-style Move / Unschedule / … buttons, lives here
  (`ActionBar` inside the type page's post panel), so this finishes the type pages.
- It's the one screen the content picks were made for: framed media, length pill, dots,
  "Opened post: C · Side by side", the ghost title while a post is being made.
- It's small and contained: about 600 lines, plus one shared part (`ActionBar`).

## What it is today: one post, three frames
1. **Type-page post panel.** `components/content-type/pool/PostPanel.tsx` is the side panel that opens from a row or a day card on `/explainers`, `/carousels` and the other type pages.
2. **Social Hub drawer.** `components/social-hub/post/PostDrawer.tsx` + `PostView.tsx` slide over Content, Calendar or Analytics.
3. **Full post page.** `/social/post/[id]` uses the same `PostView`, as a page.

`ActionBar` also draws actions on the calendar, Today's Content and the lineup. Those screens are **not** in this
migration. The re-skin is scoped to the post frames (same method as migration 1: the components keep their classes;
a scoped stylesheet points them at the tokens). The calendar keeps its current buttons until its own migration.

## Taken away
1. **The duplicate state in the type-page panel.** Today the panel shows a badge ("Scheduled") and then the same word again ("Scheduled · Tue 7:00 PM · Evening"). It becomes one line, "Tue 7:00 PM · Evening". The badge shows only for Needs you and Failed (pick 11, F).
2. **The "Version" label** in front of the v1 / v2 buttons. The segmented control says what it is.
3. **The box around the full post page** (`sh-panel sh-post-page`, a grey 1px border). The title sits on the page; the post's content sits on white sheets (Panel D).
4. **Grey borders:** the dashed box around "No slides stored" / "The video plays on its own page", the solid border on the revision fields, and the grey lines between the collapsed sections (they become the translucent hairline).
5. **The bordered button look on "Open the full post" and "View on Instagram"** in the panel. They become quiet links, as in the drawer ("Open on Instagram ↗").
6. **The inline spacing hacks** (`style={{ marginTop … }}` in `PostPanel`). No visible change; they move into the stylesheet.

## Swapped to the system (same job, new look)
- Action buttons become the system buttons: primary flat orange, secondary tinted, More (⋯) opens the system menu with icons. The disabled reason and the result note stay where they are, as one quiet line.
- The state badge, type dot, collapsed sections and key numbers use the parts on `/design` (badge F, type mark A, number tile A).
- The drawer and the side panel use the float shadow and the glow focus; Close and Open as a page become system icon buttons.
- Revision fields become sunken wells (pick 18, E).
- Empty media ("No frames made yet") uses the ghost title with the state pill (pick 8, C), not a dashed box.

## Fixed on phones
- The drawer's Close and Open-as-a-page buttons get 40px targets. Today they are 32px inside the drawer bar.
- The key numbers go two across as number tiles. They already wrap; this lines them up with `/design`.

## Your calls (answered: 1 yes, 2 yes, 3 everywhere)
1. **Confirm dialogs → the small confirm card?** Today Publish now, Make a new version, Reject, Archive and Take it off the calendar each open a centred modal. style.md says confirms are the small card under the button, never a modal.
   - **Proposal:** use the card for all five. Same words, same two buttons.
   - **Cost line:** only Make a new version spends money, so only it shows a cost. AI Drama and Explainers also show the spend line; the others show "No new model spend" where that's true.
   - **The slot picker** (Schedule it / Move it) stays a dialog. It's a choice among windows, not a yes/no.
2. **The panel's media: pager or side by side?** In the type-page panel, carousel and story pages show one at a time with ‹ › arrows. In the drawer and on the full page they sit side by side (your pick 7, C).
   - **Proposal:** side by side in the panel too, so the opened post looks the same everywhere.
   - **If no:** the panel keeps its pager and only gets the new look.
3. **Scope of the button change.** Proposal: post frames only, as above. The other choice is to switch `ActionBar` everywhere at once (calendar, Today, lineup too). That's simpler code, but it changes three screens that haven't had a subtract list yet.

## Not touched
- What each action does, which actions are offered, and in what order.
- The flags that turn actions off and the notes that say so.
- The metrics, the chart, the revision box's behaviour, and every link.
- How the drawer opens and closes (intercepted route, Escape, focus return).
- `GenerateConfirm` (still its own pass).

## Same or faster
- **Paths measured:** type pages (`/explainers`, `/carousels`, `/reel-ai-drama`), `/reels` and `/social/post/[id]`, from a production build in a clean worktree (`node perf/lib/bundle-sizes.mjs`, plus CSS and font bytes).
- **Before the build:** record the before numbers.
- **What should get smaller:**
  - The post's CSS moves out of `app/social/(hub)/hub-post.css`, which every Social Hub page loads, into a stylesheet only the post frames load.
  - The rules it replaces are deleted (`.sh-revise__*` fields, `.sh-media__empty`, the drawer bar).
  - The type pages drop the `pl-` panel rules they no longer use from `type-base.css`.
- **What must not grow:** JS. The system `Button`, `Menu` and `ConfirmCard` come from their own files. `ActionBar` stops shipping its two `<dialog>` blocks if call 1 is yes.
- **No new requests, fonts or data on the page-load path.** The spend line is read when the card opens, exactly as in migration 1.
- **Guarded:** each file moved gets added to `brand/guarded.txt`. Before and after shots with `npm run brand:snap`.

## As built (2026-12-09)
**Where it differs from the proposal**
- *Taken away 1:* the panel keeps the state word on its one line ("Scheduled · Tue 7:00 PM · Evening") and drops the duplicate badge. The badge shows only for Needs you and Failed.
- *Call 1:* the card shows the action's own consequence text (which already carries "Typical cost $X" for Make a new version). Nothing else gets a cost line; the "No new model spend" line was not added (it would be new copy). A rerun on a type with a daily cap draws today's spend when the card opens.
- *Call 3:* the bar changed everywhere, so `hub-content.css` and `hub-calendar.css` now target `.hx-btn` where they targeted `.sh-btn`.

**How**
- `components/ui/Button.tsx`, `Menu.tsx` and `media-base.tsx` split out of `parts.tsx` and `media.tsx`, so a page that needs one part doesn't ship the rest. `media-base.tsx` has no `'use client'`.
- `ActionBar` renders the bar only. What it opens (More menu, confirm card, slot picker) is `house/action-layer.tsx`, a 3.5 KB chunk fetched on the bar's first hover, focus or press. In a scrolling strip the card floats fixed at the bar (`.hx-confirm-anchor--float`).
- `ConfirmCard` gained `note` and Esc no longer closes the drawer behind it.
- The post's CSS moved out of `hub-post.css` (every hub page) into `app/social/(hub)/post-view.css` (post frames only). `hub-calendar.css` and `hub-ops.css` moved from the hub layout to the pages that use them. Unused rules were pruned from `social-hub.css`, `hub-content.css`, `type-base.css` and `reels-page.css`.
- Found and fixed: `scripts/brand/lean-css.mjs` missed class names in quoted strings inside `${…}`, so migration 1 had dropped a few live rules (`.pl-row.is-leaving`, `.pl-pinzone.is-active`, `.sh-actions__note--failed`, `.rh-btn--block`, the picker pills…). They are restored and the tool is fixed.

**Same or faster** (gzipped KB, production build in a clean worktree, JS = `bundle-sizes` first load, CSS = the layout chain)

| Route | JS before → after | CSS before → after |
|---|---|---|
| Type pages (`/carousels`, `/explainers`, …) | 192.7 → 192.4 | 45.1 → 45.1 |
| `/reels` | 194.1 → 193.8 | 45.7 → 45.6 |
| `/social` | 151.9 → 151.0 | 48.0 → 43.0 |
| `/social/post/[id]` and the drawer | 144.4 → 143.1 | 48.0 → 44.5 |
| `/social/calendar` | 172.1 → 171.4 | 48.0 → 47.8 |
| `/social/health`, `/analytics/cost` | same | 48.0 → 47.9 |
| Other hub pages | same (±0.1) | 48.0 → 43.0 (photos 49.7 → 44.7) |

- Every page outside the hub gains about 15 bytes: webpack's runtime names the new on-demand chunk.
- **Font:** the bar is in Inter now, so Social Hub pages use the Inter file the type pages already load (48 KB, once per browser, Lucas's call 2026-12-09).
- **Shots:** `brand:snap` before/after on the four preview posts (changed, as intended), Today, Calendar, two type pages, Health and Analytics (unchanged in the first screen). Menu, confirm card (float in the panel, Esc, outside click) and slot picker checked by hand in a browser on preview data.
- **Still to check signed in:** the confirm cards and the Make it card on real data (preview buttons are read-only).
