# Revisions that do anything: build contract (draft 1, 2026-12-10)

Everything more than one builder touches: names, data formats, interfaces, who owns which file, and the pass/fail checks. It builds on `TOOLS.md` (the tool set), `FLOW.md` (the approved flow, D22) and `COVERAGE.md` (gaps G1–G7). Decisions D1–D23 are in `PLAN.md`; this file doesn't repeat them, it points to them.

Nothing here calls the live Claude API in tests (CLAUDE.md Rule 1). The real run is Tommy's click.

---

**Code is the source of truth for §3–§4:** `lib/revisions/kit.ts` (types, tool names), `lib/revisions/coverage.ts` (leaf → tools, leaves per type), `lib/revisions/kits/index.ts` (the kit map, filled at integration).

## 1. What changes, in one paragraph

Today a box message becomes up to 12 planned "changes", each one of five fix kinds, each run by the content type's `revise()` for one part. After this build, a box message starts **one tool-using Claude conversation** (the agent) for that post. The agent calls the shared tools (`TOOLS.md`). Each content type supplies a **kit**: its code behind every tool name. The engine takes a snapshot before the first change, enforces the rules that must hold (fact check, the money line and its OKs, render, type checks and the before/after checker before finishing), and logs every change with its error label. Undo restores the message's snapshot.

The old path (`FixKind`, `caps.ts`, `editor.ts`, `descriptions/*`) stays in place until every type has a kit that passes its checks, then it is deleted in one commit (D4). Code inside today's descriptions (photo finder calls, plate re-render, unschedule) is reused by the kits, not rewritten.

---

## 2. Names

| Name | Meaning | Where |
|---|---|---|
| **kit** | One content type's code behind the shared tools | `lib/revisions/kits/<vertical>.ts`, type `RevisionKit` |
| **agent** | The tool-using Claude loop for one box message | `lib/revisions/agent.ts` |
| **recipe** | Everything that defines one post, as the type stores it (D1) | Owned by the kit; opaque to the engine |
| **view** | The recipe as the agent sees it: a list of elements with editable fields and their paths | `RecipeView` |
| **path** | Address of one field in the view, e.g. `slides/3/headline` | string, kit-defined, stable within a post |
| **snapshot** | The recipe + file list taken before the first change of a message | `Snapshot`, stored on the message row |
| **touched** | Elements a tool changed, so `render` redraws only those | `Touched[]` |
| **set-aside rule** | A house rule the edit broke on purpose (D16), shown on the review screen | `SetAside` |

Verticals (all ten get a kit): `reels` (shown as "text on screen"), `explainers`, `carousels`, `stories`, `last_few_days`, `ai_events`, `field_notes`, `reel_ai_drama`, `ai_trivia`, `real_or_ai`.

---

## 3. The shared tool names and their arguments

One fixed list for every type (`lib/revisions/tools/schemas.ts`, owned by Core). The JSON schemas sent to Claude are identical for every type, so the tools array never changes between turns or types (prompt caching). A kit that doesn't support a tool for its type returns `{ ok: false, error: 'not_for_this_type', note }`; the engine never hides tools per type.

`Target` = `{ path?: string; element?: string; at_ms?: number }` (a field, a whole slide/scene, or a moment).

| Family | Tool | Arguments | Returns |
|---|---|---|---|
| A Look | `read_post` | `{}` | `RecipeView` |
| | `read_guide` | `{ section: 'steps' \| 'design' \| 'rules' \| 'fields' \| 'hub_design' }` | text |
| | `view` | `{ target?: Target; at_ms?: number }` | image(s) of the current render |
| | `browse` | `{ pool: 'photos' \| 'items' \| 'music' \| 'sfx' \| 'voices'; query?: string; limit?: number }` | list with ids |
| B Change | `set` | `{ path: string; value: unknown }` | `ToolResult` |
| | `arrange` | `{ op: 'add' \| 'remove' \| 'move' \| 'split' \| 'merge' \| 'duplicate' \| 'cover'; target: Target; to?: number; kind?: string }` | `ToolResult` |
| | `time` | `{ op: 'place' \| 'move' \| 'remove'; what: string; at_ms: number; end_ms?: number }` | `ToolResult` |
| C Make | `write` | `{ target: Target; brief: string }` | `ToolResult` |
| | `find` | `{ target: Target; query?: string; url?: string; attachment_id?: string }` | `ToolResult` |
| | `generate` | `{ target: Target; kind: 'image' \| 'clip'; brief: string }` | `ToolResult` |
| | `voice` | `{ target: Target; text?: string; voice?: string; speed?: number; pause_ms?: number; say_as?: string }` | `ToolResult` |
| | `score` | `{ op: 'music' \| 'sfx' \| 'mix'; target?: Target; pick?: string; query?: string; level_db?: number }` | `ToolResult` |
| | `design` | `{ target: Target; brief: string }` | `ToolResult` |
| | `edit_html` | `{ target: Target; html?: string; brief?: string; fresh?: boolean }` (exactly one of `html` or `brief`) | `ToolResult` |
| | `swap_item` | `{ target: Target; topic?: string; url?: string }` (both empty = pick the best one passed over) | `ToolResult` |
| D Check | `fact_check` | `{ targets?: Target[] }` | `CheckResult` |
| | `type_checks` | `{}` | `CheckResult` |
| | `render` | `{}` | render file list + images; runs the before/after checker on the result and returns its verdict |
| E Talk | `cost` | `{ steps: { tool: string; args: object }[] }` | `{ usd: number; lines: string[] }` |
| | `ask` | `{ question: string; target: Target; choices: [string, string] }` | ends that bit; clear bits go on (D10) |
| | `report` | `{ changes: ReportedChange[] }` | ends the message |

The boundaries between tools are the ones in `TOOLS.md` §Boundaries. Kits follow them: a B tool never calls a model; a C tool always runs the type's own generation code.

---

## 4. Shared types (`lib/revisions/kit.ts`, owned by Core)

```ts
type RecipeView = {
  vertical: Vertical;
  status: PostSnapshot['status'];
  elements: { id: string; kind: string; label: string; fields: FieldView[] }[]; // slides, scenes, caption, cover, music…
};
type FieldView = { path: string; kind: 'text' | 'color' | 'enum' | 'number' | 'media' | 'time' | 'bool'; value: unknown; options?: string[]; limit?: string };

type Touched = { element: string; what: 'words' | 'media' | 'look' | 'structure' | 'timing' | 'sound' };
type SetAside = { rule: string; where: string };
type ToolResult =
  | { ok: true; summary: string; touched: Touched[]; spentUsd: number; setAside?: SetAside[]; factsChanged?: boolean }
  | { ok: false; error: 'not_for_this_type' | 'bad_args' | 'not_found' | 'failed'; note: string; spentUsd: number };
type CheckResult = { hard: string[]; soft: SetAside[] }; // hard never bends (D16): fact check, quotes/numbers from the source, Real or AI? 50/50

type Snapshot = { recipe: unknown; files: string[] };
type ReportedChange = { what: string; errorCategory: ErrorCategory; stageTag: string; tools: string[] };

type ToolImpl<A> = {
  estimateUsd(args: A, post: LoadedPost): number;       // 0 for A, B, D and E; edit_html is 0 with `html`, the designer's price with `brief`
  run(ctx: KitCtx, args: A): Promise<ToolResult>;
};
type KitCtx = { q: Query; refs: ActionTarget; post: LoadedPost; meter: CostMeter; attachments: Attachment[]; now: () => Date };
type LoadedPost = { status: PostSnapshot['status']; recipe: unknown; view: RecipeView; files: string[] };

interface RevisionKit {
  vertical: Vertical;
  label: string;
  stageTags: readonly string[];
  guide: { steps: string; design: string; rules: string; fields: string }; // static text, in the system prompt
  load(q: Query, refs: ActionTarget): Promise<LoadedPost | null>;
  snapshot(q: Query, refs: ActionTarget): Promise<Snapshot>;
  restore(q: Query, refs: ActionTarget, snap: Snapshot): Promise<void>;
  tools: Partial<{ [T in ToolName]: ToolImpl<ArgsOf<T>> }>;
  factCheck(ctx: KitCtx, targets?: Target[]): Promise<CheckResult>;
  typeChecks(ctx: KitCtx): Promise<CheckResult>;
  render(ctx: KitCtx, touched: Touched[]): Promise<{ files: string[]; images: string[] }>; // runs the type's downstream steps (G3)
  view(ctx: KitCtx, target?: Target, atMs?: number): Promise<string[]>;                   // current render images for `view`
  unschedule(q: Query, refs: ActionTarget): Promise<{ ok: boolean; note: string }>;      // reuse today's
}
```

`read_post`, `read_guide`, `view`, `cost`, `ask`, `report`, `fact_check`, `type_checks` and `render` are implemented once in the engine on top of the kit's `load`, `guide`, `render`, `factCheck`, `typeChecks` and `estimateUsd`. The before/after checker (`lib/revisions/checker.ts`) is not a tool: the engine runs it inside `render`. Kits implement the B and C tools (including `edit_html`) and `browse`.

Two additions to the shared types, both in `kit.ts`:
- `ToolResult` (ok) may carry `follows: FollowOn[]` (`{ element, what, why }`): changes the tool made on purpose as a consequence (a Wild Card frame's new words rewrite its caption; a new voice line re-times an Explainer). The checker treats them as expected, not as unasked. A tool must not declare a change it should not make.
- `RevisionKit.html?: HtmlStore`: the kit's HTML for its elements (`elements`, `elementOf`, `htmlOf`, `textOf`, `save`, `handEdited`, `stillOpen`). A kit with a store gets `edit_html` and the hand-edited refusal (`TOOLS.md`).

---

## 5. Rules the engine enforces in code (not left to the prompt)

1. **Locked posts:** published and rejected posts are not edited (today's rule). Approved or scheduled posts go back to review before the first change (today's rule, D3).
2. **Snapshot first:** `kit.snapshot` runs before the first B or C tool of a message. Undo on that message calls `kit.restore` with it. Rows and files are never deleted.
3. **Money line (replaces the $2 OK of D9).** The line is per message: **$2.50** for every type, **$7** for Explainers and AI Drama (`okLineFor` in `agent.ts`). Before the first paid tool, the engine needs a `cost` call. A plan that would take the message's total spend past the line (or past the amount the person OK'd) puts the message in `waiting_ok` with the estimate; clear free changes made so far stay. A paid step that would pass the allowance pauses the same way. During the run, if real spend passes the allowance by more than $2, it pauses again, also on a text-only turn. On OK it resumes from where it stopped. See rule 5 for what happens past the line when the checker misses.
4. **Facts (D16):** after any tool returns `factsChanged: true`, the engine runs `fact_check` on the touched elements. A `hard` failure rolls back that tool's change (restore to the state before it) and the agent is told why; it can try another way once. If that fails too, the element is left as it was and the checker does not count it (it goes in `excused`). `edit_html` sets `factsChanged` when the visible words changed, so edited text is fact-checked like any other.
5. **Finish rules: the checker passes.** `report` is refused until `render` has run after the last change, `type_checks` has no `hard` items, and the before/after checker has passed on the latest render.
   - The checker runs inside `render`, never skipped. It is a separate model call that never sees the agent's conversation. It gets the person's words (every turn they typed), their attachments, the before images (from the snapshot), the after images (every frame this message rendered), the field diff between snapshot and now, the declared `follows` and the `excused` elements. It answers `{ done, misses, unasked }`. It passes only when `misses` and `unasked` are both empty.
   - A pass that names nothing made on a changed post counts as a miss. A reply that cannot be read, or a failed call, is a miss.
   - A miss goes back to the agent as the tool result, with the next route to try. The routes go up a ladder and never repeat one that missed: a narrow tool; `edit_html` on the element; a redraw from scratch (`edit_html` with `fresh`); then widen (a new picture, `swap_item`, the neighbouring elements), and round again. A failed render, a tool error or a missing working folder is a miss too.
   - There is no retry count and no tool-call cap. The only bound is money. Below the line, retries run on their own. Past the line, every miss pauses the message in `waiting_ok` before the next try; the pause names the retry's price (what the last try cost, never under $0.10), what was tried and what the checker still sees. **One OK covers one retry.** Changes already made stay.
   - `report` lists only changes the checker put in `done` (`matchDone`); anything else is dropped.
   - The only ways a message ends or pauses: the checker passes (`applied`), the money pause (`waiting_ok`), the agent's one question (`asking`), or a stop that is not a result (post locked or gone, the model unreachable: `failed`). There is no "Partly done" and no "Still not as you asked".
   - When a change needed a fallback route (`edit_html`) or took more than three attempts, the engine writes a `kind = 'gap'` row on `revisions.requests` (element, the person's words, routes tried, the last misses) for developers. `db/revisions_schema.sql` allows the kind.
6. **One question (D10):** at most one `ask` per message. Asking doesn't stop clear changes.
7. **No turn cap.** The 60-call cap is gone (the code still counts tool calls for the log). Money is the bound (rule 3 and 5).
8. **Spend:** every model call and paid step is metered (`CostMeter`) and stored on the message row; the Cost page reads it as today.

---

## 6. The agent call (`lib/revisions/agent.ts`, owned by Core)

- Model `claude-sonnet-5-5` (today's `EDITOR_MODEL`). Messages API with tools.
- **No caching (Tommy, 2026-12-13: revisions are quick runs; CLAUDE.md names this exception).** The tools array, the system blocks and the conversation carry no `cache_control`. Order is still tools, then system (block 1 = shared instructions, Core owns; block 2 = the kit's `guide` text, kit owns), then messages. The tools array is still the same fixed list for every type and every turn.
- **Prompt ownership (single ownership):** Core's shared instructions say how to use the tools, the flow and the engine rules in plain terms. Each kit's guide says only how that type is made (its steps, design system, house rules, fields). Neither restates the other. No example posts or example edits in either (prompt-review lens: no example pollution).
- Input: the person's message, attachments, the earlier box messages on this post with their outcomes (today's `threadOf`/`earlierOf`), and the reply if it is answering the agent's question.
- The checker (`checker.ts`) is a second, small vision call with its own instruction and no tools, on the same model as the agent, with no caching either. It is metered on the message.

---

## 7. Database (`db/revisions_schema.sql`, additive, owned by Core)

On `revisions.requests` (message rows, `kind = 'message'`):
- `vertical` check: add `field_notes` (the latest constraint dropped it) — all ten verticals.
- `status` check: add `waiting_ok`.
- New columns: `snapshot jsonb` (the `Snapshot`), `after_files jsonb` (files after the render, for before/after), `estimate_usd numeric(12,6)`, `ok_usd numeric(12,6)`, `ok_by text`, `attachments jsonb` (`Attachment[]`), `set_aside jsonb` (`SetAside[]`).

`kind = 'change'` rows keep their meaning: one per `ReportedChange`, with `error_category`, `stage_tag` and `instruction` (= `what`), so the error trends log keeps working. Their `before`/`after`/`part` stay null on new rows.

New table `revisions.tool_calls`: `id`, `message_id` → requests, `seq int`, `tool text`, `args jsonb`, `ok bool`, `summary text`, `spend_usd`, `created_at`. Read by the review screen's "what it did" list and by debugging. Never deleted.

`Attachment` = `{ id: string; kind: 'image' | 'link'; url: string; name?: string }`. Images go to the existing hub media storage; `find` takes `attachment_id` or `url` (G1). Credit and licence fields are filled as for any found image.

---

## 8. Gaps G1–G7 as build items

| Gap | Item | Owner |
|---|---|---|
| G1 | Box takes an image upload or a link (`attachments`); `find` takes `url`/`attachment_id` in every kit that has media | UI + each kit |
| G2 | A caption edit sets `caption_locked` in that type's recipe; the type's caption rebuild keeps a locked caption. Applies to LFD, Field Notes, AI Events (code-built captions) | those kits |
| G3 | `kit.render` runs the type's downstream steps for what was touched (voice → timing, captions, sound sync; slide → mosaic tile, caption) | each kit |
| G4 | A single-post rebuild for Field Notes, Trivia, Real or AI?, AI Drama, behind `kit.render` | those kits |
| G5 | `FINISHED_KEEP_DAYS` 1 → 7 in `lib/reel-ai-drama/production/disk.ts` (D17) | Drama kit |
| G6 | `design` on text on screen = a custom text plate, reusing `lib/revisions/text-on-screen-plate.ts` | text on screen kit |
| G7 | `cover` on AI Drama and text on screen: recipe fields `cover_at_ms` / `cover_url`; the publisher passes them to Instagram (`thumb_offset` / `cover_url`) | Drama + text on screen kits; one-line publisher change, Core |

---

## 9. Review screen (D23)

- On a finished message: **Before | After** side by side. Slide posts: the slides in order, changed ones marked. Videos: two players, same start time. Sources: `snapshot.files` and `after_files`.
- Under it: each `ReportedChange` in plain words, the set-aside rules, the real cost, and **Undo** (restores the whole message).
- `waiting_ok`: the estimate, the changes already made, and an OK button. `asking`: the one question with its two choices as buttons and a free text reply.
- Built only from `components/ui` parts and `brand/` tokens; the files are added to `brand/guarded.txt`; before/after shots with `npm run brand:snap` (CLAUDE.md "Hub UI = the design system").
- **Change from today:** per-change Undo goes; Undo is per message (follows from the approved flow, step 6).

---

## 10. Owners (one owner per file)

| Owner | Files | Depends on |
|---|---|---|
| **Core** | `lib/revisions/kit.ts`, `tools/schemas.ts`, `agent.ts`, `engine.ts`, `store.ts`, `worker.ts`, `registry.ts`, `db/revisions_schema.sql`, publisher cover line | — (lands first: types and schemas) |
| **UI** | `components/social-hub/post/RevisionBox.tsx`, new `BeforeAfter.tsx`, `lib/revisions/box-state.ts`, `box-hints.ts`, the box's server action for attachments | Core types |
| **Slides A** | `kits/carousels.ts`, `kits/last-few-days.ts` | Core types |
| **Slides B** | `kits/ai-events.ts`, `kits/field-notes.ts` | Core types |
| **Stories** | `kits/stories.ts`, `kits/ai-trivia.ts`, `kits/real-or-ai.ts` | Core types |
| **Text on screen** | `kits/text-on-screen.ts` | Core types |
| **Video** | `kits/explainers.ts`, `kits/reel-ai-drama.ts`, `lib/reel-ai-drama/production/disk.ts` | Core types |

Order: Core writes `kit.ts` and `tools/schemas.ts` first and commits them; then the six other owners build in parallel; then Core wires the registry. While building, `registry.ts` uses a kit when one is registered for that vertical and the old path otherwise, so each type moves over on its own. When all ten pass, one commit deletes the old path (D4).

After merge: redeploy the social worker (`./scripts/gcp/deploy-social-worker.sh`), since revisions run there.

---

## 11. Pass/fail checks

All offline; the model is stubbed with canned `tool_use` turns.

**Core**
- The tools array is byte-identical for every vertical and across turns; no request carries `cache_control` (test reads the built request).
- A stubbed run of `set` → `render` → `type_checks` → `report` ends `applied` (the checker ran inside `render` and passed), writes one snapshot, one `change` row per reported change, and the tool_calls log.
- `report` before `render` is refused; `report` with a hard `type_checks` item is refused.
- A plan that takes total spend past the line ($2.50; $7 for Explainers and Drama) goes to `waiting_ok`; one at the line runs. OK resumes from where it stopped.
- The checker's miss is returned to the agent and the loop goes on; `report` is refused until a check on the latest render passes. A pass that names nothing made on a changed post is a miss.
- Past the line, every retry pauses; one OK runs exactly one more retry.
- A tool that declares a `follows` change is not counted as unasked; an undeclared change is.
- `factsChanged` with a hard fact-check failure rolls back that change.
- A second `ask` in one message is refused. There is no tool-call cap.
- `edit_html` marks the element hand-edited; `set`, `write` and `design` on its look or words are refused; `find` and `generate` still fill its placeholders; text changed through HTML goes through the fact check; Undo restores the template.
- Undo restores the snapshot (recipe equal to before, file list equal).
- Locked and send-back-to-review rules hold as today's tests show.

**Each kit**
- **Coverage test:** for every leaf in `COVERAGE.md` that applies to its type, the tools in that leaf's chain exist in `kit.tools` (or the leaf is one of the two outside limits). One shared test file reads a table exported from `COVERAGE.md`'s leaves, so the coverage check is code, not a doc.
- Every B tool on a fixture post changes only the addressed field or element (others byte-equal).
- `snapshot` → change → `restore` gives the original recipe.
- `render` with `touched` redraws only touched elements and runs the downstream steps named in G3 for that type.
- Never-bend checks return `hard` on a fixture that breaks them; a broken house rule returns `soft`.
- Its gap items (§8) have a test each.

**UI**
- Before/after renders from fixture rows for a slide post and a video; `waiting_ok` and `asking` states render; Undo is one control per message; brand guard test passes.

Everything: `npx tsc --noEmit` clean (source), `npm test` with no new failures against the 15 known failures listed in the merge report.

---

## 12. Not in this build

- Shared code or template changes across posts (D5: post-to-post only).
- "What can I change?" answers (D15).
- Instagram-attached song timing on text on screen; captions on Stories (outside limits, `COVERAGE.md`).
