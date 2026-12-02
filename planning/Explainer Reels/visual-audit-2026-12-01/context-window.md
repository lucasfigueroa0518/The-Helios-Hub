# Visual audit: context-window (2026-12-01)

Reel: `planning/Explainer Reels/lab-renders-2026-12-01/context-window.mp4` (51.4 s, identical to the job's `renders/video.mp4`).
Job: `.explainers-local/jobs/bfdfbfd4-9ed9-4a03-bc79-75bb1811e344`. Paths below are relative to its `project/` unless they start with `lib/`.

Frame timings (index.html): 02-define 0–4.901 · 03-handoff 4.901–7.491 · 04-analogy 7.491–19.281 · 05-payoff 19.281–28.377 · 06-example 28.377–38.297 · 07-tie 38.297–46.421 · 08-close 46.421–51.412.

Method: 4 fps contact sheets over the whole reel, full-rate strips (±0.4 s) round every cut and shot change, full-res crops at suspect moments. I also re-ran `try.mjs all` (exit 1: only the frame-3 set-lock errors and one frame-4 set-lock error) and `bounds.mjs all` (ok, 0 errors). **No code check caught any of the errors below.**

## Errors

| id | video time | frame | what is wrong | severity | caught by pipeline |
|---|---|---|---|---|---|
| V01 | 19.28 (cut) | 04→05 | The phone jumps at the frame cut. It goes from a small phone at the far left (≈60–270 × 860–1300 px) to a large one (150–520 × 700–1450). Its look changes from the room's ink phone to a white glass iPhone. Its chat resets: hundreds of messages plus the steak reply become a single "I don't eat meat". The storyboard planned this cut as a carry bridge (phone holds its spot, world→mechanism morph). | glaring | no (reel check said "one film: yes") |
| V02 | 17.9–19.28 | 04 | In the steak close, the traveller recoils and lets go, and the phone hangs in mid-air with nothing holding it. On the way, the arm sweeps over the phone's top bezel (17.9–18.1). | noticeable | no (04 `floating: []`) |
| V03 | 7.5–12.3, 12.4–15.0 | 04 | Wide and medium shots: the phone stands upright on its own beside the critter. The arm only touches its edge and never holds it. | subtle | no |
| V04 | 12.6–19.28 | 04 | A white caption scrim fades in over the dark dusk room. The top ~25% (window, the top of the map) looks fogged out, with a grey-blue wipe as it ramps in at 12.6. | noticeable | no (the scrim is code's own output) |
| V05 | 7.49–10.2 | 04 | In the wide shot the room's back wall stops in a hard line under the caption, with bare graph-paper ground above it. | subtle | no |
| V06 | 12.4–19.28 | 04 | The critter's rim light is misregistered: a yellow-orange outline sits offset from the body on the top and left, like a double silhouette. It is visible in every dusk shot and close-up. | noticeable | no |
| V07 | 12.4–19.28 | 04 | The lamp's light pools are hard-edged translucent trapezoids. The lamp is out of frame, so they read as stray grey panels: a diagonal shaft over the couch arm at the left edge, and a pale band across the floor. | subtle | no |
| V08 | 15.0–17.9 | 04 | The key beat ("that message has slid out of its context window") is not visible. The insert shows only blank bars, so the viewer cannot tell which bubble is "I don't eat meat" as it leaves. While the bubbles scroll, they also draw over the window's mustard rim instead of passing under it. | glaring | yes: picture check said "the message sliding out of the window [is] not shown". The fix round ran, the re-check still said `partly`, and it shipped. |
| V09 | 13.53–13.60 | 04 | The phone's chat content swaps for 2 frames and back. | subtle | yes: transient_scan (t 13.567, len 2). Warning only. |
| V10 | 7.5–12.3 | 04 | The suitcase's luggage tag reads as a loose white square stuck to the suitcase's side: its string is a hairline you cannot see at this scale. | subtle | no |
| V11 | 19.3–24.0 | 05 | The phone and the window column almost touch (≈18 px). The "I don't eat meat" chip in the column rides over the window's top rim. | subtle | no |
| V12 | 25.0–28.38 | 05 | "The app drops the oldest … your first message is gone": the grey "I don't eat meat" chip stays straddling the window's top rim, half in and half out, and never leaves. "Gone" is not shown. | noticeable | yes: picture check said "the oldest message is never shown dropping out". The fix ran; still `partly`; shipped. |
| V13 | 27.2–28.38 | 05 | The AI chip's name plate is an empty glass pill with no text, and the chip floats with nothing under it. | noticeable | partly: listed as `unclear` and `floating` after the fix round; shipped |
| V14 | 28.4–29.6 | 06 | The "20-page report" tag floats at the chat panel's top-right corner, about 800 px from the report it names. At 29.6 it jumps to under the report. | noticeable | no |
| V15 | 32.2 (shot cut) | 06 | Across one cut, the chat window goes from 5 pasted pages to 3 and changes shape (550×760 → 760×600). The report vanishes. | subtle | no (try's jump_cut only measures size) |
| V16 | 32.5–34.1 | 06 | The AI's "reading" line is drawn on top of the page rows. A second line crosses the "from page 12" reply pill, right through its text. | noticeable | no |
| V17 | 32.2–38.3 | 06 | The "AI" tag sits well away from its chip (left of it, then above it). The chip floats with no base. | subtle | yes: picture check flagged the floating chip. Fix skipped (`picture_fix_skipped: 06`). |
| V18 | 34.2–38.3 | 06 | The laptop's screen touches the new-chat panel's bottom edge. The "20-page report" tag sits between the report and the laptop, under neither. | subtle | no |
| V19 | 38.30 (cut) | 06→07 | The empty "new chat" (glass panel with a red ✕) becomes a phone that already holds two messages. The laptop, the chip and the AI tag vanish. This was the declared `carry: new_chat` bridge. | noticeable | no |
| V20 | 38.3–46.4 | 07 | A report icon hangs in the air on top of the right phone, its base touching the bezel. | noticeable | yes: picture check said "document icon hangs in the air". Fix skipped. |
| V21 | 44.1–46.4 | 07 | "Put it back in the chat" is not shown. No "I don't eat meat" bubble comes back in, and the grey bar stays above the window. Only the rim turns teal and the steak becomes ramen. | noticeable | yes: picture check said "'Put it back in the chat' is not shown" (`partly`). Fix skipped. |
| V22 | 43.2–46.4 | 07 | The traveller cuts in about a third of its frame-4 size under the left phone and only bobs. It does not type the message again. | noticeable | yes, as "appears without arriving". Fix skipped. |
| V23 | 7.35–7.47 | 03→04 | During the hand-off exit, the card slides up through the caption band. The caption "terms." prints over the card's "today's" and "context window" for about 3 frames. | subtle | no |
| V24 | 46.42–47.42 | 08 | Frame 7's last caption, "put it back in the chat.", stays over the close's logo for about 1 s. | subtle | no |
| V25 | 0–4.9 | 02 | The message column stays a lighter strip above the window's top edge, which undercuts "past the edge the AI sees nothing". At the zoom-2 close (1.5–2.97 s) the window loses its corners, and its rim becomes a bare line across the full width. | subtle | partly (`matches_line: partly`); not a failure by rule |
| V26 | 10.2–12.35, 15.0–17.9 | 04 | Insert: the phone's screen face is skewed inside its bezel. The right bezel is thick and the screen's bottom-right corner is cut. | subtle | no (cause not confirmed) |

**Counts:** 2 glaring, 11 noticeable, 13 subtle (26 total). 9 were seen by a pipeline check in some form:
- 2 were only warned: V09 (transient scan) and V25 (picture check `partly`).
- 3 went through the fix round and still shipped: V08, V12 and V13.
- 4 were never sent to a fix: V17, V20, V21 and V22.

The other 17 were caught by no check.

## Root causes

### Class A: a declared continuity bridge is trusted, never verified (V01, V19; V15 and V22 are the same "redrawn per shot" kind)
- **V01:** `assets/frames/04-analogy.js:23` frames the steak close with `CAMERAS.close` from `assets/world/world.js:285`. It never calls `carry()`, so the phone lands wherever the lens puts it. Frame 5 does honour the box: `assets/frames/05-payoff.js:80` (`phone(150, 700, { w: 370, h: 750 })`). But it redraws the phone with `glass.js phone()` and draws only the PAIR_AT bubbles from message 1 (`05-payoff.js:62-79`). The storyboard's state line ("messages in the chat: a tall stack … (4, 5)"; steak "stays (5)") is not used, and neither is world.js's `PHONE_STATES` table.
- **V19:** `assets/frames/06-example.js:38,186` tags `new_chat` with `carry()`. `assets/frames/07-tie.js:46-62` builds its own `newChat()` with two bubbles and never calls `carry()`.
- **Why no check caught it:** `assets/kit/try.mjs:2467-2475` `edgeCutProblems` returns `[]` when the two sides name different subjects (frame 4's last shot names `traveller`, frame 5's first is a phone crop). It also *exempts* any cut with a declared carry (via jumpCutProblems' bridge exemption). So the cuts where the storyboard promises continuity are exactly the ones never measured. Nothing checks that the carried element's box, look or state on side B matches side A.
- **V15:** `06-example.js:109` (`P_ROWS` has 5 rows) and `06-example.js:144` (`A_ROWS` has 3 rows): each shot builds its own copy of the chat window with independent counts and sizes.
- **V22:** `07-tie.js:92` calls raw `critter(…, { s: 0.9 })` instead of the world's LENS traveller, so the character's scale has no link to frame 4.
- **Class fix:**
  1. Make `edgeCutProblems` *verify* a declared carry rather than exempt it. On both sides of a carry cut, read the tagged box (`carriedBoxes(svg)`, `shots.js:918`) and fail when it is off the declared box by more than about 8%, or missing on either side.
  2. Add a state-continuity check: an entity's countable state (message count, reply, `out`) at the end of frame N must equal its state at the start of frame N+1, per the storyboard `states:` line or world.js `STATES`.
  3. Builder rule (frame.md § Carry): both frames of a declared bridge must draw the element through `carry(…)`, and the carried state must come from world.js `PHONE_STATES` / `STATES`, never be re-invented.
  4. In a frame, one entity is built once and re-framed per shot, not rebuilt per shot.

### Class B: held, resting and nested things have no contact or clearance rule (V02, V03, V10, V11, V12 placement, V18, V20)
- **V02/V03:** `assets/world/world.js:31` places the phone at a fixed world point "held up beside the traveller" (`[-47, 233, 36]`). The traveller only *reaches* toward `PHONE_GRIP` (`world.js:38,206`). In `04-analogy.js:48-51` the recoil key (`recoil: PHONE_LOOK, lean: -6`) moves the hand away, the phone stays put, and the blend sweeps the arm across it. The kit has a `hold`/`carry` intent (frame.md:492) that parents a prop to the hand; the scene builder used a free-standing prop plus `reach` instead.
- **V10:** `world.js:112-114`: the tag is a paper quad joined by a 0.6 cm wood-shade string that disappears at wide scale.
- **V11:** `05-payoff.js:58,66,80`: the phone's right edge is x=520 and the window's left is x=538.
- **V12:** `05-payoff.js:96,109`: the grey chip sits one PITCH above slot 0, which leaves 18−14 = 4 local units above the rim. The 7 px rim stroke and glow eat that, and the chip is drawn outside the clip (`+ grey`), so it straddles the rim.
- **V18:** `06-example.js:174,177`: the panel's bottom is y=1140 and the laptop is placed by its base at y=1345 at size 0.72, so its screen top meets the panel.
- **V20:** `07-tie.js:87`: the report is placed at y=722, and the phone bezel starts at `PY − 10 = 750`.
- **Why no check caught it:** `assets/kit/layout-checks.mjs:267` `uiCollisionProblems` only covers UI *texts* overlapping each other or straddling an icon or button edge. Nothing checks that:
  - a held prop stays within a hand radius of a grip point;
  - a container's child is either inside the rim or clear of it;
  - two separate objects keep a minimum gap;
  - an object rests on something.
- **Class fix:**
  1. Kit: carried props go through the rig's `hold` (`critter` hands), so they move with the hand. `try.mjs` fails a LENS prop that sits in mid-air beside a critter with no `hold`, and fails a hand that leaves a "held" prop.
  2. `layout-checks.mjs` gets `clearanceProblems`, run on every sample, which fails:
     - a drawn box that crosses a container rim (straddling: neither ≥12 px inside nor ≥12 px outside);
     - two sibling objects closer than `MIN_GAP` without overlapping on purpose;
     - an object whose bottom is not on a surface or ground line in a lens picture (floating).
  3. The vision check already sees "floating"; route that to the fix round (see Class G).

### Class C: labels are placed anywhere clear, or drawn empty (V13, V14, V17, V18 tag)
- `assets/kit/layout.js:69-96` `placeText` scores candidates only by overlap cost, then distance, across the *whole safe area*. It has no maximum distance from `near` and no leader line, so when the spot near the object is crowded, the tag lands anywhere clear. Examples:
  - V14: `06-example.js:103`, `nameTag('20-page report', [720, 1565], [rep, lap, W])` ends up at the panel's top-right.
  - V17: `06-example.js:169,207`, the "AI" tags.
  - V18: `06-example.js:202`.
- **V13:** `05-payoff.js:118` draws `glassPanel(100, 1285, 190, 40, …)` as a name plate with no text in it.
- **Class fix:**
  1. `placeText` takes `maxDist` (default about 1.5× the label height plus a gap from the anchor's box). Past that, it returns `clear: false` with a leader, or throws.
  2. A `labelAnchorProblems` check fails a `nameTag` or pill farther than `maxDist` from its entity box (the `entity`/`reg.object` boxes are known).
  3. An `emptyPlateProblems` check fails a glass panel or pill under 80×60 px with no text or icon inside it.

### Class D: story-state beats drawn without their identifying content (V08, V12 "gone", V21, V25)
- **V08:** `04-analogy.js:40` sets `if (t >= 6.95) st.detail = 'bars'; // … no text under the sliding first message` for exactly the shot whose job is to show *that* message leaving.
- **V21:** `07-tie.js:76` passes `detail: 'bars'` for the whole frame. The only legible "I don't eat meat" is a manual overlay in shot 2 (`07-tie.js:82-83`). The resend state (`leftState`, `07-tie.js:64-68`) keeps `out: 1`, so the grey bar stays above the window.
- **V12:** `05-payoff.js:109` keeps the dropped chip parked against the rim instead of leaving it outside and greyed.
- **V25:** `02-define.js:74-76`: the thread backdrop above the edge is only darkened 0.45, so it still reads as part of the column.
- **Class fix:**
  1. Builder rule (frame.md, scene-builder.md): an entity named in a storyboard `states:` transition must be *legible* (its text or tell visible) in the shot cued "on '<word>'" for that transition. Never `detail: 'bars'` on it.
  2. Code check: for each `states:` transition, the snap at its cue must show the entity's tagged box with a text run inside it, and its end region must be the state's region (for example, wholly outside the window's box for "out").
  3. Add `chatScreen({ detail: 'bars', keep: ['first_message'] })` to the kit, so filler stays bars while the hero bubble keeps its words.

### Class E: lighting and scrim code in the kit (V04, V06, V07)
- **V06, a kit bug:** `assets/kit/cast.js:747` rotates the body by `dTilt` inside `TILE_TF`. `bodyRims` (`cast.js:799`, drawn at `cast.js:807` in `figure`, outside the tilted tile) strokes `BODY_D` without `dTilt`, so any leaning or tilted critter gets a rim band offset from its body.
  - Fix: apply `rotate(dTilt 100 110)` inside `TILE_TF` (or pass `dTilt` into `bodyRims`).
  - Fix: add a kit test that the rim path's bbox equals the body's bbox at tilt ≠ 0.
- **V04:**
  - `.hyperframes/caption-skin.html:129` has `SCRIM = [[12.723, 19.281]]`. `assets/kit/caption-scrim.mjs` measures clashes and offers only a *white* gradient with ink text.
  - `assets/kit/mount.mjs:154-159` `darkWindows` switches to light ink only by the frame's declared `ground` (`DARK_GROUNDS`, `mount.mjs:35`). Frame 4 is ground `room`, so its dusk shots (light: `evening`, `04-analogy.js:45`) keep dark ink and get a white fog band.
  - Fix: decide the ink per caption page from the *measured* luminance in `BAND` (caption-scrim already samples it). Over a dark band, use paper ink and a dark scrim, never a white scrim.
- **V07:** `world.js:151-154` draws the lamp's light as flat `quad`s at opacity 0.14–0.22 with hard edges, which `kit/light.js:27` forbids ("every light has a visible or stated source"). The pools stay when the lamp is off-frame.
  - Fix: a world rule plus a check: light shapes come from `light.js` (`glow`, `lightWedge`, soft edges) tied to an `entity` source, and a light whose source box is off-frame in a shot is dropped or softened.

### Class F: connectors and scrolling content have no z-order or crossing rule (V16, the V08 rim overdraw)
- **V16:** `06-example.js:161,166`: `route([top, target])` and `writeBeam` are drawn *after* `chatWindow(...)`, which contains the rows and the reply pill, and their straight paths cross both. `assets/kit/glass.js:884` `route()` has no `avoid` option.
- **V08 overdraw:** in the insert, the bubble stack is drawn over the window rim, not clipped under it. The rim belongs above the scroll.
- **Class fix:**
  1. `route()` gets `avoid` boxes (bend around them) and an `under` flag. A `connectorCrossingProblems` check fails a route segment that crosses a text run or a card that is not its endpoint.
  2. Kit rule: a frame or rim that represents the window is always drawn last, above its content.

### Class G: pipeline gates let flagged frames ship (V08, V12, V13, V17, V20, V21, V22, V09)
- `lib/explainers/render/job.ts:718`: only `matches_line === 'no'` counts as a failure. The three "the story's turn is not shown" findings (04, 05, 07) were all `partly`, so they never count on their own.
- `lib/explainers/render/picture.ts:40-43,52-60`: 06 and 07 scored risk 1 (`frameRisk`, `picture.ts:28-35`; `RISKY_AT = 2`). The extras slot is capped at `PICTURE_EXTRA_FIX_MAX = 2` and was spent on 05 and 02. So 06 and 07, both with "floating" plus "vanished", were skipped (log: `picture_fix_skipped ["06-example","07-tie"]`).
- `job.ts:856-876`: after one fix round the re-check is written and the reel ships, whatever it says. 04 and 05 still read `partly` after their fix.
- The check sees 2–6 stills per frame (`picture-check.json`), so short or mid-shot errors are invisible to it: V02, V14, V16, V23 and the 1.2 s V13.
- `lib/explainers/render/build.ts:744-753`: `transientNet` is post-render and warning-only.
- `try.mjs all` exited 1 in both build passes, and the build still continued: the 92 frame-3 set-lock errors flag the code-built hand-off card for missing room dressing.
- **Class fix:**
  1. Count `matches_line: partly` as a failure when the `why` names a storyboard `states:` step.
  2. Take one still at every storyboard cue ("on '<word>'"), not only shot starts.
  3. Rank extras by severity: floating, vanished and an unshown state change beat jump-cut-only notes. Raise the cap to cover every frame with 2+ kinds.
  4. Allow one more targeted fix when the re-check still fails the same item.
  5. Exempt code-built frames (3, 8) from set-lock, so the try exit code means something again.

### Class H: caption timing ignores frame and transition boundaries (V23, V24)
- **V24:** `.hyperframes/caption-skin.html:134` `HOLD_AFTER = 1.2` holds a page 1.2 s after its last word, even across a frame boundary. Frame 7's last word ends at 46.221 and the close starts at 46.421, so the page stays to 47.42 over the logo.
  - Fix: clamp each page's end to its frame's end (`caption_groups.json` already carries `frame`).
- **V23:** the hand-off exit (`assets/kit/handoff.js:216-298`, `sheetExit`) lifts the card's sheet through the caption band. caption-scrim samples every 0.5 s (`STEP`), so a 3-frame crossing is never measured.
  - Fix: hide captions for the exit's duration, or keep the card below `BAND` (y ≥ 542) during the exit.

### Class I: set coverage (V05)
- `world.js:248` builds `frontRoom` with `h: 270`. `CAMERAS.wide` (`world.js:281`: `pos z 240, fov 40, cy 510`) sees above the wall, so bare ground shows under the caption.
- **Fix:** a `setCoverageProblems` check in a lens shot fails a band of ground (no `env`) above the back wall inside the frame. Alternatively, `frontRoom` extends the wall to the camera's top ray.

### Unconfirmed (V26)
The skewed screen in the insert is likely the phone's face art (`world.js:168-189`, `phoneItem`) not lining up with the slab under the off-axis insert camera (`world.js:287`). Not traced further.

## Shared causes at a glance
- Contact and clearance (Class B): 7 errors. Continuity bridges (Class A): 4. Labels (Class C): 4. Story-state legibility (Class D): 4. Lighting and scrim (Class E): 3. Caption timing (Class H): 2. Connectors and z-order (Class F): 1–2. Set coverage (Class I): 1. Transient: 1. Unconfirmed: 1.
- Class G is not a drawing cause but explains why 9 of the 26 shipped after a check had seen them.
