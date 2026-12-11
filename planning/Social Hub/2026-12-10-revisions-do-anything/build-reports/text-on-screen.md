# Build report: text on screen kit (`reels`)

Status: **DONE_WITH_CONCERNS** (2026-12-10). Nothing committed, no live calls, no DB writes, no schema applied.

## What was built
`textOnScreenKit` (and `createTextOnScreenKit(deps)` for tests) per CONTRACT §4.

- **Recipe / view** (`recipe.ts`): words + full-story cue, text plate, opening hook (type, timing, sound), grade, scene prompt + background, motion prompt + clip, caption (text, call to action, Helios line, viewer stake, sources), hashtags, Instagram song + two volumes, cover (`cover_at_ms`, `cover_url`). 19 paths.
- **Draft model.** Fields the video shows (words, cue, plate, hook, grade, scene, motion) go into a draft stored on the reel; `render` commits them in one guarded write, so the stored words never disagree with the stored video. Free fields (caption, hashtags, song, volumes, cover) are written at once.
- **B tools** (no model): `set` on every path; `arrange {op:'cover'}` (other ops → `notForThisType`, one clip); `time` for the hook pattern (always at 0) and the cover frame. Music timing → `notForThisType` with the Instagram note. `set` on `look/grade`, `scene/prompt` or `motion/prompt` marks a new still and/or clip as needed. `render` makes them, and `set`'s `estimateUsd` prices that work (≈$0.70 / $0.42).
- **C tools:** `write` (the reel's copy writer, with the brief as its own note after the cached prefix); `generate` image (scene writer → image model → band check → new clip) or clip (motion writer with the brief → video model); `find` with a link or upload (G1) → fit to 9:16 → new clip (a query alone → `notForThisType`); `score` music (pick/query, optional `level_db` → volume), mix (`level_db` → song or clip volume), sfx (hook sound: auto / none / another effect's sound, same timing); `design` (G6).
- **G3:** `render` re-lays the words, re-stamps the hook and re-muxes its sound over the clean clip. It reuses `relayPlate` when the reel has the house plate and the auto sound, and the same steps otherwise.
- **New file names:** `render` always writes new names: `<video>/reel.rev<id>.mp4`, `raw.rev<id>.mp4`, and a new `<visual id>/frame.png` in a new `visual_jobs` row. Old files and rows are never touched (this follows the coordinator's rule).
- **G6 `design`:** the brief is a JSON object of text engine settings: `center_y`, `font_px`, `line_height`, `text_width_px`, `max_lines`, `max_chars_per_line`, `stroke_px`, `fill`, `stroke`. `{}` returns to the house plate. They are validated against limits and drawn by the real text engine through `engine.py --spec` (the house spec.json with these values laid over it, plus absolute font paths). Words placed off the checked band, or custom ink colours, are reported as soft set-asides.
- **G7:** `cover_at_ms` and `cover_url` are stored on `reels.video_jobs`.
- **Checks:**
  - `factCheck` (hard): every number and every quoted phrase in the words, caption, call to action and stake must be found in the idea's source headlines and bodies.
  - `typeChecks`: text artifacts and a draft not yet rendered are hard. The rest is soft, using the copy stage's own `checkCopy`: word range, stake length, caption length and fold, 3–5 hashtags, dashes, links, first person, unknown sources. Also soft: plate off band, custom ink, and a song already used that day.
- **Snapshot / restore:** the snapshot is the whole recipe plus the file list. Restore writes it back in one guarded write: words, caption, pointers, hook, plate, cover, mix and draft. If the still differs, it inserts a copy of the old frame row; if the song differs, it inserts a new pick row. So the comparison is by `recipeKey`, the recipe content without those row ids. That copying is deliberate: it keeps the idea's newest frame row correct for the reels page.
- **`unschedule`:** reuses the old path's function. **`view`:** a signed link to the frame or background, or a frame grabbed at `at_ms`.

## Files
- `lib/revisions/kits/text-on-screen.ts`: the kit, its guide, and `textOnScreenKit`.
- `lib/revisions/kits/text-on-screen/recipe.ts`: types, `effective`, view, plate design, record helpers.
- `lib/revisions/kits/text-on-screen/store.ts`: SQL: read, status, blocker, one guarded save, sources, songs.
- `lib/revisions/kits/text-on-screen/media.ts`: `makeMedia` (paid steps, injected), `composeReel`, the meter wrapper, prices.
- `lib/revisions/kits/text-on-screen/checks.ts`: fact check and type checks.
- `lib/revisions/kits/text-on-screen/live.ts`: live deps. They reuse `liveTextOnScreenDeps` and add the custom-plate engine call, the copy writer, sharp 9:16 fit, signing and ffmpeg frame grab.
- `db/revisions_kit_text_on_screen.sql`: additive columns on `reels.video_jobs`: `cover_at_ms` (with a range check), `cover_url`, `mix` jsonb, `revision_state` jsonb. **Not applied.**
- `tests/revisions-kit-text-on-screen.test.ts`

## Tests
`npx tsx --test tests/revisions-kit-text-on-screen.test.ts`: 16/16 pass. They run offline on PGlite with the real reels and spine schemas plus the kit SQL; every model, ffmpeg call and storage call is stubbed.

Covered:
- coverage of every leaf;
- B tools change only the addressed field;
- words → draft → render (plate + hook + sound, new names);
- words that don't fit are refused with nothing written;
- locked reel;
- snapshot → changes → render → restore round trip;
- grade via `set` calls no model and `render` makes the media;
- generate clip;
- score music, volume and sfx, plus the outside limits;
- hook timing;
- design;
- cover;
- hard and soft checks;
- find with an attachment;
- write.

The old path's `tests/revisions-text-on-screen.test.ts` still passes (27/27). `tsc` shows no errors in these files. Errors exist elsewhere, in `kits/carousels.ts` and `tests/revisions-box.test.ts`, which belong to other builders.

## Stubbed / not done
- **Custom plate not run against the real engine.** It is untested end to end here: the local `python3` has no numpy. The shape of the `--spec` call was checked against `engine.py`'s CLI (spec loaded, then the profile applied). It needs one free local run on the worker, which has the engine's venv.
- **`design` takes settings, not prose.** A brief in prose returns `bad_args` listing the keys. The agent is expected to translate. No model call was added.
- **`score music` has no automatic re-pick.** It needs `pick` or `query`; it does not re-run the Jev song pick.
- **Copy writer estimate:** `COPY_WRITER_USD = 0.08` is a placeholder. Image and writer estimates reuse the old path's placeholders.
- **Draft left behind.** If a message ends without `render`, the draft stays on the reel. Undo clears it; the next message's view shows it as pending.

## House rules / survey notes
- The survey's "Instagram song: choice + two volumes" is right, but the volumes are one house-wide setting today (`reels.settings 'mix'`). A per-reel volume needs the new `mix` column and a publisher read (below).
- Song rule "one song per reel per calendar day" (D-200) is kept as a soft set-aside.

## Needs from others
- **Core (publisher):**
  - Send `cover_at_ms` as `thumb_offset` and `cover_url` as `cover_url`, reading `reels.video_jobs` in `lib/reels/music/publish.ts` / the reels publisher.
  - Read `video_jobs.mix` (`{audioVolume, videoVolume}`) before the house mix in `publishReadiness`.
- **Core (registry):** register `textOnScreenKit` in `lib/revisions/kits/index.ts`.
- **Tommy:** OK to apply `db/revisions_kit_text_on_screen.sql`. The kit can't save anything until then: `revision_state` holds the draft. It reads fine without the columns.
- **Worker:** after merge, redeploy the social worker (revisions run there). The kit uses the worker's text engine venv, ffmpeg and sharp.
