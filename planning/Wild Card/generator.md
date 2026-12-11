# Wild Card · post generator

*Living plan, started 2026-12-05. Stages 1–5 done; Lucas approved the flow (`generator-flow.html`)
and said "yes, write the contract and build the architect". Stage 6 under way: the contract is
`generator-contract.md`; the architect and its charter lab are being built, stub first. Lucas's
whole message is at the bottom; quotes in the body are his words.*

## 1. What it is

For each brief, the generator first builds that post's own engine: the purpose of every element,
the direction, the limits, the asset plan and the checks. Then it makes the post inside it. Each
engine is used once.

> "What we're doing here is we're building the system that builds the system, and each of these
> systems will only be used once, really, to build that one post."

## 2. Where the lessons live

A lesson can't live inside an engine that is used once: it would be thrown away with the post. In
the pillars, a weakness was fixed in the pipeline because the pipeline stays. Here the fix goes one
level up, into what the generator reads every time it builds an engine:

1. **Principles** (the highest altitude): a few ideas that hold for any post and give birth to each
   post's own rules (§6).
2. **Fixed for every post:** what Helios has already decided (§4). Code enforces what it can measure.
3. **Craft library** (lower altitude, new): one short note per known weakness: what it looks like,
   why models do it, the rule that prevents it, how to check for it, and where we learned it (§7).
4. **Tool and look notes** (they exist, `lib/capabilities`): what each tool can make, and how each
   house look looks, its durable assets and what breaks it (`never`).

When a post fails (Lucas rejects it, or the reviewer catches something), the fix goes into one of
these four, never into a single engine, so every later post inherits it. It's the same loop as the
capability notes' "correcting optimism".

> "...as we've built all these content pillars, in the past, the one thing that always happens is
> that they naturally have weaknesses. Then we have to go into the content pillars and engineer them
> so that we can combat their deficiencies through lower-altitude understanding that is in specific
> places."

## 3. The parts, in the order the work flows

Inputs: the brief (title, idea, format, tools, borrowed trick, hook, CTA, confirmed facts, notes
for the maker) and the inspiring post (its card and media).

| # | Part | Its job, in one line | Reads | Never decides |
|---|---|---|---|---|
| 1 | **Architect** (new: one model call that can look things up) | Writes the post's charter (§5): what every element is for, and how the post will be made, limited and checked | the inputs and the four durable layers (§2); the banks, by lookup | the hook's words, the facts, Helios's fixed rules. It writes no final copy and makes no assets |
| 2 | **Writing node** (new) | Turns the brief's what and the charter's how into the actual words on every part of the post, except the hook (final in the brief) and the caption. Carries the writing knowledge: what writing matters where, and the taste of our own posts' writing | the charter only (G13): its direction (the brief's words, verbatim unless replaced) and its sections (frame by frame, limits, checks), the facts; the inspiring post | what the post says (the brief's); any claim the facts don't support; the look; new elements |
| 2b | **Caption voice** (exists: `lib/social/captions`) | Writes the caption | the charter's direction and facts | anything inside the post |
| 3 | **Asset makers** (existing tools, used as parts: IDEA §6) | Get each planned asset, or its fallback; run beside step 2 | the asset plan | which assets the post needs |
| 4 | **Composer** (new) | Lays the post out: the model states intent; code does the geometry and enforces the measurable limits (sizes, margins, palette) | the look direction, the limits, the words, the assets | new elements; the words |
| 5 | **Reviewer** (the 4th piece, IDEA §6) | Judges the finished post against its charter and the standing checks (truth, rights, risk: IDEA row 30); fixes what slipped through, once; what still fails ships flagged | the charter, the facts, the post | the idea, the hook, the look |

The generator writes the checks; the reviewer runs them. Every maker sees the checks for its part
before it starts, so it aims at them (right first time); the reviewer is the net, not a gate.

The brief's `tools` field is the ideator's claim that the post can be made. The asset plan is the
generator's call, and it may pick a better route.

## 4. Fixed for every post, free per post

**Fixed** (Helios's settled decisions; must hold):
- Our colors and type, whatever the post borrows (content-strategy row 7; IDEA row 37).
- A series' durable assets whenever the post is about that series (making.md §1).
- Only confirmed facts: the brief's, or new ones the architect confirms against a source the same
  way (IDEA row 19; G14).
- The hook as the charter states it: the brief's (ideator.md decision 19) unless the architect
  replaced it with a significantly better one (G11).
- Captions in the page's shared caption voice (IDEA row 36).
- The spend cap: $5 a night, all-in (IDEA row 4).

**Chosen per post from what exists:** the look (making.md §2's order of thought), the durable
assets, the tools, the craft notes that apply.

**Free per post, from the inspiration:** the trick, the structure, the format, the tone, the
layout, all passed through the principles. When the look itself is the trick, the post leans into
it in our colors and type, and our marks stay light (G18; amends IDEA row 37).

Every charter says in plain words what the post borrowed and what is ours.

> "...targeted retrieval of taste, inspiration, assets, and infrastructure in a nuanced way (that
> understands how to combine the decisions that we've already made for Helios with the freedom that
> it has on a per-post basis, based on what it's being inspired by)."

## 5. The charter: what the architect writes for each post

Lucas (2026-12-05): "please make the charters extremely organized and easy to read."

The charter is an ironclad contract (G11): the one place the post's direction lands, with no
reasoning in it and no instruction that contradicts another or the brief. Every field sits at the
altitude of putting this post together. The architect works out the why in its own thinking; only
the outcome reaches the charter.

It is structured data: the same six sections, in the same order, for every post. (Weak spots
were a seventh; they were reasoning, so since G11 the architect weighs them in its thinking and
only their counters land, in the direction, the limits and the checks.) The model fills
the fields. Code lays out the page and copies in the brief's idea, hook, facts and trick word for
word, and the inspiring post itself; a field the architect deliberately replaced (G11) shows its
replacement instead, so there is still one version of each.

1. **At a glance.** The post's direction as it now stands: idea, hook, the trick and how we use
   the post, then *Borrowed* and *Ours*, side by side.
2. **Frame by frame** (the purpose map). One card per frame (the photo, each slide, or each reel
   beat): the frame's job in one line, then each element with its job tag: hook, message, value,
   trick, proof, identity or CTA. No job, no element. Every later section hangs off this one.
3. **Direction (look).** Which look; color; negative space; a text table (role · font ·
   size · presence); the durable assets and how they're used; reading order. The charter sets no
   voice and writes no words (G7). For words it says only what must be written where, its job and
   the room it has, in Frame by frame.
4. **Limits.** One line each, tagged *code* (measurable, enforced at render) or *check* (judged).
5. **Assets.** One row per asset: element · tool · how (query or prompt) · fallback · usable when ·
   OK to show (IDEA row 30: materials, rights). Checked against the banks while planning, so the
   plan rests on what's there.
6. **Checks.** "Passes when…" lines, grouped: weak spots; the trick (what from the inspiring post
   must be there, and what must not); facts; landing.

**House style for every field:** plain words; one idea per line, about 15 words at most; no
paragraphs; capped lists; an element keeps exactly the same name in every section. Each section
opens with one line on how its part uses the inspiring post (G8).

**Grading page (charter lab):** each charter beside its brief and inspiring post; one verdict per
charter (right, partly, wrong) with a note, and a flag on any section that's off.

Each later step reads only its own sections (§3).

## 6. Principles (kept by Lucas, 2026-12-05: "keep all six")

1. **Everything serves a purpose.** (Lucas, 2026-12-05)
2. **Do it the way a skilled person with these tools and this budget would.** (Lucas, IDEA §5)
3. **It lands:** the hook stops them, the point is clear at a glance, and they leave with something.
4. **Borrow the trick, make it ours.** (Lucas, IDEA row 37)
5. **Made from what we can really get:** every asset has a known source before anything is made.
   (Lucas, IDEA §5)
6. **Know where it's weak:** name what this post could get wrong and build the counter in. (Lucas,
   2026-12-05)

making.md §3's "no information vomit … if an element can go without losing meaning, it goes"
becomes a child of principle 1 instead of a rule of its own (single ownership; edited at build).

## 7. Craft library: seeds (grounded in stage 3)

Lucas named: writing that is unclear or unnatural, and visual design that is too noisy ("and more").
The craft he named: negative space; Helios colors; the durable primary assets and how to use them;
text (which fonts, how large, how present). Plus a writing node that knows which writing matters
in which context (hook, on-image text, slide copy, narration, caption, CTA).

Sources for the seeds:
- the fixes already engineered into the pillars (their decision registers, and the lessons in memory);
- `impeccable` guidance (layout, type, color, quieter, distill, the craft floor), distilled for
  social posts (making.md §3);
- the Helios design system and the look notes;
- humanizer, already distilled for short copy (`lib/wild-card/copy/short-copy.ts`).

## 8. Retrieval

The model chooses what to pull; code only serves the catalog (IDEA row 34).
- **Always in the cached prefix** (the same all night): principles, fixed rules, the craft library
  (while it's short enough to read whole), the capability card, the house-looks card, writing
  contexts.
- **Looked up by need:** full look notes and durable asset files, design system tokens, the photo,
  logo and cutout banks, meme templates, seeded visual hooks, hub content.
- **Every reference it pulls comes with what to take from it and what not to.**

## 9. Already settled (don't relitigate)

- making.md: how a look is chosen; human, not AI; humanizing in proportion; borrow the trick.
- IDEA §5 (altitude, rules in the right places, the guiding question), §6 (no routing; tools are
  parts), §7 (design systems), §8 (what it can draw on); rows 4, 19, 30, 34–37.
- ideator.md decision 19 (the hook arrives final).
- Tool and look notes, and correcting optimism (`lib/capabilities/README.md`).

## 10. Decisions

| # | Question | Lucas's answer (2026-12-05) |
|---|---|---|
| G1 | Where do lessons live? | One shared craft library, read for every post, seeded by mining the fixes the pillars already engineered: "YES" |
| G2 | Grade charters before building the makers? | Yes: the architect is built first, alone, and Lucas grades its charters on real lab briefs. "YES, please make the charters extremely organized and easy to read." |
| G3 | The six principles (§6)? | "keep all six" |
| G4 | Telephone: the idea was retold at every step ("card, brief, charter, and the writer… like the game 'telephone'") | Each step owns one thing and nothing retells it. **Brief = what we say, directionally.** **Charter = how**, moving down in altitude only; code copies the brief's idea, hook and trick into it word for word. **Writing node = the words**: "turn the two things… the direction from the brief and the how from the charter into the actual words that will be on every part of the post." It reads the brief itself, not a retelling, and carries the writing knowledge. |
| G5 | How the brief writes | "The brief is currently writing prose that details an entire post, and it's kind of reading like jumbled-up thoughts. I don't mean add more fields to the brief. What I mean is have it write in a more organized fashion." Ideator brief prompt change, made in the build. |
| G6 | Humanizer pass | "used very sparingly, only rarely when it's something that's a little bit longer or more complete. For the most part, we're going to be able to use the taste of writing from the other posts that we're making." Amends making.md §4. |
| G7 | What the writing node takes from the charter | "the writing node uses the brief directly, and it gets what it needs from the charter, but it doesn't get the writing stuff from the charter. It gets the how from the charter so that it knows what it actually needs to write." The charter has no voice or writing table. |
| G8 | Every node sees the inspiring post | "all of these nodes should see the original post that is inspiring the post. It always needs to see. Stay true to the original post, and what I mean by that is visually… In every part as well, the node needs to know exactly how to use the post." Every node gets the post's own images or frames, and the charter says how each part uses it. |
| G9 | The charter challenges the brief | "The charter needs to challenge the brief in terms of direction. It needs to think about how we're using the post at a high level and consider if there's a better way that we could do it for our audience." Where it does differently, it says so at the top (§5.1). |
| G11 | What the charter may change, and what it holds (amends G9) | "The charter itself shouldn't hold contradictions against the brief. It's the architect's job to refine the direction that was set by the brief to then land in one place… NO contradicting instructions · Everything prompted at the RIGHT level of conceptual altitude." It may change how we use the post, and even the hook or the facts, only when its idea is significantly better for our audience: "There needs to be a reason for why it's better." The reasoning stays in the architect's thinking: "the charter itself should just be an ironclad contract that everything else can work from, where all that matters, really, is how we're putting the post together." |
| G12 | The writing node's principles | "way too low in altitude. They need to be high-level concepts that are broad… mutually exclusive and collectively exhaustive for what the writer will need." Rewritten as six (writing-node.md). |
| G13 | Do later steps read the brief? (amends G4, G7) | Only through the charter: "The charter is becoming the source of truth that the later steps work from… the charter also needs to be built so that the rest of its structure works hand in hand well with the brief. It should feel natural around the brief, and this alters the importance of how the brief is written because we want to be able to express the post clearly." The brief's organized shape (G5) and the charter's schema are designed together. |
| G14 | New facts from the architect | It may drop or choose among the brief's facts; a new fact needs a source confirmed the same way, with the brief writer's web search: "Yes agreed". |
| G15 | Seeing the architect's reasoning | A short note of what it changed from the brief and why, saved beside the charter, shown on Lucas's grading page, never read by a later step: "yes I'd like that". |
| G16 | The writing node's principles, again | Too journalistic and literary: "We should be thinking as a social engineer… we want our writer to be good at social media writing, and that's the only thing that matters: engagement." Rewritten around what the viewer does (writing-node.md). Truth stays a fixed rule (§4), not a writing principle. |
| G17 | How tightly the six apply | "I don't want the writer node to feel like it has to fit every single word that it writes into all six of those principles… I want the model to be able to lean on the original post and kind of just drive it as a social engineer in general… Make them a little more directional and less specific." Now six directions for the post as a whole (writing-node.md). |
| G18 | A borrowed look that is itself the trick (amends IDEA row 37, making.md) | "Borrowed-look cases should be adapted to lean into the borrowed look WHILE still using our colors and type." Our colors and type hold on every post; the borrowed look is rendered in them; our marks stay light. |
| G10 | The writing node's taste | "usually the best one to lean on will be the actual post that was scraped and that we're being inspired by for this post. But you can also pull approved copy logic, not actual copy… from AI drama or the last few days, or morning download or field notes, to see what high, high, high-altitude social engineering concepts we're drawing upon. Also, feel free to do independent research if you feel that it needs it." |

### Open (2026-12-05)

1. **One line per part (§3):** the right jobs, and the right limits on what each decides?
2. **The charter's shape (§5):** seven sections, in this order, with this house style?

## 11. Next stages

1. Done: align, fundamentals, craft library, inventory, the process diagram.
2. Under way: contract (`generator-contract.md`), then the architect and the charter lab, stub first.
   The brief's idea now comes in the organized shape (G5): `Point:` / `We say, in order:` /
   `Stance:`, checked in code; the brief no longer plans frames, layout, colors or assets.
3. Size the live run and ask Lucas for the go-ahead.
5. Build 2 (2026-12-06): G19–G34 built locally, uncommitted (`build-2-contract.md`); typecheck clean,
   114 offline tests pass, stub labs render. Next: the live rerun of the same 8 originals, once
   Lucas approves its cap.
4. Run on the 8 briefs Lucas graded "Used right" in the v2 inspiration lab (ig:DgS3EuxR1ze,
   DgcnnzumJ-k, DgXyxmlOxDf, Dgdf0kJEx2m, DggC3HBJ4eG, Df7Fiw4kUH0, DgXuiikkXCy, DgfPYQ1DAmS).
   Those briefs predate G5, so their ideas are prose. He grades the charters.

## 12. Post review 1 (2026-12-06)

The first live post run (8 posts, `posts-2026-12-05`). Lucas graded 4 Partly and 4 Wrong. His
review is verbatim in the second appendix. The one thread through all eight: the system did not
name **why the inspiring post works** and did not carry it over.

### What the record shows

- Post 1's added line ("HERE ARE 3 YOU CAN FLIP TODAY") is part of the brief's hook. The architect
  kept it. Post 4's carousel format and post 5's research-led idea also came from the brief, so
  part of the fix lands in the ideator.
- No charter planned a found photo or a generated image, although the architect's tool card lists
  the photo finders and AI image generation. The makers could not have made either anyway: they
  are wired only for durable assets, composer drawings, critters and logos.
- The frame kit's default background is the Helios stage, which pulls every post toward one look.

### Decisions

| # | Topic | Decision |
|---|---|---|
| G19 | Why the inspiring post works | "The model here should have defined what it was about the original post that made it work." Every working factor is named: what the eye lands on first, the look and material, the format and density, the tone, and what stays off the post. Each one is carried into our post with our nearest means, and the reviewer checks each one. This includes format ("This should have been a single graphic with the seven rules listed in a list") and an idea as complete and simple as the original's (post 5: "makes an incomplete point and then leans on an academic research publication"). Who owns it is open (Q1). |
| G20 | The hook stays whole | "That first slide should have just been, 'What if AI came with an off switch?' … You lost the effect of the hook by trying to change it." The hook works the way the inspiring post's hook works, and nothing is appended to it. |
| G21 | Nothing extra on the post | "Our everything serves a purpose rule was violated here." The post carries only what its working factors and its point need. Context, sources, statistics and commentary go in the caption ("moving the whole math students thing to the caption"). Our usual furniture is not a default: eyebrows, pills, rules, swipe cues, sub-lines. |
| G22 | Our nearest means for a borrowed look (extends G18) | "we have a hand-drawn ish font at our disposal … grid-like or paper-like assets for backgrounds"; "a white background without grid lines on it and our Revoto [Roboto] font". The borrowed material maps to the closest font, background and assets in our house looks. The frame kit must offer those, not only the Helios stage. |
| G23 | Pictures | "find a photo of Amodei and use the image generation model that we have an API for"; "our photo finder is equipped with more than enough tools to find relevant licensed photos"; generate "at a high level of conceptual altitude … images of the country itself". When a picture is a working factor, the post gets one: real people from the verified photo finder, places and things from the photo finders, and symbolic scenes generated. Text goes over the picture, sized like our Last Few Days covers. The makers get wired for all three. |
| G24 | Jokes played openly | "if you lean into the critter being dumb, then it's just a joke. It's a comment." "I don't want to enforce this type of post as example pollution, but if we could use high altitude instructions to arrive at outputs like this, that would be amazing." A made-up scene is staged openly as a joke, played by our characters, and never passed off as a real person or a real exchange. The prompt states only the principle; a comic strip is never named in it. The critters need a pose per frame (build item). |
| G25 | Who names why the original works | The ideator ("yes, the ideator"). It writes the working factors into the brief. The architect carries them as written and decides how each one is carried; the reviewer checks each one. |
| G26 | The Helios mark | Not required on any post ("NO"). |
| G27 | The rerun | "Same 8 originals", from fresh briefs, sized and approved before any spend. |

### Stress test of G19–G24 at scale (2026-12-06, proposals awaiting Lucas)

Altitude: prompt rules describe viewer effects and choices and name no device. Each post's factor
list is concrete, but the model writes it fresh for that post, so it cannot steer other posts.
Code enforces only binary rules.

1. **Working factors.**
   - *Too general:* stock factors ("bold text, clean design"). Fix: 2–4 factors specific to this
     post, ranked. Each must pass a removal test: take it away and the post loses its pull.
   - *Too literal:* a reskin. Fix: write each factor as material plus viewer effect, then give it
     one treatment:
     - keep: structure, format, density, the hook's shape;
     - translate: look, material and subject imagery, moved to our nearest means;
     - leave: what isn't ours, such as the creator's face, their reach or a bait device. Leaving
       one needs a reason.
   - Factors cover the whole post, not just the cover.
   - When the pull rests mostly on factors we must leave, the card isn't borrowable.
   - The idea's weight matches the original's: a one-line stance stays one line, and "We say, in
     order" may hold one line.
2. **Hook.** Our hook keeps the original hook's shape: its parts, its length, what it leaves
   unsaid. That is better than "append nothing", because some originals have two-part hooks. The
   hook can be a picture; then the words sit under it.
3. **Nothing extra.**
   - The test is relative to the original. Anything the original lacks needs a job our point
     can't do without, and that the caption can't do.
   - Density matches the original, so a cheat sheet stays dense.
   - What the point needs in order to land stays on the post. Support and extension go to the
     caption.
   - Name no banned furniture in prompts: naming it primes it.
   - Code conflict: validate forces a cta element on the last frame.
4. **Nearest means.**
   - The house looks supply the materials, mixed per reason from any of them (G31), and no material
     is named in the rule. When nothing is close, use our plainest.
   - Gaps:
     - No look note names a hand-drawn font. Gochi Hand and Patrick Hand live only in the AI
       Drama case-board kit.
     - The Helios look bans "textures, grain, paper", while Morning Download and Last Few Days use
       grid and paper. Fix: from the Helios look we take the colors only; type and materials may come from any house look (G31).
   - Our colors replace theirs. We add no color their post didn't have.
5. **Pictures.**
   - Real things that exist are found: people, places, products, logos. Ideas and scenes are
     generated, and a generated image never passes as news or as a real moment.
   - Exact logos come from the logo bank.
   - The original's own media is never reused.
   - Text over a picture gets a code contrast check.
   - Each post has an image cap and a fallback.
   - Real people: follow the original's standard (G28).
6. **Jokes.**
   - We may speak in our own voice, and we may stage characters.
   - We never fake a third party's words or a real exchange.
   - Critters: one hand prop per role, never people or hands. A critter using a device needs that
     prop, and each frame needs its own pose.
7. **Across all of it.**
   - Precedence, stated once: truth and rights, then our colors and type, then the original's
     factors, then our habits.
   - One check per factor, which replaces generic charter checks rather than adding to them.

### Round 2 answers (2026-12-06)

| # | Topic | Decision |
|---|---|---|
| G28 | Real people | "No. This is too restrictive. We should follow the standard set by an original post." A real person may appear wherever the original's standard allows. The fixed truth rule still holds: we never put words or claims in their mouth. |
| G29 | The architect's power to replace the brief | Removed for the hook, the borrowed trick and the format ("yes"); facts only. Lucas's concern: a hook that doesn't fit our content. Confirmed it can't happen: the ideator writes the hook's exact words for our idea, in the same step as the idea. G20 carries the original hook's *shape*, never its words. |
| G30 | Call to action on the post | On the post only when the original has one; otherwise in the caption ("yes"). The validate rule that forces a cta element on the last frame is relaxed. |
| G31 | Mixing our looks (amends G22, G18) | "not necessarily using just one close look but learning from different parts of our looks to put it together". For each reason it must carry, the architect picks the closest material from any house look: a font from one, a background from another, a type scale from a third, characters from a fourth. The post is assembled from those parts. "Our colors" stays the Helios palette. "Our type" means any font a house look uses, so it includes the hand-drawn one. The frame kit offers every look's materials by name, so the composer can build what the architect names. |

### Gap analysis against Lucas's end state (2026-12-06)

Read against his review of each post. The planned build (G19–G31) covers the thinking: the
reasons the original works, the hook's shape, nothing extra, mixing our looks, and jokes played
openly. These gaps are in what the system can *see* and *make*, and are not yet in the build:

- **A. See every slide.** The ideator and architect see at most 4 images per original
  (`MAX_IMAGES_PER_CARD`). Posts 3, 6 and 7 have 8–10 slides, and Lucas's notes lean on the later
  ones. Send every slide.
- **B. The caption carries what leaves the post.** G21 moves context and statistics to the
  caption, but nothing tells the caption what to carry, and it may state only charter facts. The
  charter gets a "the caption carries" list; the architect may add facts for it (post 2's math
  students, post 8's statistics).
- **C. An image step.**
  - The architect states each picture's intent.
  - Generated pictures: a step turns the intent into a prompt in the source look's image style.
  - Found pictures: candidates are picked by vision.
  - The routes:
    - people: the cut-out bank, which has Amodei, and the verified photo finder;
    - places: the photo bank and Wikimedia, with a Wild Card profile for the shared finder;
    - scenes: generation.
- **D. Composite covers.** Post 3 needs a real photo and a real logo edited into one themed
  scene. The LFD cover edit route does this (`lib/lfd/cover/fal-image.ts`). A 3D icon made from
  the real logo is untested.
- **E. Critter strips.** Posts 6 and 8 need:
  - a pose, an expression and a prop on every frame (the prop catalog has phones; it has no laptops);
  - two critters in one panel;
  - panels and speech bubbles drawn by the composer.
- **F. Reaction images.** Post 6's face-palm cover has no route today. Solved at scale by G32.
- **G. Image budget.** Post 7 needs about 6 pictures. No count cap (G34).

| Post | Covered by the plan | Also needs |
|---|---|---|
| 1 Switches | hook shape, hand font, grid paper | — |
| 2 Homework vs coach | nothing extra, no logo | B |
| 3 Money prompts | real people, LFD cover sizes | A, C, D |
| 4 Seven things | format and density follow the original | A |
| 5 Faster/slower | idea weight, nothing extra, no CTA on post | — |
| 6 Roast chat | jokes played openly | A, E, F |
| 7 Countries | pictures, nothing extra, contrast | A, C, G |
| 8 Agent before prompt | own-voice joke, plain white, CTA in caption | B, E |

### Round 3 answers (2026-12-06)

| # | Topic | Decision |
|---|---|---|
| G32 | Recognized images, at scale | "known meme, template. But I don't want to just fix that one post. Come up with a solution that scales." Any image the original relies on because viewers recognize it (a known meme, a reaction image, an iconic picture) follows one route: (1) the ideator names it among the reasons the original works; (2) the architect looks it up in a shared bank of recognized images; (3) on a miss, a finder searches the web for a clean copy by that name, and vision checks it is the same image with no captions or watermarks; (4) it is banked with its name and source, so every later post reuses it, and the meme series can promote it to a full template; (5) the review page shows new bank entries so Lucas can strike one. It is never the original's own file. **When it can't be found** (Lucas asked, 2026-12-06): the post is never held. The asset row's fallback must do the same job for the viewer, so the reaction or meaning is kept even when the recognition is lost. In order: another recognized image from the bank with the same meaning; then our own staging of the same beat. The staging stays in the register of the frame it sits in. A photographic frame gets a generated stand-in in the same pose, one that never imitates the real person. A frame drawn with our characters gets a critter acting it. When either would fit, the stand-in, because Lucas prefers it ("I prefer a generated stand-in in the same pose, probably"). The post ships flagged with the miss, and the name goes on a "wanted" list on the review page, where Lucas can drop in a file for every later post. Order and routing confirmed by Lucas: "Yes, that matches" (2026-12-06). |
| G33 | Critter strips in this build | "Yes" (gap E). |
| G34 | Pictures per frame and composites | "There often needs to be more than 1 image per frame. Also, composites shouldn't be limited to just the covers." No per-frame picture count. Any frame may hold a composite, in two kinds: *layered*, where the composer stacks cut-outs, logos, photos and critters in the frame for free; and *blended*, where the edit model merges real photos and logos into one new image, at a cost. The architect picks per picture. `MAX_ELEMENTS_PER_FRAME` rises from 6 to 12; the reviewer judges density against the original. A per-post spend cap on paid images stays as a code safety. |

## 13. Post review 2 (2026-12-07)

*Run: briefs `inspiration-2026-12-06-b2` (the seven-rules brief rerun as a photo once briefs were limited to photos and carousels), charters `charters-2026-12-06-b2`, posts `posts-2026-12-07`; $13.64 of the $25 cap. Verdicts: 5 Right (1, 2, 4, 5, 7), 2 Partly (3, 8), 1 Wrong (6). Review 1 was 0 Right, 4 Partly, 4 Wrong. His words: appendix "Lucas's post review 2".*

### What the record shows

- **Translations kept a factor's surface and lost its exact mechanism (2, 5, 8, and 6's roasts).**
  - 8: the original answers "But you were active on Instagram" with "I don't care if I was live on CNN", inflating the very thing it is accused of, then lands on the boundary. The brief named it "absurd hyperbole, then an honest boundary", so ours inflated something unrelated ("300 AI tutorials open") and the joke stopped working.
  - 5: the factor was "a phrase everyone already likes, turned against itself". Ours turned a phrase our own page sells ("keeping up with AI"), so the viewer has nothing of theirs to recognise.
  - 2: the maxim was built on the study's measure ("I can quote") rather than on what the viewer would recognise; the study belonged in the caption.
  - The reviewer's factor checks passed all three: a loosely named factor gives a loose check.
- **The caption's first line didn't hook (1).** It opened on a fact ("Turning it off covers new chats only."). The caption prompt says the caption "never repeats the hook", and nothing asks its first line to earn the tap on "more".
- **The cover picture was never named as a factor (3), for the second time.** The brief's factor read "Cover is the hook alone", which dropped the Amodei photo. The ideator's look step has named every picture and who or what it shows since the mid-run change on 2026-12-06; this brief predates it.
- **The made-up scene was labelled instead of staged (6).** The ideator wrote "Our made-up user…" into the hook, every chat frame says "DRAMATIZED CHAT, NOT REAL", and the critter appears on the cover only. The architect's rule allows "played by our characters, or said in our own voice", and the standing check asks that the scene "reads openly as made up": labels met both. The post also grew a lesson the original doesn't have (frames 9–10, against G21) and runs ten frames of chat bubbles.
- **Topic fit (4).** A sound post Helios wouldn't put out: waiting on Lucas's reason.

### Proposed changes (awaiting Lucas)

| # | Change | Home | From |
|---|---|---|---|
| P1 | A factor whose effect rests on exact wording or timing (a joke, a turned phrase, a reversal) is named at that low altitude: what is set up, what the turn does to it, why it lands. Translating it keeps that mechanism intact and changes only the subject. | ideator factors; the reviewer's factor checks inherit it | 8, 5, 6: "Jokes have to be directed at a lower level of altitude conceptually." |
| P2 | Words on the post say the point in the viewer's terms: what they'd recognise and engage with most. A source's measures and methods, and our page's own angle, stay off the post unless they are the hook; the caption carries them. A striking number can be the hook (7 was Right with a stat on every frame). | ideator: hook and what we say | 2: "geared towards the viewer and what they would understand most" |
| P3 | The caption's first line earns the tap on "more": it speaks to the viewer's own stake in the post, in their words, and may restate the post's point in a new way, never word for word. Replaces "never repeats the hook". | caption node | 1: "supposed to carry the load and it didn't do a good job" |
| P4 | What the eye meets first on the cover (a picture, a face, the first words) is named as a factor unless it truly does nothing; when we can't use the same picture, another scroll-stopping picture takes its role (G32's fallbacks). Checked by rerunning this one brief. | ideator factors | 3: "used a scroll stopping image alongside the title" |
| P5 | A made-up exchange is played by our characters, so it reads as a joke or a comment at a glance; no hook, frame or caption labels it. | ideator hook, architect FIXED, standing check | 6 (pending Lucas) |
| P6 | Topic fit. | content strategy or the ideator's critic | 4 (pending Lucas) |

### Questions (2026-12-07)

1. Post 4: what makes it "not the type of thing we want to be pushing out"? Recommended reading: the warning angle (what not to do with AI) versus our audience getting better at AI.
2. Post 6: are the reasons above the ones meant, and does P5 fix it?
3. The test after the build: the five posts these notes touch (2, 3, 5, 6, 8) from fresh briefs plus post 1's caption alone, about $8.50 inside the $25 cap; or eight fresh originals from a new scrape, about $15 and a new cap. Recommended: the five now, fresh originals next round.

### Answers (2026-12-07)

1. Post 4: "It's not that it's a warning list. It's ok for us to warn against what not to do with AI. The reason that post isn't for us is because that's a specific topic that we don't necessarily agree with, because we think it's okay to put personal or private information into AI. We're not one to advise a company's AI policy. Now, this is a low-altitude instruction, and so I don't expect the model to be able to get this type of thing right at scale. Nor do I expect our system to understand our nuanced opinions on certain topics that may or may not be controversial."
2. Post 6: "just exclude that one from the set that we are molding instructions around. I hope that our intersection of top-level ideas and instructions can eliminate posts like that." His main complaint: "The way that the post was framed was poor, so the user doesn't care that we made up a character. There was an opportunity to build real scenes where the critters were acting out something funny, and instead it's just two critters with a speech box… it just would have been stronger as a comic strip."
3. "Yes. ALSO, I want you to run the full process on the next 3 best posts that we haven't ever tried/touched. So a HELD OUT TEST."
4. The audit, verbatim: "When you're done writing the upgraded instructions for this system, please audit the following things RELIGIOUSLY. Make minor changes from this audit by yourself, anything MAJOR needs to be approved by me. These are the cardinal rules to audit by: 1. NO CONTRADICTING INSTRUCTIONS across the prompts. 2. Everything is written at the right level of conceptual altitude. Ideas are MECE where they need to be, and example pollution is avoided appropriately. 3. You have hypothetically stress tested the instructions at scale (How would the instructions hold up across 1,000 posts) across the whole pipeline from start to finish."

### Decisions (2026-12-07)

| # | Decision | Built in |
|---|---|---|
| G35 | P1: a factor whose pull rests on exact wording or timing is named at that low altitude (set-up, turn, why it lands); ours keeps the mechanism whole and changes only the subject. The writer is pointed to it. | ideator "Why the inspiring post works"; writer taste |
| G36 | P2: "Said for the viewer": everything said on screen is in the viewer's own terms; a source's terms and our page's vocabulary stay off the post unless they stop the viewer; the case behind the point goes to the caption. | new ideator section (brainstorm, brief); architect step 4; writer taste |
| G37 | P3: the caption's first line earns the tap on "more": the post's point as the viewer's own stake, never the hook word for word. | caption system |
| G38 | P4: the people, places and products a post shows are not the creator's own; they reach our post to the inspiring post's standard, or another subject takes the same role. Root cause of post 3: the ideator left the Amodei photo as "someone else's face". | ideator factors |
| G39 | Made-up scenes are shown by their staging (our characters, our own voice), never by a label; the hook never labels a made-up scene. From the cross-prompt check (the standing check invited labels; the ideator had no rule). | ideator hook; architect FIXED; standing check |
| G40 | No topic stances are taught (P6 dropped): Helios's nuanced views on particular topics are too low-altitude for the system. | none |
| G41 | Post 6 is excluded from the set instructions are molded around. | none |
| G42 | The test: posts 2, 3, 5, 6, 8 from fresh briefs and post 1's caption alone; plus a held-out test on the next 3 best never-touched posts (ranks 11 to 13 of full-1204's Haiku ranking, carded with the current card writer, kept outside the store via the labs' `--cards`). | `.wild-card/heldout-cards.mts`, lab scripts |
| G43 | After any instruction upgrade: audit by Lucas's three cardinal rules; minor fixes go in directly, major ones wait for Lucas. | process |
| G44 | The hook is every word on the first frame, written by the brief so a joke has one author. Words that sit apart on that frame are its parts, in reading order, each its own words element on frame 1; the writer writes no first-frame words. When the inspiring post's first frame has no words, ours has none and the hook is empty. (Lucas: "yes to both".) | ideator hook section and schema, `lib/wild-card/ideator/hook.ts`, charter validation, makers |
| G45 | The ideator keeps the full tool list. Instead of hiding what Wild Card couldn't run, it now runs page screenshots and the news photo finder. (Lucas: "no, wire screenshots and news photos now".) | `MAKEABLE_TOOLS`, images.ts, assets.ts, architect Pictures |
| G46 | G32's fallbacks are made in code. Each asset row lists up to 2 fallback makes (a tool and its how), tried in order when its own make finds nothing; the first that makes a file stands in and the post is flagged. The written fallback is what the composer draws when every make misses. bank_lookup lists the recognized images we hold. | generator types, validate, assets.ts, lookups |
| G47 | This round's runs (posts 2, 3, 5, 6, 8 again, post 1's caption, the held-out 3) run under a new $16 cap. (Lucas: "yes, new cap".) | run |

### Audit by the three cardinal rules (2026-12-07)

Two read-only auditors read every prompt in the pipeline and the code that feeds them. One checked contradictions, altitude and MECE; the other stress-tested the prompts at 1,000 posts. Each finding was checked against the source before anything changed. The auditors' ids: A (contradictions), B (stress test).

**Minor fixes, made (G43).** Typecheck clean; the named Wild Card tests pass.

| Fix | Where | Finding |
|---|---|---|
| Limits are judged. Every limit line becomes a numbered reviewer check, and the writer now sees the limits. "Enforced at render" is dropped, because nothing measures limits. | maker-prompts, architect §4, post-types | A3, B1 |
| Made-up scenes have one shared wording: shown by their staging, never by words calling them made up. A recognized image's stand-in counts as ours. The hook line matches. | `MADE_UP_SCENES` (FIXED and standing check), ideator hook | A1, A11 |
| Facts the caption states are gathered and confirmed too. Every claim is worded in the viewer's terms and says nothing beyond its source. | brainstorm, brief, `CLAIM_TEXT` (brief and charter) | A2 |
| The post keeps the facts its point needs, in terms the viewer grasps at a glance. The example list for what the caption carries is gone. | architect step 4, §1 | A7 |
| The brief rewrites the hook only to land the same point harder; what the post is about stays the idea's. Maker notes carry no frames, look or assets. "The critic's opening" becomes "the chosen idea's opening". | brief | B2, A14, A15 |
| The architect's card and tool list, and the charter validator, hold only the tools the generator runs (`MAKEABLE_TOOLS`). A tool the brief names that isn't there becomes the closest one that is. | architect, generator validate | A4, B3 |
| Ideas and briefs take only photo or carousel: the validator still allowed reel. Reel leftovers are out of the hook definition and the architect. The charter offers only the element kinds a still post uses. | ideator validate, hook, architect | A13, B3 |
| Precedence: truth, then our colors and a series' durable assets, then the working factors, then the craft library and the rest of our looks. | FIXED | A10 |
| When nothing we have is close, take our plainest; no look is the default. This counters the Helios note's "default". | architect step 2 | A12 |
| Craft note V1 allows a planned composite. The short-copy escape covers a working factor's mechanism. | craft, short-copy | A6, A9 |
| "Other than the creator" for the people, places and products a post shows. | ideator factors | A8 |
| Fix orders: the caption gets its own order and reruns with it. A wrong or missing picture gets no order and ships flagged. | reviewer, make-post, caption | A5, B10 |
| A found picture's how is only the name of who or what it shows. | architect §5 | B6 |
| Blends keep the letters their inputs carry, such as a logo's wordmark. | images | B12 |
| Every stage is told when a long carousel shows only its first 10 slides. | lookups | B11 |
| `MAX_ASSETS` goes from 12 to 30, kept only as a runaway guard; G34 sets no count. | generator types | B11 |
| A banned meme template is off the memes note and is refused as a recognized image. | memes note, recognized | B |
| A post in another language lends only what still works in English. | brainstorm | B |
| Wild Card's looks card drops the pillar line "a post of the same kind borrows its look", because the critic cuts exactly that. | looks card | B |
| Words that carry their own quotes get no extra pair, and a line no longer ends in a doubled full stop. The composer may draw the charter's background and a scrim outside the elements. | maker-prompts, composer | A16, A17 |

**Owed under a decision already taken (G32).** The fallbacks the architect plans are never made: a miss goes to the composer, which can only draw. The build: each picture row gets a structured fallback (tool and how) that code runs on a miss, and the recognized bank joins bank_lookup. (A4, B5) Built 2026-12-07 as G46.

**Major, for Lucas.**
1. A joke split between two authors (B4, B9). On a first frame that is one joke in parts, the brief writes the first part and the writer writes the turn, which is how post 8's punchline got reinvented. Also, a wordless first frame still gets a forced hook.
2. The ideator's tool list (B3). The ideator still sees tools Wild Card can't run (about 1 in 8 inspiring posts lean on one). The choice is to hide them or to wire page screenshots and news photos.
3. Before Wild Card publishes: a credit line for licensed photos (B7), caption length and hashtags (pillars differ), and a rest period for recognized images (B).

Answered 2026-12-07: 1 became G44 and 2 became G45. News photos were only half wired: the verified photo finder covers named people, companies, logos and products, but a news story's own press photo comes from the news photo finder, which Wild Card had never called. 3 stays open until Wild Card publishes.

**Read, no change.**
- A mock screen of a named AI with words we wrote (B8). FIXED already bars passing off a real exchange as genuine, and a standing check bars anything that could mislead, so a joke no viewer would take as real passes.
- Proof on screen (A7). G36 governs terms, not numbers: a number stays where the inspiring post puts one, said in the viewer's terms.
- Left for later, smaller (B6, B8): the logo bank has no web search on a miss; verified photos take the first that loads, with no vision pick; and a picture shown as a prompt's result is made from that prompt plus an added line.

## 14. Post review 3 (2026-12-07)

*Run: briefs `inspiration-2026-12-07-r3`, charters `charters-2026-12-07-r3`, posts `posts-2026-12-07-r3`: posts 2, 3, 5, 6 and 8 of review 2 from fresh briefs, three held-out posts never tried, and post 1's caption alone; $10.16 of the $16 cap. Numbers below are this page's order. Verdicts: 4 Right (1, 2, 6, 8), 3 Partly (3, 4, 5), 1 Wrong (7); the held-out three were 2 Right (2, 6) and 1 Partly (4). Lucas: "a HUGE step up! A lot of these posts were STRONG!" His words: appendix "Lucas's post review 3".*

### What the record shows (where each note starts)

- **Proof (1, 5, 8).** The caption states only the charter's facts, and the brief confirms the facts an idea states but is never asked to find evidence for the post's point. Post 1's facts held a study, and the caption put it in its second sentence: G37 asks the first line for the viewer's stake. Posts 5 and 8 had no study to use.
- **The real thing, shown (2, 3, 4).**
  - 3: the card describes the original's cover as "a real photo of a person". For the third time on this card the brief's factors left it out (four at most, and the cover lost). With nothing asking for a real picture, the architect put a critter on the cover, on black, where its ink arms vanish.
  - 4: ours carried the original's leader-and-logo factor faithfully. But our post is about a product, and no rule says the thing a post is about appears on it. The architect's step 3 and a standing check even bar adding what the original lacks.
  - 2: X refuses our page capture (HTTP 403), so the planned fallback, a plain quote card, was drawn. Checked free on Musk's post: X's own embed service returns the exact words, name, handle and date, and its embed page carries the real profile picture.
- **Critters (3, 7).** G39 says a made-up exchange is "played by our characters", so 7 cast one critter as "you" and another as the chatbot. The architect may take a critter from the critter scenes look and set it on another look's background ("a post may take its type from one look, its background from another"), which is how 3's critter landed on black. The kit's set builder already draws rooms and exteriors in code, lit through its own camera; Wild Card asks it only for a transparent critter. One of 7's critter rows named no body, so that critter was never drawn.
- **One format per job (6).** One slide of the Wrapped carousel switched from the meme-text format to a stat card. No rule or check holds slides that do the same job to one format.
- **7 as a whole.** Excluded from molding (G41) and Wrong again. My reading: the original's pull is the viewer's own result (paste this prompt and see what the AI says about you). A roast acted out by critters hands them someone else's result, and first they must work out who each critter is.

### Proposed changes (awaiting Lucas)

| # | Change | Home | From |
|---|---|---|---|
| P7 | Proof. Every post carries one real study that backs its point or explains the behaviour it shows; for news, the report is the proof. The brief finds it (a required field: what it found, who, when, the link), code checks that the link is one the brief's search returned, and the caption opens with what it found, put as the viewer's own stake. When no study is directly on point, the post ships flagged rather than with a stretched one. | brief + its validation, caption, post flags | 1, 5, 8 |
| P8 | Show the real thing. The thing a post is about appears on it whenever it can be pictured, even when the original didn't show its own subject. A real picture in the original gets a real one in ours: the same subject, or another in the same role. Drawn pictures are for what can't be photographed, or a fallback. The brief names what the original's cover shows first and what ours shows there (a required field, outside the factor cap). | brief, architect Pictures and step 3, standing check | 3, 4 |
| P9 | X post cards. A post on X shown as itself is drawn in code as an X post card from X's own embed: its exact words, name, handle, check mark when it has one, date and real profile picture, light or dark to suit the frame. No model retypes its words. When X won't return the post, the plain quote card stays. | new maker + capability note, architect Pictures | 2 |
| P10 | Critters are their own characters. They act as themselves, never as the viewer, a real person, or a real product or AI. A critter is always drawn inside a scene from its world (the kit's rooms and exteriors, lit and grounded), never cut out onto another background; a material taken from a look keeps that look's "never". Code rejects a critter row that names no body. | critter scenes look note, architect (G39's wording, the looks rule), new critter-scene maker, charter validation | 3, 7 |
| P11 | One format per job. Slides that do the same job share one format: the one the original gives that job. | architect step 3, standing check | 6 |
| P12 | Hand it over, don't act it out. When what pulls the viewer into the original is something they do or get themselves (their own result, a thing to try), ours hands them the means instead of showing someone else do it. Post 7's card is retired. | critic, brief | 7 (my reading) |

### Questions (2026-12-07)

1. P7: every post gets a study (news: its report), and the caption always opens with what it found? Or only posts that make a claim about people or AI? Recommended: every post, opening the caption; a post with nothing on point ships flagged.
2. Post 7: is "acted out instead of handed over" why it doesn't land? Retire the card and adopt P12? Recommended: yes to both.
3. The test after the build and audit: posts 1 to 6 and 8 from fresh briefs plus three new held-out posts, about $14 under a new $16 cap. Recommended: yes.

### Answers (2026-12-07)

- P7: "Saying the brief MUST find one real study is too much. P7 needs to discern WHEN the brief needs to find a real study." Question 1: "Not every post. Only posts where WE claim something."
- P8: "Yes, this works, UNLESS the brief STRONGLY feels that the critter situation would actually be stronger."
- P12: "I think your diagnosis is correct, I think your P12 proposed fix is not nuanced enough." Question 2: "'Acted out instead of handed over' is a better way of looking at it yeah".
- "The rest of the proposed fixes work." Question 3: "Yes". The audit instruction repeats G43.

### Decisions (2026-12-07)

| # | Decision | Home |
|---|---|---|
| G48 | P7, narrowed: a study only where **we** claim something. Our post claims something when its point is something we assert as true about how people or AI behave (what works, what helps, what happens), rather than something we report, show or joke about. A claim of ours is backed by one real study that shows it: the brief names the claim and the fact that proves it, code checks that the proof's link is one the brief's research actually returned, and the caption opens with what the study found, put as the viewer's own stake. When no study backs the claim, the brief narrows the point to what the evidence shows or says it does not stand. | brief + its validation, charter (copied), caption |
| G49 | P8, with Lucas's exception: the thing a post is about appears on it whenever it can be pictured. The brief names what meets the eye first on the original's cover and what meets it on ours: a real picture for a real one, unless the brief judges that a scene with our characters would clearly land harder, and says why. | brief (cover, copied to the charter), architect Pictures and step 3, standing check |
| G50 | P9: X post cards, drawn in code from X's own embed (exact words, name, handle, check mark, date, real profile picture). The plain quote card stays only when X returns nothing. | new maker + capability note, architect Pictures, page screenshots note |
| G51 | P10: critters act only as themselves, never as the viewer, a real person, or a real product or AI; every critter is drawn inside a scene of its world by the kit's set builder, and critters sharing a frame share one scene. A material taken from a look keeps that look's "never". Code rejects a critter row that names no body. Amends G39's "played by our characters" to "acted by our characters as themselves". | critter scenes look note, MADE_UP_SCENES, architect, critters.ts, charter validation |
| G52 | P11: slides that do the same job share one format, the one the original gives that job. | architect step 3, standing check |
| G53 | P12, made nuanced ("acted out instead of handed over"). Work out where the original's pull lives. When it is something the viewer gets or does themselves (their own result, a thing to try), ours hands it over in full, so they can get it themselves. A real result may be shown beside it as an example, and our characters may act it out in their own scene, trying it and reacting as themselves; neither takes the hand-over's place. When the pull can't be handed over, the idea doesn't carry it. P12 comes from post 7's diagnosis, which Lucas accepted, so G41 does not keep it out. Post 7's card stays out of test sets. | brainstorm, critic, brief (one shared section) |
| G54 | The test: review 3's posts 1 to 6 and 8 from fresh briefs plus three new held-out posts, under a new $16 cap, after the build and the audit (G43). | run |

### Build notes (2026-12-07)

- G46–G53 are built. The brief gains a claim step, a cover step and three fields (`our_claim`, `proof`, `cover`). Code checks that the proof is one of the brief's facts and that its link came back from a web search in that call.
- The charter copies the claim, the study behind it and the cover. `facts.keep` can't drop the study. A critter row must name each critter's body.
- New makers: X post cards (`x-cards.ts`, with a capability note) and critter scenes (`critters.ts`, the kit's set builder).
- Wording: the fixed rules say "our critters" where G39 and G51 say "our characters"; same meaning.
- The third new held-out card is Haiku's rank 16. Ranks 14 and 15 are the other two; rank 16 was not picked.

### Audit of the build by the three cardinal rules (2026-12-07)

Fixed myself (minor):

- **X post cards could not be named.** They were missing from the architect's tool list. Added, with a test.
- **The critic lacked the hand-over rule.** G53 names the critic as a home. One shared text now feeds both the factors section and the critic's ranking: an idea that carries such a pull without handing it over ranks below the rest.
- **The brief's cover step now uses G49's own words:** "a real picture for a real one", which means our subject, or another real thing in the same role.
  - The hook step no longer fixes "what the viewer meets first", which belongs to the cover.
  - The cover may change the idea's other choices.
- **P8 now outranks "bare where it is bare"** in the architect's step 3. P8 says our subject is pictured even when the original doesn't show its own.
- **Facts may be put in plainer words that add nothing.** This applies to the writer, the caption and the standing check. It lets the caption's first line give a study's finding as the viewer's stake (G37).
  - Who ran the study and when go in a later line.
  - The claim check asks for both.
- **The picture check now reads:** our subject is pictured somewhere on the post, and the cover shows what the charter says.
- **Posts with no inspiring post skip the comparison checks.** These are "nothing else the inspiring post lacks" and "same-job slides take the inspiring slide's layout and type".
- **The reviewer now sees the Assets section,** so it can judge "ok to show".
- **X cards and screenshots now show only what a fact gives.** The brief records any real post or page we show as a fact, with its link and words. The X card's fallback quotes that fact.
- **Generated pictures:** "Ideas and scenes are generated" now reads "Ideas and symbolic pictures are generated", because critter scenes come from the kit.
- **Notes and craft lines corrected:**
  - The world kit's capability note now says it draws only critter scenes in Wild Card.
  - Three craft lines no longer read as "a card is the last resort" (X cards), "no colour outside our palette" (photos) or "every picture shows the post's own subject" (stand-ins).
  - The frame kit no longer treats critters as cut-outs.
  - The critter card's example uses placeholders only.
- **Smaller fixes:**
  - The proof-link error now names the other ways out.
  - The label "Its proof" is now "The study behind it".

Left as is:

- **The element cap (12 per frame) against hook parts:** no real hook comes close.
- **The second brief's searches:** it gets only the searches left. When it can't cite a study, it narrows the point or doesn't stand.
- **"Claim" has two meanings:** the post's claim, and a fact's claim text. Kept.

For Lucas (major): a critter as the "me" of a reaction meme; whether a tip to try counts as a claim; panels with one scene each.

### Lucas's answers to the audit questions (2026-12-07, verbatim)

> 1. no
> 2. correct, go with your rec. And remember, if there isn't an apt study then it doesn't need to be forced. It's just good to look for a study whenever it would be the right fit.
> 3. correct, go with your rec

| # | Decision | Where it lives |
|---|---|---|
| G55 | A critter is never the "me" of a post, even when the line is its own reaction. I read his "no" as "only themselves": a critter plays only itself, never the viewer, the "me" of a post, a real person, a real product, or any AI, named or not. | critter card, critter scenes look note |
| G56 | A thing the viewer can try and check for themselves is not a claim, as long as the post promises no more than trying it shows. When the post does claim something, the brief looks for a study that fits. When none fits, it doesn't force one: the claim goes without a study and says only what the facts confirm, and a missing study no longer sinks the brief. This amends G48's "a claim needs one real study". | brief steps 3, 7 and 10, the brief's fields, brief validation, architect, caption |
| G57 | Each panel of a split frame is its own picture with its own critter scene, and critters in the same panel share it. This amends G51's "critters sharing a frame share one scene". | architect Pictures, critter card, frame kit, frame kit note |

## 15. Round 4 run (2026-12-07, G54)

- **Spend:** $12.79 of the $16 cap. Held-out cards $0.19, briefs $5.82, charters $3.72, posts $3.06.
- **What ran:** 10 posts. Seven rerun review 3's posts 1–6 and 8; three are held out.
- **Review page:** `.wild-card/labs/posts-2026-12-07-r4/Wild Card round 4 2026-12-07.html`. Local only.
- **Studies:** four posts claim something, and each found a fitting study (page posts 2, 4, 7 and 8). The other six claim nothing.
- **Flags:** four posts shipped with flags.
  - Post 1 (6 flags): the X card cut Karpathy's long post off where X's embed cuts it, and no verified photo of him was found.
  - Post 3 (9 flags, after a fix pass): a screenshot of an article misquotes Musk, and text sits over faces.
  - Posts 5 and 9 (1 flag each): a picture stood in for one that wasn't found.
- **What the round didn't test:**
  - No charter used a critter scene, so G51, G55 and G57 got no test.
  - Four posts carry no pictures at all (page posts 2, 7, 8 and 10).
- **Warning:** the overlap check couldn't read the Explainer Reels or AI Drama titles, because their local database wasn't running.

## 16. Round 4 review: back to round 3's wording (2026-12-07)

Lucas found round 4 worse across the board in what gets said and how it's said. He asked to move back to round 3's system and keep the tool upgrades. His review is verbatim in the appendix.

### What the record shows

- Round 3 was not overfit. Its held-out cards (Musk, Wrapped, Meta) did worse in round 4.
- Four audit fixes labelled minor steered taste:
  - The critic ranked an idea lower when it didn't hand the viewer something to use. Six of ten winners were picked as reusable checklists, and four posts drifted to "check your AI".
  - The cover rule was narrowed to originals that show a picture, so originals with only words got covers with only words.
  - The study's who and when moved out of the caption's first line.
  - Real pages counted as facts. That led to article screenshots, and one misquoted Musk.
- The lesson is saved to memory: anything that adds a criterion to a choosing step, or changes what is said, pictured or put first, is MAJOR and goes to Lucas.

### Lucas's answers (2026-12-07, verbatim)

> 1. yes
> 2. sure
> 3. Yes
> One thing though: We need to leverage the review notes on these posts for what they're worth. Where and how can we do that?

### Decisions (2026-12-07)

| # | Decision | Where it lives |
|---|---|---|
| G58 | Round 3's wording returns for the brainstorm, the critic, the brief, the writer and the caption. G53's hand-over rule leaves the factors, the critic and the brainstorm. Facts are stated exactly as the fact gives them again, and generated pictures are "ideas and scenes" again. Kept from round 4: X post cards (G50), the critter rules (G51, G55, G57), slides doing the same job share a layout (G52), the subject pictured (P8), and the claim and study plumbing (G48, G56). One line is added to the study step: a study fits only when it backs the point as it stands, and the point never changes to fit one. | ideator prompts, generator prompts, maker prompts |
| G59 | Every cover shows a real picture of what our post is about, even when the original's cover is only words. For a company's news, that is a known person from the company beside its logo. A critter scene takes its place only when it clearly lands harder or nothing real can picture the subject. From round 4's posts 4 and 6. | brief step 5 and its cover field (architect step 3 and the picture check follow the brief) |
| G60 | A news article is never shown. What someone said is shown only as their own X post, drawn as an X post card, and only a post that one of the facts gives. A fact about what someone said on X has that post as its source, with its words. Other real pages can still be screenshots. From round 4's post 3. | brief step 1, architect Pictures |
| G61 | Review 3's post-7 lesson, narrowed: when the original gives the viewer something to use themselves, ours gives its own on the post in full, and a scene acting it out never takes its place. Only the brief has it; idea picking never sees it. | brief step 8 |
| G62 | When the charter names a study behind our claim, the caption's first words name the study and what it found. This replaces G56's "a later line says who ran the study". From round 4's post 8. | caption, claim check |
| G63 | The test (round 5): round 4's posts 1, 3, 4, 6, 8, 9 and 10 from fresh briefs, plus three new held-out posts (Haiku main-lane ranks 17–19 of full-1204), under a $15 cap. | `.wild-card/labs/round5-2026-12-07.log` |
| G64 | After Lucas reviews round 5: build the review ledger (the review page saves verdict, note, post, card, round, system version) and the critic taste test. The ledger starts filled with all five rounds' reviews, rounds 1–4 from the verbatim appendices and their lab folders, round 5 from his review. | review page, ledger file, taste-test script |

Build note: the check "nothing else the inspiring post lacks" left "else" unexplained once it moved to its own list. It now reads "besides the pictures the checks above ask for".

### Using the review notes (approved 2026-12-07: "yes, after review. And please fill it with all 5 of the first 5 roujnds")

- **Checkable notes** become one rule plus a reviewer check. G59–G62 do this for round 4's notes.
- **Taste verdicts** become a taste test for the critic: replay saved ideas from cards he reviewed in two rounds, and see whether the critic picks the ones he liked. It costs cents.
- **A review ledger** that the review page saves on its own: verdict, note, post, card, round and system version.
- **Not used:** notes or past posts as examples in prompts, or a new rule for every note.

### Contradiction check before round 5 (2026-12-07)

A fresh read-only reviewer read all eight system prompts and the reviewer's checks, as the models see them, and reported 17 items. Each was checked against the prompts and against round 3.

**Fixed** (conflicts from rounds 4 and 5, or clarity fixes that change no choice or taste):

- G59 left no room for a cover whose pull is a recognized image, such as a meme. Our cover always shows a picture. Where theirs rests on a recognized image, ours shows one too; otherwise it shows the real thing.
- "A real person appears wherever the inspiring post's standard allows" now adds "or the brief's cover names one", so the company-news person can appear.
- The screenshot tool's card offers headlines as proof. The Pictures line now says a screenshot never shows a news article or a post of what someone said (G60).
- Round 4's "a look's never still holds for anything taken from it" made every post that used a Helios font follow Helios's nevers (no paper, no exclamation marks). It now binds only what is taken from that look, which keeps the critter rules.
- "From that look we take only its colors" now reads "its colors are all a post must take from that look", because the materials card offers its fonts too.
- Same-job slides share the inspiring post's layout and type "set in our fonts", in architect step 3 and the reviewer's check.
- The check "nothing the inspiring post lacks" also allows a series' durable assets the charter names.
- Reviewer fix orders: the writer changes the words but not the hook, and the composer works within the charter's direction. A failure no step can change ships flagged.
- Craft check W4: "no two lines share a shape" now ends "unless a working factor gives them one". Lists and meme text formats share a shape on purpose (G52).
- Craft check C1: our accent marks the eye's landing place "when the post has one", matching "where it has none, ours adds none".
- Frame kit: only critter scenes and drawings are mirrored, never a photo or a cut-out of something real. Body text in .hp-body on a dark ground gets weight 400, the kit's own rule.

**Not a conflict:** the writer states facts "exactly as the fact gives it" and writes "in the viewer's own terms". The brief already writes each fact in the viewer's terms.

**Left as round 3 had them, for Lucas** (changing them would change choice or taste):

1. The quiz look says "The green critter plays the AI"; G55 says a critter never plays any AI. This only matters for a post about the quiz series.
2. The idea stage sees all 22 hub tools, while the architect makes with 12, so an idea built on a tool Wild Card can't use can win.
3. The writer keeps a register borrowed from the inspiring post, while our voice is "trustworthy first", so hype could ride in on a borrowed voice.
4. Topic nights: "a card's trick is used where one fits" against "an idea starts from a card's trick".
5. The looks card calls the Helios design system "(the default)"; architect step 2 says "no look is the default".
6. The critter look names "critter D, the one character every scene uses" and head pieces; the Wild Card critter card has neither.
7. The caption voice says "never ask for likes, tags, shares or comments for their own sake", while a relatable post's call to action can be a share or a tag.
8. The brief doesn't see the rules card, though it rewrites the hook and picks the cover.
9. The quiz look says "No photos", against the cover's real picture. This only matters for a post in the quiz look.

## 17. Round 5 run (2026-12-07, G63)

- **Spend:** $11.97 of the $15 cap. Held-out cards $0.17, briefs $5.30, charters $3.71, posts $2.79.
- **What ran:** 8 posts. Six rerun round 4's posts 1, 3, 4, 6, 8 and 10; two are held out (page posts 1 and 5).
- **Not made:**
  - Wrapped (round 4's post 9): the architect's charter failed its own length check three times (one element's description ran to 72 words).
  - Held-out ig:DgfReysiGX0: the critic cut all four ideas as overlap with Morning Download's and Carousels' encryption story, as it should.
- **Review page:** `.wild-card/labs/posts-2026-12-07-r5/Wild Card round 5 2026-12-07.html`. Local only.
- **Studies:** two posts claim something, and both found a study (page posts 4 and 7).
- **Flags:**
  - Three posts fail the picture check, which wants what the post is about pictured and the cover showing what the charter names first (page posts 6, 7, 8).
  - Post 2: the Karpathy cut-out is soft, and the "code" badge doesn't read.
  - Post 3: no photo was found for LeCun or Riemann.
  - Post 1: the orange covers the whole toaster instead of only its light.
- **Warning:** the overlap check again couldn't read the Explainer Reels or AI Drama titles (the local database isn't running), same as round 4.

## 18. Round 6: six held-out posts from a fresh 12-08 run (2026-12-08, G65)

Lucas on round 5: "This set was GREAT." He asked for six more held-out posts on the same system, from a fresh trend run for 12-08, the top 6 posts with no repeats, on one page with round 5's.

- **Trend run full-1208:** a live pull (767 new candidates; Meta's 150-call limit was reached, so ScrapeCreators filled the rest, 119 credits), and Haiku judged 50 posts for $0.07. 37 passed the gates. Ranks 1–6 were all unused. It ran on a copy of the card store, so the real pool is unchanged.
- **Spend:** $10.48 in all. Trend $0.07, cards $0.57, briefs $3.18, charters $3.57, posts $3.09.
- **Throughput:** cards, charters and posts ran 6 at a time. The charter and post labs reserve their per-item estimate before starting one, and stop every worker once one can't reserve. So the 6-wide run made 5 charters and 1 post; a catch-up made the rest. That reserve rule needs fixing before wide runs.
- **Review page:** `.wild-card/labs/posts-2026-12-08-all/Wild Card rounds 5 and 6 2026-12-08.html` holds all 14 posts (round 5's 8, then today's 6). Local only.
- **Flags on today's posts:** "63 chats" 0; "Brief your AI" 1 (same-job slides differ); "chatbot sites" 1 (legibility); "trusting AI went wrong" 2; "technical enough" 6; "600 million fake people" 7 (factors not carried, an X card's numbers against the facts).

## 19. Round 7: five more held-out posts (2026-12-08, G66)

Lucas: "Run 5 more held out posts and add them to those same lab results."

- **Picks:** Haiku ranks 7–11 of the same 12-08 trend run (full-1208), all unused. No new trend pull.
- **Spend:** $6.79. Cards $0.36, briefs $2.74, charters $2.12, posts $1.57. That includes a $0.88 catch-up: the post lab's spend reservation held back the fifth post again, so it ran alone.
- **Throughput:** cards, briefs and charters ran 5 at a time, and posts ran 4 at a time. Caps were sized so each lab could reserve its items, yet the post lab still stopped one short. The reservation rule is still open.
- **Posts and flags:**
  - "AI trimmed my to-do list to the one task I avoid": 1 frame, 0 flags.
  - "Meta's Muse AI can list who doesn't follow you back": 1 frame, 0 flags. Its charter changed a fact.
  - "Chatbot vs AI agent: same request, different job": 1 frame, 0 flags.
  - "The name 'artificial intelligence' began in a small 1955 funding request": 1 frame, 3 flags.
  - "Harsh lessons about trusting AI answers, plus 4 levels of checking": 8 frames, 14 flags.
- **Review page:** `.wild-card/labs/posts-2026-12-08-all/Wild Card rounds 5 to 7 2026-12-08.html` holds all 19 posts in one self-contained file (17.4 MB), safe to send. Posts 9–19 are 12-08's, tagged by Haiku rank. Local only.

## 20. Round 8: today's run, best 5 (2026-12-10, G67)

Lucas: "Please run a wild card agent run for today's date and make the best 5 into posts. Serve me them here in caht." Then: "You should output the final posts in a review lab that is a fully self contained, embedded HTML file that is MOBILE FRIENDLY."

- **Trend run full-1210:** a live pull on a copy of the card store (121 SC credits, 150 Meta calls); Haiku judged 50 posts for $0.07; 37 passed the gates. Picks: Haiku ranks 1, 3, 4, 5, 6 (rank 2 was already used).
- **Made (3):** rank 3 "Six fill-in-the-blank chatbot prompts for thinking and deciding" (8 frames, 0 flags); rank 4 "After a year of AI, our prompts just got more polite" (1 frame, 0 flags); rank 6 "Only 2.9% of Americans pay for AI: should you?" (5 frames, 2 flags: a chart glow off its corner, and a company name on a bar the charter itself asked for).
- **Not made (2):** rank 1 "Meta is testing IRL, an app for local events" and rank 5 "Seven ask-me-first prompts for everyday life admin". The architect failed its own length check three times, twice over (limit lines over 25 words; 23 reading-order lines against 6). Same failure as round 4's Wrapped. Retried once, then stopped.
- **Spend:** $9.92. Trend $0.07, cards $0.53, briefs $2.84, charters $3.53 + $1.65 retry, posts $1.30.
- **Review page:** a new mobile-first, self-contained page built from post.json + frames (swipe carousels, fold-out flags, source post, idea and sources; dark mode; offline-checked): `.wild-card/labs/posts-2026-12-10/Wild Card 2026-12-10 (mobile).html`. Local only (Instagram media).
- **Open:** the architect's length check has now blocked three posts (Wrapped and these two). A fix (raise or soften the limits, or let it trim instead of fail) is Lucas's call.

## Appendix: Lucas's words (2026-12-05, verbatim)

Okay, now I want to work on the post generator. The post generator as a whole is basically an
engine that builds content engines, right? When it sees a post and it understands, "Okay, we have
this brief, and we have this sample post that we're going to use in a certain way, and we're only
going to take certain parts of it," this is now the end goal that I want. Now the post generator's
job is to build the governance layer around building that post. That includes:

* building the right checks to say, "Okay, this is right, and this is wrong"
* building the right limits
* steering the visual and communicative direction of it
* problem-solving for how it's going to get each and every asset that the post requires based on
  all the tools that it has at its disposal
* making sure that everything comes together cohesively and that it's landing the way that it's
  supposed to in terms of its hook, its message, the way that it's delivering value, and that it's
  using the trick of the post in the right way

What we're doing here is we're building the system that builds the system, and each of these
systems will only be used once, really, to build that one post. The key of the post generator is
that the system that it builds for any given post is using great core high-altitude logic and also
is kind of doing retrieval of either design direction or asset pulling or meme generation, etc.,
with our content pillars and the Helios design system, and all the tools, infrastructure, and design
direction that lives around these things. One thing that we really need to be doing is we need to
be anticipating and combating deficiencies through lower-altitude understanding. This is extremely
important because, as we've built all these content pillars, in the past, the one thing that always
happens is that they naturally have weaknesses. Then we have to go into the content pillars and
engineer them so that we can combat their deficiencies through lower-altitude understanding that is
in specific places. Some examples of this include:

* writing style being unclear or unnatural
* visual design being too noisy
* and more

Our post generator needs to understand that everything it shows or says serves a purpose. That is
an example of a high-level instruction that is so high that it can actually give birth to still
high-level instructions that a system for a certain post can have. "Everything serves a purpose" is
a good high-level instruction. Now, when a post generator has built the governance around a certain
post to ensure that the post is going to come out right, it needs to understand so many things:

* Negative space: how to use it correctly and how to use it in the context of the post that we're
  making.
* Colors: how to use them for Helios.
* What the durable primary assets are that it's going to be using for a post, and how it uses them.
* Text: how to use it, which fonts to use, how large to make text, and how present to make text.

Another thing that can help is an essential writing node and understanding what writing is
important in which contexts for different posts. The key to making the system work is combining
extremely high-altitude instruction that gives birth to lower-altitude instructions on a per-post
basis, and then additionally, targeted retrieval of taste, inspiration, assets, and infrastructure
in a nuanced way (that understands how to combine the decisions that we've already made for Helios
with the freedom that it has on a per-post basis, based on what it's being inspired by).

## Appendix: Lucas's post review (2026-12-06, verbatim)

("Revoto" is Roboto; "warning download" is Morning Download.)

1. Three AI switches (Partly): Okay, so this post doesn't work because we didn't follow the original post in the right way. Notice how the original post really attracts attention. Because of the way that it's that white background with that hand-drawn big letter feel. The way that the words are positioned is the hook. And in the following slides, the paper background really contributes a lot to the feel of the post. It's one of the reasons why the post works. And so even though we obviously wanted to remake it in our own style, we have a hand-drawn ish font at our disposal that we use across several content types. And we have grid-like or paper-like assets for backgrounds that we can use. This should have been done with our hand-drawn font and it should have been done with the white grid background that we use for the last few days and warning download. Also, notice how it added a second hook into that first slide. That first slide should have just been, "What if AI came with an off switch?" We don't need to retool the hook here. You lost the effect of the hook by trying to change it.

2. Homework vs coach (Partly): This one is good. One thing that I think could have been explored is moving the whole math students thing to the caption. One of the reasons why that original post works is because of its stark, minimalistic design. And so by adding that copy text at the bottom of the post and the Helios logo... It's just too much visually going on and now the message is lost. The model here should have defined what it was about the original post that made it work. And included the minimalistic design in it.

3. Six money prompts (Wrong): Okay, so one of the main reasons why this one works is because of the Cover slide. I'm going to take a look at the original post. It uses that photo of Dario Amodei in order to bring the user in, And the title text sits at the bottom of the screen. That image that is on the first slide is part of the reason why the post works. And it's not just the fact that Dario Amodei is. It's also the fact that this 3D Claude icon is shown. Our system should have identified that as a key part of the post, and then should have worked to find a photo of Amodei and use the image generation model that we have an API for it to then create a good cover image that follows the cover image that other post did thematically. And then it should have composited our text on the cover image, learning from something like last few days to see what it's supposed to look like in terms of how big the words are supposed to be in our covers that are like that.

4. Seven things to keep out of a chatbot (Wrong): This should have been a single graphic with the seven rules listed in a list, and it should have mimicked the design of the original one but in our brand.

5. Felt faster, measured slower (Wrong): This post is very far off from the original post that worked well. So notice how the original post just says, "Don't use Working Smart as an excuse to not work hard. Do both." But then our wildcard post makes an incomplete point and then leans on an academic research publication to drive home its point. Even worse, it now also included information in the bottom of the slide that was not necessary. Again, this system failed to identify the factors that made this original post work and fails to replicate them.

6. Made-up roast chat (Partly): This system correctly brought the critters in to make a humorous point. But this should have been done as a comic book strip. Additionally, notice how the cover image with the hand over the face was part of the right part of why the original post worked. It would have been good to bring in that same type of image of that same guy. And yes, you're right, the critter poses not being correct yet are brutal. But this should have been done as a comic strip where the critter is using AI, not the critter is talking to another critter, because when you try to seem genuine in a disingenuous format or you try to play it off as a person in a disingenuous format, then it seems fake, but if you lean into the critter being dumb, then it's just a joke. It's a comment.

7. Countries most optimistic (Wrong): Again, this post failed to identify why the hook worked. The hook worked mainly because of the image that was behind it. Notice how the large single image and the large stark text overlay brings the viewer in. What the wildcard system did here was an eyebrow, main text, and three pills. Not the way to pull a viewer in. The viewer wants to be looking at one thing. Our everything serves a purpose rule was violated here. It also included an arrow in the bottom right. It failed to identify the elements that made the hook work. In the original post, it failed to transmit them to the final product. In this post, the later slides also used one large image and stark text to drive home their point. Any of these images could have been generated similarly by us. At a high level of conceptual altitude. So not images of prisoners, but images of the country itself could have been generated. Additionally, our photo finder is equipped with more than enough tools to find relevant licensed photos of the countries that were described in this post. This wildcard post should have used either the photo finder or the AI image generation key to generate backgrounds for it. Additionally, notice how each slide is given unnecessary design assets. So the pill with the abbreviated name of the country is unnecessary. The subtitle under each statistic is unnecessary. And the thin line with the orange dot on it is also unnecessary.

8. Pushed to have an agent (Partly): One of the reasons why this original post worked as a joke is because it used the classic white background with simple black text format on top of it, which makes it seem like a person's original thought. If we were to do this, it would have been done with a white background without grid lines on it and our Revoto font. Instead, the wild card system turned it corporate. If I were to have pictured an ideal version of this with the system, it may be a comic strip with the critters. Taking this same joke and having one critter say it to another critter and then using the caption below to leave commentary on the different paces of AI learning and maybe drive it home with some statistics. I don't want to enforce this type of post as exam pollution, but if we could use high altitude instructions to arrive at outputs like this, that would be amazing.

## Appendix: Lucas's post review 2 (2026-12-07, verbatim)

1. The ChatGPT switch that keeps your chats out of training (inspired by @canva) · Right · "The caption here was supposed to carry the load and it didn't do a good job. It could have opened with something like, "Hate the idea of chat gpt training on your data?"."
2. Write it yourself and you can quote it (inspired by @visualizevalue) · Right · "I think this one could have been made stronger. It could have been what I write myself, I know, what AI writes for me, I don't. I can quote, and I can't quote, we're kind of... Specific alterations of the message that were kind of overfitting the actual case that it's making in the staff, or I guess more accurately, the academic research. The message on screen in the post should have been geared towards the viewer and what they would understand most, or what they would engage with the most, and then the underlying point can be communicated clearly in the caption."
3. Swap "act as" for context, goal and output (inspired by @chatgptips) · Partly · "The message of a post is great. What really sucks is the cover image. Dario Amodei should be used as the cover the same way that he was used to. In the inspired by post, and if it wasn't Dario Amodei, then there should have been another image that acted as the background image. For the cover post, it's one of the things that made that first post work, and our post should have carried it through and used a scroll stopping image alongside the title."
4. Six things to keep out of a chatbot (inspired by @learnatrix) · Right · "The engine was right here. This is a fine post. It's just worth noting that we probably wouldn't post this because this isn't the type of thing where we want to be pushing out."
5. Keeping up with AI only counts if you use it (inspired by @sun.yi) · Right · "The actual message that was conveyed wasn't particularly strong. But I don't really have any notes on the design of this one. And I know that not being strong is not particularly specific. It's a piece of critique that can be built upon, so, sorry."
6. A made-up AI roast that teaches you to manage chat memory (inspired by @uncover.ai) · Wrong · "This post was subpar for many reasons."
7. Countries with the biggest share of people using AI (inspired by @jarpmedia) · Right · (no note)
8. Quoted guilt-trip about learning AI, answered with a tab joke (inspired by @mytherapistsays) · Partly · "Jokes have to be directed at a lower level of altitude conceptually. The instruction needs to be a little more clear on why joke works, because here the joke isn't funny. And yet, if we had picked a joke that used humor that was more exactified to the joke, then the joke may have still landed while still changing from the original posts topic to an AI topic that is relevant."

## Appendix: Lucas's post review 3 (2026-12-07, verbatim)

On the last lab: "Can we try drawing x quote cards styled as X posts?"

1. Draft first, then AI: what you write yourself sticks (inspired by @visualizevalue) · Right · "this is great, except the caption should've led with the study."
2. Musk says superintelligence is here, LeCun points to cars (inspired by @theaifield) · Right · "this is great, I want to see x posts drawn as x post cards instead of generic quotes. Preserve profile pics when possible through screenshotting."
3. Prompting without "act as an expert": 5 rewritten prompts (inspired by @chatgptips) · Partly · "This is good except for the cover. The cover should've used a real image. And if it's going to fall back to a critter, fine, but the critter should be drawn in a real scene like when it's in a scene in the explainer videos. Not just smacked onto a background. Moreover, the critter's black arms disappear against the black background. Not good."
4. Meta's $299 Muse Charm gadget goes on sale (inspired by @therundownai) · Partly · "This is good, except it retooled the post around a product so the PRODUCT should be shown on screen (either replacing the logo or replacing zuckerberg or just adding it alongside both of them)."
5. Use AI and still learn the skill yourself (inspired by @sun.yi) · Partly · "This is GREAT, except it needs to be proved by a study in the caption. If not, this reads too much like an opinion piece."
6. Your AI chatbot's Wrapped, as a joke carousel (inspired by @mytherapistsays) · Right · "These memes are great overall. The humor fix worked! One thing I will say is that the "LONGEST CHAT THIS YEAR?" slide should've stuck with the meme text format (like the "Everyone's posting their chatbot recap with "so accurate"...")"
7. An AI rates your intelligence from your chats, then roasts you (inspired by @uncover.ai) · Wrong · "This post is just poor in general because of how it's framed. It doesn't make sense to the viewer. The critter's shouldn't stand in as a real person. They are their own people. In general this is a dud, I don't see a path to using this post in a good way and yet I'm having a hard time specifying why."
8. The guilt of not trying every new AI tool (inspired by @mytherapistsays) · Right · "Would be cool if there was an academic study in the caption talking about the tendency poeple have to do this."

Next steps, verbatim: "Please evaluate the current state of the system and identify the full gap between how the posts are currently coming out and how I want them to be coming out. This last round of iterations was a HUGE step up! A lot of these posts were STRONG! And overall they all took a step up. Lets iterate on the system again to make everything better." The audit instruction is the same as review 2's (G43).

## Appendix: Lucas's post review 4 (2026-12-07, verbatim)

> These posts are way worse across the board. I almost want to just move back towards the system we had in the PREVIOUS lab instead of this one. 
>
> Some tool/infrastructure upgrades were good. For example, the x cards should stay as real x cards. What was really poor with this round was the overall taste of the posts. Decisions made about what is said and how it's said were WAY WORSE across the board. Unless the last system is erroneously fitted to the last lab, then that system was definitely better across the board. 
>
> My lab reviews for this round are below:

Post lab posts-2026-12-07-r4

1. The original X post that named "vibe coding" (lab-2026-12-07-ig:DgR8gKkCAdq-idea-2, inspired by @theaifield)
Verdict: Partly
Note: The cover copy wasn't written well here. It's not clear enough to the viewer. Most likely, there's contradicting or overlapping instructions in our prompts that are leading to weird, suboptimal outputs. Make sure there aren't instructions that are pulling our models in different ways. CONTRADICTING INSTRUCTIONS ARE POISON for our outputs. The cover here should've read something like "THIS POST ON X COINED THE TERM "VIBE CODING" IN 2025". 

2. What you write with AI sticks, what you copy fades (lab-2026-12-07-ig:DgS3EuxR1ze-idea-1, inspired by @visualizevalue)
Verdict: Right
Note: 

3. Three questions to ask before sharing Musk's superintelligence claim (lab-2026-12-07-ig:DgV0mTkoZDR-idea-4, inspired by @theaifield)
Verdict: Partly
Note: Cover is good, but we SHOULD NOT be screenshotting news articles and using them as proof. Leave that to x posts. This post was much weaker than the last one about this subject. If you look at the last lab you'll see.

4. Five follow-up prompts to check any AI answer (lab-2026-12-07-ig:DgXuiikkXCy-idea-3, inspired by @chatgptips)
Verdict: Partly
Note: WHERE IS THE IMAGE ON THE COVER!?

5. Amazon releases Ergo, a free-to-download coding AI at $1 (lab-2026-12-07-ig:DganjyixpXW-idea-1, inspired by @therundownai)
Verdict: Right
Note: 

6. Amazon's Ergo tops the coding tests Amazon made itself (lab-2026-12-07-ig:Dgb9n2NER7R-idea-4, inspired by @learnaifaster)
Verdict: Right
Note: Would've been good to have a person on the cover with the logo.

7. Checking AI before you share helps everyone downstream (lab-2026-12-07-ig:DgbEmZuSj2c-idea-3, inspired by @blackcollegeexpo)
Verdict: Right
Note: this is fine. Bad post in general, but this is fine as a system output. 

8. Use AI and check its work: you have to do both (lab-2026-12-07-ig:DgcnnzumJ-k-idea-4, inspired by @sun.yi)
Verdict: Right
Note: caption should've led with the study here. People only see the first few words of the caption before clicking into it. So when the post's payoff is the study, the first words of the caption should name the study.

9. What Spotify Wrapped 2026 actually counted to describe you (lab-2026-12-07-ig:DgdbtrmFT-8-idea-3, inspired by @mytherapistsays)
Verdict: Partly
Note: ALL of these jokes sucked AND it literally stayed on spotify stuff. It should've leaned on AI wrapped instead, like last time. Also way more slides were empty, they should've used images.

10. Getting guilt-tripped because ChatGPT replies faster than you (lab-2026-12-07-ig:DggC3HBJ4eG-idea-1, inspired by @mytherapistsays)
Verdict: Partly
Note: Format is good, the content (joke) sucks.
