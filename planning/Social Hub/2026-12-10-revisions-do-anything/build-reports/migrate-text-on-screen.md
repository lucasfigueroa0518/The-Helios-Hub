# Build report: text on screen kit onto the shared toolbox (D24, D25)

Status: DONE_WITH_CONCERNS. Family: text on screen (`reels`). Date: 2026-12-10.

## What changed

`createTextOnScreenKit(deps)` now builds a `TypeAdapter<Reel>` and returns `createKit(adapter)`. The kit no longer
has its own `change()` read-apply-save closure, `setPath` switch, result builders, `clone`/`errText`, meter wrapper
or browse scaffold. `textOnScreenKit` is still `createTextOnScreenKit(liveKitDeps)`: building it opens no database
and loads no client (the live deps and the toolbox's general engines are lazy), so no `lazyKit` was needed.

- **Fields** (`kits/text-on-screen/fields.ts`, new): `elementsOf(r)`, every element with FieldDefs carrying `what`,
  `element`, `facts`, `limit`, `options`, `locked`, `design`, `get` (through `effective()`, so the draft layer is
  what the agent reads) and `apply` (the old per-path rules: text artifacts, the plate parser, motion prompt parse,
  0–100 volumes, cover range, https cover, hashtag/sources shape). The draft layer is kept: words, cue, plate, hook,
  grade, scene and motion write `draft`; grade/scene mark `needs: { image, clip }`, motion marks `needs.clip`.
- **Knock-on costs**: `look/grade` and `scene/prompt` have `knockOnUsd = IMAGE + WRITER + CLIP`, `motion/prompt`
  has `knockOnUsd = CLIP` (render makes them). `estimates`: write `COPY_WRITER_USD`, find `WRITER + CLIP` with a
  link/upload else 0, generate image `2×WRITER + IMAGE + CLIP` / clip `WRITER + CLIP`. Same figures as before.
- **Blocker guard**: `guard` (sync) refuses a reel with no finished video or no stored words. The blocker (locked,
  being made, posting) is a DB read, so it is checked (a) by each paid engine before it pays and (b) inside
  `write(ctx, next, prev)` before the guarded `store.save(prev, next)`. A locked reel pays for nothing (checked
  ad hoc: generate on a locked reel returns the lock note with $0 spent and no image call).
- **Fits check** (words must fit the frame): `afterChange` runs it when the effective words, cue or plate changed;
  a failure throws, so commit answers `failed` and nothing is saved.
- **Engines**: `writer` = the reel's copy writer (`deps.rewrite`) returning a patch over `words/text` or the caption
  paths (hashtags as JSON text); `photo` = supplied link/upload only (G1) → `makeMedia` → patch; `media` = image
  (scene writer → image model → clip) or clip (motion writer → video model) → patch. Made media travel as a patch
  on `scene/image` / `motion/clip` with `{ url, made: <new draft> }`; `set` refuses those paths ("made, not typed").
- **arrange / time / score**: the old functions moved onto the adapter as `(ctx, r, args) => Change | ToolResult`.
- **pools**: `music` (Instagram trending songs), `sfx` (the opening sounds). photos/items/voices are absent.
- `render`, `snapshot`, `restore`, `view`, `factCheck`, `typeChecks`, `unschedule`: passed through unchanged
  (render now uses the toolbox `metered`).
- Deleted: kit-local `bad`/`failed`/`errText`/`clone`/`Fail`/`isFail`/`change`/`current`(tool form)/`setPath`/`free`/
  the `tools` object/`load`'s view; `recipe.ts` `viewOf`, `touchOf`, `ViewLimits`, `isGrade`, `isHookName`;
  `media.ts` `meteredOf`, `KitMetered` (makeMedia takes the toolbox `Metered`).

## Lines per file

| File | Before | After |
|---|---|---|
| `lib/revisions/kits/text-on-screen.ts` | 630 | 547 (−83) |
| `lib/revisions/kits/text-on-screen/recipe.ts` | 390 | 274 (−116) |
| `lib/revisions/kits/text-on-screen/media.ts` | 237 | 213 (−24) |
| `lib/revisions/kits/text-on-screen/fields.ts` | — | 379 (new) |
| checks.ts, live.ts, store.ts | unchanged | unchanged |

Net +156 lines: the old `setPath` switch and `viewOf` were two separate tables; each FieldDef now carries its view,
rules, flags and cost together (multi-line formatting). The tool code itself is gone.

## Overrides (3), each with a one-line why in the code

1. `set`: a thin wrapper around the shared set. Why: lists and objects (hashtags, sources) and an empty volume or
   cover frame are values the shared kinds can't carry, made media is engine-only, and a FieldDef can't report its
   house-rule set-asides. It JSON-encodes list/object values (the field's `apply` parses them), clears a
   clearable number/time field itself, refuses `scene/image`/`motion/clip`, says what render will make in the
   summary, then adds the word-range / 3–5 hashtags set-asides.
2. `write`: the shared write plus the word-range set-aside. Why: a FieldDef can't report a set-aside.
3. `design`: own. Why: the plate is free text engine settings (brief = JSON) with its own set-asides (checked band,
   ink); the shared design always sets aside "the template's fixed design" with the element label as `where`, and an
   engine result can't carry set-asides (the test asserts `where: ['plate']`).

## Toolbox gaps

- `FieldDef.aside?(r: R): SetAside[]` (house rules a value sets aside, merged into set/write/patch results); would remove override 2 and half of 1.
- `FieldDef.clearable?: boolean` (null/'' on number/time means "house setting"); `validate` refuses it today.
- A list/JSON kind, e.g. `FieldKind 'list'` or `FieldDef.json?: true` (validate passes arrays/objects through to `apply`).
- `Engines.designer` result `{ patch; setAside?: SetAside[] }` and `TypeAdapter.rules.fixedDesignAside?: false`; would remove override 3.
- `guard` is sync, so a DB-backed blocker can't be a guard: `guard?(ctx, r, tool): string | null | Promise<string | null>`.
- `generate` and `write`/`find` require a brief/target; the old kit allowed generate with no brief (re-draw the same scene) and write/find with no target (default `words` / `scene`): `TypeAdapter.defaultTarget?(tool): Target` and `rules.briefOptional?: KitToolName[]`.

## Behaviour notes (not covered by tests; shared-layer standardisation)

- "Already that value" is now `bad_args` from the shared check for every field, including ones the old kit had no
  same-check for (hook/timing, hook/sound, volumes, cover frame). Internal structural calls (time/score/arrange) do
  not refuse a value already there.
- Structural tools validate first: `time` now needs `at_ms` even for `remove`; `generate` needs a brief; write/find/
  generate need a target.
- `find` with a supplied image now also reports the shared set-aside "photos come through the finder, licence
  checked"; an unknown attachment id is `not_found` (was `bad_args`); a non-image attachment is still `bad_args`.
- Fit failures read "the change could not be finished (The words do not fit the frame (...)...)" (still `failed`).
- A blocked save reads "the change could not be saved (This text on screen reel is locked ...)" (still `failed`).
- Summaries are the shared ones ("Set caption/text.", "Wrote words/text. The words show after render.") with the
  render note kept for draft fields.

## Tests

- No test was changed.
- `tests/revisions-kit-text-on-screen.test.ts`: 16/16 pass (unchanged file).
- Required set: `tests/revisions-kit-text-on-screen.test.ts tests/revisions-text-on-screen.test.ts
  tests/revisions-coverage.test.ts tests/revisions-toolbox.test.ts tests/revisions-toolbox-wildcard.test.ts`:
  67 tests, 67 pass, 0 fail (same as the baseline before the migration).
- Ad hoc (scratch file, not committed): clear a volume, string hashtags, made-path refusal, locked song, write on
  hashtags (caption + tags), estimates, generate touched/spend, browse photos N/A, fit refusal, locked reel pays
  nothing: all as expected.
- `npx tsc --noEmit -p .`: no errors in the text on screen files. Other builders' in-flight files (e.g.
  `lib/revisions/kits/real-or-ai.ts`) show errors; not mine.
