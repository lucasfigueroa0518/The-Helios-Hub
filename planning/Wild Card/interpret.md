# Interpret (step 5) and the taste bank (step 6)

*Drafted 2026-12-04. Runs on the ~15 posts the slots pick each night. Its job: turn each
post into a card the ideator can actually build from, then keep those cards in the taste bank.*

## Already settled (don't relitigate)

- Outside posts give **how to say it**; hub content or a trend gives **what to say**, and
  outside posts may supply "what to say" too, freely, as long as stated facts are true (rows 10, 19).
- Only the ~15 slotted posts are interpreted, about $0.20–0.40 a night (row 11).
- The feasibility check already recorded the asset list,
  the meme template, and whether it's a personal post. Interpret reuses those and never asks again.
- Personal posts go to the "Ask us" lane (row 20). Pillar overlap is checked later, by the
  ideator (row 21).

## Inputs per post

- Every image: the photo, all carousel slides, or 5 frames of a reel (reels are ≤10 s).
- Caption, score, "× its page's usual", age, page, and the feasibility answers.
- **Top ~20 comments** (proposed): what people say back is the best evidence for why a post
  worked. ScrapeCreators charges 1 credit per post, about 15 credits (~$0.03) a night.

## The card (fixed fields, all required)

Every field must point at something concrete in this post: quote its words, name its
elements. "Relatable", "engaging" or "high quality" on their own are not answers, and code
rejects a card with an empty field.

| Field | What it holds | Example (made up) |
|---|---|---|
| Format | Photo, carousel (n slides) or reel (n s) | Carousel, 7 slides |
| Hook | The exact first words or image, plus its type: question, bold claim, surprising number, relatable pain, curiosity gap, meme recognition, beautiful image, other | "You've been using ChatGPT wrong" · bold claim |
| Skeleton | The structure in reusable form, slide by slide or beat by beat | 1 claim → 2–6 one tip each, before/after → 7 "save this" |
| Look | Layout, type, colours, image kind, described so our tools could rebuild its layout in our own look | Black slides, huge white sans text, one screenshot per slide |
| Tone | 1–3 words | Deadpan, slightly smug |
| Why it worked | 1–3 reasons, each tied to evidence (the score, a comment, the hook) | Comments are people tagging friends: "this is you" |
| Borrow: how | What we'd reuse in format, hook, skeleton or layout | The before/after slide pair |
| Borrow: what | The story, news, fact or angle the post is about, if any, with each fact marked "check before use" | Fact: "X launched Y on Nov 30" · check |
| Audience fit | Which need of our audience it hits | Saves time at work |

## The taste bank

- Holds the cards, with the post image and a link to the original.
- **Hub view:** a "Taste bank" tab in the Wild Card section of the Social Hub: the card pool,
  each card with a thumbs up / thumbs down and an optional one-line note. Until the tab exists,
  thumbs go through `scripts/wild_card_ideator.ts --thumb-up / --thumb-down --note`.
- **Thumbs never block anything.** Unrated cards work normally; the nightly post never waits on
  a rating.
- **What the ideator reads:** the card pool, the best 30 cards by Haiku's usefulness at each
  card's current age, plus every thumbs-up card (2026-12-04, `ideator.md` §The card pool). A post
  gets a card only when it beats the weakest card it would replace, at most 10 a night. This
  replaces the earlier "last 7 days" reading.
- Thumbs also feed the scoring check after ~2 weeks (`scoring.md` §Tuning).

## Decided (2026-12-04)

Lucas said to go ahead on the build (steps 1–4) with these recommendations standing; any of them
can change after the first run.

1. **Comments:** yes, the top ~20 per post (also read by Jev at 50→15, `usability-judge.md`).
2. **Thumbs:** thumbs up keeps the card as a lasting reference the ideator leans on; thumbs down
   removes it and saves it as a "don't copy this" example the ideator also reads.
3. **Retention:** superseded by the card pool (2026-12-04): a card stays while it is among the
   best 30 and leaves when beaten, when its moment passes, when a brief uses it, or on a
   thumbs-down; leaving cards are archived, never deleted. Thumbs-up cards stay until removed.
