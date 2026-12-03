# Build B: script stage (Teaching 2.0, 2026-11-28)

**Files changed.**
- Prompts: `skill-overrides/faceless-explainer/references/story-design.md` (SD), `.../SKILL.md`, `.../sub-agents/frame-worker.md`, `skill-overrides/hyperframes/references/frame-worker-core.md`; `recipe/` storyboard-skeleton, minimums, craft, house-style, frame.md (= `frame-presets/helios/FRAME.md`, kept identical); `director/SKILL.md` (DIR); `injection/sections.json`; `caption-skin.html` (comments).
- Code: `lint/lint-storyboard.mjs`, `lint/fixtures/good/STORYBOARD.md`; `smoke/fixture/STORYBOARD.md` and `03-define.js`; world-kit `cards.js` (doc comments only), `kit-reference.mjs` (dictionaryCard out of FULL_DOCS), `KIT-REFERENCE.md` (regenerated), comments in `mount.mjs` and `try.mjs`; `render/understanding.ts`, `render/workspace.ts` (brief text).
- Tests: `explainers-lint`, `explainers-42-understanding`, `explainers-render`, and `explainers-kit` (no owner in CONTRACT; the smoke fixture change forced it).

**Prompt changes (old → new).**
- Beat 2: the template "[Term] is a [kind of thing] that …" and the "every content word … shown by the analogy" HARD CONSTRAINT are gone (SD, skeleton, lint). Never-copied list adds the Payload. New: "**HARD CONSTRAINT: it uses none of the analogy's words or world.** It says what the term is in the concept's own words, true on its own before the analogy plays (a real part keeps its real name, even where the analogy shares the word)."
- Beat 4: setup-phrase ban, the full six-second copy and "map each part… play the steps in order" are gone. New: "Its first words place the viewer in the analogy's situation (BRIEF.md's analogy `Name:` says what it is), so they stand in it before anything happens there." Then: "Use BRIEF.md's explanation nearly as written… keep its opening and its turn, and trim only inside it." The six-second rule is a pointer to the idea stage; the picture's first seconds "show the situation those words name".
- Beat 5 ("Scene to concept"): the restated definition and the card are gone. Voice: "which part of the scene is which part of the concept: the turn first (BRIEF.md's first mapping row), then each other part the reel maps, then why that is the concept's job (the Payload's cause)." It never repeats beat 2's sentence or uses the Name as a tag. Picture: `look: blend`, the scene part on the left and its concept part on the right, each in its own colours; orange moves onto the pair being named. Captions run.
- Restate lock lifted: SD § 5, the skeleton, the lint (card rules gone; the term rule, the paired-term rule, the vague rule and the overstated rule move to beat 2), DIR pass 1 (fixed lines), DIR `term_is` ("as frame 2 defines it"), the DIR `definition` fix ("then change any other line that now contradicts it"), minimums 3 ("the definition (beat 2's line)").
- Beat 6: "walks the anchor scene's steps…" → "it shows the Payload's cause happening in one real case, on concrete values. Everything in it is something the reel already explained or the viewer already knows". "Never the analogy" stays.
- Beat 7 and minimums 1: "defining trait" → "turn". SD § Anchor scene: "shows the analogy's turn at the moment it happens".
- The script (SD): "BRIEF.md's analogy `Name:` is your handle for the scene: the voice never ties the concept to it as a "like …" tag." (decision 5)
- craft: "a new image gets a line of voice that names it, never extra silence" (the 0.2 s cap stays). Also: "Naming the new situation the viewer is entering is not describing the picture: it tells them where they are."
- house-style, frame.md, frame workers, caption skin, sections.json, KIT-REFERENCE: the dictionary card is marked unused since 2026-11-28 (its code is kept). house-style drops it from the bookends and drops the "one exception" for on-screen text.
- understanding.ts: the reel test drops the card line. The `definition` cause is beat 2 only, and `mapping` adds "beat 5's pairs". An untrue line at beat 5 now gets the default cause (`wording`). workspace.ts: "the hand-off card writes it and the quick definition defines it".

**New lint.** `card_field` error for `definition:` or `part_of_speech:` on any frame. `payoff_repeats_definition` error when beat 5's voice contains beat 2's sentence. Beat 4 `scene_setting` is gone (a setup phrase now passes; tested). `headword_term`, `headwordShown` and `DEFINITION_FRAME` are gone. Beat 5 needs shots (BEAT_SHEET `shots: 1`). `BEAT_LOOKS` gets 5: blend (a warning).

**Contradictions resolved.**
- Setup-phrase ban vs the six-second rule.
- "Write it fresh" vs "content words shown by the analogy".
- Beat 7's no-repeat rule had no beat-5 counterpart.
- craft "hold longer" vs the 0.2 s cap.
- craft pre-training and story spine vs "open inside the action".
- LINT:167's 3.x rationale.
- Single owners: word ranges (SD's table owns them; the lint mirrors it, and a new test holds them equal), staging truth (minimums 3 owns it; DIR points to it), the six-second rule (generator.ts; SD points to it).

**Results.**
- `tsc`: 0 errors.
- Tests: lint 33/33, 42-checks 21/21, 42-understanding 20/20, render 38/39 (only the known spawn case), kit-reference 1/1, injection 11/11, opener-off 4/4. Also kit 46/46 and kit-space 28/28.
- The good fixture has 0 violations.
- The render test's CANDIDATE explanation is now 31 words, because A's new ANALOGY_WORDS check made two analogy tests fail.
- Remaining grep hits, all fine:
  - lint `CARD_FIELDS` is the ban itself.
  - frame.md/FRAME.md:284 says the fields are unused.
  - `restated` in hyperframes-skills/frame-worker-core.md:5, hyperframes-audio diagnosis.md:245, objects.js:46 and KIT-REFERENCE.md:572 is unrelated prose.

**Open issues / questions.**
1. Anchor scene `steps: 3–5` (SD, lint STEPS_RANGE, answer key `mechanism_steps`) predates the one-turn analogy with 2 rows minimum. It may push padding. Needs a decision.
2. "Here's a real example:" in SD § 6 is still quoted (TRACE: it opened 6 of the 8 reels). I flagged it, not removed it.
3. Beat 2 carve-out: "a real part keeps its real name" (encryption's key). This is my reading of "none of the analogy's words". Please confirm.
4. Beat 4's mapping line was removed because mapping is beat 5's job (stage 2, row 6). The left/right pairing comes from the option C mockup. Please confirm both.
5. `job.ts` builtOnly still lists `headword_term`. It is harmless and not my file.
6. Render test ~line 899 sits inside the known-failing workspace test. It still asserts A's old rows sentence.
7. The plain-words rule lives in both SD and generator.ts PLAIN_WORDS_RULE (two stages, two owners).
8. A 42-checks test still injects a `data-role="definition"` element under a stale comment. It is harmless, so I left it.
