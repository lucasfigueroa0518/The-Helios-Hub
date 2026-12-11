# Wild Card Content Agent

*Lucas's running phone notes (late Nov to Dec 2, 2026), organized into an outline.
The wording is his. I only grouped the notes, merged one note that appeared twice, and
fixed typos. §10 logs his answers to the first round of questions (2026-12-02); those
answers are also worked into the sections above. The raw notes are kept word for word
in the appendix so nothing is lost.*

**Status:** idea, being aligned. Nothing built.
**Editable copy:** [Claude Doc](https://claude.ai/artifact/QVn2GscyjUWFJxJ1k1sTnZ), synced back here 2026-12-02 (doc rev 609).

---

## 1. Why it exists

The point of this agent is to bring cheap, reliable **VARIETY** to our social media strategy.

- **Reliable** content is content that AI can make at a high mark.
- **Taste** is borrowed from trends and posts made by other people.
- **Cheap** content is usually still content, but a simple reel (for example a
  text-on-screen reel) can also work.

The agent needs to find ideas for posts that are trendy or high performing, but also
cheap and easy to make with borrowed taste.

### A safe win

In building this, I want this to be a **SAFE WIN**. I've been iterating the Explainers and
Reel AI Drama content types for MONTHS. I want this to be something that we can build
easily and it will perform at a high mark.

**Let's borrow taste, not invent it.** High performing posts out there in the world are a
great source of content quality, and a lot of the infrastructure we have built in this
repo is a good source of architectural quality.

---

## 2. What the page is for

This agent should understand what drives our Instagram page. We exist for three reasons:

1. Help people get better at AI
2. Build an AI community
3. Subtly advertise Helios

"Getting better at AI": People want knowledge (news, education), resources (save money,
gain a productivity edge or competitive edge), entertainment (drama, humor), and more.
Bottom line, they want to get better at AI :)

### Pushing Helios

This agent should also be aware of things we might want to push (as Helios). When a post
is shaped in a way that lends itself to the opportunity to advertise something or have a
good call to action, it should be able to optimally position:

- Helios' services, experience, and drive to build an AI community, or
- one of our games on our site, or
- just drive people to the site in general.

---

## 3. What the agent does

### Its job

Its core purpose is to be aware of what is timely and relevant to our audience through
broader trends in AI and on social media. I want this agent to be able to come up with
original ideas for posts that our viewers would **WANT TO ENGAGE WITH**.

This agent's job is to give the audience what they want by coming up with great post
ideas, and then creating them by using all the tools at its disposal.

### Formats

Reels, Carousels, Single Photo Posts, and Stories are all valid. It picks the content type
based on what's the best fit for the idea.

### Two modes

| Mode | Who picks the idea | Who picks the format |
|---|---|---|
| **Daily** (on its own) | The agent: unique, timely Instagram posts | The agent |
| **Seeded** ("Make a post about [something]") | Lucas gives the topic | Lucas OR agent |

### Cadence, approval, budget

- It makes **1 post each day** for my review/approval. I then approve the good ones.
- It only gets **$5 a day** to make the posts, and that limit comes with its own
  constraints. The $5 is all-in for the daily posts: trend research, ideas, and making
  them. Seeded posts sit on top, with their own per-post cap.
- Posts go to the **same Social Hub review queue** as the other formats.

---

## 4. Where its taste comes from

- **Trends.** A great way to make posts people want to engage with is by allowing this
  agent to be super tapped into social media trends. It needs this functionality, and that
  functionality directly influences its ideas.
- **Our niche.** It needs to know what niche it's looking for. It needs to understand how
  our page offers value to the viewers, so it should be looking for pages that do that
  similarly.
- **All of Instagram.** It should also know to look across all of Instagram for trends or
  posts that could be applicable to us. It's just looking for inspiration.
- **Posts and templates to mimic.** It could look for high performing posts or
  templates/examples of posts it can mimic. That's a good way of combining high-altitude
  taste with low-altitude guidance.

### How it sees Instagram

We need to find the best ways to scrape for the posts. The mix:

- paid scraper(s),
- Meta's hashtag search,
- web search as needed.
- ALSO OTHER SOURCES of trending social media content like blogs or free sites or open
  source repos or data repositories or paid products that offer this.

---

## 5. Content-generation strategy: the keys

### Scope

Defining what this agent would be capable of producing well is key, in terms of its
technical ability and creative ability:

- What formats can it produce reliably at a high mark?
- How can it communicate effectively visually?
- What are things it CAN'T do?

It should have a set list of guidelines on what makes a post "easy" to make, or in other
words, what it's able to make. Things like:

- "No multi-scene videos that tell stories."
- "The post is made entirely of assets that I have access to categorically."

### Prompting altitude

One thing crucial to having this agent perform at a high mark is that as it's creating a
certain post, it's getting relatively specific guidance on how to make that post good.
This is tricky, because this agent by nature will need to be extremely versatile and
adaptable to any situation where it's making a post. So it needs to be prompted at a high
level of altitude, but also needs to be equipped with lower-altitude guidance.

### The brain

The agent's "brain" (creative logic) should be:

- written at a high level of prompting altitude,
- free of contradicting instructions, with no example pollution,
- equipped with all the necessary fundamental social media know-how to create
  high-engagement posts,
- slightly (not heavily) anchored in everything we've built in the hub, because those
  content types (carousels and trial reels excluded) are operating at a high mark.

### Rules in the right places

The key to this build architecturally is setting the right rules: really good rules that
are really specific to how it makes the content, but only set in the right places. (The
design systems are the main example: see §7.)

### The guiding question

> "How would a human with these same tools and resource constraints do this job well?"

The design should be built with all the lessons we've learned from building the other
content types in mind.

---

## 6. The agents

The notes started with 3 agents (idea generator, post generator, reviewer). Locked
2026-12-02: the idea generator is split in two, so there are 4 pieces.

| Piece | Job |
|---|---|
| **Trend & Strategy node** | The centralized, pluggable idea/strategy node (§7). Scrapes and watches trends, understands the page it's making ideas for and its niche, finds high performing posts to mimic and keeps them in a bank. |
| **Wild Card ideator** | Turns that into one original brief: the idea, the format, the post or template it borrows taste from, and the CTA. |
| **Post generator** | Makes the post from scratch with the tools in §8. |
| **Reviewer** | Fixes errors that slipped through, before the post goes to the review queue. |

### Hard rule: it makes every post itself

This agent **does not send posts to be made by the other content systems. No routing to
existing makers.** The Wild Card agent comes up with ORIGINAL post ideas and then MAKES
THEM from scratch. It's not confined to set content creation engines.

| | How the Wild Card agent uses it |
|---|---|
| **Tools** (photo bank, meme generator, SFX, voice, captions voice, design systems, visual hooks…) | Used as parts of a post |
| **Full production pipelines** (trial reels, carousels, LFD, MD, Explainers, Reel AI Drama) | Architecture inspiration only, never run. For example, the full carousels engine will never be used by this agent. |
---

## 7. Architecture

### Built to scale

I want this system built in a way that scales. To me that means its pieces are
independent but collaborating the right ways.

- **The model to copy:** the central photo finder in the hub. Its function is to find
  photos, and it can now be plugged into other pieces.
- **Same here:** a centralized **idea or strategy node** that can plug in several ways,
  almost modular.
- The pieces we build with sound logic (sensible, clear, well-supported reasoning) can be
  used, with their strong properties, across the different kinds of content this engine
  is going to make.

### Visual rules: the design systems

Our design systems should absolutely be turned into expansive rules, so that the generator
knows how it's supposed to act visually depending on the context of the content it's
making.

| Design system | When to use it |
|---|---|
| **Helios design system** | Most often (the default). **MD/LFD** are products of it: they're how the Helios design system comes to fruition in a social media context. |
| **Explainers** | Posts closely aligned with that kind of content |
| **Reel AI Drama** | Posts closely aligned with that kind of content |

On Field Notes: it also has its own vibe. The agent can borrow one of those visual types or
something like that, but it also has to know how to operate visually there.

---

## 8. What it can draw on in the hub

### Content and data

- All the top news (scored by what's best/most important)
- Field Notes (tools/tips valuable to our audience for their work)
- The Reel AI Drama stories we're telling
- Challenging Real vs AI photos
- AYSTAI trivia questions
- Top networking events
- Analytics on what our audience is responding to well (once we start posting)

### Tools it can use inside a post

- **Writing:** good social media writing examples (seeded libraries, voice prompts, logic
  for writing across different types of posts including education, entertainment, and
  information reporting)
- **Hooks:** research on what makes good social media hooks; seeded visual hooks (Reel AI
  Drama, trial reels)
- **Memes:** a MEME GENERATOR that is able to operate at a high mark
- **Photos:** a PHOTO BANK full of relevant images it can use; a photo bank with photos
  that Lucas and Tommy take of everyday life
- **Sound and voice:** seeded SFX libraries; a voice it can use to narrate things
- **Visuals:** fleshed-out design systems (§7)
- **Captions:** the centralized captions voice

### Systems it learns from (architecture inspiration only, per §6)

- Good examples of how storytelling systems work (Explainers, Reel AI Drama, sometimes
  carousels)
- The full production pipelines (trial reels, carousels, LFD, MD): studied, never run

---

## 9. How to build it

- **Reuse what's proven.** Leverage the engineering we've done for all the other active
  content formats. That makes this build time efficient, and those systems are proven.
  This means borrowing their architecture and their shared tools, not running their
  pipelines (§6).
- **Borrow open-source code, not direction.** Find open source repos that have parts of
  this already built out robustly, and leverage that tested, earned code to build a
  reliable system. But stay true to the vision: don't allow an open source repo's
  direction to mold the shape of the build.

---

## 10. Decisions and open questions

### Decided (2026-12-02)

| # | Question | Lucas's answer |
|---|---|---|
| 1 | What is "SoundLogic"? | Not a tool. "Sound logic": reasoning that is structurally valid and based on true premises; sensible, clear, well-supported thinking. |
| 2 | How many design systems? | MD/LFD are products of the Helios design system: how it comes to fruition in a social media context. |
| 3 | Send posts to existing makers? | **No routing to existing makers.** Tools (photo bank, meme generator, etc.) can be parts of a post. Full pipelines (trial reels, carousels, LFD, MD) are architecture inspiration only. The agent comes up with original ideas and makes them from scratch. |
| 4 | What does the $5/day cover? | All-in for the daily posts (research, ideas, making). Seeded posts sit on top with their own per-post cap. |
| 5 | How does it see Instagram trends? | Find the best ways to scrape for the posts: paid scraper(s), Meta's hashtag search, web search as needed. |
| 6 | Trial-reel visual hooks? | Yes, a good resource. |
| 7 | Where does approval happen? | The same Social Hub review queue as the other formats. |
| 8 | How to refine the 3 agents? | Split the idea generator into a Trend & Strategy node and a Wild Card ideator (§6). |
| 9 | Seeded per-post cap? | Still $5 per seeded post. |
| 10 | What do outside posts vs. hub content give? | Outside posts = "how to say it" (format, hook, look). Hub content, or a trend itself = "what to say". |
| 11 | What gets interpreted? | Scoring runs on every post (free math); only the top ~15 a day, mixed formats, get a vision-model read (~$0.20–0.40). |
| 12 | How does the ideator choose? | Brainstorms 3–5 ideas; a separate critic picks the best. No backlog (Lucas, 2026-12-04): losing ideas are dropped, their cards stay in the pool. `ideator.md`. |
| 13 | When does it run? | Overnight; the finished post is in the queue by morning. |
| 15 | How is the first watchlist built? | Flipped: the agent serves Lucas varied pages to react to (love / like / not for us), and builds the watchlist from his taste. First batch: 37 pages, 2026-12-02. |
| 16 | What does "all of Instagram" pull? | ScrapeCreators, ~60–80 calls a night: trending reels (formats and sounds only), ~10 broad hashtags outside the niche, a few AI keyword searches. |
| 17 | Format mix? | ~~Reels capped at about a third~~ dropped 2026-12-04 (row 32: no forced mixes). No stories in v1. |
| 18 | What is "our niche"? | Defined by audience: curious 15–45s getting better at things in a world AI is changing. Core = AI; inner ring = tech/internet culture, science, work/money/careers, creativity, the near future; outer ring = any top-performing page, studied for format only. |
| 19 | Can outside posts supply "what to say"? | Yes, freely (amends 10). "Nothing is truly original on social media." Borrow stories, news, tweet screenshots, angles; no originality guard. Only check: facts we state must be true. |
| 20 | Personal content? | "Ask us" lane in v1: when a personality-driven post works, the agent sends Lucas/Tommy a request (photo, clip, voice note, take) in the hub and makes the post once answered. Own track: the daily post never waits on it; ≤2 open requests, each expires ~5 days. |
| 21 | Overlap with our content pillars? | Two checks before a brief is final: topic (nothing a pillar posted, scheduled or pooled in ~14 days) and territory (a "what this pillar owns" card per pillar: subject + signature format). Blocked ideas are logged. |
| 22 | Which reels enter the taste bank? | Only reels the agent could actually make (simplest forms, e.g. a simple animated explainer). Reels pass a makeability check against the generator's "can make" list before Interpret. Carousels and photos are the main taste source. |
| 23 | Watchlist size? | The 54 kept pages from two batches (55, minus @nasa removed 2026-12-04) (`watchlist-picks.md`); no more batches. Love pages get +5 points in scoring (row 26). Auto-prune: a page with no post in the bank for 30 days is dropped and flagged. Personal (non-business) accounts come in via ScrapeCreators. |
| 24 | Search lists? | Meta niche hashtags, 20 fixed: #ai #artificialintelligence #chatgpt #aitools #generativeai #openai #claudeai #aiart #tech #technews #futuretech #coding #techhumor #science #sciencefacts #studytips #learnsomethingnew #productivity #startup #sidehustle; 10 rotating weekly from hashtags trending in the bank. ScrapeCreators broad hashtags: #memes #relatable #funny #didyouknow #facts #lifehacks #explained #infographic #nerdhumor #studymotivation. ScrapeCreators AI keywords: "AI tool", "ChatGPT tips", "AI news", "AI meme". |
| 14 | Which sources in v1? | Meta Business Discovery watchlist, Meta hashtag top posts, ScrapeCreators (key set), free trend roundups + meme lists. See `post-sources-research.md`; map in `system-map.html`. |
| 25 | Feasibility filter, and does it run before or after scoring? | Order by cost: free rules (reels over 10 s out, by `video_duration` or the saved file) → score (free) → one cheap vision check on the top ~50 only (~$0.13–0.25/night): no on-camera speaker, only makeable assets (text, illustration, photo bank/finder, AI image, logo, animation, screenshot, meme we can supply); fails closed, every rejection logged, unsure rate watched (flag over 20%). Memes on Imgflip but not in our catalog are feasible but flagged; paid partnerships/ads out; carousel video slides follow reel rules. Faceless voice is fine (ElevenLabs, Lucas's voice). Spec: `feasibility-filter.md`. |
| 26 | How is a post scored? | Free math, 0–100 against its own baseline (page's last ~25 posts; rolling 30-day pool per search lane / hashtag): log scale, robust z, thin baselines shrunk, percentile. Engagement = likes + 3× comments. No 2× bar; floor = page median. Fresh bonus ≤7 days, cutoff 30 days, under 24 h waits a night. Top ~50 go to the feasibility check; love pages +5. Final ~15: ≤3 per page. Spec: `scoring.md`. |
| 27 | Which model judges posts? | Jev (Lucas, 2026-12-04): the judging between the top 50 and the 15 (usability, feasibility) runs on Jev, the hub's typed judge (choice / yes-no / score questions on images; $0.042 per M input, output free). Jev can't write free text, so written cards need a writing model (open). **Amended:** test Jev against another model we have (Haiku) on the same posts, scored against Lucas's own labels, before choosing. |
| 28 | What does a post's success come from? | Four buckets, each defined by a swap test: **Content** (what it says: subject, point, and any shared moment it plays on), **Format** (how it's arranged), **Taste** (how it's executed: words, humor, tone, look), **Circumstance** (who posted it, luck, paid reach: never borrowable; personality goes to "Ask us"). A post is usable when a bucket that carried it is one we can take and make. |
| 29 | Formats tied to a moment (Spotify Wrapped, GTA VI, Christmas)? | Not a dead end (Lucas): a cultural moment is content we can play on, and its frame (Wrapped-style cards) comes with it. Usable while the moment is alive, applied to our angle. A portable format works any time. |
| 30 | What can content need before we use it? | Truth (correct, current, understood), Materials (screenshots, photos, logos, data, quotes, our own input), Rights (allowed to show it), Risk (could it hurt the page). At 50→15 only judged as likely; real checks run on the one post made each night. |
| 31 | What decides content fit? | A high-level, context-aware content strategy matching the hub and its motives, not the three-ring niche. Being written now: `content-strategy.md`. |
| 32 | How do goals and post types get balanced? | They don't, on purpose (Lucas, 2026-12-04): no quotas or forced mixes. Always make the best post. Money, people and learning are equally important and come naturally; a post may also reach Helios's business audience when it's genuinely good for both. |
| 33 | How are the 15 picked from the 50? | The most usable posts (a bucket that carried it is one we can take and make), score breaking ties. Only rule: at most 3 per page. Ring minimums, search-lane quota and reel cap dropped. Amended 2026-12-04: the 15 picks no longer get cards; a post gets a card only when it beats the weakest card in the pool of 30 (≤10 a night, ≤3 per page across the pool). `ideator.md`. |
| 34 | Where does judgement live? | Anything needing meaning goes to a model; code only measures and enforces true yes/no rules (Lucas, 2026-12-04). Jev judges make-ability from a plain-language capability card; one overall usefulness judgement; waves dropped (coverage isn't a wave); pop_moment needs a moment most of our audience would know; hard gates only for off limits, rights, speaking on camera, repeats and the 7-day rule; everything else ranks continuously. Spec: `usability-judge.md`. |
| 35 | How does a post look like it belongs? | Every pillar's look belongs to the page, not its pipeline (Lucas, 2026-12-04). Look notes beside each pillar's code, assembled into a house-looks card that Jev and the generator read; series posts carry their durable assets. Order of thought: why the inspiring post worked (follow a visual device that carried it on purpose), what makes ours work, the closest pillar's look, the Helios design system last. See `making.md`. |
| 36 | How do words and visuals stay human? | No information vomit: the generator cuts. Humanizing is proportional: a short distilled checklist for short copy, a separate full humanizer pass for prose, the shared caption voice for captions, and borrowed taste left alone (Lucas, 2026-12-04). See `making.md`. |
| 37 | When the inspiring post's look carried it and a pillar look also applies, which leads? | Borrow the trick (Lucas, 2026-12-04): the structure, format or visual trick that carried it, rendered with our identity marks (durable assets, palette, type). When the look itself is the trick (a fake app screen, a known template), the post leans into that look while still using our colors and type, and our marks stay light (amended 2026-12-05, generator.md G18). `making.md`. |

### Still open

1. ~~**Which paid scraper(s)**~~ → ScrapeCreators (decided in row 14; buy the 25k-credit pack before the first run).

---

## Appendix: original notes (verbatim)

> Wild Card Content Agent
>
> Overview
> The point of this agent is to bring cheap, reliable VARIETY to our social media strategy. Reliable content is content that AI can make at a high mark. "Taste" is borrowed from trends and posts made by other people. Cheap content is usually still content, but a simple reel (for example a text on screen reel) can also work. The agent needs to find ideas for posts that are trendy or high performing, but also cheap and easy to make with borrowed taste.
>
> In building this, I want this to be a SAFE WIN. I've been iterating the explainers and reel AI drama content types for MONTHS. I want this to be something that we can build easily and it will perform at a high mark. Lets borrow taste, not invent it. High performing posts out there in the world are a great source of content quality, and a lot of the infrastructure we have built in this repo is a good source of architectural quality.
>
> Plan: build an agent that can come up with unique, timely instagram posts. Reels, Carousels, Single Photo Posts, and Stories all are valid for it (it would pick the content type based on what's the best fit for the idea). Additionally, I would want to be able to tell this agent "Make a post about [something]" and it does it. In that case, where I'm seeding it, I'd get to pick the format.
>
> Its core purpose is to be aware of what is timely and relevant to our audience through broader trends in AI and on social media. I want this agent to be able to come up with original ideas for posts that our viewers would WANT TO ENGAGE WITH. A great way to do that is by allowing this agent to be super tapped into social media trends! It would need to have this functionality, and that functionality would directly influence its ideas. This agent's job is to give the audience what they want by coming up with great post ideas, and then creating them by using all the tools at its disposal. I would want this agent to make like 1-2 posts each day for my review/approval. I would then approve the good ones. It would only get like $5 to make the posts each day, so that $5 limit comes with its own constraints.
>
> This agent could maybe look for high performing posts or templates/examples of posts it can mimic. That's a good way of combining high altitude taste with low altitude guidance.
>
> Architecturally I want this system to be built in a way that scales. What that means to me is that its pieces are independent but collaborating the right ways. If you look at something like our central photo finder in the hub, its function is to find photos and it can now be plugged into other pieces. Similarly with this one, I want to have a centralized idea or strategy node so that it can plug in in several ways, almost modular in a sense. The pieces that we build with SoundLogic can be used with their strong properties across the different pieces of content that this engine is going to make now. At the same time the key to this build architecturally is setting the right rules: setting really good rules that are really specific to how it makes the content, but only setting the rules in the right places. For example our design system should absolutely be turned into expansive rules so that this content generator knows how it's supposed to act visually, depending on the context of content that it's making. We've already built three visual systems:
>
> * our Helios design system
> * the design system that the explainer uses
> * the design system that the real AI dramas use
>
> If we're being honest the field notes also has its own vibe so it can borrow one of those visual types or something like that but also has to know how to operate. That's something visual. In terms of the posts that it's looking for, it needs to know what niche it's looking for. It needs to understand how our page offers value to the viewers and so it should be looking for pages that do that similarly. It should also know to look across all of Instagram for trends that could be applicable to us or posts that could be applicable to us. It's just looking for inspiration.
>
> This page should understand what drives our instagram page. We exist for three reasons: help people get better at AI, and build an AI community, and subtly advertise Helios.
>
> However, this agent should have a set list of guidelines on what makes a post "easy" to make or, in other words, what it's able to make. Things like: "no multi scene videos that tell stories" or "the post is made entirely of assets that I have access to categorically"
>
> This agent probably actually consists of 3 agents (also help me refine this):
>
> * idea generator: studies trends, understands the page it's making ideas for, finds high performing posts to mimic
> * Post generator: makes the post
> * Reviewer: fixes errors that slipped through
>
> Some important parts of this build's content generation strategy:
>
> * Scope: defining what this agent would be capable of producing well it key in terms of its technical ability and creative ability. What formats can it produce reliably at a high mark? How I can it communicate effectively visually? What are things it CAN'T do? Etc.
> * Prompting altitude: one thing crucial to having this agent perform at a high mark is that as it's creating a certain post, it's getting relatively specific guidance on how to make that post good. However, this is tricky because this agent by nature will need to be extremely versatile and adaptable to any situation where it's making a post. So this needs to be prompted at a high level of altitude, but also needs to be equipped with lower altitude guidance.
>
> The agent would have access to all of these resources and information in the hub:
>
> * All the top news (scored by what's best/most important)
> * Field notes (tools/tips valuable to our audience for their work)
> * Reel AI drama stories that we're telling
> * Challenging Real vs AI photos
> * AYSTAI trivia questions
> * Top networking events
> * Analytics on what our audience is responding to well! (one we start posting)
>
> The agent would have access to all of these high level creation architectures in the hub:
>
> * Good social media writing examples (seeded libraries, voice prompts, logic for writing across different types of posts including education, entertainment, and information reporting)
> * Good examples of how storytelling systems work (explainers, reel ai drama, sometimes carousels)
> * Research on what makes good social media hooks
> * A MEME GENERATOR! That is able to operate at a high mark!
> * A PHOTO BANK full of relevant images it can use
> * A photo bank with photos that me and Tommy take of every day life!
> * Seeded SFX libraries
> * A voice that it can use to narrate things
> * Seeded visual hooks (reel ai drama, trial reels)
> * Fleshed out design systems that it can use for different posts. It can use the Helios design system most often, but it can use the MD/LFD, Explainers, and Reel AI Drama design systems for posts that are more closely aligned with something of that nature.
> * Centralized captions voice
>
> The agents "brain" (creative logic) should be written at a high level of prompting altitude, with zero contradicting instructions and no example pollution. It should be equipped with all the necessary fundamental social media know how to create high engagement posts. Additionally, its architecture should be slightly (not heavily) anchored in everything that we've built in the hub, because those content types (carousels and trial reels excluded) are operating at a high mark.
>
> I want you to leverage the engineering we've done for all the other active content formats. That will allow this build to be time efficient, and it those systems are proven.
>
> Tip for this build to go well: Find open source repos that have parts of this already built out robustly! leverage that tested, earned code in order to build a reliable system. However, stay true to the vision. Don't allow an open source repos direction to mold the shape of the build.
>
> This agent's design should be built with all the lessons we've learned from building the other content types in mind. Additionally, it should ask "How would a human with these same tools and resource constraints do this job well?"
>
> This agent should also be aware of things we might want to push (As Helios). When a post is shaped in a way that lends itself to the opportunity to advertise something or have a good call to action, it should be able to optimally position Helios' services in that post. Or it could position one of our games on our site. Or maybe it can just drive people to the site in general.
>
> This agent could look for high performing posts or templates/examples of posts it can mimic. That's a good way of combining high altitude taste with low altitude guidance.
