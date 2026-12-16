# Bald-Eagle: content type modes + pool drag (2026-12-15)

Living plan. Decisions are added as Tommy makes them, with his words quoted. Scope: every content type at once, through
the shared parts (the content-type state, the pool screen and queue), never one type at a time.

## Tommy's asks (verbatim)
- "changing the setting of approval live"
- "fixing the surface area of dragging that, where you can drag each card of each content type"
- "making sure you can drag up later into up next"
- "making sure the whole list should be one kind, and you should be able to go from the top to the bottom and bottom to the top"
- "making sure, if I have multiple posts pinned, that within those four pinned, there's not really a hierarchy from there, and I can drag them around with each other"

## Map (in the order the work flows)
1. **Settings: the type's mode** (`lib/content-type/state.ts`, read by every type's worker, scheduler and publisher driver).
   - Ask 1. Decided earlier this session: Approval posts at its slot only once a person approved it; Live posts every
     made post at its slot with no approval; a rejected post never posts ("Live skips approval").
   - Status: drafted in this worktree before this plan existed (branch `fix/live-skips-approval`, not committed, not pushed:
     "dont push quite yet"). Typecheck passes; tests that assert the old rule still need updating.
2. **Pool: the one queue** (`lib/social-hub/queue.ts` order; `components/content-type/pool/PoolScreen.tsx` + its
   drag queue; `IdeaRow.tsx` / `MadeRow.tsx` cards). Today: pins first in the order they were pinned, then Up next, then
   the Later band, then the rest; a card drags only by its grip; made cards are fixed; a Making card is locked.
   - Ask 2: the grab surface of every card.
   - Ask 3: a card in Later can be dragged up into Up next.
   - Ask 4: one list, one kind of row: any card moves anywhere, top to bottom and back.
   - Ask 5: pins have no built-in rank (today: the order they were pinned); they reorder among themselves by drag.
3. **Pool: opening a card** (`PoolScreen.tsx` row click → IdeaPanel or PostPanel; same for the board's idea links).
   - Ask 6 (verbatim): "We need to get rid of this extra slide, and we should just be taken straight to the Made Post
     slide. This should be changed across all content types." Today a click on an idea whose post is made opens the idea
     panel ("Needs you", score breakdown, "Made · Open the post"); the post needs a second click.
4. **A post: Regenerate** (the shared `hardRegenerate` action, `components/social-hub/post/PostView.tsx` and the pool's
   cards and panels).
   - Ask 7 (verbatim): "when you click Regenerate on a post. Right now, there's no actual visual cue or anything that it's
     actually regenerating. There needs to be something that notifies the user that it is working, that it's
     regenerated, and that post is currently unavailable ... while it's regenerating, and how much and how long, or just
     that it's working and that it's running."
5. **Wild Card pool screen** (`/wild-card`, ContentTypePage + its own pool parts).
   - Ask 8 (verbatim): "It is not the same as it is for the rest of them. There's no ordering, there's no listing, and
     there's no button to drag. The seeding idea button is there, but then there's a bottom button. On the bottom half of
     it, let's just morph it to look like the other content types' idea pulls."
6. **Field Notes making** (`lib/field-notes/`: run, Writer prompt, layout, photo choice; its `capability.ts` note).
   - Ask 9 (verbatim): "Instead of 8 slides, I think it is, let's change it to 6 slides. That's including the intro and
     the end, so there'd be 4 field notes total, like actual tips in the post, along with the intro and the ending".
     Today: cover + 3–6 tips + follow (5–8 slides).
   - Ask 10 (verbatim): "Let's change it to only 2 face photos per post, so that we're not using up all of our face
     photos." Today the cover must be a people (faces) photo; other slides can also use people photos.

## Isolation (Tommy: "This is really important: that it's in isolation when we push.")
- Every code change lives only in the worktree `.worktrees/live-skips-approval`, branch `fix/live-skips-approval`, cut
  from `origin/main`. Nothing from the branch this session started on (`main-l2xadw`, the revisions work) is in it.
- Before any push: `git log origin/main..HEAD` and `git diff --stat origin/main` show only this plan's changes; local
  links (node_modules, .env.local) are never committed. Push only on Tommy's word.

## Findings (step 1, local app on the branch, pick up and Escape only, nothing written)
- F1 (Ask 6): done; a click on a made card opens its post panel (checked on AI Drama).
- F2 (Ask 2): hold-to-drag works on the title, meta and score. It does not start on the made mark (thumbnail + "Needs
  you", a button, about 120 px) or the actions column (about 120 px, `data-no-drag`): about a fifth of the card. Made
  posts with no idea row (`fixed`) never drag.
- F3 (Asks 3, 4): Up next is "the first three ideas waiting to be made" (`pool-view.ts` poolRows, UP_NEXT = 3). A made
  card is never Up next, so a made card dragged above the band drops back below it on the next read; the list really
  is two kinds today. The Later band starts after the last waiting idea.
- F4: evergreen pools already bind the pool's top to the next slot and swap made posts' bookings to follow the pool
  order (`pool-binding.ts`, `pool-follow.ts`, Lucas 2026-12-10). D7 extends that idea to every type.
- F5 (Ask 5): could not reproduce live: no pool shows a pin today. In code: `reorder-pins` is sound, but the pins'
  place count assumes pins are a solid block at the top; a made post's fixed row among them would shift it.

## Decisions
- D1 (Ask 1): Approval posts only approved posts at their slot; Live posts every made post, no approval; rejected never posts.
- D2 (Ask 2): grab a card by press-and-hold anywhere but its buttons; made cards drag too; only a card being made right
  now stays locked. Tommy: "1 yes".
- D3 (Ask 5): pinning stays the Pin button. "if they're pinned then you can drag them above and below other pinned
  posts. it's just a UX rule." So a drag never pins or unpins: a pinned card moves only among the pins, an unpinned card
  only among the unpinned ones (Up next and Later are one run of them).
- D5 (Ask 6): a click on a card opens the made post's panel when the card has a made post, and the idea panel when it
  does not. No link back to the idea details from the post panel. Tommy: "when a post is made, then it should be
  skipped, and you should be taken straight to the made post page little side menu. When it's not, we can keep that
  menu there" and "You just click on the card, same way you get to the idea details."
- D6 (Ask 7): while a post regenerates, the post panel shows a bar ("Regenerating · this post is unavailable until the
  new version is ready", time so far, the type's usual regenerate time from past runs) and its pool card a
  "Regenerating" badge; when done, a short "Regenerated" note and the new version. Its approve / publish / regenerate are
  locked and it never posts mid-regenerate; it can still be dragged and pinned ("yes but you can drag or pin it"). Cost
  stays on the confirm only.
- D7: made cards dragged set their posting order (dropped first in Up next takes the next open slot). Flow approved.
- D8 (Ask 2): "a click anywhere should open it as well, a click and hold anywhere should enable a drag": the whole card,
  buttons and made mark included; a quick click does what it did; only text fields and a card being made never drag.
- D9 (Asks 3, 4): "Yes, all types": Up next is the first three cards of the list (pins first), made or not. A made card
  takes the slot it lands on (its booking follows the list order, as the evergreen binding does today); an unmade one
  gets made for it. This now holds for every type, news types included. Made posts with no idea row drag too.
- D10 (Ask 9): "We should just hold it to 4, not 3": every Field Notes post is exactly cover + 4 tips + Follow (6 slides);
  with fewer than 4 tips the post waits, it never goes out shorter.
- D11 (Ask 10): "It could be the intro photo, and that'll count as one": at most 2 people (face) photos per post, the
  cover's included; the other slides use working, scenery or event photos.
- D12 (Ask 8 + D9): "We need to follow the list so it matches the other types. No, do not keep oldest approval first":
  Wild Card slots follow the pool list order like every other type; its pool screen is the standard one (numbered
  list, Up next / Later, hold-to-drag, Pin/Archive), seed button kept.
- D13 (D9 follow-up): "ok keep it same day, move on": a drag moves news-type bookings (Carousels, Stories, Last Few
  Days, AI Events) only within their own day; evergreen types move across days.
- D14 (Stories flags): Tommy: "the checker is supposed to see that and retry or readjust the post so that that's no
  longer a thing ... it simply passed through too quickly, and the edits should have been made." This branch: Live
  posts a set like any made post (D1); a flag is the review loop's failure to fix, not a reason to hold. Making the
  Stories render review actually fix what it finds is not being done for now. Tommy, after reading the reasons:
  "Flag posts should probably still get posted ... fine print, hard to read ... That's usually easier to read for me
  than it is for you, so let's ignore that, and they should get posted regardless." No change to flags or failed images.
- D4: "lets build everything out and ship it together in isolation": one branch, all five, shipped together after Tommy
  approves. Not pushed until he says so.

## Inventory (what is there today)
- Stays: the hold-to-drag sensors (PoolQueue: press and hold anywhere but buttons already starts a drag), the
  server-side `place` key from neighbours, `reorder-pins`, the Pin button, evergreen top-of-pool binding.
- Goes: drop-to-pin (the pin zone shown while dragging, a drop above the pins pins); a pin dragged below the pins unpins.
- New: made cards (`fixed` today) can be dragged; a move for a made card (it is not an idea, so no move can name it now).
- To find before changing (diagnose first): why a card's grab area is small in practice; why a Later card can't reach Up
  next; why pins don't reorder by drag although `reorder-pins` exists.

## Open questions
See the latest reply.

## Build status
- B (Regenerate) done: signal per type from existing rows (no migration); bar + lock in PostPanel/PostView; badge via
  pool-rules; release guard `lib/publishing/regenerating.ts` keeps a due slot waiting (never posts mid-regenerate,
  never loses the slot). Not covered: Field Notes (no rebuild exists), AI Events badge (guard only). Open risk for
  review: in Live, a re-booked superseded version could post after the regenerate ends. Lead wired
  `readRegenerateProgress` into `progress.ts`; C folds the badge hooks into its files.
- C (one list + Wild Card + D6 hooks) done: post rows get a move id `<vertical>:made:<post id>` (no migration); pin
  zone gone; drags stay in their run (pins / unpinned); Up next = first 3 cards made or not (posted skipped); bookings
  follow the list for every type; Wild Card fills in list order. Open: news types (Carousels, Stories, LFD, AI Events)
  swap only within a day (D13, Tommy agreed). Lead to remove unused `.pl-pinzone`/`.rh-pinzone` CSS.
- D (Field Notes) done: TIPS_PER_POST = 4, POST_SLIDES = 6 (types.ts); MAX_FACE_PHOTOS = 2 with one rule `faceRoom`
  (photos/pool.ts) used by the picker, swaps and the pre-spend check; Writer prompt says "exactly 4 tips" and the
  second count rule was removed; capability + look notes updated. Behaviour change: a fact-check drop no longer ships
  a 3-tip post; one refill round, else the post waits. Lead updated the revisions kit (4 tips, 2-face soft rule).
