# Migration 10: Client Dashboards admin

`/dashboards` (projects), `/dashboards/tokens`, `/dashboards/projects/new` and `/dashboards/projects/[id]` move onto
`components/ui` parts and `brand/` tokens, inside an `.hx` wrapper. Subtract only: no new UX. The client view
`/dashboards/d/[token]` is not touched here (its brand is Lucas's call, BRAND.md).

Status: **approved by Lucas 2026-12-09, built, bug-swept. Not committed.** Final clean build + guard: coordinator.

## Taken away

**On all four pages**
1. **The card-in-a-card frame.** Today every page sits inside a white "Client Dashboards" card (title, email, Sign
   out) and then its own bordered boxes inside that. The outer card goes: the page title sits on the ground, sheets
   hold content (Panel). The email and Sign out stay, as one quiet line at the right of the Projects | Tokens row.
2. **Roboto from Google Fonts and the old Tailwind-copy stylesheet** (`dashboards.css`, 1,150 lines) on admin pages.
   Admin uses Inter + Pragmatica like the rest of the hub. Roboto and the stylesheet keep loading for the client view
   only (moved into a `d/` layout, so the client page looks exactly the same).
3. **Grey borders on every white box** (project table, token table, forms, URL box, deck box, background health
   rows, MVP and cron toggle boxes, dropdown). Sheets get the ring and soft shadow; the client dropdown floats.
4. **Orange pill buttons with the orange glow** (+ New project, Create project, Save token, Upload, Save). The flat
   primary button. **Bordered small buttons** (Copy URL, Edit, Show/Hide, Copy, Sign out, Remove) become secondary
   buttons; Delete stays red text on the quiet button.
5. **Text fields with grey borders and a red wash on error.** Sunken wells (`Input`, `Textarea`, `Field`); the error
   is the field's error line. Required `*` marks stay.
6. **Native `<select>` for Status** (banned). The Track segmented control (Active · Paused · Complete · Archived),
   same form value via a hidden input.
7. **Browser-default date boxes** become sunken wells (still native date pickers inside).
8. **Washed success/error boxes** ("Added @handle…", "Saved", errors). Error = the red error line style; success =
   quiet green text (green only as success).

**Projects**
9. **The bordered table with a grey header row.** Each project becomes its own row card (ListRow): name, meta
   "Client · repo · 12d left · updated Dec 3", Copy URL + Edit at the right. Same columns' facts, same links. On phones
   the separate mobile card list and its ⋯ menu go: row cards already wrap.
10. **Coloured status pills** (green Active, amber Paused, blue Complete, grey Archived, all caps). Status becomes quiet
    grey text in the meta, sentence case. (Only Needs you / Failed carry colour in the system; none of these do.)
11. **"+ New project"**: the "+" glyph becomes the Lucide Plus icon.
12. **The dashed empty box.** `EmptyState` with the same words and the same Create button.

**Tokens**
13. **The bordered token table.** Row cards: @handle (GitHub link), meta "github_pat_••••abcd · added by · used 3 days
    ago · expires never", Delete at the right. Mobile card list and ⋯ menu go.
14. **The browser `confirm()` on Delete.** Kept as is (it's behaviour; changing it is new UX). *Ask: OK to swap for the
    system's small confirm card later?*
15. **The custom Never expires / Set a date toggle.** The Track segmented control, same behaviour.

**New project / project detail**
16. **The bordered "About this project" card, deck box, details box.** Panels with labels on the page above.
17. **The hand-built toggle switches** (MVP Delivered, AI update cron). *Kept as toggles*, restyled to tokens (orange
    when on) — the system has no switch part yet; I'll ask the coordinator for one or keep a local one.
18. **The dimmed full-screen delete modal** with a red danger box. The danger zone becomes a quiet panel with the red
    Delete button; the dialog becomes `hx-dialog` (same type-the-name confirm, same words).
19. **The background health rows with a pinging green dot.** Quiet rows; the state dot and word stay (green =
    healthy/running, grey waiting, red needs attention, amber paused); the ping stops (no live signal is earned here).
20. **The deck drop zone's dashed grey border.** A sunken well drop zone; same click/drop/upload/remove.

## Bugs found and fixed
- New project: a client error showed twice (ClientCombobox and the form both printed it). Now once, under the label.
- Project page: hydration error on every load (the URL box read `window` during render). Origin now read after mount.
- Project page: "Changes saved." showed after failed saves too. Now only after a save that worked.
- Double submits: Save token, Delete token, Upload/Remove deck, Rotate token and Delete dashboard now ignore a second
  click while the first runs (ref guard + disabled/loading button). Copy timers reset instead of stacking.
- Deck drop zone: keyboard can open it (Enter/Space); picking the same file twice works.

## Sweep (dev, signed in, nothing written)
Tab spam, Copy URL / Edit / Cancel double clicks, status track and switch spam, client search open + Esc, Rotate ->
Cancel, delete dialog open/Esc/backdrop x4 (confirm stays disabled), back/forward mid-load, Show/Hide x5, expiry
track spam, phone width. No console or page errors, no failed requests, zero non-GET requests. Client view
`/dashboards/d/<token>` still renders in Roboto inside `.dashboards-root`.

## Numbers (dev server, uncompressed; coordinator's prod build is the real measure)
- CSS on every admin page: 312,125 -> 270,055 bytes (-42 KB: dashboards.css no longer loads on admin).
- Fonts: the Google Fonts Roboto stylesheet + font (an external, render-blocking request) is gone from admin.
- JS: no new client modules beyond `components/ui` Button/Segmented/parts already in the shared chunk; RowActions and
  SignOutButton (dead) deleted.

## Files (mine)
app/dashboards/layout.tsx, app/dashboards/d/layout.tsx (new), app/dashboards/(admin)/layout.tsx,
app/dashboards/(admin)/dashboards-admin.css (new), app/dashboards/(admin)/CopyUrlButton.tsx,
app/dashboards/(admin)/tokens/page.tsx, app/dashboards/(admin)/(main)/{access,loading,page}.tsx,
app/dashboards/(admin)/(main)/projects/new/{page,NewProjectForm}.tsx,
app/dashboards/(admin)/(main)/projects/[id]/{page,EditProjectForm,BackgroundHealth,DeleteProjectButton}.tsx,
components/dashboards/admin/{AdminHeader,AddTokenForm,TokenList,ClientCombobox,DeckUploadZone,form-bits}.tsx;
deleted components/dashboards/admin/{RowActions,SignOutButton}.tsx.

## Follow-up (not done)
- dashboards.css still carries ~380 lines of admin-only rules; now only the client view loads it. Trimming them is
  safe but touches the client view's file, so it waits for Lucas's client-view decision.

## Speed
- Admin stops loading Roboto (a Google Fonts CSS + font files) and the 1,150-line stylesheet.
- Measure first: JS, CSS, fonts, server ms per page with `next start` + curl; report before/after.

## Not touched
- The client view `/dashboards/d/[token]` and its look (Roboto, dashboards.css) until Lucas decides its brand.
- What each page shows and in what order; every word, link, URL and server action (`projects/actions.ts`, API routes).
- The PAT gate copy, the hub shell, `SegmentedNav` (shared shell part), `components/ui`, `brand/`.
