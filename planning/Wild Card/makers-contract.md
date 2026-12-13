# Wild Card · post generator: the makers' contract (stage 6, part 2)

*Written 2026-12-05 after Lucas looked over the 8 charters ("At a glance these all seem good. I'd
rather review the final posts") and decided: photos and carousels only for now; Opus for the
writing node, Sonnet for the composer and the reviewer. Code is the source of truth for names:
`lib/wild-card/generator/post-types.ts` (types, models, limits) and `maker-prompts.ts` (prompts,
`charterText`). Builds on `generator-contract.md`.*

> **Amended 2026-12-06 by `build-2-contract.md`** (post review 1, G19–G34): working factors, facts-only changes, mixed looks and materials, picture routes, recognized images, critter strips, no forced CTA or mark. Where the two disagree, build 2 wins.

## 1. The flow for one charter

1. **Writing node** (`writer.ts`, Opus): `buildWriterSystem()` cached; user =
   `renderWriterUser(charter)` + the inspiring post's images. Structured output
   (`output_config.format`): `{ slots: [{ frame, element, text }] }`. Validate: exactly the slots
   `writeSlots(charter)` lists, each once, text non-empty. One retry with the errors.
2. **Asset makers** (`assets.ts`, code first), one `MadeAsset` per charter asset row:
   - `Durable asset` → find the file among the look notes' `durableAssets` (match `how` or the
     element against path and `what`); copy it into the post folder; `ready` with its size.
   - `Feed slides and carousels` → `composer` (drawn in the frame's HTML).
   - `Explainers world kit` → a critter still when the kit can draw one in one call (see the
     builder's brief); otherwise `fallback`.
   - Logo bank / cutouts (local manifests, as `lookups.ts` reads them) → `ready` when `how` finds
     a file; otherwise `fallback`.
   - Any other tool → `fallback`, note "not wired yet".
3. **Composer** (`composer.ts`, Sonnet): `buildComposerSystem(KIT_REFERENCE)` cached; user = the
   charter (`charterText(c, ['glance','frames','direction','limits','assets'], words)`), the asset
   list (element · status · path and size, or what to draw, or the fallback), then the inspiring
   post's images. Tool loop with `submit_frames` (`{ frames: [{ n, html }] }`); each submit is
   **validated by rendering** (`render.ts`): a failed render returns the issues as the tool error;
   after `MAX_COMPOSE_ATTEMPTS` the last render ships with its issues as flags.
4. **Caption** (`caption.ts`, Sonnet): `buildCaptionSystem(readHeliosVoice())` cached; user =
   `charterText(c, ['glance','frames'], words)` + the rendered frames. Plain text out. No Helios
   line yet: there is no Wild Card line type, and its wording belongs to the caption voice (open
   for Lucas).
5. **Reviewer** (`reviewer.ts`, Sonnet): `buildReviewerSystem()` cached; user =
   `renderReviewerUser(c, words, caption)` + rendered frames + inspiring post images. Structured
   output: `{ checks: [{ group, check, pass, note }], fixes: [{ to, frame, element, fix }] }`.
   Every charter check and every `STANDING_CHECKS` line gets exactly one result (code checks the
   count and fills a missing one as a failure).
6. **Fix pass** (at most `MAX_FIX_PASSES`): writer orders → writer again (fix mode), then the
   composer again with every composer order added to its user message; re-render; caption again
   only when words changed; review again. The second review's fails, plus render issues still
   present, become `Post.flags`.

## 2. Render (`render.ts` + `frame-kit.ts`)

- `frame-kit.ts` owns the page shell (fonts from `app/fonts/` and Roboto, the look tokens as CSS
  variables, a small set of helper classes, the Helios stage background, line icons as inline SVG
  from the icon set) and `KIT_REFERENCE`: a short plain reference of all of that for the composer.
- `render.ts`: Playwright, local, one browser per run; each frame at `FRAME_W`×`FRAME_H`, device
  scale 1, PNG. It measures, per frame: each charter element present exactly once as `[data-el]`
  (`missing-element`), no unknown `data-el` (`unknown-element`); each words element's text equals
  its words after whitespace collapse (`words-changed`); no element overflowing its box or the
  frame (`overflow`, `off-frame`); no text box within `EDGE_MARGIN_PX` of an edge (`edge`); no
  rendered text under `MIN_TEXT_PX` (`small-text`); every `<img>` loaded (`broken-image`).

## 3. Output and review page

- `.wild-card/labs/posts-<night>[-…]/posts/<briefId>/`: `frame-<n>.png`, assets, `post.json`
  (`Post`). A stub run writes only under `stub-posts-…`.
- `lab.html`: one post at a time with a thumbnail strip; the frames as a swipeable carousel at
  phone width; the caption under it as Instagram shows it; the inspiring post beside it; flags in a
  muted box; Right / Partly / Wrong, a note, copy-all-reviews (localStorage). The charter is one
  click away, collapsed. Local only: third-party Instagram media, never published.

## 4. Script

`scripts/wild_card_post_lab.ts`: `--from <charter lab dir>` (default
`.wild-card/labs/charters-2026-12-05-graded`), `--only <postIds>`, `--stub`, `--cap-usd`,
`--concurrency` (default 3), `--render-only`. `POST_RUN_ESTIMATE_USD = 0.9`; live without a cap
throws the estimate before any call. Per-post checkpoints; a failure is saved and retried next run.

## 5. Acceptance

- Typecheck clean; `tests/wild-card-makers.test.ts` plus the existing Wild Card test files pass;
  no test calls the live API.
- Tests: writer validate (missing, extra, duplicate slots); assets resolve the Helios logo from the
  look note and fall back for an unwired tool; render catches each issue kind on a tiny HTML
  fixture (real Playwright, no model); the composer loop returns render issues as a tool error and
  ships flags after the last attempt; reviewer fills a missing check result as a fail; the fix
  pass runs once.
- `--stub` writes a stub lab whose page shows real rendered PNGs from canned HTML.
