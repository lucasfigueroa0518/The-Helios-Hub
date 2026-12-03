# Analogy selection and beat 5 (living plan, 2026-11-29)

Lucas, after the 10-topic script test set: "Programming language analogy SUCKS." Multimodal, HTTP request, RLHF and
encryption moved to worse analogies. "Beat 5, scene to concept, is still really confusing and doesn't drive a payoff
or tension." "How do we get it to reliably pick the best/right analogy?"

## Diagnosis (from the local jev_logs and job folders)
- The writer can produce the good analogy; the selection can't tell which one it is. Earlier HTTP request: "A printed
  order form" vs "A kitchen order ticket", the compare picked the form. This run: "A printed bank form" vs
  "Restaurant kitchen order ticket", it picked the ticket (a_over_b 0.46 / 0.59). Earlier multimodal: "Seeing a dog
  bark" vs "Changing money after a trip" (picked the dog); this run had no good candidate and took "Shop that takes
  every currency" (0.36 / 0.44).
- 4 of 10 topics had no choice at all: programming language (one candidate written), RLHF and encryption (the other
  failed false_cause at 0.60 / 0.68), embedding (none passed; least-bad used).
- The gates find faults, not quality: every candidate scores 0.15-0.45 on the same faults, good or bad. The compare
  is close to a coin flip on most topics.
- Writer prompt (`lib/explainers/ideas/generator.ts` ANALOGY_WRITER_INSTRUCTIONS, v20):
  - "the most direct comparison" appears three times and the writer keeps one of its own candidates by it ("keep the
    most direct one"). The model reads "direct" as "shares the most parts with the Lesson's wording": currency
    exchange for "converted into the same kind of numbers", a calculator for "translated into simple operations".
  - "mapping (two to four rows ... true as experts know the concept)" plus the loose_detail / false_cause gates reward
    a part for every part, which breeds invented details ("add or cancel" on a ticket, "tap two times three when you
    meant twenty", a shop taking three currencies at once).
  - Contradiction: the first line still says "business owners and curious professionals" (theme brief v6 is
    non-technical 15-45s getting better at AI).
- Beat 5 (`explainers/skill-overrides/faceless-explainer/references/story-design.md` § 5, "Scene to concept", in
  commit 6e425a71): the mapping rows read aloud one pair at a time ("The menu is the API. The dish is the reply"). It
  is an answer key, not a reveal. 4.3's beat 5 (2026-10-28 to 2026-11-28) was the "Definition payoff": the term with
  the analogy attached, then why it works (the scene's trait doing its job, and why that is the concept's job too),
  with the dictionary card as the reward.

## Decisions (Lucas, 2026-11-29)
- The analogies are "WEIRD and OVERCOMPLICATED". "It should be reaching for the easiest analogies that are highly apt
  for the core lesson and map well to the actual concept. NOT trying to map to the words given by the input."
  "A multimodal model's payoff is HIGHLY DEMONSTRABLE by a human brain seeing/hearing/understanding a dog barking!
  That is tied to the nature of the concept, which is what matters."
- Generation and picking both change. The writer writes 5 and stops choosing. "The chooser needs to have a high level
  view on things."
- Gates become a truth filter only.
- No forced spread of everyday worlds: "Best analogies."
- Calibrate against his picks: yes. But the rating lab comes AFTER the systems are built: build several angles on
  the writer and the chooser, then the lab scores each against his picks and we narrow to what performs.
- Beat 5 goes back to one reveal.

## Built on the side (2026-11-29; nothing in the pipeline changed)
Lucas: "Don't edit the actual infrastructure yet, built this as something on the side that will be approved or
disapproved by the lab. Also, please make sure the lab uses at least 15 topics." He approved the statement below with
its last line removed ("It is never chosen because its parts echo the words..."), the quality gates moving into the
chooser, and best + acceptable marks in the lab.
- `.tmp/analogy-lab/prompts.ts`: the statement (one owner), writers A and B, choosers 1-3.
- `.tmp/analogy-lab/lab.ts`: per topic, both writers write 5; code checks and Jev's gates mark truth fails
  (false_cause, is_the_system, real_names, a false first row); each chooser ranks each writer's survivors twice, in
  opposite orders, combined by rank sum (6 systems). One JSON per topic in `results/`.
- `.tmp/analogy-lab/rating-page.mjs`: the blind rating page (all 10 candidates per topic shuffled, no source shown);
  marks save to the artifact's db.
- `.tmp/analogy-lab/topics.json`: 15 topics (the 10 test-set topics plus token, RAG, rate limit, temperature,
  fine-tuning, which have analogies in Lucas's liked reference set). Smoke test on programming language: $0.39.

## Draft for Lucas (approved, last line removed)
What a good analogy is (one statement both the writer and the chooser work from):
  The best analogy is the one a newcomer gets fastest and leaves with the right picture of how the concept works.
  It is something they already understand, chosen for the concept's nature (what it fundamentally is and does),
  whose own reason for working is the lesson's reason, so understanding it is understanding the concept.

Variants to build (for the lab):
- Writer A: today's writer, returns 5, no picking, no "most direct", audience fixed.
- Writer B (nature first): names the concept's nature in its own plain terms before looking for things people
  already understand that share it.
- Chooser 1: sees all 5 side by side and picks against the statement above, holistically.
- Chooser 2: the same, plus the failure shapes this session found, written as principles, no examples.
- Chooser 3: a newcomer reader hears each analogy alone and says what they now think the concept does; the
  candidate whose reader ends closest to the truth wins.

## Earlier proposal (superseded by the decisions above)
1. Generate wide: one writer call returns 6-8 candidates from different everyday worlds; the writer no longer picks.
2. Gates stay a truth filter only.
3. A selector built for what makes an analogy good (the viewer has lived it; the reason it works there is the reason
   the concept works; no setup or invented detail; one moment). Variants to test: a teach-back reader (hears only the
   analogy, answers two questions about the concept) and a swapped-order ranking judge.
4. Calibrate before trusting: a rating lab of ~12 topics x 8 candidates that Lucas rates on one page; ship the
   selector variant that picks a top-rated candidate on at least 8 of 10 held-out topics.
5. Beat 5 back to one reveal: the turn's reason said about the concept, not a parts list.

## Lab round 1 results (2026-11-29)
Lucas rated 15 topics blind; 12 got a Best (programming language, rate limit and temperature had none: "None were good. Scope/map was off." / "None were great").

| System | Best | Best or OK | Miss | Nothing to pick |
|---|---|---|---|---|
| A1 (writer A, chooser 1: the statement) | 6 | 8 | 3 | 1 |
| A2 (writer A, chooser 2: statement + failure principles) | 5 | 8 | 3 | 1 |
| A3 (writer A, readers + grader) | 4 | 6 | 5 | 1 |
| B1 / B2 / B3 (writer B, nature first) | 1 / 2 / 2 | 5 / 6 / 4 | 7 / 6 / 8 | 0 |

- Writer A had Lucas's Best in its 5 on 10 of 12 topics; writer B on 2 of 12. Generation with writer A is mostly fine; choosing is the weak link.
- The truth filter removed 14 candidates Lucas marked, all but one for false_cause, including two Bests (diffusion: finding a dog in clouds; encryption: locked box in the mail). It left writer A nothing for embedding.
- Chooser misses lean toward workplace or near-the-system pictures (help desk worker, phone autocomplete) over plain lived ones Lucas picked (puppy training with treats, singing a half-known song).
- Programming language failed at the idea level (scope and lesson), not the analogy.

## Round 2 (2026-11-29)
Lucas: yes to keeping writer A only, yes to false_cause no longer removing candidates, yes to round 2; "we absolutely need a new round with a few fresh topics to confirm it."

Re-chose on round 1's writer A candidates (no new writing), false_cause flagged ones kept, other truth checks still remove. $0.76.
- R1: chooser 1, told to judge the reason-for-working truth itself. Best 5, Best or OK 7, miss 5.
- R2: R1 plus "prefer what the viewer has lived over what they only watched, a role never held or a device whose workings they never see; plain moment over staged; nothing from the concept's own world". Best 6, Best or OK 9, miss 3.
- (Round 1 A1 for reference: Best 6, Best or OK 8.)
- R2 fixed RLHF (toddler learning to answer, OK) and hallucination (singing a half-known song, Best). It still missed diffusion (scribble into a cat over dog in clouds), embedding, and fine-tuning (picked new worker reading team emails).
- One topic of difference is within noise on 12 topics, so the fresh round decides.

Fresh confirmation round: context window, AI agent, neural network, overfitting, prompt injection. Ideas $0.37, writer A + truth checks $0.51, R1/R2 picks $0.31. R1 and R2 disagree on 3 of 5. Blind page: https://claude.ai/artifact/RuUZNiygsF3xMFMKiTAmcx (score with score.mjs <dir> results-fresh-r2 R1,R2).

### Fresh round results (2026-11-30)
Lucas gave a Best on 2 of 5 (overfitting, prompt injection); the other 3 had one OK each and no Best.
- R2 picked something acceptable on 4 of 5: overfitting Best (memorizing the practice test), AI agent OK, context window OK, neural network OK. Missed prompt injection (smart speaker hearing the TV over his Best, fridge notes for the babysitter).
- R1 picked something acceptable on 2 of 5 (context window, neural network, both shared with R2); missed AI agent, overfitting, prompt injection.
- R2 confirmed as the chooser. Neural network's only acceptable candidate was false_cause flagged: demoting that check paid off again.
- New weak link on fresh topics: writer A had a Best on only 2 of 5 and a single acceptable candidate on the other 3.

## Proposed round 3: writer that escalates (2026-11-30, not built)
Lucas: "One individual LLM call comes up with the best analogy it can think of, and then a second LLM call uses that first analogy as the starting point that it now has to make 4 analogies better than." Same guidance throughout, so "Better doesn't mean more complicated or confusing." A/B: the second call does or does not see the picker's criteria. "The picker needs to be super blind to the fact that the writer is trying to make each analogy better than the last."
- W1: call 1 writes one; call 2 writes 4 that each beat the last, under the writer guidance only.
- W2: same, and call 2 also sees R2's criteria.
- The picker is R2, given the 5 shuffled with nothing that says how they were made (Borda over two orders, as before).

### Round 3 run (2026-11-30)
Lucas: 7 topics plus "5 held out topics"; asked how duplicates are handled; approved $2.
- Ran on the 7 (rate limit, temperature, the 5 fresh) for $1.85. Each topic: old writer A five + call 1 + W1's 4 + W2's 4 = 14 candidates. The R2 chooser picked from each system's five, shuffled.
- Duplicates: near-duplicates (name or explanation word overlap >= 0.5) merge into one card; a mark on a card counts for every candidate in it, whichever system wrote it. 98 candidates became 74 cards.
- The escalating writers often came back to the old writer's ideas (whiteboard, practice test, babysitter fridge notes).
- The chooser picked the fifth (last escalated) analogy on 9 of 14 W1/W2 picks, without knowing the order.
- Blind page: https://claude.ai/artifact/DcA3u3JvYYRwQKx1WHssYv (score with the r3 scorer).
- Held-out 5 topics come after scoring, with only the winning writer plus the old writer, so they test a choice already made.

### Round 3 results (2026-11-30)
Systems (R2 chooser on each writer's five), 7 topics: OLD Best 2, OK 0, miss 5; W1 Best 1, OK 2, miss 4; W2 Best 1, OK 1, miss 5.
Where Lucas's marks came from (cards each source wrote): old writer had his Best on 5 of 7 topics; call 1 on 3; W1 on 0; W2 on 2. Accepted escalated candidates by position 2/3/4/5 = 2/2/3/1: later was not better in his eyes.
- Escalation did not beat the old writer. The old five held the Best on 5 of 7 topics, but the chooser found it only twice: the chooser is the bottleneck again.
- Ratings shift with the set: AI agent's Best is now "Doctor running tests" (unmarked in the fresh round) and "Hunting for lost keys" (OK then) is unmarked; neural network's earlier OK is unmarked. A one-topic difference between systems is noise.

## Round 4: real tech allowed (2026-11-30)
Lucas approved proposal v2 (`real-tech-picture-proposal.md`): allow, not prefer, real tech. Lab only: writer A loses
"clearer to the viewer than the concept's technology" and gains "It may show or touch the real technology when that
makes the explanation clearer."; is_the_system and false_cause no longer remove; R4 chooser = R2 minus the
same-world line.
- 17 topics (round 1's 12 with a Best + 5 held-out), 85 new candidates, $1.92. Blind page:
  https://claude.ai/artifact/Mh2Jw7kLKPipxZJyS1sBbs (137 cards; OLD = R2 pick on the old five, NEW = R4 pick on the new five).
- The writer barely used the permission: no new candidate scored as the real system, and only about 5 of 85 touch
  everyday tech (phone word suggestions, group chat, photo and voice note chat, phone keyboard, phone helper).

### Round 4 results (rated 2026-11-30)
Lucas: "this is the BIGGEST LEAP FORWARD in quality we've seen... the good analogies are hiding behind bad
instructions that we've written."
- Writer recall (topics with a Best = 14): the new writer wrote the Best on 11 topics, the old writer on 6 (some
  shared). Marked cards overall: new 22, old 17.
- Chooser picks: OLD (R2) Best 4/17, best-or-OK 9; NEW (R4) Best 3/17, best-or-OK 5. The chooser is the bottleneck:
  it ranked Lucas's Best 2nd-5th on most misses, and its reasons favour the candidate that maps the most parts
  ("captures the whole arc", "full lesson", "whole mechanism") over the one grasped fastest.
- Real tech: the chooser picked phone word suggestions (hallucination) and texting a photo and voice note
  (multimodal); Lucas marked neither. Only "Reading a group chat" (attention) got an OK. His notes still ask for
  more real tech: API "could've leaned into the actual tech a little more"; fine-tuning "could've been a little
  more real".
- No Best: API, diffusion model, fine-tuning, token.

### Round 5 decisions (2026-11-30, lab only: `writerR5System`, `CHOOSER_R5` in prompts.ts)
- Writer: the list of worlds ("daily life, home, food and cooking, ... popular culture") becomes "the phones and apps
  they use every day included". The "everyday form outside technology ... reach for first" line stays (allow, not prefer).
- Chooser: "fastest and most truly" became one question, "which one would this viewer grasp fastest while leaving with
  the concept's true cause? Mapping more parts does not make a candidate better." "or from a device whose workings they
  never see" deleted. One owner for the rule, so no add-on line pulling against the old question.
- Chooser replay bench on past ratings: Lucas said not yet. "As we make the writer significantly better, the shape of
  some of the analogy ideas is changing... the quality/consistency of the data becomes different."

### Round 5 result + direction draft (2026-11-30, awaiting Lucas)
Round 5 (API, fine-tuning, $0.25): Lucas's Best = Phone weather app (round 5 writer, real tech) and Family doctor
becoming a specialist (round 4 pool). The R5 chooser picked neither (restaurant menu; phone keyboard). Lucas: "the
picker's not aligned with our new direction, which we're still very much figuring out! ... define the direction ...
so we can have all the prompts align."

Draft direction (v1, to replace the approved statement as the one owner every prompt points to):
"The best analogy is the one a newcomer gets fastest and leaves with the right picture of how the concept works.
It is something they already understand, whose own reason for working is the lesson's reason, so understanding it
is understanding the concept. It can be an everyday thing or moment, or the real technology they already use,
shown doing the concept's job with the hidden step made plain. Neither kind is preferred: the one that makes the
cause easiest to see wins. A comparison is never chosen just to be different from the real thing, and the real
thing is never chosen when its working stays as hidden as the concept's."
Open: ordering vs the writer's "everyday form outside technology ... reach for first"; where it lives; then a
prompt-by-prompt alignment pass (writer, chooser, gates, script writer beats 2 and 6, idea stage).

Direction v2 (Lucas's edits 2026-11-30: "...the one that requires the smallest cognitive effort between the
explanation and the understanding of the real concept wins." END there; on the hidden-step condition: "we don't want
to TRY to make something hidden or confusing... If we make the concept very opaque off the bat, that's ok. As long as
it's in every day terms they can understand."). It replaces the approved statement as the one owner:
"The best analogy is the one a newcomer gets fastest and leaves with the right picture of how the concept works.
It is something they already understand, chosen for the concept's nature (what it fundamentally is and does), whose
own reason for working is the lesson's reason, so understanding it is understanding the concept. It can be an
everyday thing or moment, or real technology they already use, told in everyday terms. Neither kind is preferred: the
one that requires the smallest cognitive effort between the explanation and the understanding of the real concept wins."
(v1 had dropped "chosen for the concept's nature" by mistake; restored.) Alignment list shown to Lucas, awaiting go.

Alignment list (Lucas approved W2-W6, G1-G3, C1, I1, I2; G2 = judge only whether the telling puts its workings in
everyday words). W1 sent back: "phones and apps doesn't cover all the technology they already use. This list needs
to move to buckets at a higher conceptual altitude and it needs to be more exhaustive." Audit 2026-11-30 found more:
- P1 production writer opening: "the most direct comparison, never the most inventive one" and no direction
  statement at all (only the lab writer carries it) -> the direction v2 statement.
- C2 lab picker: "Prefer a plain everyday moment over a staged situation" -> "Prefer a plain moment ...".
- S1 idea scoring (jev/questions/idea-scoring.ts): analogy rubric question, judge and anchors ("one well-known
  everyday situation", "understands the situation better than the concept"), "one everyday analogy" (l.42), "highly
  visual everyday analogy" (l.67, l.75) -> "situation or thing, everyday or real tech they use"; least-effort wording.
- S2 idea scoring audience (l.29): "nontechnical business people to technically curious professionals" -> v6 audience.
- G2 label (ideas/analogy.ts l.71) follows the reworded no_layer.
- Open: a real-tech analogy can be the same case as the idea's map_position (beat 6 already bans repeating it).

### Round 6 results (2026-12-01; $2.04; page https://claude.ai/artifact/URZmXsJJdqU6TLEHE8WbzJ)
Marks were prefilled from rounds 4/5 at Lucas's request (near-copies of marked cards added as OK); he kept all 16
unchanged and added API OK = Ordering from a restaurant menu. So the scores measure agreement with his standing favourites.
- Writer v6 re-wrote 7 of his 14 Bests (merged cards) and 10 OKs; no new card displaced a Best.
- Picks: R4 Best 3, best-or-OK 6; R6 Best 1, best-or-OK 5. Counting R6's two near-copy picks (secret code note,
  library shelves by topic) as hits, both pickers find 3. R6 ranked his Best 2nd-3rd on five topics (5th on gradient
  descent).
- R6 picks lean literal: the concept's own material or a device doing nearly the same job (Reading the word bat,
  Phone keyboard guessing words, Color picker in a photo app, Using an ATM). His Bests are felt moments one step
  away (Hearing duck at a ballgame, Singing a half-known song, Tuning a guitar by ear, Grocery store aisle numbers).
  Read: "least cognitive effort" is being taken as "closest to the concept".

### Round 7 (2026-12-01): direction v3, picker effort line, held-out 10
Lucas's reasons (round 6 pairs): the half-known song wins because people "fully understand how that works", while the
phone keyboard "is a concept that some people don't fully understand"; guitar vs shower knobs is a tie; "duck" at a
ballgame is "more of a visual explanation"; colors add "another layer... visual meaning" to embeddings. Approved:
direction v3 = "real technology they already use and know how it works"; picker (CHOOSER_V7) adds "Effort is
everything the viewer must do to get from the analogy to the concept: know how the analogy itself works (using a
thing is not knowing how it works), picture it, and carry any idea of its own that the concept does not have."
- Re-pick of round 6's full card sets ($1.53): V6 and V7 chose the same card on 16 of 17 topics; both hit his Best 3/14,
  best-or-OK 7. His Best ranked a little higher under V7 (rank sum 56 vs 63). The line barely moves the picker.
- Held-out 10 (topics-heldout2.json from the local pool: algorithm, API key, environment variable, binary, GPU,
  inference, logic gate, large language model, rule-based system, prompt), writer v7 + CHOOSER_V7, $1.18. Page:
  https://claude.ai/artifact/VnGELWxiFepZ88tZYLxfiU. Watch: the picker chose Phone keyboard word suggestions (LLM)
  and the writer wrote "Your phone's SIM card" for API key, both against Lucas's stated reasons.

### Round 7 held-out: Lucas's ratings (2026-12-01)
- Bests on only 3 of 10 topics (algorithm: cake recipe; API key: charging meals to your hotel room; GPU: stadium crowd card picture). 7 topics had no Best, only OKs: the writer is not yet producing a clear winner on unseen topics.
- Picker V7: Best 1/3 (cake recipe), best-or-OK 3/10. Lucas's Best ranked 1, 4 and 5 of 5.
- Real tech: OKs went to phone language setting, Maps Home button, phone keyboard suggestions, microwave door, home thermostat. SIM card got no mark.
- Read: the picker favours the literal/transactional option (card number at checkout, checkout lanes, light switches) over the vivid everyday picture Lucas chose (hotel room tab, stadium card stunt).
