# Build report: migrate the video family (Explainers, AI Drama) onto the toolbox

Status: DONE_WITH_CONCERNS. Builder: video family. Date: 2026-12-10.

## What changed

`VideoSpec` stays as the type's contract (store, makers, pipeline, checks, estimates), and it is now an adapter
over `createKit`. `createVideoKit(spec)` is `createKit(videoAdapter(spec))`. The kits stopped implementing tools:
browse, set, arrange, time, write, find, generate, voice, score and design are the shared tools. Two are overridden
(see below). `lazyKit` comes from the toolbox; the copy in video-kit.ts is gone.

- `kits/explainers/video-kit.ts` is now the adapter. It holds `videoElements(r, rules, knock)` (the old `buildView`
  as `ElementDef`/`FieldDef`s), `dynamicField` (new pronunciation, new caption override, a scene's `design_brief`, and
  read-only ids as locked fields), `resolveTarget` (`scene:<id>`, `scenes/<id>/…`, `line:<id>`, voice/captions/music/
  sfx/mix/syncs/caption/cover, `at_ms`), the folder guard, `afterChange` (knock-on touched), render, the structural
  methods (arrange, time, score, the two-phase voice), pools and engines (writer, designer, photo, media) that wrap
  the makers and return patches, and the estimates.
- `kits/explainers/video-core.ts` lost its duplicated helpers (`clone`, `ok`, `fail`, `errText`), `buildView`,
  `setField`/`coerce` and the local `Change`/`isChange`. `setField`'s rules became `applyAt(r, path, value, rules)`:
  each FieldDef's `apply`, run after the toolbox's kind/options check. `arrangeScenes`, `timeOp` and `scoreLevels`
  now return the toolbox's `Change<VideoRecipe>` or a toolbox result (`bad`/`notFound`/`failed`).
- `kits/explainers.ts`: the design-estimate patch after `createVideoKit` became `estimates.design(sceneId, recipe)`.
  The imports were updated.
- `kits/reel-ai-drama.ts`: `estimates.design` is now a function, and the imports were updated.
- `kits/explainers/files.ts`, `kits/reel-ai-drama/files.ts`: `clone` comes from the toolbox.
- `kits/explainers/live.ts`: the writer's field list is now built from `videoElements` and `FieldDef.get`, not from
  `buildView`/`getAt`.

What was kept: voice's two-phase write (applyPatch, then commit so the words are saved, then only the target's lines
and any unvoiced lines are recorded, then commit), the folder-gone rule `OFF_FOLDER` (caption and cover change
without the working files), and the knock-on cost of a scene rebuild (`setUsd` is each field's `knockOnUsd`, plus
`estimates.set`/`arrange`/`design`). Every cost constant is in `adapter.estimates`: write, voice per line, music,
design, find, and generate by kind. swap goes through the override's estimate.

A check that read_post did not change: on a recipe that has every field kind, the old `buildView` and the new
`viewOf(videoElements)` give identical JSON for both rule sets.

## Lines removed / added

Counted with `diff` against the files before the change. Removed means old lines missing; added means new lines.

| File | removed | added | now |
|---|---|---|---|
| explainers/video-kit.ts | 405 | 453 | 596 (was 548) |
| explainers/video-core.ts | 314 | 144 | 809 (was 979) |
| explainers.ts | 15 | 6 | 364 |
| reel-ai-drama.ts | 3 | 4 | 428 |
| explainers/live.ts | 7 | 6 | 260 |
| explainers/files.ts | 1 | 2 | 816 |
| reel-ai-drama/files.ts | 1 | 2 | 371 |

video-core.ts and video-kit.ts together went from 1527 to 1405 lines. video-kit.ts grew because the field
definitions moved into it from video-core (they used to be `buildView`), and the tool bodies left it.

## Overrides (2)

1. `set` wraps the shared `set` and still runs it for the normal case. It is an override because:
   - the folder-gone refusal depends on the path, and `guard(ctx, r, tool)` cannot see the path. It must stay
     `failed` with the plain note (the tests check this);
   - null or '' clears a nullable number or time field to the post's default (a line's speed, durations, levels).
     `validate` refuses null for numbers;
   - house rules are set aside (a non-cut transition, the hashtag count), and `FieldDef.apply` cannot return
     set-asides;
   - an array for `caption/hashtags` is joined into text, because the `text` kind refuses arrays.
2. `swap_item`: a video post's swap is a new render for the same slot. The type's own pool lookup chooses it (title
   ILIKE or link, never this post's own topic). The shared word-overlap pick runs before the engine, and it would
   refuse topics that lookup accepts (the Explainers test swaps "RAG" against a pool with no title).

## Toolbox gaps (signatures I'd want)

- `guard?(ctx, r, tool, args: ArgsOf<typeof tool>): string | null`: path or op guards (folder-gone except
  `caption/*` and `cover/*`) without overriding `set`.
- `FieldDef.apply(r, value): string | null | { setAside: SetAside[] }`: house rules set aside by `set`, and also by
  engine patches. Patches from write, find and design lose these set-asides today.
- `FieldDef.nullable?: boolean`: `validate` would accept null/'' for any kind and pass null to `apply`.
- `FieldKind` `'list'` (or `FieldDef.accepts?: 'text' | 'list'`): hashtags as a list.
- `swap_item`: `rules.swapPick?: 'pool' | 'type'`, or `PoolFn` for `items` with a flag, so a type whose remake picks
  its own pool item can still have an `items` pool for browse.
- `Engines.designer` returning `setAside` (Explainers' code-built scenes: "the code-built scenes come from their
  bank").

## Behaviour differences (small, all within the shared layer's standard)

- "Already that value" is `bad_args`, as the toolbox standardised it (it used to be `failed`).
- A `set` summary reads `Set <path>.` (it used to be `<path> → <value>`). The other summaries are as before, and
  write still says "run voice on … next".
- `design` adds the shared set-aside "the template's fixed design". The code-built-scene set-aside is gone (see gaps).
- `find` from a given url adds the shared set-aside "photos come through the finder, licence checked".
- `write`, `find`, `generate` and `design` need a target (`partOf`). The old write accepted none.
- Explainers have no `find`/`generate` keys. The agent answers not_for_this_type for a missing tool.
- `browse` lower-cases the query, as the shared tool does.
- Fixed while moving: setting an existing `voice/pronounce/<word>` or `captions/overrides/<line>` used to replace the
  whole entry with a string. It now sets `say`/`text`.

## Tests changed

`tests/revisions-kit-explainers.test.ts`, test "drawn type: find, generate and a cover say not for this type…".
Explainers have no find/generate tool any more: the no-op tool objects were deleted, and a missing tool is the
shared layer's standard not_for_this_type, as agent.ts answers it.

Before:
```ts
for (const r of [
  await fx.kit.tools.find!.run(ctx, { target: {}, url: 'https://x.test/a.jpg' }),
  await fx.kit.tools.generate!.run(ctx, { target: {}, kind: 'image', brief: 'x' }),
  await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } }),
]) assert.ok(!r.ok && r.error === 'not_for_this_type');
```
After:
```ts
assert.ok(!('find' in fx.kit.tools) && !('generate' in fx.kit.tools), 'no find or generate on a drawn type');
const cover = await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } });
assert.ok(!cover.ok && cover.error === 'not_for_this_type');
```
The AI Drama test is unchanged.

## Tests

- `tests/revisions-kit-explainers.test.ts` + `tests/revisions-kit-reel-ai-drama.test.ts`: 21/21 pass (before the
  change, 21/21).
- `tests/revisions-toolbox.test.ts`: 11/11 pass.
- `tests/revisions-coverage.test.ts` and `tests/revisions-toolbox-wildcard.test.ts` do not load right now. They
  import `kits/index.ts`, and `lib/revisions/kits/real-or-ai.ts:242` (another builder's file, in progress) calls a
  `setTool` that its `common` no longer exports. Not in my files. Checked directly instead: the built Explainers
  and AI Drama kits have no coverage gaps against `TYPE_LEAVES` (Explainers: every tool except find/generate; AI
  Drama: all 11).
- `npx tsc --noEmit -p .`: no errors in the video family's files. The remaining errors are in text-on-screen and
  other kits being migrated at the same time.
- No model or network calls; nothing was committed, applied or deployed.
