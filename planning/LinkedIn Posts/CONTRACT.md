# Contract: names and formats shared by more than one file

This contract wins whenever a prompt disagrees with it. Change it here first, then change the files that use it. "The person" means whoever is running the session (Lucas or Tommy).

## Layers (each rule lives in exactly one)
| Layer | File | Owns |
|---|---|---|
| Craft | `linkedin/knowledge/craft.md` | The handbook distilled: formula, the 4 archetypes, each archetype's ordered sections and **required facts**, best practices, tagging, photo rules, timing |
| House style | `linkedin/knowledge/voice.md` | The Helios voice: traits, rhythm, openings, closings, density caps, anti-voice, engagement lessons |
| Exemplars | `linkedin/knowledge/exemplars.md` | Index of usable corpus posts (archetype, topic, engagement, path). The posts stay where they are. Selection rules live in `idea-generator.md`, use rules in `writer.md`. |
| Roles | `linkedin/prompts/interviewer.md`, `idea-generator.md`, `writer.md` | Process only. Each points to craft and voice and never restates them. |
| Orchestration | `.claude/skills/linkedin-post/SKILL.md` | The flow, file creation, subagent calls, approval gates |
| Positioning | `resources/drafting/helios-positioning-v1.md` | The authoritative source for Helios's services, industries, buyers, differentiators and outcomes. It is shared with the outreach drafting engine, and this system only reads it. |
| Memory | `linkedin/memory/helios.md`, `lucas.md`, `tommy.md` | Durable facts the positioning doesn't cover, written only by the Interviewer after the person says yes |
| Log | `linkedin/posts/log.md` | One row per post |

## Steps (refer to them by name)
`intake` → `angles` → `pick` → `gaps` → `brief` → `write` → `revise` → `log`

## Fixed ids
- **Archetypes:** `storytelling`, `thought-leadership`, `milestone`, `networking`.
- **Authors:** `lucas`, `tommy`, `collab`. A collab also sets `posted_by` (`lucas` or `tommy`) and `featuring` (the other person or people).
- **Section ids**, in order, which craft.md defines and the Writer follows:
  - `storytelling`: `hook`, `story`, `what`, `why`, `conclusion`
  - `thought-leadership`: `hook`, `sub-hook`, `story`, `what`, `why`, `actionable-advice`, `conclusion`
  - `milestone`: `hook`, `story`, `what`, `why`, `conclusion`
  - `networking`: `hook`, `sub-hook` (optional), `story`, `callouts`, `conclusion`
- **Photo layouts:** `1-vertical`, `3`. Two photos are never allowed.
- **Source ids:**
  - `intake A#`: an intake answer
  - `intake G#`: a gap answer
  - `memory/<file>`: a memory entry
  - `positioning`: the positioning doc
  - `F#`, `Q#`: the brief's facts and quotes
  - `N#`: revision notes

## Post folder
`linkedin/posts/<YYYY-MM-DD>-<slug>/`. The slug is 3–6 lowercase words joined by hyphens.

### `intake.md` (written by the Interviewer; later rounds append and never overwrite)
```
# Intake: <slug>
author: lucas | tommy | collab
posted_by: lucas | tommy
featuring: <names or "none">
guidance: <the person's words about what the post should be about, verbatim, or "none">

## Conversation
Q1: <question>
A1: <answer, verbatim>
...

## Gap answers
G1 (angle <id>): <gap question>
A: <answer, verbatim; "unknown" or "leave out" if so>
...

## Memory updates
- [approved | declined] <file>: <one-line change>
```

### `angles.md` (written by the Idea Generator in `angles`; a re-run appends new angles with new letters)
```
# Angles: <slug>
## A
archetype: <id>
hook: <draft first line>
why_worth_posting: <one line, using craft.md's worth-posting test for this archetype>
strength: ready | needs <what would make it stronger>
gaps:
- <question for the person, one fact each, tied to a craft.md required fact>
## B
...
(2 or 3 angles per round. If none is worth posting, say so and say what would make one worth it.)
```

### `brief.md` (written by the Idea Generator in `brief`; complete, no guessing needed)
```
# Brief: <slug>
author: | posted_by: | featuring:
archetype: <id>
angle: <letter>: <one line>
hook_direction: <draft hook; the Writer may rewrite it>
audience: <who should care> (source)
why_it_matters: <the post's "why", in the person's terms> (source)

## Facts
F1: <one concrete fact> (source: intake A3 | intake G2 | memory/<file> | positioning)
...
(Call-to-action details, links, and the reason behind each tag are facts too.)

## Quotes
Q1: "<exact words>" (speaker, source)

## People to tag
- <name>: F#

## Sections
- <section id>: F2, F5, Q1
...

## Call to action
<F# if craft.md allows one for this archetype and the facts give one, else "none">

## Exemplars
- <path from exemplars.md>
- <path>

## Avoid
- <anything confidential, anything the person said to leave out, or "none">

## Open gaps
none | <required facts still unanswered (not ones answered "unknown" or "leave out")>
```

### `notes.md` (appended by the orchestrator, verbatim, one entry per revision round)
```
## v<n> notes
N1: <one note, verbatim>
...
```

### `draft.md` (written by the Writer)
```
# Draft: <slug> (v<n>)
## Post
<the post text, exactly as it would be pasted into LinkedIn>

## Photo brief
layout: 1-vertical | 3
- slot 1: subject · people · setting · mood · era
- slot 2 … (only for layout 3)
why: <one line tying the photo to craft.md's photo rule for this archetype>

## Facts used
- "<phrase from the post>" → F3 | Q1 | N2
... (every concrete detail: number, name, time, place, quote, link)

## Self-check
- no invented detail: pass | fail (<what>)
- required sections present: pass | fail
- avoid list respected: pass | fail
- voice anti-voice clear: pass | fail
- density caps: pass | fail (<which>)
- nothing taken from exemplars, and not reading like one: pass | fail
- thin sections: none | <section ids>
```
If any check fails after one fix, the draft is still delivered, with the failure shown.

### `final.md` (optional; written by the orchestrator)
Holds the text exactly as posted, pasted by the person when it differs from the last draft.

## `log.md`
```
| date | author | archetype | angle | status | folder |
```
`status` is `drafted` or `posted`.

## `exemplars.md`
```
| id | author | archetype | topic (≤6 words) | reactions | vs author median | comments | media | path |
```
- `vs author median` is reactions divided by that author's median across the index, written like `2.4x`. It is the engagement measure used for ranking.
- The index holds only usable original posts: no duplicates, no repost stubs, no share-only posts under about 60 words.
- `path` is relative to the repo root.

## Memory files
- **`helios.md`:** what we do · who we serve · origin story · why we do it · proof points · people · positions · confidential · recent.
- **`positions-source.md`:** the verbatim reasoning behind `helios.md` → Positions. Only the Idea Generator reads it, for depth on thought-leadership angles. The Interviewer appends to it only on approval.
- **Confidential** entries go straight into every brief's Avoid list.
- **`lucas.md` / `tommy.md`:** role · background · story bank (each story: title, the moment, details) · positions · people.
- **Every entry is dated** `(as of YYYY-MM-DD)`.
- **Size:** short to medium. Above about 1,500 words, the Interviewer proposes condensing.
