# Visual audit, 4 lab renders (2026-12-01)

Lucas: "go through them FRAME BY FRAME ... find every single little visual error and fix them systematically so that they
can't happen again. Build robust infrastructure that elevates the visual consistency and reliability of these videos so the
output of a render is always visually sound."

Per-reel findings (table, file:line evidence, class fixes): `inference.md`, `knowledge-cutoff.md`, `hallucination.md`,
`context-window.md`. Stills and contact sheets live in the session scratchpad (audit/<reel>/).

## Count

| Reel | Errors | Glaring | Noticeable | Subtle | Seen by the pipeline | Fixed by it |
|---|---|---|---|---|---|---|
| inference | 31 | 6 | 14 | 11 | 17 | 0 |
| knowledge cutoff | 30 | 2 | 24 | 4 | 20 | 0 |
| hallucination | 24 | 2 | 15 | 7 | 7 | 0 |
| context window | 26 | 2 | 11 | 13 | 9 | 0 |
| **Total** | **111** | **12** | **64** | **35** | **53** | **0** |

The kit's code checks (try.mjs, bounds.mjs) caught none of the 111 when re-run offline.

## Root causes across all four reels

| # | Class | Errors (approx.) | What goes wrong |
|---|---|---|---|
| 1 | **Shots are not cameras** | ~25 | Each shot redraws the scene: objects change size, side, look or count between shots; a `picture:` tag skips the jump-cut check and the kit dissolves two different pictures (double exposures); declared carries are exempted, never verified; flat frames draw the kit's generic item instead of the world's. |
| 2 | **Relationships are not bound** | ~22 | Labels, marks, badges, device content and connectors sit at raw coordinates: labels float far from (or before) their object, marks land on the wrong thing, answers sit beside the phone instead of on its screen, props float when a critter lets go, chips straddle rims, connectors cross text. |
| 3 | **Code checks are blind** | ~20 | bounds.mjs ignores `data-prop`; edge checks judge only the subject and a critter's face; a critter's box excludes arms and held props; screen-space panels and glows are invisible; the caption-band check sees only text; `fit:false` switches off size and containment; the prompt's 25–50% fill is 0.6–3% in code. |
| 4 | **Screen overlays laid over 3D scenes** | ~10 | Panels, glows and pasted objects cover the shot's own subject or a face; a giant phone stands on the diner floor; the hidden scene bleeds through after a cut. No side-by-side primitive exists. |
| 5 | **Placeholder bars where the words matter** | ~9 | Builders choose `detail: 'bars'` on exactly the shots whose content the voice names (titles, the "I don't eat meat" message, quotes), and use it to slip past the caption-band check. |
| 6 | **Code-owned layers ignore frame cuts** | ~9 | Captions hold past the cut onto the next frame or the close logo; the hand-off card crosses the caption band; the caption scrim is chosen from the declared ground, so it goes white over dark rooms; haze fades across cuts. |
| 7 | **World design choices** | ~9 | The cutoff line drawn through the laptop screen; size cheats stacking to 2.5×; a hero drawn from the back; the named beat the smallest thing in a wide shot. |
| 8 | **Kit bugs** | ~4 | `url(${ref()})` becomes `url(url(#…))` so a clip is off; body rim light ignores tilt (double outline); a false positive on the stopwatch digits. |

## Why the 53 the pipeline saw still shipped

- Only `matches_line: 'no'` counts; `partly` and `unclear` never trigger a fix.
- The risk gate and the cap of 2 extra frames skip flagged frames (inference 04, hallucination 06, context window 06/07).
- One fix round; the re-check is then ignored even when it lists the same problems.
- 2–6 stills per frame, none at cuts; the transient scan finds only 1–3-frame blips and only warns.
- A code-owned frame (the hand-off) was sent to a builder fix it can never get.

## Integration (2026-12-01, uncommitted)

- Built by owners A–D per BUILD-CONTRACT.md; integrated, reviewed by a fresh read-only reviewer, its 3 must-fix items
  fixed (blip scan no longer reads shakes as flashes; no stills mid-recompose; contact read from `inHand`/`on` wrappers),
  plus: a picture fix that leaves its frame worse is undone before the re-render; `markOn`/tag/words parts are never
  overlays; the undefined glossy-box glint gradient (inference, context window 02/05/06/07) is defined.
- Offline replay on copies of the 4 jobs: the new code checks report 26 of the code-detectable errors (inference 11,
  cutoff 6, hallucination 3, context window 6), where the old checks reported 0. The Jev net runs offline with a stub.
- Explainers tests 785/785, typecheck 0.
- Open: delivery warnings from bounds/try are computed before the net's fix rounds (may describe rebuilt frames);
  `data-words="named"` is read only by Jev; the lens-shot scale-drift limit (2×) may trip on dolly-ins; reel-ai-drama's
  caption-skin has the same caption bug; build.ts transientNet is dead code; KIT-REFERENCE at its token budget; the VM
  needs a worker redeploy when this ships; the 0.4 Jev thresholds are uncalibrated until a live pass.

## First live run (2026-12-02: large language model, reasoning model)
- Both shipped (52.6 s, 55.8 s). Cost $22.35 and $20.35 with the front half; Jev vision itself $0.01–0.02 a reel, but
  the picture-fix builder sessions it triggered cost $7.26 and $3.53.
- Jev flagged 34 findings per reel across every kind, on nearly every frame, at the 0.4 threshold. Spot checks: some
  are real (the hand-off's words drawn over the bookshelf, the hand-off scene still fading into frame 4), so not all
  noise; but fix rounds did not clear them. LLM round 2 made four frames worse (8→11, 1→20, 0→2, 0→19 build errors) and
  the new undo put them back; reasoning model's round-1 re-render failed, so its round-0 video shipped.
- Next: calibrate per-kind thresholds on these 6 reels' stills before the net may start builder fixes; until then the
  net should flag, not fix. The hand-off words-over-scene layout is a code-owned (D) fix.

## Glitch fix and builder A/B (2026-12-02, uncommitted)

Lucas asked for the "spazzing" glitches (the second half of the reasoning model reel, and the hallucination reel) to stop happening on the first attempt, and for builder fixes that never make a frame worse. He also suggested dropping the Jev net. The cap was $10. **Spent: $1.49.**

**What caused the glitches**
1. **The kit flipped shots at a cut.** CUT_SLIP moved a cut's timing frame by frame, so the picture could flip back to the previous shot for a frame or two. This caused the reasoning reel at 48.9 s, 95edc3da frame 07, and probably sycophancy at 44.5 s. Fix (shots.js): a cut now lands exactly on its cue, so which shot is on screen depends only on time. This is code and fully deterministic.
2. **Builders made their own transitions across a change of picture.** In reasoning 07 the phone flies across the new picture; in hallucination 07 the book cards dissolve over the next picture (a double exposure). New try check `cuts` (continuity.js `cutGlitchProblems`): something from the outgoing picture that moves, scales or fades in the first 0.5 s of the new picture is an error.
3. **The same thing is drawn another way across a cut.** New check: the same identity must keep its look (shapes and words) at the cut. A shot 1.25× bigger or more may add detail but never drop words.
4. **The builder's self-check could not see cross-frame cuts.** The A/B found this one. `try.mjs frame <id>` checked only the frame itself, so a fix could pass its own check and still break the cut in from the previous frame. Frame mode now also checks the cuts into and out of its frame (try.mjs `tryFrameWithCuts`, with a test in explainers-42-checks).

On 12 lab reels the checks flag 5 cases, all real or borderline, with no false positives. They still miss art that carries no identity tag (the hallucination monitor and bars).

**Removed**
- The Jev picture net and its fix rounds. They cost $10.79 live and made frames worse. Only the free blip scan runs now, and it is flagged on delivery.
- The legacy picture check's fix round. It had no undo, and the audit found 0 of 111 errors fixed. Its findings are now only flagged.

**Builder fix rule (build.ts)**
- A fix is kept only if it clears at least one error and adds none (`fixKept`).
- Otherwise the frame is restored, and one retry is told which errors the last fix added (`FIX_ATTEMPTS = 2`).

**A/B: real Sonnet fix sessions on 3 lab frames** (harness: `.tmp/fix-ab/fix-ab.ts`; before/after sheets in `fix-ab/`)

| Frame | Errors | Attempt 1 | Old rule (undo only if the count grows) | New rule | Result |
|---|---|---|---|---|---|
| reasoning 07 | 3 | 3 → 1, but added a fill error | ships the traded error | undoes it; the retry, told what broke, gets 3 → 0 | clean, $0.41 |
| hallucination 07 | 1 | 1 → 0 | ships | ships | clean, $0.17 |
| sycophancy-test 05 | 5 | 5 → 2 twice, both adding a phone look change at the cut from 04 | ships the new look-change glitch | undoes both, so the frame stays as it was | self-check blind spot found ($0.64) |
| sycophancy-test 05, after fix 4 | 5 | 5 → 0, nothing added | ships | ships | clean, $0.27 |

- Without the strict rule, 2 of 3 frames would have shipped a fix that broke something else.
- With it, and with the self-check seeing the cross-frame cuts, all 3 frames were fixed: 2 on the first attempt, 1 on the informed retry.
- Visual check: reasoning 07 now hard-cuts (the phone no longer flies), hallucination 07 hard-cuts (no dissolve), and sycophancy 05 hard-cuts at 3.55 s. Sycophancy 05 also now plays the storyboard's planned phone bridge from 04 (a world→mechanism morph), which the original frame had left out.

**Still open**
- Art with no identity tag can change its look unseen. A kit follow-up could auto-tag answer cards and screens.
- The production frame.md clause ("nothing from the outgoing picture is moved by hand") is proposed, not applied: the lab goes first.
- Nothing is committed. Shipping needs the VM worker redeploy, which the production session handles.

## From-scratch build: inference reel frames 5–7 (2026-12-02)

Lucas chose "Rebuild 3 frames" (estimated ~$2–3; it cost **$4.42**, so the task total is now $5.91 of the $10 cap). Frames 5 (blend), 6 (mechanism) and 7 (blend) of a4ed74fd were taken out and built fresh by Sonnet frame builders using build.ts's first-build message, followed by the build checks and the strict fix round. Harness: `.tmp/fresh-ab/fresh-ab.ts`. Stills of the old shipped frames against the fresh builds are in `fresh-build/`.

| Frame | Shipped (old build, new checks) | First attempt | Fix 1 | Fix 2 | Ships with |
|---|---|---|---|---|---|
| 05 blend | 9 | 30 | 30 → 17, +12 (faces and critters cut by the edge, a jump cut): undone | 30 → 14, +11: undone | 30, flagged |
| 06 mechanism | 2 | 1 (a server's look changes at a cut) | 1 → 1, +1: undone | 1 → 0: kept | 0 |
| 07 blend | 3 | 12 | 12 → 4, +2 (one is a phone look change at a cut): undone | 12 → 4, +2: undone | 12, flagged |

- **Glitch classes:** no flips and no hand-made transitions in any first build. The one look change (06) was fixed by the informed retry, and a fix that added a look change (07) was undone. The protection against "spazzing" holds.
- **Layout is not reliable on the first attempt.** The two blend frames put screen-space panels over the scene, crop the cook badly, run a timer label over the stove, and spill text outside its box. Their fixes recompose the camera and trade errors. The strict rule correctly refuses those trades. The old rule would have shipped 05 with 17 errors (new face cuts among them) and 07 with 4 (a new look change among them).
- **Verdict:** the builders are not yet proven to do a good job reliably on blend frames, so the "move to production" bar is not met for layout, though it is met for glitch protection.
- **Next candidates:**
  - (a) A retry that continues from a partial fix (one that clears more than it adds), told to fix only what it added, with the end result still judged strictly against the original (about $1.5 to test on 05 and 07).
  - (b) The root cause in the blend frames: builders draw panels over the scene where the storyboard wants things side by side (split()). That is lab-first prompt work.

## Budget run to $10 (2026-12-02, after "keep going until the $10 budget")

**Spend:** about $9.90 of $10 in total: $1.22 + $0.27 on fix A/Bs, $4.42 on the fresh build, $2.06 on partial fixes, $1.91 on the faithful rebuild of frame 7, and cents on two section-pick checks.

1. **Continuing from a partial fix does not converge** ($2.06, frames 05 and 07, three attempts). In 05 the builder traded camera and framing errors each round (30 → 21 → 12 → 27, each round adding 8–15). In 07 it reached 12 → 3 but could not clear one error. The strict rule undid both, so nothing worse shipped. Not adopted; build.ts keeps strict plus one informed retry.
2. **That last 07 error was a false positive, now fixed in the kit.** The look check merged every element named `phone` into one box, so three small phones fanned out read as one reshaped phone. A builder can never satisfy that. try.mjs `thingLooks` now counts separate copies (`copiesOf`), and layout-checks compares shape, size and side only for single-copy things; colour is still compared for all. There is a test in explainers-cut-glitch.
3. **The harness had been under-informing builders.**
   - The lab job's frame.md predates the current FRAME.md rule "nothing is laid over a camera picture" (uncommitted), and the harness sent neither the production head nor the injected sections.
   - It now matches job.ts exactly: `dispatchHead`, then `InjectionRun` picks with live Jev, then the task.
   - The sandbox was refreshed as `prepareWorkspace` would set it up: recipe, skill overrides, director, kit, and a rebuilt frame.md.
4. **Faithful rebuild of 07, with the rule present in its prompt** ($1.91): 12 errors on the first try again. Phone, chip and server are still drawn in screen space over the lens picture; panels cover the cook and the stove; the cook is cut by the edge. Both fixes made it worse (12 → 15, 12 → 20) and were undone.

**What this shows**
- **The visual glitches Lucas named are handled.** Across 4 fresh builds and 13 fix sessions, no first build had a flip or a hand-made transition, and every fix that added a glitch or other damage was undone. The kit fix and the strict rule work.
- **Blend frames (world and mechanism in one frame) are the remaining failure.** Builders don't compose them as panes even when told to. Their fixes are told to make "the smallest edit", which cannot turn an overlay into a split, so they shuffle the camera and trade errors.
- Following [[right-first-time-over-review-gates]] (the model states intent, code does the geometry), the fix is structural, not more review. Two options:
  - **Kit:** a blend frame is composed by code as `split()` panes from the storyboard line (a world pane with its lens camera, and a mechanism pane), and the builder fills each pane. An overlay on a lens picture then cannot be drawn.
  - **Fix prompt:** for overlay and pane errors, the fix rewrites the frame's composition, not the smallest edit.
- Not built and not tested: the budget is spent.

## Blend frames composed by code (2026-12-02, the extra $5; uncommitted)

**Built (kit, offline-tested; 792/792 explainers tests pass)**
- `shots.js besideShots(t, shots, { left, right })`: a blend frame in panes. The lens picture goes left, through each shot's camera moved into the left pane. scene-fit fits the module's own `shots`, so each subject is held inside that pane. The concept goes right, flat, placed with the split's pane placers. Code owns the panes and the divider.
- Checks made pane-aware:
  - `bounds.mjs` finds the lens pane inside the lens group, and counts set parts as world.
  - `layout-checks.mjs pictureRect` measures subject size, emptiness and text-over-object against the lens pane.
  - Fill counts both pictures over the whole frame.
  - scene-fit aims for a share of the pane.
- A scene-fit bug, not specific to panes: a tried camera that lost the subject read as "nothing to fix", so the cast pass could slide the subject out of the picture. A tried framing must now keep the subject wherever it was.
- Builder text:
  - FRAME.md / recipe frame.md: the "nothing is laid over a camera picture" HARD CONSTRAINT names `besideShots`.
  - Every overlay error now names the same fix.
  - The KIT-REFERENCE was regenerated; its test budget went from 25.5k to 25.6k.
- Tests: `tests/explainers-beside-shots.test.ts` (subject inside the pane, pane measures, fill, and that the subject is never lost).

**Measured (live, $4.26)**
| Run | Errors | What happened |
|---|---|---|
| Hand-converted 07 (offline) | 21 → 6 | Same frame drawn through besideShots; the rest is craft |
| Fresh build of 07 ($0.65) | 9 | The builder still hand-made viewports inside shotFrame, rule in its prompt or not |
| Fix round, errors name besideShots ($1.29) | 9 → 10, undone | Attempt 2 swapped to besideShots: every overlay and face-cover error cleared, 8 craft errors added |
| Fix round from that pane version ($0.94) | 10 → 6 | With the text check clipped to the pane, it adds none and would be kept |

Stills: `fresh-build/07-beside-before-after.png`.

**What this shows**
- Composition by code works. When the fixer uses besideShots, the overlay class disappears in one step, and later fixes converge instead of trading errors.
- First builds still don't choose it. Two levers are left, both Lucas's call:
  - **(a)** Keep a fix that clears every composition error (overlay, face cover, screen space over the lens) even when it adds craft errors, then fix the craft next round. Today the strict rule undoes it.
  - **(b)** Have code start every `look: blend` frame from a besideShots skeleton, so the builder fills `left` and `right` and never writes the composition.

### Decision: keep composition fixes (Lucas, 2026-12-02)
- `build.ts compositionFixed`: a fix is also kept when it clears at least half of the frame's composition errors (something over a camera picture, its subject or a face), adds no new composition error, and adds no glitch (cut, continuity, a thing vanishing, a layer flicker). It may add craft errors (fill, framing, crowding, edge cuts).
- A frame kept this way becomes the new restore point and gets one more fix round for what is left, so it can get at most FIX_ATTEMPTS + 1 rounds.
- Replayed on the runs above:
  - The fixer's switch to besideShots (9 → 10, overlays cleared) is now kept. Before, it was undone.
  - Another fix that cleared every overlay (9 → 6) is now kept too.
  - Fixes that added continuity glitches stay undone.
- Test in `tests/explainers-cut-glitch.test.ts`. 793/793 explainers tests pass. Not yet run live.

### Decision: side by side is the backup, not the default (Lucas, 2026-12-02)
- FRAME.md and recipe frame.md now separate two things:
  - The hard rule: nothing is laid over a camera picture.
  - The builder's choice: how to show the scene and the real thing together, within what the beat's job asks. It can put the real thing inside the world, turn one into the other, or set two pictures side by side.
- Side by side (besideShots) is written as the fallback when something lands over the scene, together with moving the thing into the world. The check errors already name that fix, and the kept-composition rule keeps it.
- Beat 5 stays side by side by its own job (story-design.md, its scene parts paired with concept parts), so "within what the beat's job asks" keeps the two docs consistent.

## Live reel with side by side as the backup (2026-12-02, job 7bfc9b6c, "rule-based system")
- **Cost and time:** $19.87 (cap $22), 36 min, finished ok with 61 warnings. Stills: `live-run/frames-5-and-7.png`.
- **Frame 5 (beat 5, pairs by design):** the builder used besideShots on its first build. The scene is on the left and the rule cards on the right, nothing laid over the scene. One flaw the checks missed: a card standing in the scene is cut by the divider (half of "under 30 days" shows).
- **Frame 7 (free blend):** the builder chose its own layout, the real thing flat with no scene. Nothing is laid over anything, so the backup was never needed. It reads more like a mechanism frame than a blend.
- **Whole reel:** no composition error survived in any frame (0 of 20 leftover errors).
  - One glitch survived: the rule card carried from frame 6 is not drawn after the cut into frame 7. It was there on the first build, and the fix round could not clear it.
  - The other leftovers are craft: fill, small text (31–32 px under 34), overlapping labels, the caption band, and edge cuts in frame 4.
- **Fix round:** the composition rule did not come into play (no frame had a composition error to clear); 07's two fixes were undone by the plain rule.
