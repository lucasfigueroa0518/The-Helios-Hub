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
4. Run on the 8 briefs Lucas graded "Used right" in the v2 inspiration lab (ig:DgS3EuxR1ze,
   DgcnnzumJ-k, DgXyxmlOxDf, Dgdf0kJEx2m, DggC3HBJ4eG, Df7Fiw4kUH0, DgXuiikkXCy, DgfPYQ1DAmS).
   Those briefs predate G5, so their ideas are prose. He grades the charters.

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
