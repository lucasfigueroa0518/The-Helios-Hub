# Build report: migrate the Stories family onto the toolbox (D24, D25)

Status: DONE_WITH_CONCERNS. Builder: stories family (Morning Download `stories`, AI Trivia `ai_trivia`, Real or AI? `real_or_ai`). Date: 2026-12-10.

## What changed

Each kit is now `createKit(adapter)` (built directly, not `lazyKit`: the live deps in `stories/live.ts` are already lazy and the toolbox builds no client at creation, so importing a kit still opens no database and builds no client). The kits no longer implement any tool themselves; the shared tools in `lib/revisions/toolbox/tools/` run them. What each kit keeps is its adapter: elements and FieldDefs, `resolveTarget`, its engines (writer, finder, designer, remake) wrapped to return patches or a whole `change`, its `arrange` / `time` / `score` methods, its pools, and the existing `snapshot`, `restore`, `render`, `view`, `factCheck`, `typeChecks` and `unschedule`.

Deleted from the family:
- `stories/common.ts`: `bad`, `notFound`, `failedResult`, `metered`, `Refused` / `refuse`, `change()` (the fresh-read mutate path), `setTool`, `designTool`, `loadPost`, and the kit-level `Change` type.
- `stories/recipe.ts`: `clone`, `same` and `errText` (it now re-exports the toolbox `clone` / `same`), `toView`, the old `FieldDef` / `ElementDef` (they are now the toolbox's `FieldDef<SetRecipe>` / `ElementDef<SetRecipe>`).
- The no-op tool objects: MD `generate` and `voice`; TRV `arrange`, `find`, `generate` and `voice`; ROA `time`, `find`, `generate`, `voice` and `score` (the `none()` helper). These tools are now absent from `kit.tools`.
- Each kit's own `set`, `write`, `find`, `design`, `swap_item` and `browse` wrappers, plus ROA's `set` wrapper with its `LOCKED` path regex (now a `locked` FieldDef).

Added to the family's shared layer:
- `storiesBase(deps, poolMarks?)`: load, `write(ctx, next, prev)`, guard, snapshot, restore, view, unschedule. `write` re-reads the set (D25.1). It refuses when the set has left review or no longer matches the recipe the tools worked from, compared on key-sorted JSON because jsonb returns keys in its own order. It writes only the parts that really changed, in one guarded statement (`writeRecipe`, which still refuses any change to a frame that went to Instagram). Pool rows a change takes are marked used just before that write and opened again if it fails.
- `storiesField(r, path, lockRaw?)`: the raw `frames/<n>/copy/<key…>` field and the custom-layer fields `frames/<n>/overlay` (HTML, `design: true`) and `frames/<n>/overlay/brief`, served through `field()` and kept out of read_post.
- `storiesTarget(adapter, r, t, own?)`: the family's resolver.
- `storiesDesigner(deps, guide, wordsOf)`: the design engine, which returns a patch of the overlay fields and keeps any `from_ms` / `to_ms` span on the layer.
- In recipe.ts: `lockSent` / `sentReason` (fields on Instagram-sent frames are `locked`), plus `canon` / `sameDeep`.

## Lines per kit (before → after; diff −removed / +added)

| File | Before | After | Removed | Added |
|---|---|---|---|---|
| kits/stories.ts (Morning Download) | 736 | 720 | 304 | 288 |
| kits/ai-trivia.ts | 565 | 552 | 215 | 202 |
| kits/real-or-ai.ts | 478 | 453 | 174 | 149 |
| kits/stories/common.ts (family shared) | 289 | 301 | 129 | 141 |
| kits/stories/recipe.ts (family shared) | 277 | 281 | 24 | 28 |

The net drop is small for two reasons. Most of each kit is type-owned logic: arrange, time, score, the checks, render and the field rules. The family also gained two things: the jsonb-safe write guard, and the hidden fields that let the finder and designer express their results as patches.

## Behaviour kept (what the brief named)

- **Instagram-sent frames stay protected.** Every field on a sent frame is `locked`, so `set` refuses it (bad_args) and `write` finds no words to change. The engines still refuse a sent frame or round with the old wording, and so do `arrange` and the MD `time` / `score` steps. `writeRecipe` still refuses at the database.
- **ROA's truth, number and image stay locked.** `frames/<n>/copy/truth|round|role|photo…` are locked raw fields with the old reason, and `set` returns bad_args as the test expects. Swaps and new rounds take only a pool image of the drawn truth.
- **Pool marking and its re-open on Undo still work.** TRV keys come from `revision_swaps[].pool`, ROA keys from `roa.rounds[].key`. Marking moved from inside the tool to the adapter's guarded `write`, so a pool row is marked only when the change is saved, and opened again if the save fails. Undo's restore hook (`restorePost(..., after)`) is unchanged.
- **Estimates moved into `adapter.estimates`, so the $2 OK and `cost` still fire.**

  | Tool | Morning Download | AI Trivia | Real or AI? |
  |---|---|---|---|
  | write | 0.12 | 0.14 | 0.04 |
  | find | 0.02 given / 0.15 clip / 0.10 photo | none (no find) | none (no find) |
  | design | 0.06 | 0.06 | 0.06 |
  | swap_item | 0.22 | 0.11 | 0 (as before) |

- **Swaps that already checked their facts don't trigger a second paid check.** TRV and ROA swaps return `factsChanged: false`, because the TRV swap already ran the trivia check and the ROA swap's fact is the image's provenance. Without this, the shared default (`true`) would have run a second trivia check for about $0.08. MD's swap keeps `factsChanged: true`, as before.

## Overrides used

None.

## Toolbox gaps (worked around inside the adapters)

1. **No "any JSON" field kind.** The raw `frames/<n>/copy/<key>` field and MD's hidden `frames/<n>/video` field (a `StoryVideo` has `path`, not `src`, so `media` refuses it) need a kind that passes objects through. Workaround: `const ANY = 'json' as FieldKind`, which reaches `validate()`'s `default` branch. Wanted: `FieldKind | 'json'` in `toolbox/types.ts`, with `validate` passing any defined value and treating `null` as "delete the key".
2. **`null` can't clear a field.** `validate` refuses `null` for every kind except text and media, so `set frames/<n>/copy/<key> null` no longer deletes the key, and an enum like TRV `critter/*/lookAt` can't be cleared to ''. Wanted: `FieldDef.clearable?: boolean`, with `validate` passing `null` (or `''`) through to `apply` when it is set.
3. **The writer can't return set-asides.** MD, TRV and ROA `write` used to return the house rules a new line set aside. Workaround: the rule goes into the writer's `note`, which the tool appends to its summary, and `type_checks` still reports it as soft. Wanted: `Engines.writer(...) => Promise<{ patch: Patch; note?: string; setAside?: SetAside[] } | ToolResult>`, merged into the change the same way `photo` does.
4. **swap_item's pick copy is generic.** Its refusal says "There is no waiting item to swap in. Ask the person for a link." That is wrong advice for TRV and ROA, which have no link path. Wanted: `rules.itemUnit?: string` plus `rules.itemsTakeLinks?: boolean` (or let `pools.items` return `{ items, unit, links }`), passed to `pickItem` through its existing `opts.unit` and used in the refusal copy.
5. **swap_item's pre-pick ignores type constraints.** With no topic, the shared pick hands the engine the pool's first item. ROA's engine ignores it, because a round takes only its drawn truth. With a topic, the shared word-overlap match runs first and can refuse before the engine sees the request. ROA's pool items carry a `summary` key (subject, trap, reveal) so that match works. Wanted: `pools.items` given the target, or a `pickItem` override on the adapter.

## Behaviour that changed (small; no test covers it)

- `write` now needs a target and a brief, and the target must have text fields. TRV's old write ignored the target. For ROA, a bare "round <n>" or a question frame now resolves to the round's reveal line, so `write` and `swap_item` on a round work as before, and `design` on "round <n>" still lands on the question frame.
- ROA `round <n>/photo/focus` is an enum, so it takes only the listed crops now; a free `{x, y}` focus is refused. MD's focus field is text and still takes `{x, y}`.
- MD `time remove` now needs `at_ms` (the shared op check).
- Patches skip any value a field already has. A writer or designer that returns only unchanged values now gives `failed` ("nothing new came back") instead of an ok with nothing written.
- Summaries are the toolbox's wording ("Wrote frames/2/headline.", "New photo: …").
- The type-specific not_for_this_type notes for absent tools are gone: the agent's generic "<label> has no <tool> tool" answers instead.

## Tests changed (both only because a tool absent from `kit.tools` replaces a no-op tool object)

`tests/revisions-kit-ai-trivia.test.ts`, "find and voice are not for this type":
- Before: `const r = await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: {}, query: 'x' }); assert.equal(r.ok === false && r.error, 'not_for_this_type');`
- After: `assert.equal(kit.tools.find, undefined); assert.equal(kit.tools.voice, undefined);` The agent answers not_for_this_type for a missing tool (agent.ts `kitTool`). The test now also checks `voice`, which its name promised.

`tests/revisions-kit-real-or-ai.test.ts`, "arrange: … find is refused":
- Before: `const find = await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: {}, url: 'https://x.test/a.jpg' }); assert.equal(find.ok === false && find.error, 'not_for_this_type');`
- After: `assert.equal(kit.tools.find, undefined);`, with the same comment.

No other assertion changed.

## Tests

- `npx tsc --noEmit -p .`: no errors in the family's files. The only errors are in `lib/revisions/kits/last-few-days.ts` (15, another builder's in-flight file) and `.next/types/validator.ts` (2, generated).
- `tests/revisions-kit-stories.test.ts` 9/9, `tests/revisions-kit-ai-trivia.test.ts` 8/8, `tests/revisions-kit-real-or-ai.test.ts` 7/7 (24/24, the same as the baseline before the migration).
- With `tests/revisions-coverage.test.ts` and `tests/revisions-toolbox*.test.ts`: 48 tests, 48 pass, 0 fail.
- The whole `tests/revisions-*.test.ts` suite (a snapshot that includes other builders' in-flight work): 529 tests, 529 pass, 0 fail.
- An extra check, run once and then deleted (not committed), drove several tools on one shared ctx for each kit, as the agent does within one message. It passed, and covered:
  - the jsonb key-order guard;
  - pool marking on save;
  - IG-locked fields refused;
  - TRV's overlay span kept through a redesign;
  - ROA "round 1" design landing on the question frame;
  - nonzero estimates.

## Concerns

- The live paths (news writer, finders, designer, trivia check, reveal writer) were not called (CLAUDE.md Rule 1). Only the stubbed plumbing is verified.
- `storiesBase.write` refuses when the stored set no longer matches the recipe the tools worked from. That catches a concurrent edit or an outside render, but in that case the person sees a failed tool and has to retry.
