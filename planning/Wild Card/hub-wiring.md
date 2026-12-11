# Wild Card in the hub (living plan)

Started 2026-12-10, after Lucas approved Wild Card ("Okay, wildcard is approved"). Method:
bald-eagle-iteration. Stage 1 (align) is in progress. Nothing is built yet.

## Lucas's words (2026-12-10, verbatim)

> from a high level, the way I want wildcard to work is that there are a certain amount of slots
> for the week for wildcard, and there's an idea pool, and the idea pool can, have more ideas that
> are competing, but on some sort of schedule, the top ideas are always made so that whenever we
> want to approve some posts, we can have a backlog of approved posts ready to go into the slots
> that they need to go into. And so it would be great if every time I go into the pool, there's a
> total of 10 posts that are generated on average, and some may be approved from when I previously
> approved them, others may be waiting for my approval, but then I can just go in, either archive
> the post or approve it, or revise it and then approve it, or revise it and then archive it, so
> that I know that the wildcard slot will always be okay.

## The map (in the order the work flows)

| # | Part | What Lucas wants |
|---|---|---|
| 1 | Weekly slots | A set number of Wild Card slots each week |
| 2 | Idea pool | Ideas compete; more ideas than slots |
| 3 | Making schedule | On a schedule, the top ideas are always made |
| 4 | Made-post stock | About 10 made posts whenever he opens the pool: some approved earlier, some waiting for him |
| 5 | Review | Per post: approve, archive, revise then approve, revise then archive |
| 6 | Slot filling | Approved posts wait as a backlog and go into the slots they need to |
| Goal | | "the wildcard slot will always be okay" |

## What already exists that this can reuse (main, 2026-12-10)

- Calendar template slots per content type (`slot_source: template`, edit slots in the hub).
- Evergreen pools bound to the schedule (`lib/content-type/pool-binding.ts`): the top of the pool
  fills the next slot; made posts' bookings follow the pool's order; a drag only reorders.
- Pool screen row states: Idea, Making, Failed, Ready, Scheduled, Needs you, Published
  (`lib/content-type/pool-rules.ts`).
- Approval modes per type: Paused, Approval, Live (`docs/social-overnight.md` §Approval).
- Targeted Revisions (revise one part of a post, undo it), flag `revise`, on since 2026-11-03.
- Field Notes pool = best 30, admit only by beating the weakest (same shape as the card pool).

## Where this changes earlier decisions (flagged, not yet decided)

- IDEA.md §3: "1 post each day" and "$5 a day all-in". The stock of ~10 and weekly slots replace a
  fixed daily post; the spend rule needs restating.
- ideator.md decision 12: "No separate idea backlog. Losing ideas are dropped." Lucas now wants an
  idea pool where ideas compete.

## Decisions

1. **The stock of 10** (round 1, 2026-12-10). 10 is a target stock of made posts, approved or
   waiting for Lucas, not yet posted. Each night makes only enough to get back to 10, **at most 3
   posts a night** (Lucas: "At most 3 posts a night"). Spend follows what he archives and what the
   slots use; a full stock costs almost nothing that night. Replaces IDEA.md §3 "1 post each day".
2. **Ideas compete** (Lucas: "Yes"). Reverses ideator.md decision 12. Each night's brainstorm ideas
   stay in a ranked idea pool and are re-ranked against new ones; ideas tied to a moment leave
   when the moment passes (the cards' 7-day rule).
3. **Made posts carry a "good until" date** (Lucas: "Yes"), set when made. Past it, the post leaves
   the stock for the archive (still visible). Evergreen posts, approved or not, wait as long as
   needed. Approved posts fill slots in the order Lucas sets, as the other evergreen pools do.

4. **Nightly cap $7** (round 2; Lucas: "Ok, raise it to $7"). Rough night: trend + new cards
   about $1 every night; the idea step about $1 only on nights that make something; each post
   about $1–1.50. Replaces IDEA.md §3's $5.
5. **Approval always required; an empty slot is skipped** (Lucas: "Yes!"). An unapproved Wild Card
   post never posts. A slot with no approved post waiting posts nothing. The pool shows "Needs you"
   when approved posts don't cover the next 7 days of Wild Card slots.
6. **One content type on the existing pool screen** (Lucas: "Yes!"). Ideas tab = the idea pool;
   Made tab = the stock of 10 (approve, archive, revise); weekly slot count set in the calendar
   template like any type; the 30 cards stay behind the scenes. No new screen.

Already settled, carried over: the store moves from the laptop file to Supabase when Wild Card
runs on the server (ideator.md decision 17).

7. **Revise** (round 3; Lucas: "Yes"). A note on a frame, the caption or the whole post remakes only
   what the note touches (writer, composer, reviewer), with Undo, through the hub's Targeted
   Revisions registry (`lib/revisions/registry.ts`). About $0.10–0.80 a revise, outside the $7 night
   cap because Lucas started it.
8. **Approve/archive don't steer rankings in v1** (Lucas: "Not yet, agreed"). Every approve, archive
   and revise is logged with its card and idea; archive takes an optional one-line reason; the log
   feeds the critic taste test (G64).
9. **Seeded mode is in v1** (Lucas: "YES, include this. This is seeding a post and is necessary.").
   First test, local: "make a post about the game on our site, 'Real or AI?'". Lucas: "If seeding
   hasn't been set up at all for wild card yet, please interview me for that build."

10. **Local Real or AI test approved** (round 4; Lucas: "Yes to everything"): topic → idea → charter →
    post, about $2–3 under a $5 cap, given the game's link and its public facts, on a copy of the store.
11. **A seed carries** a topic (required), an optional link, an optional format (blank = the agent
    picks), optional notes or images. The link and notes are how a post about our own work gets its
    facts.
12. **A seeded post runs at once** (about 10–15 minutes), lands at the top of the Made tab, waits for
    approval like any post, counts toward the stock of 10 (that night makes one fewer), and spends
    from its own $5 cap, never the $7 night cap.

## The flow (stage 5, approved 2026-12-10; Lucas: "Yes")

Modelled on AI Drama Reels, the closest existing type (`lib/content-type/config.ts`: seedable,
nightly, pool ordered by rank, up to three a night). The one difference: Drama makes for the day's
slots; Wild Card makes to keep a stock of 10.

| Step | When | Who | Does | Hands on |
|---|---|---|---|---|
| 1 Trend + cards | every night | code, Haiku, Opus cards | pulls posts, judges the top 50, admits cards that beat the pool of 30 | card pool |
| 2 Ideas | same night, only when the stock is under 10 | Sonnet brainstorm, separate Sonnet critic | new ideas join the idea pool; the critic re-ranks the whole pool; passed moments leave | ranked idea pool (Ideas tab) |
| 3 Make | same night | Opus fact check + brief, architect, writer, composer, reviewer | the top ideas, up to min(3, 10 − stock), under $7; a charter that fails hands its turn to the next idea | made posts (Made tab, Needs you) |
| 4 Review | any time | Lucas | approve, archive (optional reason), revise then approve or archive | approved stock |
| 5 Slots | calendar | code | approved posts fill Wild Card slots in Lucas's order; past "good until" → archive; no approved post → slot skipped; Needs you when approved posts cover under 7 days | posted |
| Seed | any time | Lucas, the type's seed box | topic, link, format, notes → ideas → brief → post at once, own $5 cap | top of the Made tab |

13. **The flow above is approved** (round 5; Lucas: "Yes", then "Go").
14. **The night runs at 1:00 AM New York** on `helios-social-worker` (Lucas: "Yes"), after AI Drama's
    12:00 AM night and before Carousels at 3:00 AM.
15. **The idea pool keeps the best 20 ideas** (Lucas: "Yes"); "Make it" on any idea makes it now,
    like a seed, under the $5 seeded cap, through the pool's existing action.

16. **Single-photo publish path** (round 6; Lucas: "YES, Instagram absolutely needs a single-photo
    publish path!"): a plain image post in the Instagram publisher, frames converted to JPEG.
17. **Its own worker** (Lucas: "Yes it's own worker"): a `helios-wild-card` unit on
    `helios-social-worker`, like AI Drama, off until enabled.
18. **The build is approved** (Lucas: "Yes on this build"): contract first, five builders with one
    owner per file (schema/store, night stock + seeds, hub type + revise + seed images, single-photo
    publisher, worker + docs), about 15–25M tokens. Local only: no push, no VM deploy until Lucas
    has seen it. The engine is committed on its own branch first; the build starts from main.
19. **A starting backlog from the local posts** (Lucas: "I want to review all the posts that have
    been made locally by the wildcard system, and I want to be able to select which ones I think
    are good enough that they should be included in the pool of the first 10 wildcard posts … I'm
    only going to pick evergreen content … we're going to be leveraging the money that we spent
    making these posts locally."). Picker: `.wild-card/labs/Wild Card backlog picker 2026-12-10.html`
    (51 posts, 31 ideas). Build item: a one-time import of his picks into the stock as approved,
    evergreen posts.

Server side: a `wild_card` Supabase schema replaces the laptop store (decision 17); posts are spine
items like every type; the night runs on `helios-social-worker`.

## Seeded mode: what exists (checked 2026-12-10)

- Built: the ideator takes a seed (`scripts/wild_card_ideator.ts --seed`): brainstorm, critic and
  the Opus brief all read "Tonight's topic, from Lucas"; an idea may have no card on a seeded night.
  The generator accepts a brief with no card (`make-post.ts`).
- Missing: (a) a bridge from the ideator's `ideator.json` to the charter lab, which reads the
  inspiration lab's `nights/*.json`; (b) any knowledge of our own products: hub lookups cover news,
  Field Notes, Drama, trivia and events, not Real or AI, so a seed about our own work has no facts or
  materials unless the seed carries them; (c) anything in the hub (a seed form, where the post lands).

## Hub touchpoint map (read-only survey of main, 2026-12-10)

A new type touches about 40 places; most are exhaustive maps the compiler enforces once
`wild_card` joins the `Vertical` union (`lib/social-hub/types.ts:6`). The ones the compiler won't
catch, and the real gaps:
1. **No single-photo publish path.** `lib/social/overnight/meta.ts` only makes carousel children and
   carousels (2+ items). Wild Card makes photo posts, so publishing needs a plain image post. Frames
   are PNG; the publisher path uses JPEG.
2. **SQL CHECKs aren't type-checked**: `db/social_hub_schema.sql` (content_items, idea_adjustments,
   schedule, publish_attempts), `db/revisions_schema.sql:53`, `db/settings_standard_states.sql`,
   `db/media_library_schema.sql` run_kind. A missed one fails only at insert in production.
3. **If-chains over untyped refs**: `lib/social-hub/house.ts:203-360`, `lib/content-type/posting.ts`,
   approve-content's `allowed` list. A missed branch silently drops approve/publish/revise.
4. **The seed box takes text + one link** (`components/content-type/OneBoxSeedForm.tsx`,
   `social_hub.seed_requests`); images need a new upload and storage path.
5. **Cost logging**: Drama logs to its own `cost_events`; Field Notes on its `runs`. The cost page
   (`lib/social-hub/queries/costs.ts`, `cost-page/normalize.ts`) needs Wild Card rows either way.
6. **The pool screen has one list now, not Ideas/Made tabs** (`PoolScreen.tsx`: Pool | Settings);
   made ideas show inline with their post state. Decision 6's "Ideas tab / Made tab" maps to that
   one list.
7. Targeted Revisions for image posts: Carousels is the model (`lib/revisions/descriptions/carousels.ts`,
   per-slide parts, one-slide re-render).

## Seeded test result (2026-12-10, $1.96 of the $5 cap)

Seed: Lucas's words + the game's link + the facts confirmed on the live page. Store copy
`.wild-card/runs/seed-roa-1210/`; review page `.wild-card/labs/seed-roa-1210-post/Wild Card seeded -
Real or AI (mobile).html`.
- Ideas $0.68 (5 ideas; critic picked a CAPTCHA parody, borrowing a pool card's trick), charter
  $0.81, post $0.47. The bridge from `ideator.json` to the charter lab was a file copy (no code).
- The post: one photo, a CAPTCHA grid "Select all images with AI." with VERIFY. Caption accurate.
- 8 flags: two of the six tiles are grey icon placeholders and one is the wrong scene, because the
  photo finders found no stock photo. The game's own pictures were never offered. Build item: a
  seed about our own work must be able to carry its images (decision 11), and the generator must
  use them before any stock search.
- The post lab reserves $1.60 a post before starting; a cap under that stops it with $0 spent.

## Open questions

Round 4 answered. Next: the Real or AI test result, then stage 2 (each part's one-line job).

To propose at the inventory stage (defaults, Lucas confirms): the night run's clock time; the idea
pool's size; a charter that fails is replaced by the next idea, never retried in a loop.

## Lucas's backlog picks (2026-12-10)

Lucas picked picker numbers 1, 2, 3, 8, 11, 14, 17, 18, 20, 28 (the newest version of each idea).
Saved with their folders in `Helios-Hub-wildcard/.wild-card/backlog-picks-2026-12-10.json`, the
input for `scripts/wild_card_import_backlog.ts`.

| # | Post | Format | Flags | Round |
|---|---|---|---|---|
| 1 | A CAPTCHA parody inviting you to play Real or AI | photo | 8 (grey tiles) | seeded 12-10 |
| 2 | After a year of AI, our prompts just got more polite | photo | 0 | 12-10 |
| 3 | Six fill-in-the-blank chatbot prompts for thinking and deciding | carousel 8 | 0 | 12-10 |
| 8 | Chatbot vs AI agent: same request, different job | photo | 0 | 12-08 r7 |
| 11 | Which AI chatbot sites gained and lost ground in a year | carousel 4 | 1 | 12-08 r6 |
| 14 | Three times trusting AI went wrong, and why it happens | carousel 6 | 2 | 12-08 r6 |
| 17 | Musk, Wang and Altman put superintelligence in three different tenses | carousel 7 | 3 | 12-07 r5 |
| 18 | Four questions to ask before trusting an "AI beats GPT" chart | carousel 5 | 2 | 12-07 r5 |
| 20 | Apple brings CNN, BBC and AP reporting into Siri AI | photo | 0 | 12-07 r5 |
| 28 | Countries with the biggest share of people using AI | carousel 9 | 2 | 12-07 |

Decisions on the picks (2026-12-10; Lucas: "Ok sure to both of your recommendations. Regardless,
NONE of these posts have been approved yet. I'll need to approve or make recommendations"):

20. **The imported backlog lands as `waiting`, not approved.** Amends decision 19. Lucas approves,
    archives or revises each one in the hub like any other post.
21. **#1 Real or AI is remade** from the same seed once seed images are built, with the game's own
    pictures (about $0.50–2, approved); the remake replaces the grey-tile version in the import.
22. **#17 and #20 get `good_until` 2026-12-31** (about three weeks); the other eight are evergreen.
    Import list `Helios-Hub-wildcard/.wild-card/backlog-import-list.txt` (9 folders; #1 joins after
    its remake). The import script now writes `waiting`, takes `<folder> <date>` lines for
    good-until, and puts each post on the spine. Dry run checked 2026-12-10: 9 ready, 0 skipped.

23. **Pause follows the hub rule (D17/D18).** Lucas 2026-12-10: "No they shouldn't" (approved posts do not
    re-book themselves after Pause → resume). A post pulled by Pause, approved while Paused, or whose slot passed
    while Paused stays in the pool until a person places it; the automatic fill skips it.

Remake of #1 (2026-12-10, $1.76 all told): the seed path (runWildCardSeed, in memory) brainstormed a new idea ("Looked
closer… still wrong") and first drew a cartoon in place of the game photo: the architect set the uploaded picture on
the frame kit, which never took own pictures. Fixed in `takesOwnPicture` (frame-kit rows are offered the seed's
pictures; the vision pick decides). Re-made post uses today's real cloud photo, no flags; imported as the 10th waiting
post (--no-spine). The original CAPTCHA charter can't take game photos (its tiles name crosswalks, buses…): a CAPTCHA
with game photos needs a new charter written with the seed pictures in hand.

Lucas 2026-12-10: "it needs to be the captcha version. Get rid of this one." The "Looked closer" remake is archived
(review_log reason given). The CAPTCHA idea (original seed idea-1) was made again through makeOne with today's 5 game
pictures (about $3 across all remake attempts). Its plan named the uploads by number, which the vision pick can't
judge, so a new tool **Lucas's uploads** (`seed-uploads`, its capability note, in MAKEABLE_TOOLS) places an upload by
the number its row's how starts with: free, exact, no pick. The CAPTCHA post (5 game photos in the grid, VERIFY) is
the 10th waiting post. One flag: the VERIFY label's white on orange is about 3:1 contrast.
