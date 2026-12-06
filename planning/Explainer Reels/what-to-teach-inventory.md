# What to teach: inventory and flow (draft for Lucas, 2026-12-01)

Source of decisions: `real-scene-route-plan.md` (rounds 1–11). Lab first; production prompts change only after the lab
approves. Nothing here is built yet.

## The flow

```
Theme brief v6 ──► Syllabus ──► Idea writer ──► Analogy writer (3) ─┐
 (audience)        (which,      (title, what    Real-scene writer (3)┤
                    order)       it covers,                          ├─► checks ─► Picker ─► Story design (beats 2–8)
                                 Lesson,                             │
                                 map position)  ────────────────────-┘
```

| Step | Reads | Owns (decides) | Never decides | Hands on |
|---|---|---|---|---|
| Theme brief v6 | — | Who the audience is and what they want | Any concept's angle | Audience, tone, banned angles |
| Syllabus | Theme brief | Which concepts get a reel, their order, what each needs first | The angle; tight walls between neighbours | Term, unit, order |
| Idea writer | Theme brief, term | Title; what this reel covers and where it stops (loosely); **the Lesson** (the teacher's one idea + why it matters); map position | How the scene goes | Title, coverage line, Lesson, map position |
| Analogy writer | Lesson, coverage | 3 analogies, each with its own tension | What to teach; the real-scene kind | Analogies |
| Real-scene writer | Lesson, coverage | 3 real scenes (up to 3, may be none), each with its own tension | What to teach; the analogy kind | Real scenes |
| Checks | Lesson, one candidate | Plain truth: analogy gates; real-scene check | Taste | Pass / fail per candidate |
| Picker | Lesson, all surviving candidates | Which scene opens the reel (lesson + ease, equal) | What to teach | The scene + its kind |
| Story design | Lesson, scene, map position | How beats 2–8 tell it | What to teach; which scene | Script + storyboard |

## Shared statements (one home each; everything else points to them)

- **Scene direction** (approved): "The reel's scene makes the concept click for the viewer. It is either the concept itself at work in a moment of their life, with the real technology in the scene, or something they already understand whose own reason for working is the concept's reason. The best scene is the one that, in equal measure, gets the most of the Lesson across and asks the least effort from the viewer to understand it." Home: a shared constant read by both writers and the picker.
- **Teacher rule** (approved, plus the mixed-room line): the Lesson is "the understanding a skilled teacher would choose for this viewer… the one idea that most changes how they see it…" Build only on what nearly everyone in the audience already knows; choose an idea still worth knowing to someone who already knows the word. Home: the idea writer's lesson rule.
- **Tension** (rounds 12–13, approved): "The scene pulls the viewer forward: they always know what they are looking at, and from its first words they want to know what happens, which its turn pays off. The pull comes from whatever this scene and the Lesson's idea naturally hold, never from a plot or problem fabricated around them." Home: both writers, no list of kinds. It absorbs each writer's older "never a plot or a mistake invented…" clause, so the rule lives once, at HARD strength.

## Keep / go / new, layer by layer

### Theme brief v6 → v7 (lab only; round 13, approved)
- **Keep:** the only owner of the audience; the "Do not generate" list (topic types, not angles); the dedup rule.
- **Change:** the reel-shape line describes the current reel (no curiosity gap; the scene is either kind).
- **Go:** "Teach the underlying mechanism, not just a definition" (the teacher rule owns what to teach); the example topics' analogy notes ("easy analogy", "strong real-world analogy"); good example 8 "authentication vs. authorization" (a paired term) is replaced.

### Syllabus (`lib/explainers/ideas/syllabus.ts`, hand-edited)
- **Keep:** terms, order, `requires`, kinds, the v3 cuts (API key folded into API).
- **Change:** the editorial guides "a mechanism (a hidden cause…)" and "actable (an everyday thing truly does the same)" become route-neutral (a real moment or an everyday thing can show it in one minute). "Its own" loosens: overlap is fine; each topic must be strong and complete alone (Lucas: "Viewers will see these reels one at a time").
- **Change:** its audience note points to the theme brief instead of restating a different one ("get better at building agents").
- **v4 (2026-12-01):** the full rewrite lives in `syllabus-v4-review.md` (lab: `.tmp/analogy-lab/syllabus-v4.ts`, `order-v4.ts`): new levels Using AI well (2), Your data and privacy (5), Tech in the rest of your life (11); 223 topics; cs band 25–42%; a mixed posting order replaces `weave` in `curriculum.ts`. The production edit also updates the syllabus and curriculum tests.

### Idea writer and scope writer (`generator.ts`)
- **Go:** learning objective as one sentence "beginning with 'Explain'". **New:** a loose coverage line: what the reel covers and where it stops.
- **Go:** altitude (`ALTITUDE_RULE`, the altitude field, "at the depth the altitude calls for").
- **Change:** `PAYLOAD_RULE` becomes the teacher rule + mixed-room line + new shape: one sentence ≤45 words, the one idea as the viewer could say it back in plain words, plus why it matters to them; one claim, true in every case, no example, never the definition. **Go:** "one cause", "broadest true scope".
- **Change:** `REEL_SHAPE` (still says "one curiosity gap… one well-known everyday situation whose turn shows the payload") becomes the current reel: definition, scene (either kind), the deeper or clearing beat, a real case, the takeaway.
- **Change:** map position becomes the best real example of the Lesson's idea at work, chosen only for how clearly it shows the idea in something the viewer knows, before any scene is written (round 13). **Keep:** `TERM_RULE`; `TRUTH_RULE`.
- **Change:** the payload rewriter follows the new shape; its altitude input goes.

### Lesson checks (`evaluate.ts`, `jev/questions/altitude.ts`)
- **Go:** the altitude check.
- **Keep, re-pointed:** length (≤45), one claim, not the definition.

### Analogy writer (production `ANALOGY_WRITER`, lab v8)
- **Keep:** v7's points (name is the picture, true where it maps, honest where it breaks, plain true words, no real names), 3 candidates, its own kind only.
- **Change:** "the turn happens for the same reason the Lesson gives" → what makes the analogy work is what makes the Lesson's idea true (no "cause" required).
- **New:** the tension principle line.
- **Keep from the approved alignment list:** W1 worlds as high-level buckets, W2 delete "reach for first", W3 drop "everyday", W5 audience v6, W6 retry wording. **Superseded:** P1 and W4 (by the scene direction).

### Real-scene writer (new)
- As lab round 9: the viewer's own life using technology other people made; the concept shown at work behind what they use; up to 3, may be none; the real tech in the scene. **New:** the tension principle line.

### Checks (`jev/questions/analogy-check.ts`, new real-scene check)
- **Keep from the approved list:** G1 delete `is_the_system` (+ its key and label), G2 / G2b. `false_cause` re-pointed to the Lesson's idea. **Superseded:** G3 (by the picker).
- **New:** the real-scene check (concept at work, true as shown, real names) as a Jev question.

### Picker (production chooser in `ideas/analogy.ts`)
- **Go:** the least-effort chooser. **New:** lesson + ease, 1–10 each, equal weight, over both kinds, decided by a best-of-9 vote (Lucas, 2026-12-01: "Best of 9. So once a pick has 5 votes, it can stop"): each run scores its own shuffled order and votes for its top total; stop at 5 votes; if 9 runs end with no one at 5, most votes wins, ties to the higher mean. Lab code: `.tmp/analogy-lab/vote.ts`. Replaces two orders averaged. **Superseded:** C1, C2.

### Idea scoring (`jev/questions/idea-scoring.ts`)
- **Change:** S1/S2 re-pointed: the analogy rubric judges the scene by the scene direction; audience v6; no altitude.

### Story design (`story-design.md`, beats)
- **Beat 2** definition: keep.
- **Beat 3** hand-off "Let's dive into this in everyday terms": keep (fits both kinds); its picture leaks in the scene's world.
- **Beat 4** the scene plays: either kind; its first words place the viewer in it; the tension the writer built carries it.
- **Beat 5** one job in every route: settle what the scene left open and deliver what the Lesson needs that the scene did not carry (maps only what the viewer needs to follow; at most one new layer). **Go:** "brings in no new part, term or idea".
- **Beat 6** (round 13, approved): the map position's best real example; if beat 4's real scene already showed that case, the next best, never the same case twice. It pays off through understanding: the Lesson's idea at work in that example, so the viewer understands it better the second time; it adds one more thing when the example truly shows something about the idea the reel has not said yet. Additions may stack with beat 5's (Lucas: "let that happen").
- **Beat 7** brings it all together: the scene's turn back next to the real example, ending on the Lesson's why-it-matters as the takeaway. **Go:** "map the analogy's turn onto the example".
- **All beats:** "the Payload's cause" → "the Lesson"; altitude references go.
- **Visuals:** real scenes show the real technology, critters as the people (round 3).

### Code and data
- **Change:** altitude leaves types, repository, cycle, render workspace (8 files). The `lesson_altitude` column stays in the local DB, unwritten (no schema change while Explainers is local).
- **Check during the build:** the understanding test (`render/understanding.ts`) names analogy mapping in its causes; it must accept a real scene.

## Test plan (Lucas, round 10)
1. Lessons only on the 10 held-out topics plus a few new syllabus topics (~$0.40). Lucas approves the lessons.
2. Then both writers, checks and picker on the lessons he likes (~$0.20 per topic), blind rating page.
3. Production edits only after the lab is approved.
