# Real-scene route for beat 4 (bald-eagle, opened 2026-12-01)

## Lucas's words
- "open up the 'analogy' beat to also just show genuinely REAL scenarios where people are using the tech… we don't even necessarily need to think of it as strictly an analogy anymore."
- "I want the reel to immediately do a good job of explaining to the viewer what the concept is. Sometimes that's an analogy, but sometimes it's better to just show them the tech in action in their everyday life."
- "the following beats can adjust to that in order to take the viewer deeper… actually give another layer of insight."
- "within a route, there shouldn't be contradictions."
- "if there's no great analogy… start with kind of just a real explanation (but still use the visuals of a critter, or… everyday things or objects that are acting the way they usually do…) in a storytelling manner."
- "By explaining something with an analogy and then diving into the real tech, sometimes we stay at the most basic level for the whole reel, and nobody really learns anything new."
- "Beat 5 would now become pivotal… whether it goes deeper or whether it clears something up."

## Saved
- Analogy lab v7 logic (direction v3, writer v7, chooser v7, runners, results r6 + held-out r7) copied to `analogy-lab-v7-snapshot/` (untracked, not committed). Production prompts unchanged.

## Contradictions with today's prompts (to resolve in the route design)
- Decision 2026-10-27 "format router dropped: the 8-beat analogy reel is the one format". This reopens it, as two routes inside the same 8 beats.
- story-design.md beat 5: "HARD CONSTRAINT: this beat resolves… brings in no new part, term or idea." Fits the analogy route; blocks "go deeper" in a real route.
- Beat 6: "It is never the analogy… If the only example you can find is the scene retold, find another." In a real route, beat 4 already is a real case.
- Beat 7: "Map the analogy's turn onto the real example." No analogy to map in a real route.
- Writer, gates, picker and idea scoring all assume an analogy (mapping rows, breaks, false_cause).

## Open questions (round 1)
(see conversation)

## Round 1 answers (2026-12-01)
- Picker: "whichever needs the least effort to understand the concept oftentimes resorts to the concept's simplest interpretation." Prompt reel: the brief wanted to explain everything that goes into a prompt sent to a chat agent; the analogy "resorted to a prompt as an instruction, which is really boring… they're not picking up anything new." Better picker logic needed.
- Q1 one pool, picker judges all: agreed. Open: one writer call or two (a real-scenario writer and an analogy writer)?
- Q2 beat 5: "should go deeper if the explanation so far in the reel has been at a really basic level… even in an analogy scenario, when the analogy has been really braindead simple, beat 5 should bring in something new… introduce some new value." How exactly: open.
- Q3 real route beats 6/7: agreed (beat 6 a second, different-looking real case; beat 7 carries beat 5's layer back to the opening scene, ends on the takeaway).

## Draft logic (round 2, pending answers)
- Root cause: the picker measures effort to reach the concept, so it rewards the most basic reading. The lesson frame's payload already says what the reel must teach; the picker never measures against it.
- Picker measure draft: first, how much of the payload the scene makes the viewer understand (the payload, not the definition); then, among those, least effort.
- Beat 5 one job draft: deliver what the payload needs that beat 4's scene did not carry. Scene carried it all → beat 5 clears up (maps only what is needed to follow). Scene carried only the basic → beat 5 adds that missing layer. Each candidate carries a written "left for beat 5" hand-off.

## Round 2 answers (2026-12-01)
- Picker: "an even combination of payload and least effort. Not payload first." Blended score (Q2).
- Q1: two writers (analogy writer v7 + new real-scene writer); "we don't need each to generate 5. They can each generate 3." Pool of 6.
- Q3: no "left for beat 5" field. "enhance the payload prompt so it's more clear on what the viewer is going to learn about the concept and… anticipating what is best to teach the viewer… our audience is full of aspiring builders. They want to understand the concept in the ways that would empower them to build with it."

## Decided so far
- Two writers × 3 candidates → one picker over all 6.
- Picker: each candidate scored on (a) how much of the payload the scene makes the viewer understand and (b) how little effort it takes; equal weight, one blended score; two orders combined as today.
- Beat 5: one job in every route: deliver what the payload needs that beat 4's scene did not carry (script writer reads payload vs scene). Clears up when the scene carried it; adds the layer when it did not.
- Payload prompt (LESSON_FRAME_RULE, generator.ts) is improved to say what the viewer will learn and choose what best empowers an aspiring builder.

## Round 3 answers (2026-12-01)
- Audience: "aspiring builders, non-technical" in every prompt that carries the audience; payload aims at what lets them build or use it, in plain words. Approved.
- "Teach something new" hard rule: "I'm weary about it… choosing something that people don't already know puts us at risk of skipping the thing they need to know." Not adopted; replacement proposed in round 3 questions.
- Real-scene visuals: "Yes! The tech should be present in the scenes." Real objects and screens drawn in house style, critters as the people; no metaphorical stand-ins.
- Note for build: the analogy truth gates (false_cause, mapping rows, breaks) don't fit real scenes; the real-scene writer needs its own truth check (is this truly the concept at work, true as shown).

## Round 3 answers 2 (2026-12-01): "Yes to all three"
- Payload rule: "what this viewer most needs to understand to use it or build with it, starting from what they need first (when that is how it basically works, that is the payload)". No "new" rule.
- Scene direction (approved; "payload" reads "Lesson" in prompts, the label the writers already use): "The reel's scene makes the concept click for the viewer. It is either the concept itself at work in a moment of their life, with the real technology in the scene, or something they already understand whose own reason for working is the concept's reason. The best scene is the one that, in equal measure, gets the most of the Lesson across and asks the least effort from the viewer to understand it."
- Lab only, 10 held-out topics, cap $2.20.

## Round 8 lab (2026-12-01, $1.67)
Built in `.tmp/analogy-lab/prompts8.ts` + `round8.ts` (results-r8): frame writer v2 (builder-first payload, audience "aspiring builders"), analogy writer v8 (v7 + scene direction, its own kind only, 3), real-scene writer v1 (3, shares v7's detail/plain-words/names text verbatim), scene truth check (concept_at_work, true_as_shown, real_names), picker v8 (lesson + ease, 1–10 each, equal, two orders averaged). Pool also holds Lucas's held-out Best/OK cards (P ids), marked against the old Lesson.
- Picks: 3 real scenes (prompt: week of dinners chat; inference: rewriting an email with a chatbot; rule-based system: pizza website help chatbot), 7 analogies (2 of them his old OKs: phone language setting, light switch vs dimmer).
- His three old Bests ranked 5/7, 8/8, 5/7, but the Lesson they were marked against changed.
- Checks removed 2 (binary scene "typing your age online": untrue; inference analogy "play-dough star press": false cause, real names).
- Prompt topic, new Lesson: "A language model sees only the text it is handed, meaning any instructions, examples and earlier messages along with your question, read as one input… so it cannot use any context you leave out."
- Rating page: https://claude.ai/artifact/X1riKY7YzyTR3GSR5CiBEi (75 cards, blind).

## Round 9: builder lean fixed (2026-12-01, $2.67)
Lucas on round 8: "I don't like how it leaned so heavily into the builder perspective. A lot of them came back talking about 'your app' as if the person has an app already… When it comes to something like an app, it should just be about using the app… we went too far into the builder perspective. It bled through into other parts that it shouldn't have." Round 8 not graded.
Why it happened:
1. "Aspiring builders who… build with it" went into the audience line of all five lab prompts (lesson, both writers, check, picker). That changed WHO the viewer is, not just what the lesson aims at, so writers read "a moment of this viewer's life" as building and running apps. Single-ownership slip: the builder aim was copied into every layer.
2. The lesson rule said "to use it or build with it" and "what it lets them do or build", so builder-side concepts (API key, env var) got lessons and map positions from the builder's seat.
3. The scene writer allowed a moment the viewer "lives or could live" and had to return 3, so for concepts that only exist on the builder's side it invented a life where they run an app.
Evidence: 8 of 30 round 8 scenes cast the viewer as builder or owner (all 3 API key, all 3 env var, 2 GPU).
Fix (lab):
- Audience line back to v6 in every prompt; the theme brief v6 ("want to understand AI, use it and build with it") stays the one place that says what the audience wants.
- Lesson rule v3: "what this viewer most needs to understand about the concept, starting from what they need first (when that is how it basically works, that is the payload)"; "build" wording removed.
- Scene writer: "one real moment from this viewer's own life, using technology as they do today: apps, websites and devices other people made, never software of their own that they build or run. When the concept works out of sight, behind something they use, the moment is still theirs and the scene shows the concept at work behind it." It may return fewer than 3, even none ("the reel then uses an analogy").
Result: 0 of 30 scenes cast the viewer as a builder. API key and env var scenes are now the concept at work behind apps they use (weather app, bakery map, shopping login, delivery payment). The last two sentences of the scene-writer fix were added after 8 topics had run; those 8 already had no builder scenes, and only API key and env var were rerun with them.
Picks: 3 scenes (algorithm: splitting the dinner bill; inference: asking a chatbot for dinner; rule-based system: password check on sign-up), 7 analogies.
Spend: the 10-topic rerun was $1.95; the two follow-up reruns of 2 topics were $0.72, so $2.67 in all, $0.47 over the $2.20 cap.
Page: same URL, https://claude.ai/artifact/X1riKY7YzyTR3GSR5CiBEi (round 8 had no ratings), now results-r9.

## Round 9 ratings (2026-12-01)
- Lucas: "Algorithm and API key sucked." (left unrated) "If you were going to teach someone about API keys or about Algorithms, how would you do it? And then compare that to how these examples are proposing we teach people."
- Rated 8. Bests: GPU stadium crowd card picture (old Best; picker rank 8/8), binary twenty questions game (rank 7/8), large language model homework question about the sky (scene, rank 3/8). Picker: Best 0/3, best-or-OK 2/8.
- Scenes got Best once and OK 8 times; analogies got Best twice.

## Diagnosis: the lesson is the ceiling (API key, algorithm)
- API key lesson = billing ("counts it against that account's charges and limits"); all 6 new candidates teach "a key = a billing ID" (copy code, card number, toll tag; three scenes ending on "counts against the account"). None says what an API is: one program asking another service for something, which is what Lucas asked the API key reel to teach (his notes on the API key reel).
- Algorithm lesson = "every step spelled out precisely… without understanding" (the definition with a why attached); all candidates restate "follow exact steps, same result" (cake mix, shelf, washing machine, tip calculator).
- Causes: (1) the syllabus learning objective states the definition (API key: "so the service can tell who is calling and bill or limit that account") and the lesson writer must "stay inside what its learning objective covers", so the lesson inherits the definition's angle; (2) the payload rule asks for "one cause… true of every case… at its broadest true scope", which favours the most generic (blandest) true statement; (3) the round 9 clause "starting from what they need first (when that is how it basically works, that is the payload)" lets the basics win by default; (4) writers are bound to the lesson's cause (correctly), so a shallow lesson gives a pool with one angle and the picker cannot recover.
- What a teacher does instead: start from the problem the concept exists to solve and the one idea that makes it click, bringing in what it depends on (API key → what an API is; algorithm → the method decides how fast/well a task gets done: guessing a number by halving vs counting up).

## Round 10 answers (2026-12-01)
- Q1: "Yes, the lesson writer should think like a teacher. But I do not think the instructions you're suggesting here are the right ones. These are geared around the two examples we just singled out and won't scale well." Draft rule rejected (problem it solves / what it depends on); new draft grounded in general teaching practice, pending approval.
- Q2: learning objective sets the boundary, not the angle: approved.
- Q3: lessons-only check first (~$0.30) on the 10; "If the 10 work, then we'll make a few more to test on."

## Round 10: teacher rule, lessons only (2026-12-01, $0.35)
Approved wording (lab prompts8.ts PAYLOAD_RULE_V2 opening): "payload: one sentence, the understanding a skilled teacher would choose for this viewer. The teacher starts from what this viewer already knows and believes about the concept, and picks the one idea that most changes how they see it: once they have it, they could explain the concept in their own words and recognize it at work in cases the reel never shows." Frame writer rule 3: "Keep the topic's concept: its learning objective says which concept the reel teaches and how far it goes, never the angle the lesson takes."
Lab bug found and fixed: the lab frame schema used altitude labels new/heard_of/embedded, but the altitude rule defines unfamiliar/familiar/embedded (rounds 8 to 10 affected; the model had to map them). Rerun with the right labels; lessons below are from that run.

- API key (unfamiliar): An API key works because the service charges and limits whatever account the key belongs to on every request carrying it, without checking who actually sent it, so anyone holding that string can spend your money and quota.
- GPU (familiar): A model's work is mostly huge numbers of simple multiplications that don't depend on each other, so a GPU's thousands of small cores do them side by side while a CPU's few cores work through small batches, making AI fast enough to train and use.
- algorithm (familiar): An algorithm works because every step is spelled out precisely enough to be followed without any understanding or judgment, which is why a machine can carry it out at all, and why whatever a computer produces traces back to its steps and the input it was given.
- binary (familiar): A computer's tiny electrical switches are easiest to read reliably in just two states, on and off, so everything it stores (numbers, letters, photos, your AI prompts) is written as patterns of only 1s and 0s, and enough of those digits can represent anything.
- environment variable (unfamiliar): An app's code asks for a setting only by name, and the computer or service running it supplies the value at launch, so the exact same code can switch between test and live databases, accounts, or keys just by changing its surroundings, never its code.
- inference (embedded): Inference runs your new input through a model whose learned settings stay frozen, so it produces an output without changing the model itself, and anything the model didn't learn in training can reach it only through what you put in the input.
- large language model (familiar): A large language model produces every answer by predicting one likely next piece of text at a time, based on patterns learned from huge amounts of writing, so its replies sound fluent because they fit those patterns, not because the model checked they're true.
- logic gate (unfamiliar): A logic gate never weighs options: its wiring fixes one rule that turns the on/off signals at its inputs into a single on or off output, so the same inputs always give the same answer, which is why a computer's 'decisions' are exact and repeatable.
- prompt (familiar): A prompt is not just the question you type but the entire text the model receives, including any instructions, examples and earlier messages, and since the model knows nothing about your situation beyond that text, anything you leave out it has to guess.
- rule-based system (unfamiliar): Because every decision a rule-based system makes comes from an if-then rule a person wrote in advance, each choice can be traced to the exact rule behind it, but the system has no answer for any situation its writers didn't anticipate.

Read: the rule moved a few (large language model, inference, prompt gained a real insight); API key is still billing and algorithm still "precise steps, no understanding". Three stronger rules still decide the angle: the altitude rule ("unfamiliar: how it works is the payload"), the payload shape (one cause + why it matters, broadest true scope), and the learning objective's own content (API key: "bill or limit that account").

## Round 11 (2026-12-01): scope widens to the whole "what to teach" stack
Lucas: "Is there a way to avoid the whole concept of trying to guess whether a concept is familiar or unfamiliar? Our audience is going to be across a broad range of ability. Are you sure that's necessary for figuring out how to teach?" / "should we re-evaluate the lesson's required shape now as we move toward this new direction?… Or does it not, that may also be valid." / "we definitely need to adjust the syllabus's learning objectives along with the prompt we're currently working on." Answers: lessons "Some work, some don't overall it's not quite there yet"; "I'd rather all rules be aligned"; "syllabus definitely needs to get revisited as a whole. That is part of what we're working on."
Finds:
- Altitude labels (unfamiliar/familiar/embedded) appear in 8 files, ~82 mentions: types, repository, idea generator, payload checks (jev/questions/altitude.ts), analogy writer message, evaluate, cycle, render workspace, story-design.md.
- "the Payload's cause" is referenced by story-design.md beats 5, 6, 7 and the generator.
- Syllabus (lib/explainers/ideas/syllabus.ts, hand-edited data): v3 already folded API key into API ("API key's reels kept turning into billing, since its how-it-works is the API topic's"); the held-out pool predates that. Its editorial guide "actable (an everyday thing truly does the same)" assumes the analogy route. Its audience note ("get better at building agents") differs from the theme brief v6.
- The learning objective (topic_scope) is written by the idea generator / scope writer as one sentence "beginning with 'Explain'", the same call that writes the lesson frame; "Explain that X is…" is where the definition angle is born.
Proposals pending (round 11 questions): drop altitude for a mixed-room principle; new lesson shape; one owner per layer for "what to teach".

## Round 11 answers (2026-12-01)
- Q1 mixed room replaces altitude: yes. Teacher rule gains "Build only on what nearly everyone in this audience already knows, and choose an idea still worth knowing to someone who already knows the word." Altitude labels leave all 8 files.
- Q2 new lesson shape: "sure, but we need to find other ways to drive plot and tension." Shape: one sentence ≤45 words, the teacher's one idea as the viewer could say it back in plain words, plus why it matters to them; keeps one claim, true in every case, no example, never the definition; drops "one cause", "broadest true scope", "at the depth the altitude calls for". Open: what drives tension once "the cause" is gone.
- Q3 one owner per layer: yes; "the boundaries don't need to be suuuuper strict, there can be overlap. I'd rather every topic be strong and complete. Viewers will see these reels one at a time." Syllabus = which concepts and order (overlap allowed, each topic complete on its own); learning objective = what the reel covers and where it stops, loosely; teacher owns the angle; writers, picker and beats point to the lesson.

## Round 12 answers (2026-12-01)
- Tension: "Go with the alternative. The tension will come from a different place depending on the reel. Sometimes it can be cause, sometimes it can be a twist in what the viewer would naturally expect, or it can be something else… Please also take this into account with what we're building and how it may affect the other beats." No "starting picture" field; each writer finds its scene's tension; one principle line in each writer, no list of kinds.
- Inventory + flow: "Yes please" → `what-to-teach-inventory.md`.

## Round 13 (2026-12-01)
- Lucas: "Theme brief v6 shouldn't ban angles I feel, why is it currently?" Answer: it bans topic types (news, roundups, prompt hacks, speculation, opinion), not teaching angles; "banned angles" was my mislabel in the inventory. But the brief conflicts with the new direction in four places: its reel-shape line (curiosity gap, "one well-known everyday situation whose turn shows the payload"), "Teach the underlying mechanism, not just a definition" (restates what to teach; the teacher rule owns it), the example topics' notes ("easy analogy", "strong real-world analogy") that steer to one route, and good example 8 "authentication vs. authorization" (a paired term; the syllabus bans pairs).
- Beat 6, Lucas's vision (not prompt text): "it will still be a real example. Importantly, it needs to be one of the best real examples! The choosing of which real example is used shouldn't be affected by how it's going to spin the beat. BUT, it should deliver payoff through understanding. Beat 6 is an opportunity to yes, restate and reexplain the original point, but in APPROPRIATE situations it can also deliver a little more than that."
- Beat 7: "Yes, beat 7 brings it all together."
- Tension line draft (pending): "The scene pulls the viewer forward: they always know what they are looking at, and from its first words they want to know what happens, which its turn pays off. The pull comes from whatever this scene and the Lesson's idea naturally hold, never from a plot or problem invented around them."

## Round 13 answers (2026-12-01)
- Theme brief fixes (v7, lab only): yes.
- Tension line: "yes but change the word 'invented' to 'fabricated'". Final text in what-to-teach-inventory.md.
- Beat 6: "All of that works. I'm ok with additions stacking through beats 5 and 6, let that happen." Map position = the best real example, chosen before scenes; beat 6 takes the next best if beat 4 showed it.
- Inventory updated with all of the above.

## Round 14: lessons only, rebuilt stack (2026-12-01, $0.25)
Lab: prompts11.ts (theme brief v7, idea writer v5: coverage line, teacher rule + mixed room + new shape, no altitude, map position = best real example; analogy writer v9 and scene writer v2 with the tension line, built but not run) + lessons14.ts. From the term alone (level + unit), like production. 10 held-out + 5 new syllabus terms (API, context window, embedding, browser cookie, recommendation algorithm). Results: .tmp/analogy-lab/results-lessons-r14.

- **API key**: A service doesn't know who is really sending a request with an API key; it trusts whoever holds the key, so anyone who copies yours can use your account and run up its usage, which is why it stays secret. | Example: On OpenAI's developer platform, each request your app sends to the model carries your key, and every call made with it, including calls by a stranger who copied it, is counted against your account and bill. That is why OpenAI shows a new key in full only once and lets you delete one you think was exposed.
- **API**: An API is a promise between programs: ask in exactly the agreed format and you get an answer in an agreed format, so you can use another program's abilities without seeing or understanding its insides. That is how apps add AI they didn't build. | Example: Duolingo Max's chat feature sends your messages to OpenAI's GPT-4 through OpenAI's API and shows the reply it gets back. Duolingo never sees inside the model, and OpenAI can change how it works without breaking the app.
- **GPU**: A GPU is built to do thousands of simple math steps at the same time instead of one after another, and since an AI model is mostly an enormous pile of simple multiplications, that is why AI runs on GPUs. | Example: Every reply ChatGPT writes is computed on Nvidia GPUs in Microsoft's Azure data centers, where producing each word takes billions of multiplications done side by side. The same kind of chip in a gaming PC uses that ability to color millions of screen pixels every frame.
- **algorithm**: An algorithm is exact steps a computer follows without understanding them, and one job can be done by very different step lists, so a smarter method, not a faster computer, often decides whether an app answers instantly or takes forever. | Example: When Google Maps finds your fastest route, it uses shortest-path algorithms that skip most possible roads instead of comparing every route one by one, which is how it answers in about a second.
- **binary**: A computer only stores long strings of on-or-off bits, and a photo, a song or a chat message is just bits read by an agreed rule, which is how one machine can hold any kind of information. | Example: When you text "Hi" in iMessage, your phone encodes it with the UTF-8 standard, so the H travels as 01001000 and the i as 01101001, and the receiving phone reads them back as letters using the same rule.
- **browser cookie**: A website doesn't remember you on its own; each page request arrives as if from a stranger, and you only stay recognized because your browser keeps handing back a small note the site gave it earlier, so deleting that note makes you a stranger again. | Example: When you clear cookies in Chrome's settings, you're suddenly logged out of Gmail and YouTube, because your browser stopped sending Google the note that told it who you were.
- **context window**: The model doesn't remember your chat between replies; it reads everything it's given at once, within a fixed size limit, so in very long chats or with big files, earlier details get cut or shortened and it seems to forget them. | Example: In a long ChatGPT conversation, you set rules in your first message, like 'always answer in Spanish.' Hours of back-and-forth later, it starts breaking them because that early message no longer fits in what it reads.
- **embedding**: An embedding places a piece of text or an image at a spot on a map of meaning, so things that mean similar things land close together, which lets software find what relates to your question even when the words don't match. | Example: In Notion AI's Q&A, asking 'what are the rules for time off?' can surface a page titled 'Vacation policy', because the two phrases' embeddings sit close together even though they share no keywords.
- **environment variable**: Environment variables keep an app's settings outside its code, so the same code can run on your laptop or a live server with different keys and settings, and a secret like an API key never gets written into files you share. | Example: In a Vercel project's Settings, under Environment Variables, a builder pastes an OPENAI_API_KEY value. The app's code only names that variable and reads the value when it runs, so the key itself never appears in the code on GitHub.
- **inference**: Inference is using a finished model, not teaching it: each time you send a prompt, the trained model's knowledge stays fixed while it computes a fresh answer, so your conversation doesn't change the model itself. | Example: In ChatGPT, if you correct a fact in one chat and then open a new chat with memory turned off, it no longer knows your correction, because the model itself was never changed. ChatGPT's memory feature works by saving notes that get fed back into later chats, not by retraining the model.
- **large language model**: A large language model writes every reply by repeatedly predicting a likely next piece of text from patterns in enormous amounts of writing, not by retrieving stored facts, which is why it can sound fluent and sure while still being wrong. | Example: When you ask ChatGPT a question, its answer appears a few words at a time because the model is producing each next chunk of text in turn, building the reply piece by piece.
- **logic gate**: Each logic gate follows one simple, fixed rule about on and off signals, yet wiring enough of them together carries out the calculations computers do, so a video, a spreadsheet, or an AI chatbot's math all come down to billions of tiny yes-or-no decisions. | Example: When you type 2 + 3 into the iPhone Calculator app, the phone's Apple A-series chip sends those numbers as on/off signals through an adder circuit built from logic gates, which works out the answer one binary digit at a time.
- **prompt**: The prompt is all the text a model receives in one request, not just your typed words; app code usually wraps them in hidden instructions and earlier messages, so the same question can get different answers in different apps. | Example: When you send a message in ChatGPT, the app passes the model your words along with OpenAI's hidden system instructions, the earlier turns of that chat, and any saved memories, all combined into one prompt.
- **recommendation algorithm**: A recommendation algorithm doesn't understand your taste; it predicts what you'll engage with from what you actually do and what people who behave like you did, so your actions shape your feed more than your stated preferences do. | Example: TikTok's For You page ranks videos using signals like whether you watch to the end, rewatch, like or share. That's why lingering on a few cooking clips can quickly fill your feed with more of them.
- **rule-based system**: A rule-based system only knows what people wrote down ahead of time as if-then rules, so it acts the same way every time and you can trace exactly why, but it has no answer for situations its authors never anticipated. | Example: A Gmail filter you set up, like 'if the sender is my bank, label it Finance,' catches every matching email reliably. It never catches a bank email from a new address you didn't list.

## Round 15: real names (2026-12-01)
Lucas: "I like how this mentioned Duolingo and OpenAI. Can you also make it so real names are allowed in these reels? I think that places people in the world more. If necessary, the explainers engine can use the photo finder to find a logo and draw a custom asset in the right style for it."
Where names are banned today: both writers' names paragraph (production generator.ts ANALOGY_WRITER l.408; lab writers copy it); Jev analogy gate `real_names` (analogy-check.ts l.75, key in types.ts ANALOGY_GATE_KEYS, label in ideas/analogy.ts l.68), which removes a candidate in the lab; the lab real-scene check's `real_names`. The lesson's map position already allows names.
Logos: Explainers has no photo or logo finder today. The shared one is lib/social/photos/logo.ts (Wikidata logo on an identity-verified company, Wikimedia Commons licence check, "never recoloured or cropped", light/dark plate by code). Wiring it into the Explainers render is production render work, after the lab.
Pending questions: which names; durable facts only; logo as the official file vs redrawn.
- Lucas on the round 14 lessons: "All those lessons above worked!" (all 15 approved: the 10 held-out + API, context window, embedding, browser cookie, recommendation algorithm). Next: the writers and picker on all 15 (~$3, needs his go-ahead), after the real-names decision.

## Round 15 answers (2026-12-01)
- Which names: "agreed": real companies, products, apps and services allowed; no real people; no film, show or book characters.
- Lasting facts only: "yes agreed": a named product is described only by what is lasting and well known about what it does; never a version, a deal between companies, a price or a number that can change.
- Logos: official logo file via the shared logo finder (lib/social/photos/logo.ts), placed in the drawn scene; Lucas: "sure but it needs to be adapted well. physical positioning, masking/bg removal, etc. need to be on point." → production render requirement (after the lab): true placement on the object it sits on (screen, sign, device), perspective and scale that match the scene, clean background removal or masking, no halo, never recoloured or cropped.
- Lab built (no spend): prompts11.ts REAL_NAMES_RULE, one home, used by the idea writer's map position and both writers (replacing their old ban); SCENE_CHECK_V2 (real_names = people/characters only; new dated_fact); round14.ts runs both writers, checks and picker on the 15 approved lessons (analogy gate's real_names no longer removes, since it also flags brands). Production gate needs narrowing to people/characters in the build. Awaiting the ~$2.60 go-ahead.

## Round 14 writers run (2026-12-01, $2.48, go-ahead "Yes, run it")
15 approved lessons; analogy writer v9 (3) + real-scene writer v2 (3 each; none returned fewer), checks, picker v8. 90 candidates; 2 removed (GPU "Turning around in Minecraft" and algorithm "Google Maps finds your route", both judged untrue). No scene casts the viewer as a builder. About 35 candidates name a real company or product.
Picks: 7 real scenes (API key: key showing in a screenshot; API: recipe app's chatbot; inference: tapping try again; embedding: Amazon search for warm coffee; context window: long trip-planning chat; recommendation algorithm: Netflix top row changes; prompt: same question, two apps), 8 analogies (GPU: class splitting a times-table worksheet; binary: stadium crowd card stunt; algorithm: grocery list in aisle order; browser cookie: fair entry wristband; environment variable: chain store opening checklist; large language model: tapping phone keyboard suggestions; rule-based system: board game rule book; logic gate: two light switches, one lamp).
Page: https://claude.ai/artifact/RsbNJsuhkN7yt4KPCp1qM6

## Round 14 vote picker (Lucas, 2026-12-01)

Lucas: "WHAT IF every picker was run 10 times over, and the one that was picked the MOST TIMES is the one that actually is picked?"

Lab run (`.tmp/analogy-lab/vote10.ts`, result in `results-r14/<term>.json` as `systems.Vote10`): PICKER_V8 ran 10 times per topic, each run on its own shuffled order; a run's pick is its highest lesson + ease total; the candidate picked most often wins (ties: higher mean). Cost $1.91 for all 15 topics (about $0.13 a topic).

- 10 of 15 picks unchanged. Five of them won 10/10 (GPU, environment variable, context window, prompt, recommendation algorithm); the rest won 6–9/10.
- 5 changed. In every one, the old two-run pick led by 1 point or less out of 20, or tied:
  - API key: scene "Key showing in a screenshot" → analogy "Typing your card number online" (9/10; old scores tied 16–16).
  - binary: analogy "Stadium crowd card stunt" → scene "Checking Your Phone Storage" (5/10 vs 4/10, the closest call).
  - browser cookie: analogy "Fair entry wristband" → scene "Clearing cookies, YouTube forgets" (6/10).
  - inference: scene "Tapping try again" → analogy "Pocket calculator doing a sum" (7/10; the old pick won 0 of 10 runs).
  - rule-based system: analogy "Board game rule book" → scene "Store chatbot misses crushed box" (6/10).
- Route mix: scenes went from 7 to 8 of 15.
- No ratings were saved on the round 14 page, so no comparison with Lucas's picks yet.

**Decision (Lucas, 2026-12-01):** the vote replaces the two-run picker, as best of 9: "once a pick has 5 votes, it can stop (to save money)." Built in the lab as `.tmp/analogy-lab/vote.ts` (`pickBestOf9`); runs go out in waves of as many as the leader still needs, so a clear winner costs 5 runs.

## Full lab run, syllabus to script (2026-12-01)

Harness `.tmp/analogy-lab/full-run.ts`, lab director copies `.tmp/analogy-lab/director-v4/` (make.py), output `full-run/<term>/`, review page https://claude.ai/artifact/LQSrReX1fHVPhzouPwDpdG. Topics spread over the new order, weighted early (Lucas): machine learning, voice mode, temperature, PageRank, tracking pixel, tool use, activation function, phishing.

- Picks: 5 real scenes (machine learning, voice mode, tracking pixel, tool use, phishing), 3 analogies (temperature, PageRank, activation function).
- 7 scripts written by the real director plan session on the lab instructions; six directors report a clean storyboard lint, voice mode's does not say. Phishing skipped at the $10 cap.
- Spend $9.04: front half $1.78, sessions $0.86–$1.19 (avg $1.04, above the $0.62 production average).

## Full lab renders (2026-12-01)
Lucas: "pick two more held out topics (one in the beginning of the syllabus, one in the 'games' section) and do FULL REEL RENDERS!" Harness: `.tmp/analogy-lab/render-lab.ts` runs production `runRenderJob` on the local DB with the lab brief and lab instruction copies (director-v4/, plus scene-builder.md and frame-worker.md reworded from "analogy" to "anchor scene"). Both pickers chose a real scene.

| Topic | Scene | Length | Cost | Warnings | Videos |
|---|---|---|---|---|---|
| next-token prediction | A reply that starts with Yes | 55 s | $18.23 | 37 (understanding: example read two ways ×2, wrong referent: the chip taken for the term) | lab-renders-2026-12-01/next-token-prediction.mp4 |
| procedural generation | New Minecraft world appears | 55 s | $19.69 | 43 (example echoes the scene's world; seed label in the caption band; one-film look partly broken by the dark example) | lab-renders-2026-12-01/procedural-generation.mp4 |

Front half $0.44; total $38.36 against the $45 cap. The local single-running index was dropped to run both at once.

## Lucas's notes on the renders, and the trace (2026-12-01)
Lucas: "The minecraft one was good and clear. the next words prediction one was NOT." "The turn at 'that's wrong' led the viewer to believe that the actual 'yes' was wrong." "SERIOUS visual glitches around second 34 all the way through to second 40." "kinda weird that a next token prediction reel dove into hallucination without explanation."

**"That's wrong" and the drift into hallucination, step by step:**
1. **Lesson (idea writer v5, LESSON_FRAME_RULE_V3):** it came out as two claims, "replies appear gradually *and* an early wrong turn can steer the rest". The rule asks for one claim and "a failure only when the concept is about one". Next-token prediction is not about a failure, but nothing checks the Lesson against its own rule.
2. **Scene writer v2:** it aims the turn at "the Lesson's idea" and allows "something going wrong only when the Lesson is about a failure". The Lesson's failure clause opened that door, and TENSION ("they want to know what happens") pulls toward the most dramatic clause. No rule makes the scene state the facts the turn depends on (what the right answer was). No rule keeps the scene from resting on another concept the reel does not teach (why a wrong Yes appears at all is hallucination, which the scope excludes).
3. **Scene check v2:** it judges only concept_at_work, true_as_shown, names and dated facts. S2 is true as written, so it passed. Nothing asks whether a first-time viewer can follow it.
4. **Picker:** S2 won 4 of 9 votes with no majority, on lesson + ease. It scored highest on "lesson" because it matched the Lesson's dramatic clause.
5. **Director:** the script says "Its reply starts with Yes. That's wrong" but never gives the true answer, so the viewer cannot tell what is wrong. The close follows the Lesson's failure clause into hallucination advice ("check elsewhere, or ask in a fresh chat").
6. **Understanding test:** a reader noted "not said ... why a wrong Yes would be chosen", but only as a minor note, which is never fixed.

**The 34–40 s glitches (frame 6, the real example):**
1. **The cause:** the picture check flagged frame 6 for floating and vanished objects and two jump cuts. The builder had drawn the "close on the laptop screen" as a separate tablet-like card with the laptop gone, then cut back to the laptop. The chip also sits cropped in the corner.
2. **Why no fix ran:** the fix round skipped frame 6 (`picture_fix_skipped`). The gate (picture.ts `pictureFixNeeded`) sends a frame to the fix only on code breakage or a risk score of 2 or more. At that point frame 6 had no code breakage, because the transient check runs only after the final render, and it scored 1 (four shots). The gate never weighs what the picture check itself found.

## Decisions on the trace (Lucas, 2026-12-01)
- "the rule of 'no failure unless the concept is about one' is too specific ... it can actually lead to things drifting into failures because it's being mentioned." "hallucination drift is our main enemy right now." The failure wording is to be reworded (two places in the lab: LESSON_FRAME_RULE_V3 and SCENE_WRITER_V2's turn).
- Lesson checks and the scene check's new yes/no fields: approved. "Jev is cheap enough that it's absolutely worth it to add checks to make sure that everything is following the instructions properly. That can trigger a very cheap rewrite if necessary anywhere."
- Picture fix trigger (vanished, or two or more kinds of problem): approved in principle; Lucas asked how often it fires. Data from 39 past local reels: 119 of 254 noted frames qualify, about 3 per reel (max 7), in 32 of 39 reels. These are post-fix notes, so some of those frames already had a fix round.
- New goal: "a path to 50% reduced costs", safe wins that don't harm quality.

## Where a render's money goes (25 local reels, last 30 days, avg $16.31)
| Part | $/reel | Share |
|---|---|---|
| Session B, Opus (director loop ~$2.6, scene builder ~$2.8, frames 02 and 06 ~$2.9) | 8.36 | 51% |
| Session B, Sonnet (frames 04, 05, 07 ~$3.8, other ~$1.1) | 4.93 | 30% |
| Session A (plan, Opus) | 1.34 | 8% |
| Fix passes (understanding, picture, analogy) | 1.20 | 7% |
| Checks, captions, writers | ~0.5 | 3% |
Session B by token type: cache reads ~$4.9 (37%), cache writes ~$4.5 (34%), output ~$3.9 (29%). Cache reads cost the same on Opus and Sonnet ($0.20/M), so model swaps alone cannot reach 50%; context size per turn × turns, and cache writes, are the levers.

## Built (lab, 2026-12-01) and the first re-run
- Failure wording removed from the Lesson rule, the scene writer and the analogy writer. The Lesson's "why it matters" is now "what this concept itself does or explains in their world", and it is "one claim, about this concept alone".
- STANDS_ALONE is a hard constraint in both writers: no moment may need another concept the reel doesn't teach, and every fact the turn depends on is said.
- drift-checks.ts adds two Jev checks:
  - LESSON_CHECK (two_claims, other_concept): one rewrite when either fails.
  - SCENE_DRIFT_CHECK (other_concept, unstated_fact): run on every candidate; a fail removes it, unless that would remove all of them.
- Picture fix trigger: `pictureFixExtras` in picture.ts and job.ts, with a unit test. The existing gate is unchanged; it adds at most 2 skipped frames with something vanishing or two or more kinds of problem, most kinds first. Uncommitted.
- Re-run of the next-token prediction front half ($0.30): **the drift is still there.**
  - The new Lesson: "...which is why it writes fluent new text yet can sound sure while being wrong."
  - two_claims scored 0.49, just under the 0.5 bar. other_concept scored 0.31, because the checker counts "sure while wrong" as part of next-token prediction (true in a way, but it is the hallucination topic's lesson).
  - The picked analogy (phone suggestions) ends on "saying things that aren't true". One real scene is an invented book, scored only 0.25 on drift.
  - Conclusion: a "rests on another concept" check can't see drift into a neighbouring topic's lesson, because that lesson is causally linked to this concept.

## Neighbouring topics: the direction question (Lucas, 2026-12-01)
- Lucas: "this would cause some other ideas to FAIL. For example, API Key should explain API. Or Hallucination should explain next token prediction (but not the other way around) ... I'm really weary of comitting to that pattern. Can you argue against it for me?"
- Drift bar: "Drop it to .36". Done: drift-checks.ts DRIFT_MAX = 0.36. At 0.36 the re-run's Lesson (two_claims 0.49) would have been rewritten. The invented-book scene (0.25) would still pass.
- Proposed instead of a direction rule: a direction-free say-back check. When a viewer says back the one thing they learned, is it about this concept, or about a different one? Anything the reel draws on must be taught inside it.

## Reframe: HOW another concept comes in, not WHEN (Lucas, 2026-12-01)
- Lucas: "This is the wrong direction. We're focusing on the wrong thing. It's not super important to decide WHEN a different topic is included. What IS important is HOW it's included ... Our writer needs to be aware of the fact that it may be introducing something else the viewer doesn't know, and it should adjust for that."
- Dropped: the neighbouring-topics rule and the say-back check.
- Under discussion: a "known ground" principle (what this audience nearly all knows, plus what this reel has already said), applied by every writer. Anything a line needs beyond known ground is either given in plain words where it's used, or that moment is replaced.

## Known ground: Lucas's answers (2026-12-01)
- Q1, one shared block: no. "This would definitely make known ground work well. BUT it would also influence a lot of other writing. I want to finesse this logic into the writing expertly." Next: draft per-writer wording woven into each writer's existing plain-words rules, shown to Lucas before anything is built.
- Q2: yes. When a line needs something beyond known ground, give it in plain words where it's used (a short clause or the picture); if that takes more than a short clause, pick a moment that doesn't need it. The topic's term stays the only new word.
- Q3: yes. One cheap Jev check, "uses something this audience may not know without giving it", on the Lesson, every candidate and the director's script. A fail triggers a cheap rewrite; the understanding test treats it as a fix, not a minor note. The one-claim check stays.

## Cost levers 1–3 approved (2026-12-01)
Lucas: "implement recommendations 1, 2, 3." Lever 2 extends the existing injection ledger (INJECTION-PLAN.md: promote on misses, demote on unused borderline picks) with "injected but unused" tracking, rather than adding a new picker. Being built locally, uncommitted.

## Visual asset bank idea (Lucas, 2026-12-01)
"What if we built an intelligent system that could leverage past built assets dynamically? A bank for everything visual that goes into our reels ... it's logic for WHEN it uses a pre-built asset needs to be really smart. We want to FULLY preserve the system's ability to make every single visual part of the reel EXACTLY how it's optimal for that reel. All I want to do is give it some efficiency gains when it could get a headstart on an asset (or in some cases use the asset from a past reel exactly)."
Today: a props bank (EX3-113/114, lib/explainers/render/bank.ts). Verified new drawings are harvested after each reel; 27 are in the local bank, and the catalog is copied into every job.

## Visual bank decisions (Lucas, 2026-12-01)
- Measure first: yes. A study is running, output in visual-bank-study.md.
- "The bank should store parts and pieces. Not whole scenes. It can serve whole scenes... but broken down into its components."
- Who decides: "Yes sure". Code ranks matches per part (same thing, same role, picture-check pass, few changes needed) and offers the top 1–2 as use as is, start from, or draw new. The builder keeps the final call. Exact reuse is offered only on a full match that passed the picture check.
- Known-ground wording drafted per writer: known-ground-drafts.md.

## Known ground built (lab, 2026-12-01)
- Writers: the scene and analogy writers' plain-words rule now carries KNOWN_GROUND, and the old stands-alone line is gone. The Lesson rule adds "saying in plain words anything else the idea needs". The director's lab story-design.md gets the same extension (also added to make.py).
- Checks: Lucas: "I didn't want to SWAP the drift checks for the known ground checks. Both are important." drift-checks.ts now has:
  - Lesson: two_claims, other_concept, unknown_ground.
  - Each candidate: other_concept, unstated_fact, unknown_ground.
  - Script after the plan: unknown_ground, recorded in the lab.
  - Bar 0.36.
- How the two kinds of check split the work: drift asks whether this concept is what drives the Lesson and the scene. Known ground asks whether anything else they use is given in plain words.

## Script-only re-run and draw-once (2026-12-01)

- **Script-only re-run** (next-token prediction, $1.08): still scripted "it can sound sure and still be wrong". Cause: the cached Lesson predates the 0.36 bar and the known-ground rules ("…which is why it writes fluent new text yet can sound sure while being wrong", two_claims 0.49, which would now fail and be rewritten). The director scripted the Lesson faithfully. The front half has to be regenerated to test the drift fix. Script known-ground scored 0.36 (a fail).
- **Script check now asks both kinds** (lab): other_concept (a line teaches another concept, or a claim beyond the Lesson) plus unknown_ground, with the Lesson in its state.
- **Visual bank: on hold** (Lucas: "we'll hold off on the bank for now"). Study: planning/Explainer Reels/visual-bank-study.md; parts are ~9% of a reel, a cross-reel bank saves 1–3%.
- **Draw once per reel, built** (Lucas: "Get that cheaper win though"; ~$0.16/reel, and the object is identical across frames):
  - scene-builder.md (+ lab copy): an object more than one frame shows is drawn once by the scene builder, in the world (a lens solid in world.js, or NEW_PROPS in new-props.js); an object one frame shows stays the frame builder's.
  - frame.md (+ the helios preset copy): an object the world already draws is taken from there, never drawn again; frames may import ../world/new-props.js.
  - kit-card.mjs: the frame builders' world digest lists new-props.js NEW_PROPS (name, what it is, states). Test in tests/explainers-builder-card.test.ts.

## Night run revisions (2026-12-01)

Lucas: "BEFORE these runs, you are allowed to make surgical revisions … make sure you're at a high level of prompting altitude and that the instructions you modify/insert will scale well." Lab only; backups in the session scratchpad (before-1201-night/).
- **Lesson rule** (prompts11 LESSON_FRAME_RULE_V3): why it matters sits "inside that same idea", and the claim has "nothing joined on after it". No failure words in writer-facing text.
- **Two-claims check** (LESSON_CHECK v4): an idea with what it lets the viewer do or understand is one claim; a further effect, consequence or limit joined on is a second, unless it is itself the idea the Lesson teaches.
- **Rewrites**: up to two (was one), then the best try goes on (fewest misses, then the lowest worst score). Never blocks.
- **Not changed tonight**: the understanding test (its checklist is the register's verbatim v2, so wiring the script checks into its fix pass is not surgical). In renders, the script checks still only report.
- **Renders**: next-token prediction (fresh front half; the old run kept as next-token-prediction-r2) and sycophancy (held out, 48th of 221), in parallel, $2 front cap + $22 render cap each.

## Beat 6's first words (Lucas, 2026-12-01: "A: name the case")
"Now a real example" repeated because beat 6's rule quoted the phrase, and it contradicted the real-scene route. Lab
only (`director-v4/story-design.md` § 6, `make.py`, the skeleton's frame 6 placeholder): the first words name the case
(where it happens or who meets it, in the case's own words), never a stock signpost; "real" only after an analogy scene.
Production `story-design.md` line 158 and the lint fixture keep the old phrase until a lab render approves it.
