# Build report: Slides B (AI Events, Field Notes)

Status: **DONE_WITH_CONCERNS** (the concerns are listed below; none blocks the kits).

## What was built

Two kits per CONTRACT §4, each with a full `RecipeView` and every tool its leaves need. No live call, no DB write, no schema applied, no git, no worker deploy.

### AI Events (`aiEventsKit`, vertical `ai_events`)
- **Recipe:** the stored render (slides by stable id `s1…`, kept in the slide JSON), caption + `caption_locked`, look, `event_ids`, `cities` picks, slide JPEGs. Paths: `post/look`; `slides/<id>/<field>` for every role's fields (cover lead/lit/week/cta; rank rank/when/title/host/place/icon/image/layout/treat; tease; closing; every slide alt_text and custom_html); `caption/text|hashtags|locked`.
- **set / arrange (B, $0):** every stored field; add (rank from the week's pool, tease, cta, cover, custom), remove, move, duplicate, cover. Split and merge say `not_for_this_type`.
- **write ($0):** the type has no model, so `write` re-runs the type's own code builders: a rank slide's words from its event listing (`eventRow`), the cover/tease/closing copy, or the caption (`buildRankedCaption`).
- **find ($0):** another listing image for the event (`imageCandidates`, the same lookup as today's description), or a given link/attachment (G1, sets aside "own listing poster").
- **swap_item ($0):** another event from `ai_events.pool` for the week and city (best pool rank not on the post, or one matching `topic`/`url`); `event_ids` and the stored picks follow; a used poster (20-day ledger) is dropped with a note.
- **design (paid, ~$0.08):** one cached Claude call (tools → system cached; slide + brief uncached) returns an HTML fragment with `{{poster}}`; refused if it has a script, handler, outside URL or unknown placeholder.
- **Checks:** fact check (hard) — each event slide's day/time equals the listing's `eventWhen`, and the words and numbers of title/host/place come from the listing text; the cover's count and week come from the post's data; caption numbers come from the count or the listings. Type checks — soft: copy limits, no emoji or "!", rank order, poster cropped by a custom design (D16), look repeated within 2 posts, #1 named in the caption, 4–6 hashtags, cover first; hard: >10 or <2 slides, caption >2200, unsafe custom design.
- **render:** redraws only touched slides (all for a structure or look change, plus any slide with no file), one-slide posts through `storeSlideJpegs` with the fit check, to `<slug>/s<NN>-v<render_version>` (a new file every render; old files untouched); a custom slide is drawn from its HTML. Then the caption is rebuilt from the picks unless locked (G2/G3), and the row saved through `updatePostRender`.

### Field Notes (`fieldNotesKit`, vertical `field_notes`)
- **Recipe:** slides (kind, photo, blocks) with extras stored on each slide: stable id, the tip behind a tip slide, its caption `name` and `tryIt` (read back from the caption's how-to-try lines on posts made before this kit), the reframe, a darkening or text-colour override, a custom design, a supplied photo link. Plus `tip_ids`, caption + lock, slide JPEGs, and each tip's status (so Undo also gives back tip statuses).
- **set / arrange (B, $0):** every field (cover hand/headline; tip label/headline/body/name/try_it; follow hand/handle; photo, frame_zoom/x/y, darken, text_color, custom_html on every slide). A name/try_it change rebuilds the unlocked caption. Arrange: add (empty tip or custom slide, photo from the type's pick), remove, move, duplicate, cover.
- **find ($0):** the type's own pick (`photos/pool pickReplacement`: cover → people photo, tips spread kinds, rest rule) with the **unused reframe code wired in**: each candidate is planned at the centre crop and then at the reframes (zoom 1.15, shifted) before the next photo; the chosen frame is stored and `render` passes `preparePhoto(photo, frame)` as `PlannerDeps.prepared`. A kind named in `query` is honoured even for the cover (face rule set aside, soft). A link or attachment (G1) is stored as `photoUrl`.
- **write (paid ~$0.12 for a tip, $0 otherwise):** a tip slide goes through the type's Writer for one tip (its own cached request; the brief and current words go in the uncached suffix only) and the free numeral/command gate; the cover headline uses `pickCoverHeadline` (code); the caption is rebuilt by code.
- **swap_item (paid ~$0.12):** another waiting tip (unused seeds, then selectable scored tips; or by source link) written by the Writer; tip statuses move (new tip `drafted`, old tip back to `candidate`).
- **design (paid ~$0.08):** as AI Events, with `{{photo}}`.
- **Checks:** fact check (hard) — the type's own gate: the free numeral/command check against each tip's source, then (only if it passes) the model claim check (`modelFactCheck`); a tip slide with words but no tip fails; caption numbers must be in a tip's source. Type checks — soft: cover photo shows our faces (non-people, supplied, or `cover_no_face`), 3–6 tip slides, cover first, photo once per post, white text, darkening over the cap, reframe zoom over 1.15, emoji/"!", headline present, the four fixed hashtags; hard: >10 or <2 slides, caption >2200, unsafe custom design.
- **render (G4, the single-post rebuild):** redraws only touched slides (all on a structure change, plus any slide with no file) through the type's planner and renderer (`planSlide` with face detection + `prepared` reframe, `renderSlide`), applies a hand-set darkening (`darkenPhoto`) or off-black text, stores to `field-notes/<slug>/r<render_version+1>/slide-NN.jpg` (a new folder every render; old files never overwritten), refreshes the stored blocks, fit and render problems for the redrawn slides, stops if a brand font did not load, then rebuilds the caption unless locked.

Both kits: each tool re-reads the row, changes a copy, saves once with a guarded UPDATE (status `review` only; Field Notes also checks `render_version`); `generate`, `time`, `voice`, `score` return `not_for_this_type`; every live dependency is a lazy import.

## Files

New, all owned by this brief:
- `lib/revisions/kits/ai-events.ts` — `createAiEventsKit(deps)`, `aiEventsKit`
- `lib/revisions/kits/ai-events/common.ts` — shared helpers (paths, results, metered client, design call and safety check, custom-slide document, HTML→JPEG)
- `lib/revisions/kits/ai-events/recipe.ts` — read, recipe, fields, view, caption lock
- `lib/revisions/kits/ai-events/checks.ts` — fact and type checks
- `lib/revisions/kits/ai-events/live.ts` — live deps (render, listing reads, pool, poster ledger)
- `lib/revisions/kits/field-notes.ts` — `createFieldNotesKit(deps)`, `fieldNotesKit`, `fieldNotesTypeProblems`
- `lib/revisions/kits/field-notes/recipe.ts` — read (extras seeded), fields, view, caption
- `lib/revisions/kits/field-notes/write-one.ts` — one tip through the type's Writer + free fact gate
- `lib/revisions/kits/field-notes/live.ts` — live planner/renderer, photo bytes, guarded link fetch, upload, sign
- `db/revisions_kit_slides_b.sql` — `caption_locked` on `ai_events.posts` and `field_notes.posts` (additive, idempotent; **not applied**)
- `tests/revisions-kit-ai-events.test.ts`, `tests/revisions-kit-field-notes.test.ts`

## Tests

`npx tsx --test tests/revisions-kit-ai-events.test.ts tests/revisions-kit-field-notes.test.ts`: **29 pass, 0 fail** (15 AI Events, 14 Field Notes). PGlite with the real schema files + the kit SQL; every model, renderer, storage and listing read is a stub. They cover: leaf coverage against `TYPE_LEAVES`/`LEAF_TOOLS`; set changes only the addressed field; bad paths refused with no change; G2 lock kept through edits and render, unlock rebuilds; the pre-migration lock failing clearly; snapshot → change → restore equal (recipe, files, Field Notes tip statuses); render redraws only touched slides to new versioned names (and all slides on a structure/look change); hard facts vs soft house rules; swap_item; find with a reframe and with a given image (G1); write through the Writer and its fact gate; design metering and the unsafe-design refusal; not-for-this-type tools; posts out of review untouched.

`npx tsc --noEmit -p .`: no errors in these files.

## Not done / stubs

- No live run (Rule 1). Real render, planner, listing images, the design model and the Writer are untested beyond their stubs; a human click on a real post is the first real run.
- AI Events `write` is code only (the type has no copy model). Exact words go through `set`.
- Field Notes `write` uses the Writer's prompt, which is written for 3–6 tips; one tip with a "this is a revision of one slide" note in the uncached suffix. No Editor pass on a one-slide rewrite.
- Field Notes `render` applies changed cover/follow hand lines by swapping the text into the planner's block; the planner does not re-measure that line (it always plans its own fixed hand text).
- Supplied-photo fetch (Field Notes live) refuses non-https, private addresses and redirects, caps at 25 MB.

## Concerns, and survey/house-rule facts that were off

- **Field Notes fact check is paid.** The type's own gate is the free check then the model claim check; the kit's `factCheck` runs the model check whenever the free one passes (one call, about $0.02). It is metered through `ctx.meter`, but it is not in any tool's `estimateUsd`, because the engine calls `factCheck`, not the tool. The engine/cost UI should count it when a Field Notes change sets `factsChanged`.
- **Poster ledger for AI Events** reads the pending ledger without excluding this post's own content item (the dep has no item id), so a poster already on this post can read as "used". Effect: a soft set-aside note on `find`, or a dropped poster on `swap_item`/`add rank` only for an event already on the post (never the case for a new one).
- Survey said Field Notes stores name/tryIt per slide; it does not (they live only in the caption). The kit stores them on the slide from now on and reads them back from the caption for older posts.
- `listPool` lives in `lib/field-notes/photos/read.ts`, not `photos/store`.
- The shared helpers sit in `lib/revisions/kits/ai-events/common.ts` and Field Notes imports them from there (both are my files). If Core wants a shared kit-helpers module, it can move them.
- The custom-slide page uses a `#000` backdrop behind the 1080x1350 frame (only visible if a design leaves the frame transparent), like `storeSlideJpegs`' flatten.

## Needs from others

1. **Core (`lib/revisions/kits/index.ts`):** register `ai_events: aiEventsKit` (from `./ai-events`) and `field_notes: fieldNotesKit` (from `./field-notes`). Refs keys used: `aiEventsPostId`, `fieldNotesPostId`.
2. **Tommy:** apply `db/revisions_kit_slides_b.sql` (adds `caption_locked`). Until then the kits read the lock as false and a hand caption edit fails with a clear note naming the file; nothing else needs it.
3. **AI Events owner (`lib/ai-events/run.ts`, G2):** the weekly rebuild of an existing post (around line 257, `const saved = { …, caption: render.caption, … }` then `updatePostRender`) must keep a locked caption. Exact change: read `caption_locked` and `caption` for `own` (extend `weekPost` in `lib/ai-events/store.ts` to select `coalesce((to_jsonb(p) ->> 'caption_locked')::boolean, false) AS caption_locked, caption`), then use `caption: own?.captionLocked ? own.caption : render.caption`. Field Notes has no rebuild of an existing post, so nothing is needed there.
4. **Engine/UI:** the Field Notes model fact check cost (above) when showing estimates.
