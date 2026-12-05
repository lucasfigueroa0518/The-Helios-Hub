# Wild Card content strategy (draft)

*Started 2026-12-04. Decides whether a post's content fits us. High level and context-aware:
a short fixed part that changes rarely, plus a live part the agent reads fresh every night.
Must match the rest of the Social Hub and the reasons the page exists.*

## What the hub already says (sources, not decisions)

- **Page audience** (Explainers theme brief v6, 2026-11-29): curious 15–45s getting better at
  AI; non-technical but technically curious; not a business audience.
- **Helios** (`lib/social/captions/helios-context.ts`): forward-deployed AI engineers who build
  and ship; buyers are founders, marketing leads, operators, technical leads. Captions carry
  a light Helios line.
- **Voice** (`planning/Caption Voice/PLAN.md`): one shared voice, trustworthy first, warm.
- **Page purpose** (Lucas, 2026-12-02): partly research, testing whether an AI can build a page
  on its own.
- **Pillars** (what the page already posts): Text on Screen, Explainers, Carousels, Morning
  Download, Are you smarter than AI?, Real or AI?, Last Few Days, AI Events This Week, Field
  Notes, AI Drama Reels.

## Fixed part (Lucas's answers 2026-12-04 in bold)

| Section | Question it answers | Draft / status |
|---|---|---|
| 1. Why the page exists | What counts as winning, in order | **First: grow an audience that loves the page** (Lucas, 2026-12-04). That audience should then turn into **money, people and learning, all equally important**. Proof (a hands-off AI page as a case study) was not chosen. **No quotas or forced mixes:** each night Wild Card makes the best post it can; personal posts, new experiments and the goal mix happen naturally. A post can serve Helios's business audience too when it's genuinely good for both. |
| 2. Who it's for | One audience for the whole page? | **Same as the page:** curious 15–45s getting better at AI, non-technical but technically curious. Wild Card reaches further through moments and formats, not other targets. |
| 3. The promise | Why someone follows us, in one sentence | **"The most fun, trustworthy way to keep up with AI and get better at it."** |
| 4. Wild Card's job | What Wild Card does that the pillars don't | **The page's playful, timely side:** rides cultural moments and proven formats, and shows the people behind the page. **We take a post's trick, subject, format or structure, never the post itself: ours stands on its own.** *(Lucas, 2026-12-05.)* |
| 5. Our lens | Must every post connect to AI? | **Yes, lightly:** every post passes through AI and the world it's changing ("Your ChatGPT Wrapped", not plain Wrapped). |
| 6. Off limits | What we never post | **Seven rules, below** |
| 7. Voice and look | How we sound and look | Shared voice + Helios design system (settled elsewhere). **We're optimistic about AI and what it lets people do. Whatever a post borrows, everything we design uses our colors and type.** *(Lucas, 2026-12-05.)* |

## Live part (read fresh every night)

- **Moments:** no calendar (Lucas, 2026-12-04: not reliable). A moment is alive when a post
  playing on it is recent (see `usability-judge.md`).
- **What we just posted:** every pillar's last ~14 days, so Wild Card doesn't repeat them.
- **What's working:** our own recent analytics.
- **What's happening:** the news and trends the bank picked up this week.

## Off limits (agreed 2026-12-04)

Built from rules the hub already enforces, so Wild Card matches the rest of the page.

**Never** (a post that does any of these is out, whatever its score):

1. Mocks a person for who they are, or punches down at people a story hurts.
   *(Memes off_limits gate, `lib/memes/judges.ts`.)*
2. Takes a partisan political side. Politics and regulation appear only when AI is the
   subject, stated as fact. *(Memes writer, `lib/memes/writer.ts`.)*
3. Jokes about violence, weapons, death, crime victims or sex. *(Memes off_limits gate.)*
4. Names or shows a private person. Public figures, companies and products are fine; a
   private person's name or handle in a screenshot is cropped out. *(AI Drama brief,
   `lib/real-case/render/brief.ts`.)*
5. States a claim about a real person or company that we haven't checked. *(Truth check.)*
6. Reads as an unpaid ad for someone else's product. *(Memes ad_copy gate.)* Recommending a
   tool because it genuinely helps is fine; paid brand deals are labeled.

7. Builds on a death or tragedy, even respectfully (e.g. a celebrity tribute). Not our lens,
   and from a brand it reads as using grief for engagement. *(Lucas, 2026-12-04.)*

**Not copied:** the comment bot's broader "controversial" list (environment, religion, race,
gender, immigration, poverty, war). It's a rule for replying safely; here it would block fair
AI subjects like AI's energy use or AI and jobs. *(Lucas, 2026-12-04.)*
