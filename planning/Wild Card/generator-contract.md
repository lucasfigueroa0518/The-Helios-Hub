# Wild Card · post generator: the shared contract (stage 6)

*Written 2026-12-05 after Lucas approved the flow ("yes, write the contract and build the
architect"). Every name, field and interface more than one owner touches. Decisions behind it:
generator.md G1–G17. Code is the source of truth for field names; this page says who owns what.*

> **Amended 2026-12-06 by `build-2-contract.md`** (post review 1, G19–G34): working factors, facts-only changes, mixed looks and materials, picture routes, recognized images, critter strips, no forced CTA or mark. Where the two disagree, build 2 wins.

## 1. Scope of this build

The architect and the charter lab only (G2). The writing node, the asset makers' wiring, the
composer and the reviewer come after Lucas grades charters.

## 2. Files and owners

| File | Owner | What it holds |
|---|---|---|
| `lib/wild-card/generator/types.ts` | contract (me) | Charter, CharterDraft, ChangeNote, caps, enums, ArchitectSources |
| `lib/wild-card/generator/craft.ts` | contract (me) | The craft library, model-facing (source of truth; `craft-library.md` keeps provenance) |
| `lib/wild-card/generator/writing.ts` | contract (me) | The writing node's six directions |
| `lib/wild-card/generator/prompts.ts` | contract (me) | Architect system prompt, user message, `open_look`, `bank_lookup`, `submit_charter` |
| `lib/wild-card/ideator/prompts.ts`, `validate.ts` | contract (me) | The organized brief idea (G5): `Point:` / `We say, in order:` / `Stance:` |
| `lib/wild-card/generator/validate.ts` | builder | `validateCharter(input, brief)` → `Check<CharterDraft>` (rules in §4) |
| `lib/wild-card/generator/assemble.ts` | builder | `assembleCharter(draft, brief, meta)` → `{ charter, changeNote }` |
| `lib/wild-card/generator/lookups.ts` | builder | `open_look` and `bank_lookup` client tools; live bank sources |
| `lib/wild-card/generator/architect.ts` | builder | `writeCharter(...)` → `CharterResult`, on the ideator's `runToolLoop` |
| `lib/wild-card/generator/stub.ts` | builder | Canned Opus answers and stand-in banks |
| `lib/wild-card/generator/lab.ts` | builder | The charter lab page |
| `scripts/wild_card_charter_lab.ts` | builder | Runs the architect on lab briefs; stub, cap, checkpoints, render-only |
| `tests/wild-card-generator.test.ts` | builder | Offline tests |

## 3. The architect call

- Model `ARCHITECT_MODEL_DEFAULT` (`claude-opus-5-5`); adaptive thinking (the loop sends no
  thinking field); `ARCHITECT_MAX_TOKENS`; at most `MAX_ARCHITECT_TURNS` requests.
- Tools, in this order, the same for every charter in a run: `web_search` (`ARCHITECT_SEARCHES`),
  `open_look`, `bank_lookup`, `submit_charter`.
- System: `buildArchitectSystem()`, cached. First user message: `renderArchitectUser()` text, then
  the inspiring post's images (`cardImages()`, up to 4).
- Spend: the run's `SpendTally` and cap, exactly as the ideator does.

## 4. What validate enforces (true binary rules only; meaning stays with the model)

- Every line except a fact claim (each list item, job, what, says, room, uses-post line, limit, asset field, check,
  change-note field) is non-empty and at most `MAX_WORDS_PER_LINE` words.
- Caps: `MAX_FRAMES`, `MAX_ELEMENTS_PER_FRAME`, `MAX_LIST_LINES` for each plain list,
  `MAX_TEXT_ROLES`, `MAX_LIMITS`, `MAX_ASSETS`, `MAX_CHECKS_PER_GROUP`, `MAX_ADDED_FACTS`.
- Frames numbered 1…n with no gaps. A photo has exactly one frame; a carousel at least two; a
  reel's frames all have `seconds`, other formats have none. The format is the replaced one when
  replaced.
- Element names unique within a frame. A non-words element may recur on several frames under one name
  and one kind (one thing, one asset row); words never recur. Every element has at least one tag.
- Words elements have `text`; `text: 'write'` needs `says` and `room`; `text: 'hook'` needs `room`
  and has no `says`. Other kinds have all three null.
- Exactly one element carries the hook, and it is in frame 1. The last frame has an element tagged
  `cta`.
- Every asset row names an existing element that is not words; every picture, mark and sound
  element has an asset row.
- Every check line starts with `CHECK_PREFIX`.
- Facts: `keep` numbers are unique and within the brief's facts; added facts have an http(s) link;
  the charter ends with at least one fact when the brief had any.
- Change note, both ways: a replaced hook, trick or format has its entry, and an entry has its
  replacement; a `facts` entry exactly when `keep` drops a brief fact or `added` is non-empty. A
  replacement equal to the brief's value is an error ("use null to keep it").

## 5. What assemble copies (G11, G13)

`glance.title`, `idea`, `cta`, `forTheMaker` from the brief, verbatim. `hook`, `borrowedTrick`,
`format` as `Held` (brief's value, or the replacement with `replaced: true`). Facts: the kept
brief facts in their order (`from: 'brief'`), then the added ones (`from: 'architect'`). Every
other section from the draft, unchanged. The change note goes in its own object.

## 6. The charter lab (G2, generator.md §5)

- Input: briefs from an inspiration lab's checkpoints, chosen by post id; each brief's card from
  the pool or the archive, with its images.
- Output folder `.wild-card/labs/charters-<night>[-…]/`: one checkpoint per brief
  (`charters/<briefId>.json` = CharterResult or a failure), and `lab.html`.
- Page: one charter at a time with a strip to move between them. Left: the inspiring post's images
  and the brief as written. Right: the six sections in order, organized and easy to read (G2).
  The change note sits apart, marked "for Lucas only". Per charter: a verdict (Right · Partly ·
  Wrong), a note, and a flag on any of the six sections. Saved in localStorage; a button copies
  every review as plain text to paste back.
- Third-party Instagram media: the page stays local and is never published as an artifact.

## 7. Acceptance (for the builder)

- `npx tsc --noEmit` clean for the new files; `npx tsx --test tests/wild-card-generator.test.ts`
  and the two ideator test files pass. No test calls the live API.
- Tests cover: each validate rule (one passing draft, one failure per rule); assemble's copying and
  replacement; the architect loop end to end on the stub (images attached, tools in order, cache
  on the system block, spend counted); `bank_lookup` clamps the limit and refuses unknown banks.
- `scripts/wild_card_charter_lab.ts --stub` writes a stub lab under `.wild-card/labs/stub-…` whose
  page renders every section.
- A live run without `--cap-usd` refuses and prints the estimate; nothing is spent.
