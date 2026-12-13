# Idea swap: replace a post's story or idea from Revisions

Design, 2026-12-07. Agreed with Tommy in conversation and approved as written (Tommy, 12-07); this records it so a builder can plan from it.

## Why

On 12-07 Tommy asked a Morning Download revision to "pick a new story" for one frame. It was refused: revisions can
change a photo, wording, color, layout or motion, never the idea itself. The only way to get a different idea today
is per type and roundabout (archive the post, open the type's page, click Make it on another idea, wait, approve,
place it), and most Regenerate buttons remake the SAME idea. Tommy's rule: swapping the idea is "just a part of"
revising, for every content type, whether he names the new idea or says "just pick another one".

## Goals

- In the one revision box, on any content type, a person can ask for a different idea:
  - **"Pick another one"**: the system takes the best idea the build passed over.
  - **"Make it about X"**: X is a topic, a headline or a pasted link.
- **Slide posts** (several items per post): the swap replaces ONE slide's item; every other slide is untouched.
- **One-idea posts** (the post is one idea): the swap makes a new post with the new idea for the same slot.
- **A button on one-idea posts**, "New idea", is a shortcut into the same revision: an optional line for a topic or
  link, empty meaning "pick another one". It files exactly the request the box would.
- Same guarantees as every revision: one history, per-part Undo, the spend check before money is spent, nothing
  deleted.

## Non-goals

- No new pools, ranking or idea-generation logic. A swap draws from what each type's build already has.
- No change to how nightly builds pick ideas, beyond respecting the retired idea (below).
- No autonomous swaps. A swap runs only when a person asks for it.

## Anti-goals (a failure even if it works)

- A slide swap that changes any other slide, or loses earlier edits or approvals on the post.
- A one-idea swap that leaves the slot empty while the new post is still being made.
- A big render (Explainer, AI Drama) that starts without the person seeing the price first.
- The swapped-out idea coming straight back in tomorrow's build.
- A second system next to Revisions, with its own button history or undo.

## Approaches considered

- **A. A new revision change kind, `idea`, plus a "New idea" button that files it (chosen).** One engine, one box,
  one Undo, one spend check. Each type gets its own swap step, so it is the most code. Tommy: "have it as a
  functionality in the revision section, while having it as a button for the one-story posts".
- **B. A separate Replace action, with the box pointing at it.** Simpler inside, but a second system; Tommy wants it
  to be part of revisions.
- **C. Every swap remakes the whole post (Regenerate with an idea).** Least code, but on a slide post it throws away
  the slides the person kept, which defeats the point.

## How it works

### The change kind

- Add `idea` to `FixKind` (`lib/revisions/types.ts`). `fix_kind` has no DB check, so no migration for the kind.
  A new error category (for example `wrong_idea`) does need the `error_category` check widened
  (`db/revisions_schema.sql`, `ERROR_CATEGORIES` in `types.ts`).
- Args: `{ topic?: string; url?: string }`. Both empty means "pick another one".
- The editor (`lib/revisions/editor.ts`) learns the kind through each type's `fixKinds` and an `argsGuide.idea`
  line, the same way the other kinds slot in. It stays one cached system prompt per type.
- One-idea posts need a whole-post part (for example `{ kind: 'post', key: 'post' }`), since no type lists one today.

### Slide posts: swap one item in place

Applies to Morning Download (one story frame), Last Few Days (one story slide), AI Events (one event slide), Field
Notes (one tip slide) and Real or AI? (one round).

1. Pick the replacement:
   - "pick another": the type's passed-over list (below), skipping anything already in the post, retired or used;
   - named: the type's existing add-an-idea path (link read, no model) creates the item, then it is used directly.
2. Build that one item with the build's own steps (writer, fact check, photo or clip, band fit), not a re-run of
   the whole build.
3. Redraw the slide and everything derived from it: Morning Download's opener preview, the Last Few Days cover tile
   and caption, payload story keys and history keys.
4. One guarded write, as every description does today. The before state keeps the old item and files for Undo.
5. Retire the old item (`social_hub.idea_adjustments` archive or the type's used flag), mark the new one used.
   Undo reverses both.

### One-idea posts: make a new post for the same slot

Applies to Carousels, Text on Screen, Explainer Reels, AI Drama Reels and AI Trivia. (AI Trivia is a Stories set,
but its two frames are one question rendered as a video pair, so the set is one idea: the swap builds a new set for
the same slot. Builder's call.)

1. Pick the idea the same way (passed-over list, or the named one through the add-an-idea path).
2. Start that type's normal one-idea build for it:
   - Carousels: a pinned run (`requestRun` with the story id);
   - Text on Screen: `makeReelForItsDay`;
   - Explainers: `requestRender`;
   - AI Drama: `requestDramaJob`;
   - AI Trivia: a set built from the chosen question.
3. While it builds, the old post keeps its slot and its status, including approved or scheduled (Tommy, 12-07:
   the slot is never left empty). If the old post's slot time comes first, it posts as planned and the swap stops
   with a plain note ("it posted before the new idea was ready"); a new post that still finishes goes to the
   type's idea pool, unslotted, not thrown away. In practice this bites on the long video builds (Explainers,
   AI Drama, Text on Screen); slide swaps finish in minutes and never meet it. The revision row waits for the build instead of
   timing out: today's 2-hour stale guard (`STALE_RUNNING_MS`) is shorter than a long AI Drama render (up to about
   2h40), so a waiting state must not count as stuck.
4. When the new post is ready, it takes the old post's slot and goes to review (it is new, so it needs approval).
   The old post is archived, not deleted, and its idea retired.
5. Undo puts the old post back in the slot and archives the new one. The revision row records both item ids
   (before: old, after: new), so no schema change is needed for the link; both posts' Revise lists show the swap.
   Undo is allowed only while the new post is unpublished and has no later applied revisions of its own; otherwise
   it is refused with a plain note (undo those first). Approving or scheduling the new post does not block Undo; it
   goes back to review first, as today. (Claude's call.)
6. If the build fails, nothing moves: the old post stays, and the revision ends `failed` with a plain note.

### The "New idea" button

On one-idea posts, on the post panel next to Regenerate. Clicking it asks one optional line ("What should it be
about? Leave empty and I'll pick one") and files an `idea` revision on the whole-post part. The result shows in the
same Revise list as typed changes.

### Where "pick another one" draws from

| Type | Passed-over list | Named idea path |
|---|---|---|
| Morning Download | `stories.candidates` for the set, `chosen = false` | `seedIdea` |
| Last Few Days | the run's lane heads and lineup order | `addLfdSeed` |
| AI Events | the city's ranked pool picks after excluding the old event | an event already in `networking.events` |
| Field Notes | `field_notes.tips` best-30 pool | seeded tip |
| Real or AI? | open `stories.pool` rows of the same truth (keeps the 50/50) | none: picks only |
| Carousels | the run shortlist (`CAROUSEL_IDEAS_SQL`) | `addCarouselSeed` |
| Text on Screen | the day's scored slate | `addReelSeed` |
| Explainers | open `explainers.topics` | manual topic (title plus link) |
| AI Drama | `nextForProduction` over the pitch pool | none yet (see open questions) |
| AI Trivia | open `trivia:` rows in `stories.pool` | none: picks only |

### Spend

Each type gets an approved `idea` cap in `lib/revisions/caps.ts` (Tommy approves the numbers; nothing is invented
in code). A swap expected to exceed its cap pauses at `paused_at_cap` and shows the amount, exactly as revisions do
now, so a big render never starts unseen. The person allows it with the existing continue-with-override.

### Also in scope: story numbering

The editor reads "story 2" as the second story frame. Morning Download parts today are keyed by frame number (the
opener is frame 1), while each story frame shows its own number ("02 / 03"). Each story frame's part text should say
its on-screen number so "story 2", "the second story" and "02/03" all land on the right frame.

## Constraints

- No live Claude or `web_search` calls in tests; stub the build steps (CLAUDE.md Rule 1).
- Prompt caching on any new or changed `messages.create`.
- Revisions run in the social worker and the explainers worker: deploy both VMs in the same session as the change,
  outside 11:30 PM to 4 AM.
- Nothing is deleted from storage; every write is one guarded statement while the post is in preview or review.
  For slide swaps, approved or scheduled posts go back to review first (existing `unschedule`). One-idea swaps do
  not unschedule the old post (see above). Posts already published are locked.

### A named idea with no link

"Make it about X" where X is a topic or headline, not a link (Tommy, 12-07):

1. Look for X among the ideas the type already has (its pool, shortlist or candidates), by headline match. No model
   call, nothing spent.
2. If one matches, use it.
3. If none matches, the revision goes to `asking` with: "I couldn't find that in the pool. Paste a link and I'll use
   it." The person's link then goes through the type's add-an-idea path.
4. Never research X on the web: no paid lookup for an unmatched topic.

Types whose seeds refuse links today (Real or AI?, AI Trivia, AI Drama for now) take picks and pool matches only;
an unmatched name ends `blocked` with a plain note.

## Rollout

Ship by type, each one usable on its own:

1. The `idea` kind, the editor support, the numbering fix and the button shell.
2. Slide posts that already take revisions: Morning Download, Last Few Days, AI Events.
3. One-idea posts that already take revisions: Carousels, Text on Screen, Explainers.
4. Types registered for revisions but refusing almost everything today: Real or AI? and AI Trivia (registered in
   `lib/revisions/registry.ts`, every frame fix refused in `stories.ts`) and AI Drama (caption wording only). `idea`
   becomes the kind they do take. Then Field Notes, which has no revision description at all and needs one first.

## Left to the builder

- Exact part keys, state shapes and function boundaries per type.
- How the waiting state for long builds is modelled (a new status or a flag on `running`).
- The button's exact placement and wording within the post panel's existing controls.

## Open questions (for Tommy)

- The `idea` cap per type.
- AI Drama named ideas: pitches are researched by a web-search model, so "make it about X" would cost a pitch run.
  Picks and pool matches only for now (follows from the no-paid-lookup rule above).
