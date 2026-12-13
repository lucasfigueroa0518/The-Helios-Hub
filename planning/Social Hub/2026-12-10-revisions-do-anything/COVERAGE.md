# Coverage check: every change → the tools that make it (2026-12-10)

Every leaf of `MECE.md` mapped to the tools in `TOOLS.md`. A leaf is covered when some chain of tools makes it on every type that has the leaf (type matrix in `MECE.md`). Sources: `survey-*.md`.

Every chain ends with `render` → `type_checks` → `look`, and a facts change always passes `fact_check`. Those are left out of the table.

Status: ✅ covered with today's code behind the tool · 🔧 covered, but the type needs new code behind the tool · ⛔ cannot be done (outside limit).

| Leaf | Tools | Status and type notes |
|---|---|---|
| 1.1 On-screen text | `set` (exact words), `write` (rewrite) | ✅ headlines/bodies on Carousels, LFD, MD, Field Notes, text on screen. 🔧 stat/quote/note fields (Carousels), cover hook/promise (LFD, MD), fixed lines (closers, hand-offs, AI Events cover), trivia and Real or AI? copy, Drama on-screen words |
| 1.2 Facts | `write` + `fact_check` | ✅ Carousels, LFD, MD, Field Notes (fact gates exist). 🔧 Trivia (trivia-check), Drama (facts check per line). AI Events: facts come from the event listing, so `set` may correct them from the listing only |
| 1.3 Sources, credits | `set`; `find` brings its own credit | ✅ everywhere a credit field exists |
| 1.4 Spoken words | `write` → `voice` | 🔧 Explainers (TTS can redo only missing lines; needs wiring), Drama (HeyGen per line). Downstream pacing, captions and sound sync must re-run (see G3) |
| 1.5 Burned-in captions | `set` (text, look), `time` (timing) | 🔧 Explainers, Drama. Captions are derived from the voice; a voice change rebuilds them |
| 1.6 Instagram caption | `set`, `write` | ✅ Drama, Explainers, text on screen (stored text). 🔧 Carousels (captioner not wired), LFD, Field Notes, AI Events (built by code: see G2). ⛔ Stories have no caption |
| 1.7 Hashtags | `set` | 🔧 every type with a caption. Carousels' "no hashtags" rule yields to the edit (D16) |
| 1.8 Pronunciation | `set` (pronounce map) → `voice` | 🔧 Drama has the map; Explainers needs one |
| 2.1 Photos and images | `find`, `generate`, `browse` | ✅ Carousels, LFD, MD, text on screen. 🔧 Field Notes (pool pick exists, not wired), Drama (harvest/make), Real or AI? (image is the round: use `swap_item`), AI Events (other listing images only). G1: a photo the person supplies |
| 2.2 Video clips | `find`, `time` (in/out), `set` (fit) | 🔧 MD band clips (finder exists; swap refused today), LFD golden video, Drama clips |
| 2.3 Framing | `set` (focus, crop, zoom, contained) | ✅ crop on LFD, MD. 🔧 Carousels focus, Field Notes reframe (code exists, unused), Drama. AI Events posters are never cropped (rule yields to the edit, D16) |
| 2.4 Treatment | `set` (fade, darken, dim, plate); `design` for effects the template lacks | 🔧 most types expose one or two of these; blur/tint/cutout on stills go through `design` |
| 2.5 Graphic elements | `set` (logo, icon, critter direction), `design` (new elements), `generate` | 🔧 everywhere |
| 2.6 Charts, artifacts | `set` (chart data), `design` | 🔧 Carousels has chart/artifact fields; others through `design` |
| 2.7 Generation prompts | `generate` | ✅ text on screen (scene and motion prompts). 🔧 Drama makes, LFD AI cover |
| 3.1 Colors | `set` (canvas, backdrop, grade, look) | ✅ Carousels canvas, MD backdrop, text on screen grade. 🔧 LFD canvas, AI Events look, Field Notes fill/darken. Colors outside a type's set go through `design` |
| 3.2 Type | `set` (span roles, highlight), `design` (sizes outside the template) | 🔧 everywhere |
| 3.3 Layout | `set` (variant, placement, anchor), `design` | ✅ Carousels variant, AI Events rank layout. 🔧 the rest |
| 3.4 Brand elements | `set`, `design` | 🔧 |
| 3.5 Custom design | `design` | 🔧 new tool. Stills: HTML slides (all still types). Explainers and Drama scenes are HTML too. Text on screen is a Python text plate over a clip (see G6) |
| 3.6 Whole-post look | `set` (post level) → `render` all slides | 🔧 LFD canvas, AI Events look, text on screen grade (grade change also needs a new image: `generate`) |
| 4.1 Add/remove/reorder | `arrange` (+ `write`/`find` to fill a new slide) | 🔧 every type. Carousel spreads move as a pair. Trivia is a fixed pair of clips; Explainers' 8 beats are fixed (yields to the edit, D16) |
| 4.2 Cover | `arrange` (choose cover), `set` (cover mode), `generate` (AI cover) | 🔧 Carousels (3 cover options stored), LFD, MD. ⛔ Drama and text on screen have no cover field (G7) |
| 4.3 Story arc | `arrange` + `write` | 🔧 |
| 4.4 Interactive bits | `set` + `fact_check` | 🔧 Trivia (question, options, answer, opponent), Real or AI? (line, proof). The truth of a Real or AI? round cannot change without changing the image: `swap_item` |
| 4.5 Swap the item | `swap_item` | 🔧 every pool-based type. Real or AI? swaps keep 50/50 |
| 5.1 Voiceover | `voice` | 🔧 Explainers, Drama |
| 5.2 Music | `score` (track, mood, volume), `time` (start, stop, change, drop) | 🔧 Explainers, Drama, Trivia (fixed track today). ⛔ text on screen: Instagram plays its song from the start; only the song and the volume mix can change |
| 5.3 Sound effects | `score`, `time` | 🔧 Explainers, Drama, text on screen hook sound |
| 5.4 Mix | `score` | 🔧 |
| 6.1 Length | `time`, `arrange` | 🔧 Explainers, Drama. Text on screen clip length is set by the video model's options (G6) |
| 6.2 Pacing | `time` | 🔧 Explainers (pace step), Drama (pause_after, tempo) |
| 6.3 Sync | `time` | 🔧 word anchors exist in Explainers and Drama |
| 6.4 Transitions | `set`/`time` | 🔧 Explainers allows only cuts (yields to the edit, D16, but the kit needs other transitions built); Drama |
| 6.5 Animation | `set` (camera move, critter beats, motion prompt), `generate` (new clip motion), `design` | ✅ text on screen motion. 🔧 the rest |
| 6.6 Opening effect | `set` (hook type, timing), `score` (its sound) | 🔧 text on screen |

## Result
- **Every leaf has a tool chain.** No leaf needs a tool outside the five families. The toolset is collectively exhaustive.
- **Two real outside limits (⛔):** text on screen music timing (Instagram attaches the song), and Stories captions (Instagram Stories have none). Drama and text on screen have no cover field today (G7, fixable).
- **Most work is 🔧:** the tool exists in the design, but each type needs its code plugged in behind it.

## Gaps found
- **G1 A photo or clip the person supplies.** No tool takes "use this image / this link". Needs `find` to accept a given link or upload (credit and licence still checked), and the box to accept an attachment.
- **G2 Captions built by code.** LFD, Field Notes and AI Events rebuild the caption from the slides; a later rebuild would wipe a hand edit. A caption edit marks the caption as hand-set so rebuilds keep it.
- **G3 Knock-on steps.** A voice change moves timing, captions and sound sync; a slide change can move a mosaic tile or the caption. `render` must run each type's downstream steps, not only draw.
- **G4 No single-post rebuild.** Field Notes, Trivia, Real or AI? and Drama (beyond the caption) have no isolated rebuild today. Each needs one before any tool works on it.
- **G5 Video working files.** Scene-level tools need them (D17: 7 days).
- **G6 Text on screen has no layout to redesign.** Its words are drawn by a fixed text engine over the clip; `design` there means a custom text plate. Clip length is limited to what the video model offers.
- **G7 No cover field** on Drama and text on screen. Instagram picks a frame; adding a cover choice is new code.
