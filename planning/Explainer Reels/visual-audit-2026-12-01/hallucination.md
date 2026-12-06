# Visual audit: hallucination reel (2026-12-01)

Video: `planning/Explainer Reels/lab-renders-2026-12-01/hallucination.mp4` (53.7 s, 1080x1920, 30 fps).
Job: `.explainers-local/jobs/4ad4d85a-226a-4be3-939b-b0a982569da1/project` (paths below are relative to it unless they start with `lib/` or `explainers/`).

Frame timings (index.html): F02 0.000–4.766, F03 4.766–7.356, F04 7.356–19.746, F05 19.746–29.336, F06 29.336–40.904, F07 40.904–49.402, F08 49.402–53.704.

Method: 4 fps contact sheets over the whole reel, full-rate strips (±0.4 s) around every cut and shot change (ffmpeg scene detection: 1.53, 4.77, 7.1, 11.33, 14.67, 16.03, 19.77, 26.77, 29.37, 32.97, 35.9, 38.4, 40.93, 49.43, plus the two dissolves at 24.0 and 45.0), half-res stills at 18 moments, an offline `snap.mjs 02-define`, an offline probe of the frame 02 SVG, and `try.mjs all` (exit 1: only `set_lock` notes; none of the errors below are reported by it). `transient_scan` found 0 blips.

## Errors

| id | video time | frame | what is wrong | severity | caught by pipeline |
|---|---|---|---|---|---|
| E01 | 0.00–0.70 | 02-define | The first answer card is drawn inside the chat window bar, under the chat icon, before it "slides out"; the slot clip that should hide it does nothing. First frame of the reel. | noticeable | no (checker described "a chat bar over a few cards" as normal) |
| E02 | 1.53–4.77 | 02-define | Close shot (zoom 2) puts the top card in the caption band: the caption sits on the card, and the caption scrim darkens the card into a muddy half-hidden block for 3.2 s of the hook. | glaring | no |
| E03 | 1.53–4.77 | 02-define | Same close shot: the top and bottom cards are grey placeholder bars while the three middle cards carry full titles, authors and quotes. The "all alike" cards visibly differ. | noticeable | no (checker listed the faded top card as "unclear" only) |
| E04 | 4.77–7.10 | 03-handoff | Two near-identical orange critters with mortarboards: the house scholar printed on the lesson card and the hero peeking over it. The peeking hero is faceless (back view), so it reads as an orange blob with arms. The "laptop" hand-off part is never drawn. | noticeable | partly (try `set_lock` flagged the missing laptop 23x; left in build notes; the checker saw "a second mascot" but no rule fires) |
| E05 | 7.00–7.15 | 03→04 | The hand-off card slides up out of frame through the caption band; the caption "terms." overprints the card's "today's / AI Lesson" text for ~4 frames. | subtle | no |
| E06 | 7.36–11.33, 14.67–16.03 | 04-analogy | The student stands at the desk (no chair under it) while the bedroom's only chair sits empty on the far side of the desk; the hero is seen from the back for the whole scene, so the viewer never sees a face. | noticeable | no |
| E07 | 11.33–14.67, 16.03–19.75 | 04-analogy | Both laptop inserts show a giant black arm and a thin orange sliver of the student's body entering from the left frame edge (≈7 s total). The frame's own comment says inserts drop the student. | glaring | yes (picture check: "cut off by the left frame edge at 4.10s, 8.82s, 12.36s"); fix round ran, not fixed, shipped |
| E08 | 14.67–16.03 | 04-analogy | Medium "check the library" shot: the leaning student is cropped by the left edge (half the body out), tilted, crowding the frame; reads as falling. | noticeable | partly (only the insert stills were named; the medium still at 7.44s was not) |
| E09 | 11.33–14.67 | 04-analogy | "It lists titles, authors, years and summaries" over an insert whose purpose is to show them, but the three cards are only grey bars. Nothing readable. | noticeable | no (checker: "no book titles" in `why`, but `matches_line: partly` never triggers a fix) |
| E10 | 19.75–21.00 | 05-payoff | The "chatbot" label floats alone on empty paper for ~1.2 s; its icon fades in later above it. | noticeable | no |
| E11 | 23.95–24.20 | 05-payoff | Shot change 'pick' → 'nocheck' is a double exposure: two chatbot icons offset, two "chatbot" labels, the word chips "The/Quiet/Crater" ghosting across the new book shelf. | noticeable | yes ("faded grey node behind the chatbot", overlaps); fix ran, not fixed, shipped |
| E12 | 24.0–26.75 | 05-payoff | 'nocheck' picture: the library icon perches on a stray wooden stub; the red X ("the line never reaches the shelf") lands on a book inside the "real books" shelf, saying the opposite; the carried card butts into the shelf. | noticeable | partly (floating library icon flagged; fix ran, not fixed; the X not flagged) |
| E13 | 19.75–29.34 | 05-payoff | Every card in the frame is placeholder bars, including the 'sure' shot whose job is "three titles built the same way, equally bold"; the word chips build "The Quiet Crater" but no card ever shows it. Elements are small and sit in the upper half; the lower 40% is empty paper. | noticeable | no (`mechanism: unclear` sent to fix; the fix did not address titles) |
| E14 | 26.8–28.6 | 05-payoff | The link to card 3 crosses the "picks next words" pill; small orange rectangles riding the links read as stray blobs stuck to card edges and to the icon. | subtle | no |
| E15 | 29.34–32.97 | 06-example | Wide office shot is a near-still for 3.6 s (only the monitor lighting and a pill pop); nothing shows the lawyers' activity. | subtle | no (frame skipped by the fix gate) |
| E16 | 32.97 | 06-example | Cut wide → insert breaks continuity: the monitor's chat icon jumps from top-left to mid-left, the input bar and the "NEW YORK · 2023" pill vanish, the desk changes from a perspective trapezoid to a flat slab. | noticeable | no (06 in `picture_fix_skipped`) |
| E17 | 33.0–35.9 | 06-example | In the insert the chat icon and its glow ring sit on the monitor's left bezel, half outside the screen. | subtle | no |
| E18 | 34.8–35.3 | 06-example | A flying case card passes under the "COURT FILING" pill (the label is drawn over the moving card). | subtle | no |
| E19 | 38.4–40.9 | 06-example | Judge's bench: the case cards are placeholder bars right after the close-up showed "Varghese case" with name and quote, so the same cards change look; they hover in the air above the paper stack; the records folder icon floats above the cabinet. | noticeable | no (frame skipped by the fix gate) |
| E20 | 42.3–44.9 | 07-tie | As the voice says the fake book and cases "sound just as sure as the real ones", the three fakes turn dashed and pale, i.e. visibly different from the real card. Picture contradicts the line. | noticeable | no |
| E21 | 44.65–45.10 | 07-tie | Hand-made dissolve: the four-card column ghosts over the new white panel and phone (double exposure). | noticeable | partly (described in `action`, not as a failure); fix ran on 07, not fixed |
| E22 | 45.0–49.4 | 07-tie | "A phone with a chatbot answer": the answers sit on a large white board floating beside a small tilted phone whose own screen shows grey lines. Device and content are two unrelated objects. | noticeable | no (checker misread it as "the card stack sits over the phone screen") |
| E23 | 47.0–49.4 | 07-tie | The teal check badges hang off the cards' right edge and touch the panel border. | subtle | yes (overlaps warning); fix ran, still shipped |
| E24 | 49.40–50.49 | 08-close | The last tie caption "check before you trust it." stays up over the white close/logo for ~1.1 s after the cut. | subtle | no |

Counts: glaring 2 (E02, E07), noticeable 15, subtle 7. Caught and still shipped: E07, E11, E12 (part), E21 (part), E23. Not caught at all: 17.

## Root causes

### C1. Relationships between elements live only in the builder's head (7 errors: E10, E12, E14, E17, E18, E22, E23)
The kit draws labels, marks, badges, device content and connectors as free-standing pieces at raw coordinates; nothing binds a label to its owner, content to a device's screen, or a mark to the thing it marks, and no check looks at those relations.
- E10: `assets/frames/05-payoff.js:34-35`: the node gets `appear: ap(t, 0.9)`, the `tag('chatbot', …)` beside it has no appear, so the label is up from t=0. The kit already has an owner-bound label (`reg.node(…, { name })`, used in `06-example.js:178`, `kit/explain.js:877`), but `tag()` is also offered and nothing forbids an orphan.
- E12: `05-payoff.js:75-77`: the cross is placed at hard-coded (680, 1040), which is inside the shelf drawn by `shelf(500, 1120)` (`:67`, spines from x 516 to ~830, y 1000–1120). The comment says "a red cross on the gap"; no geometry check knows what the mark is meant to sit on. `:70-71`: the library node is set on a hand-drawn 240 px "counter slab" that reads as a floating stub. `:74` + `:67`: the carried card ends at x=500 where the shelf begins.
- E14: `05-payoff.js:86-92`: the pill at (810, 1110) is placed independently of the links drawn from (750, 980) to (626, y+95); `:92` draws bare 44x24 orange rects as "word chips".
- E17: `06-example.js:103`: node at `r.x + 60` with size 64 plus `emph` glow; the glow ring extends past the screen rect onto the bezel.
- E18: `06-example.js:120-124`: the pill is pushed after the flying cards, so it paints over them.
- E22: `07-tie.js:41` draws `reg.object('phone', [130, 1450], { size: 1.7 })` and `:62-66` draws a separate white rect (236, 662, 704x800) for the answers. The kit's real phone, `kit/glass.js:682 phone(x, y, { children })`, clips content to the phone's screen and was not used.
- E23: `07-tie.js:57`: badge at `X + W + 36`, r=26, against a panel whose right edge is 940.
- Why checks miss it: `kit/bounds.mjs:16-20` only tests text and UI pieces against frame/pane edges and against each other; paths (connectors), marks and device/content pairs are out of scope; the picture checker's `disconnected` list is for cables and device parts.

Class fix:
- Kit: make relationships first-class. A label is drawn only through its owner (`node(…, { name })`, `object(…, { label })`) and inherits the owner's appear/opacity; `tag()` becomes owner-required (`tag(ownerId, text)`). Marks take a target (`cross(targetBoxOrId, { where: 'gap' | 'on' })`). "Content on a device" goes only through `glass.phone/monitor({ children })`.
- Code check (try.mjs, every 0.1 s): (a) an orphan label: a label/tag visible while its owner's opacity < 0.5 or absent; (b) a mark whose box does not intersect its declared target (or does intersect a protected group like `data-set="real books"`); (c) a connector path crossing a pill/label box; (d) a storyboard shot that says "X on/with a phone/laptop/screen" must draw X inside a device screen rect.
- Builder rule (`explainers/recipe/frame.md`): never place a label, mark or badge by raw coordinates; anchor it to its owner.

### C2. A shot change used as a picture change, not a camera change (4 errors: E11, E16, E19, E21)
The kit's rule is "a shot is a camera, never an edit of the world" (`kit/shots.js:6-9`, EX3-90), but a builder can escape it by tagging each shot with `picture:` and redrawing a different scene per shot. try.mjs then treats the change as "a new picture" and skips the jump/continuity rule (`kit/try.mjs:2414-2424`), while `shotFrame` still sees the same framing (`sameFraming`, `kit/shots.js:571-577`) and runs `recompose` (`kit/shots.js:282-285`, `:217-246`), which plus-lighter dissolves everything the two pictures do not share and glides the shared identities: a 6-frame double exposure.
- E11: `05-payoff.js:20-24`: three shots with identical `zoom: 1, on: [518,1085]` but different `picture`; the chatbot moves from (735,700, size 180) to (850,680, size 150) (`:34` vs `:61`), so it glides while the rest dissolves.
- E21: `07-tie.js:74`: the builder hand-rolls the dissolve, drawing `shotCards(t)` at falling opacity over `shotPhone(t)`.
- E16, E19: `06-example.js:26-31` declares four shots at zoom ~1 with four `picture`s, and each picture redraws the props at a new scale and place (`office` monitor at 0.46 `:73`, `chat` at 0.82 `:99`, desk at 0.88/1.5/2.2 `:79,:97,:148`), so the chat icon (`:74` vs `:103`), input bar (`:75`, absent in `chat`), pill and desk geometry all change across the cut. In `bench` the cards are rebuilt as bars (`:188`) after `caseCard` showed text.
- Why checks miss it: the `picture` tag is the exemption; the picture checker's `jump_cuts` never send a frame to the fix (`lib/explainers/render/job.ts:719-721`); the picture-check stills are taken just after each shot starts and at its end (`kit/snap.mjs:13-15`), mostly after the 0.2 s dissolve; `transientNet` only finds 1–3 frame blips that differ from both neighbours (`lib/explainers/render/build.ts:661-695`), and a dissolve is a ramp, not a blip.
Class fix:
- Kit: `shotFrame` must hard-cut when `a.picture !== b.picture` (recompose only within one picture); forbid builder-drawn cross-opacity between shots (try.mjs: a shot's draw must not call another shot's draw).
- Code check: a cross-shot continuity check for entities present in both shots of a frame (same id → same art and the same relative position within the device/place, scaled only by the camera); a `picture` change inside one storyboard place needs a storyboard reason, otherwise it is a camera change.
- Picture check: add a still at cut + 3 frames for every shot change.

### C3. Placeholder "bars" used where the text is the point (4 errors: E03, E09, E13, E19)
`answerCard(…, { bars })` (`assets/world/new-props.js:10, :35, :67`) is documented as "true when it is too small to read" but the choice is the builder's, so it is used as a layout escape.
- E03: `02-define.js:60` `const bars = !close || k === 0 || k === 4;`: in the close shot the top and bottom cards fall into the caption band and bottom keep-out, and `kit/bounds.mjs:87-94` only polices readable text there; bars dodge the check.
- E09: `assets/world/world.js:363-364`: the laptop's screen art turns into bars when `(scale/20)*34 < 22`; the insert camera (`VIEWS` insert, used at `04-analogy.js:31`) is not close enough to clear it, so the shot that exists to show titles shows none.
- E13: `05-payoff.js:42, :74, :78, :93`: `bars: true` on cards 370–520 px wide, which would hold readable titles.
- E19: `06-example.js:188`: 400x174 cards as bars right after the readable close-up.
Class fix:
- Kit: remove `bars` from the builder API; `answerCard` computes its own text size and draws bars only when the size is under `MIN_TEXT`, so the same card is text whenever it can be.
- Code check: a storyboard shot whose `why` or line names on-screen words ("titles", "names", "quotes") fails when its subject's text renders as bars at that shot; the scene builder sizes inserts from the needed text size (screen insert camera derived from `MIN_TEXT`, not a fixed view).
- Builder rule: an insert of a screen must make its words readable.

### C4. The hero's framing escapes the critter checks (4 errors: E04 part, E06, E07, E08)
- E07: `04-analogy.js:59-63`: the comment says inserts drop "the student's back", but the code only filters the desk lamp from `set.items` and always adds `LENS.student` to `cast` (`:62`). The student's arm and a sliver of body stay at the left edge.
- E08: `04-analogy.js:32`: `back(shiftX(cam('medium'), 14), 95)` with a lean of 7 (`:47`) pushes the student half out of frame.
- E06: `assets/world/world.js:179-182`: `CAST.student.view: 'back'`, `LAYOUT.student.at [-46, 58, 0]` (standing) while `chair(P)` sits at `[64, 36, 0]` (`:98-105`). Nothing relates the chair to the hero's pose.
- E04 (faceless peek): `kit/handoff.js:340-345` peeks the hero with `heroLook` from `world.CAST`, inheriting `view: 'back'`, so the peeking face is not visible.
- Why checks miss it: `faceEdgeCut` (KIT-REFERENCE.md line 210) only fires when a face is cut, and a back-view critter has none; `SLIVER_MIN` (KIT-REFERENCE.md line 177) applies to set dressing, not cast. The picture check did flag E07 but see C7.
Class fix:
- Kit: apply `SLIVER_MIN` and an edge-cut rule to cast bodies too (a critter's body box ≥ 85% in frame or ≤ 15%, never a sliver); a back-view critter counts its head box as its "face" for edge checks; the hand-off peek always uses a front view.
- World check: a place that has a chair and a hero at a desk seats the hero on it (or drops the chair); `view: 'back'` for the whole anchor scene needs a front-facing shot somewhere.

### C5. The caption band and caption timing ignore the picture (3 errors: E02, E05, E24)
- E02: `02-define.js:33`: the close shot `zoom: 2, on: [518, TOP + GAP*FAKE + CH/2]` maps card 0 (y=800) to screen y≈215–446, inside the caption band (`kit/caption-scrim.mjs` `BAND = { y: 292, height: 250 }`; `kit/bounds.mjs:47` `KEEP_OUT.top: 570`). bounds only fails text in the band (`:87-94`); the scrim (`caption-scrim.mjs`) then washes the card dark instead of the composition moving.
- E05: `kit/handoff.js` exit (`dissolve` of the sliding sheet) moves the card through the band while the caption is up; frame 3 is code-written and its exit is not measured by bounds.
- E24: `explainers/frame-presets/helios/caption-skin.html:134, :264`: `end = min(next.start, lastEnd + HOLD_AFTER)` with `HOLD_AFTER = 1.2`, not clamped to the frame's cut, so frame 7's last caption runs 1.1 s into the close.
Class fix:
- bounds.mjs: the caption band keep-out applies to the focal UI pieces and cards too (not only text); a shot whose focal group enters the band fails.
- caption-skin: clamp a page's end to the end of its frame (`min(…, frameEnd)`), always for the close.
- Code-written transitions (handoff) are measured by the same band check.

### C6. A kit API footgun with silent failure (1 error: E01)
`02-define.js:75`: `g({ 'clip-path': \`url(${ref('slot')})\` })`. `ref()` already returns `url(#f02-slot)` (`kit/draw.js:66`), so the attribute is `url(url(#f02-slot))`, which browsers ignore: the clip is silently off and the card shows through the glass window. Confirmed by rendering `draw(0.1)` offline. `KIT-REFERENCE.md:64` lists `ref(name)` with no return description.
Class fix:
- Kit: document `ref()` as "returns url(#id)"; have `g()`/`el()` reject or repair `url(url(`.
- try.mjs SVG lint: every `url(#…)` must resolve to an id defined in the same frame; no nested `url(`. Cheap, deterministic, catches every broken clip, mask, filter and gradient.

### C7. Storyboard and template semantics (2 errors: E20, E04 duplicate mascot)
- E20: `07-tie.js:28-30` makes the fakes hollow at "fake book" / "fake cases" (0.64 s, 1.36 s), as the storyboard asks (STORYBOARD.md Frame 7 shot 1), though the line then says they "sound just as sure". The motif "hollow = shown false" is applied before any check happens. A storyboard-level contradiction no stage looks for.
- E04: `kit/handoff.js:81` always draws the house scholar (orange, cap, glasses) on the card; the `peek-critter` template (`:340-345`) adds the hero, here also orange with a cap. Two near-twins on one card.
Class fix:
- Storyboard lint: a "revealed" motif state (hollow, crossed, teal) may only start at or after a check event in the same or an earlier frame, never on the words that claim sameness.
- handoff.js: when the hero shares the scholar's body colour and role, drop the scholar for `peek-critter` (or pick another hand-off template).

### C8. Why caught errors still shipped (pipeline gating; affects E07, E08, E11, E12, E21, E23)
- `lib/explainers/render/job.ts:718`: only `matches_line === 'no'` is a failure; "partly" with "I see no book titles" (frame 04) or "the line's definition is not visualised" (frame 02) never triggers a fix.
- `job.ts:719-721`: jump cuts never trigger a fix; `unclear` is never a failure.
- `lib/explainers/render/picture.ts:40-43` and `job.ts:841-846`: a flagged frame with no try breakage and risk < 2 is skipped (06-example: `picture_fix_skipped`), so E15–E19 never had a fix round.
- `job.ts:856-877`: one fix round, then the re-check result is written as the final verdict with no second round and no block: 04, 05 and 07 shipped with the same overlaps the re-check still lists (`.hyperframes/picture-check.json`).
- `picture.ts:62`: low-risk frames get 216x384 tiles, and the stills come from `snap.mjs sequences` (start and end of each shot), so short transitions and early pops are not photographed.
- `try.mjs all` exited 1 twice in the build (`build_step`), only on `set_lock` notes. Those are partly false positives (screen content "appears in shot 2", the hand-off "laptop") and partly true (E04: laptop part missing); both kinds ship as notes.
Class fix: count each distinct overlap/vanish/floating/"no X shown" as a failure on any frame (no risk gate on flagged frames); allow a second fix round when the re-check still lists the same problem, otherwise mark the reel "needs fixes" on delivery; split `set_lock` into the real "hand-off part missing" error and a non-blocking note for screen-content changes.

## Shared causes at a glance

| class | errors | strongest single fix |
|---|---|---|
| C1 element relationships unbound | E10, E12, E14, E17, E18, E22, E23 | owner-bound labels/marks + device `children` + try relation checks |
| C2 shot = picture change | E11, E16, E19, E21 | hard cut on `picture` change; cross-shot continuity check; no hand-rolled dissolves |
| C3 placeholder bars | E03, E09, E13, E19 | kit decides bars by size; inserts sized for readable text |
| C4 hero framing | E04, E06, E07, E08 | cast-body sliver/edge rule; back-view head counts as face; seat the hero |
| C5 caption band/timing | E02, E05, E24 | band keep-out for focal shapes; clamp caption end to the frame cut |
| C6 API footgun | E01 | SVG ref lint (`url(#id)` resolves, no `url(url(`) |
| C7 storyboard/template semantics | E20, E04 | motif-state-after-check lint; no scholar beside a twin hero |
| C8 gating (why caught ones shipped) | E07, E08, E11, E12, E21, E23 | no risk gate on flagged frames; second round or flag on delivery |
