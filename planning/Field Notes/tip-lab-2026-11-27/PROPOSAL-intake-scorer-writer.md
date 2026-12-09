# Field Notes: intake, scorer and Writer changes (draft for approval, 2026-11-27)

These changes come from two lab rounds. Batch 1 averaged 3.2 and batch 2 averaged 5.9; free apps and creative skills averaged 7.7. Nothing here is built yet. All wording below needs your approval before anything ships.

**What the ratings say we post:** free things a person can get and use today (open-source apps, repos, skills, prompts) that help them make things, build things or get work done.

**What we don't post:**
- product updates and changelogs
- advice with nothing to get
- developer plumbing
- business-operations advice
- adverts for paid products
- tips that only apply outside the US

---

## 1. Intake sources (`lib/field-notes/sources/registry.ts`)

### Drop: 10 sources, about 330 of the 1,166 items now in intake
| Source | Why |
|---|---|
| claude-code-changelog (175), codex-changelog (86), copilot-changelog (34), cursor-changelog, gemini-cli-releases, claude-api-release-notes | Developer product updates. Every one rated 1–4. |
| claude-prompting-guide, openai-prompting-guide, gemini-prompting-guide, claude-code-best-practices | Advice with nothing to get. Rated 1–2. |

I'd keep the consumer app feeds (Claude and Gemini app release notes, the Google blog, Workspace updates). They produced the "Google calls stores" tip (9) and Gemini Tasks (6). The new scorer decides which of their items get through.

### Add: 4 GitHub searches (tested today; results below are from the live API)
| New source | Query | What it found today |
|---|---|---|
| gh-ai-alternatives | `alternative in:description topic:ai stars:>500`, pushed in the last 60 days | 31 repos: VoiceStudio (ElevenLabs alternative), meetily (Granola alternative), openmotion (CapCut alternative), open-pencil (Figma alternative), FluidVoice dictation |
| gh-new-ai-alternatives | the same search, created in the last 60 days, `stars:>100` | 37studio (Buffer and Opus Clip alternative), better-vault (NotebookLM alternative) |
| gh-local-first-ai | `topic:local-first topic:ai stars:>300` | 57 repos: genoffice (free AI office suite), Dayflow (automatic work journal), screenpipe, paperless-ai |
| gh-claude-skills | `topic:claude-skills stars:>300` | 235 repos: marketingskills, obsidian-skills, scientific-agent-skills, archify |

Seven of the nine tips you rated 9 would have come from searches like these. Two of them (NeonClipping, huashu-motion) were already in our intake. The new searches bring in some developer repos too; scoring filters those out.

---

## 2. Scorer: `field-notes-score@4` (`lib/field-notes/sources/questions.ts`)

### What changes
| | Now (@3) | Proposed (@4) |
|---|---|---|
| Gates (a fail scores 0) | about_ai | about_ai, **us_reader** (new) |
| Scored, with weights | value 1, concrete_result 1, single_subject 1, lesser_known 0.75, past_basics 0.75 | **free_to_use 1.5** (new), **maker_use 1** (new), value 1, concrete_result 1, lesser_known 0.75 |
| Removed from the score | | single_subject: skill packs scored 8–9 but fail it. past_basics: it didn't track your ratings. |

Tags (leaf, want, tier, the four purposes and new_enough) stay as they are. stay_current keeps its 0.5 weight.

### New question wording
**free_to_use** (scored, weight 1.5)
> Is the main subject something the reader can get and use today for free: an open-source repository, a free app or extension, an agent skill, or a prompt they can paste?
> - **true:** The reader can get it at no cost and start using it, even if setup takes a few steps.
> - **false:** It is a paid product or a feature of one, an announcement or update, a study or opinion, or advice with nothing to get.

**maker_use** (scored, weight 1)
> Is its main use helping a person make, build or get work done (writing, video, audio, images, design, slides, studying, research or organizing their work), rather than developing or running software, or running a business?
> - **true:** A person would use it on their own work or creative projects.
> - **false:** Its main use is software development, infrastructure, running agents, or business operations such as customer service, sales or compliance.

**us_reader** (gate, threshold 0.5)
> Would a reader in the United States be able to use it and get its value?
> - **true:** It works for, or applies to, a reader in the US.
> - **false:** It only applies to, or is only available in, another country.

Every other question keeps its @3 wording. Bumping the version sets `questionsApproved` back to false until you approve it.

### How I'd check it before switching
Re-scoring the 90 tips you rated takes one model call per tip, which is live API spend. I estimate it's under $1, but I'd need your go-ahead first. It would show whether the @4 scores track your ratings better than @3 did. The real pool switches only after that check.

---

## 3. Writer (`WRITER_SYSTEM` in `lib/field-notes/write/prompts.ts`; caps in `write/caps.ts`)

### What changes
- **Headline:** an action that starts with a verb and names the value, up to **10 words and 80 characters** (was 8 and 70). The "headline by want" shapes are removed. The headline may name a paid product the tip replaces, when the source names it.
- **Body:** opens with the resource's name as the source writes it. For a GitHub repository that means owner/name. Then it says free or open-source when the source says so, then what it does for the reader, then the strongest proof in the source.
- **Voice:** clear and plain. The "flair, like a friend who just found something great" line goes, because it pushes toward the advert tone you marked down.
- **Credibility:** the open permission to make comparative claims the source never states goes. The headline's claim has to be true to the source's numbers.
- **Unchanged:** the reader, the untrusted-data rules, skip rules, structure, code in tryIt only, the Editor and the fact checker.

### Proposed text for the changed sections (the rest of the prompt stays word for word)

> **Credibility (required)**
> Every name, number, price, command, and every claim about what the thing does or offers comes from that tip's own fields or source data. Your memory of how a thing works is not a source; never fill a gap with something plausible. Say it is free or open source only when the source says so. The headline's claim must be true to what the source states, including its numbers. Say nothing about what the writers did or experienced. When a tip has a use_with_result field, it is the ground truth for what the reader does and gets.
>
> **The slide for each tip**
> Clarity comes first: on one glance the reader must know exactly what they get and why to keep reading. The slide shows the headline, then the body as one short paragraph that does not repeat it. Code puts the name and tryIt in the caption.
> Headline: an action the reader takes, starting with a verb, that names the value they get. Someone who reads only the headline knows what they gain. At most 10 words, plain everyday words, sentence case, no jargon, code or question. It may name a paid product the thing replaces when the source names it.
> Body: open with the thing's name exactly as its source writes it; for a GitHub repository, its owner/name as the repository shows it. Then say it is free or open source when the source says so, what it does for the reader in everyday words, and the strongest proof the source gives. About 30 words in complete sentences. No commands, flags, file paths or code; when a technical word cannot be avoided, explain it in a few plain words.
> Name: the thing's real name exactly as the tip or its source gives it, and nothing else.
> TryIt: [unchanged]
>
> **Voice (guidance)**
> Clear, direct and plain, in the second person. Numbers as numerals. Lead with what the reader gets. No hype, no hedges, no emoji or hashtags in slide text. If a sentence would fit any tool equally well, replace it with what this one does.

### What else moves with it
- `TIP_SLIDE_CAPS.headlineWords` goes from 8 to 10 and `headline` from 70 to 80. The word gate and the Editor read these numbers automatically.
- The render tests need to confirm that a 10-word headline fits the photo layouts. Any slide that can't fit is already flagged as a fit problem.
- The Writer change is worker logic, so the social VM gets redeployed in the same session, using the safe deploy steps.

---

## Order once approved
1. **Sources and scorer @4.** These are code and wording changes, with offline tests using stubbed model answers. Then the re-score check (under $1, only with your go-ahead). Then a VM deploy.
2. **Writer.** A prompt edit plus caps, offline tests and a VM deploy. The first real post shows up through the normal 2 AM run.
3. **Separate from all of this:** the photo-rest and Health fixes on `fieldnotes/posted-rest-health`. Without them, no post can be made at all.
