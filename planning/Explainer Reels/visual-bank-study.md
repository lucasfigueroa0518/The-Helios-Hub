# Visual asset bank study (2026-12-01)

Goal: size a bank of parts (props, places, critters, outfits, mechanism pieces) from past Explainers reels. How often is the same thing drawn again, what does drawing it cost, and what would a bank save?

Read-only study. No API calls, no renders, no workers. Scripts and outputs are in the session scratchpad (`bank-study/`: `extract.mjs`, `classify.py`, `recur.py`, `effort.py`, `agg.py`).

## Short answer

- A reel draws about 17 parts of its own (mean 17.5, 7.9 props, 7.6 mechanism pieces, 0.6 places, 0.5 critters, 0.2 outfits).
- Two thirds of drawn parts have a name that shows up in another reel. But no code is ever carried over. Every repeat is drawn from scratch.
- Drawing parts is a small slice of spend. In the current pipeline (11-24 on, 20 reels) parts cost **$1.38 of $15.43 per reel (9%)**. The rest is frame composition and timing ($4.13), edits we could not place ($1.43), and work that writes no asset (planning, reading, checks: $8.48).
- A bank would save about **$0.10–0.20 per reel (exact reuse only)**, **$0.13–0.35 (head start only)** or **$0.20–0.45 (both)**. That is 1–3% of a reel. The hard ceiling, if every part were free, is about $1.75 (11%).
- The existing bank is ignored. Since the 11-17 harvest (41 entries), 0 of 20 reels used a bank prop, and those reels redrew 82 parts the bank already had a match for ($0.25/reel).
- A cheaper win sits inside each reel: 19 of 20 current reels draw the same thing in two or three frame files (separate builders). The extra copies cost $0.16/reel and can drift apart on screen.

## Data used

| Source | What | Count |
|---|---|---|
| Job workspaces in 5 worktrees (`The-Helios-Hub`, `Helios-Hub-prompts`, `-reframe`, `-release`, `helios-ab-baseline`) | `assets/world/*.js`, `assets/frames/*.js`, `*.props.js`, `STORYBOARD.md` | 71 reels, 769 JS files, 5,342 functions |
| Job-level `transcript.jsonl` (all sessions, every tool call with its file and content, per-session `total_cost_usd`) | Turn-by-turn cost and which file each turn wrote | 69 reels (68 with drawn parts) |
| Repo bank and library (`explainers/world-kit/props`: `tags.js`, `tags-more.js`, `bank/*.json`) | What already exists | 108 library props, 42 bank entries from 19 jobs |

The job transcripts cover more reels than the 4 used in `render-cost-study.md`. Their session totals match: the 4 release reels average $17.62 here and $17.73 there.

The pipeline changed over time. October reels had 2 sessions (builders as subagents); from 10-28 on, 14–30 sessions. Numbers marked "current" use the 20 reels from 11-24 on.

## 1. Inventory: what each reel draws

**How a part is found.** Every JS file is parsed (TypeScript parser). A part is a named function or `NEW_PROPS` entry of 250+ characters that draws: it calls a drawing primitive (`el`, `g`, `quad`, `box`, `path`, …) or another drawing function in the same file. `NEW_PROPS` entries take their specific name (for example "cream retro kitchen fridge").

Left out: frame composition (`export default { draw(t) }`, `shot*`, `scene`, `ROOM`), and geometry or motion helpers (`flatBox`, `wallPool`, `pop`, `sweep`…). Composition rarely draws inline: only 3.8% of its lines call a drawing primitive. So leaving it out misses little.

**How the kind is set.** By name keywords, then by file:

- place: room builders (den, studio, kitchen…)
- critter: animals or people
- outfit: hats, badges, shoes…
- mechanism: tech words (chip, card, screen, phone, bubble, tracker…)
- prop: everything else in `world/` or in an analogy, payoff or hook frame

Unknown names in define, example, map, tie or real-world frames count as mechanism.

| Kind | Mean per reel | Median | Max | Instances (71 reels) |
|---|---|---|---|---|
| Prop | 7.9 | 7 | 24 | 560 |
| Mechanism piece | 7.6 | 8 | 16 | 537 |
| Place / room | 0.6 | 0 | 3 | 43 |
| Critter / character | 0.5 | 0 | 5 | 37 |
| Outfit / wear | 0.2 | 0 | 2 | 12 |

Critters and outfits are low because the kit already serves them. 49 of 71 reels declare a `CAST` from `kit/cast.js` (`critter` is imported in 61 files). Roles come from kit outfits: bare 33, chef 4, student 3, waiter 1, artist 1. Places mostly use the kit's `frontRoom` plus a short room function per reel. Mechanism pieces lean on the kit too: `glass.js` (`glassGround` 150 imports, `pill` 44, `glassPanel` 41, `chatBubble` 22), `cards.js` (`textBox` 77, `dictionaryCard` 51) and `explain.js` (`connector` 33, `meter` 15).

**Reliability.** On a random sample of 30 parts:

- About 27 are real drawn parts. The misses are a light pool and two vague names.
- About 23 have the right kind. Typical errors are a bank screen labelled as a place, or a crate as mechanism.
- About 26 have the right head noun. Typical errors are "cardThree" read as "three", or "plugHead" read as "head".

Names are the builders' own and loose (`item`, `card`, `sheet`). Treat kind splits as ±20% and recurrence by name as a rough guide.

## 2. Recurrence

The head noun is the last meaningful word of the name. Colours, materials, `draw`/`Art`/`Lens`/`Svg` suffixes and plural endings are dropped, and a few synonyms are merged (smartphone→phone, page/paper→sheet, carton/crate→box, receipt/ticket→slip).

- 167 head nouns appear in 2+ reels. They cover 843 of 1,189 part instances (71%).
- In time order, 66% of current part instances have a head that an earlier reel already drew. 35% match an earlier reel's full name exactly.

Top recurring parts. The $ columns come from the transcripts (all 68 reels); turns are builder-turn equivalents per instance.

| Part (head) | Kind | Reels | Instances | $ total | $ per instance | Turns per instance | Example names |
|---|---|---|---|---|---|---|---|
| card | mechanism | 29 | 53 | 2.86 | 0.05 | 0.8 | articleCard, cardArt, savedCard |
| sheet / page | prop | 22 | 42 | 3.10 | 0.07 | 1.0 | calendarPage, codePage, drawSheets |
| tracker (step tracker) | mechanism | 20 | 20 | 1.18 | 0.06 | 1.4 | tracker (wraps kit `glass.js`) |
| speech / thought bubble | mechanism | 15 | 21 | 1.39 | 0.07 | 0.9 | bubble, brainBubbleSvg |
| window (UI or room) | mechanism | 12 | 14 | 0.96 | 0.07 | 1.2 | chatWindow, kitchenWindow |
| phone | mechanism | 11 | 19 | 1.54 | 0.08 | 1.5 | chatPhone, drawPhone, phone.draw |
| screen | mechanism | 11 | 14 | 0.94 | 0.07 | 0.7 | bankScreenArt, calcDisplay |
| desk | prop | 11 | 12 | 0.56 | 0.05 | 0.8 | desk, curved triage reception desk |
| bar / meter | mechanism | 9 | 14 | 0.90 | 0.06 | 0.9 | memBar, scoreBar |
| box / crate / carton | prop | 9 | 17 | 0.84 | 0.05 | 0.6 | carton, open slatted wooden crate |
| door | prop | 9 | 10 | 0.43 | 0.04 | 0.3 | classDoor, consulting-room door |
| board (cork, chalk, menu) | prop | 8 | 10 | 1.18 | 0.12 | 1.5 | cork board, drawChalkboard |
| receipt / slip | prop | 7 | 16 | 0.58 | 0.04 | 0.5 | orderSlip, drawReceipt |
| room | place | 6 | 9 | 1.27 | 0.14 | 1.5 | bakeryRoom, diningRoom |
| counter | place | 6 | 7 | 1.09 | 0.16 | 3.0 | counter, counterPiece |
| map | mechanism | 6 | 8 | 1.01 | 0.13 | 1.4 | drawFloorMap, levelMap |
| laptop | mechanism | 4 | 4 | 0.51 | 0.13 | 1.9 | laptop, laptopLens |
| fridge | prop | 3 | 5 | 1.60 | 0.32 | 2.8 | cream retro kitchen fridge, fridgeParts |
| terminal | mechanism | 3 | 4 | 0.74 | 0.18 | 3.4 | card terminal, drawTerminal |
| house | place | 3 | 3 | 0.69 | 0.23 | 3.0 | house |

**Same thing drawn again vs reused.** Code was compared on 5-token shingles, with numbers masked.

| Comparison | Pairs | Median similarity | Share ≥ 0.5 |
|---|---|---|---|
| Same head, different reels | 4,705 | 0.02 | 0.0% |
| Same head, same reel, different files | 236 | 0.02 | 1% |
| Any two parts across reels (search for copies) | all | — | 0 pairs ≥ 0.5; 13 pairs ≥ 0.3, none the same object |

A looser identifier-bag cosine gives 0.73 for same-head pairs and 0.70 for random pairs. The only shared thing is the kit vocabulary. Every repeat is drawn from scratch.

**What is actually reused:**

| Source | Reels that used it | Notes |
|---|---|---|
| Library props (`prop('laptop')`, `propFrom`) | 12 of 71 (0.86 props per reel on average) | Most used: laptop 8, phone 6, sign 5, paper sheet 5, magnifier 4 |
| Bank props | 2 of 71 (c56433e5 10-26, 29d0cda4 10-28) | 0 of 20 reels since the 11-17 harvest |
| Kit pieces (cast, glass, cards, explain, set) | nearly all | The real reuse today |

## 3. Effort

**Method.** For each transcript:

1. Each assistant turn is priced from its own usage: input, cache read and cache write as logged. Output is the session's true output (from `result`) spread over turns by visible characters plus estimated thinking tokens. Each session is then scaled to its `total_cost_usd`, which is the SDK truth.
2. A turn that writes or edits `assets/world|frames/*.js` is charged to the parts it touched:
   - A Write is split by each part's own code size.
   - An Edit goes to the smallest unit holding the edited lines.
3. Turns that write nothing (reading, `try.mjs`, snapshots, thinking) go to whatever that session last wrote. So checking and fixing are counted with the part.
4. Turns before a session's first write count as "not building".

| Per reel | All 68 reels | Current (20 reels, 11-24 on) |
|---|---|---|
| Job spend | $12.09 | $15.43 |
| Drawing parts | $1.23 | **$1.38** (31k output tokens, ~18 turn-equivalents) |
| — of which in `world/` | — | $0.45 (props 0.38, places 0.05) |
| — of which in frames | — | $0.93 (mechanism 0.73, props 0.10) |
| Frame composition, timing, data (other code) | $3.91 | $4.13 |
| Edits not placed on a unit | $1.62 | $1.43 (mostly frames) |
| Not building (plan, reads before first write, readers, checks) | $5.35 | $8.48 |

Per part (current): median $0.034, quartiles $0.018 / $0.08, p90 $0.17, max $0.59. About 0.85 turn-equivalents and 1.5k output tokens each.

The most expensive single parts were one-off rooms and scenes, for example a diner place ($2.55, 10-22) and a felt-things prop ($1.73).

| Split (current) | $ per reel | Share of parts $ |
|---|---|---|
| Recurring head (seen in 2+ reels) | 0.97 | 71% |
| One-off | 0.41 | 29% |
| Head seen in an earlier reel (bank could have had it) | 0.90 | 65% |
| Exact name seen in an earlier reel | 0.56 | 41% |
| Same, concrete things only (no card/sheet/bubble/item…) | 0.38 head / 0.26 exact | — |

**Savings model (conservative, per current reel).**

| Case | Candidate $ | Usable share | Saved per use | Savings / reel |
|---|---|---|---|---|
| Exact reuse ("use as is") | 0.56 (exact name seen before) | 25–50% (no repeat was ever copied, and generic names hide different drawings) | 75% (still read, place, check) | **$0.10–0.21** |
| Head start ("start from") | 0.90 (head seen before) | 50–80% | 30–50% (still adapt and check) | **$0.13–0.36** |
| Both (exact where it fits, head start for the rest) | 0.90 | as above | as above | **$0.22–0.46** |
| Bank overhead (top 1–2 matches per thing in the builder prompt, ~1k tokens; an opened "start from" file ~1.5k) | — | — | — | −$0.02–0.05 |
| Ceiling: every part free (parts $1.38 + their share of unplaced edits $0.36) | — | — | — | $1.74 (11%) |

Net savings: about **$0.10–0.20 / $0.13–0.35 / $0.20–0.45 per reel**, which is 1–3% of a $15.43 reel. The bank is a consistency and quality tool, not a cost lever. The 50% cost goal has to come from builder turns and context (`render-cost-study.md`).

Within-reel repeats: draw once in `world/new-props.js` and share across frames. This saves about $0.16/reel by itself and keeps the object identical on screen. It needs no cross-reel bank.

## 4. What a bank entry needs so code can rank matches safely

**Already exists:**

| Field | Where |
|---|---|
| Specific name | `NEW_PROPS` key, bank manifest `props` key |
| `is`, `setting`, `material`, `parts`, `not` | `tags.js` / `NEW_PROPS.tags`, checked by `tagProblems` |
| `states` (list of names), `size` [w,h], `draw({state})` | `NEW_PROPS`, checked by `try.mjs props` |
| `meant` / `seen` / `pass` | picture check `assets` rows (`.hyperframes/picture-check.json`) |
| Provenance: `job`, `topic`, `added_at`, `from`, `source_name`, `reviewed` | bank `*.json` manifest |
| Kit-only imports | `kitOnlyImports` in `bank.ts` |

**Missing (needed for ranking):**

| Field | Why |
|---|---|
| `kind` (prop, place, critter, outfit, mechanism) and `side` (analogy world vs tech beat) | The same noun plays both roles (a phone is a prop in the den and a device in the example beat) |
| `role`: what it stands for or teaches (in this reel: "the seed", "the server") | Keeps a part from being reused for the wrong idea |
| `view`: front-on, three-quarter, top-down or iso | Look-alikes differ by view (flat phone vs phone on a stand) |
| `visual_system` / kit version and `finish` (flat, glass, soft 3D) | 18 of 27 bank files draw with the older iso box helpers; current rooms are front-on |
| `scale_cm` (w, d, h) and `anchor` points (floor contact, hand grip, screen rect) | World `SIZES` hold these, but the bank drops them |
| State meanings (what each state shows) | Today only state names exist |
| Content slots (screen text, label, digits) vs baked-in content | Cards, sheets, bubbles and screens recur but differ in content |
| `palette` / accent slots | So a reuse can follow the reel's colour script |
| `aliases` (smartphone ↔ phone, carton ↔ box) | For name matching |
| Usage log: served / used as is / started from / declined, plus picture-check result after reuse | To learn which entries really fit |
| `cost_to_draw` ($, turns) and `lineage` (started-from id) | To rank and to measure savings |
| `superseded_by` / dedupe group | The bank already holds near-duplicates |

## 5. Risks seen in the data

1. **Look-alikes that were meant to differ.** The bank holds two fridges (cream retro; household with freezer door), two servers (tower with status screen; tall rack), three phones (flat on table; upright on stand; showing a weather app), two dog treats, two sneakers and two clocks (hospital wall; street). Matching on the noun alone would serve the wrong one. View, state, setting and content must decide.
2. **The costliest recurring heads are generic.** Card, sheet, bubble, screen, item and bar carry the most $, but each drawing holds reel-specific content. These want a parameterized kit piece (like `dictionaryCard` and `chatBubble`), not a bank copy.
3. **Builders ignore the bank.** No reel since 11-17 used a bank entry. 82 redraws had a bank match and 126 had a library match. The catalog intro says "draw the object new: that is the usual case", which pushes against reuse. A bank with "use as is" offers needs that rule changed. The planner, not only the builder, has to see the offer.
4. **The harvest barely runs.** The automatic harvest added 1 entry (10-26). The other 41 came from one hand harvest on 11-17. With the current gates (picture check names it, `try.mjs` passes, kit-only imports), the bank will not grow by itself.
5. **Style drift.** Bank parts from the iso/3.x kit may not sit right in front-on 4.x rooms or the hx-4 look. "Use as is" needs a version check.
6. **Within-reel drift.** Parallel frame builders redraw the same object (a planet in frames 06 and 07, a lamp in three files). The repeats differ in code, so they may differ on screen.
7. **Small per-part dollars.** At a median of $0.034 per part, attribution noise and bank overhead can eat the gain. Measure on real runs before investing much.

## What this study could not measure

- Visual similarity. No renders were made, so "same look" is inferred from names and code only.
- Whether a reused part would pass the picture check or fit the reel's light and colour.
- Output tokens per part in October reels. Builders ran as subagents inside 2 sessions, so their dollars are right but their output split is rough.
- Thinking tokens per part: estimated from streamed `thinking_tokens` records and scaled to session totals.
- Edits that could not be placed ($1.43/reel). Some are part fixes, which is why the ceiling adds a proportional share.
- Whether builders would accept bank offers. The only evidence is that they ignore the current catalog.
