# Why batch 1 rated low, and what batch 2 tests (2026-11-27)

Batch 1 had 47 ratings, with a mean of 3.2. Only 6 tips scored 6 or more. Raw scores are in `../ratings-batch1.md`.

## Why tips rated low
1. **Product updates.** A changelog or "X now does Y" reads as news people already get elsewhere. Examples: fn38, fn06, fn33, fn46, fn25 and fn40, all rated 1–4. About 26% of the intake comes from changelog feeds (Claude Code, Codex, Copilot).
2. **Advice with no resource.** Best practices and opinions that only tell people to do something got 1–2. Examples: fn43, fn19, fn16, fn02, fn42, plus the notes on fn18 and fn04. A tip needs a thing to get or a prompt to paste.
3. **Developer plumbing.** Coding-agent internals, memory frameworks, MCP servers for developers, SDKs and eval thresholds all rated 1–2. Examples: fn35, fn58, fn60, fn56, fn55, fn37 and fn02. Most of the intake is developer GitHub topics.
4. **Not novel.** Tips lose points when the feature already exists elsewhere or a competitor just shipped it. Examples: fn20, fn13 and fn31.
5. **Reads like an advert, or is risky.** Examples: fn23 (advert), fn59 (risky).
6. **Needs code to start.** Example: fn03, a voice model you set up with pip and Python, rated 1.

## What the high ratings share (don't anchor on these)
- Each is a ready-made thing you get and use: a skill pack, a free app, a prompt or a method.
- Each produces an everyday or creative result.
- Proof helps. fn27 (blind-tested skills, 8) and fn39 (1,065/1,065 blocked) scored well because of it.
- A free app that replaces a paid one does well (fn30 got 7, fn53 got 6).

## Batch 2: 30 tips, mostly from outside our intake
| Type | Tips | Tests whether… |
|---|---|---|
| Study or test, plus the move to make | b01–b07 | proof-led tips with no product work |
| Life tools (health, shopping, travel, ADHD) | b08–b11 | non-work uses land |
| Skills and workflows | b12–b19 | chat-upload skills beat agent-only ones |
| Free apps and creative skills | b20–b30 | the "free alternative" pattern holds outside meeting notes |

Only 4 of the 30 come from our intake: b11, b20, b28 and b29 (b30 is from Show HN, which is also in the intake). The rest come from three web-research passes; their raw notes are in `research-a/b/c.json`. If batch 2 rates well, the fix is new sources, not just better scoring.
