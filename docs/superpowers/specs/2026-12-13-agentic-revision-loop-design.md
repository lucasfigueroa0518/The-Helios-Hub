# Agentic revision loop: design

Date: 2026-12-13. Owner: Tommy. Builds on `planning/Social Hub/2026-12-10-revisions-do-anything/` (CONTRACT.md, TOOLS.md) and the live test findings in `docs/revisions-audit-2026-12-13.md`.

## Why

In live testing on 2026-12-13, revisions said "done" when the post had not changed (audit group B): custom-design slides redrew unchanged, about 20 fields the renderer never draws were edited, "rewrite the hashtags" also overwrote the caption, and reports claimed changes whose tool calls failed. The person can't trust "done".

The agent (`lib/revisions/agent.ts`) already reads, changes, renders and runs `look`. Today's check can't catch these failures because:

- `look` sees only the new render, never the post before. It can't tell a changed headline from an unchanged one, and it never sees collateral damage.
- It judges against the agent's own `against` text, so the agent partly grades itself.
- After one missed `look` the agent gets one more round, then reports "Partly done".
- When the narrow tools can't make a change, nothing else is tried.

The goal: **every revision a person asks for gets made, and "done" is said only when an independent check has confirmed it.**

## Goals

1. A separate checker compares the post **before and after** against the person's words. It answers two questions: was what was asked for changed, and was anything not asked for changed?
2. The agent keeps trying until the checker passes. There is no retry count.
3. Every element of **every** type can be changed by **editing its HTML directly** (Tommy, 2026-12-13: all types). The agent uses that route whenever it is the faster way to the result.
4. A new photo the agent needs comes from the photo bank, then a targeted search (Tommy, 2026-12-13).
5. The loop never ends without the change made: it just tries again. Its only outcomes are Done, the money pause, or the fact check's refusal (Tommy, 2026-12-13). A change that needed a fallback route is recorded so a developer can build a proper tool for it.

## Non-goals

- The system never writes or deploys its own code. Gaps are fixed by a person or a Claude Code session, with tests, through the normal review.
- No new review-screen UI in this build. The box's existing states carry the result: "Done", the paid-step OK pause, and the agent's question (`asking`). The money pause also shows what was tried and what the checker still sees. "Partly done" and "Still not as you asked" are no longer reachable from this loop. Any new UI needs Lucas's yes; Tommy approves for Lucas.
- No change to how posts are first generated.

## Anti-goals (a failure even if it technically works)

- "Done" on a post that didn't change, or that changed something not asked for.
- A loop that spends without bound. The money line moves to $2.50 ($7 for Explainers and Drama), and every retry past it needs your OK.
- An HTML edit that a later revision or redraw silently wipes out (today's B2 bug in reverse).
- HTML edits that skip the fact check or the type's design rules.
- Requests that would make a post false. The fact check still refuses these, and the loop does not try to get around it (Tommy: this kind of request is rare and the refusal is acceptable).

## Constraints

- CLAUDE.md Rule 1: automated tests never call the live model. The checker and the HTML route are tested with canned responses. Real behaviour is checked only by a person sending a revision from the hub.
- **No prompt caching on revision calls** (Tommy, 2026-12-13: revisions are quick runs, not overnight runs). This covers the agent and the checker.
  - The build removes the existing cache markers in `lib/revisions/agent.ts`: `cachedSystemText` at :207 and :607, and `withConversationCache` at :1083.
  - It also adds a one-line exception for revisions to the prompt-caching rule in CLAUDE.md and to `docs/prompt-caching.md`, so later work doesn't put caching back as a "defect fix".
- Worker sync: the agent runs on `helios-social-worker` (Explainers on its own worker). Any change here ships with `./scripts/gcp/deploy-social-worker.sh` and the Explainers worker's redeploy in the same session.
- Capability notes: changing what a revision tool can make means updating that type's `capability.ts` note in the same change.
- Explainers and Drama keep their working folder (the scene HTML) for `FINISHED_KEEP_DAYS = 7` after delivery. After that, scene-level edits, including HTML edits, can't run. This build doesn't change that.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **Extend the existing agent.** Replace `look` with a before/after checker that the engine runs itself, lift the one-retry rule, add an `edit_html` tool to each kit, and make HTML the master copy of an element once it has been hand-edited. | Reuses snapshots, metering, the $2 OK, Undo and every kit tool. The agent keeps its context between attempts. The changes are in `agent.ts` plus each kit. |
| B | An outer loop around the agent: run a whole agent message, check it, and start a fresh agent message with the misses as feedback. | Clean separation, but each attempt re-reads the post and re-pays its context. Undo and the OK box would have to span several messages. |
| C | Drop the kits and have one agent edit only HTML for every type. | Simplest model, but it loses field sync, real-cost pricing, voice and music tools and fact-check targeting. A rewrite of work that mostly works. |

Tommy handed over the how; A was picked because it keeps what already works and fixes the parts that failed.

## Design

### 1. The loop

1. **Read.** The agent reads the request, the post (fields and, where it has one, each element's HTML), attachments and earlier messages. This is as today.
2. **Change.** The agent picks the fastest route that works: a narrow tool (`set`, `write`, `find`…) or `edit_html` on the element. The system prompt drops "use the narrowest tool" and says to pick the fastest route to what the person asked for. One field change through `set` is still usually the fastest.
3. **Render and type checks.** These run as today.
4. **Check.** The engine runs the checker (section 2). The agent can't skip it, and it can't call `report` until the checker has run on the latest render.
5. **Repeat.** On a miss, the checker's misses go back to the agent as the tool result with "try a different way". There is no retry count.
6. **Escalation.** Each time the same miss comes back, the agent moves up a ladder of routes for that element, without repeating the one that missed. *(My call.)*
   1. A narrow tool: a field, a rewrite, a picture.
   2. `edit_html` on the element's current HTML.
   3. Redraw the element from scratch: new HTML from a brief, not an edit of the current one.
   4. Widen the change: a new picture or asset, a swapped item, or changes to the neighbouring elements the miss depends on.
   
   After the top rung, it goes round the ladder again, with each brief built from the checker's misses so far.
   
   **Failures are misses too.** A failed render, a tool error or a missing working folder is returned as a miss, and the agent fixes the cause. For example, it rebuilds an Explainer or Drama folder from the stored recipe, or works around the failing step. None of these ends the message.
7. **The message ends or pauses** only when one of these happens:
   - **Pass.** The checker confirms everything asked for is done, with no collateral changes. The agent reports. The box says Done.
   - **Money (a fail-safe; a normal revision should never reach it).** The line is per message, and it replaces the $2 `OK_LINE_USD` for agent messages (Tommy, 2026-12-13):
     - **$7** for Explainers and Drama reels, where one scene rebuild costs about $3 to $13.
     - **$2.50** for every other type.
     
     How the line works:
     - Below the line, the loop runs and retries on its own.
     - Before any step that would take the message past the line, it pauses for your OK.
     - Once the message has spent the line, **every retry** pauses first and asks for your OK. The pause shows that retry's price, what was tried and what the checker still sees. An OK covers that one retry only.
     - The box's existing paid-step OK pause carries this, so no new UI is needed.
   - **Fact check refuses.** As today.
8. **It just tries again.** There's no give-up rule and no going-in-circles pause (Tommy, 2026-12-13). The 60-call cap is removed. Every attempt costs money (the agent's turns, the checker, any paid step), and all of it is metered on the message, so a loop that keeps missing reaches the line ($2.50, or $7 for Explainers and Drama), and from then on each retry waits for your OK. That is the only bound.

### 2. The checker (replaces `look`)

- A separate model call with its own instruction. It never sees the agent's conversation.
- **Input:**
  - the person's message and attachments
  - the images before (from the message's snapshot)
  - the images after (from the latest render), for every touched element, not capped at 8 (fixes B8)
  - the field and HTML diff the engine computed between the snapshot and now, as plain text
- **Output:** `{ done: [...], misses: [...], unasked: [...] }`
  - `done`: each part of the request that it sees made
  - `misses`: each part not made
  - `unasked`: each visible or field change nobody asked for
  - It passes only when `misses` and `unasked` are both empty.
- **Expected follow-on changes aren't "unasked".** Some tools change other parts of the post by design: a Wild Card frame's new words rewrite its caption, and a new voice line re-times an Explainer. A kit's `ToolResult` gains `follows: { element, what, why }[]`, which lists the changes it made on purpose as a consequence. The checker gets them as expected and doesn't count them. Anything else that changed is `unasked`. This is what stops the "hashtags also overwrote the caption" bug (B1): the Text on Screen hashtag tool must not declare the caption, so the caption change shows up. *(My call.)*
- **Before images:** the engine takes these from the post's stored files when it takes the snapshot: images as they are, and frames from stored videos via ffmpeg at the touched scenes' times. They never come from a paid render. *(My call.)*
- **Video:** frames are sampled at the touched scenes' times (a contact sheet for each touched scene). Sound changes can't be seen, so for voice, music and mix changes the checker judges from the diff (the line's new text, the new track id, the new level) and the tool result.
- **Truthful reports (B9):** `report` may only list changes the checker put in `done`. The engine drops anything else into `notDone`.
- The agent's `against` argument is removed. The checker judges from the person's words.

### 3. Editing HTML directly

- **New shared tool `edit_html { target: Target; html?: string; brief?: string }`.** The agent either sends the element's new HTML itself, or a brief, in which case the kit's existing design writer edits the current HTML. The kit provides:
  - `htmlOf(element)`: the element's current HTML. For a template element, this is the HTML the template draws today, with media as placeholders (`{{photo}}`, `{{poster}}`).
  - storing the result in that type's own custom-design store, which differs by kit:
    - `custom_html` in Field Notes and AI Events
    - `CUSTOM_DESIGN_KEY` in carousels and Last Few Days
    - the frame HTML in Wild Card
    - the recipe and the scene composition file in the working folder for Explainers and Drama
  
  Each kit adapts this; the tool's shape is the same everywhere.
- **Where it applies: every type.**
  - **Already HTML:** carousels, AI Events, Field Notes, Last Few Days and Wild Card slides and frames, and Explainer and Drama scenes. These need only the `edit_html` adapter.
  - **Need an HTML path built in this build:**
    - **Morning Download (the `stories` kit) and Real or AI.** Today their series renderer (React) draws each frame. `htmlOf` returns the frame's rendered markup, with media as placeholders. A hand-edited frame is drawn from its stored HTML by the browser, in place of the series renderer. A band-clip frame keeps its clip under the HTML, which is composed over it with ffmpeg the way the frame MP4 composer does today.
    - **AI Trivia.** Its frames are video clips, so the drawn parts (the question, options, labels and layout) become an HTML layer over the clip, composed with ffmpeg. The clip itself stays a clip.
    - **Text on Screen.** The words plate becomes HTML, drawn by the browser as a transparent PNG and laid over the clean clip with ffmpeg in place of the Python text engine's plate. The hook stamp and its sound keep their current timing.
  - The video under Trivia, Text on Screen and band-clip frames isn't HTML. Changing the clip itself stays with the type's clip tools (`generate`, `swap_item`, trims).
- **Hand-edited elements: the HTML is the master copy.** `edit_html` sets an explicit `hand_edited` mark on the element. Having HTML isn't enough to count: Wild Card's composer-written frames stay field-driven until `edit_html` touches them. `set` on the custom-design field itself (clearing it, for example) still works, and clearing it also clears the mark. *(My call.)* Once an element is marked:
  - `set`, `write` and `design` on its look or words are refused with "this element is hand-edited: change it with edit_html". This fixes B2, where they "succeed" and draw nothing.
  - Media placeholders still work, so `find` and `generate` still replace its picture.
  - Redraws use its HTML and never the template.
  - Fields that feed things outside the picture (caption, hashtags, alt text, the event a rank slide points to) stay fields, keep their own tools, and are never part of the HTML.
- **Rendering a hand-edited video scene.**
  - The scene's own code is mounted, and the reel is rendered again.
  - It skips the frame worker (the paid rebuild that writes a scene from a brief), which would overwrite the edit.
  - There is no single-scene render, so the whole reel renders. That is compute only, with no model call.
  - For Explainers and Drama, the "HTML" is the scene module (SVG drawn by `draw(t)`) that the composition mounts.
- **Rules still apply to HTML edits:**
  - **Fact check:** visible text before and after is pulled from the HTML (`htmlText`). Any text that changed goes through the type's fact check. This fixes audit D for custom-design text.
  - **Design rules:** the type's design-problem checks (`designProblems`, the brand palette and fonts, placeholders still present) run in `type_checks`. The type's look note applies.
- **Undo** restores the snapshot, which already holds the recipe, including `custom_html`, and the files.

### 4. Pictures

When an element needs a new photo, `find` searches in this order, for every type (Tommy, 2026-12-13):

1. the shared photo bank
2. a targeted search, written from the request and the element's context, of the free real-photo sources the types already use (Commons, NASA where it fits)

There are no other routes:
- Type pools aren't searched.
- A photo is never swapped for a made image. A made image comes only from asking for one (below).
- A photo the person attached or linked is used as given.

Type rules still decide what fits:
- Field Notes: real photos only.
- Real or AI: a "real" round gets a real photo and an "AI" round a made one (Tommy, 2026-12-13).
- Drama: made pictures are drawn, never photoreal.

Paid steps are priced in `cost` as today.

**Made (AI) images on request.** A person can ask for a new made image outright, for example "make a new AI cover" or "regenerate the Wild Card picture as a sunset". The agent then goes straight to `generate` with a brief written from the request and the post's context. This doesn't go through the chain above. The types that already make images use their own maker:
- Last Few Days AI cover (`cover/mode = ai_image`)
- Wild Card frame pictures
- Real or AI "AI" rounds
- Drama's drawn pictures
- Text on Screen and Trivia stills

In the loop:
- The checker judges the new image against what was asked (subject, mood, composition), from the before and after images.
- On a miss, the agent regenerates with a brief that names what missed. Each image is a paid step, inside the OK'd amount.
- On a hand-edited element, the new image fills its placeholder (`{{photo}}`), so the HTML stays as it is.

A type with no maker gets its image from the shared image maker, sized and styled to the type's look note. It never quietly gets a photo instead.

### 5. Gaps

Gaps are a to-do list for developers; they are never a way to end a message. A gap row is written when a change could only be made by a fallback route (rungs 2 to 4 of the ladder), or when it took more than three attempts. The engine writes a `kind = 'gap'` row on the revision log. This needs a migration: `revisions.requests` allows only `kind IS NULL OR kind IN ('message','change')` (`db/revisions_schema.sql:68`). The row records:
- the post type and element
- the person's words
- the routes tried, and the checker's last misses

The worker log also notes when an HTML edit was needed, so narrow tools can be added where people keep needing the fallback. There's no UI in this build. Listing gaps is a query over the revision log.

## What's left to the builder

- The exact checker instruction text and JSON parsing, following the `look` pattern (`LOOK_INSTRUCTION`, `parseLook`).
- How each kit produces `htmlOf` for its template elements (most already render HTML in a browser before the screenshot).
- The exact definition of "the same miss" for the ladder (normalised text match is enough).
- Rebuilding a working folder from the stored recipe when it is gone, if a type can (Explainers and Drama keep it 7 days).
- The model: the agent's model (`EDITOR_MODEL`, Sonnet 5.5) for the checker unless the builder finds a reason not to.
- Pricing the checker in `cost` (about $0.03–0.05 per call, like `look`).
- Updating CONTRACT.md §5 (finish rules), TOOLS.md (`edit_html`, checker), the shared system prompt, and each kit's `capability.ts` note.

## Testing

Offline only, with canned model replies:
- A tool declares a follow-on change: it isn't counted as unasked; an undeclared one is.
- A fake kit where `set` reports success but the render is unchanged: the checker misses, the agent switches to `edit_html`, and the checker passes.
- A collateral change: `unasked` blocks the pass.
- Escalation: the same miss moves up the ladder and never repeats the route that missed. A failed render comes back as a miss, never as an end.
- Retries never stop on their own. Under the type's line ($2.50, or $7 for Explainers and Drama) they run without asking. Past it, each retry pauses, and one OK runs exactly one more retry.
- There's no path that ends a message without Done, other than the fact check's refusal.
- A first step quoted above the type's line pauses before it spends anything. An Explainer is checked at $7, and a carousel at $2.50.
- A hand-edited element: `set` on its words is refused, `find` replaces its picture, and Undo restores the template.
- Text changed through HTML goes through the fact check.

Real behaviour is checked by a person sending revisions from the hub.
