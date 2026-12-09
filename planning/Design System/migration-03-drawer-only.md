# Migration 3: posts open in the drawer only

Lucas (2026-12-09): a post never opens as a page of its own. "Drawer only."

## Taken away
1. The full post page (`/social/post/[id]`, `/social/preview/post/[id]`, `PostScreen`, its breadcrumbs and `.sh-post-page` styles).
2. "Open as a page" in the drawer's top bar.
3. "Open the full post" at the end of a type page's side panel.
4. "The video plays on its own page." under a reel with no video yet. It was wrong: a made reel plays in the drawer; one not made yet already says "Not made yet".
5. The full page's loading skeleton.

## What a post link does now
A post's address still works (shared links, a refresh, old links from the Cost page or anywhere else). It sends you to a list with the post open over it:
- **Opened from a list** (the link carries `from`): back to that list, with the post open in its drawer.
- **No `from`:** the post's own type page with its side panel open, when the post is on that page (made in the last 30 days or on its board);
  otherwise the Social Hub's Content page with the drawer open.
- A post that isn't in the hub any more: Content, with the drawer saying so.

Closing a drawer opened this way goes to the list under it, not back out of the hub. The list loads first and the drawer is
pushed on top of it, the same as a click, so Back and Esc behave the same either way. The small opener
(`OpenPostFromQuery`) is rendered by the drawer slot only when the address carries `?open=`, so no other visit loads it.

## Speed (production build, first-load JS, gzip)
| Page | Before | After |
|---|---|---|
| `/social` | 151.0 KB | 151.0 KB |
| `/social/calendar` | 171.3 KB | 171.3 KB |
| `/social/analytics` | 139.9 KB | 139.9 KB |
| `/carousels`, `/explainers` | 192.4 KB | 192.4 KB |
| `/reels` | 193.8 KB | 193.8 KB |
| `/social/post/[id]` | 143.2 KB | 131.9 KB (now only a redirect) |

The first try mounted the opener in the hub layout and added 0.4 KB to every hub page. It was moved into the drawer slot to keep
them the same.

## Not touched
The drawer and the side panel themselves (migration 2), every action in them, and how clicking a post in a list opens it.
