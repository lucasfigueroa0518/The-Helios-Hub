# Wild Card · build 2 contract: after post review 1

*Written 2026-12-06. Decisions: generator.md §12 (G19–G34, the stress test, the gap analysis).
Lucas: "Build here". Code is the source of truth for names. The shared types are already written:
`lib/wild-card/ideator/types.ts` (`WorkingFactor`, `TREATMENTS`, `MIN_FACTORS`/`MAX_FACTORS`,
`Idea.factors`, `Brief.factors`, `MAX_IMAGES_PER_CARD = 10`, `CARD_IMAGE_MAX_EDGE`),
`lib/wild-card/generator/types.ts` (`Carry`, `glance.carry`/`captionCarries`/`factors`, plain
`hook`/`borrowedTrick`/`format` (no `Held`), `direction.looks`, `AssetRow.inputs`, no
`checks.trick`, `REPLACEABLE = ['facts']`, `MAX_ELEMENTS_PER_FRAME = 12`) and `post-types.ts`
(`MadeAsset.frame`/`source`/`costUsd`, `RecognizedEntry`, `Post.recognized`, `'low-contrast'`,
`CHECK_GROUPS` with `factor`, no `trick`; `MAX_IMAGE_USD_PER_POST`, `MIN_TEXT_CONTRAST`).*

## 1. Rules for every owner

- Never call the live Claude API, OpenAI, fal or any paid service: tests and stubs only.
- Run only named test files (`npx tsx --test tests/<file>.ts`). Never run `npm test`, a glob, or
  any `tests/*.integration.ts`: one of those hits production.
- No commits, no pushes, no DB writes. Read-only psql only as `BEGIN READ ONLY; …; ROLLBACK;`.
- Touch only the files you own (§2). If a file you don't own needs a change, say so in your
  report; don't edit it.
- Every `messages.create` you add uses prompt caching (`lib/anthropic-cache.ts`; static system
  first, breakpoint on the stable prefix, never only on the per-request suffix).
- Meaning goes to models; code measures and enforces only true binary rules.
- A new tool gets a capability note (`lib/capabilities/`), and changing what a tool makes
  updates its note.

## 2. Owners

| File | Owner |
|---|---|
| `lib/wild-card/ideator/types.ts`, `ideator/prompts.ts`, `generator/types.ts`, `post-types.ts`, `generator/prompts.ts`, `maker-prompts.ts`, `craft.ts`, this doc, generator.md | me (done) |
| `generator/materials.ts` (new), `frame-kit.ts`, `render.ts`, `assets.ts`, `images.ts` (new), `recognized.ts` (new), `critters.ts` (new), `composer.ts`, capability notes `generator/capability.ts` (frame kit, new) and `generator/recognized.capability.ts` (new), `lib/capabilities/index.ts` (register both), `tests/wild-card-makers-render.test.ts`, `tests/wild-card-pictures.test.ts` (new) | **Builder M** (makers) |
| `ideator/validate.ts`, `ideator/stub.ts`, `ideator/lookups.ts`, `ideator/brief.ts`, any ideator file that parses `submit_ideas`/`submit_brief`, `ideator/lab.ts`, `scripts/wild_card_inspiration_lab.ts`, `generator/validate.ts`, `assemble.ts`, `architect.ts`, `generator/stub.ts`, `generator/lab.ts`, `reviewer.ts`, `caption.ts`, `writer.ts`, `make-post.ts`, `maker-stub.ts`, `post-lab.ts`, `scripts/wild_card_charter_lab.ts`, `scripts/wild_card_post_lab.ts`, the ideator test files, `tests/wild-card-generator.test.ts`, `tests/wild-card-makers.test.ts` | **Builder V** (validation and plumbing) |

## 3. Interfaces between the builders

**materials.ts (M).** `MATERIAL_KINDS = ['font', 'background', 'type-scale']`;
`interface Material { id; look; kind; what; use }`. `look` is a look id from `LOOKS`. `what` is
one plain line. `use` says how the composer applies it (class, CSS variable or helper).
`MATERIALS: readonly Material[]`; `materialsCard(): string` (architect; heading "# The materials
card"; id · look · kind · what; no CSS); `materialsReference(): string` (into `KIT_REFERENCE`).
Only materials our looks or kits really use, each traced to its source in a code comment. At
least:
- the Helios type (Pragmatica Extended, Roboto);
- Gochi Hand, the hand-lettered font from the AI Drama case-board kit
  (`explainers/real-case/kit`);
- plain white;
- Morning Download's white with a faint drafting grid, and its orange and green floods;
- Last Few Days' warm paper;
- the Helios stage;
- Last Few Days' cover type scale (words over a picture).

The frame kit no longer applies the Helios stage by default: every background is a material the
charter names.

**critters.ts (M).** `critterCard(): Promise<string>` lists the world kit's vocabulary for the
architect: bodies, moods, arm poses, and the hand props a critter can hold. One prop per critter.
Its heading is "# The critter card".

**makeAssets (M), called by make-post (V):**
```ts
makeAssets(o: { charter: Charter; outDir: string; root?: string; browser?: Browser;
  postId: string; originalSlides: string[]; pictures: PictureDeps }): Promise<AssetsResult>
interface AssetsResult { assets: MadeAsset[]; recognized: { added: RecognizedEntry[]; wanted: string[] }; costUsd: number }
```
`PictureDeps` lives in `images.ts`, built by `livePictureDeps({ create })` (`create` is the same
Anthropic create function make-post already uses, for vision picks) and `stubPictureDeps()`
(fixture PNGs, $0). make-post adds `costUsd` to `Post.costUsd`, and every fallback taken becomes a
`Post.flags` line.

**Routes (M), by the asset row's tool (capability id):**
- Durable asset: as today.
- Feed slides and carousels, or the new frame-kit note: `composer`.
- Explainers world kit:
  - one transparent still per frame the element appears on;
  - the critter comes from the row's `how`, and the pose from that frame's element `what`, matched
    against the kit's own words;
  - `MadeAsset.frame` set for each still;
  - unparseable → fallback with the reason.
- Logo bank, cut-outs: as today.
- AI image generation:
  - empty `inputs` → generated from `how` (the full prompt), at the frame's aspect, no words in
    the picture;
  - with `inputs` → blended via the photo-edit route (`lib/lfd/cover/fal-image.ts`); inputs
    resolve first (bank refs → files, element names → that element's made file).
- Verified photo finder (`lib/social/photos`): people, companies, products.
- Photo bank and shared finder (`lib/photos`): bank reader plus open archives; the best candidate
  is picked by vision against the element's `what`.
- Recognized images: `recognized.ts`.
- News photo finder and anything else: fallback, "not wired yet".
- Paid calls add to a per-post spend; past `MAX_IMAGE_USD_PER_POST` a row takes its fallback, with
  the note.

**recognized.ts (M).** Files under `.wild-card/recognized/` (gitignored), for now:
- `bank.json` (`RecognizedEntry[]`);
- `files/<slug>.<ext>`;
- `wanted.json`.

Lookup:
1. A bank hit by slug wins.
2. A file Lucas dropped at `files/<slug>.*` with no bank row is adopted, with `sourceUrl:
   'dropped'`.
3. Otherwise web image search by name: download at most 6 candidates. A vision check (cached
   system) keeps one only when it is the same image as the original's slide (the factor's `slide`,
   if any), is clean (no added captions, no watermark) and is large enough. The best is banked.
4. None passes → add the name to `wanted.json` and take the row's fallback.

`strikeRecognized(slug)` removes an entry and its file. Capability note id `recognized-images`,
name `Recognized images`.

**render.ts (M).** New issue `low-contrast`: a words element over an `<img>` or a background
picture whose text colour against the pixels under its box (sampled with the text hidden) is
below `MIN_TEXT_CONTRAST`.

**composer.ts (M).**
- The asset list in the user message shows per-frame files ("frame 3: <path>") and each
  picture's source.
- `KIT_REFERENCE` gains the materials, comic panels and speech bubbles, a picture that fills the
  frame with a focal point, and a scrim for words over a picture.
- The composer's system prompt text is mine (`buildComposerSystem`); don't reword it.

## 4. What validate enforces (V)

**Ideator** (`ideator/validate.ts`), for ideas and briefs:
- `factors` has `MIN_FACTORS`–`MAX_FACTORS` entries when the idea or brief has a card, and 0
  without one.
- At least one factor is not `leave`.
- `whyLeave` is non-empty exactly when the treatment is `leave`.
- `recognized` is empty on a `leave` factor.
- `slide` is an integer ≥ 0 and ≤ the card's image count, when that is known.
- `what` and `effect` are non-empty and at most 25 words.
- The snake_case tool fields (`why_leave`) map to camelCase.

**Generator** (`generator/validate.ts`):
- No `replace`.
- Exactly one `carry` per factor that isn't `leave`, by its 1-based number, and none for a
  `leave` factor.
- Every `materials` id is in `MATERIALS`.
- `looks` is non-empty, with every id in `LOOKS`.
- `captionCarries` follows the list caps.
- Asset `inputs`: each is non-empty. An input that names an element must name a picture or mark
  element with its own asset row, and never itself.
- The "last frame has a cta element" rule is gone.
- Check groups are `weakSpots`, `facts`, `landing`.
- Change-note entries are `facts` only, and present exactly when the facts change.
- Everything else as before.

`validateCharter(input, brief, materialIds?)` may take the ids for tests.

## 5. Plumbing (V)

- `cardImages` sends every slide up to `MAX_IMAGES_PER_CARD`, downscaled to
  `CARD_IMAGE_MAX_EDGE` with sharp. It is the same for the ideator, the architect, the writer, the
  composer and the reviewer (they read the card's images through it).
- `assemble` copies hook, trick, format, factors, idea, cta and forTheMaker verbatim, and takes
  carry, captionCarries and the rest from the draft.
- `architect.ts` passes `critterCard()` into `buildArchitectSystem`, and `MATERIALS` ids into
  `submitCharterTool`. The tool list stays the same for every charter in a run.
- The reviewer schema has the `factor` group. `completeChecks` covers the factor checks (numbered
  first).
- make-post:
  - passes `originalSlides` and `livePictureDeps`/`stubPictureDeps`;
  - fills `Post.recognized`;
  - writes a flag for each fallback taken.
- The labs:
  - Inspiration lab: shows the factors.
  - Charter lab: factors, carry (with material ids) and what the caption carries.
  - Post lab:
    - factors beside the original's slides;
    - recognized images added, each with a "strike" checkbox that copy-all-reviews includes;
    - the wanted list, with the path to drop a file at;
    - each asset's source and cost.
- `scripts/wild_card_inspiration_lab.ts` gets `--only <postIds>` (comma-separated). The charter
  and post scripts read the new labs. Raise `POST_RUN_ESTIMATE_USD` to cover pictures (≈1.6).

## 6. Acceptance

- `npx tsc --noEmit` is clean for every Wild Card file and the capabilities registry.
- These pass: `tests/wild-card-ideator-calls.test.ts`, the other ideator test files,
  `tests/wild-card-generator.test.ts`, `tests/wild-card-makers.test.ts`,
  `tests/wild-card-makers-render.test.ts`, `tests/wild-card-pictures.test.ts`. No test calls a
  live service.
- New tests:
  - **M:**
    - each picture route on stub deps;
    - the spend cap forces a fallback;
    - recognized: bank hit, dropped-file adoption, miss → wanted;
    - two frames with different critter moods give two stills;
    - `low-contrast` caught on a fixture;
    - `materialsCard()` lists every material.
  - **V:**
    - factor validation, one failure per rule;
    - charter carry and inputs rules;
    - the cta rule removed;
    - the reviewer gets factor checks first;
    - `--stub` runs of the inspiration, charter and post labs write pages that show the new
      parts.
- Report in at most 25 lines: what changed, any file outside your ownership that needs a change,
  test and typecheck results.
