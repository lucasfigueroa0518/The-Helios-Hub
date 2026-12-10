# Syllabus v4: rewrite plan (draft for Lucas, 2026-12-01)

Status: **not rewritten yet.** Production `lib/explainers/ideas/syllabus.ts` is still v3 (177 topics, 8 levels, 23 units, uncommitted v3 cuts). Nothing below has been built.

## What the syllabus feeds today
- **Reaches the idea writer:** each topic's term, its level name, its unit name and its `requires` (`generator.ts` line 186). These words shape every lesson.
- **Does not reach any prompt:** the header notes (audience, topic tests, rules) and the level goals. They guide whoever edits the file.
- The learning objective is not in the syllabus. The idea writer writes it, and the lab already replaced it with the loose coverage line (round 13).

## Why it needs rewriting
1. **The audience is wrong, and some of it leaks into prompts.** The header says the audience wants to "get better at building agents". Theme brief v6 says non-technical 15–45 year olds getting better at AI, not a business audience. Level and unit names that reach the idea writer still take the builder's view: "Building with AI", "The code under an AI app", "What agents run on", "Building agents well". That's 41 topics whose lessons get a builder's framing, the same leak we fixed in the audience line.
2. **The topic tests were made for the analogy-only reel.** "Actable (an everyday thing truly does the same)" and "a mechanism (a hidden cause)" assume an analogy, and "its own" walls topics off from each other. Now beat 4 can be a real scene, the teacher rule decides what to teach, and overlap is fine ("Viewers will see these reels one at a time").
3. **The v3 cuts were made on those old tests.** API key was cut because its reels kept turning into billing. In round 14, with the teacher rule, API key produced a strong lesson and scenes. Some of the 15 cuts may come back.

## The plan
**A. Header notes (editor guide, $0)**
- The audience note points to the theme brief and no longer restates its own.
- The three topic tests become route-neutral:
  - **Teachable:** a skilled teacher can find one idea about it that changes how this viewer sees something in their life.
  - **Showable in a minute:** a real moment in the viewer's life, or something they already understand, can carry that idea.
  - **Strong alone:** the reel is complete on its own; overlap with other topics is fine.
- The "fold a topic whose only difference is its side effects" rule goes, because overlap is now fine and the teacher rule fixes the definition problem it was patching.
- These rules stay: TERM_RULE, no paired terms, no umbrella terms, unique terms and akas, `requires` sets order only, cs share 25–36%, timeless.

**B. Level and unit names (they reach the prompt, $0)**
- Rename every level and unit from the viewer's side. They name what the viewer meets, never what a builder makes. For example, "Building agents well" becomes something like "When agents go right and wrong". The final names come to you as a table.
- Level goals get rewritten to match, or are deleted, since no prompt reads them.

**C. Level order ($0)**
- The order is the order reels come out in. Today it runs AI you use → building with AI → agents → the machine → the tech around you → trust → inside the model → frontier.
- For this audience, "The tech around you" and "Making AI trustworthy" would move up, ahead of the builder-heavy levels. The cs topics keep being woven in evenly by `curriculum.ts`.

**D. Topic audit (by hand, $0)**
- Every one of the 177 topics plus the 15 v3 cuts is tested against the three new tests. Each gets keep, cut, bring back or rename, with a one-line reason, in one table for you.
- Topics likely to come up:
  - Cuts that may come back: API key, autocomplete, IP address, data center.
  - Plumbing topics that may fail "teachable" for this viewer: message queue, idempotency, database index, agent tracing.

**E. Lab check (about $0.30, under the $1.50 rule)**
- Lessons from the term alone, through the lab idea writer v5, on about 10 topics whose names or units changed or that came back. You rate them.

**F. Production (after the lab approves)**
- `syllabus.ts`, its test `tests/explainers-syllabus.test.ts`, and the cs-share check ship with the rest of the what-to-teach changes in one branch. Reels already made are not affected. Only the order of the next ones changes.
