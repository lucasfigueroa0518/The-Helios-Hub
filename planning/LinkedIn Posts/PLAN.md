# LinkedIn Post Agent — living plan

Method: Bald-Eagle-Iteration. Stage 1 (Align) in progress, started 2026-11-08.
Lucas decides; this file records his words and the decisions as they're made.
Prompts are not edited during alignment. All edits happen in a single build.

## Goal (Lucas's words)
"We're building an agent to create great linkedin posts for us."

## Inputs we have
| Input | What it is | Notes from first read |
|---|---|---|
| `Build You Marketing Playbook.pdf` | 43-page "Founder's LinkedIn Blueprint" by Jake Ross & Ryan Lytle (Build You Marketing) | "EXTREMELY IMPORTANT, THE FOUNDATION FOR EVERYTHING." It contains the 4-part formula (Hook / What / Why / Conclusion), the **4 archetypes** (Storytelling, Thought Leadership, Milestone, Networking), each with best practices and a section-by-section breakdown, plus photo rules (never 2 photos; 1 vertical or 3) and an FAQ (timing, cadence, personal page over company page). |
| `Jake_Ross_…/` | 30 posts + metrics CSV + screenshots | Jake wrote the handbook, so these posts show the handbook applied. |
| `Ryan_Lytle_…/` | **20** posts + metrics | Ryan is Jake's co-founder and uses the same house style. |
| `Mateo_Acosta-Rubio_…/` | 30 posts + metrics | His voice is different: lowercase, raw, founder in the trenches. He has the highest engagement in the set. |

**Count:** 80 posts, not 90. Two are duplicates: Jake #1 reposts Ryan #02, and Jake #5 has the same text as Ryan #04. About 10 more are reposts or shared-article stubs under ~60 words. That leaves roughly 65 usable original posts.

**Engagement pattern (first pass, still raw):** the top posts are stories and milestones with concrete stakes and numbers, tagged people and a carousel or a single strong photo. Tips-style thought leadership about LinkedIn sits at the bottom (14–34 reactions). This is confounded by audience size and topic.

## System map (in the order the work flows)
1. **Foundation knowledge:** the handbook (craft) and the post corpus (examples plus engagement).
2. **Interviewer:** a conversation with us. It keeps a durable Helios memory (story, who we are, what we do, why), and per post it asks about recent events.
3. **Idea Generator:** reads the memory, any guidance on what the post should be about, and recent posts. It maps the idea to one of the 4 archetypes and writes a brief built for the Writer.
4. **Writer:** uses the handbook's craft and a voice learned from the corpus to write the post, then suggests a photo.
5. **Photo suggestion:** searches the photo bank's metadata and descriptions, then makes a low-cost vision call on the shortlist.
6. **Post log:** records what we drafted and posted, so the Idea Generator avoids repeats. It is manual for now. The LinkedIn API is not needed yet.
7. **Product shell:** where the system runs (local Claude Code, Claude chat skills, or a hub chat page).

## Lucas's open threads (from his first message)
- **Shell:** local or hub? If local, the options are the Claude Code desktop app as a long-running prototype or skills in Claude chat. If hub, it needs a chat UX, and the hub has no chatbot yet.
- **Memory shape (my reading of a dictated passage; to confirm):** durable memory as a fixed, short-to-medium prompt that is always loaded. On top of that, the Interviewer raises timely, post-specific things in the moment. Lucas also mentioned "open source repos", which I read as checking existing open-source patterns for interviewer and memory agents.
- **Recent posts:** the Idea Generator should see what we recently wrote or posted. The LinkedIn API is probably not needed: "I just need to kind of write one LinkedIn post… I can myself put it up."
- **Photos:** reuse the photo bank planned for the Field Notes content type. The Writer searches metadata and descriptions, then makes a low-weight vision call to recommend a photo.

## Findings so far
- **LinkedIn API (from current knowledge; recheck before relying on it):**
  - Posting to your own profile is self-serve: the "Share on LinkedIn" product with the `w_member_social` scope, available with no review.
  - Reading your own posts and their analytics is not self-serve. It needs Community Management API access, which means an application, a verified legal entity, an app dedicated to that product, and weeks of review that are often denied for small teams.
  - Conclusion: skip the API for now. Use a manual "posted" log: paste the final text or URL, and add reactions later if you want.
- **Photo bank:** the repo has no Field Notes code. The existing `media_library` (Social Hub D49) holds vetted public and news photos for carousels and Stories, not Helios's own photos. A bank of Helios's own photos would be new, or it is being built elsewhere.
- **Voice vs craft:** the 80 posts are three other people's voices. The Writer can learn craft and structure from them. To sound like *us*, it needs our own voice source.
- **Example pollution risk:** putting 65 example posts into the Writer's prompt pulls every draft toward copying them (topics, phrases, Babson references). The safer default is to distill them into principles, keep exemplars outside the prompt, and decide deliberately when (or whether) any are shown.

## Decisions
| # | Decision | Lucas's words (2026-11-08) |
|---|---|---|
| L-1 | **One "Helios voice for LinkedIn"**, blended from Ryan, Jake and Mateo. It is used for Lucas's posts, Tommy's posts and collab posts. No personal writing samples are used as a voice source. The corpus is now **both** the voice source and the craft examples. | "the voice that we want to use for LinkedIn is the voice that learns from Ryan, Jake, and Mateo… they have just found this way of writing that is human on LinkedIn… we can call it the Helios voice" · "I'm also personally okay with making that my voice" · "used for my posts and for Tommy's posts, and… any collab posts" |
| L-2 | **Build here first.** Prompts and memory live as plain files and run as Claude Code skills. A move to the hub comes later. | "Agreed, lets build it here first." |
| L-3 | **The Field Notes photo bank is on Tommy's machine and not in production yet.** The photo step is designed so it can plug into the bank later. The hub will eventually be able to tap into it. | "it's going to eventually be part of the hub and that we will be able to tap into it, but at the moment, that all hasn't been pushed to production" |

| L-4 | **Voice surface:** the core is the traits all three share (short lines, concrete numbers, a specific moment, honest stakes, credit to people). It uses standard capitalization so it fits both profiles, and borrows Mateo's rawness and self-deprecation, not his lowercase. | "agreed" |
| L-5 | **HARD RULE: the Writer never invents a detail.** Anything an archetype needs that the brief lacks goes on a gap list. The Interviewer asks Lucas, and only then does writing start. | "YES, A HARD RULE." |
| L-6 | **The Idea Generator offers 2–3 angles** (each with archetype, draft hook and why it's worth posting). Lucas picks. It may say an idea isn't strong enough yet and what would make it stronger. | "Yes, agreed." |
| L-7 | **Memory shape:** a fixed, short-to-medium profile that is always loaded, plus in-the-moment questions specific to the post. | "Yes that's what I meant." |
| L-8 | **"Open source repos"** means GitHub repos that could help with the infrastructure we need to build. | "open source repos on github that may help with the infrastructure we'll need to build for this" |

**What L-1 implies:**
- The voice is shared, but the facts are personal. Memory needs a shared Helios layer plus a per-person layer for Lucas and for Tommy, and every brief names which author's profile it is for.
- The three sources disagree on some surface traits (Mateo writes in lowercase with few emoji; Jake and Ryan use standard case with 👇 and →). The blend has to choose these deliberately.

## Stage 2 draft: one-line responsibilities (proposed, not yet agreed)
| Part | Responsible for | Reads | Must never |
|---|---|---|---|
| Voice guide (file, built once) | How the Helios voice sounds: traits distilled from the ~65 usable posts, weighted by engagement | the corpus + metrics | carry topics, names or phrases from the friends' lives |
| Craft guide (file, built once) | The handbook distilled per archetype: structure, best practices, photo rules | the handbook | restate voice rules |
| Interviewer | Getting true, specific raw material: durable memory updates plus this post's facts (the moment, dialogue, numbers, people to tag) | memory, the brief's gap list | pick the archetype or write post text |
| Idea Generator | Choosing what is worth posting and how: angle, archetype, and the brief | memory, guidance, post log, craft guide (archetypes + "is it worth posting" tests) | write post prose or invent facts |
| Writer | Turning the brief into a post in the Helios voice, plus a photo brief | brief, voice guide, craft guide | invent a detail not in the brief |
| Post log | What we drafted and posted, by author and date | — | — |

| L-9 | **Stage 5 flow approved** as drawn below. | "yes this works" |
| L-10 | **Memory writes:** at the end of an interview, the Interviewer shows a short list of proposed additions or changes and writes them only on Lucas's yes. | "yes taht's great" |
| L-11 | **Stage 3 research approved.** Findings and proposed principles are in `research.md`. | "Yes go ahead" |

| L-12 | **Research principles:** keep I-1 to I-5, W-1 and W-2. **G-1 is cut.** The Idea Generator leans toward the archetype that best fits the idea, not toward rotation. | "Get rid of G-1. The idea generator should lean towards whichever archetype is most apt for the idea." |
| L-13 | **Exemplars at write time:** the Writer sees 2 top-engagement posts of the same archetype, on a topic different from the brief, labeled "rhythm only, not content". Its self-check fails any draft that shares a distinctive phrase or detail with them. | "Agreed with your recommendation" |
| L-14 | **Files live in this repo.** The skill is in `.claude/skills/linkedin-post/`; knowledge, memory and the log are in `linkedin/`. Nothing is committed until Lucas approves a real post. | "Yup" |

Stage 4 (Inventory) is skipped: everything is new and nothing existing is replaced.

## Stage 5 draft: the process (proposed, not yet approved)
```
/linkedin-post [guidance] [author: lucas | tommy | collab]
  │
  ▼
① Interviewer (main chat, talks to you)
    loads memory (helios + author) + post log
    asks about recent events / what this post is about
    proposes memory updates ──► you approve ──► memory/*.md
  │  intake.md
  ▼
② Idea Generator (fresh subagent, sees only its inputs)
    2–3 angles: archetype · draft hook · why it's worth posting · gap list
  │
  ▼
③ You pick an angle ──► Interviewer asks that angle's gap questions
  │
  ▼
④ Idea Generator (fresh subagent) ──► brief.md (complete; no open gaps)
  │
  ▼
⑤ Writer (fresh subagent, sees brief + voice + craft only)
    ──► draft.md: post + photo brief
  │
  ▼
⑥ Your notes ──► Writer revises (fresh subagent: brief + draft + notes)
  │
  ▼
⑦ "posted" ──► log.md (author, date, archetype, angle, final text)
```

| Step | Reads | Responsible for | Hands on |
|---|---|---|---|
| ① Interviewer | memory (helios + author), log, your guidance | true, specific raw material; durable memory, written only on your yes | `intake.md` |
| ② Idea Generator: angles | intake, memory, log, craft guide (archetypes + worth-posting tests) | what is worth posting, its archetype, what's missing | 2–3 angles with gap lists |
| ③ Interviewer: gaps | the chosen angle's gap list | filling every gap with your real answers | answers appended to intake |
| ④ Idea Generator: brief | intake + chosen angle | a brief the Writer can execute with no guessing | `brief.md` |
| ⑤ Writer | brief, voice guide, craft guide | the post in the Helios voice + photo brief; nothing invented | `draft.md` |
| ⑥ Writer: revise | brief, draft, your notes | applying your notes | new `draft.md` |
| ⑦ Log | the final text | memory of what we've posted | `log.md` |

**Photo brief now, photo pick later:** the Writer outputs a layout (1 vertical or 3, never 2) and, for each slot, its subject, people, setting and mood. Once the Field Notes bank is reachable, those fields become the search query: shortlist by metadata, then a cheap vision call on 3–5 thumbnails.

**Why subagents:** the Idea Generator and Writer start fresh, so they see only their inputs. That keeps each role to its own job and makes the no-invention rule enforceable: the Writer can't borrow a fact it was never given. This runs on Claude Code credits, not the Claude API, so Rule 1 doesn't apply.

| L-15 | **Exemplars never borrow another archetype.** If fewer than 2 qualify, the brief lists only those that do, or none. | "The networking archetype should not borrow a storytelling post." |

| L-16 | **Exemplar ranking is normalized:** each post's reactions are divided by its author's median, using the new `vs author median` column in `exemplars.md`. | "Yes, normalize this." |
| L-17 | **The Writer weighs exemplars least.** Its order of authority is hard rule > brief > craft > voice > exemplars. Exemplars only illustrate how the principles look on the page. It builds from the principles and structure, follows the guide whenever an exemplar points another way, and treats a post that reads like an exemplar as a failure. | "explicitly tell the writer to not weigh the examples heavily… focus on the principles and structure of the writing instead of the example itself… its other directions are maybe even more important than the examples" |

| L-18 | **The positioning doc is linked and authoritative** for what Helios does and for whom. The Interviewer and the Idea Generator read it, memory doesn't copy it, and `helios.md` carries a 2-line conservative summary of it. | "Sure, you can link it. Also just use it to draft a couple conservative lines for the helios.md file." |
| L-19 | **Lucas's milestone history is in `helios.md` → Origin story** as background. Two dates were flagged as out of order. | "just good background knowledge to have about Helios" |
| L-20 | **Foundations check, every session:** any empty section in `helios.md` or the author's file triggers an offer of a short foundations interview covering only those sections. This replaced the old "memory is empty" trigger, which the seeded history would have switched off. | Lucas asked how the Interviewer knows it's the first time |

## Build status (2026-11-08)
**Stage 6 (contract and build): done.** `CONTRACT.md` is in this folder. Files built:
- `.claude/skills/linkedin-post/SKILL.md`
- `linkedin/prompts/{interviewer,idea-generator,writer}.md`
- `linkedin/knowledge/{craft,voice,exemplars}.md`, where voice and exemplars were distilled from 58 usable posts by one agent using measured rates
- `linkedin/memory/{helios,lucas,tommy}.md` as empty templates
- `linkedin/posts/log.md`

**Stage 7 (integrate): done.**
- My own lens pass fixed 4 conflicts between voice and craft.
- A fresh reviewer found 3 must-fix, 10 should-fix and 6 nits. All were applied:
  - `notes.md` with N# sources
  - the gap loop capped, and "unknown" closes a gap
  - `angles.md` added to the brief step's reads
  - step names instead of numbers
  - "the person" instead of "Lucas"
  - the Avoid check and the thin-sections line
- The script cross-check passes: every referenced path and all 58 exemplar paths exist.
- The fixes have not had a second fresh review.

**Still open:**
- **Carousel finding.** 3-photo posts appear in 10 of 19 top posts against 1 of 19 bottom ones. That points to a craft change: prefer `3` when real photos exist. Lucas decides.
- **Networking exemplars.** Only 2 networking exemplars exist, so the storytelling fallback covers the gap.

**Stage 8 (run):** Lucas runs `/linkedin-post` himself. It uses Claude Code credits only, with no Claude API calls.

## Questions asked
- 2026-11-08 Q1 whose voice/profile · Q2 shell · Q3 photo bank (answered → L-1..L-3)
- 2026-11-08 Q4 voice surface choices · Q5 no invented details / gap loop · Q6 angles: pick vs offer (see chat)
- Still open: the memory-shape reading and what "open source repos" meant (not yet confirmed)
