# Free vs. Paid 2.0: living plan (Bald-Eagle-Iteration)

Rebuilds the Stories series **Free vs. Paid** (`lib/stories/build/free-vs-paid.ts`, series `free_vs_paid`), following the
AI Trivia rebuild (`Helios-Hub-trivia/planning/AI Trivia/PLAN.md`). Stage: 5, Process. Nothing built.

## Lucas's brief (2026-11-10, his words)
- "rebuild it using the same logic of:"
  - "Social engineering: gear it towards what people care about"
  - "Use a photo in the background: except now we're just going to use photos from the photo bank of real photos"
  - "Make it a video: use the same type of research to make it dopamine triggering"
  - "The writing should be natural and human. We're currently putting way too much on the screen."
  - "An LLM comes up with the ideas based on what the MOST users would care the MOST about. Additionally, we don't just want to find free tools out there. We want to also find ways that the major AI apps (chatgpt, claude, grok, and gemini (+ their variations like grokbot, dots, claude code, etc.)) can do the same functions that paid tools do, but for free with a good prompt (we'll give them the prompt) or skill, etc."
- Cover, "REALLY BIG, it's now the title": "X# FREE TOOLS THAT CAN REPLACE WHAT YOU'RE CURRENTLY PAYING FOR", then "a little smaller: (Not Sponsored)".
- "the next 2-3 slides will show this: REPLACE: [Paid tool] (+ Paid tool logo if photo finder can find it) / WITH: [Free tool] (+Free tool logo if photo finder can find it) / And then a tight description geared toward why the user should care."

## System map (in the order work flows)
| Part | Today | New |
|---|---|---|
| Hints | Ball Knowledge ideas (14 days), GitHub Trending | **none** (FVP-3): no ingestion |
| Ideation | `fvp-pair@2`, Sonnet + ≤5 searches, 3 pairs, mostly well-known paid tools | one Sonnet call a day with web search writes 3 pairs; LLM picks what the most users care about most; two kinds: **free tool** replaces paid, or **major AI app + our short prompt** replaces paid |
| Scoring | `fvp-pair-score@1` (paid_known, does_the_job, accessible, viewer_value) | writer + Jev score on the same "care" scorecard, mean of both (FVP-3) |
| Pool | — | capped at 20, lowest dropped (FVP-3) |
| Dedup | pairs shown in 90 days dropped; dev tool ≤1 in 4 sets | a pair never repeats; a paid tool rests 60 days (FVP-3) |
| Verify | `fvp-verify@1` re-reads price and free pages | fact-check at pick; a failing pair is archived (FVP-3) |
| Copy | `fvp-copy@1` tease line; lots of text on screen | fixed cover title + "(Not Sponsored)"; per pair: REPLACE / WITH / one tight why-you-care line (+ the short prompt on AI-app pairs, FVP-1); natural, human, little text |
| Photos | finder (search + bank) | **photo bank only, real photos**, dimmed background |
| Logos | finder's logo route (Wikidata P154, identity-checked) | the same, shown next to each tool name when found |
| Format | still slides, struck price | video; cover + 2–3 pair clips; dopamine-led motion and sound (AI Trivia M1–M7 research) |

## Notes
- Video and fonts would reuse AI Trivia's renderer (HyperFrames clips, HeyGen music, M1–M7). That build is unfinished on `feat/ai-trivia`; FVP 2.0 builds after it lands, or on top of that branch.
- "X#" = the number of pairs in the set (2 or 3).

## Decisions
- **FVP-1 (Q1, "1c"):** the prompt is shown on screen, in short form. No bio page, no DM automation.
- **FVP-2 (Q2, "2 ok"):** the writer mixes the two kinds freely by what viewers care about most; every set has at least one AI-app + prompt pair.
- **FVP-3 (Q3, "3 yes"):** reuse AI Trivia's idea machinery: one daily Sonnet call with web search writes 3 pairs, no other inputs (Ball Knowledge and GitHub Trending retired as sources); writer + Jev score on one scorecard, mean of both; pool cap 20; fact-check at pick, failures archived; a pair never repeats, a paid tool rests 60 days.
- **FVP-4:** prompts capped at ~25 words, longer is rejected; skills and long setups are out; the prompt sits under the why-you-care line in a monospace "copy me" box. Every clip stays 5 s: "don't let it run 8 seconds, people can pause the story."
- **FVP-5:** the care scorecard adds life value: "how much value the tool brings in their life (how often they use it, what it actually does for them). That's not always aligned with how much they pay." Scorecard = reach, savings, life value, would I switch (each 0–1; writer + Jev, mean of both).
- **FVP-6:** part responsibilities approved as drafted ("Ok as drafted").
- **FVP-7:** principles F1–F5 kept ("All approved"), alongside Trivia's 10 + M1–M7.
- **FVP-8:** the paid tool's price is shown next to its name, using the price the fact-check confirms.
- **FVP-9:** inventory approved as drafted.
- **FVP-10 IG-natural look, from AI Trivia** (2026-11-10). "look at how the ai trivia was visually redesigned to feel like a regular instagram story. Take inspiration from that." Carries over AT-30, AT-31, AT-32, AT-33 thinking, AT-34, AT-35, AT-36, AT-37: built the way someone would in Instagram's own story editor (Classic text, Inter Medium stand-in, in highlight boxes; sticker-like white cards; pen-tool marks); everything level; no photo credits; everything on screen from frame 0; editor-native motion only; every motion has a sound except lighting; photo drift with a soft ambient sound. **This replaces the Field Notes fonts.** Photos stay bank-only (AT-39 does not carry over).
- **FVP-11 No sting** (2026-11-10). "no sting is necessary here." Motions still get their own sound effects (AT-31).
- **FVP-12 Money motif** (2026-11-10). Cover: a rotating bank photo with a money or subscription motif. Pair clips: a photo of the task the tool does; "the other slides can also use a money motif if they can't find something good."
- **FVP-13 Up to 6 fact-check tries per post day** (2026-11-10, "Approved"); fewer than 2 passing pairs = set skipped and logged.

## Stage 2: part responsibilities (approved, FVP-6)
| Part | Responsible for | Reads | Never decides |
|---|---|---|---|
| Daily writer (Sonnet, ≤5 searches) | 3 pairs a day: paid tool, free swap, kind, why-you-care line, short prompt (AI-app kind), photo subject, sources, its own scores | the resting paid tools + pairs already used | layout, fixed copy, the final score alone |
| Validator (code) | hard limits: lengths, no `!`/emoji, kind fields present, paid tool not resting, pair not used | writer output | taste |
| Jev scorer | scores each pair on the care scorecard | the pair | anything but the scores |
| Pool (code) | keeps the top 20 by mean score | scored pairs | content |
| Builder / fact-check (Sonnet, ≤3 searches) | takes the top pairs; checks the paid tool still charges, the free swap is still free and does the job, and the prompt would do it; fails are archived; set = 3 if 3 pass, 2 if 2, else skip; enforces ≥1 AI-app pair | the pool, live web | wording |
| Photos + logos | one bank photo per slide (real photos only); logos via the P154 route when found | photo subject, tool names | copy |
| Video | cover clip + one clip per pair, music, sting, M1–M7 | frames, music | content |

## Stage 3: principles (approved, FVP-7)
Carried over from AI Trivia unchanged: the 10 engagement principles and motion/sound M1–M7 (see the Trivia PLAN).
New, specific to money and switching (each "do X because Y"):
- **F1 Name the loss, not the gain.** Frame the why-you-care line around what they stop losing; losses weigh about twice as much as equal gains (Kahneman & Tversky 1979, prospect theory).
- **F2 "Free" is its own category.** Say "free" plainly and never hedge it into "cheap"; a zero price pulls far harder than a small one (Shampanier, Mazar & Ariely 2007, the zero-price effect).
- **F3 Make the subscription felt.** Subscriptions are designed to stop hurting after month one; naming the recurring charge brings the pain of paying back (Prelec & Loewenstein 1998; Gourville 1998, "pennies-a-day").
- **F4 Anchor with the real price.** A concrete number next to the paid tool sets the reference point the free swap is judged against (Tversky & Kahneman 1974, anchoring).
- **F5 Lower the cost of trying.** A switch feels risky; a prompt they can copy in one step removes the effort barrier (status-quo bias, Samuelson & Zeckhauser 1988).

## Stage 4: inventory (approved, FVP-9)
- **Stays:** series key `free_vs_paid`; days Tue + Sat (`[2, 6]`), window, `auto:false`; the logo route (Wikidata P154, identity-checked); re-reading the price and free pages (now inside the fact-check); `pairKey`.
- **Goes:** Ball Knowledge + GitHub Trending hints; `fvp-pair@2`, `fvp-pair-score@1`, `fvp-verify@1`, `fvp-copy@1`; `FVP_BAR` 0.6 (the pool cap replaces it); the 90-day drop (replaced by never-repeat + 60-day rest); the dev-tool cap S-08 (reach on the scorecard handles it); still slides and the struck-price layout; photo-finder web search for backgrounds (bank only).
- **New:** pair kind (free tool / AI app + prompt); the ~25-word prompt box; the 4-part care scorecard; pool cap 20 + archive; cover clip with the fixed title + "(Not Sponsored)"; video via the AI Trivia renderer.

## Stage 5 draft: the new process (awaiting Lucas)
```
DAILY 3:00 (pool day turnover)                      POST DAY (Tue, Sat)
writer ─► validator ─► Jev ─► pool (cap 20)  ──►  pick top pair ─► fact-check ─┐
 Sonnet    code         care    mean score            (by score)    Sonnet ≤3   │ fail: archive, next
 ≤5 srch   limits       score   drop lowest                         searches    │ (≤6 tries)
                                                    ◄───────────────────────────┘
                                                    3 passed (or 2) + ≥1 AI-app pair
                                                    ─► photos (bank) + logos ─► music
                                                    ─► render: cover + 1 clip per pair (5 s each)
                                                    ─► Haiku review on posters ─► approval ─► publish video Stories
```
| Step | Reads | Responsible for | Hands on |
|---|---|---|---|
| Writer (daily) | resting paid tools, used pairs | 3 pairs: kind, paid tool + price, free swap, why-you-care line, ≤25-word prompt (AI-app kind), photo subject, sources, its 4 scores | pairs |
| Validator | pairs | lengths, no `!`/emoji, kind fields, not resting/used | valid pairs |
| Jev | each pair | the same 4 scores | scores |
| Pool | scored pairs | mean of 8 numbers; keep top 20 | ranked pool |
| Fact-check (post day) | top pair, live web | paid tool still charges this price; swap still free and does the job; prompt would do it | pass / archive |
| Set assembly | passed pairs | 3 if 3 pass, 2 if 2, else skip; ≥1 AI-app pair; X# = count | set |
| Photos + logos | photo subjects, tool names | bank photo per clip; logos when found | frames |
| Video | frames, music | cover (fixed title + "(Not Sponsored)") + pair clips, M1–M7, signature sound | MP4s + posters |
| Review + publish | posters | Haiku review, your approval (as today), video Story containers | posted set |

Open: element plan per slide and the one motion per pair clip (see Stage 5b).

## Stage 5b draft: slides and motion, IG-natural (awaiting Lucas)
- **Cover, 3 elements:** the title "X# FREE TOOLS THAT CAN REPLACE WHAT YOU'RE CURRENTLY PAYING FOR" in big Classic text, white highlight boxes; "(Not Sponsored)" small in a soft dark box; "Tap" + pen arrow pointing right. Background: money-motif bank photo, dimmed.
- **Pair clip, ≤5 elements:** (1) REPLACE row on a white sticker card: label, paid logo, name, price; (2) WITH row in an orange box: label, free logo, name; (3) the why-you-care line in a soft dark box; (4) on AI-app pairs, the ≤25-word prompt in Instagram's Typewriter style on a white box (the editor's own monospace style, in place of a generic one); (5) nothing else.
- **Motion:** everything visible at 0 s. One motion per pair clip: at ~0.4 s a pen-tool strike is drawn across the paid price, with a pen-scratch sound (AT-31). The photo drift with its ambient sound runs throughout. The cover has the drift only. HeyGen music under all clips, continuous across them.
