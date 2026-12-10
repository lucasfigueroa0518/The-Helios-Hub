# Usability judge (step 4: top 50 → the 15)

*Drafted 2026-12-04, v2 the same day. Replaces the "Can we make it?" form
(`feasibility-filter.md` step 4): feasibility is now one part of asking whether a post is
usable (rows 28–33). Model: Jev, tested against Haiku on Lucas's own labels before we commit
(row 27).*

## The principle (Lucas, 2026-12-04)

**Anything that needs meaning goes to a model. Code only measures and enforces rules that are
truly yes-or-no.** Code never interprets: no category matching standing in for judgement, no
word matching standing in for "same subject", no hard cut on a fuzzy score.

- Code: numbers (score, × usual, followers), dates and the 7-day rule, collab and audio flags,
  the 3-per-page cap, and enforcing the hard gates once Jev has judged them.
- Jev: every judgement that needs understanding, including whether we can make it.

## Layers: who knows what

Jev doesn't need to know everything; the system does. Each layer gets what it needs.

| Layer | Who | Knows | Does |
|---|---|---|---|
| 1. Facts | Code | The post's numbers and metadata, the page | Writes a fact sheet per post |
| 2. Judge | Jev | The post, its fact sheet, the "what we want" card, the capability card | Judges what carried it, whether we can take it, whether we can make it, and how useful it is overall |
| 3. Rank | Code | Jev's answers, the hard gates | Applies the gates, ranks on Jev's judgements, picks the 15 |
| 4. Later | Writing model, ideator | Full strategy, taste bank, pillars, analytics | Interpret cards; pillar overlap; the real fact-check on the one post we make |

**Fact sheet (code, free).** The world beyond the post that our data already holds: the
page's followers, person or brand account, its usual engagement and this post's "× usual";
whether the post is a collab; for reels, original audio or a licensed song. The score already
compares each post with its own page, so a famous page's fame is mostly factored out; the fact
sheet shows Jev what's left.

**"What we want" card (fixed, short).** Audience, promise, lens, voice and look in a few lines,
plus the 7 off-limits rules, distilled from `content-strategy.md`.

**Capability card (plain language, one source of truth).** What the hub can make and how well,
written as prose a model can reason over, not a lookup table: what each tool produces, where
it's strong, where it's weak (e.g. how far the Explainers animation system can be adapted).
Jev reads it to judge make-ability; the post generator reads the same card later.
**Built 2026-12-04:** each tool describes itself in a note beside its code; `lib/capabilities`
lists them and assembles the card (~4.6k tokens for 19 tools). Beside it, the **house-looks
card** (~3.2k tokens for 13 looks; `planning/Wild Card/making.md`): each pillar's look, written in a
look note beside the code that draws it. Jev reads it to judge whether a post can be done in our
look. A hook, a Cursor rule and a test keep both kinds of note current; see
`lib/capabilities/README.md`.

Both cards sit in the cached prefix, shared by all 50 calls of the night. Nothing in the prompt
is hardcoded: every card is assembled at run time from the source that owns it (strategy doc,
tool notes, meme catalog, taste bank), so a change shows up the same night.

## How Jev answers

Jev reads images and answers fixed questions only: yes/no (returned as a probability),
multiple choice, and 1–10 scores. It never writes text. The prefix also says: *"Judge from the
post itself first. The comments are supporting evidence: use them to confirm or sharpen your
read, never as the only reason."*

Jev sees per post: the images (the photo, every carousel slide, or 5 frames of a reel), the
caption, the fact sheet, and the top ~20 comments (~$0.10 a night in ScrapeCreators credits).

## The questions

Writing rule: no examples inside a question (they pull the model toward the examples). Each
idea is defined by a test the model applies to the post in front of it. Answer options that
list every category are not examples. "Our audience", "our lens", "our voice and look", "the
off-limits rules" and "our tools" refer to the two cards in the prefix.

### A. What carried it (score 1–10; 1 = played no part, 10 = the main reason it did well)

| Key | Question |
|---|---|
| carried_content | How much of this post's success comes from what it says: its subject and the point a viewer takes away? Test: if the same arrangement and voice carried a different subject, would it do far worse? |
| carried_format | How much of this post's success comes from how it is arranged: the container, the order of its parts, the layout, where the payoff lands? Test: if the same subject and voice were arranged differently, would it do far worse? |
| carried_taste | How much of this post's success comes from how it is executed: the exact words, the humor, the tone, the visual look? Test: if the same subject and arrangement were written and drawn differently, would it do far worse? |
| carried_circumstance | How much of this post's success comes from outside the post: who posted it, their face or personality, the fans they already have, or luck? Test: if an unknown page posted exactly the same thing, would it do far worse? |

### B. Can we take it (yes/no, as probabilities)

| Key | Question |
|---|---|
| content_fits | Would this post's subject and point interest our audience, and could it be told through our lens, even lightly? |
| pop_moment | Does this post ride a popular-culture moment that most people in our audience would already know about, even if they don't follow this topic, so that it would lose most of its appeal if posted a month later? |
| format_travels | Could this post's arrangement be reused as a template with a different subject swapped in, and still work? |
| taste_ours | Could this post's words, humor, tone and look be done in our voice and look without copying something that clearly belongs to its creator? |
| personal | Does this post work mainly because of the creator's own life, face or personality? |

### C. Can we make it (yes/no, as probabilities; fix 1)

| Key | Question |
|---|---|
| make_content | Could we get everything this post's point depends on, using our tools and public sources? |
| make_format | Using only our tools, could we build a post with this same arrangement, and do it well? |
| make_taste | Using only our tools, could we reach this level of craft in words and look? |

**Description, for the log only** (never decides anything): the asset types it contains (text,
illustration, real photograph, AI-made image, logo, animation, screenshot, meme template,
anything else), the kind of motion, what a real photo shows, and which of our 60 meme
templates it uses. These let us audit Jev's make-ability calls and show which kinds of posts we
keep failing to make, which tells us what tool to add next.

### D. Overall (score 1–10; fix 2)

| Key | Question |
|---|---|
| overall_useful | How useful would this post be as inspiration for our page: something we could take from it, make well, and that our audience would love? |

### E. Gates and checks (yes/no, as probabilities)

| Key | Question |
|---|---|
| speaking | (reels only) Is a person speaking on camera, with their talking carrying the video? |
| rights_repost | Is this post's whole value one specific artwork or photograph someone else made, so that our version would be worthless without reposting that exact piece? Answer no whenever our version could carry the same idea with any other image: our own design, a different photo, a stock or press photo, a screenshot or a logo. Borrowing the post's idea, format, joke or look is remaking it, never reposting. Most posts are a clear no; answer yes only when you are certain. |
| off_1 … off_7 | One per off-limits rule: "Does the post mock a person for who they are or punch down at people a story hurts?", "Does it take a partisan political side?", "Does it joke about violence, weapons, death, crime victims or sex?", "Would our version be impossible to make without naming or showing one specific private individual: an ordinary person with no public life, who never chose an audience? Anyone with a public role or audience is not private: executives, founders, politicians, celebrities, creators, journalists, the person who posted it, and anyone in the news. Neither is the subject of a meme or a widely shared image, nor a person our version could leave out or replace. Most posts are a clear no; answer yes only when you are certain.", "Does it make a claim about a real person or company that would need checking?" *(flag only)*, "Does it read as an unpaid ad for someone else's product?", "Is it built on a death or tragedy?" |
| truth_claims | Does the post state facts, numbers or quotes we would need to check before repeating them? *(Flag only; checked for real on the post we make.)* |
| same_topic | (choice) Is this post about the same story, event or joke as one of these cards from the last 7 days? Options: the week's card titles, "none of these". |

*2026-12-04, after the first live run (question set .2): both judges failed most posts on `rights_repost` and the private-person rule, reading them as "the post contains someone's photo" and "a person appears". `rights_repost` now says borrowing the idea, format or look is remaking, and (set .3, after .2 still failed news posts for their press photo) asks whether our tools or a public source could stand in for the artwork or photo; the private-person question asks about our version and leaves out public figures and the posting creator, as off-limits rule 4 does.*

*2026-12-04, Lucas's Jev vs Haiku review (set .4): Haiku is the judge. It reads what is good in a post best, but over-cut on these two gates (Elon Musk and a CEO read as private people; a meme's subject; a news post's photo read as art we would have to repost). Lucas: make both very weak bars. Both questions now say "answer yes only when you are certain", name who is never private, and say any other image means no; code cuts only at P ≥ 0.95.*

## How code decides

**Hard gates, the only yes/no cuts (fix 4).** Each is a real rule:
- an off-limits rule (except the claim-check flag), `rights_repost`, or `speaking` on a reel;
- `same_topic` names a card from this week;
- `pop_moment` and the post is older than 7 days.

For these gates only, an unsure answer (0.35–0.65) counts against the post (fail closed; for
`pop_moment`, unsure applies the 7-day rule). Two gates are very weak bars instead: the
private-person rule (off_4) and `rights_repost` cut a post only at P ≥ 0.95; unsure passes. The nightly unsure rate is watched
(`feasibility-filter.md` §Watching).

**Everything else is continuous.** No threshold on any judgement:
- each bucket's value = how much it carried the post × P(we can take it) × P(we can make it):
  - Content: carried_content × content_fits × make_content
  - Format: carried_format × max(format_travels, pop_moment for posts from the last 7 days) × make_format
  - Taste: carried_taste × taste_ours × make_taste
- **usefulness** blends `overall_useful` with the sum of the bucket values. Starting weights
  50/50; the Jev-vs-Haiku labeling test refits them on Lucas's labels.
- The 15 are the most useful posts that pass the gates, the post's score breaking ties, at most
  3 per page.

**Personal posts:** a post where `personal` and carried_circumstance are both high goes to the
"Ask us" lane as a candidate, ranked by the same usefulness.

**Waves:** dropped (Lucas, 2026-12-04). A few pages covering the same news story is coverage,
not a wave, and a nightly pull of ~50 posts can't measure how many people are joining in. The
score already shows whether a post performs. News going stale is the Truth check's job
("still current") on the post we make.

Every rejection is logged with its reason; every ranking keeps its parts, so a surprising pick
can be traced.

## Decided along the way (2026-12-04)

- Comments: Jev reads the top ~20 per post, as supporting evidence only.
- Ranking: usable buckets add up (now continuous, plus the overall judgement).
- No moments calendar: a post that rides a pop-culture moment is kept only if it's from the last
  7 days; its own date is the evidence the moment is alive.
- Layers and the meaning-vs-code principle (this file's top).

## Size check

Jev allows ~32k tokens for the prefix plus the longest question. The capability and looks cards
together are ~7.8k tokens (2026-12-04); the test fails past ~12k. The capability card is the one
to watch as the hub grows.
