# Build report: Video kits (Explainers, AI Drama)

Status: **DONE_WITH_CONCERNS** (the concerns are listed below; none blocks the offline build)

## What was built

One shared core and one kit factory serve both video types; each type supplies where its recipe lives, its own
generation code (injected), its downstream steps and its checks.

- **Shared core** (`lib/revisions/kits/explainers/video-core.ts`): the narrated-reel recipe (scenes with spoken lines,
  on-screen words, what each shows, picture beats, length, hold, transition, camera, look, motion, style, pictures,
  custom pieces; voice id, speed and pronunciations; burned-in captions with per-line overrides; music with changes
  over time; sound events; mix; word-pinned syncs; caption and hashtags; cover), its view with stable paths, and the
  B tools as pure functions: `set` (field writes with type checks, read-only ids), `arrange`
  (add/remove/move/duplicate/split/merge/cover), `time` (music actions, sound effects, holds, cuts that refuse to cut
  through speech, scene lengths, word-anchored syncs), the level part of `score`. `planRender` gives the knock-on
  chain (G3): a voice change re-paces, and captions, music fit and sound sync follow it; a frame's look rebuilds that
  frame only; caption and cover render nothing. `commonChecks` sorts hard breakages (unvoiced changed lines, empty
  scenes, caption over the limit, a sync whose word is gone) from soft house rules (transitions, fixed beats, hashtag
  count, length).
- **Kit factory** (`lib/revisions/kits/explainers/video-kit.ts`): turns a type spec into a `RevisionKit`. B tools
  never call a maker; C tools (`write`, `voice`, `score` with a pick or query, `design`, `find`, `generate`,
  `swap_item`) always do. Every change is saved at once through the type's store and mirrored on `ctx.post`.
  `voice` saves the new words first, then records only the lines that need it. `lazyKit` lets the registry import
  a kit without opening a database or loading a client.
- **Explainers** (`lib/revisions/kits/explainers.ts`, `explainers/files.ts`, `explainers/live.ts`): the recipe is read
  from the job's working folder (STORYBOARD.md, SCRIPT.md, audio_meta.json, per-frame events, the bed's choice) plus
  a sidecar (`assets/revision/recipe.json`) for what the build has no file for. Render runs the build's own steps in
  its order: `audio.mjs --missing-only` (changed lines only, pronunciations to a TTS copy) → sync-durations →
  pace.mjs (hand-set lengths and holds win) → frames rebuilt by the Targeted Revisions scene rebuild (or mounted from
  the bank / a custom module) → the bed with its level curve over time (ffmpeg volume automation) → sound.mjs →
  captions.mjs (overrides applied) → mix → assemble-index + transitions → HyperFrames render. `write` is one cached
  Messages call on the job's orchestrator model with the story-design guide as its system prompt. `design` is a brief
  the frame worker follows at render (the scene rebuild's cost, estimated up front). Explainers are drawn, so
  `find`, `generate` and the cover say `not_for_this_type`.
- **AI Drama** (`lib/revisions/kits/reel-ai-drama.ts`, `reel-ai-drama/files.ts`, `rebuild.ts`, `live.ts`): the recipe is
  the newest `writer_draft`, `director_plan`, `inventory`, `post_text`/`post_caption` rows, the folder's
  `sound_cues.json`, and a kit row `revision_recipe`. Writes add rows (append-only). `write` is the type's own
  writer-revise (`reviseScript`, the brief as a story-editor note on the targeted lines); `find` takes a link or an
  upload into the inventory with its credit (G1); `generate` is the production's own make step (drawn, capped at
  $0.40); `design` is a custom piece of code added to `assets/touches.json` for the compiler.
- **G3/G4** (`reel-ai-drama/rebuild.ts`): project files → voice (changed frames only) → pace → compile from blueprints
  (custom pieces added) → assemble → render → contact sheet, stored under `video.rev<id>.mp4` /
  `contact-sheet.rev<id>.jpg` and pointed at by added rows.
- **G5**: `FINISHED_KEEP_DAYS` 1 → 7 in `lib/reel-ai-drama/production/disk.ts`; its test updated.
- **G7**: the Drama cover is `arrange {op:'cover'}` and `set cover/at_ms|cover/url`, saved as a `cover` artifact
  `{ cover_at_ms, cover_url }`; a cover change renders nothing.
- **Versioned files** (the added rule): every re-rendered video and sheet goes under a new key; the old rows and
  files stay. In the folder, the old video, frame modules, voices and tracks are moved aside under dated names,
  never deleted. Undo puts files back and moves files added since aside (`*.after-undo-<stamp>`).
- Without the working folder, every scene-level tool fails with a plain note; the caption (and the Drama cover)
  still change.
- No SQL file was needed: the Drama artifact kinds are free text, and the Explainers kit adds only existing kinds.

## Files

- `lib/revisions/kits/explainers.ts` (exports `explainersKit`, `createExplainersKit`)
- `lib/revisions/kits/explainers/video-core.ts`, `video-kit.ts`, `files.ts`, `live.ts`
- `lib/revisions/kits/reel-ai-drama.ts` (exports `reelAiDramaKit`, `createReelAiDramaKit`)
- `lib/revisions/kits/reel-ai-drama/files.ts`, `rebuild.ts`, `live.ts`
- `lib/reel-ai-drama/production/disk.ts` (G5), `tests/reel-ai-drama-disk.test.ts`
- `tests/revisions-kit-explainers.test.ts`, `tests/revisions-kit-reel-ai-drama.test.ts`

## Results

- `npx tsc --noEmit -p .`: no errors in my files (errors remain in other builders' in-progress files: carousels, stories).
- `npx tsx --test tests/revisions-kit-explainers.test.ts tests/revisions-kit-reel-ai-drama.test.ts tests/reel-ai-drama-disk.test.ts`:
  23 pass, 0 fail. Covered: every leaf has a tool; B tools change only the addressed field; snapshot → change →
  restore gives back the recipe and files exactly; the G3 chain and its order; G4 rebuild steps; G7 cover;
  versioned file names; hard vs soft checks; folder gone; voice records only the changed frame.

## Stubs and live parts not exercised

Offline only: the writer, HeyGen, the music search, the scene rebuild session, render, contact sheet, storage,
picture find/make, the custom-piece designer and the Jev facts check are stubbed. No live call was made. The live
deps import every service lazily.

## Concerns

1. **HeyGen price**: HeyGen returns no per-call price; the voice is metered at an estimate of $0.05 per line (Explainers)
   or per frame (AI Drama). If the cost page carries a real per-character price, swap it in.
2. **Drama per-frame voice** (`reel-ai-drama/live.ts`): the production's `revoiceFrames` is private, so the live voice
   uses `audio.mjs --missing-only` for the changed frames and then applies the production's `voice_tempo` with
   ffmpeg and `scaleWords`. Close to the production's fallback path, not identical to its one-take voice.
3. **Explainers structure changes**: the build treats frames 1, 3 and 8 as code-built by number. Moving or adding frames
   renumbers them, and `transitions.mjs` may not build non-cut transitions. Both are set aside as house rules, but
   the render may not show a non-cut transition until the build supports it.
4. **Double render on a frame rebuild** (Explainers): the scene rebuild renders, then the chain renders again after the
   sound steps. It costs time, not money.
5. **Drama found pictures** are written to `<job>/media/`; the production keeps harvested files relative to the
   harvest folder. Check that compile resolves a revision-added asset's `file` on a live reel.
6. **Facts baseline (Drama)**: the kit keeps the production script's numbers and the lines a revision edited in its
   `revision_recipe` row, so the facts check runs only on edited lines (Jev, a fraction of a cent, not metered
   through `ctx.meter`).

## Needs from others

- **Core (publisher)**: read the newest `reel_ai_drama.artifacts` row of kind `cover` (`{ cover_at_ms, cover_url }`) when
  posting an AI Drama reel (G7).
- **Core (engine)**: the kits update `ctx.post.recipe`, `ctx.post.view` and (after render) `ctx.post.files` in place
  after each saved change, so the next tool in the message sees it. The contract does not say this; please confirm
  the engine reads `ctx.post` and does not keep its own copy.
- **Core (registry)**: wire `explainersKit` and `reelAiDramaKit` into `lib/revisions/kits/index.ts`. Drama scene-level
  work must run where the Drama job folders are (`REEL_AI_DRAMA_JOBS_DIR`, helios-social-worker); Explainers where
  `EXPLAINERS_JOBS_DIR` is (the helios-explainers worker's revisions step).
- **Core (idea swap)**: `swap_item` queues the new render (Explainers `requestRender`, Drama `requestDramaJob`) and
  returns `{ replaces_job_id, … }` in `data`. Handing the slot to the new post when it is ready is the slot code's job.
- **Deploy**: Drama's 7-day folder keep (G5) needs the social worker redeployed (`./scripts/gcp/deploy-social-worker.sh`).
  I did not deploy.
