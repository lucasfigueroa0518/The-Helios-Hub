# Wild Card ideator (living plan)

*Started 2026-12-04, aligning with Lucas (bald-eagle-iteration). The node after Trend & Strategy:
turns the taste-bank cards into one brief a night for the post generator. Decisions carry
Lucas's words. Flow approved 2026-12-04; build contract: `ideator-contract.md`. Built 2026-12-04 on `wildcard/trend-node`, uncommitted: 85 tests pass, stub runs clean; the first live night waits for Lucas's go-ahead and cap.*

## Already settled elsewhere (don't relitigate)

- Brainstorms 3–5 ideas and picks the best (IDEA.md row 12; its backlog was dropped, decision 12).
- Outside posts may supply "what to say" freely; only stated facts must be true (row 19).
- Two overlap checks with the pillars before a brief is final: topic (~14 days) and territory (row 21).
- No quotas or forced mixes: always the best post (row 32).
- Looks and words are the post generator's (`making.md`).
- $5/day all-in, runs overnight (rows 4, 13).

## Decided (2026-12-04)

1. **Ideas start from a card's trick.** "Start from a trick in a card and find something worth
   saying with it. Doesn't have to be something that we have in the hub. Can be anything,
   ideator needs to be equipped with a good llm (sonnet) and web search." → Sonnet 5.5 with web
   search. *Amended 2026-12-04 (decision 18): the brief call runs on Opus.*
2. **Hub content is read only on demand.** "I want it to read content in the hub only when it
   needs inspiration for something… once it knows that, it knows where to go look. But I don't
   want it to be absorbing all that context before it absolutely needs to." → hub content is a
   set of lookups the ideator calls once an idea needs one (a tool tip → Field Notes, a news hook
   → top news), never a preloaded block.
3. **A separate critic picks the idea**, not the brainstormer grading its own (Lucas: yes).
4. **The brief decides** the idea, the format, the borrowed trick, the hook and the CTA; the post
   generator decides the look and the words (Lucas: yes). *Amended 2026-12-04 (decision 19): the
   ideator sets the exact hook words; the generator writes every other word.*

5. **Cards are looked up too.** The brainstormer sees one short line per card (format, the trick,
   why it worked); it opens the full card and the post images only for the cards it builds on
   (Lucas: "we should definitely be doing the condensed lookup treatment to save tokens").
6. **Interpret keeps drafting our versions in "Borrow: how".** "I actually really like the ideas
   that 'Borrow:how' has been writing. It's okay for there to be overlap there. The ideator can
   take inspiration from it or just use it outright if the ideator thinks it's really strong."
7. **The critic runs the pillar-overlap check.** It gets a titles-only list of what each pillar
   posted, scheduled or pooled in the last 14 days and cuts overlapping ideas before ranking; the
   brainstormer never sees the list (Lucas: "go with your rec").
8. **Web search:** at most 10 searches a night (about $0.10) by default.

9. **CTA:** the brief picks the one action that fits the post (comment prompt for a debate, save
   for a tip, share or tag for the relatable, follow for a series); never a push for Helios or a
   sale (Lucas: "yes agreed").
10. **Facts have one owner, the ideator.** It checks every fact its chosen brief states with its
    web searches and drops any it can't confirm; the post generator may not add facts; the
    reviewer only checks the post didn't drift from the brief (Lucas: "yes agreed").

## Decided: the card pool (Lucas: "Yes, all three", 2026-12-04)

Lucas: "How many cards we make in a day should be decided by the strength of the ideas compared
to the current pool." The pool can be strong "even though I still think that's a lot, and maybe it
should go down some."

- **A pool of the best 30 cards**, the only cards the ideator reads. Same idea as
  the Field Notes pool (best 30; refill admits only by beating the weakest).
- **Strength = Haiku's usefulness for the post**, which we already have for every judged post
  before any card exists (about $0.001 a post).
- **Nightly admission:** after Haiku judges tonight's 50, a post gets a card only if it passes the
  gates and beats the weakest card in the pool (while the pool has room, it just needs to pass the
  gates). At most 10 cards a night, at most 3 cards per page across the pool. Each admitted card
  pushes out the weakest one.
- **Strength is recomputed every night for free** from the stored answers at the card's current
  age, gates included: a card riding a moment sinks and leaves once the moment is over; a
  portable trick keeps its place.
- **A card leaves** when it's beaten, when its moment passes, when the ideator builds a post from
  it, or on a thumbs-down. Thumbs-up cards stay outside the cap until removed. Leaving cards are
  archived, never deleted.
- **When the judge's questions change,** the pool is re-judged (30 posts, about $0.04) so old and
  new scores stay comparable.
- **A used card leaves the pool** (its trick is spent); it stays in the archive and a thumbs-up
  brings it back.
- **Replaces interpret.md's** "last 7 days + thumbs-up" reading and 30-day retention (to edit at
  build, so one rule decides what the ideator sees).

11. **Seeded mode:** Lucas's topic is the "what to say"; the brainstormer looks for pool tricks that
    fit it and, if none fits well, picks the format itself; critic, fact check and brief run the
    same; own $5 cap (Lucas: "yes exactly").
12. **No separate idea backlog** (amends IDEA.md row 12). Losing ideas are dropped; their cards stay
    in the pool, and "Borrow: how" already holds drafted versions (Lucas: "yes, drop the separate
    backlog").
13. **The critic is Sonnet**, a separate call that never sees the brainstormer's reasoning (Lucas:
    "yes"). Unchanged by decision 18.
14. **The critic's rules are lenient, never a repeat of the lab.** "My only concern is a repeat of
    the overly strict off limits checks (like the ones haiku did in the lab) but with the critic
    step. Make sure the critic is reading the super lenient rules with that high, near-certain
    bar." → the critic reads the same rule wording as the judge (one home:
    `lib/wild-card/trend/judge/questions.ts`), and cuts only when it is certain.

### After the build (2026-12-04, before the first live night)

18. **Opus only on the idea being made.** "Also, the ideator has to be an opus call." … "Opus
    should only be used on the ONE idea that's actually being made each day/night." → the fact
    check + brief call runs on Claude Opus 5.5 (`claude-opus-5-5`), including the one retry on the
    runner-up when the first brief doesn't stand. The brainstorm and the critic stay on Sonnet 5.5.
19. **The ideator sets the exact hook.** "I want the ideator to set the exact hook." → the hook is
    the first words the viewer meets on screen: slide 1 of a carousel, the opening on-screen line
    of a reel (and its first spoken line when narrated), the text on a photo. The caption's first
    line stays with the shared caption voice. The brainstorm writes the exact hook for each idea, so
    the critic ranks real hooks; the brief keeps the winner's hook unless a dropped fact forces a
    rewrite; the generator uses it as written. The hook follows the short-copy checklist in
    `making.md` (one home; both read it). (Lucas: "yeah", "yeah".)
20. **The brief sees the post.** First live night (run full-1204, $0.56): the brief couldn't open
    the image, so the infographic's own numbers rested on the card's description. Lucas: "100%
    brief needs the images!" → the brief call gets the card with its caption and up to 4 post
    images, and confirms what the post shows from them.

## The flow (approved, Lucas: "yes, this flow looks right")

trend node → card pool (30) → brainstorm → critic → fact check + brief → post generator

| Step | Who | Reads | Responsible for | Hands on |
|---|---|---|---|---|
| Pool upkeep | Code, free | Stored judge answers | Re-scores every card at today's age; drops passed moments and used cards; admits tonight's new cards only if they beat the weakest | The 30 cards as short lines |
| Brainstorm | Sonnet + ≤10 web searches + hub lookups | Promise, AI lens, off-limits; the 30 short lines; the seeded topic. Opens full cards and images only for cards it builds on; looks up hub content or the web only when an idea needs it | 3–5 ideas, each naming its card, what it says and where that comes from, format, the exact hook (decision 19), CTA | The ideas |
| Critic | Sonnet, separate call | Promise, lens, off-limits (lenient wording); pillar titles of the last 14 days; tools note; the ideas | Cuts overlaps, unmakeable ideas and certain rule breaks (logged); ranks the rest by "would our audience stop, engage and want more from us"; picks one with a reason | The winning idea |
| Fact check + brief | **Opus** + web search (decision 18) | The winning idea and its card | Confirms every fact it states, drops any it can't; sharpens the hook's words, keeping its opening; writes the brief; marks the card used | The brief |

15. **The critic cuts only when certain, on all seven rules** (Lucas: "agreed"). The judge keeps
    its own bars (unsure fails, except the two lenient rules).
16. **Hub lookups are read-only queries on the live hub tables**, never a write; tests use
    stand-ins and never touch the database (Lucas: "agreed").
17. **The pool lives in the trend node's local store** while Wild Card runs on the laptop, and
    moves to a Supabase table when it ships to the server (Lucas: "agreed").

## Inventory (shown 2026-12-04)

- **Stays:** trend node through the Haiku judge (weak gates); Opus cards with every field; the
  content strategy and its seven rules; tool and look notes.
- **Changes:** "15 picks a night" → pool admission (≤10 new cards a night, each only by beating
  the weakest, ≤3 per page across the pool); interpret.md's reading and retention → the pool
  rule; IDEA.md row 12 loses the backlog; the run report gains the pool and the night's ideator
  output.
- **New:** the pool store; brainstorm and critic calls (Sonnet) and the fact-check-and-brief call (Opus), all with cached
  prompts, fixed hand-on formats); lookups (open a card, hub content, web search); the brief
  format; offline tests with the model stubbed.
- **Goes:** the 15-a-night pick list; the separate backlog (never built).

## Inspiration lab (2026-12-05): how briefs use their post

One brief per card for the 10 cards of 12-04 (`scripts/wild_card_inspiration_lab.ts`, page in
`.wild-card/labs/inspiration-2026-12-05/`). Lucas: "overall, the results were actually really,
really strong". 8 used right, 1 partly, 1 used wrong. The one used wrong was the 12-04 nightly
brief: "it did not use the post in the right way". The goal now: "strategically nudge things
that aren't working", with no drastic changes to what works.

His notes, in short:
- **Land-area (wrong):** the brief showed the original post and pointed out its errors. "Copy
  the format… rank something else that our audience would have actually cared about." Also
  "we shouldn't even be copying the red glows… Colors are Helios colors, always."
- **Homework vs coach (right):** the copy could be clearer, with a message about how AI is good
  for teaching you.
- **Devs slower (right):** the message is aimed at experienced developers, not our
  non-technical, AI-curious audience.
- **Keep out of the chatbot (right):** it doesn't fit our voice. "We're not one to tell people
  not to post personal details… into AI."
- **Error screens (partly):** the post was used right, but the message is weak.
- **Roast chat (right):** the humor and the critters happened naturally. "This isn't something
  to reward or nudge the system towards."

Decided (Lucas, 2026-12-05), numbered after the ideator's 20:

21. **The pool list shows the trick.** A card's index line takes its trick from "Borrow, how"
    (format, structure, hook, look). It used to show "Borrow, what" (the story angle) under the
    label "trick", which turned the land-area post's own story into the trick and made strong
    format cards read "None to borrow". Code: `card-text.ts`.
22. **Never the post itself.** Strategy, Wild Card's job: "We take a post's trick, subject,
    format or structure, never the post itself: ours stands on its own." (Lucas: "we take a
    post's trick, subject, format, or _, never the post itself".)
23. **Our look, whatever we borrow.** Strategy, voice and look: "Whatever a post borrows,
    everything we design uses our colors and type." Borrowed material (a meme template, a
    screenshot, a photo) keeps its own colors.
24. **Our stance.** Strategy, voice and look: "We're optimistic about AI and what it lets people
    do." It sits beside "trustworthy first, warm", so a true and useful "don't" post still runs.
    (An earlier draft, "We don't warn people off it or lecture them on what not to do", was too
    constraining: "Sometimes we DO want to lecture them on what not to do.")
25. **Altitude over the lab's examples** (Lucas: "You're nudging around one bad example. Please
    consider how these instructions… will scale across TONS of posts.") Dropped for that reason:
    an audience line ("…not a specialist's work") that would cut posts about how other people
    use AI, and a "something new" criterion that would tilt ideas toward information and away
    from the relatable posts he rated highest. A first wording of 22 listed the 12-04 failure
    ("never shows, critiques, corrects or reports on…"); the class-level wording replaced it.
26. **One check mark per fact.** Code drops the card writer's own "check before use" so each
    fact carries the mark once (`interpret.ts` `unmarked`).

27. **Card drafts meet the same bar.** Brainstorm: a card's "Borrow, how" is used as it is "when
    it is the strongest idea and keeps to what we want".
28. **Card writer fields agree with the strategy** (Lucas: "make the card writer stronger without
    overengineering it"). In interpret.md: Look is described "so our tools could rebuild its
    layout in our own look"; Borrow, how reuses "format, hook, skeleton or layout"; Borrow, what is
    "the story, news, fact or angle the post is about"; Audience fit no longer restates the
    audience. The 9 pool cards and the land-area card were rewritten with it ($0.74; the store
    before the rewrite is in `.wild-card/pools.before-card-rewrite-2026-12-05.json`).

Replay results (2026-12-05, $3.67 + $0.27): on the full-pool night no pitch used the land-area
card. Run on its own, the land-area card still gave four ideas about the original poster's
mistakes, even after the card was rewritten. The critic cut all four only because they overlap
the 12-04 brief in the brief log.
Closed by Lucas (2026-12-05): "Lets not focus on this one mixup anymore. The reason that post
is failing is honestly valid." What drew people to that post was its own mistakes, so no rule
change was made for it.

Not made, by Lucas's call: the brief keeps "Confirm what the inspiring post itself shows from
its images", and the brief's idea may still describe on-screen lines.

Next: replay the same 10 cards plus one full-pool night (Lucas: "yeah, once we're done here
we'll replay it"; about $4, cap $5).
