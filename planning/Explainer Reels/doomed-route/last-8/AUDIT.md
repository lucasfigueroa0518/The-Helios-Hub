# Teaching 2.0 audit (2026-11-28, read-only)

Checks: `tsc` 0 errors. Seven explainers test files: 213 of 214 pass. The one failure is the known HyperFrames spawn case. No doom or teachScore code is left. The analogy word count matches the lint's `countWords`, and `ANALOGY_WORDS` equals BEAT_SHEET beat 4 (tested). Captions run on beat 5 because no frame carries `definition:`. The reel test builds without the card. Theme brief v5 in the schema matches DECISIONS.md (the test passes).

## Must-fix
1. **The analogy's length differs from the decision.** generator.ts:347 `ANALOGY_WORDS ... = [22, 38]`, while ALIGN.md:140 says "about 30–38 spoken words" (Lucas: "Yes"). ALIGN's own cause 3 says a cut down to 22–38 drops the setting first. A 22-word floor lets the writer drop the stake and situation again. Fix: raise both `ANALOGY_WORDS` and lint beat 4 to [30, 38], or get Lucas to OK 22.

## Should-fix
2. **A dangling pointer.** story-design.md:134 says "hold the viewer through the first six seconds (the idea stage owns that rule)", but no idea-stage prompt mentions six seconds since v17. Fix: point to "its first words place the viewer in the situation", or delete the line.
3. **Beat 2 no longer tells the writer to say the term, but the lint errors without it.** SD:102 asks for "one plain sentence ... that says what kind of thing the term is". The `definition_term` error (lint ~1047) needs the term named, and both sides of a paired term. The retired template used to carry this. Fix: add "It names the term (both sides of an 'X vs Y' term)" to SD § 2.
4. **The familiar-altitude clause that integration removed survives in the script stage.** SD:46-47 still says "...or how it connects to things they know". ALTITUDE_RULE dropped that clause because it contradicts the one-cause payload, so the rule now has two owners. Fix: delete the clause in SD, or point SD to the idea stage's altitude wording.
5. **The writer bans lookalikes, but the gate passes them.** generator.ts:381 says "never the concept itself or something that only looks like it". analogy-check.ts:71 says "Everyday things that resemble the concept's material (paper, a letter...) are a comparison, so the answer is no". Nothing enforces the binary #90 ban, and the gate's own example says a lookalike passes. Fix: limit the gate's sentence to a "real-system" verdict, and leave lookalikes to the writer and Doomsday.
6. **The every-step gate is back at render.** director/SKILL.md:113 says "`mechanism_steps`: ... one per anchor-scene step ... each `core: true`". understanding.ts:947 then fails `missing_step` for any core step the viewer leaves out. The anchor steps now include "the situation as it stands", so the 4.2 fix session can push steps back in, against decision 1 ("the every-step gate" goes). Fix: mark only the turn's step `core: true`.
7. **The golden set still breaks the new opening rule.** HARD CONSTRAINT generator.ts:379: "name or first words put the viewer in it, knowing what is at stake". Golden examples at generator.ts:354 ("Text gets snapped into standard bricks before the AI reads it") and generator.ts:360 ("Pretraining is med school ... Fine-tuning is residency ... RAG is") open on the concept or on a list. These "set the bar". ALIGN contradiction 3 is only half resolved. DJ and timeline are also 4 sentences, against the 3-sentence code check. Fix: Lucas decides whether to trim or reframe them. At minimum, say the bar excludes their openings, length and "=" shorthand.
8. **The explanation is now spoken nearly verbatim, but the writer is never told it is speech.** SD bans symbols ("No symbols (`= / & # @ < > → *`)"). The writer's return spec (generator.ts:398) allows anything, and the golden examples model "=" and "(polling)" labels. Fix: add "written to be said aloud: no symbols or parenthetical labels" to the return spec.
9. **Prod runs the new prompt with the old brief.** The settings default is v5, but prod stores `theme_brief_version` "v4". Until the flip, the v14 REEL_SHAPE ("everyday situation whose turn shows the payload") runs beside the v4 brief ("defining trait ... Scope every idea aggressively"). Fix: at ship time, insert v5 and run the settings UPDATE in the same step as the deploy.

## Nits
10. **Orange conflict.** SD:144 says "orange moves onto the pair being named". house-style.md:63 says orange goes "on one thing at a time", and a critter hero owns the orange while on screen. Fix: "orange moves onto the scene part being named (its pair lights)".
11. **The pick adds memorability back.** generator.ts:375 ("among those, the one they would still remember a week later") and :396 ("between two equally clear, the one they would remember") go beyond ALIGN's "the one a newcomer hearing it once would understand". Fix: drop the tie-break, or confirm it with Lucas.
12. **2-row analogies have no slack.** `MIN_TRUE_ROWS = 2` (analogy.ts:57) with `MIN_ANALOGY_ROWS = 2`: one false row 2 fails the whole analogy instead of being cut. This is fine if intended. Otherwise ask for 3 rows when possible.
13. **The fallback can mislabel the turn.** When a fail-open pick lost its true row 1, the BRIEF still says "the first is the turn" (analogy.ts:229). Fix: write that line only when row 1 survived.
14. **Beat 5 truth findings get the wrong cause.** An untrue line at beat 5 now gets the cause `wording` (understanding.ts:901), but beat 5 is the mapping beat. Fix: `beat === 5 ? 'mapping'`.
15. **Stale text and fixtures:**
    - The idea-scoring.ts:14 comment points to "Idea scoring v4".
    - The DECISIONS.md:947-949 prompts table still lists v13/v8/v15.
    - Lint comment :925 mentions "frame 5's one framing".
    - recipe/brief-skeleton.md:17 says "most important first".
    - 42-understanding test :442/444 still uses `missing_step` gate keys.
16. **Mixed metaphor at beat 7.** SD § 7 says "the turn is the thing to look at" (an event) next to "key object meets its real counterpart". Fix: "the part the turn happens to".

## Risk for the first live run (opener-off work, not this build)
- understanding.ts:276 always prints Beat 1 `Words on screen: "AI 101"`. With the opener off, the readers are told about a frame that doesn't exist. Fix: skip beat 1 when the storyboard has no frame 1.
- The analogy writer is now v17, so every pooled analogy is stale. Each one re-picks at render (2 Opus calls plus Jev). Old payloads predate PAYLOAD_RULE, so a fresh idea is the cleaner test.
