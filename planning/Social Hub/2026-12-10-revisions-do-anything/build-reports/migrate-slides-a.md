# Build report: migrate Slides A (Carousels + Last Few Days) onto the shared toolbox

Status: DONE_WITH_CONCERNS (concerns at the end). Date: 2026-12-10. No commits, no SQL, no deploy, no model or network calls.

## What changed

Both kits are now `createKit(adapter)` inside `lazyKit(...)`: `createCarouselsKit(deps)` and `createLastFewDaysKit(deps)` keep
their names and signatures, and `carouselsKit` / `lastFewDaysKit` are still built from the lazy live-deps Proxy. The kit
is built on its first call (`lazyKit`). That build loads the pure render and run helpers that the fields' synchronous
`apply` needs (icons, buckets, writer/draft and from-draft for Carousels; lfd/write, news-writer, lfd/post and lfd-sim/post
for Last Few Days). Importing a kit still opens no database and builds no client.

Per kit, the adapter supplies:
- `load` / `write`: the guarded save. Last Few Days's `write` re-reads the row and refuses a caption lock when the
  `caption_locked` column is missing.
- `elements` / `field`: FieldDefs that replace the old view builder plus `applySet`. The paths, element ids and view
  layout are unchanged.
- `resolveTarget`.
- Last Few Days `afterChange` (`followStories`): if stories moved, came or went, the positions, mosaic, hook count and
  caption follow. If one story changed in place, its slide, the mosaic and the caption follow.
- Carousels `afterChange`: when a photo lands on one half of a spread, the other half is redrawn too.
- `arrange` with `rules`: 2–10 slides for Carousels, 5–6 stories for Last Few Days.
- `pools` (`items`, `photos`).
- `heldPhotos`: the Carousels ledger.
- `estimates`.
- Pass-throughs: snapshot, restore, render, view, factCheck, typeChecks, unschedule.

The type's own engines are wrapped so they return patches:

| Kit | Engine | What it wraps | Patch or result |
|---|---|---|---|
| Carousels | `writer` | Editor or captioner | headline/body or caption |
| Carousels | `photo` | photo chain, or the supplied photo | `slides/N/photo`, which places the photo on both halves of a spread |
| Carousels | `designer` | the design call | `slides/N/customDesign` |
| Carousels | `remake` | a pinned run | `newPost` |
| Last Few Days | `writer` | news writer or caption writer | setup/headline/highlight/body in the run's order, or caption (which locks it) |
| Last Few Days | `photo` | photo rung, or the supplied photo | `stories/N/photo` |
| Last Few Days | `media` | AI cover | `cover/image/url`, plus the hook when the cover has none |
| Last Few Days | `designer` | the design call | `slides/N/customDesign` |
| Last Few Days | `remake` | readLink/pool, news writer and photo rung | a whole `change` |

Deleted:
- The per-kit tool code: `mutate`, `applySet`, `coerce`/`tryJson`, the view builders, `exclusions` (Carousels) and the
  no-op `generate`/`time`/`voice`/`score` objects.
- From `carousels/common.ts`: `metered`, `clone`, `same`, `errText`, `done`, `badArgs`, `notFound`, `failed`,
  `suppliedPhoto` and `creditFrom`. These now come from `lib/revisions/toolbox`.
- The kit-side topic/url pool pick. The shared `pickItem` does it now.

Cost constants are all in `estimates`, with the same values as before:

| Kit | write | find | design | swap_item | generate |
|---|---|---|---|---|---|
| Carousels | `CALL_USD*2` | `PHOTO_USD`, or 0 for a url or attachment | `CALL_USD*2` | `SWAP_USD` | n/a |
| Last Few Days | `WRITE_USD`, plus `FACT_USD` for a story | `PHOTO_USD` (0 if supplied) | `DESIGN_USD` | `WRITE+PHOTO+FACT` | `COVER_USD` |

### Lines

| File | Before | After | Removed / added (diff) |
|---|---|---|---|
| `lib/revisions/kits/carousels.ts` | 1139 | 1154 | 460 / 475 |
| `lib/revisions/kits/last-few-days.ts` | 1069 | 1202 | 565 / 699 |
| `lib/revisions/kits/carousels/common.ts` | 213 | 196 | 83 / 66 |

The kits did not get shorter. Each field is now one FieldDef that carries its view entry (path, kind, options, limit,
value) together with its own `apply`. Before, those lived in two places (`viewOf` and `applySet`). The tool code itself
is gone.

## Overrides used (one, the same in both kits)

`set` uses `setWithAsides(adapter, asides)` (in `carousels/common.ts`). It is a thin wrapper around the shared `set`, not
a reimplementation. It has two jobs, each because the shared tool can't do it:
1. **Structured values.** The shared `validate` refuses any object for a `text` field. These kits take span lists
   (`headline` as `[{text, role}]`), JSON fields (`sides`, `artifact`, `chartData`, `photoFocus`) and hashtag or name
   lists. The wrapper flattens an object to JSON text (lists of hashtags or names to plain lists), and the field's
   `apply` reads it back.
2. **Per-set house rules.** A FieldDef has no hook for set-asides. The rules are: hashtags in the caption; a spread's
   halves; an invalid follow topic; a canvas break; names set by hand; a highlight that is not in the headline; a crop on
   a meme; the follow line. The wrapper reads them from the saved recipe after the shared set commits.

## Toolbox gaps

- `FieldDef.accepts?: 'json'` (or a `raw?: true`): lets `validate` pass an object or list through for a text field, to
  that field's `apply`. That would remove job 1 of the `set` override.
- `FieldDef.asides?(r: R, value: unknown): SetAside[]`: the house rules a set of this field puts aside, read after
  `apply`. `put` would add them to `Applied.setAside`. That would remove job 2, and with it the whole `set` override.
- `FieldDef.apply` is synchronous, so a kit whose rules live in lazily imported modules has to preload them, which
  forces `lazyKit`. An `apply` that may return `Promise<string | null>` would let a type keep its lazy imports per call.
- `validate` turns `null` into `''` for text and refuses `null` for enum, number and bool. Before, `null` cleared any
  field (for example a slide's `coverMode`). A `nullable?: true` flag would keep that.
- `lazyKit` lists every KIT_TOOLS key, so `kit.tools.X` exists for tools the type does not have, and they answer
  `not_for_this_type`. That matches the old no-op objects, but it means coverage can't tell what a lazily built kit really
  lacks. This is not new: video-kit does the same.

## Behaviour notes (standardised by the shared layer; no test asserted the old form)

- `set` to the value a field already has is now `bad_args` ("already has that value"). Before, it succeeded and changed
  nothing.
- swap_item topic matching is the shared word-overlap pick, not every word in the title. Each kit's pool lists the
  person's choices first:

  | Kit | Pool order | What the remake refuses |
  |---|---|---|
  | Carousels | unposted stories first, by score | a pool story that was already posted |
  | Last Few Days | stories not in the post, by key and link | (no pool-side refusal) |

- browse's default limit is the shared 12, not 20.
- The wording of results and set-asides changed:
  - find adds the shared "photos come through the finder, licence checked".
  - design's set-aside is now "the template's fixed design".
  - The 2–10 slide and 5–6 story set-asides now come from `rules`.
- A Carousels photo placed on one half of a spread now also lists the other half as touched (that half really changed).
- Last Few Days `generate`: a cover with no hook gets its hook through `cover/hook/text`, which also sets the cover's
  alt text. It counts as a facts change, but the fact check skips library hooks.
- A custom design can be set through `set slides/N/customDesign` when given the JSON the designer writes. One validation
  path means `set` must accept whatever an engine writes.
- A Last Few Days story-only `video: false` no longer triggers a slide rebuild. That matches the old behaviour, because
  `afterChange` ignores `video`.
- A Last Few Days rewrite whose words all match the current ones now fails with "nothing new came back from the writer".

## Tests

- No test file was changed. Both kits' existing tests pass as they were.
- `npx tsx --test --test-force-exit tests/revisions-kit-carousels.test.ts tests/revisions-kit-last-few-days.test.ts tests/revisions-coverage.test.ts tests/revisions-toolbox*.test.ts`:
  55 tests, 55 pass, 0 fail.
- Before the work: carousels 16/16, last-few-days 15/15.
- `npx tsc --noEmit -p .`: no errors in my files. The only errors (2) are in the generated `.next/types/validator.ts`, which is not mine.
- I also ran a throwaway offline check, deleted afterwards. It confirmed:
  - a span-list headline (mirrored into the draft);
  - JSON chartData, and a chart point by path;
  - the spread and follow-topic set-asides;
  - design then `customDesign: null`;
  - the icon and crop-range refusals;
  - estimates of 0.4 / 0.4 / 2 / 0.05.

## Concerns

- The live engines have not been exercised (CLAUDE.md Rule 1). A person needs to run a Carousels and a Last Few Days
  revision in the built app.
- The `set` override stays until the two FieldDef members above exist in the toolbox.
- Builds are lazy, so before the first `load` every estimate reads 0. The engine loads first, as with the video family.
