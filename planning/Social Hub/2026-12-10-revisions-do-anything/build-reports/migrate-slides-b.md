# Build report: migrate slides-b (AI Events, Field Notes) onto the toolbox

Status: DONE_WITH_CONCERNS. Date: 2026-12-10. Scope: `lib/revisions/kits/ai-events.ts`, `field-notes.ts`,
`kits/ai-events/**`, `kits/field-notes/**` and their two tests. Nothing in `lib/revisions/toolbox/**`, `kit.ts`,
`kits/index.ts`, coverage, registry, agent, engine, worker, routes or UI was touched. No model, network, SQL or git.

## What changed

Both kits are now `createKit(adapter)`. Exports keep their names (`createAiEventsKit`, `aiEventsKit`,
`createFieldNotesKit`, `fieldNotesKit`, deps types, `FIELD_NOTES_KIT_STAGE_TAGS`, `WRITE_ESTIMATE_USD`,
`fieldNotesTypeProblems`). Importing a kit still opens nothing: the live deps stay lazy, and with every engine
supplied by the type, the general writer, designer and finder are never built.

The adapter in each kit file has:

- `load`, `write(ctx, next)`: the old `save` (caption_locked column first, then the guarded update; FN keeps the
  `render_version` lock and the tip-status side writes). `write` re-reads the row and refuses a post not in review.
- `elements` (new `elementsOf` in each `recipe.ts`, replacing `viewOf`), FieldDefs over the old `getField`/`setField`.
  FN `field()` (`rawField`) adds the unlisted `slides/<id>/photo_url` that the finder's G1 patch writes.
- `resolveTarget` (the old `targetElement`), `guard` (published/rejected/preview refuse, as `mutate` did).
- `afterChange`: AE normalizes the render and, on a look change, touches every slide (as before); FN recomputes
  `tipIds` and rebuilds an unlocked caption when a tip slide's tip, name or tryIt changed (arrange, swap, write).
- `caption`: `captionDef` + `captionFields` (common.ts), one copy for both types (was `setCaption` twice). G2 is
  unchanged: text/hashtags lock, `locked` false rebuilds through the type's code builder, the column write is the same.
- Engines: AE writer (code rebuild, $0), photo (listing images or given image), designer (`designSlide`, metered on the
  tool's `Metered`), remake (pool event, returns a whole `change` because event_ids and cities are not fields).
  FN writer (Writer on tip slides, code on cover/caption), photo (pickReplacement + reframes, returned as a
  photo + frame patch), designer, remake (Writer for a new tip, returns a `change`).
- `arrange` (both): the old function, returning a `Change`; `pools.items` / `pools.photos` (the old browse branches;
  `items` also feeds the shared swap pick).
- `estimates`: AE `design` 0.08; FN `write` 0.12 on a tip slide (0 otherwise), `swap_item` 0.12, `design` 0.08.
  The other engines were $0 before and the toolbox default for a type engine is 0.
- snapshot, restore, render, view, factCheck, typeChecks, unschedule: passed through unchanged.

Deleted: both `mutate` closures, every per-tool object, the four no-op tools per kit (generate/time/voice/score are
now absent), `clone`/`same`/`errorText`/`ok`/`fail`/`givenImage` in common.ts (toolbox's are used; `givenUrl` is the
small url check left), both `setCaption`, both `viewOf`, both pool picks (shared `pickItem`).

## Lines (diff against the pre-migration copies)

| file | removed | added | before -> after |
|---|---|---|---|
| kits/ai-events.ts | 307 | 274 | 588 -> 555 |
| kits/field-notes.ts | 335 | 313 | 727 -> 705 |
| kits/ai-events/common.ts | 35 | 82 | 250 -> 297 |
| kits/ai-events/recipe.ts | 51 | 53 | 329 -> 331 |
| kits/field-notes/recipe.ts | 43 | 62 | 346 -> 365 |

The kits shrink little because render, factCheck, typeChecks and the type's own engines (most of the code) stay.

## Overrides

One: FN `set`. Why (one-line comment in the code): the shared set refuses an empty value for a number field, and
`FieldDef.apply` is sync so it can't read the photo pool. FN needs both: `darken` empty means "the renderer chooses",
and `slides/<id>/photo` must be a photo id in the Field Notes pool (`not_found` otherwise, same note as before).
Everything else goes to the shared `setTool(adapter)`.

## Toolbox gaps

- Async field check: `FieldDef.check?(ctx: KitCtx, r: R, value: unknown): Promise<string | null>` (called by `put`
  before `apply`; returning a note gives `not_found`/`bad_args`). Would remove the FN photo-pool part of the override.
- Clearable non-text fields: `FieldDef.clearable?: boolean` (validate lets null/'' through to `apply` for any kind).
  Would remove the rest of the FN override.
- Photo engine result data: `photo` returning `{ patch; setAside?; data?: unknown }` passed on to the tool result
  (FN find used to return `{ photoId, frame }` in `data`; it is dropped now).
- `pickItem` text keys: let the adapter give `pools.itemText?(item): string` (or `swap_item` pass `opts.text`), so a
  pool's own words (AE organizer, FN subject/sourceLabel) can be matched without renaming browse fields.
- `swap_item` refusal unit: pass `adapter.rules.unit`-like `itemUnit` to `pickItem` ("No waiting event ...").

## Tests changed (and why)

1. `tests/revisions-kit-ai-events.test.ts`, "set changes only the addressed field" and "G2": the edit set `place` to
   the value it already had (`'Venue 2'`, the listing's own place); the shared set now refuses that as `bad_args`
   (the standardised already-that-value rule). Before: `{ path: \`slides/${id}/place\`, value: 'Venue 2' }`. After:
   `value: 'Venue 2 Hall'`. The assertions (touched, only that field changed, caption kept) are unchanged.
2. `tests/revisions-kit-field-notes.test.ts`, "G4 render": same reason, `slides/s4/body` was set to its own text.
   Before: `value: 'Tool 3 sorts your inbox.'`. After: `value: 'Tool 3 sorts your whole inbox.'`.
3. Both "tools the type has no use for say so": the toolbox leaves a tool the type has nothing for out of
   `kit.tools`, and the agent answers `not_for_this_type` for a missing key (agent.ts `kitTool`). Before:
   `await kit.tools.generate!.run(ctx, …)` … `assert.equal(!r.ok && r.error, 'not_for_this_type')`. After:
   `for (const t of ['generate', 'time', 'voice', 'score']) assert.equal(kit.tools[t], undefined, t)`. FN's
   `arrange split` still runs and still asserts `not_for_this_type`; the published-post refusal is unchanged.

## Behaviour that moved (no test covers these; listed so a reviewer can judge)

- Already-that-value is `bad_args` everywhere (set, caption lock). A write that gives back the words already there is
  `failed` "nothing new came back" (was ok with no change); the caption rebuild answers ok when it already matches.
- `write` needs a brief and a target (shared). AE `write` now marks facts changed on every slide (was cover/rank only).
  An AE rank-slide rewrite goes through set, so the alt text follows the new words (set already did this).
- `find` with a link or attachment gets the shared extra set-aside ("photos come through the finder, licence checked")
  next to the type's own; a missing attachment is `not_found` (was `bad_args`). `design` gets the shared set-aside
  "the template's fixed design".
- FN `frame_zoom/x/y` touch `media` (was `look`): the reframe is the photo's crop, and the finder's photo + frame
  patch must touch only the photo (the FN find test asserts exactly `[{ s3, media }]`). Render redraws by element, so
  nothing draws differently.
- Swap topic pick is the shared word match: AE matches the event title only (was title + organizer, substring); FN
  matches subject + useWithResult (was also sourceLabel). FN browse items are sorted best first and carry
  `title`/`summary` (were `subject`, unsorted); AE items carry `url` (the RSVP link) so a link swap matches.
- Browse limit: default 12, max 50 (was 10/12, max 40). Caption hashtags given as a list (array) are refused as not
  text (a string still works).

## Test counts

- `npx tsc --noEmit -p .`: no errors in my files (17 lines remain, in `kits/last-few-days.ts` and
  `.next/types/validator.ts`: another builder's in-flight work and a Next build artefact).
- `tests/revisions-kit-ai-events.test.ts` 15/15, `tests/revisions-kit-field-notes.test.ts` 14/14,
  `tests/revisions-toolbox.test.ts` 11/11 (40/40).
- `tests/revisions-coverage.test.ts` + `tests/revisions-toolbox-wildcard.test.ts` 13/13 (an earlier run failed on
  another builder's in-flight `real-or-ai.ts`; it passed once that was fixed).

## Concerns

- D25.1 state model: tools now build on `ctx.post.recipe`, not a fresh read; `write` re-reads only for status (and FN's
  render_version, checked against that same re-read). Before, each tool re-read and applied its edit to the fresh
  row; now an edit made elsewhere between the message's load and a tool gets overwritten, on both types.
- The row's fixed facts (id, slug, city, week) are read once per message (a WeakMap on ctx).
- No live call was made (Rule 1): the Writer, designer and fact check run only against stubs here.
