# Case study brief: "A Note on Helios Tech"

For: the Helios Group website (`FIGMAHELIOSWEBSITE`), new page at `/case-studies/helios-tech`.
Numbers pulled 2026-12-09 from the production database (read-only). Stamp the page "as of December 2026".

> **This brief is internal.** Section 6 lists things that must never appear on the page. Don't paste
> this file, or any hub code, prompt or screenshot, into the website repo's public folders.

---

## 1. The one-line story

In 2025 we built content systems for 21 companies. Then we built a social media department that runs on its own: 44 AI agents read the internet every day, write, design, voice and edit minute-long videos, and hand a human editor finished work to sign off.

The page should leave a visitor thinking two things: "that's a lot bigger than I thought an agency could build," and "I have no idea how they did it."

---

## 2. How case studies are built on the site today (match this)

Pages live in `src/app/pages/*CaseStudyPage.tsx`; the index card comes from `src/data/caseStudiesData.ts`; the route goes in `src/app/routes.tsx`.

The pattern the existing four pages share (The Source is the closest template, MARTy is the closest in tone):

- **Dark hero** (`bg-neutral-950`): back link "All Case Studies", orange eyebrow (`#FF5E1A`, `text-sm font-bold tracking-[0.2em] uppercase`), huge H1 in `font-heading`, one-line subtitle, then a **3-stat row**.
- **"The Full Story"** in white: short problem → solution prose, plus **tag pills** for what was built.
- **Highlight sections** with a green eyebrow (`#138510`), H2, two paragraphs.
- **Media**: tabbed gallery with a lightbox, and a dark section with a `<video>` and a **stats bar** under it.
- **Closing CTA**: "Book a Call" to `CALENDLY_BOOKING_URL`.
- `motion` fade-up on scroll everywhere; respect `prefers-reduced-motion`.

Index card entry:

```ts
{
  slug: "helios-tech",
  title: "A Note on Helios Tech",
  description: "In 2025 we built content systems for 21 companies. Then we built a social media department that runs itself.",
  image: "/images/case%20studies/thumbnails/helios-tech-thumbnail.webp",
  client: "Helios Group (internal)",
  tag: "Product",
}
```

Put it **first** in the array. It's the flagship.

The site's SEO agent only reuses claims from `docs/seo-aeo/approved-claims.json`. Add the page's headline numbers there so blog posts can cite them.

---

## 3. Page outline

### 3.1 Hero
- Eyebrow: `Case Study · Helios Tech`
- H1: **A Note on Helios Tech**
- Subtitle: *We built a social media department that never sleeps.*
- **The three spotlight stats** (hero stat row; repeat them big at the top of the stat wall in 3.5):
  - **44** AI agents
  - **99,900** AI decisions a month
  - **∞** content (render the infinity sign as the number). Small note under it: *We can throttle output to whatever a brand needs.*

### 3.2 Chapter 1: 2025, the content systems
Short, proud, **strictly past tense**. Those client projects are finished; nothing here should suggest they're still running or that we still support them. In 2025 we built modular content systems: brand-trained engines that turned one input into a steady stream of on-brand posts, photos and ads. We were **among the first** to build them, and we built them for **21 companies** (link out to The Source and Local Boy as proof). Don't write "first to market."

Avoid present-tense wording such as "our clients use," "powers," "still running," or "ongoing." Say "we built," "we delivered," "they used."

### 3.3 Chapter 2: we set our sights higher
One paragraph and a row of tag pills: **Email outreach · CRM & relationship management · Paid advertising · Client dashboards · Project tracking**. Say these exist and that we run our own client work on them. No screenshots, no detail. The point is "there's a lot more here," which also sets up the CTA.

### 3.4 Chapter 3: the Social Hub (the main event)
Turn to the dark section here. What it is, in outcome language only:

- It runs on its own, every day and overnight. It finds what's happening in AI and tech, decides what's worth a post, and makes the post.
- It **adapts to what's trending**. It watches what's taking off and changes what it makes to fit.
- It makes **real videos**, not clips: story-driven reels around a minute long, written, voiced, scored with sound and music, and edited.
- **Every post passes a human editor.** The machine proposes; a person approves. (This matches the site's own line: "preserve human judgment.")

### 3.5 "By the numbers" (the stat wall)
Big numbers, each with one plain-English line under it. Pick 6 to 8 from section 4. Suggested order: volume → reading → judgment → craft → quality.

### 3.6 "What it makes" (content previews)
Tabbed gallery, same component pattern as The Source, but with **9:16 video tiles** (muted autoplay loop, tap to unmute, lightbox on click). Tabs:

1. **AI Drama**: one-minute mini-documentaries about real moments in the AI world.
2. **Explainers**: one-minute reels that make an AI idea click through an everyday analogy.
3. **Wild Card**: original posts the system thinks up from scratch. No template.
4. **Games**: Real or AI, Are You Smarter Than AI? (trivia), Guess the Number.
5. **Daily**: Morning Download stories, Last Few Days, Field Notes, carousels.

Candidate files (latest reviewed cuts; pick your favourites and compress for web):
- `Content Review 2026-11-29/revised/`: `drama-ukraine.mp4`, `drama-tesla.mp4`, `drama-catfish.mp4`, `drama-ceo-chair.mp4`, `explainer-encryption.mp4`, `explainer-overfitting.mp4`
- `Content Review 2026-11-27/`: `rosewood-dinner-ai-drama.mp4`, `attention-v15-gate.mp4`, `embeddings-no-captions.mp4`
- Static frames for the games and daily tabs: `Content Review 2026-11-08/5 Guess the Number/`, `6 Free vs Paid/`, plus fresh exports of Real or AI and trivia.

Preview rules:
- Use **only published or publish-ready cuts**. No lab versions, no file names with `v15`, `gate`, `fixed` showing anywhere.
- Strip anything that shows the hub's interface, scores, checklists or settings.
- Drama reels name real companies and people. That's fine on Instagram. On our own site, prefer reels whose subject is public news, and skip anything that could read as a claim we'd have to defend.

### 3.7 "44 agents" (the definition section)
A short section that makes the number credible without opening the box.

- One-line definition on the page: *An agent is an AI with a whole job, not a single task. It takes in what's happening, decides how to do the work, and does it on its own.*
- Then the count by format, **numbers only, no role names**:

| Group | Agents |
|---|---|
| **Across the whole hub** (finds the news, ranks it, finds photos, keeps the photo library, picks news images, finds video, checks finished posts, writes captions, answers comments, makes your edits) | 10 |
| AI Drama | 9 |
| Explainers | 5 |
| Trial reels | 4 |
| Games & trivia | 3 |
| Field Notes | 3 |
| Morning Download, Real or AI, memes (2 each) | 6 |
| Wild Card, Carousels, AI Events, Last Few Days (1 each) | 4 |
| **Total** | **44** |

The hub-wide group can carry those plain job names on the page, since they say what gets done, not how. Keep format agents as numbers only; their job names stay internal.

The classification logic lives in `AGENT-COUNT.md` (internal, beside this brief). The website repo keeps its own cleaned copy; see the build checklist.

### 3.8 "And that's one wing of the hub"
Two sentences that allude to the rest: the same hub runs our outreach, relationship management and paid-media work for clients. "We build the tools we use, and we use them on your account." Lead into the CTA.

### 3.9 CTA
Reuse the existing block. Suggested copy: **"Want a system like this working for your brand?"** / *We build AI systems that do real work, then run them for you.* → Book a Call.

---

## 4. The numbers (verified, with caveats)

All counts come from the hub's own logs. Windows differ because the logs started at different times. Round down on the page.

| Use on page | Raw figure | Window | Plain-English line |
|---|---|---|---|
| **44 AI agents** ⭐ | 10 hub-wide + 34 format agents. Each is an AI with a whole job, counted once however many steps it takes. Single-step AI calls (about 140 roles in all, most of them steps), generators, plain software and non-social tools are **not** counted. Full logic and status caveats: `AGENT-COUNT.md`. | as of 12-09 | "A newsroom, a writers' room and an art department, run by software." |
| **99,900 AI decisions a month** ⭐ | 99,941 logged AI calls in the last 30 days. December is on the same pace: 29,583 in its first 9 days. | 11-09 → 12-09 | "About 3,300 a day. One every 26 seconds, day and night." |
| **∞ content** ⭐ | The output limit is a setting we choose, not what the system can make. | — | "We can throttle output to whatever a brand needs." |
| **138,000+ AI decisions since September** | 138,545 calls | 09-21 → 12-09 | Optional; use if you want a "since launch" figure. |
| **7,352 decisions in a single day** | Peak day, 2026-11-24 | — | "Its busiest day so far." |
| **314 million tokens processed** | 314,032,663 (a floor: one pipeline logs input only) | since 09-21 | "Roughly 235 million words, about 2,600 novels' worth of reading and writing." |
| **~54 novels a day** | 196M tokens in 30 days ≈ 147M words ÷ 90k words per novel ÷ 30 | last 30 days | The most mind-bending supporting line. Put it first after the three spotlight stats. |
| **1,500+ sources** | 1,538 distinct sources across 43 feeds, 25,019 fetches | 11-10 → 12-09 | "It reads more of the internet each morning than a newsroom." |
| **15,000 stories read in a month** | 15,074 items | 11-10 → 12-09 | "About 500 a day, every one judged for whether it's worth a post." |
| **51,000+ editorial calls on what's actually new** | 51,589 same-story judgments | 11-10 → 12-09 | Keep it vague like this. Don't explain what the judgment is. |
| **8,500+ post ideas developed** | reel ideas 2,899 + story candidates 2,737 + AI-events pool 1,396 + Field Notes tips 1,013 + drama story bank 405 + explainer topics 114 | to date | "A standing bench of ideas, so it never runs dry." |
| **362 trending sounds tracked** | 8,669 sightings of 362 trending audio tracks | to date | Proof of "adapts to trends." |

### Numbers to leave off the page
- **Audience numbers** (views, followers). They're early and small next to the machine numbers; they'd undercut the story. Add them in a later update once they're big.
- **Cost** (total spend, cost per reel). It's impressive but it's pricing intel, and it tells a competitor how lean the system is.
- **Anything about approvals or review outcomes** (approval rate, items approved or rejected). Human approval hasn't started yet, so the review records aren't real decisions. Say only that a person signs off before anything posts.

### About the "44 agents" claim
The full definition, rules, list of 44 and status caveats are in **`AGENT-COUNT.md`** (internal). In short: an agent is an AI with a whole job a person could hold. Steps inside a job don't count. Every format has at least one agent. Lab builds and agents that don't log their runs are counted but flagged.

---

## 5. Voice and copy notes

- Confident, plain, specific. Numbers do the bragging, so adjectives can stay quiet.
- Talk about **what it does**, never **how**: "it reads," "it decides," "it writes," "it checks its own facts," "a human signs off."
- Short sentences. One idea per paragraph.
- No model names, vendor names or tool names anywhere: not Claude, not OpenAI, not any voice or video vendor.
- Run the final copy through the `humanizer` skill before shipping.

---

## 6. Never reveal (the page must pass this list)

Anyone trying to rebuild the hub should leave with nothing usable.

- **Architecture**: workers, servers, schedules ("overnight," "every night at 10" is too specific), databases, queues, how formats share a pipeline.
- **Agent roles and stages**: no names or job titles for individual agents (the only exception is the plain hub-wide job list in 3.7) (writer, critic, judge, gate, director, first viewer…), no order of steps, no "draft → check → fix" loops, no counts of checks or retries.
- **Models and vendors**: which models, which tiers, where cheaper models are used, any provider names.
- **Methods**: how trends are detected, how stories are grouped or scored, how ideas are picked, how analogies are chosen, story structures (beat counts, openers, closes), visual-style rules, sound rules.
- **Prompts** in any form, including paraphrases or "our agents are told to…"
- **Interfaces**: no screenshots of the hub, review screens, dashboards, logs or settings. Content only.
- **Economics**: cost per reel, cost per day, budgets and caps.
- **Failure stories** that explain a fix ("we noticed X so we added a check for Y"). They're great in a talk and leak the design here.

Quick test for every sentence: *Would this help someone build it, or only help them believe it?* Keep only the second kind.

---

## 7. Build checklist (website repo)

1. `src/app/pages/HeliosTechCaseStudyPage.tsx`, copied from `TheSourceCaseStudyPage.tsx` for the hero, gallery and lightbox scaffolding.
2. Route `case-studies/helios-tech` in `src/app/routes.tsx`.
3. Card entry (section 2), placed first in `caseStudiesData.ts`, plus a thumbnail at `public/images/case studies/thumbnails/helios-tech-thumbnail.webp`.
4. Web-compressed video previews (H.264, ~2–4 MB each, with poster frames) under `public/images/case studies/helios-tech/`.
5. Headline claims added to `docs/seo-aeo/approved-claims.json`, stamped "as of December 2026".
6. **Store the agent-count logic durably in the website repo:**
   - Copy `WEBSITE-AGENT-COUNT-NOTE.md` (beside this brief) verbatim to `docs/case-studies/helios-tech-agent-count.md` and commit it with the page.
   - In `docs/seo-aeo/approved-claims.json`, give the "44 AI agents" claim a pointer to that file and the "as of December 2026" stamp.
   - Add a comment beside the stat in `HeliosTechCaseStudyPage.tsx`: `// Count + logic: docs/case-studies/helios-tech-agent-count.md`.
   - Don't copy `AGENT-COUNT.md` or this brief into the website repo. They name internal roles.
7. A final read of the live page against section 6.
