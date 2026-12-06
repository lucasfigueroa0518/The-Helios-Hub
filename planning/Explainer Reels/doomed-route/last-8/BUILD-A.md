# Builder A report: idea stage, Teaching 2.0 (2026-11-28)

**Files changed:** lib/explainers/ideas/generator.ts, lib/explainers/ideas/analogy.ts, lib/explainers/jev/questions/analogy-check.ts, lib/explainers/types.ts (unowned, but it holds the gate key lists), lib/explainers/settings.ts, db/explainers_schema.sql, planning/Explainer Reels/DECISIONS.md (only the packets tests compare: theme brief v5, analogy checks v4), and tests: explainers-ideas, explainers-questions, explainers-repository. db/cloud-seed/explainers_schema.sql has no theme-brief rows (table DDL only), so it is unchanged.

**Versions:** idea-generator-v14, scope-writer-v9 (its prompt changes through REEL_SHAPE and the frame rule), payload-rewriter-v6, analogy-writer-v17, explainers-analogy-gates-v4, explainers-analogy-compare-v3. Row gate and golden match are unchanged (v1).

## Prompt changes (old gist → new)
- REEL_SHAPE: "well-known analogy whose defining trait is the concept" → "one well-known everyday situation whose turn shows the payload, that can carry the reel".
- Payload (new shared PAYLOAD_RULE, used by LESSON_FRAME_RULE and the payload rewriter): "one sentence, the one thing the viewer leaves understanding" → "It holds one cause (how the concept works, or why its result happens) and why that matters to this viewer, at the depth the altitude calls for; why it matters comes from the map position." It is also "one claim with its consequence, never a list of claims. It holds no example of its own and is never the definition restated." The map bullet now ends "Write the scope with the map in view". The rewriter's own payload line and "written with its map position in view" are replaced by the rule.
- Schema text: map_position "One sentence… the system it belongs to" → "1 to 2 sentences placing the concept where this viewer would most care to see it, a specific place". The payload description now says one cause and why it matters.
- Writer goal: "highest-retention… remembers… repeats to a friend" → "the analogy a newcomer hearing it once would understand; among those, the one they would still remember a week later."
- Name: "words a viewer could repeat" → "Two to five words naming the everyday role or situation" ("whole picture" kept; per decision 5 the repeatable part is dropped).
- Opening (one rule, replacing "one idea, not a scene" and v16's six-second rule): "HARD CONSTRAINT: it is one known role or situation, and its name or first words put the viewer in it before anything happens. Then one turn happens in it, the one thing that happens there. There are no steps to follow and no cast to keep track of, and it never opens on instructions to follow or on anything whose reason only comes later."
- Turn and cause (one rule, replacing the defining-trait bullet, the Lesson pick and "It shows what the Lesson says"): "the turn happens for the same reason the Lesson gives… It takes a layer away: the everyday thing is clearer to the viewer than the concept, never the concept itself or something that only looks like it."
- Truth: "no step the Lesson depends on is skipped" → "Every part it shows behaves like the real part it stands for…; it shows the one cause and leaves other steps out rather than getting them wrong."
- Detail: "often a little funny" → "HARD CONSTRAINT: a concrete detail stays only when it carries the point. A detail a viewer would ask about and never get answered is cut."
- Map: the "ranked below everything… never trade" HARD CONSTRAINT is deleted. Title and Altitude stay as context, "context for who is listening; the Lesson already says what this viewer leaves understanding". The Map line is no longer sent in the writer's message, because the payload carries why it matters (analogy.ts drops `map:`).
- How to work: "repeat to a friend" → "the one a newcomer hearing it once would understand best; between two equally clear, the one they would remember."
- Return spec (the one length/rows rule): "two or three sentences, 22 to 38 words; the reel's voice says it nearly as written", and mapping "two to four rows, the turn first, and only parts the explanation itself shows". The schema descriptions match.
- Kept as they were: the golden block and its "set the bar" framing, plain words, the shared world, contrast, no brands, rejected analogies.
- a_over_b: "remember… and repeat it to a friend" → "Would a newcomer hearing this analogy once understand the lesson more clearly from it than from the other one?" The judge has the same shape, and the viewer hears it once with no replay.
- missing_step is removed: from the gate set, GATE_MISS, ANALOGY_GATE_KEYS and ANALOGY_TRUTH_KEYS (now ['false_cause']), the comments, the tests and the register (gates renumbered C1–C6).
- analogy.ts:
  - The code check adds `its explanation is N words (22 to 38)`, counted like the lint's countWords.
  - The BRIEF line "the reel maps the first three or four" → "The rows are the parts the reel shows; the first is the turn."
  - The row-1 miss text "the defining trait" → "the turn".
- Theme brief v5 is v4 with two changes:
  - "Scope every idea aggressively." → "Scope every idea to one lesson." ("Do not cram several lessons" stays.)
  - The analogy clause now matches REEL_SHAPE.
  - New databases seed v5 (schema settings row), and the settings.ts default is v5.

## Contradictions resolved (ALIGN list, generator side)
"no steps" vs "no step skipped" and missing_step; "one idea, not a scene" vs "pictures the scene"; the six-second rule vs the golden openings (names place the viewer); TERM_RULE vs "scope aggressively" (v5); "never trade strength for the Map" vs "write with the map in view"; the stale map_position schema; the defining trait vs the payload as two targets.

## Local DB (127.0.0.1:54329, after `set -a && source .env.local && set +a`)
I ran one transaction through `psql "$EXPLAINERS_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f apply-v5.sql`, holding:
- the schema's exact v5 `INSERT INTO explainers.theme_briefs … ON CONFLICT (version) DO NOTHING`
- `UPDATE explainers.settings SET value='"v5"'::jsonb, updated_at=now() WHERE key='theme_brief_version'` (it was "v4")

Verified read-only: v5 is 5291 chars, and the setting is "v5". Prod was not touched; the brief and settings go there at ship time.

## Results
- `npx tsc --noEmit -p .`: 0 errors.
- The 5 listed tests plus explainers-repository: 93/93 pass.
- 19 other test files that import these modules: 225/229 pass. The 4 failures:
  - The known HyperFrames workspace case.
  - content-type-settings-tab: TAB_KEYS lacks opener_on (the uncommitted opener-off work, not mine).
  - 2 in B's explainers-render.test.ts, "a topic with no picked analogy…" and "nothing passes in three writer calls…". Its CANDIDATE explanation (line ~310) is 15 words, so the new word check refuses it. A scratch copy with a 29-word explanation passes both. **B or integration should lengthen it to 22–38 words.**
- `missing_step` grep: none is left in my files. The remaining hits are the 4.2 understanding test's own failure type (render/understanding.ts, warnings.ts SERIOUS_LABELS) and stale fixture keys in B's tests (explainers-42-understanding 442/444, explainers-render 338/374). These are harmless, but B should drop the fixture keys.

## Open issues / questions
1. ALTITUDE_RULE (kept by decision) lets a "familiar" payload be just "how it connects to things they know", which has no cause. That conflicts with PAYLOAD_RULE's one cause. Suggest dropping that clause.
2. REEL_SHAPE and the brief still start "one curiosity gap" while the gap writer is parked and the opener is off. This is not covered by the decisions.
3. The writer and gates still call the Payload "the Lesson" (the `Lesson:` label and the `lesson` field), and BRIEF says "Payload:". I left it as it is, per "no renames".
4. Some golden examples are multi-fact lists or use "=" shorthand (LEGO, DJ, residency). The framing limits the bar to "the picture and the fit", but they may still pull toward lists. I kept them verbatim as instructed.
5. Bumping analogy-writer to v17 makes every pooled topic's stored analogy stale. Each one is re-picked at its render (2 Opus calls plus Jev, at click time).
6. The register's "Model-written prompts" table still shows the old versions. That is the integration session's plan record.
