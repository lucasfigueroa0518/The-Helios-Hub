# Build report: Stories kits (Morning Download `stories`, AI Trivia `ai_trivia`, Real or AI? `real_or_ai`)

Status: **DONE_WITH_CONCERNS** (2026-12-10). Nothing committed. No live calls, no DB writes, no schema applied, no worker deploys.

## What was built
There are three kits, built per CONTRACT §4. They share one recipe and one store in `lib/revisions/kits/stories/`.

### Shared pieces
- **Recipe:** the `stories.sets` row plus its `stories.frames`. Each element id is the frame uuid, plus post-level elements on AI Trivia (`question`, `critter`, `sound`).
- **Writes:** each is one guarded CTE statement (set status `ready` and payload unchanged). It updates, deletes and inserts frames by id.
  - A reorder parks seqs at +1000, then normalises them in a second statement, because of UNIQUE(set_id, seq).
  - A write refuses any frame that has already gone to Instagram.
- **`set`:** the listed fields, plus the raw fallback `frames/<n>/copy/<key…>` (D1). Changing a frame's role is refused.
- **`design` (D5, D6):** one cached Sonnet call writes a 1080×1920 transparent HTML layer, stored as `copy.overlay`.
  - `render` turns it into a PNG and lays it over the still. On AI Trivia, ffmpeg overlays it on the clip over `from_ms`–`to_ms`.
  - Each design records a set-aside for the frame template's fixed design.
- **`find` (G1):** takes `url` or `attachment_id` on Morning Download. On the other two types, `find` is `notForThisType`.
- **New file names:** `render` always uploads to `…/<seq>-<role>.rev<id>.<ext>` and never overwrites or deletes the old file (coordinator rule).
- **Snapshot / restore:** the whole recipe, written back through the same guarded write. Pool rows that a swap marked used are opened again on Undo.
- **`unschedule`:** reuses `unscheduleSet`.
- **Live deps:** `stories/live.ts`, all lazy imports. They reuse `liveStoriesDeps` (heldPhotos, sourceText, factCheck, rewrite, findPhoto, unschedule), `meteredNewsCreate` / `meteredNewsPhotos`, `writeStructured` (cached), `bandPhotoFor`, `liveStoryVideo`, `renderTriviaClips`, `writeReveal`, `openPool` and `readRoaHistory`.

### Morning Download (`storiesKit`)
- **Fields:**
  - every frame: backdrop
  - opener: date, `promise/0–2`
  - story: headline, source verb and name, layout (photo or type), photo focus (crop), contained, credit
  - band clip: `video/seconds`, `video/volume_db`
- **`arrange`:** cover (which story leads the opener's peek), add, remove, move and duplicate. `payload.stories` and the photo log stay aligned.
- **`find`:**
  - a photo: a query hint, or a url or upload fetched, size-checked and band-fitted with a credit
  - **a band clip**, when the target path names video or clip: the video finder, or the given clip link
  - It excludes photos that are held, already on the set, or were turned down before.
- **`write`:** the news writer, with the brief as its instruction.
- **`swap_item`:** one story frame, from a passed-over story, a topic or a url, then source → writer → photo.
- **`score`:** mix only (the clip's level).
- **Captions:** not offered, because Stories have none.
- **`render` (G3):** recomputes the opener count and peek, the payload headlines and the photo log; redraws touched frames and the opener; and recomposes band-clip MP4s, applying `volume_db` when it is set.
- **Hard checks:** the fact check against the article; the source name must match the story's outlet; an empty story; the opener count.
- **Soft checks:** length, 2–5 stories, duplicate photos, closer last.

### AI Trivia (`aiTriviaKit`)
- **Question copy:** question, options, correct and answer line are written to both clips and to `payload.trivia.q` at once. The opponent's label is editable; its pick is not.
- **Critter:** spot, body, head, hand, and per-beat mood, motion, state, lookAt and point.
- **`write`:** the series' rewrite prompt (trivia-shorten), with the brief as the problem.
- **`swap_item`:** a new pool question (best open one or a topic match). It must pass the trivia check, then the critter is re-directed and the pool row marked used.
- **`score`:**
  - music picks a bed from the sound library
  - sfx places an effect at `target.at_ms`
  - mix sets the show, music or sfx level
- **`time`:** moves music, sfx and critter beats; places or removes the design layer; trims (remove on `question` / `answer`).
- **G4 single-post rebuild (`ai-trivia/edit.ts`):** `render` redraws both clips with `renderTriviaClips`, which keeps its fit, seam, fixed show sound and delivery checks. An ffmpeg pass then applies the extras:
  - mixing: show level, music bed, effects
  - trims: only the question start or the answer end, so the seam holds
  - overlay
  - It also makes new posters. Both MP4s and posters go under new keys.
- **Hard checks:** the trivia check (web search) passes; no "!" or emoji; 2–4 options lettered A–D; answer and opponent pick are options; critter problems; both clips carry the same copy; trims keep the countdown (≥ 3 s) and the reveal (≥ 1.5 s).
- **Soft checks:** 3 options; the 110/32/120 length limits; the fixed show sound alone.

### Real or AI? (`realOrAiKit`)
- **Fields:** round crop (applied to both frames of the round), line (sets payoff `effort`), proof, prompt, cta, payoff, backdrop. `set` refuses truth, round and photo paths.
- **50/50 (hard):** a round's truth is its drawn truth (`payload.roa.rounds[i].truth`), so the edit never chooses it.
  - `swap_item` takes only a pool image of the same truth that passes `candidateProblems`. It excludes game-only images, images already on the set and repeated subjects (twins excepted).
  - `arrange add` draws a new round's truth with the coin (`deps.rand`) and fills it from the pool.
  - `move` and `remove` keep the payload rounds aligned and keep the call to action on the last reveal.
  - `find` and `generate` are `notForThisType`, because an image must carry its provenance.
- **`write`:** the series' reveal writer (`writeReveal`, given the image), with the brief as a note.
- **Hard checks:**
  - each reveal's truth equals the drawn truth
  - the drawn truth matches the image's provenance
  - question and reveal show the same image, in order
  - a proof is present
- **`factCheck` (hard, no model):** an edited proof must name something from the provenance, and a shown prompt must be the one that made the image.
- **Soft checks:** 2 rounds; the line, proof and prompt limits; the call to action only on the last reveal.
- **G4 rebuild:** redraws only the touched frames with the series renderer, plus both frames of a round whose image or crop changed. New keys.

## Files
- `lib/revisions/kits/stories.ts`: `storiesKit`, `createStoriesKit`, `deriveDownstream`
- `lib/revisions/kits/ai-trivia.ts`: `aiTriviaKit`, `createAiTriviaKit`, `triviaCopyChecks`
- `lib/revisions/kits/real-or-ai.ts`: `realOrAiKit`, `createRealOrAiKit`, `roaChecks`, `roaFacts`
- `lib/revisions/kits/stories/recipe.ts`: the recipe, guarded write and field helpers
- `lib/revisions/kits/stories/common.ts`: shared tool machinery, render helpers, design, snapshot and restore
- `lib/revisions/kits/stories/deps.ts`: `StoriesKitDeps`, every outside call
- `lib/revisions/kits/stories/live.ts`: `liveStoriesKitDeps`
- `lib/revisions/kits/ai-trivia/edit.ts`: the trivia edit layer and the ffmpeg pass args
- `tests/revisions-kit-stories.test.ts`
- `tests/revisions-kit-ai-trivia.test.ts`
- `tests/revisions-kit-real-or-ai.test.ts`

No SQL file was needed: everything lives in existing `stories.sets.payload` and `stories.frames.copy` jsonb.

## Tests
`npx tsx --test` on the three files: **24/24 pass** (stories 9, ai_trivia 8, real_or_ai 7). They run offline on PGlite (`openLocalStoriesDb`), and every model, renderer, ffmpeg, storage and pool call is stubbed.

Covered:
- leaf coverage
- B tools change only the addressed field
- snapshot → change → restore equality
- render redraws only touched frames plus downstream frames, under new keys, never overwriting
- downstream steps (opener count and peek)
- hard vs soft checks
- G1 url find and band-clip find
- swap_item on each type
- trivia sound, trims and design pass args
- the 50/50 draw on add, swap and move
- pool marking undone on restore

`npx tsc --noEmit -p .` shows no errors in these files.

## Needs from others
- **Core:** wire `storiesKit`, `aiTriviaKit` and `realOrAiKit` into `lib/revisions/kits/index.ts`.
- **Core / engine:** post-level touches with non-frame element ids (`question`, `critter`, `sound`) on AI Trivia. Trivia `render` always redraws both clips, so this needs nothing special, but the review screen's before/after should treat both clips as changed.
- **UI:** for AI Trivia the before/after compares the poster images. The sound and trims show only in the MP4s.
- **Worker / ops:** the trivia sound pass, the design layer (Playwright) and band-clip refits run wherever `render` runs. They need `ffmpeg` and Playwright chromium on that host, the same as the Stories build worker (`helios-social-worker`). Nothing was deployed.

## Concerns
1. **Trivia sound and trims are a post-process.** The trivia renderer's fixed show sound can't be edited without touching `lib/stories/trivia/render`, so music beds, effects and trims are applied by ffmpeg after it. The renderer's own delivery checks run on its output, not on the post-processed clip.
2. **Music beds come from the explainers sound library.** `explainers/design/sfx/catalog.json` has few or no true music beds; `score music` matches on music, jingle or loop tags. A real Stories music library would be better.
3. **A band clip's fit (crop / blur / vertical) can't be changed in place.** There is no stored source clip to refit from. `find` on the clip's link stores it again with a new fit.
4. **The Real or AI? proof fact check is a token match.** An edited proof must name the credit, place, year, model or dataset; it is not a model check.
5. **Real or AI? `write` without a pool row.** If the round's pool row is gone, `write` builds a minimal pool payload from the round record for the reveal writer. The subject is set as a placeholder; the writer reads the image and truth.
6. **Live paths are typed but never exercised.** No live call was made (Rule 1). The live deps compile, but real behaviour is for a human-run check: design HTML quality, `photoFromUrl`, given-clip `findClip`, and the trivia ffmpeg pass on real clips.
