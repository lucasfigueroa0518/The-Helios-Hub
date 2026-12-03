# Allow real tech in the analogy: proposal v2 (2026-11-30, awaiting approval, nothing edited)

Lucas: "Lets remove the rule against showing the tech in action." Then, on v1: "I don't want to reach for the real
thing first. I just want to ALLOW the use of something real when it helps the explanation. You overreached with my
adjustment. Anchor in the old prompts and try all of this again."

v1 (superseded) made the real thing the default and rewrote four layers. v2 keeps today's prompts and only removes
what forbids the real tech, plus one line that allows it.

## Changes (four, all small)

### 1. Analogy writer (`lib/explainers/ideas/generator.ts`, `ANALOGY_WRITER_INSTRUCTIONS`)
| Today | Proposed |
|---|---|
| "It is the most direct everyday comparison, clearer to the viewer than the concept's technology: when the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first. It is never something that only looks like the concept." | "It is the most direct everyday comparison: when the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first. It may show or touch the real technology when that makes the explanation clearer. It is never something that only looks like the concept." |
| "Its name is the whole picture. Two to five words naming the everyday situation or thing, something a viewer can see in their head." | unchanged |

Only "clearer to the viewer than the concept's technology" goes (it ruled the real tech out), and one sentence is
added. Everything else in the writer stays as it is.

### 2. Truth gate (`lib/explainers/jev/questions/analogy-check.ts`)
- **Delete `is_the_system`**, which fails any analogy that is "the actual technology doing its actual job". Also
  remove its key from `ANALOGY_GATE_KEYS` (`types.ts`) and its label (`ideas/analogy.ts`).
- `no_layer` stays as it is: a picture of the real tech that is no easier to follow than the concept still fails.

### 3. Lab chooser (`.tmp/analogy-lab/prompts.ts`, `PREFER_LIVED`)
- Delete "A comparison taken from the same world as the concept explains nothing new, however close it looks."

### 4. Left unchanged on purpose
- The approved good-analogy statement: real tech the viewer already uses counts as "something they already
  understand".
- The idea stage (idea shape, idea scoring, syllabus): it asks for a well-known situation, which a real-tech scene
  can still be.
- The script writer (beats 2–7): beat 2 already lets a real part keep its real name, and beat 6 already has to be a
  different case from the analogy.

## The lab after approval
Writer A (the lab's writer, built from the production writer) with change 1, and the R2 chooser with change 3. The
truth filter drops `is_the_system`. It runs on the 12 topics with a Best plus the 5 held-out ones, with a blind page
that mixes the new candidates with the old ones, duplicates merged. Estimate about $1.50–2.
