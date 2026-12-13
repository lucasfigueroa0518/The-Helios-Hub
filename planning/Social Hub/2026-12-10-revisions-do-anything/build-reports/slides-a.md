# Build report: Slides A (Carousels + Last Few Days kits)

Status: **DONE_WITH_CONCERNS** (2026-12-10). Nothing committed, no live calls, no DB writes, no schema applied.

## What was built

Two kits per CONTRACT §4: `carouselsKit` (vertical `carousels`) and `lastFewDaysKit` (vertical `last_few_days`). Tests use the factories `createCarouselsKit(deps)` and `createLastFewDaysKit(deps)`. Live deps load lazily through a Proxy, so importing a kit loads no renderer, storage, model or Jev client.

### Carousels
- **Recipe** = `social.posts` {`render`, `draft`, `slide_objects`, `caption`}.
- **View.** Every `SlideCopy` field the renderer reads, at `slides/N/<field>`:
  - Words: headline, body, bodyBottom, title, quoteText (as a string or a span list), quoteBy/Role, note, numberNote, second number/note, photoCaption, storySpecificLine, altText.
  - Look: layoutVariant, template (applies the bucket's settings), canvas, coverMode, photo treatment/placement, textAnchor, fade, bleedText, icon/iconSide, lightCanvas, panoramaSide.
  - Photo: photoUrl/Credit/Kind, logoPlate/Wide, photoIsSpeaker, photoBleed, `photoFocus/x|y` (crop).
  - Structured: `sides`, `artifact/*`, `chartData/*` incl. `chartData/points/#/*`.
  - Elsewhere: cover options (`draft/cover_options/K/text`, `draft/chosen_cover`); `caption`, `caption/hashtags`, `attributionBlock`; `post/canvas|storyType|source|sourceUrl`; `draft/follow_topic` (code writes the follow line from it).
  - Headline and body edits are mirrored into the draft, so the fact-checker reads what is shown.
- **B tools:**
  - `set` on all of the above.
  - `arrange`: add, remove, move, duplicate, split, merge, and cover (an option number, a cover mode, or another slide's photo). Spread halves move as a pair, and the draft stays aligned.
- **C tools:**
  - `write`: the Editor (`runEditor`), or the captioner + Source line for the caption, with the person's request riding on the first user turn. Only the targeted line is kept.
  - `find`: the old path's photo chain, which excludes post photos and the 20-day ledger. G1: `url` or `attachment_id` is placed directly with a credit (`SUPPLIED · NAME`, `SOURCE · HOST`, or "credit: …" in the query) and the licence "supplied by the reviewer" (stored as `photoSource`). Both halves of a spread get the photo.
  - `design`: a custom one-slide HTML design (see below).
  - `swap_item` (a one-idea post): picks a story from the carousel idea pool (topic match or best score) or adds a link as a seed (`addCarouselSeed`), then queues a pinned run (`requestRun(storyIds)`). The post itself is unchanged.
  - `browse`: `photos` (unused article photos) and `items` (the idea pool).
- **Not for this type:** `generate`, `time`, `voice`, `score` return `notForThisType` with a note.
- **Checks:**
  - `factCheck`:
    - The Fact-checker (`runFactCheck`) runs on a draft rebuilt from the slides as they are. Each slide's extra words (stat notes, quotes, sides, artifact, chart, custom design text) are folded into its body, so slide numbers match.
    - Flags map to slides or the caption. A false main claim, or a check that could not run, is hard.
    - Code rules, also hard: quotation marks and quote slides only around brief quotes; stat and chart numbers only from the brief.
  - `typeChecks`:
    - Hard: 2–10 slides; caption + credits ≤ 2,200; a photo without a credit; a slide with no words; broken renders.
    - Soft (each is a set-aside): the cover/headline/body/slide limits, quote length, hashtags (D16), a broken spread, follow slide not last, a person photo under text, a reviewer-supplied licence, custom design, repeated photo, more than one light-canvas break, and fit problems.

### Last Few Days
- **Recipe** = `lfd.posts` {`stories`, `render`, `caption`, `slide_objects`, `caption_locked`}.
- **View fields:**
  - Each story: `stories/N/setup|headline|highlight|names|body|outlet|url`, `photo/src|credit|kind|focus/x|y`, `video` (false drops it).
  - Cover: `cover/mode` (mosaic|meme|ai_image), `cover/hook/text|accent`, `cover/image/url`, `cover/meme/url`, `cover/photos/K/focus/x|y`.
  - `slides/K/canvas`, `post/canvas`, `follow/line`.
  - Caption: `caption`, `caption/hashtags`, `caption/locked`.
- **A story edit rebuilds everything built from that story:**
  - Its words go through the run's `normalize`; names come from `namesFor` unless set.
  - Its slide is rebuilt with `buildPost`, keeping the slide's own extras.
  - Its mosaic tile follows, and a `{N}` hook follows the story count.
  - The caption is rebuilt by the run's `composeCaption` rules: a template caption is rebuilt; a model caption becomes the template when words change; otherwise only the credits are updated.
- **B tools:**
  - `set` on everything above.
  - `arrange`: remove, move, `add` (an empty slot; a hard check fails until `swap_item` fills it), and cover (mosaic, meme, ai_image, or a meme story).
- **C tools:**
  - `write`: the news writer (`writeStories('lfd')` with the request as its instruction), or the caption writer (`writeLfdCaptionLines` + `composeCaption`), which locks the caption.
  - `find`: the run's photo rung. It excludes the post's photos, the last two posts' photos and the 20-day ledger. G1 as for carousels.
  - `generate`: the AI cover only (`makeLfdAiCover`, with the request added to the prompt writer). The image goes to a new key, `lfd/<slug>/cover-ai.rev<id>.jpg`.
  - `design`: as for carousels.
  - `swap_item`: takes a link (the page is read), a topic match from the run's passed-over lane heads (resolved to `intake.items`) plus open seeds, or the first passed-over story. It then writes the story, finds its photo and replaces story N, or fills an empty slot.
  - `browse`: `items` (passed-over stories) and `photos` (each story's photo and trace).
- **Checks:**
  - `factCheck`: the news writer's check per touched story against its article. The caption words (credits stripped) are checked against all the articles, and so is a hook outside the hook library.
  - `typeChecks`:
    - Hard: more than 10 slides; caption over 2,200; an empty slot; a story with no photo or no credit; broken renders.
    - Soft: setup length and colon; at most 2 setups; headline/body caps; highlight not in the headline; names not set by code; not 5–6 stories; repeated photo; hashtags; a locked caption missing the credits tail; hook accent; mixed canvas; custom design; supplied licence; memes cropped.

### Shared
- **G2.** `set caption`, `set caption/hashtags` and `write caption` set `caption_locked = true`. Every rebuild inside the kit keeps a locked caption's words. If the caption still ends with the old credits, only that tail follows the photos; otherwise it is kept whole and a soft note is shown. `caption/locked = false` hands it back to code, which rebuilds it from the stories at once.
  - Before `db/revisions_kit_slides_a.sql` is applied, the column is read as null. A lock edit then fails with a note naming the SQL, and nothing is written; every other edit works.
- **G3.** `render` redraws:
  - the touched slides;
  - every slide after a structure change;
  - the LFD cover when a story photo the mosaic shows changed.

  The carousel caption's Photos credits (`attributionBlock`) are rebuilt from the slides on any media or structure change. The LFD caption is rebuilt at change time (above).
- **New file names (coordinator rule).** `render` always writes NEW versioned keys: `posts/<slug>/slide-NN.rev<id>.jpg` (carousels), `lfd/<slug>/slide-NN.rev<id>.jpg` (LFD), and the same names for custom HTML slides. Each render gets a fresh id, so even a second render of the same slide gets a new key. The old files are never overwritten or deleted. Tests assert that the re-rendered keys differ from the old ones and from the previous render.
- **D5/D6 `design`.** One cached Sonnet call (`design-live.ts`):
  - It uses `withToolCache(submit_slide)` and a `cachedSystemText` system built from the instructions, the type's design guide, `DESIGN-SKILLS.md` and `brand/style.md`, with `tool_choice` forced.
  - The person's brief and the slide's fields go in the user turn, after the cached prefix.
  - The HTML is stored on the slide as `customDesign`. `render` draws it in Chromium at 1080×1350 with the renderer's CSS and fonts. `<script>` is refused.
  - `set slides/N/customDesign null` returns the slide to its template.
- **Writes.** Every tool reads the row fresh, changes a clone, and saves it with a status guard (`preview`/`review` only). `snapshot` is the whole recipe plus files; `restore` writes it back in one guarded write.
- **Prompt caching.** The only new `messages.create` is the design call, and it is cached (tools → system with `cache_control`, then a per-request user turn). `write` reuses the stages' own cached calls; `withInstruction` appends the request to the first user turn and leaves the cached prefix alone.

## Files
- `lib/revisions/kits/carousels.ts`: the Carousels kit, guide, `carouselsKit`.
- `lib/revisions/kits/carousels/common.ts`: shared pure helpers (meter wrapper, results, paths, span runs, hashtags, G1 supplied photo, custom design, targets).
- `lib/revisions/kits/carousels/design-live.ts`: the cached design call, the HTML slide renderer, signed URLs, `withInstruction`.
- `lib/revisions/kits/carousels/live.ts`: live Carousels deps (render via the LFD revision renderer, Editor, captioner, Fact-checker, photo chain, idea pool, seed, pinned run, ledger, unschedule).
- `lib/revisions/kits/last-few-days.ts`: the LFD kit, guide, `lastFewDaysKit`.
- `lib/revisions/kits/last-few-days/live.ts`: live LFD deps (the old path's render/article/fact check/photo rung, the news writer, the caption writer, the AI cover, the story pool, link reading).
- `db/revisions_kit_slides_a.sql`: `ALTER TABLE lfd.posts ADD COLUMN IF NOT EXISTS caption_locked boolean NOT NULL DEFAULT false`. **Not applied.**
- `tests/revisions-kit-carousels.test.ts`, `tests/revisions-kit-last-few-days.test.ts`.

## Tests
`npx tsx --test tests/revisions-kit-carousels.test.ts tests/revisions-kit-last-few-days.test.ts`: Carousels 16/16 pass, Last Few Days 15/15 pass (about 95 s each, because PGlite loads every hub schema per test).

Both run offline on PGlite (`openHubTestDb`; the LFD test also applies the kit SQL twice to show it is idempotent). Every model, renderer, storage call and run queue is stubbed, and each test uses one small post.

Covered:
- Every TYPE_LEAVES leaf has a tool.
- The view reaches every field.
- B tools change only the addressed field (colour roles kept, draft mirrored).
- Snapshot → change → restore gives the original exactly.
- `arrange`: spread pairs, draft alignment, empty slot → hard until filled.
- G1 supplied photo (credit, licence, $0), and the photo rung's exclusions.
- G2: lock, rebuild keeps the words, credits tail follows, unlock rebuilds; refused without the column.
- G3 / new keys: only touched slides plus the cover redraw, under keys that differ from the old ones and from the previous render; attributionBlock is rebuilt.
- `generate` (AI cover key) and `design` (HTML renderer).
- `write` keeps only the targeted line.
- Hard and soft checks.
- `swap_item` (carousel run vs LFD in-place).
- Not-for-this-type tools, and writes refused outside review.

`npx tsc --noEmit -p .`: no errors in these files. Other errors at the time were in `.next/types/validator.ts`, `tests/revisions-box.test.ts` and `tests/revisions-kit-ai-events.test.ts` (other builders).

## Stubbed or not done
- **Carousel `swap_item` only queues a new run.** The new post goes to review on its own. Handing the old post's schedule slot to the new one is not done (see Needs).
- **Ideas are not retired or marked used** by either swap. A swapped-out LFD story is not returned to the pool, and the swapped-in idea is not marked used.
- **The LFD vision check is not run in the kit.** The old path's Haiku check (photo vs story) is skipped; the render look check is expected to cover it.
- **An LFD story's golden video** is not re-matched. After a words or photo change, publish falls back to the still (`videoCheck`). `set stories/N/video false` drops it explicitly.
- **LFD `swap_item` writes from a link's page text.** It uses `fetchBodyLive` with a first-line headline guess (no Jev title), so the writer, not the headline guess, makes the slide words.
- **The LFD `factCheck` reuses the news writer's per-story check for the caption and the hook,** with the caption or hook passed as a story body or headline. This is the closest existing check; there is no caption-specific grounding stage today.
- **The live deps** (`live.ts`, `design-live.ts`) are type-checked, but by rule they were not run.

## House rules / survey facts found wrong or worth noting
- The carousel Fact-checker only reads headline, body and quote per slide. Stat titles, notes, sides, artifact, chart and custom design words would otherwise go unchecked, so the kit folds them into the body it sends. Numbers and quotation marks are also checked by code (hard).
- `checkCaption` C4 (no hashtags) is a hard reject in the pipeline. In the kit it is soft, per D16.
- The only LFD caption rebuild on a saved post outside revisions is `lib/memes/lfd-post.ts` (~line 224, `recreditCaption`, when the meme placement re-renders). It does not know about the lock.
- The old path `lib/revisions/descriptions/last-few-days.ts` recaption also ignores the lock (old path, untouched by rule).

## Needs from others
1. **Core:** register `carouselsKit` and `lastFewDaysKit` in `lib/revisions/kits/index.ts`.
2. **Meme/LFD owner (G2):** in `lib/memes/lfd-post.ts`, where the meme placement rebuilds the caption (`recreditCaption`), read `caption_locked` and, when true, keep the stored caption. At most, swap the credits tail when the caption ends with the old credits, as the kit does. The same applies to the old revision path `descriptions/last-few-days.ts` recaption, if the old path stays live.
3. **Tommy:** apply `db/revisions_kit_slides_a.sql` (additive, idempotent).
4. **Core/worker:** a carousel swap's new post should take the old post's schedule slot when it reaches review. Today `swap_item` returns `{runId, storyId}` in `data` for this.
5. **Core:** if ideas should be retired or marked used on a swap (the idea-swap spec), expose a helper per type; the kits will call it.
