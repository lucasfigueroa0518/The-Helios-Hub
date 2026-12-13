# Revisions that do anything (Bald-Eagle-Iteration, started 2026-12-10)

Living plan. Decisions are added as Tommy makes them, with his words quoted. Nothing is built until the flow is approved.

## Tommy's brief (his words)
- "broaden the range of capability that this revisions tool can cover"
- "a Claude call that is kind of connected to that specific content type. It understands how it works, understands the code that it took to make it."
- "Here's your revision, no matter what it is, and almost reads it as a prompt to change that code of that content type."
- "It doesn't just change a color or change a photo or change a headline. It does whatever your revision is."
- "not as a chatbot feature, but it should just read it, ingest it, understand it, and do it."
- "If it needs a follow-up question … it should be specific and surgical"
- "most of these revisions will be borderline obvious"
- Goal: avoid "we can't actually do that specific revision. We can only do X, Y, and Z."

## How it works today (map, in the order the work flows)
1. **Box.** A person types into the post's revise box.
2. **Editor** (`lib/revisions/editor.ts`, one Sonnet call). It reads a thin view of the post: per part, only text, photo url, color, layout. It must sort every request into one of five fix kinds (`photo | wording | color | layout | motion`, `lib/revisions/types.ts`), limited to the subset the type offers. Anything outside goes to "skipped" with a reason. At most 12 changes.
3. **Per-type revise paths** (`lib/revisions/descriptions/*.ts`). Each type hand-codes one branch per fix kind: rewrite text (with fact-check), find a new photo, set a color, set a layout or crop, re-render.
4. **Caps** (`lib/revisions/caps.ts`). A cap and ceiling per type per fix kind; no cap = refused.
5. **Checks and render.** Fact rules, the photo finder's rules and the renderer run inside each branch.
6. **Undo and log.** A before/after per part for undo; each change is labelled with an error category for the trends view.

**Where "we can only do X, Y and Z" comes from:** step 2 (the five-kind menu and the skip list), step 3 (only those branches exist), step 4 (a kind with no cap is refused), and the editor only ever sees four fields of the post, not how the post was made.

## Decisions
- **D1 (2026-12-10): it changes the post's full recipe.** Tommy: "1 a". Every field the generator produced for this post, slide count and order, style settings, voiceover, and re-running any stage of the post's own pipeline. Shared code: open, see D-pending on Q2. Tommy: "I'm really trying to look for zero limitations here."
- **D2: no money limit; show the cost.** Tommy: "rather than there being an actual limit, it should just present how much it's going to cost for the edit." Per-kind caps and ceilings go.
- **D3: guardrails that stay.** Fact-checking news facts ("should definitely stay"), undo ("can stay"), nothing publishes without approval ("can stay").
- **D5: post-to-post only.** Two levels: (1) change the post's recipe, (2) a custom design for one slide or scene when the template has no setting for it. No shared-code or template changes. Tommy: "I don't think that's necessary … I think this is more for post to post."
- **D6: custom designs follow the design system.** Tommy: "whatever is generated is new, but also informed and uniform with the rest of the post and the rest of the content on the entire hub." The editor reads the type's design system (and the hub's) before it designs anything new.
- **D7: cost shown; OK needed only above a threshold.** Tommy: "$0.85 or $1, that's fine … a $5.50 kind of edit … should probably be okayed first." Threshold value: open (Q1 below).
- **D8: video types are built at the same time as still slides.** Tommy: "If we're just going to build it right after, why not just build it now?"
- **D9: ask-first line is $2.** Tommy: "I'm fine with $2." At or under $2 it runs and shows the cost; over $2 it waits for an OK.
- **D10: unclear bits don't block clear ones.** Every clear change runs at once; one surgical question (names the slide and the two choices) for the unclear bit only. Tommy: "I agree."
- **D11: it checks its own work.** It looks at the rendered result, compares it with the request, and fixes once if it missed. Tommy: "Yes."
- **D12: map every possible change as a MECE tree.** Tommy: "tack this with an MEC kind of mindset … map out all the changes that will be able to be done." Confirmed: "the Misi is only for building and testing." Make it "super expansive", e.g. "a music change at a certain point in the video". Tree: `MECE.md` (WHAT × WHERE × HOW, so moments in time are covered without listing every one).
- **D13: Instagram caption and hashtags are revisable from the same box.** Tommy: "we'll throw the Instagram caption edits in there too."
- **D14: ground the tree in each type's real recipe** (read-only code survey, approved: "Yes, that would be great"). Tree looks good so far.
- **D15: no "what can I change?" answers in the box.** Tommy: "I go with your recommendation."
- **Open (Lucas, via Tommy):** "before, we had code paths for exact revisions, which kept us a little bit contained. I just want to overexpand those code paths to completely explode our range of changes … I think that'll run quickly, work better, work efficiently, and work effectively." Mindset discussion in the latest reply.
- **Survey done (2026-12-10).** `survey-*.md`; tree is draft 3 with a per-type matrix. Findings for the next decisions:
  - Most "can't do" today is missing wiring, not a real limit: captions, cover choice, add/remove/reorder, stat and quote fields, crop, voiceover, music and sfx all exist in each type's data but no revision path reaches them.
  - Field Notes has no revisions at all; Trivia and Real or AI? are refused; AI Drama is caption-only.
  - Real outside limits: Instagram attaches the text on screen song (choice + volume only, always from its start); Stories have no Instagram caption.
  - House rules that will collide with "do anything": no hashtags on carousels, quotes and numbers only from the source, fixed copy on some slides, 3 trivia options, 50/50 Real or AI, only `cut` transitions in Explainers, photo reuse ledger.
  - Video scene edits need the job's working files: AI Drama deletes them 1 day after finishing; Explainers keeps them 7 days or until published.
- **D16: the edit wins over house rules, on that one post.** Tommy: "Edits should win." The review screen notes which rule was set aside. Never bends: fact-checking, quotes and numbers only from the source, Real or AI? 50/50.
- **D17: video working files kept 7 days.** Tommy: "Let's keep them for 7 days." AI Drama moves from 1 day to 7 (Explainers already keeps 7 or until published).
- **Open (Lucas, via Tommy): "think about it like an MCP … these hundreds of coding paths while also being dynamic."** Proposed reading: each content type exposes a set of named tools (many specific coded tools, one per tree leaf where it pays, plus a few general fallback tools); the editor picks and chains them per request.
- **D18: build tool sets, not per-revision paths; the tool set is MECE.** Lucas (voice note via Tommy): "A coding path doesn't have to be a path to one specific revision. A coding path can be a tool set … the tool set should be MECE in the sense they should cover any revision we would ever wanna do." Draft: `TOOLS.md` (five families: look, change what exists, make new, check, talk to the person).
- **D19: toolset accepted; coverage checked.** Tommy: "yes to both, run the coverage check". `COVERAGE.md`: every tree leaf has a tool chain; two outside limits (text on screen music timing, Stories captions); gaps G1–G7 listed there.
- **D20: the box takes photos and links** (gap G1). Tommy: "yes to all three".
- **D21: AI Drama and text on screen get a cover choice** (gap G7).
- **Gaps → build items:** G1 box attachments + `find` takes a given link; G2 hand-set caption lock; G3 `render` runs each type's downstream steps; G4 single-post rebuild for Field Notes, Trivia, Real or AI?, AI Drama; G5 AI Drama file retention 1 → 7 days; G6 custom text plate as `design` for text on screen; G7 cover choice for Drama and text on screen. All go into the contract and build plan after the flow is approved.
- **D22: flow approved.** Tommy: "I approve this flow." (`FLOW.md`). Next stage: contract, then build.
- **D23: the review screen shows before and after side by side,** for slide posts and videos. Tommy: "let's just do side by side. You're right."
- **Contract drafted (2026-12-10):** `CONTRACT.md`: tool names and arguments, the kit interface each type plugs in, engine-enforced rules, schema changes, G1–G7 as build items, owners and pass/fail checks. Waiting on Tommy's review before any build.
- **D24 (2026-12-10): one content-type-wide toolbox, not a tool set per type.** Tommy: "these tool sets should be content-type-wide. It shouldn't be a specific set of tools for each content type, but rather one larger set of tools that each content type can tap into, including new content types that we have not quite wired in yet." Trigger: Lucas is adding Wildcard ("basically just a unique post") and it must plug in easily. Proposed: each tool has one shared implementation over a common post model; a type plugs in with a small adapter (read/save/render) plus optional engines it already has (its writer, finder, voice); a type without them uses the shared general engines. Decided: Tommy said "yes, go ahead in that order" (finish the current build to green, extract the shared toolbox one tool at a time from the ten kits, prove it with a test type shaped like Wildcard). No plug-in guide for Lucas (Tommy: "we don't need the plugin guide for Lucas, I don't think"). Wildcard is a full content type with its own how-it's-made know-how (Tommy: "it takes trendy Instagram posts and revisualizes them to look like a Helios post: more branded, more our message"), so it plugs in like any other type: adapter + its own engines where it has them (its re-visualizing step that turns a source post into a Helios post), shared ones where it doesn't. Its source is the original Instagram post, which is what its facts and quotes are checked against.
- **D25 (2026-12-10): how the toolbox is built (my rulings, under D24).** Contract: TOOLBOX.md. (1) Tools work on `ctx.post` and mirror each save back (the video family's model); the save re-reads for its guard. (2) Step by step = one family of kits at a time with tests green after each, not one tool across all ten at once. (3) Engines (a type's own or the shared fallback) return patches that go through `set`'s validation: one gate. (4) Element ids and path grammar stay per type (undo history depends on them). (5) Costs stay per type. If any is wrong, the cost is rework inside lib/revisions/toolbox only; the kits' behaviour is pinned by their tests.
- **D4: what goes.** The five-kind menu, the spend limits per kind, the skip list ("you're right, those can go").

## Open questions
See the latest reply.
