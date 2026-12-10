# Visual audit: knowledge-cutoff (lab render 2026-12-01)

Video: `planning/Explainer Reels/lab-renders-2026-12-01/knowledge-cutoff.mp4` (53.5 s, 1080×1920, 30 fps; byte-identical to the job's `renders/video.mp4`).
Job: `.explainers-local/jobs/03e4efad-ef19-4577-8fba-3cbb90681a8a/project` (below, `P/` = that folder; `K/` = `P/assets/kit`).

Frame map (video time): 02-define 0–5.59 · 03-handoff 5.59–8.18 · 04-analogy 8.18–20.90 · 05-payoff 20.90–29.64 · 06-example 29.64–40.92 · 07-tie 40.92–49.50 · 08-close 49.50–53.50.

Method: 4 fps contact sheets over the whole reel, full-rate strips ±0.4 s around every cut and every in-frame shot change, half-res stills at suspect moments. Offline checks re-run: `node K/try.mjs all` (exit 1: 46 handoff set-lock false positives + 1 ui) and `node K/bounds.mjs all` (exit 1: one error, the 04 "cutoff" tab in the right keep-out). Pipeline evidence: `night-knowledge-cutoff.log`, `P/.hyperframes/picture-check.json` (the second, post-fix verdict), `P/.hyperframes/transients.json`.

"Caught" = flagged by the picture check, try/bounds or the transient scan. Every caught item still shipped (see class B).

## Errors

| id | video time | frame | what is wrong | severity | caught |
|---|---|---|---|---|---|
| E1 | 0.00–5.59 | 02-define | The laptop (the chatbot) is drawn in 3/4 isometric, tilted, hovering on a slate column that reads as a light beam in a black void. It looks like it is tipping off a pedestal, not standing. | noticeable | yes (floating, before and after the fix) |
| E2 | 1.56–3.97 | 02-define | Close shot: a lit tile is cut by the left frame edge. The subject (the tab) sits in the left third and the right half of the frame is empty. | noticeable | yes (picture check); bounds no |
| E3 | 1.56–5.59 | 02-define | Two stacked green pills: a "knowledge cutoff" label chip floats 20–90 px off the line's own calendar tab, offset left in the close and right in the wide. It is not attached to the tab it names. | noticeable | partly ("tag floating") |
| E4 | 4.30–5.20 | 02-define | Falling "newer" tiles drop through and behind the "knowledge cutoff" label and past the tab. The last one lands touching the label. | noticeable | no |
| E5 | 6.60–8.18 | 03-handoff | Hand-off: the phone part is tucked behind the title card's top-right corner, rotated, and cut by the right frame edge. | noticeable | yes (overlap) |
| E6 | 8.18–8.28 | 03→04 | During the card wipe, the caption "terms." sits on top of the sliding "today's AI Lesson" text for about 3 frames. | subtle | no |
| E7 | 8.18–20.90, 44.4–49.5 | 04-analogy, 07-tie | The critter hovers in front of the sofa, just above the coffee table. Nothing visible supports it, and its shadow blobs sit on the table top. | noticeable | yes (hovering) |
| E8 | 13.00–13.20 | 04-analogy | The phone pops from lying flat on the table to standing upright at the right frame edge in about 3 frames. It then floats beside the critter with no hand on it. | noticeable | yes (appears without arriving; floating) |
| E9 | 13.62–16.05 | 04-analogy | Close on the phone: the critter's body and arm are cut by the left frame edge. The phone (cheated 1.4×) floats beside the body, not in the hand. | noticeable | yes (mascot cut; phone in air) |
| E10 | 16.05–19.60 | 04-analogy | Wide: the phone (cheated 1.7 × 1.5 ≈ 2.5× real size, as tall as the critter's head) stands at the right frame edge and is cut. The critter crowds the same edge. | noticeable | yes (phone cut) |
| E11 | 18.30–20.90, 47.40–49.50 | 04-analogy, 07-tie | The green cutoff line grows on the laptop's screen beside the chat answer, and its "cutoff" tab sticks up above the lid. It reads as a pole speared through the screen. | glaring | yes (line across screen) |
| E12 | 19.60–20.90 | 04-analogy | Close: the "cutoff" tab is cut by the right frame edge, with a sliver of critter at the same edge. | noticeable | yes (bounds: right keep-out 11.6–12.6 s; build note) |
| E13 | 16.05–20.90 | 04-analogy | The narration says "an Instagram update … moved it". The picture shows only a tiny button swap (gear to orange target) and a dashed ring on a phone cut at the frame edge, then cuts to the laptop. The update and the missing button are never readable. | noticeable | yes (matches_line partly) |
| E14 | 20.90, 29.64, 35.50, 44.4 | 04/05/06/07 | One chatbot laptop, four looks: blue-slate 3D laptop in the room; black iso laptop labelled "chatbot" (05); black iso laptop on a wooden board at three sizes (06); a screen with lines instead of the label (06, 35.5 s). | noticeable | no (reel "one film: partly" only) |
| E15 | whole reel | 02/04/05/06/07 | One knowledge cutoff, three looks: a calendar tab plus a separate label chip (02); a small calendar tab on a hairline (05/06/07 flat); a "cutoff" text tab on the laptop screen (04/07 room). | noticeable | no |
| E16 | 20.90–29.64 | 05-payoff | The iso laptop rests on one corner of the flat front-on desk and looks like it is sliding off. The cutoff line's tab sits on the laptop's front corner. | noticeable | yes (pin overlaps laptop base) |
| E17 | 20.90–29.64 | 05-payoff | Scale: the phone is as tall as the laptop. | noticeable | no |
| E18 | 23.40–25.15 | 05-payoff | The "answer" card pops in about 0.07 s after the cut, inside the caption band. The second caption line ("from before it") collides with it, and the caption scrim washes its top, so it reads as a different shape than at 26 s. | noticeable | no (only "answer floating") |
| E19 | 25.15–26.10 | 05-payoff | The answer card vanishes for this shot, then reappears at 26.1 s in another place and size. The shot is framed high (bottom ~60% empty) and the phone is cut by the left edge. | glaring | no (a still at 4.39 s local saw it; vanished: []) |
| E20 | 26.10–29.64 | 05-payoff | The orange route from the lit app tile up to the answer crosses the cutoff line and the dim "update" tile, and its ends are not seated. | noticeable | yes (overlaps, disconnected) |
| E21 | 29.64–35.50 | 06-example | The chat window floats detached above the laptop, whose screen only says "chatbot". The question is not visibly typed into the chatbot. | subtle | no |
| E22 | 35.50–40.92 | 06-example | The laptop on its board hovers over the trophy row with no link. At the 38.75 s "close", tiles grow 1.8× while the laptop shrinks. It is not a camera move but a re-laid picture, so the scale jumps, and the leftmost trophy is cut by the left edge. | noticeable | no |
| E23 | 35.50–44.40 | 06/07 | The trophy glyph on the tiles is too small and reads as a microphone. "Super Bowl winner" is not legible. | noticeable | yes (meaning unclear) |
| E24 | 40.92–41.40 | 07-tie | The frame opens near-blank (two faint ledges) for about 0.2 s. The cutoff line grows by a non-uniform Y scale that flattens its tab into a "T" and drives the tab up through the trophy row. | noticeable | yes (blank becomes shelf; "jump cut") |
| E25 | 42.08–44.44 | 07-tie | Close: the phone is cut by the right and bottom edges, and the left trophy by the left edge. Two of the three things being tied together are cropped. | noticeable | partly (left tile only) |
| E26 | 44.44–47.40 | 07-tie | Far wide: the critter, laptop and phone fill about 6% of the frame and the bottom half is empty floor. The teal "double-check" on the phone, the action the line names, is unreadable. | noticeable | partly (matches_line partly) |
| E27 | 47.40–49.50 | 07-tie | Close: the critter is cut by the right frame edge, with the E11 pole on the screen. | noticeable | yes (mascot cut) |
| E28 | 49.50–50.45 | 08-close | The previous caption "warning." stays on the brand close card for about 0.95 s. | subtle | no |
| E29 | 49.60–49.70 | 08-close | Two near-empty paper frames before the logo fades in. | subtle | yes (transient scan, logged only) |
| E30 | 5.586 | 02→03 | A hard cut from the near-black "stage" diagram to bright paper is a luminance flash. Frame 02 is the only dark frame in the reel. | noticeable | partly (reel "styles change sharply") |

Counts: glaring 2 · noticeable 24 · subtle 4 · total 30. Caught fully or partly: 20; missed: 10.

## Root causes

### A. Edge-cut checks do not see most things (E2, E5, E9, E10, E19, E22, E25, E27; E12 was seen only because it is text)
- `K/bounds.mjs:289` measures only `[data-object], [data-ui], text`. `K/props.js:174` tags every new prop (tiles, cutoff line, phone in the flat frames) `data-prop`, so `itemProblems`' frame-edge cut (`K/bounds.mjs:185`) never sees them.
- In camera frames, `K/lens.js:1533` (`framingProblems`) judges only the shot's subject. `K/lens.js:1594` (`faceEdgeCut`) judges only the face box. A critter's body, and every non-subject cast item, can leave the frame unflagged.
- `K/bounds.mjs:20–21` states "a thing moving between samples is not judged" (TRANSIT_PX 3, TRANSIT_DT 0.25, `:130–131`). Falling or growing things crossing labels (E4, E24) are never judged.
- **Class fix (kit + check):** add `[data-prop]` and the lens `data-frame-kind="entity"|"critter"` boxes to the bounds item set. Judge edge cuts for every cast item and critter body at rest. Add a transit rule: a moving thing may not pass over a label or text for more than 2 samples. Make an edge cut of any cast thing a frame failure, not a note.

### B. The picture check sees too little, fixes once, then fails open (why every caught item shipped; also E4, E6, E18, E19, E22 missed)
- `lib/explainers/render/job.ts:788–874`: a single vision call over 3–6 stills per frame (02: 0.15/1.71/4.20/5.55 s). It runs one fix round (`:856`), re-checks once (`:867`) and writes the verdict (`:873`). Whatever still fails becomes a warning, and the render goes ahead. The final `picture-check.json` still lists the floating laptop, the hovering critter, the cut phone, the line across the screen and the cut tiles, so the fix round (20:37–20:39) did not clear them.
- Sparse stills miss motion and in-between shots: E4 happens between 4.20 and 5.55 s. E19's shot was even photographed (05 still at 4.39 s) but compared with no other still of the same shot.
- Bounds' one remaining error (E12) went to one `frame:checks:04-analogy` round (log 01:34:22) and was left as a build note.
- 03-handoff was sent to the picture fix although nobody may edit it (`P/assets/frames/03-handoff.js:1–2`, written by `frames.mjs`), so E5 could never be fixed there.
- **Class fix (code):** stills at every shot's first and last moment, plus every 0.5 s inside any motion. For the same shot, give the checker before/after pairs. Allow up to 2 fix rounds for "glaring" kinds (an object through another object, a vanished object, a cut subject or cast item) and block the render if they remain. Route code-written frames (03) to the kit owner list, not to a builder.

### C. `fit: false` turns off framing, and the fit protects only the subject (E9, E10, E12, E26, E27)
- `P/assets/frames/04-analogy.js:32–35` (all four camera shots) and `P/assets/frames/07-tie.js:30–31` set `fit: false`. `K/scene-fit.js:292–295` then keeps the builder's camera and only contains the subject. The kind's minimum share (`SHARE_MIN`, `:37`) is skipped, so the 07 "medium" plays as a far wide (E26). The phone and critter (non-subjects) leave the frame in 04, and the critter in the 07 close.
- `K/scene-fit.js:184–197` `heroBoxes` keeps cast out of the caption band but does not keep cast inside the frame.
- `explainers/recipe/frame.md:322–325` presents `fit: false` as a free opt-out.
- **Class fix (kit + prompt):** contain every cast member, not only the subject, even under `fit: false`. Keep the kind's share floor under `fit: false` (an opt-out may keep the angle, never the size). In frame.md, state that `fit: false` is for one deliberate angle only and that try fails a cast item cut by the edge.

### D. One concept has several drawers, and nothing checks identity across frames (E1, E14, E15, E16)
- `P/assets/world/identity.js:8` declares the laptop as "the slate laptop with its chat window". The flat frames call `reg.object('laptop', …)` (`02-define.js:63`, `05-payoff.js:42`, `06-example.js:37,53,57`), which draws the kit's generic iso laptop (black deck, label on screen) in the frame's own perspective. The room frames draw `world.js laptopItem` (`P/assets/world/world.js:262–293`). The iso object on front-on diagram surfaces is what makes it tip (E1, E16).
- The cutoff is drawn three ways: `propFrom('cutoff line')` with a calendar tab, `reg.chip('cutoff-tab')` as a separate label (`02-define.js:136`), and `world.js cutoffArt` (`:248–261`) as a "cutoff" text tab.
- **Class fix (kit + check):** `identity()` should resolve an entry with a world LENS item to that item's flat render (one drawer per concept). A continuity check in try.mjs should compare each identity's drawn fingerprint (colour, silhouette, label) across frames. Flat frames should get a front-on laptop view, never the 3/4 iso one, on a front-on surface.

### E. Hand-placed flat-frame layouts with no collision or anchoring rules for non-text things (E3, E4, E16, E17, E20, E21, E24)
- `02-define.js:39–40, 136`: the label chip sits at a fixed `CHIP_AT` instead of being anchored to the line's tab. `:54–61`: drop paths cross that chip.
- `05-payoff.js:41–44`: phone `s: 0.9` beside laptop `size: 0.8` (no relative scale between registry objects), and the cutoff line at x 775 under the laptop's corner. `:53`: route waypoints are hand-placed, with no route-vs-object test.
- `07-tie.js:37–39`: the line grows with `scale(1, lineU)` on the whole prop, which squashes its tab.
- **Class fix (kit):** a `labelFor(anchor)` helper that any label chip must use. `route()` should refuse waypoints that cross a drawn object's box. Add a prop `grow()` that extends the stem, not a scale on the whole prop. Add a scale table (real-world cm per identity) that `reg.object` and `propFrom` apply in flat frames.

### F. Flat frames rebuild a "picture" per shot instead of one scene with cameras (E18, E19, E22)
- `05-payoff.js:65–68`: each shot calls `scene()` with different state, so the answer exists in shots b and d only. `06-example.js:84–90, 167–170`: the "close" redraws with `C.s` 1.55 tiles and a 0.85 laptop. The kit's pop-in and caption-band rules run only for camera shots (`K/scene-fit.js:290` `isCameraShot`), so flat `on/zoom` shots get neither.
- **Class fix (kit + check):** run scene-fit's popIn, caption-band and containment on `on/zoom` shots too. Add a try rule: the same id present in consecutive shots of one frame keeps the same world box (± the camera transform), and an object present before and after a shot cannot be absent in it unless the shot says `away`.

### G. Captions cross frame boundaries and the caption band is unguarded for flat frames (E6, E18, E28)
- `explainers/frame-presets/helios/caption-skin.html:264` (`P/compositions/captions.html:332`): `end = min(nextStart, lastEnd + HOLD_AFTER 1.2)` is not clamped to the frame's end, so "warning." rides onto the close.
- **Class fix (code):** clamp each page's end to its own frame's end (and to the start of the close).

### H. World and scene design choices by the scene-builder (E7, E8, E9, E10, E11, E13, E26)
- `P/assets/world/world.js:10–11, 248–261`: the cutoff is designed as a line on the laptop screen with a tab above the lid. That is the speared-screen look (E11), in every room shot that shows the cutoff.
- `world.js:68` `CHEAT_K = 1.7` and `04-analogy.js:29` `PHONE_K` up to 1.5 stack into a ~2.5× phone (E10).
- `04-analogy.js:45, 51–55`: `phoneHeld: t >= LIFT` flips the phone's orientation in one frame while the position lerps over 0.5 s (E8). `scaledLens` about `HELD` moves the enlarged phone out of the grip (E9).
- `world.js:86`: the user sits at `SOFA.seat`, hidden behind the table at this eye height, so the critter appears to hover (E7).
- E13/E26: the beats that carry the line (the moved button, the double-check) are drawn on the smallest thing in a wide or `fit: false` shot.
- **Class fix (prompt + check):** add a scene-builder rule that a concept marker never sits on or through another object's screen or face. Clamp cheats so that `CHEAT_K × per-shot k ≤ 1.8`. Add a lens rule that a held prop's orientation lerps with its pose. Add a try check that the line's named thing (the frame packet's "what the line shows") is at least the kind's share at the moment it is spoken.

### I. Kit template and look issues (E5, E29, E30)
- `K/handoff.js:347–364` gather-slide: spot 2 is `to: [X0 + box.w - 50, Y0 + 10]`, drawn before the card (`items[1] + card(t)`), so a part always peeks from behind the card's corner and past the right edge. **Fix:** place spot 2 outside the card's box, inside the frame.
- E30: frame 02 uses the dark `stage` ground (`02-define.js:15`) in an otherwise paper reel. **Fix:** a reel-level ground rule (one ground family per reel) or a luminance-matched transition at dark→light cuts.
- E29: the close's fade-in starts from empty paper. **Fix:** cross-fade from the last frame.

### J. Prop art not legible at its drawn size (E23)
- The `knowledge tile` `lit-trophy`/`dim-trophy` states (`P/assets/world/new-props.js`) are tiny glyphs at s 0.85–1.05. **Fix:** try.mjs renders each new prop at its smallest on-screen size, and a legibility rule (minimum glyph px) fails it.

## Shared causes (most errors explained first)
1. B (picture check: sparse, one round, fail open): why 20 caught errors shipped, and the miss of 5 more.
2. A (edge-cut coverage gap): 8 errors.
3. E (hand-placed flat layouts, no collision or anchoring): 7.
4. H (world/scene design choices): 7.
5. C (`fit: false` / subject-only fit): 5, overlapping A.
6. D (one concept, several drawers): 4.
7. F (per-shot pictures): 3. G (captions): 3. I (templates/look): 3. J (legibility): 1.

Note: re-running `bounds.mjs` regenerated its probe page `P/.hyperframes/bounds.html` (a generated file it rewrites on every run). No other job file was touched.
