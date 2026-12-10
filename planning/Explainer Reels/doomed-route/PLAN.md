# Doomed topics fail closed (aligning, 2026-11-28)

Not built. Nothing from this plan is committed ("lets NOT COMMIT any of what we're about to do because it's risky").
Base: da284996 on explainers/understanding-not-definitions.

## Decisions (Lucas's words)
- Selection: "when two or more analogies pass or when there are no passing analogies, how well an analogy teaches is the most important score for selection between those."
- No passing analogy: "a topic with the right cuts can still be used." Cut the false rows first, then rank by teaching.
- Diagnosis: "we need to know to diagnose whether the topic is doomed ACCURATELY and early on." A false "doomed" is the worse error (1: yes).
- Two scores decide together: "The 'teaches' score and the 'doomed' score together will decide whether or not a reel is truly doomed." Doomed: "the smartest, wisest test you possibly could. It TRULY anticipates if the analogy is going to produce a doomed reel."
- New calls allowed: the sketch and scroll steps are "fine" (overrides "Don't add any new steps" from 2026-11-25 for this test).
- Doom combines as one fatal flaw, not an average (2: yes). "'given no reason to care' should be removed as a question."
- Labels: "try to devise the system correctly without my input. Then we'll use past reels as a held out set to test the system." A synthetic dev set is approved (~$2–3, 3: yes).
- Explanation route: shelved. "for now, I NO LONGER want to build the alternative route… this doomsday diagnoses will cause a reel to fail closed. However, whenever a reel fails closed because of this, the next reel MUST be made. So basically, a reel just gets skipped over."
  This is the one exception to "never block a reel": the doomed topic is skipped, and a reel is still made.

## Design
Both scores run in the analogy stage, at intake (every pool topic), and at render only for a topic that has no current analogy note.

**Teaches (per candidate, cold read):** a newcomer reader gets the cut analogy only, with no lesson and no definition, and writes what the concept is and why it happens. Jev asks: does the write-up hold the lesson's cause? This score ranks the candidates (after cuts).

**Doomed (pre-mortem of the reel, on the pick):**
1. Sketch: one cheap call drafts the reel built on the pick, one plain line per beat.
2. Scroll: a first-time viewer reads the sketch beat by beat, saying what they believe at each beat and naming the first beat where they are lost.
3. Jev doom classes (yes/no) over the sketch and scroll: lost before the cause, wrong layer of the lesson, needs the lesson to follow, too thin once cut, analogy and real example never meet. One question over the threshold is fatal.
4. Topic signal (code, free): every independent try misses the same part of the lesson.

**Decision:** doomed only when both the teaches score (the best candidate fails the cold read) and the doomed score say so.
- At intake: the topic leaves the pool as rejected with the reason "doomed", and the refill admits the next idea.
- At render: the job does not render the doomed topic. It retires it with the reason and renders the next pool topic in queue order.

**Testing:** tune on a synthetic dev set I build (doomed in each of the five ways, plus strong analogies). Past reels are a held-out set Lucas labels afterwards. Automated tests stay stubbed.

## Real-reel check, 2026-11-28

The check graded the last five rendered reels backwards. Encryption, the best of them, came close to doomed: its lost_early score of 0.54 came from counting actors. Hallucination passed easily, because the simulated viewer already knows how chatbots work.

Lucas: "The MAIN THING that matters for the understanding test is the FIRST 6 SECONDS OF THE ANALOGY."

The rendered analogy lines, split at 6 s (from assets/timing/04-analogy.json):
- Encryption: "You lock a box with a store padlock and your key, then mail it. Your friend has a copy. A thief grabs it on" | "the way. He owns the same padlock, but without the key, it won't open."
- Hallucination: "Type, I was born in, and keep tapping the word your phone suggests. A small town, and finished top" | "of my class in 2009. Sounds real. None of it happened. Your phone never checked your life."
- Attention: "The word bank asks the others: how much do you matter to me? Each answer gets a volume. River is loudest." | "Bank mixes in every answer by its volume, so it leans toward riverside, not money."
- LLM: "Tap your keyboard's middle suggestion, again and again. Trained on just your texts, it writes nonsense." | "Make it huge and feed it piles of books and websites. It continues from your question, and its picks make real answers."

Open questions: what must hold at the 6-second mark, where the test runs, and what it replaces.

### Built (doom-v2, analogy-writer-v16), and re-graded on the five reels

Lucas approved all three recommendations. What was built:
- A separate six-second read of the analogy, cut at about 100 characters.
- An `opening_lost` question in place of `lost_early`; the actor counting is gone.
- The opening read is the core of the teaches score.
- The rule is a HARD CONSTRAINT in the writer prompt and in story-design.md section 4.

Result: it still ranks the reels backwards.
- Encryption is DOOMED: needs_lesson 0.68, teaches 0.51.
- Hallucination is fine: opening_lost 0.05, teaches 0.64.
- LLM and binary are doomed on opening_lost (0.91 and 0.96).

Causes:
- The simulated reader always invents something to wait for (hallucination: "what does that have to do with the word hallucination?").
- Teaches swings run to run on the same analogy: the padlock went from 0.75 to 0.51, the combination lock from 0.34 to 0.89.
