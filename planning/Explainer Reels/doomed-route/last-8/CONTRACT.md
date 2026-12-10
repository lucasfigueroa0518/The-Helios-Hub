# Teaching 2.0 build contract (2026-11-28)

Decisions: `ALIGN.md` (1–6 and round 3). Everything stays local: no commits, no live Claude API calls, no Supabase writes, and never run tests/*.integration.ts.

The old doom check is unhooked and archived in `../v2-archive/` (the full patch plus its files). Doomsday 2.0 is a later phase and is not part of this build.

## Shared names (both owners use these exactly)

- **Payload** keeps its name: `payload` in the idea JSON and `lesson_payload` on the topic row. No renames.
  - Its meaning is redefined in one place only, the payload bullet of `LESSON_FRAME_RULE` (generator.ts). It is the understanding: one sentence holding one cause (how the concept works, or why its result happens) plus why that matters to this viewer, at the altitude's depth.
  - It is one claim with its consequence, never a list of claims. It holds no example of its own and is never the definition restated.
  - Everything else says "the Payload" and does not restate this.
- **The analogy's fields are unchanged:** name, explanation, mapping rows, breaks, cut. The sizes change:
  - `MIN_ANALOGY_ROWS = 2`, `MAX_ANALOGY_ROWS = 4`.
  - New `ANALOGY_WORDS = [22, 38]` (generator.ts), the explanation's word range. It equals beat 4's `words` in `explainers/lint/lint-storyboard.mjs` BEAT_SHEET, and a test asserts the two match.
  - `MIN_ANALOGY_SENTENCES` and `MAX_ANALOGY_SENTENCES` stay at 2 and 3.
- **The analogy's turn:** the one thing that happens in the everyday situation that shows the Payload's cause. Mapping row 1 is the turn.
- **Beat 5 (option C):**
  - No dictionary card: no `definition:` or `part_of_speech:` fields on any frame. Captions run at beat 5 as on every other beat.
  - The voice says which part of the scene is which part of the concept, the turn first, then why that is the concept's job.
  - The picture pairs each scene part with its concept part, side by side, and lights each pair as the voice names it.
  - The kit's `dictionaryCard` component stays in the kit, unused. Its docs say so.
- **Unchanged:** the 0.2 s pause cap (Lucas, 3.2), PLAIN_WORDS_RULE, TRUTH_RULE, the golden set (verbatim, still "the bar"), the hand-off line, the opener-off work, and the beat 2 hook-picture rule.

## Owners (one owner per file; never edit the other owner's files)

**A: the idea stage.**
- `lib/explainers/ideas/generator.ts`
- `lib/explainers/ideas/analogy.ts`
- `lib/explainers/jev/questions/analogy-check.ts` (and any question-set file it shares)
- `db/explainers_schema.sql`, `db/cloud-seed/explainers_schema.sql` (theme brief v5)
- `lib/explainers/settings.ts` (the theme_brief_version default only)
- tests for these: `tests/explainers-ideas.test.ts`, `explainers-questions`, `explainers-curriculum`, `idea-*`, and new tests

**B: the script stage.**
- `explainers/skill-overrides/faceless-explainer/**`
- `explainers/recipe/*.md`
- `explainers/director/SKILL.md`
- `explainers/frame-presets/helios/FRAME.md`
- `explainers/skill-overrides/hyperframes/references/frame-worker-core.md`
- `explainers/lint/**` (the lint and its fixtures)
- `explainers/smoke/fixture/**`
- `explainers/world-kit/` docs and comments only (`KIT-REFERENCE.md`, `kit-reference.mjs`, comments in `mount.mjs` and `try.mjs`)
- `explainers/injection/sections.json`, if it names beat rules
- `lib/explainers/render/workspace.ts` (the brief text only), `lib/explainers/render/understanding.ts`
- tests: `explainers-lint`, `explainers-42-*`, `explainers-render`, `explainers-kit-reference`, `explainers-injection`

**Integration (Claude, main session):** cross-checking names, reviewing every prompt diff, the full test and type pass, and the plan record.

## The prompt-review lens (every prompt edit)
1. **Altitude:** a rule states the class of behavior. It never names a topic, a reel or an object from these 8 reels.
2. **No examples added.** Any existing example that a model would copy into an output gets removed or flagged.
3. **No contradictions,** inside a file or across files. Resolve a conflict by editing the old text, never by leaving both.
4. **Single ownership:** each rule lives in one place. Elsewhere, point to it.
5. **Strength matches intent:** HARD CONSTRAINT only for what must hold. Keep the files' existing voice and style.

Replace text rather than adding beside it. "We don't just want to add instructions" (Lucas).

## Known environment limit
The `tests/explainers-render.test.ts` case "the workspace holds the project…" spawns the vendored HyperFrames binary, which this checkout lacks. It fails at spawn both before and after this build. Ignore it.
