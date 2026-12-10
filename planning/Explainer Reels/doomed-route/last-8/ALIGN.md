# Teaching + Doomsday 2.0: alignment (Bald-Eagle, started 2026-11-28)

Status: aligning. Nothing is built and nothing is committed.
- Lucas's notes, verbatim: `LUCAS-NOTES.md`.
- Traces, with file:line citations: `TRACE-IDEAS.md` (idea and analogy stage) and `TRACE-SCRIPT.md` (script stage).

Lucas: "This system really truly doesn't work. lets start from scratch." The doom check v1/v2 in `lib/explainers/ideas/doom*.ts` is replaced, not tuned.

## Goals (Lucas)
1. The system makes better reels: how well, and how clearly, it teaches something to somebody.
2. The Doomsday system understands what reels are bad and why, and catches the ones that are truly doomed.

Constraints:
- "We don't just want to add instructions": change what currently causes the output.
- No contradictions remain, and nothing new contradicts.
- Right altitude, and each responsibility in the right place.

## Structural causes (from the traces, ranked)

1. **The reel orbits the definition, not what the viewer should understand.**
   - The analogy must share the definition's defining trait (generator.ts:360, 365).
   - Beat 2 may use only words the analogy later shows (story-design.md:107).
   - Beat 5 must restate beat 2. Six places lock this in: story-design.md:141, the storyboard skeleton, lint 1061, director SKILL.md:74 and 148, and minimums.md item 3.
   - "Why it matters" (the Map) ranks below everything else (generator.ts:366) and appears only in beats 6–7.
   - The result: the analogy re-teaches what the definition said (binary twice), beat 5 repeats beat 2, and the new idea gets bolted on as something the scene can't show ("a letter or a color", "65 / A").
   - Reels: binary #31 and #90, inference, attention, hallucination.

2. **The analogy must carry a list.**
   - The payload is several claims. The analogy gets 3–6 rows, of which the reel maps 3–4 (analogy.ts:223).
   - The missing_step gate demands every step and its origin (analogy-check.ts:68).
   - This contradicts "one idea… no steps to follow" (generator.ts:357).
   - Reels: inference's three chef steps, LLM's training rows, attention.

3. **Nobody owns "can a newcomer follow this from the first words?"**
   - The gates check truth, is-it-the-system and names. The pick is "remember and repeat" (analogy-check.ts:91).
   - Several prompt rules aim at memorability instead: "one detail… often a little funny" (generator.ts:363) and "the name is a handle a viewer could repeat" (generator.ts:356).
   - The script stage bans a setup phrase (story-design.md:130 and its lint). The opener that used to name the scene is off.
   - The script compresses 50–70 words of prose to 22–38. Context is cut first; the funny detail stays.
   - Reels: hallucination, LLM, rule-based (mid-action starts, bees, laminated card, "phone's life story", bank→river).

4. **Truth is checked against the generator's own lesson.** It is circular: no check compares the scope or payload with what an expert would say. Reels: hallucination ("smooth and sure"), rule-based ("by hand"), attention ("scores… mixes in").

5. **Pictures get no time.**
   - Picture time equals voice time: the 0.2 s pause cap (Lucas, 3.2) plus the 0.15 s hold.
   - "Don't describe what the picture shows" blocks spending voice on a new scene.
   - Key context moved onto labels that show for about 1 s.
   - Reel: attention.

6. **Fix rules make it worse.**
   - "Fix a minor item only in a beat you're already rewriting" kept #90's 65/A gap.
   - The ±10 % word budget packed more into #91.

7. **Every simulated reader is too capable.** Readers and the doom check read the prose (storyboard scene lines, the analogy text), slowly, with full context. A viewer hears it once, and context flashes by in about a second. This is why the doom check graded these reels backwards.

**Encryption worked** because its single idea (the method is public, only the key is secret) is the padlock's own trait:
- The definition trait, the payload and the scene were one target.
- It opened on a stake ("A thief grabs it").
- Every part belonged to one scene the viewer already knows.
- Beat 5 added a new row instead of repeating beat 2.

The missing_step gate nearly failed it (0.49 against a 0.5 bar).

## Contradictions found (to resolve, not leave)
- generator.ts:357 "no steps to follow" vs generator.ts:361 "no step the Lesson depends on is skipped" and analogy-check.ts:68.
- generator.ts:357 "one idea, not a scene" vs the uncommitted generator.ts:358 "the viewer already pictures the everyday scene".
- generator.ts:358, the six-second stake rule, vs the golden set at generator.ts:371 ("sets the bar"), whose examples open on instructions.
- story-design.md:130, the setup-phrase ban and its lint error, vs the new six-second rule.
- generator.ts:80 "scope reaches out to the layers" vs the theme brief's "Scope every idea aggressively".
- generator.ts:366 "never trade analogy strength for the Map" vs generator.ts:76 "write with the map in view" and beat 7 landing on the Map.
- story-design.md:104 "write the definition fresh" vs story-design.md:107 "every content word shown by the analogy" and "the Payload never changes".
- craft.md "hold longer on a new image" vs house-style's 0.2 s pause cap.
- Rules owned twice, in different words: word ranges, staging truth, plain words, and the six-second rule (generator.ts and story-design.md).
- The map_position schema text (generator.ts:132) is stale against generator.ts:76.

## What lost the viewer (Lucas's signal, for Doomsday 2.0)
The viewer leaves when unanswered questions pile up early, not at one bad beat: "I have so many questions that I'm just like, 'Screw this.'"

Observable causes in these reels:
- No scene, context or stake at the analogy's start.
- A new unexplained thing (bees, laminated card, 65, "letter or color").
- An analogy that adds a layer instead of removing one (switches onto 0/1).
- A fact the viewer doesn't share (bank→river; keyboards learn from your texts).
- A payoff that repeats the definition instead of linking the scene to the concept.
- A definition that is wrong or vague.

## Decisions (2026-11-28)
1. **One backbone per reel: the understanding.** This is the one thing the viewer can explain afterwards, including why it matters (Lucas: "1 yes").
   - The analogy aims at the understanding, not at the definition's trait.
   - The definition line is plain and stands on its own.
   - These go rather than being patched: the list-style lesson, the every-step gate, the "funny detail" rule and the "repeatable name" rule.
2. **Beat 5 stops restating beat 2** (Lucas: "2 yes"). It says which part of the scene is which part of the concept, then why.
3. **The doom check runs in two places** (Lucas: "3 yes").
   - **At intake**, on the definition and the analogy. If doomed, the topic is skipped and the next idea is admitted.
   - **On the finished script, before render.** Lucas: "the doom check of the finished script should be able to trigger a round of edits, one more review, and if it's still doomed THEN it is skipped."
     - The skip means the next topic is rendered.
     - This is a second exception to fail-open, next to the intake skip. The 2026-10-27 rule "fail open and carry the warning" still holds for everything that isn't doomed.
     - The render already has this loop shape: the 4.2 understanding test runs one diagnosis, one fix session, then one re-test. The script doom check takes over that slot, so one reader owns "does the finished script teach". It does not run beside it.

**Flag on decision 1.** The "funny detail" and "repeatable name" rules come from Lucas's 13 good analogies (2026-10-25). They share these traits: a short name that is the whole picture, a widely known role or situation, and "one concrete, often funny detail". The rules have not been removed; this is waiting on Lucas (stage 2, question 2).

## Decisions, round 2 (2026-11-28)
4. **The script writer keeps writing the definition line** (Lucas, on whether the idea stage should own it: "no. Just make sure the script writer is disciplined in the right ways").
   - The line must be plain, true on its own, and free of the analogy's words.
   - The script doom check judges it inside its existing call.
5. **Narrow the funny-detail and repeatable-name rules; don't delete them** (Lucas: "sure").
   - A detail stays only when it carries the point.
   - The name is the writer's handle. The script never uses it as a "like X" tag.
6. **Labels on the 8 reels are recorded but not used yet.**
   - Doomed: hallucination, attention, LLM, binary #90, inference, rule-based. Fine: encryption. Flawed: binary #31.
   - Lucas: "don't leverage this yet. The old bad reels don't matter. Our first priority right now is to make better reels."
   - **Order:** the teaching changes come first and get built and run first. Doomsday 2.0 follows.

## Stage 2: responsibilities (proposed; part 1 changed by decision 4)

| # | Part | Owns | Reads | Never decides |
|---|---|---|---|---|
| 1 | Idea generator | The understanding (how it works plus why it matters to this viewer, one cause) and the one-line definition, plain and true | term, syllabus, altitude, map | the analogy; how beats are worded |
| 2 | Truth check (inside an existing call) | Whether the understanding and the definition match what an expert would say. It judges against the term, not against the generator's own text | term, understanding, definition | style; followability |
| 3 | Analogy writer | One known role or situation the viewer recognises in its first words. One turn in it shows the understanding's cause, with nothing to work out or wait for. It removes a layer, never adds one | understanding, definition, altitude | the definition; extra lessons |
| 4 | Analogy gates and pick | Cut untrue rows. Pick by how well the analogy teaches (Lucas, 2026-11-28), not by memorability | analogy, understanding | rewriting the analogy |
| 5 | Intake doom check | A viewer hears the definition and the analogy once, and the check keeps a running list of the questions left open. If doomed, the topic is skipped | definition, analogy | fixing anything |
| 6 | Script writer | Beat 2: the definition as given. Beat 4: the scene, which it may set up. Beat 5: which part of the scene is which part of the concept, then why. Beat 6: a real example using only what has been explained. Beat 7: why it matters to you | the brief | the definition's truth; the understanding |
| 7 | Storyboard and frames | Pictures that show what the voice says. A new scene is named by the voice | script | wording |
| 8 | Script doom check (replaces the 4.2 understanding test) | A viewer hears the finished script once, line by line. If doomed: one edit round, one review, then a skip if it is still doomed | the script as spoken and seen | fixing it itself |

## Stage 3: principles (proposed, awaiting Lucas)

| Principle | Source | Where it goes |
|---|---|---|
| P1. Cue the familiar first: the viewer stands in the known scene before anything happens in it | Glynn, Teaching-With-Analogies model | 3, 6 |
| P2. Relations, not surface: an analogy teaches when its cause matches the concept's cause. A surface likeness adds a layer | Gentner, structure-mapping (1983) | 3, 5 |
| P3. Seductive details hurt learning: an interesting detail that isn't the point pulls attention off the point | Harp & Mayer (1998); Mayer's coherence principle | 3 |
| P4. Limit what is held at once: when a viewer hears it once, every new element adds load | Sweller, cognitive load theory; Mayer's segmenting principle | 3, 5, 8 |
| P5. Pre-training: name the parts before the process runs | Mayer, pre-training principle | 6 (resolves the setup-phrase ban) |
| P6. Curse of knowledge: a reader who knows the answer, or reads at leisure, underrates confusion | Newton (1990) tapping study; Heath & Heath | 5, 8 (readers hear it once; the term is replaced by an invented word) |

Decisions on stage 2 and 3: parts 2–8 of the table stand. Part 1 changed (decision 4). The principles were accepted along with the questions.

Decisions, round 3 (2026-11-28):
- The analogy is about 30–38 spoken words with 2–4 rows, used nearly as written in beat 4 (Lucas: "Yes").
- The beat 5 card is decided before the build (Lucas: "Wait lets make a decision about beat 5 first"). Mockups are in `../beat5-options/index.html`.

- **Beat 5 is option C** (Lucas: "C: picture pairs them"). The dictionary card leaves beat 5. Captions sit at the top as in every other beat, and the picture pairs each scene part with its concept part, lighting each pair as the voice names it.

## Stage 4: inventory, teaching changes first (proposed)

G = generator.ts, Q = analogy-check.ts, SD = story-design.md.

**Idea stage (G)**

Kept:
- TERM_RULE (reaches out to the layers)
- PLAIN_WORDS_RULE and TRUTH_RULE
- ALTITUDE_RULE
- map_position

Changes:
- **REEL_SHAPE (G:62):** "one well-known analogy whose defining trait is the concept" becomes "one known situation whose turn shows the understanding". This also fixes the theme brief v4, which repeats it.
- **The payload becomes the understanding (G:73).** It is one sentence holding one cause: how the concept works and why that matters to this viewer, at their altitude.
  - It is never a list of claims, and it holds no example of its own (the "'bank'" example in the attention payload became the analogy).
  - The Map feeds the "why it matters" half.
- **The payload rewriter (G:249)** reads the same shared rule.
- **The theme brief:** "Scope every idea aggressively" goes. "Do not cram several lessons" stays. This is a DB row in prod and local, written at ship time.

**Analogy writer (G:353–386)**

Kept:
- plain words
- true where it maps and honest where it breaks
- a world every adult shares
- the contrast rule
- no brands or characters
- "rejected analogies" (G:368)
- the golden set as the bar
- the name as the whole picture

Changes:
- **"One idea, not a scene" (G:357) and the six-second rule (G:358) become one rule.** It covers a known role or situation whose name or first words put the viewer in it before anything happens (P1, P5), one turn in it, and no steps to follow or cast to track. This resolves contradiction 2. The golden examples meet it, because their names are that situation.
- **The defining-trait rule (G:360) and the Lesson pick (G:365) become one rule.** Its turn happens for the same reason the understanding gives (P2). It takes a layer away: the everyday thing must be clearer to the viewer than the concept, and never the concept itself or a lookalike of it (binary #90).
- **Truth (G:361):** "no step the Lesson depends on is skipped" becomes "every part it shows behaves like the real part; it shows the one cause and leaves other steps out rather than getting them wrong". This resolves contradiction 1.
- **The funny detail (G:363)** becomes: one concrete detail stays only when it carries the point; a detail the viewer would ask about and never get answered is cut (P3, decision 5).
- **The Map context line (G:366):** "ranked below everything, never trade strength" goes. The Map now lives in the understanding.
- **The goal line, and the line "keep the one a viewer would most likely repeat to a friend",** become "the one a newcomer hearing it once would understand".
- **The explanation length is written to the beat's spoken length** (about 30–38 words), so the script stops cutting the setting out. Rows are 2 to 4 and cover only the parts the scene shows (MIN_ANALOGY_ROWS 3 becomes 2; MAX 6 becomes 4).

**Analogy gates (Q)**

Kept: same_concept, false_part, false_cause, is_the_system, real_names.

Changes:
- **missing_step goes.** Its job is now false_cause plus the "one cause" rule. It nearly failed encryption.
- **a_over_b is reworded:** "Would a newcomer hearing it once understand the understanding more clearly from this analogy than from the other?" (teaching decides, Lucas 2026-11-28).
- **The uncommitted teachScore pick and the third call, which depend on doom.ts, are removed** along with the old doom check.

**Brief:** analogy.ts:223 "the reel maps the first three or four" becomes "the rows are the parts the reel shows".

**Script stage**
- **Beat 2 (SD:101–108).** Kept: one plain sentence of about 15 words or fewer, true as experts know it, what kind of thing and then what it does.
  - Removed: the literal template "[Term] is a [kind of thing] that …", which pollutes every definition, and SD:107 "every content word is shown by the analogy".
  - Added in its place: free of the analogy's words, and never the understanding's loose words (decision 4).
- **Beat 4 (SD:130).** The setup-phrase ban and lint 167–168 go.
  - They are replaced by "the first words place the viewer in the analogy's situation, as BRIEF gives it; keep the analogy's opening when trimming".
  - The six-second rule's text in SD goes, because the generator owns it.
- **Beat 5 (SD:141–146).** This beat now says which part of the scene is which part of the concept (the turn first), then why that is the concept's job, never beat 2's sentence again (decision 2).
  - The lock is lifted everywhere it is locked: the storyboard skeleton, lint 1061, director SKILL.md:74–77 and 148–150, and minimums.md item 3.
  - The dictionary card is waiting on Lucas (question 1).
- **Beat 6 (SD:152).** "walks the anchor scene's steps" becomes "shows the understanding's cause in one real case, using only things the reel already explained" (the 65/A case).
- **Beat 7.** Kept, with "defining trait" changed to "the turn".
- **Pictures.** Kept: the 0.2 s pause cap (Lucas, 3.2). Changed: craft's "don't describe what the picture shows" makes an exception for naming a new situation.
- **The script's fix rules and the ±10 % budget** are left for the Doomsday 2.0 phase, which owns fixes.

**Later (Doomsday 2.0, after the teaching changes run):** replace doom*.ts and the 4.2 understanding test with the two checks (decisions 3 and 6).

## Stage 5: the new flow
term → **idea generator** (understanding, altitude, map) → **analogy writer** ×2 (known situation, one turn, the understanding's cause, beat-length) → **gates** (truth rows, cause, is-the-system, names) → **pick by teaching** → BRIEF → **script writer** (2 definition, 4 situation then turn, 5 scene→concept and why, 6 real case, 7 why it matters) → storyboard and frames → render. Doomsday 2.0 later inserts one check after the pick (skip) and one after the script (edit, review, skip).

## Build state (2026-11-28, local, uncommitted)

Built by owner A (`BUILD-A.md`) and owner B (`BUILD-B.md`) against `CONTRACT.md`. The old doom check is archived in `../v2-archive/`.

**Integration fixes (main session):**
- **Analogy writer opening rule:** the stake is restored ("knowing what is at stake there (what someone in it wants, needs or risks)"). Lucas's binary note: "there are no stakes".
- **ALTITUDE_RULE:** the "familiar" payload no longer allows "how it connects to things they know" with no cause. This contradicted the one-cause payload.
- **Beat 5 voice:** "each other part the reel maps" → "only the other parts a viewer needs to follow it" (P4, load).
- **Anchor scene steps:** 3–5 → 2–4 ("the situation as it stands, its one turn, and what the turn leads to… Never a step the analogy does not have"). The lint's STEPS_RANGE is now [2, 4].
- **Idea scorer:** Q3 is now v5. It no longer rewards "an analogy whose defining trait is the concept's"; it rewards a known situation whose one turn happens for the concept's own reason. Code, register and tests are aligned.
- **Cleanup:** job.ts's leftover `headword_term`, and a stale brief assertion in the render test.

**Left as is, flagged to Lucas:**
- The golden examples are verbatim. Some (LEGO, DJ, residency) are fact lists or "=" shorthand and could pull the writer toward lists.
- "Here's a real example:" is still the beat 6 framing.
- REEL_SHAPE still starts with "one curiosity gap", although the opener is off.
- The idea-stage prompts call the payload "the Lesson"; BRIEF calls it "Payload" (no renames, per the contract).

**Effect on the pool:** the analogy writer is now v17, so every pool topic's stored analogy is out of date. Each topic re-picks at render (2 writer calls plus Jev). Pool payloads were written by the old generator, so for a clean test, fresh ideas are better than old pool topics.

## Analogy strength (2026-11-28, after the ideas-only runs; IDEAS-RUN-1…4.md)
- The second writer call sees the first call's analogy and writes a different situation (Lucas: "so they're not duplicates").
- Gates v5: four strength gates from Lucas's critiques (lost_opening with "A stake the viewer would feel without being told counts", loose_detail, no_layer, misread_word) beside the truth, real-system and real-name gates.
- One turn is judged only in the pick (compare v4), not as a gate (Lucas: "pick only"): as a gate it failed 34 of 36 in two wordings. The pick counts a setup the viewer has to be told how it works as an event (Lucas: "it costs attention").
- The analogy may name the concept inside the scene (Lucas: "That can actually be GOOD").
- Parked by Lucas: the "confident" claim in payloads. Open: payloads still bundle claims, which forces two-part analogies.
- Payload: a 45-word cap (Lucas: "word cap at 45") in PAYLOAD_RULE plus a code check that rewrites once when over (evaluate.ts `checkPayloadLength`, payload-rewriter-v7 names the fault). The Jev "second claim" check was tried and removed: it scored every chained payload as one claim (IDEAS-RUN-5.md). Run 6: all payloads 35–45 words, no rewrites needed.

## Render review 1 (2026-11-28): overfitting #96 "solid"; prompt injection #97 traced
Lucas: "when it says that's why the gradebook stays locked, was absolutely irrelevant and unnecessary"; "it's almost being framed as something that only happens through email"; "at its core what it is trying to get an AI to do something that it wasn't supposed to do"; "the first visual needs to understand the weight of its responsibility."
Traced roots (proposals, not built):
- R1 The analogy stages the Payload's "why it matters" as an extra beat. The writer reads the whole Payload as its Lesson; nothing says the consequence is beat 7's alone. Beat 4 now says the explanation nearly verbatim, so the add-on is spoken. A mapped add-on passes the loose-detail gate.
- R2 One instance owns the concept. Map position must "name a specific place, never a category"; PAYLOAD_RULE takes why-it-matters "from the map position" (conflicts with "holds no example of its own"); beat 6's example and beat 7's takeaway both come from the Map. The instance spreads into the payload, the mapping's concept column, beat 5, 6, 7 and frame 2. No rule owns "the concept's general form vs one instance of it".
- R3 Frame 2's picture rule gives the first picture the hook job only, "in this reel's own subject"; nothing says the first picture becomes the viewer's model of the concept, and nothing keeps beat 6's instance out of frame 2.

### R1–R3 built (2026-11-28, uncommitted)
Edited existing rules in place; no new rules beside them, no topic names.
- **R1 (analogy shows the cause only):** the writer's turn rule (generator.ts) now says the scene shows the cause and what the turn leads to there, never why the Lesson matters to the viewer — that is beat 7's takeaway.
- **R2 (broadest true scope):** PAYLOAD_RULE drops "why it matters comes from the map position"; both the cause and why it matters hold wherever the concept is at work, never one channel, app or case. map_position (rule + schema) is "one place the concept is at work, never its whole scope" and replaces "Write the scope with the map in view". Mapping `concept` column names parts as in every case. story-design.md: beat 2 voice at broadest true scope; Map position = one place; beat 5 names concept parts as in every case; beat 6 framed as one case among many; beat 7 lands on the Payload as true wherever the concept works, the Map's place as one case.
- **R3 (first picture = general form):** beat 2's picture rule now says it is the viewer's first picture of the concept, so it shows the general form, never one instance, never beat 6's example or its material. frame.md § The first frame (recipe + preset copy) points at that rule.
- Tests: Explainers suite 683 pass, 0 fail; tsc 0 errors.
- Proof renders queued: algorithm (job #98) and programming language (job #99), syllabus ranks 2 and 4.

## Render review 2 (2026-11-28: algorithm #98, programming language #99)
Lucas: "fight against contradiction instructions (find them, anticipate them, do not let them happen), stay at the right level of prompting altitude, and avoid example pollution."
- Analogies forced. Algorithm: "this concept lives in everyday life outside of tech… the analogy here can absolutely be… an actual algorithm where we explain its qualities instead, we've decided to single out a weird or kind of random attribute… its exact nature." Programming language: "we should just be looking for the easiest analogy… something like a translator." "Critters also don't HAVE to be in the analogy… Analogies don't have to have characters/people in them."
- Beat 5: "everything gets mapped at once… too much of a cognitive load… Five should be cleaning things up not introducing new question marks."
- Captions: first character cut off at the start of both reels.
- CTA: "Keep learning in the caption 👇" at the end, closing graphic extended so it's readable, a seeded library ("Want to learn more? See Caption 👇", "Caption for more👇").

### Traced causes (draft, awaiting Lucas)
- A1. Writer rule "It takes a layer away… never the concept itself or something that only looks like it" bars the concept's own everyday form (a real recipe, a real language). It's a different rule from the is_the_system gate, which only bars the real technology.
- A2. Payload "one cause" + writer "the turn happens for the same reason the Lesson gives" + altitude familiar ("the mechanism, cause or failure behind the word they know") push a hidden-twist plot around one attribute. That's why the robot got stuck on "add salt until it tastes right".
- A3. Writer opening rule "one known role… what someone in it wants, needs or risks" assumes a person. The script stage already allows an object hero (house-style § Heroes: critters optional).
- A4. Nothing asks for the most direct comparison. The 2nd writer is told to differ from the 1st, and that's fine as long as the 1st is the most direct one.
- B5. Beat 5 voices every mapping row (2–4) plus the Payload's cause in 16–32 words over 10 s, and the picture lights every pair.
- C1. Opener off moved the first word to t=0. caption-skin.html hides and reveals the first letter at the same instant (start = at = 0), and the hide wins.
- D1. The close (close.js / close-timing.js, 2.5 s, logo + "AI 101") has no CTA slot. Captions are quiet over it, so the CTA has to be drawn by the close.

### Lucas's answers (2026-11-28) and the build
1. "YES. AND I want the rule against showing the real tech at work to make way for what we're now encouraging."
   Writer v18: the goal is the most direct comparison, never the most inventive one. The concept's own everyday form outside technology, shown doing its job, is what the writer reaches for first. No person or character is assumed; the turn is the thing doing its job or the one way it goes wrong, never a plot invented around a side trait. Altitude `familiar` = how the concept really works (core mechanism; a cause or failure only when that's the heart of it), in ALTITUDE_RULE and story-design. Gates v6: is_the_system says the everyday form is "no"; no_layer drops "the same kind of thing as the concept"; lost_opening drops "someone in it". The register is mirrored, and EX3-126 is amended.
2. "Make this logic more layered. If not, we'll fall into the same problem when other reels don't like this 1 or 2 rule."
   Beat 5 now has three layers, with no count: (a) a HARD CONSTRAINT that it resolves (fewer open questions, nothing new, only what the scene showed); (b) selection: the turn and why, plus another row only when beats 6–7 need it; (c) pace: one link at a time, each held long enough to look at, so what doesn't fit stays out. The picture shows one pair at a time. The skeleton placeholder and the lint message are updated.
3. "Make the close also narrated now." This is being built: code writes the close's line from the CTA bank, the voice speaks it, the close draws it and runs ~4 s.
- Captions: caption-skin.html (helios preset) reveals a letter at least 1 ms after its hide, so the first letter at 0 s shows. The drama and ai-news skins have the same pattern; they're untouched.
- Golden examples (Lucas: "A"): removed from the writer prompt (v18). The golden match Jev step no longer runs (13 fewer Jev calls per topic). The set stays in the register as reference only.
- Narrated close built: cta-bank.js (the three lines); the pick hashes the job id and skips the previous reel's line (new `explainers.jobs.cta` column, in db/explainers_schema.sql, not applied anywhere). Code writes SCRIPT.md Line 8 and the voice says it. The close draws the line with a pen-stroke arrow for 👇. Timing: logo 0–0.4 s, "AI 101" 0.45–1.25 s (was 1.4 s long), voice + CTA from 1.3 s, length = voice + 1.0 s, at least 4.0 s.
- Full Explainers suite 691 pass, 0 fail; tsc 0 errors. Nothing has been seen in a real render yet.

### The "wrong thing" twist (2026-11-28): traced, fixed, re-run
Cause: the lesson's "why it matters" defaulted to a failure; the writer had to stage the lesson's reason; "turn / one thing happens" asked for an event; the stake meant "at risk"; and I'd added "or the one way it goes wrong". Lucas: "Yes across the board."
Built (writer v19, gates v7): the turn = the one moment that shows the Lesson's cause, by default the thing doing its job, a failure only when the Lesson is about one, never a mistake invented to make something happen. The stake is "what it is for", and a familiar thing named plainly counts (writer + lost_opening + compare + story-design beat 4). PAYLOAD_RULE: why it matters = what it makes possible or explains, a failure only when the concept is about one. The comparison asks for "one moment to follow". 691/691 tests, tsc 0.
Run 8 (same ten topics, ~$0.71): no invented-mistake twists; all ten have a pick (token passed for the first time); algorithm = long division ("That list is an algorithm"). Chatbot memory still ends on "the oldest parts get missed", from its lesson ("long chats can lose or blur early details").

## Render review 3 (2026-11-29: API key #103 + a visual audit of the last five reels)

Lucas: "the scope of the API key video was a little off… this video should definitely mention the concept of how the API works… centers around the fact that API keys tell systems which account to bill, but that's not really the core function… The core function of an API key is for us to be able to get data from another source." "The analogy… SIM card is itself a little bit confusing. A lot of people don't understand how SIM cards work." "There were a couple of frames here where the text for the caption was on top of things… it should have been a white gradient." "I really liked when it went split screen… some of the items in the bottom half… were kind of cut off… The top border of the bottom frame wasn't giving it enough space." "Things won't be placed at the right level of depth, or things will glitch in appearance for a second, or things won't behave well… think about how things look in real life… the best animations in the world."

### Prompt traces (API key)
- **S1 billing became the lesson.** ALTITUDE_RULE gives "familiar" topics "its core mechanism… never a side trait", but "embedded" (API key's label) only "the concept's job in that system", so metering/billing counted as the job. PAYLOAD_RULE's "why that matters to this viewer" then took the money stake, and map_position picked an app paying an AI provider. Script lines 5–7 all close on "the right account pays".
- **S2 no API in the reel.** Syllabus has `API` as its own earlier topic (requires: ['API']). Generator rules 3 ("never relies on an earlier topic") and 8 ("Where it needs an earlier idea, it says it in a few everyday words") let the reel name "request" and "service" without ever showing what an API does.
- **S3 SIM card passed.** Both candidates were billing stories (company card at checkout, SIM), because they follow the payload. The writer's "built on something everyone already knows how it works" is guidance, not a HARD CONSTRAINT, and v19 added "a familiar thing named plainly does this on its own" (writer) / "A familiar thing named plainly counts" (gates v7 lost_opening), so a well-known name passed for a well-known mechanism. My edit widened this.

### Visual audit (code; full list in VISUAL-AUDIT-2026-11-29.md)
A 30 fps transient scan (8 blips in 5 reels) plus five frame-by-frame reviews (~80 findings, evidence stills in the session scratchpad). The errors fall into eight classes; each is a kit default or a missing kit relation, then made worse by frame builders hand-placing coordinates per shot:
1. **Depth = paint order.** The 3D lens paints a counter over the customer standing in front of it; 2D cards meant to go *into* a server/lock/phone are drawn after it, so they pass in front; labels inherit their object's depth ("PI key"); glow composited over subjects.
2. **Shots rebuild the picture.** Shots inside a frame often share one camera but re-lay every object, so a "cut" is a jump: things change size, vanish, pop back, cuts land mid-flight, 4 blank frames between shots.
3. **One-frame state changes.** `settle`/`bump` attack in one frame (`tau*30`), stacked verbs (bump + settle + nod) on one object, hard setState switches (screen black→white), white-noise tremble, a "hidden" bubble clamped to a 0.02 speck, connectors drawn before their ends exist, isometric boxes rotated in 2D (shear), red status lights that read as errors.
4. **Contact is not enforced.** Pens write with no hand or 100 px from the hand, forms float above the hand or vanish into a flush tray, eggs fly with no one throwing them, phones fade out above the shelf, beads sit on eyes, sound arcs come from off-frame.
5. **No bounds or spacing check.** Split panel clips its own props (courier 50% above the divider; props placed in the panel's first 100 px; panel cameras framed for a 1920-tall frame, `fit: false`); heroes cut by frame edges; chips on badges, UI past its screen corner, uneven rows, items 8 px from a band edge.
6. **Caption band.** caption-scrim.mjs misses most clashes: (a) its stills stub freehand ink as zero-width strokes, (b) it only counts pixels under 3:1 contrast and needs 3% of the band, so mid-tone signs/glass and thin cords never trigger it, (c) 3D shots never set `wash`. Also white words on the white ramp for 0.25 s at each window edge (ink class switches at the window, the gradient ramps before it), and close cameras frame hero faces into the band, which the wash then bleaches.
7. **Seams between frames.** Hand-off is a plain crossfade (double exposure of card text over the room); its backdrop uses the unfitted camera, then snaps; close cuts paper → pure white.
8. **Critter faces.** 'confident'/'happy' lids draw over the lower eye or as two lobes across the face (reads as a mask), breaking the never-cover-the-eyes rule; 'focused' reads as annoyed.

### Plan (proposed, not built)
- **P1 core job for every altitude** (generator): the core-mechanism / never-a-side-trait clause owned once and applied to all three labels.
- **P2 prerequisite shown, not assumed** (generator rule 8 + story-design): when the concept works through an earlier one, the reel shows how that one works in one plain line where the story first needs it; it never becomes the subject.
- **P3 knowing a name is not knowing how it works** (writer HARD CONSTRAINT + gates no_layer): fix my v19/v7 wording.
- **V1–V8**: one kit wave, right-first-time (the builder states intent: held by, rests on, goes into, carried across a cut; code does the geometry), then a net: the transient scan + bounds/overlap/band checks on snap stills trigger one fix, never block.
- **Cheap proof**: re-render the five existing projects with the new kit (no model calls, $0) to show the kit-level fixes before any paid render.

### Lucas on the drafts (2026-11-29)
- R1: "Notice how this assumes every concept has a 'job' or is at work somewhere." → redraft without job/at-work: the cause is what is central to the concept, true of every case of it, never a side effect or a detail of one case. Flag: "at work" already sits in 6 places I wrote last round (payload, map_position x2, analogy check, story-design beats 2/7).
- R2: "I only want the concept it builds on to be named or given one plain line when it is absolutely essential and highly correlated. I don't want to include a brief field… We should give a/the writer space… but we shouldn't force it to. It should happen naturally." → no field, no code plumbing. Found the blocker: story-design ends its plain-words rule with "never lean on an earlier topic's term", which forbids naming one even when needed. Loosen that line instead of adding a rule.
- R3: "'build on something everyone already knows how it works' becoming required is too restrictive." Keep it as guidance. Keep "a thing whose workings everyone knows, named plainly". Gate: "knowing the situation's name is not understanding it" yes; "what it is for is not understanding it" no ("there are a lot of cases where knowing what it is for is enough").
- Lucas: R1 wording approved; R2 yes; R3 agreed, asked for a stricter check so "something like a SIM card can't get through". Proposed: the no_layer check also answers yes when the turn rests on how something works inside, out of sight, that most newcomers could not describe; knowing what a thing is for is enough when the turn shows only that. "At work" cases A–F served for his calls.
- Lucas's calls: A yes; B "where they meet it" + "It is one case of the concept at work, not its whole scope."; C keep; D keep; E yes; F keep. Built 2026-11-29: idea-generator-v15, scope-writer-v10, payload-rewriter-v8, analogy-writer-v20, gates v8 (lost_opening wording only). R2 built by loosening story-design's plain-words rule (merged into one sentence: "…only where no plain word is true, or where this concept can't be understood without it, after one plain line says what it is."; "never lean on an earlier topic's term" removed). Stricter no_layer check built after his yes (gates v8): it also fails a situation most newcomers know only by name, or whose turn rests on hidden inner workings they could not describe; knowing what a thing is for is enough when the turn shows only that.

### Built after Lucas's calls (2026-11-29, local, uncommitted)
- Closes: Lucas: "these closes should NO LONGER BE written on screen… just be said by the narrator and there should be captions for them". The bank is 'Keep learning in the caption', 'Want to learn more? See the caption', 'Want the full picture? Check the caption', 'Use the prompt in the caption to keep learning' ("Caption for more" dropped). Strict rotation by job seq (bank[seq % n]), so no two reels in a row share a line. close.js draws only the logo + AI 101; the close keeps its captions (no quiet window); the close's ground follows the previous frame.
- Visual kit wave (classes 1–8 of the audit): depth (label layer, glow under its subject, lens paint order), same-camera recompose, 4-frame minimum ramps / smooth tremble / merged hits / rigid tilt cap, back-view hand contact, split() panes with a bounds net, caption-scrim real stroke widths + line-box clash test, seam hand-offs, safe lids. Post-render transient scan feeds breakage:transient warnings.
- KIT-REFERENCE stays under its 25.5k-token cap: shorter first sentences on new exports, and a re-exported value is named ("same as TOKENS") instead of repeated.
- Tests: 403/403 across the kit, visual, close, render, ideas and questions suites; tsc clean.
- $0 re-render of the five audited reels with the new kit (no model calls): old voice lines stay, so their spoken close is the old line.

### API key follow-up (2026-11-29, local, uncommitted)
- Three fresh API key ideas still framed the key as identify, limit and bill. Billing starts in the scope and payload, which the generator writes before the map; the map rule ("where this viewer would most care") amplified it into the reel.
- Tried and taken out: a one-effect sentence in PAYLOAD_RULE (it fought "a failure only when the concept is about one" and "one claim with its consequence"). Kept: the list check (explainers-payload-list-check-v2), a net that rewrites a payload stringing separate effects into a series; a consequence with its own condition or limit is one claim.
- "Builds on" (showing the generator a topic's prerequisite) dropped: syllabus links are learning order, not tight ties, and the line would nudge every reel to name the earlier concept.
- Theme brief v6 (Lucas): "non-technical though technically curious Americans aged 15 to 45 who want to understand AI, use it and build with it: at school, in their work…, in everyday life, and in their hobbies and own projects." "Skew toward AI" stays. Prompt openings: "non-technical Americans aged 15 to 45 who want to get better at AI".
- Map rule: "somewhere this viewer knows, where the payload can be seen happening" replaces "where this viewer would most care… Pick what matters most". idea-generator-v16, scope-writer-v11, payload-rewriter-v9. Local DB on brief v6.
