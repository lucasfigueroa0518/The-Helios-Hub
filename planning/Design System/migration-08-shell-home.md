# Migration 8: the shell (sidebar, phone header, phone drawer) and Home (`/`)

Every hub page renders inside the shell, so it moves first. Subtract only: no new UX. Every link, flag and behaviour
stays (collapse + its saved state, hover sub-menus, collapsed flyouts, phone drawer with tap-to-expand groups,
warm links and their pending state, sign out). DRAFT: waiting for Lucas's yes.

## Taken away: shell
1. **The "Navigation" all-caps label** above the menu (banned eyebrow), on laptop and in the phone drawer.
2. **"Workspace" under "Helios Hub"** in the brand block. The logo and name stay.
3. **Old colours, borders and shadows** on the sidebar, nav rows, sub-links, flyout, profile card and phone header.
   **Lucas chose A (2026-12-09, after first saying B): light sidebar.** The sidebar sits on the ground colour with a hairline edge; the chosen page is a white
   row with the soft ring and an orange icon (orange = where you are); hover is the quiet grey tint; the flyout
   uses the float shadow; focus is the orange glow. Text is Inter 14 / 13.
4. **The drawer's spring bounce.** It slides in over 350 ms, ease out, as the style sheet says ("nothing bounces").
   Reduced motion: no slide.

## Taken away: Home
5. **The "Helios Hub" kicker** over "Welcome, …" (eyebrow). The title becomes Pragmatica, the date line Inter.
6. **The two pulsing colour glows.** One still sun glow behind the head ("glows never animate").
7. **"My Boards" / "My Dashboards" / outreach small-caps labels.** They become sentence-case section titles; the
   "Open Trello"-style links on the right become tinted buttons.
8. **The gradient tile art** (banned gradient). Each tile becomes a white sheet with the ring, the board's accent as
   its 7px dot, name below. The "+ New" tile becomes the ghost style. Same carousel, same links.
9. **The outreach bar's green numbers and the pulsing green dot.** Numbers go grey-black and tabular (green is for
   Health and cost only); the one live signal on Home is gone, the "live" word stays.

## Added by Lucas (2026-12-09), mockup `visuals/shell-home/home-after-A.html`
- N1. **Needs your approval** on Home: Social Hub posts waiting on Lucas, 4 row cards + "+ N more", each opens the post; "Open Content" button.
- N2. **Recent performance** on Home: views / interactions / followers for 7 days vs the week before, a spark line, top 3 posts; "Open Analytics".
- N3. **Outreach shrinks** to one line: live campaigns, sent, replies, Open Outreach (replaces item 9's bar).
- Data comes from the Social Hub's existing readers, loaded in parallel and cached, so Home stays as fast.

## Speed (no visible change beyond the items above)
Baseline (coordinator's last clean build): root layout ~129.6 KB gzip JS, ~27 KB app code, incl. a ~9 KB
framer-motion + lucide chunk and a 6.6 KB layout chunk; Inter + Roboto + Pragmatica and three global sheets on
every page.
- framer-motion out of the shell: CSS transitions (item 4). Drawer markup loads on first burger tap (`next/dynamic`).
- `signOut` (next-auth/react) imported on click, not up front.
- If Lucas keeps the spring (item 4 = no): the drawer and framer-motion move into their own `next/dynamic({ ssr: false })` module, so the motion code stays off the first load.
- lucide out of the shell: the 14 icons inlined as the same SVG paths.
- Home becomes a server component; only the clock stays client, with `Intl` instead of `date-fns`.
- Fonts: Inter becomes the preloaded face once the shell is on it; Roboto stops preloading (still loaded for pages
  not yet migrated, `display: swap`). Removed only when no page uses it.
- Shell/home CSS: old rules deleted as they're replaced; nothing new on the page-load path.
Final numbers come from the coordinator's clean production build.

## Not touched
- The login page, the public client routes that skip the shell, nav items and their order, `nav.ts` matching,
  `warm-link.tsx` behaviour, Trello's own header, what Home loads (`loadHome`) and its error/empty copy.
- DOM contract other hubs use: `.hub-app`, `.hub-app__main`, `.hub-mobile-header`, `useMobileNav`, `SegmentedNav`
  (imported by reels, outreach, social tabs, dashboards admin, Trello topbar) keep their names and exports.

## Needed from Lucas
- Yes / no per numbered item.
- A signed-in browser for before/after shots: the snap script's dev bypass doesn't cover `/` or the shell.

## Built (2026-12-09)
- Light sidebar, phone header and drawer on tokens (`app/hub-shell.css` rewritten: 1,031 → 350 lines; Home rules moved
  to `components/hub-home/home.css`, loaded by `/` only). Each shell part carries `hx`; `brand/tokens.css` now loads
  from `app/layout.tsx`, so every page has the tokens (~1.3 KB gzip), not `hx.css`.
- framer-motion and lucide off the shell: `components/hub-shell/icons.tsx` (same Lucide paths), drawer is CSS
  transitions, always mounted and `inert` while closed; `motion-features.ts` deleted. `signOut` imported on click,
  guarded against double clicks.
- Fonts: Inter preloads, Roboto no longer preloads (still loaded for unmigrated pages). Pragmatica unchanged.
- Home is a server component; only `WelcomeClock` is client (Intl, no date-fns). Social data from the cached
  `loadHubDataset()` in parallel with `loadHome` (`lib/home/loadSocialHome.ts`, `needsApproval`, `overviewKpis` 7d:
  Views, Reach, Shares, the Social Hub's own overview metrics). Rows have no thumbnails (keeps Home from signing media).
- Outreach is one line: live, taking action, this week, sent, Outreach Hub button. Delivery rate and the campaign
  pills are gone with the big bar.
- Tests: home-nav, home-connect, brand-guard: 20/20 pass. tsc clean for these files.
- Open: bug sweep + after shots need a signed-in Browser pane; coordinator to add these files to `brand/guarded.txt`
  and measure in the clean build.

## Bug sweep (2026-12-09, signed in via the shared mint recipe, local dev)
- Laptop: collapse toggled 5× fast (state right, saved); collapsed flyout opens on hover; sub-menu opens; double-click
  on a nav link and on an approval row each land once on the right page; back/forward fine.
- Phone: drawer opens and closes; 4 rapid close/open pairs leave it in the right state; overlay closes it; a group
  tapped 3× ends open; a plain link navigates and closes the drawer.
- Console/network: no errors and no failed requests (one Next dev cache log only).
- Fixed during the sweep: the sun glow had a hard edge (moved to the page), and the KPI tiles wrapped 2+1 (now 3 across).
- Local data: the last-7-days numbers read "—", the same as /social/analytics locally (no posts with metrics in range).
- Server time in dev was 1–4 s (Supabase pooler slow tonight); real numbers come from the coordinator's prod build.
- After shots: `visuals/shell-home/after/`.

## Home direction C, "The wall" (Lucas, 2026-12-09), plus full Trello board thumbnails
- Mockups: `visuals/shell-home/home-directions.html` (A Sunrise, B Bento, C The wall). Lucas picked C and added
  board thumbnails beneath the wall.
- Left: greeting; up to 8 approval covers (9:16, scroll sideways) with a Needs you badge, title and type. Each cover
  is a still: poster, first slide or frame, drawn as a background over the faint title, so a picture that isn't
  rendered (404 locally) leaves the title. Videos without a poster stay a ghost: Home never loads video. Only shown
  covers get signed story frames (`signVisibleStoryFrames`). Then board thumbnails: the board's colour with its
  first 4 lists as columns of up to 3 card stubs (one SQL with the boards read, 15 ms). Then dashboards as chips.
- Right (white column, stacks under on <1100px): Last 7 days (Views, Shares, top 3 posts with thumbs), Today
  (today's posts; the first future scheduled one is "Up next" with the pulse), Outreach line at the bottom.
- New links: Today → Calendar. Sweep re-run: all checks hold; only local 404s are unrendered slide images.
