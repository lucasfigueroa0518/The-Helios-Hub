# Explainers render cost study (2026-12-01)

Goal: cut the reel render cost by about 50% without hurting quality. Read-only study. No API calls, no runs.

## Data used

- `explainers.cost_events`: 25 ok reels in the last 30 days. Average spend $16.31.
- `explainers.cost_breakdown`: 20 ok reels (11-24 to 12-01), per agent and per round, with SDK totals.
- Full Claude Code transcripts for 4 reels (`.explainers-local/jobs/{75369d02,95edc3da,a4166947,c749fd65}/home/.claude/projects/*.jsonl`, 74 sessions). Turn-by-turn usage from these adds up to the jobs' recorded spend within 2% ($17.57 vs $17.73 average).
- `lint_violations` for quality outcomes (picture, breakage, understanding warnings).

Note on telemetry: `cost_breakdown.usd` under-counts output. Streamed messages report partial `output_tokens`. Use `detail.sdkUsd` (the `gapUsd` is mostly thinking and output). Sums below use SDK totals or the transcripts.

Correction to the starting map: session B has no director loop. Code runs the build (`build.ts`). The Opus $8.36 is the scene builder ($4.30 with its requests round), frame 02 ($1.77) and frame 06 ($2.29).

## Cost map (per reel)

| Piece | Model | $/reel | Share |
|---|---|---|---|
| Scene builder (build + requests round) | Opus | 4.30 | 26% |
| Frame 06 example (mechanism) | Opus | 2.29 | 14% |
| Frame 04 analogy | Sonnet | 2.09 | 13% |
| Frame 02 define (mechanism) | Opus | 1.77 | 11% |
| Frame 05 payoff | Sonnet | 1.54 | 9% |
| Frame 07 tie | Sonnet | 1.31 | 8% |
| Session A plan | Opus | 1.34 | 8% |
| Session A fix (understanding) | Opus | 0.52 | 3% |
| Picture fixes | Sonnet/Opus | 0.55 | 3% |
| Readers, diagnosis, picture check, captions, analogy | Sonnet/Haiku | 0.55 | 3% |

The builders (scene builder + 5 frames, including their fix rounds) are 83% of the cost.

Builder cost by token type (4 transcripts): cache reads 37%, cache writes 33%, output 30%. About half the output is thinking ($2.19 of $4.48). Effort is already `medium`.

Key price fact: Sonnet 5.5 and Opus 5.5 cost the same for a cache read ($0.20 per million). Moving a builder from Opus to Sonnet only halves its writes and output. It saves about 32% of that builder, not 50%.

What drives a reel's cost: total builder turns. Across 20 reels, spend vs turns correlates at 0.88. Extra fix rounds correlate at 0.66.

## 1. Per agent (4 transcripts, means per session)

| Agent | Model | Sessions/reel | Turns | Mean context | Peak context | First-turn write | Later writes | Output (thinking) | $ each |
|---|---|---|---|---|---|---|---|---|---|
| Scene builder build | Opus | 1 | 45.5 | 166k | 250k | 85k | 151k | 76k (35k) | 4.16 |
| Frame 06 build | Opus | 1 | 37.0 | 141k | 204k | 60k | 122k | 52k | 2.95 |
| Frame 02 build | Opus | 1 | 24.5 | 124k | 162k | 67k | 73k | 29k | 1.87 |
| Frame 05 build | Sonnet | 1 | 27.5 | 154k | 202k | 67k | 114k | 46k | 1.73 |
| Frame 07 build | Sonnet | 1 | 21.8 | 145k | 188k | 67k | 100k | 37k | 1.39 |
| Frame 04 build | Sonnet | 1 | 18.0 | 145k | 177k | 66k | 83k | 32k | 1.21 |
| Frame requests round | Sonnet | 0.75 | 13.3 | 128k | 144k | 66k | 51k | 15k | 0.75 |
| Scene builder requests | Opus | 0.75 | 7.0 | 105k | 110k | 87k | 11k | 3k | 0.69 |
| Frame checks round | Sonnet | 1.25 | 9.8 | 98k | 104k | 64k | 12k | 4k | 0.41 |
| Picture fix | Sonnet | 2.5 | 8.0 | 51k | 58k | 10k | 20k | 5k | 0.20 |
| Session A plan | Opus | 1 | 15.2 | 79k | 110k | 20k | 87k | 27k (15k) | 1.30 |
| Session A fix | Opus | 1 | 10.8 | 38k | 48k | 16k | 24k | 10k | 0.49 |
| Readers / diagnoser | Sonnet | 5 | 2.0 | 8k | 10k | 3k | 3k | 3k | 0.05 |

Over 20 reels: builders take 185 turns per reel. The scene builder alone averages 45 turns.

## 2. What fills the context

A builder's fixed prefix averages 91k tokens. It is read on every turn.

| Part | Tokens | Notes |
|---|---|---|
| Tools + agent system prompt (with the core stack) | 27.6k | Shared and cached across sessions. Core stack is 55k chars (~15k tokens). Unused tool definitions (Task with agent list, WebFetch, WebSearch, Skill) ride along. |
| Claude Code attachments | 5.9k | Sandbox text 2.9k, project CLAUDE.md/AGENTS.md 2.6k. Session A also gets a 4k skill list. |
| Dispatch: picked sections + packet + lessons | 50-62k | Picks are about 120k chars per builder. Jev picks most sections: 25-37 of 41. Kit API docs are about 60% of it, craft theory about 25%. |

Each 1k tokens of builder prefix costs about $0.07 per reel (one write plus a read on every turn of every builder). The prefix alone costs $5.77 per reel.

Picked but not used. In the 4 reels, I matched each picked kit section against what the written module imports:

| Section | Chars | Picked | Imported |
|---|---|---|---|
| kit:explain-js | 10.8k | 24/24 | 9 |
| kit:objects-js | 7.5k | 24/24 | 10 |
| kit:set-js | 9.9k | 16/24 | 8 |
| kit:lens-js | 11.8k | 19/24 | 13 |
| kit:space-js | 2.1k | 17/24 | 0 |
| kit:seams-js, examples-js, setlock-js, props-js | 5.1k | ~24/24 | 0-1 |

That is about 30k chars (~12k tokens) per builder of kit docs that the output never imports. Some sections carry rules a module needs even without importing it, so treat this as an upper bound.

Tool results, per reel (builders):

| Kind | Calls | Tokens | Carry cost |
|---|---|---|---|
| Snap images (1,600 tokens each) | 61 | 97k | $0.52 |
| Grep (73% on kit source) | 73 | 33k | $0.27 |
| world.js reads | 6 | 29k | $0.18 |
| STORYBOARD.md reads/greps | 9 | 13k | $0.13 |
| Kit source reads (objects, explain, try, cast, set) | 25 | 25k | ~$0.25 |

Tool-result carry is only about $1.6 per reel. Tool results are not the main cost. The number of turns is. 78 of 488 builder Reads were repeats.

## 3. Shared cache between parallel agents

- The shared part already works. 31 of 35 builder sessions read the 27.6k system prefix from cache on turn one. The CacheWarmGate does its job there.
- The dispatch does not share. Every builder writes 55-99k on its first turn (dispatch + attachments). That is $2.22 per reel. Two rounds of the same frame, 2 minutes apart, with near-identical dispatches, each wrote ~70k. Claude Code has no cache breakpoint between the system prompt and the end of the first message.
- Moving one common pick set into the agent system prompt would let same-model builders share it. Best case it saves about $0.6 per reel in writes. But a union pick set is ~5-10k larger, which costs ~$0.35-0.7 more in reads. Net: about zero. Not worth doing alone. Shrinking the dispatch is the better lever.

## 4. Where turns are wasted

- Lookups: about 85 builder turns per reel are Grep, kit reads, world reads and storyboard reads. They cost about $5.8 per reel with their output. The scene builder spends 28 of its 45 turns on lookups. 57% of greps hit names that recur in at least 3 of 4 reels (`frontCamera`, `frontRoom`, `conceptChip`, `glassGround`, `shotFrame`, `faceArt`, `readout`, `REACH_CM`, `setBriefProblems`). Builders also grep the checkers (`*Problems`) to learn the rules. These are steady doc gaps, not per-reel needs.
- Mechanical steps code could do: 18 greps and 18 reads of STORYBOARD.md for "Visual arc" and "Anchor scene". First-turn `cat` of the timing file, identity.js and scene-builder.md.
- Denied calls: 10.5 turns per reel are denied by the hook, mostly `cat`, `ls`, `grep` or `sed` through Bash. Each wastes the turn and the next one. That is about $1.0 per reel. Another 3.2 turns per reel hit the self-check budget.
- Whole-file rewrites: 8.5 per reel (19k tokens) because of the "one Write of the whole file" rule. Several Edits in one turn would give the same turn saving with less output.
- Fix rounds 2/3 (20 reels): $1.38 per reel.
  - Checks rounds: 2.2 per reel, $0.94. Trigger: try.mjs or bounds.mjs errors left after a build. Frame 04 needs one in 95% of reels, frame 05 in 55%, frame 07 in 30%, Opus frames 02 and 06 in 15%. Low yield: 28 of 42 frames that had a checks round still shipped breakage warnings.
  - Requests rounds: in 5 of 20 reels. A frame asks the scene builder for a pose or view, then rebuilds. $0.39 per reel.

## 5. Ranked levers

$/reel saved is against the $16.31 average. Estimates use the transcripts: turns × mean context × $0.20/M, plus output and write prices.

| # | Lever | $/reel | How estimated | Confidence | Quality risk | Safety signal (adaptive) | Cheap check |
|---|---|---|---|---|---|---|---|
| 1 | Lookup diet. Add a short code-made card: signatures of the ~40 recurring kit names, check-rule thresholds, a world digest (places, cast, poses, views, states). Put Visual arc + Anchor scene in the dispatch. Tell builders to batch lookups in one turn. | 1.8 | 85 lookup turns ($5.8). Assume 35% fewer, minus a 4k-token card ($0.3). | Medium-low | Low | Not adaptive | One clicked reel. Compare Grep/Read counts per builder in `session-b-summary.json`. |
| 2 | Pick only what the frame uses. Choose kit sections by the functions the packet needs, not Jev's near-full set. Trim craft theory to the 3-4 sections for the frame's look. | 1.0 | ~12k unused kit tokens + ~3k craft × $0.07. | Medium | Low-medium | Keep a section when its exports appear in the packet plan or past modules of that look. Watch the injection `misses` (now ~1 per reel). If misses rise above ~3 per reel, widen picks. | Offline: rerun the pick on past packets. Count how many imported sections it would drop (target 0). |
| 3 | Stop denied calls. First line of every dispatch: Bash runs only snap, try, bounds; use Read/Grep/Glob. Inline scene-builder.md, the timing file and identity.js in the dispatch. | 0.7 | 10.5 denied turns, about $1.0. Assume 70% avoided. | Medium-high | None | Not adaptive | Count `policy_denied` in `transcript.jsonl` on the next reel. |
| 4 | Slim fix-round dispatch. Checks and requests rounds get the error list, the packet and only the sections the errors name. No full picks. | 0.5 | ~40k fewer prefix tokens on 3.3 rounds per reel. | Medium | Low-medium | Use it when every error comes from a code check (true for all checks rounds by design). Escalate to the full dispatch if the round ends with the same errors. | Compare shipped breakage on rounded frames (now 67%). |
| 5 | Fix frame 04's checks round at the source. Mostly bounds and keep-out (x > 940) and text spacing. Add a layout guard or packet rule. | 0.35 | 0.95 rounds × $0.40. | Medium | None | Not adaptive | Checks-round rate for frame 04 on the next 3 reels. |
| 6 | Trim Claude Code overhead for builders: no Task/WebFetch/WebSearch/Skill tool definitions, no project CLAUDE.md/AGENTS.md, no skill list in session A. | 0.4 | ~6k tokens × $0.07. Tool definition sizes are inferred, not measured. | Medium | Low | Not adaptive | Check first-turn `cache_read` drops in the transcript. |
| 7 | Snap contact sheet. One grid image per snap. Full-size stills only for the shots the agent flags. | 0.4 | 19.5 image-read turns + $0.52 image carry. Assume half. | Medium-low | Medium (small text harder to judge) | Read full size when the grid shows text under the legibility size, or after a failed check. | Side-by-side on one past frame's stills. |
| 8 | Several Edits in one turn instead of whole-file rewrites. | 0.3 | 8.5 rewrites, 19k tokens of output plus carry. | Medium | None | Not adaptive | Writes vs Edits per builder in telemetry. |
| 9 | Sonnet-first mechanism frames (02, 06). Escalate to Opus when the Sonnet frame still has try/bounds errors after its self-check. | 0.7-0.9 | 32% of $4.06, minus ~0.5 extra checks rounds per frame (Sonnet frames need them 30-95% of the time vs 15% for Opus), minus ~10-15% Opus reruns. Break-even at 32% escalation. | Low | Medium-high: unmeasured | Escalate on errors left after self-check, or a `changed_look`/`disconnected` picture flag above that frame's baseline. Note: picture warnings are near-universal (3.4-5.1 per frame for both models), so they are weak signals. | A/B on 3-5 clicked reels. Lucas reviews frames 02 and 06 blind. |
| 10 | Sonnet scene builder, escalate to Opus if world checks still fail after its fix round. | 1.0-1.4 | 32% of $4.30, minus extra rounds. | Low | High: the world feeds every frame | World check errors after the fix round; snap review. No past data: the scene builder has always run on Opus. | Only after #9 holds up. |
| 11 | Low effort for checks, requests and picture-fix rounds. | 0.1 | Thinking in those rounds is small. | Medium | Low | Round kind | Free to try. |
| 12 | Session A plan on Sonnet. | 0.5 | Halve output and writes. | Low | High (the plan is the reel) | None found | Not recommended. |

Already in place, so not counted: warm-first gate (saves ~$0.9 per reel today), self-check budgets, repeated-lookup pointers.

## Recommended package

Code-side, no model changes (levers 1-8): about $5.4 per reel on paper. These levers overlap, because they all cut the same turns. After a 15% discount: **about $4.6 per reel (28%)**. Quality risk is low. The main risk is lever 2 dropping a section a builder needs; the misses signal catches that.

Add adaptive Sonnet-first for mechanism frames (lever 9): **about $5.4 per reel (33%)**.

Add the Sonnet scene builder (lever 10): **about $6.6 per reel (40%)**.

Honest answer: safe wins get to about 28-33%. Getting to 50% would also need the Sonnet scene builder, plus either hard turn caps on builders or dropping picture-quality inputs (snap resolution, snaps per frame). The data cannot show those are safe. Order: 3, 6, 8, 5 (mechanical, near-zero risk), then 1, 2, 4, then a gated A/B for 9. Judge each step on one clicked reel using `session-b-summary.json` (turns by tool, sdkUsd per agent) and shipped warnings.

## Not measured

- Quality of Sonnet on mechanism frames or the world. No recent reel ran them on Sonnet, so there is no A/B data.
- Whether builders actually use the picked craft sections. Only kit imports can be traced.
- The exact token size of the unused tool definitions and of Claude Code's system prompt. They sit inside the shared 27.6k.
- Error counts before a checks round. Only what ships afterwards is stored, so the yield of a round is known only roughly.
- Whether Claude Code can clear old tool results (stale snaps and greps) mid-session. If it can, add up to ~$0.8 per reel.
- Only 4 reels have full transcripts. The 20-reel breakdown agrees on per-agent cost and turns.
