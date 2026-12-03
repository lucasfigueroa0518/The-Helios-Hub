# Doom check: synthetic dev set (2026-11-28, local, uncommitted)

Set: `.tmp/doom-dev-cases.ts`, 30 cases: 15 fine and 3 doomed per class. Concepts avoid the golden set and past reels. 10 cases are held out.
Runner: `.tmp/doom-dev-eval.ts`. Results: `.tmp/doom-dev-r1…r3.{json,txt}`. Model outputs are cached in `.tmp/doom-dev-gen.json`.

| Round | Change | Tune P / R | Holdout P / R |
|---|---|---|---|
| r1 | baseline | 0.80 / 0.40 | 1.00 / 0.60 |
| r2 | cold reader lists only trust-claims; scroll reader at scrolling speed; wrong_layer and never_meet judges sharpened | 1.00 / 0.50 | 1.00 / 0.80 |
| r3 | trust list excludes bridge lines when events show the working; needs_lesson reads the analogy beat alone | 1.00 / 0.60 | 1.00 / 0.80 |

**Per class at r3:**

| Class | Caught |
|---|---|
| wrong_layer | 3/3 |
| needs_lesson | 3/3 |
| never_meet | 3/3 |
| too_thin | 1/3 |
| lost_early | 0/3 |

False dooms: 0/15.

**Thresholds kept:** TEACH_DOOM_BAR 0.7 and DOOM_MAX 0.5. A teach bar of 0.75 also catches the CDN case, but it brings fine cases within 0.04 of a false doom.

**Residual misses:**
- **lost_early.** A slow cold read understands convoluted analogies (teaches 0.8 or more), so the AND rule lets them through even when lost_early fires (backprop 0.70). The scroll reader still rarely gets lost.
- **too_thin.** In the version-control case, the kept rows still teach part of the lesson, so the label is arguable. The CDN case sat at teaches 0.70, right on the bar.

**Noise:** a single cold read swings (DNS teaches 0.23, then 0.12; CDN 0.11, then 0.70). Two reads per candidate would steady it.

**Cost:** about $0.74 in model calls and $0.01 in Jev.

## Lost-early revision (Lucas: "those first three would CLEARLY LOSE THE VIEWER early… reels like that shouldn't pass")

**What changed:**
- The cold reader hears the story once, at speaking pace, with no rereading.
- The teaches judge now sees the story, and answers no when the story is too much for one hearing.
- `lost_early` judges the analogy's own load, and no longer leans only on whether the scroll reader got lost.

**What "too much to hold" means:** separate jobs for more than one actor besides the everyday thing itself, two or more different steps before the point, or numbers or a setup to hold until the point arrives. These are always fine: one picture with one turn, a contrast with how things were before, one action repeated, and people who appear without separate jobs to track.

**New cases:** 4 lost-early (mixture of experts, KV cache, blockchain, OAuth) and 3 structured-but-fine (caching, compiler, regression). There are now 37 cases.

| Round | Tune P / R | Holdout P / R | Lost early caught | False dooms |
|---|---|---|---|---|
| r4 | 1.00 / 0.67 | 1.00 / 1.00 | 5/7 | 0 |
| r5 | 1.00 / 0.92 | 1.00 / 1.00 | 7/7 | 0 |

At r5, the only miss is version control (too_thin), which Lucas accepted. The closest good analogy is two-factor: needs_lesson scored 0.59, but its teaches score of 0.92 keeps it fine. Fine-case lost_early scores are 0.33 or lower; doomed ones are 0.79 or higher.

**Cost for these rounds:** about $0.17. Running total about $0.92.

## Held-out test: 50 new cases, written by a fresh agent, no tuning (2026-11-28)

The cases are in `.tmp/doom-holdout-cases.ts`: 25 fine and 5 per doomed class. They avoid every past reel's concept and every dev concept. The writer never saw the checker's wording or the earlier results. Results are in `.tmp/doom-holdout-t1.{json,txt}`.

**Overall:** precision 0.95, recall 0.84. 1 false doom in 25 fine cases; 21 of 25 doomed cases caught.

| Class | Right |
|---|---|
| wrong_layer | 5/5 |
| too_thin | 5/5 |
| never_meet | 5/5 |
| lost_early | 3/5 |
| needs_lesson | 3/5 |
| fine | 24/25 |

**False doom:** idempotency, "The elevator button". wrong_layer scored 0.72 and teaches 0.04. The analogy pictures once-or-ten-times, but the lesson's why (retries never double-charge) has no picture.

**Missed:**
- **NAT ("mailroom clerk") and eventual consistency ("semaphore tower chain"), lost_early.** NAT's lost_early score fired at 0.53, but teaches was 0.79, so the AND rule let it pass. Eventual consistency scored lost 0.35 and teaches 0.81.
- **Checksum ("a fingerprint for your file") and training-data bias ("AI is a mirror"), needs_lesson.** Teaches was low (0.15 and 0.06), but needs_lesson stayed under 0.5 (0.31 and 0.40).

**Cost:** $0.70. Running total about $1.62.

## Last 5 real renders, doom-v2 (opening read), 2026-11-28

Runner: `.tmp/doom-recent-v2-eval.ts`. Results are in `.tmp/doom-recent-v2.{json,txt}`. Each reel is graded on the analogy it actually rendered with.

| Reel | Rendered analogy teaches | Best candidate teaches | Fired | Verdict |
|---|---|---|---|---|
| Hallucination | 0.52 | 0.52 | none (needs_lesson 0.44) | not doomed |
| Attention | 0.49 | 0.63 | none | not doomed |
| Encryption | 0.64 | 0.93 (combination lock) | needs_lesson 0.63 | DOOMED on the rendered analogy; the real system would pick the 0.93 candidate and pass |
| LLM | 0.13 | 0.46 | opening_lost 0.88, needs_lesson 0.55 | DOOMED |
| Binary | 0.09 | 0.54 | opening_lost 0.95 | DOOMED |

**Opening reads:**
- Hallucination, attention and encryption each open on a scene with a question.
- In the LLM and binary reels, the newcomer pictured a scene but was waiting for nothing.

**Noise:** two candidates with the same name scored 0.09 and 0.54 (binary), and 0.10 and 0.46 (LLM).

**Cost:** $0.12.
