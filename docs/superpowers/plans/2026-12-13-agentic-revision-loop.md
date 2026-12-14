# Agentic Revision Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A revision box message keeps trying until an independent before/after visual check confirms the change. Any element of any type can be edited as HTML, and the only stops are Done, a money pause or a fact-check refusal.

**Architecture:** Extend the existing agent (`lib/revisions/agent.ts`).
- The engine runs a new checker (`lib/revisions/checker.ts`) automatically after every `render`. The agent's `look` tool is removed.
- The loop retries with an escalation hint until the checker passes.
- Each kit gains an `HtmlStore` adapter behind a new shared `edit_html` tool. A hand-edited element is drawn from its stored HTML.
- Photos come from one shared finder: photo bank first, then a targeted search of free sources.

**Tech Stack:** TypeScript, Next.js repo, `tsx --test` (node:test), Playwright (HTML to image), ffmpeg, HyperFrames (Explainers and Drama), Postgres (`revisions.requests`).

**Spec:** `docs/superpowers/specs/2026-12-13-agentic-revision-loop-design.md`

## Global Constraints

- Tests never call the live Claude API or `web_search`. The model is stubbed with canned replies (`tests/revisions-agent.test.ts` pattern: `fakeKit` `:27`, `stub` `:108`, `withKits` `:136`, `run` `:158`).
- **No prompt caching on revision calls.** Remove every `cachedSystemText`, `withConversationCache` and `withToolCache` use under `lib/revisions/` (Tommy, 2026-12-13).
- Money line per message:
  - **$7** for `explainers` and `reel_ai_drama`
  - **$2.50** for every other vertical
  - Past the line, **each retry pauses for an OK**, and one OK runs one retry.
  - It replaces `OK_LINE_USD = 2` for agent messages.
- The loop never ends unfinished. Outcomes are only: checker pass, the money pause, or a fact-check refusal. There is no call cap and no "editor stopped without finishing" end.
- Photo route for `find`, every type: the photo bank, then a targeted search of the free sources (Commons, NASA where it fits). Never type pools, never a made image in place of a photo. A supplied link or attachment is used as given.
- Made images only when the person asks (`generate kind=image`). For types whose house rules say "no AI images", a made image on request is a set-aside house rule (`SetAside`), shown on review.
- No new UI. The existing box states carry everything: applied, waiting_ok, asking.
- Worker sync: a change to agent or kit code ships with `./scripts/gcp/deploy-social-worker.sh` plus the Explainers worker's redeploy in the same session (`docs/social-overnight.md`).
- Capability notes: a kit whose tools change gets its `capability.ts` note updated in the same task (registry `lib/capabilities/`).
- Hub UI is untouched, so the brand guard doesn't apply.
- Applying a DB migration to Supabase is a live write: **ask Tommy before running it**. Read-only checks use `BEGIN READ ONLY; …; ROLLBACK;` and never a session `SET`.

## Review Focus

1. **A wrong checker loops forever on a correct change.** Expected: it reaches the money line and pauses per retry; it never spends past the line without an OK. *Test: Task 4 `a checker that always misses pauses at the line, then once per retry`.*
2. **Resuming after an OK on a long run.** The saved plan (`AgentPlan.agent.state`) must carry the new state fields (`misses`, `attemptStartUsd`, `lastVerdict`), or a resume restarts the escalation from rung 1. *Test: Task 4 `resume after a per-retry OK keeps the rung`.*
3. **A render that draws no frames (a caption-only change).** The checker judges from the diff alone and must be able to pass; it must not demand images. *Test: Task 3 `caption-only change passes on the diff with no images`.*
4. **A hand-edited element, then a request on its words through `set`.** Expected: a refusal that points to `edit_html`, never a silent no-op. Undo restores the template. *Test: Task 5.*
5. **A video post with no stored "before" images** (its working folder or files are gone). Expected: the checker runs with the diff and after images only, and says so in its input. It never fails the message. *Test: Task 3 `missing before images still checks`.*

---

### Task 1: Money lines, no caching, no call cap

**Files:**
- Modify: `lib/revisions/agent.ts` (`OK_LINE_USD` :52, `MAX_TOOL_CALLS` :58, `MAX_NUDGES` :97, `systemFor` :206, `lookTool` :607, loop :1076-1153)
- Modify: `lib/revisions/tools/schemas.ts` (drop `withToolCache`)
- Modify: `CLAUDE.md` (Prompt caching section), `docs/prompt-caching.md`
- Test: `tests/revisions-agent.test.ts`

**Interfaces:**
- Produces:
  - `export const OK_LINE_VIDEO_USD = 7`
  - `export const OK_LINE_OTHER_USD = 2.5`
  - `export function okLineFor(v: Vertical): number`
  - `systemFor(kit): Anthropic.TextBlockParam[]`, now with no `cache_control`

- [ ] **Step 1: Write failing tests**
  - `okLineFor('explainers') === 7`, `okLineFor('reel_ai_drama') === 7`, `okLineFor('carousels') === 2.5`.
  - `no request carries cache_control`: run `FINISH` with a stub that records each request. Assert that `JSON.stringify(req)` never contains `cache_control`, for the system, the tools and the messages.
  - `no tool-call cap`: a stub that issues 70 `read_post` calls and then a passing run ends `applied`.
  - `no nudge fail`: three text-only turns in a row, then a passing run, ends `applied`.
- [ ] **Step 2: Run and see them fail.** Run `npx tsx --test tests/revisions-agent.test.ts`. Expected: the 4 new tests FAIL.
- [ ] **Step 3: Implement.**
  - Remove `MAX_TOOL_CALLS`, the `cap` Stop kind, the cap branches, and the `MAX_NUDGES` fail. A text-only turn still gets the "act through the tools" nudge.
  - Set `allowanceUsd: Math.max(okLineFor(row.vertical), row.okUsd ?? 0)`.
  - Send `system` as plain blocks, `messages` raw, and `tools` without `withToolCache`.
  - Keep `priceAgentCall` working when usage has no cache fields.
  - Add to CLAUDE.md's caching rule: "Exception: revision agent and checker calls (`lib/revisions/`) use no caching (Tommy, 2026-12-13: quick runs)." Add the same line to `docs/prompt-caching.md`.
- [ ] **Step 4: Run the tests and see them pass.** Run `npx tsx --test tests/revisions-agent.test.ts`. Expected: PASS. Fix the older tests that asserted the 60-call cap or `cache_control` so they assert the new rule.
- [ ] **Step 5: Commit** with `git commit -m "Revisions: per-type money line, no caching, no call cap"`.

### Task 2: Follow-on changes, gap rows

**Files:**
- Modify: `lib/revisions/kit.ts` (`ToolResult` ok branch)
- Create: `db/revisions_agentic_loop.sql`
- Modify: `lib/revisions/store.ts` (next to `createReportedChange` :397)
- Test: `tests/revisions-store.test.ts`

**Interfaces:**
- Produces:
  - `export type FollowOn = { element: string; what: TouchedWhat; why: string }`
  - `ToolResult` ok branch gains `follows?: FollowOn[]`
  - `export type Gap = { element: string; words: string; routes: string[]; misses: string[]; attempts: number }`
  - `export async function createGap(q: Query, message: RevisionRow, g: Gap): Promise<RevisionRow>`, which inserts `kind = 'gap'`, `message_id`, `status 'applied'` and the JSON in `plan`.

- [ ] **Step 1: Write a failing test.** `createGap writes a gap row`: after `createGap`, the row has `kind = 'gap'`, `messageId = message.id`, and `plan` deep-equals the gap.
- [ ] **Step 2: Run it and see it fail.** Run `npx tsx --test tests/revisions-store.test.ts`.
- [ ] **Step 3: Implement.**
  - The migration replaces `requests_kind_check` with `CHECK (kind IS NULL OR kind IN ('message','change','gap'))`, following the pattern at `db/revisions_schema.sql:67-69`.
  - Mirror the same change in `revisions_schema.sql` so test DBs get it.
- [ ] **Step 4: Run it and see it pass.**
- [ ] **Step 5: Commit** with `git commit -m "Revisions: follow-on changes and gap rows"`. Don't apply the migration to Supabase; Task 12 asks Tommy first.

### Task 3: The checker

**Files:**
- Create: `lib/revisions/checker.ts`
- Create: `lib/revisions/stills.ts`
- Test: `tests/revisions-checker.test.ts`

**Interfaces:**
- Consumes: `AgentClient` (agent.ts), `FollowOn` (Task 2).
- Produces:
  - `export type Verdict = { done: string[]; misses: string[]; unasked: string[]; pass: boolean }`, where `pass` is `misses.length === 0 && unasked.length === 0`.
  - `export type CheckInput = { request: string; attachments: string[]; before: string[]; after: string[]; diff: string[]; follows: FollowOn[]; excused: string[]; notes: string[] }`
  - `export async function runChecker(client: AgentClient, readImage: (p: string) => Promise<Anthropic.ImageBlockParam | null>, input: CheckInput): Promise<{ verdict: Verdict; usage: CompleteUsage }>`
  - `export function parseVerdict(text: string): Verdict`
  - `export function recipeDiff(before: unknown, after: unknown, max = 80): string[]`, giving lines like `slides/3/headline: "Old" → "New"`, values cut to 200 chars.
  - `export async function stillsOf(files: readonly string[], atMs?: readonly number[]): Promise<string[]>`. Images are returned as they are; for `.mp4`, ffmpeg grabs frames at `atMs`, or 1000 ms when none are given. A missing file is skipped.
  - `export const CHECK_INSTRUCTION: string`
  - `export const CHECK_MAX_IMAGES = 40` (before and after together, split evenly)

`CHECK_INSTRUCTION` must say:
- Compare the before and after images and the diff against the person's words.
- List each part made in `done`, each part not made in `misses`, and each change nobody asked for in `unasked`.
- Items in `follows` and `excused` are expected; never list them.
- Sound can't be seen: judge sound changes from the diff.
- With no images, judge from the diff.
- Reply with one JSON object only: `{"done":[],"misses":[],"unasked":[]}`.

The model is `AGENT_MODEL` with `max_tokens 1200`, no caching and no tools. The request has no `tools` key, which is how the test stub recognises it.

- [ ] **Step 1: Write failing tests.**
  - `parseVerdict` reads the JSON, also when it's wrapped in a fence.
  - An unreadable reply gives `{misses: ['the check could not be read'], pass: false}`.
  - `recipeDiff` lists a changed headline and an added slide, and ignores unchanged fields.
  - `caption-only change passes on the diff with no images`: the stub replies `{"done":["caption"],"misses":[],"unasked":[]}`, and the request holds only text blocks.
  - `missing before images still checks`: with `before: []`, `notes` contains "no before images", the request text includes it, and the run returns a verdict.
  - `follows are passed as expected`: the request text lists them.
  - Images are capped at 40, with before and after split evenly.
- [ ] **Step 2: Run them and see them fail.** Run `npx tsx --test tests/revisions-checker.test.ts`.
- [ ] **Step 3: Implement.** For `stillsOf`, use ffmpeg via `spawnSync` the same way as `kits/explainers/live.ts:249`.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Commit** with `git commit -m "Revisions: before/after checker"`.

### Task 4: Wire the checker into the loop (retry, escalation, per-retry OK)

**Files:**
- Modify: `lib/revisions/agent.ts`: `AgentState` :226, `initState` :286, `renderTool` :536, `lookTool` :593 (delete), `reportTool` :659, `dispatch` :836, `loop`, `SHARED_INSTRUCTIONS` :160, `finishReport` :945
- Modify: `lib/revisions/kit.ts` (remove `look` from `TOOL_NAMES` and `ToolArgs`)
- Modify: `lib/revisions/tools/schemas.ts` (remove `look`)
- Test: `tests/revisions-agent.test.ts`, `tests/revisions-agent-routes.test.ts`

**Interfaces:**
- Consumes: `runChecker`, `recipeDiff`, `stillsOf` (Task 3); `createGap`, `FollowOn` (Task 2); `okLineFor` (Task 1).
- Produces these `AgentState` fields, replacing `lookAfterRender`, `lookMisses` and `lastMisses`:
  - `lastVerdict: Verdict | null`
  - `misses: Record<string, { seen: number; routes: string[] }>`, keyed by `normMiss(text)`: lowercased, with whitespace collapsed and end punctuation trimmed
  - `routesSinceCheck: string[]`
  - `follows: FollowOn[]`
  - `attemptStartUsd: number`
  - `lastAttemptUsd: number`
  - `attempts: number`
  - `excused: string[]`, the elements left as they were after two fact-check refusals
- Also produces `export const RETRY_FLOOR_USD = 0.1` and `export function rungHint(seen: number, tried: string[]): string`.

The behaviour to build:
1. **After `render`,** the engine runs the checker in the same tool call.
   - **Before images:** `stillsOf(run.snapshot.files, atMsOf(touched))`.
   - **After images:** `state.renderImages`.
   - **Diff:** `recipeDiff(run.snapshot.recipe, (await reload(run)).recipe)`.
   - **Follows and excused:** `state.follows` and `state.excused`.
   - The checker's cost is metered.
   - `render`'s tool result carries the verdict. `state.attempts += 1` and `lastAttemptUsd = spent − attemptStartUsd`. Then `attemptStartUsd` is set to `spent`.
2. **Pass:** the result says "Checked: everything asked for is made. Call report."
3. **Miss:**
   - For each miss key, add 1 to `seen` and add `routesSinceCheck` to `routes`.
   - Reset `routesSinceCheck`.
   - The result lists the misses and `unasked` items, then one `rungHint` per miss:
     - seen 1: a narrow tool
     - seen 2: `edit_html` on the element
     - seen 3: redraw the element's HTML from scratch with a brief
     - seen 4 and up: widen it (a new picture or asset, `swap_item`, the neighbouring elements), then go round again with briefs built from all misses so far
     - Always end with "do not repeat: {tried routes}".
   - **Per-retry OK:** if `state.spentUsd >= run.allowanceUsd`, the result is `stop: { kind: 'wait', estimateUsd: round6(spent + Math.max(lastAttemptUsd, RETRY_FLOOR_USD)) }`. The pause note says what was tried and what the checker still sees.
4. **`report` is refused** unless `state.changed === false` or `lastVerdict?.pass` holds for the latest render. Its `changes` are kept only when they match a `done` item (the agent's entries are matched to `done` by order; when the counts differ, use `done` texts as `what`). `notDone` holds only excused elements.
5. **Change tools** push their tool name onto `routesSinceCheck` and their `follows` onto `state.follows`.
6. **Fact-check refusal:** the second refusal on an element adds it to `excused`, and the note changes to "leave it as it was; the check will not count it".
7. **Gaps:** in `finishReport`, write one `createGap` per miss key whose routes include `edit_html`, or when `attempts > 3`.
8. **The system prompt** drops "use the narrowest tool", "If look misses, you get one more round" and the `look` step. It says:
   - Pick the fastest route to what the person asked for, either a field tool or `edit_html`.
   - Render after changes. The check runs on its own.
   - On a miss, try a different route and never repeat one that missed.
   - Photos come from `find` (photo bank, then a targeted search). Make an image with `generate` only when the person asks for one.

- [ ] **Step 1: Update the shared fixtures.** `FINISH` in the test file becomes `set → render (checker stub replies pass) → type_checks → report`. Delete the `look` tests and the "one more round" tests.
- [ ] **Step 2: Write failing tests.**
  - `unchanged render: checker misses, agent switches to edit_html, then passes`: `fakeKit` `set` succeeds but the render repeats the old image. The checker stub replies with a miss, then a pass. Assert the second render result mentions `edit_html` and the run ends `applied`.
  - `unasked change blocks the pass`.
  - `declared follow-on is not unasked`: the follows reach the checker request text.
  - `report refused before a passing check`.
  - `report drops changes the checker did not see`.
  - `rung hint climbs`: the same miss three times gives hints for a narrow tool, then `edit_html`, then a redraw, and each lists the tried routes.
  - `a checker that always misses pauses at the line, then once per retry`: carousels line $2.50, each attempt metered at $0.60. Assert the first pause comes once spend reaches $2.50, the estimate is spent + 0.60, the resume after the OK runs exactly one more attempt, and then it pauses again.
  - `explainers line is $7`: the same setup doesn't pause until $7.
  - `resume after a per-retry OK keeps the rung`.
  - `second fact refusal excuses the element and report can pass`.
  - `gap row written when edit_html was needed`.
- [ ] **Step 3: Run and see them fail.** Run `npx tsx --test tests/revisions-agent.test.ts tests/revisions-agent-routes.test.ts`.
- [ ] **Step 4: Implement** the behaviour above.
- [ ] **Step 5: Run and see them pass,** plus `npx tsx --test tests/revisions-*.test.ts`. Expected: all PASS. Kit tests that reference `look` are updated to the new finish.
- [ ] **Step 6: Commit** with `git commit -m "Revisions: checker after every render, retry until done, per-retry OK past the line"`.

### Task 5: The shared `edit_html` tool and hand-edited elements

**Files:**
- Modify: `lib/revisions/kit.ts`: add `edit_html` to `TOOL_NAMES` (after `design`), `KIT_TOOLS`, `CHANGING_TOOLS` and `ToolArgs`; add `HtmlStore`; `RevisionKit.html?`
- Create: `lib/revisions/toolbox/tools/edit_html.ts`
- Modify: `lib/revisions/tools/schemas.ts`
- Modify: `lib/revisions/agent.ts` (`kitTool`: the hand-edited refusal)
- Modify: `lib/revisions/coverage.ts` (the `edit_html` leaf counts for look and layout)
- Test: `tests/revisions-edit-html.test.ts`

**Interfaces:**
- `ToolArgs.edit_html = { target: Target; html?: string; brief?: string; fresh?: boolean }`. Exactly one of `html` and `brief` is given. `fresh: true` redraws from the brief without the current HTML (rung 3).
- The kit adapter, implemented in Tasks 6 to 10:

  ```ts
  export type HtmlStore = {
    /** Element ids that edit_html can edit. */
    elements(post: LoadedPost): string[];
    /** Current HTML (or scene module source for Explainers/Drama); media as the store's placeholders. */
    htmlOf(ctx: KitCtx, element: string): Promise<{ html: string; placeholders: string[]; language: 'html' | 'scene-module' }>;
    /** Stores it, marks the element hand-edited, returns the touched element (what: 'look'). */
    save(ctx: KitCtx, element: string, html: string): Promise<ToolResult>;
    handEdited(post: LoadedPost): Set<string>;
    /** Paths that still work on a hand-edited element (media, caption, alt text, clearing the custom design). */
    stillOpen(path: string): boolean;
  };
  ```
- `export function editHtmlTool(store: HtmlStore, designer: (input: { designSystem: string; brief: string; current?: string; placeholders: string[]; language: 'html' | 'scene-module' }, m: Metered) => Promise<{ html: string }>, designSystem: string): ToolImpl<ArgsOf<'edit_html'>>`
  - Its `estimateUsd` is 0 when `html` is given and `DESIGN_ESTIMATE_USD` for a `brief`.
  - It runs `designProblems` (`toolbox/engines/designer.ts:82`) on the result. Problems come back as `bad_args`, with the list.
  - `factsChanged` is true when `htmlText(old) !== htmlText(new)`.
- In `kitTool`: when `kit.html` exists and the target's element is in `handEdited`, `set`, `write` and `design` are refused unless `stillOpen(path)`. The refusal is `{error:'bad_args', note:'This element is hand-edited: change its look or words with edit_html.'}`.

- [ ] **Step 1: Write failing tests** with a fake kit whose `html` store keeps HTML in memory:
  - `edit_html with html saves and marks hand-edited`.
  - `edit_html with brief calls the designer with the current HTML`.
  - `fresh brief omits current`.
  - `set on a hand-edited element's words is refused and points to edit_html`.
  - `find still works on a hand-edited element`.
  - `changed visible text sets factsChanged`.
  - `placeholder missing is bad_args`.
  - `Undo restores the template`: snapshot, `edit_html`, restore, then `handEdited` is empty.
  - `a kit without html answers not_for_this_type`.
- [ ] **Step 2: Run and see them fail.** Run `npx tsx --test tests/revisions-edit-html.test.ts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass,** plus `tests/revisions-coverage.test.ts`.
- [ ] **Step 5: Commit** with `git commit -m "Revisions: edit_html tool and hand-edited elements"`.

### Task 6: HTML stores, carousels and Last Few Days

**Files:**
- Modify: `lib/social/render/fit-check.ts`: export `slideHtml` (:72) and add `export async function oneSlideHtml(post: unknown, index: number): Promise<string>`
- Create: `lib/revisions/toolbox/slide-html-store.ts`
- Modify: `lib/revisions/kits/carousels.ts`, `lib/revisions/kits/last-few-days.ts` (wire `html`; render draws hand-edited slides through the existing `customDesign` path at `carousels.ts:878-887` and `last-few-days.ts:1182-1197`)
- Modify: `lib/social/render/capability.ts`
- Test: `tests/revisions-kit-carousels.test.ts`, `tests/revisions-kit-last-few-days.test.ts`

**Interfaces:**
- `export function slideHtmlStore(o: { slideHtml: (post: unknown, index: number) => Promise<string>; key: 'customDesign' | 'customHtml'; placeholders?: Record<string, (post: unknown, index: number) => string | null> }): HtmlStore`, shared by Carousels and Last Few Days here and reused by AI Events and Field Notes in Task 7 (each kit keeps its existing field; no storage migration). Put it in `lib/revisions/toolbox/slide-html-store.ts` so Task 7 imports it from there.
  - It stores `{ html, brief: 'edit_html', at, handEdited: true }` under `slides/N/customDesign` (`CUSTOM_DESIGN_KEY`, `carousels/common.ts:123`).
  - `handEdited` reads `handEdited === true`.
  - Placeholders: none. Photos stay inline, as today (`design-live.ts:22`). `find` on a hand-edited slide replaces the old photo URL inside the stored HTML.
  - `stillOpen` covers caption paths, `alt_text` and clearing `customDesign`.

- [ ] **Step 1: Write failing tests** with the kit's stub deps:
  - `htmlOf returns the template slide's HTML`.
  - `edit_html saves under customDesign and render draws it with renderHtml`.
  - `find on a hand-edited slide swaps the URL in its HTML`.
  - `headline set on hand-edited slide refused` (this was the B2 bug).
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.** Use `renderToStaticMarkup` the way `fit-check.ts:88` does, for one slide.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit.**

### Task 7: HTML stores, AI Events and Field Notes

**Files:**
- Reuse: `slideHtmlStore` from `lib/revisions/toolbox/slide-html-store.ts` (Task 6) with `key: 'customHtml'` and the kit's placeholder; no new store file per kit
- Modify: `lib/revisions/kits/ai-events.ts`, `lib/revisions/kits/field-notes.ts`; their recipes gain `handEdited?: boolean` on the slide row
- Modify: `lib/field-notes/render/capability.ts`
- Test: `tests/revisions-kit-ai-events.test.ts`, `tests/revisions-kit-field-notes.test.ts`

**Interfaces:**
- **AI Events:** `htmlOf` = `oneSlideHtml` (Task 6) with the poster turned into `{{poster}}`. It stores `customHtml` (`ai-events/recipe.ts:25`). Render already draws it (`ai-events.ts:497-499`).
- **Field Notes:** `htmlOf` = `buildSlideHtml(layout)` (`lib/field-notes/render/SlideView.tsx:91`), with the photo data URI turned into `{{photo}}`. It stores `customHtml` (`field-notes/recipe.ts:28`). Render already draws it (`field-notes.ts:590-591`).
- **Both:** a `set` on `custom_html` stays open, and clearing it also clears `handEdited`. Text in custom HTML goes through the kit's fact check using `htmlText`. This closes audit D.

- [ ] **Step 1: Write failing tests.**
  - `htmlOf has the poster placeholder` (AI Events) and `htmlOf has the photo placeholder` (Field Notes).
  - `edit_html then render draws the custom HTML`.
  - `custom text is fact-checked`.
  - `clearing custom_html clears hand-edited`.
- [ ] **Step 2: Run and see them fail.** **Step 3: Implement.** **Step 4: Run and see them pass.** **Step 5: Commit.**

### Task 8: HTML store, Wild Card

**Files:**
- Create: `lib/revisions/kits/wild-card/html-store.ts`
- Modify: `lib/revisions/kits/wild-card.ts` (render: a hand-edited frame is drawn by `renderFrames` (`lib/wild-card/generator/render.ts:350`) from `recipe.post.composed.frames[n].html` without re-running the composer; the other frames work as today)
- Modify: `lib/wild-card/generator/capability.ts`
- Test: `tests/revisions-kit-wild-card.test.ts`

**Interfaces:**
- `htmlOf` = `composed.frames[n].html`, with the asset file paths as they are.
- `save` sets `composed.frames[n].html` and `composed.frames[n].handEdited = true`.
- A composer HTML frame with no mark isn't hand-edited.
- Words changes (`set`/`write`) on a frame that isn't hand-edited keep the composer path. Its caption rewrite is declared as `follows: [{ element: 'caption', what: 'words', why: 'Wild Card captions follow the frame words' }]`.

- [ ] **Step 1: Write failing tests.**
  - `edit_html frame renders without the composer`: the composer stub isn't called.
  - `write on a frame declares the caption follow-on`.
  - `missing assets on disk come back as a failed tool result, not an end`: the result is `ok:false` and the message carries on.
- [ ] **Step 2: Run and see them fail.** **Step 3: Implement.** **Step 4: Run and see them pass.** **Step 5: Commit.**

### Task 9: HTML path, Morning Download, Real or AI and AI Trivia

**Files:**
- Modify: `lib/stories/render/render.ts`: add `export function frameHtml(frame: FrameData): string`, one frame of `framesHtml` (:72)
- Create: `lib/revisions/kits/stories/html-store.ts`, shared by the `stories` and `real-or-ai` kits
- Modify: `lib/revisions/kits/stories/common.ts` (`redrawStills` :213): a hand-edited frame is drawn from its stored HTML with `htmlToPng` at 1080×1920, **opaque**, in place of the template
- Modify: `lib/stories/render-stage.ts` (`composeStoryFrameVideo` :130): a hand-edited band-clip frame passes its HTML layer as `over` to `composeFrameVideo` (`lib/video-finder/band.ts:113`), so the edit is in the MP4
- Create: `lib/revisions/kits/ai-trivia/html-store.ts`
- Modify: `lib/stories/trivia/render/clip.ts`: the clip build takes an optional `htmlOverride` per frame and uses it in place of the `TriviaSlide` markup in the HyperFrames project
- Modify: `lib/stories/render/capability.ts`
- Test: `tests/revisions-kit-stories.test.ts`, `tests/revisions-kit-real-or-ai.test.ts`, `tests/revisions-kit-ai-trivia.test.ts`

**Interfaces:**
- **Stories and Real or AI:** store at `frames/<n>/html` (`frame.copy.html`, `handEdited: true`). The overlay field stays as it is.
- **Trivia:** store at `frames/<n>/html`, with `htmlOf` = `renderToStaticMarkup(TriviaSlide)` for that frame.
- **Real or AI:** the round's image is a placeholder `{{image}}`, so a hand-edited frame keeps its truth-bearing image and `swap_item` still swaps it.

- [ ] **Step 1: Write failing tests.**
  - `stories htmlOf returns the frame markup`.
  - `hand-edited still frame is drawn from its HTML`.
  - `hand-edited band-clip frame passes its HTML as the over layer`.
  - `roa hand-edited frame keeps the image placeholder`.
  - `trivia htmlOverride reaches the clip build`.
- [ ] **Step 2: Run and see them fail.** **Step 3: Implement.** **Step 4: Run and see them pass.** **Step 5: Commit.**

### Task 10: HTML path, Text on Screen

**Files:**
- Create: `lib/reels/visual/html-plate.ts`
- Create: `lib/revisions/kits/text-on-screen/html-store.ts`
- Modify: `lib/revisions/kits/text-on-screen/media.ts` (`frameWith` :74, `composeReel` :91)
- Modify: `lib/reels/visual/capability.ts`
- Test: `tests/revisions-kit-text-on-screen.test.ts`

**Interfaces:**
- `export function plateHtml(copy: string, design: PlateDesign, width: number, height: number): string`. It is the starting HTML, matching the engine plate's layout (`center_y`, `font_px`, `line_height`, `text_width_px`, stroke, fill), in Roboto and Pragmatica as the engine uses them.
- `export async function htmlPlatePng(html: string, width: number, height: number): Promise<Buffer>`, a transparent PNG drawn in Playwright.
- The store keeps `plate/html` plus `handEdited`.
- When it's set, `frameWith` and `composeReel` use `htmlPlatePng` in place of `renderTextPlate`, and `overlayPlate` (`lib/reels/visual/overlay.ts:54`) is unchanged, so the hook and its sound keep their timing.

- [ ] **Step 1: Write failing tests.**
  - `plateHtml places the text at center_y`: check the HTML style string.
  - `hand-edited plate uses htmlPlatePng, not the engine`: the engine stub isn't called.
  - `hook timing unchanged`: the `overlayPlate` args are the same as without the edit.
- [ ] **Step 2: Run and see them fail.** **Step 3: Implement.** **Step 4: Run and see them pass.** **Step 5: Commit.**

### Task 11: Scene code store, Explainers and Drama

**Files:**
- Create: `lib/revisions/kits/explainers/html-store.ts`, used by both video kits
- Modify: `lib/revisions/kits/explainers.ts`: `design` (:285) now fills `custom_html` through the designer, so a design no longer marks the scene stale for the paid `redoScene`
- Modify: `lib/revisions/kits/explainers/files.ts` (:826-835): a hand-edited scene is mounted from `custom_html` and never queued for `redoScene`
- Modify: `lib/revisions/kits/reel-ai-drama.ts`, `lib/revisions/kits/reel-ai-drama/files.ts` (`custom[id]`, :248)
- Modify: `lib/explainers/render/capability.ts`
- Test: `tests/revisions-kit-explainers.test.ts`, `tests/revisions-kit-reel-ai-drama.test.ts`

**Interfaces:**
- `language: 'scene-module'`. `htmlOf` returns the scene module source (`assets/frames/<id>.js`, default export `{ground, draw(t)}` returning SVG) from the working folder.
- `save` writes:
  - Explainers: `scenes/<id>/custom_html` (`video-core.ts:84`)
  - Drama: `custom[id]`
  - and `handEdited: true`.
- Render re-renders the reel with the edited module mounted. The frame worker never runs for a hand-edited scene.
- If the working folder is gone (`FINISHED_KEEP_DAYS = 7`), `htmlOf` returns `ok:false` with "the working folder is gone; rebuild it from the stored recipe". The agent's next step is the kit's existing folder rebuild where there is one. Otherwise it is a miss the loop works around, never an end.

- [ ] **Step 1: Write failing tests.**
  - `htmlOf returns the scene module`.
  - `edit_html scene skips redoScene`: the redo stub isn't called and mount is called with the id.
  - `explainers design no longer queues a paid rebuild`.
  - `drama edit_html writes custom[id]`.
  - `missing folder is a failed tool result`.
- [ ] **Step 2: Run and see them fail.** **Step 3: Implement.** **Step 4: Run and see them pass.** **Step 5: Commit.**

### Task 12: One photo route, made images on request

**Files:**
- Create: `lib/revisions/toolbox/engines/bank-then-search.ts`
- Modify `find` in each kit that has photos, to use it:
  - `carousels` (`descriptions/carousels-live.ts:211`)
  - `last-few-days` (`descriptions/last-few-days-live.ts:122`)
  - `ai-events` (`ai-events.ts:~208`)
  - `field-notes` (`field-notes.ts:260-280`)
  - `stories` (`descriptions/stories-live.ts:105`)
  - `real-or-ai` (`:346`): real rounds only; AI rounds keep `swap_item`/`generate`
  - `wild-card` (`steps.ts:191`): it already does this, so switch to the shared helper
  - `reel-ai-drama` (`live.ts:169`)
  - `text-on-screen` (`text-on-screen.ts:356`)
- Modify `generate` in carousels (:913), stories (:400), ai-events (:361) and field-notes (:423): make the image on request with the Wild Card maker (`generatedPicture`, `lib/wild-card/generator/images.ts:265`). Return `setAside: [{ rule: 'Makes no AI images', where }]`.
- Modify: `lib/photos/capability.ts` and each touched kit's note
- Test: `tests/revisions-bank-then-search.test.ts`, plus one `find` test per kit file above

**Interfaces:**
- `export async function findBankThenSearch(o: { what: string; query?: string; kind?: string; size: { width: number; height: number }; deps: PhotoDeps }): Promise<{ url: string; credit: string; source: 'bank' | 'commons' | 'nasa' } | null>`. It is lifted from `findArchive` (`lib/wild-card/generator/images.ts:635-653`): `createBankReader` plus `{...PHOTO_PROFILES.carousel, licence:'open_or_government', sources:'archives'}`, then `findPhotos` (`lib/photos/find.ts:289`). The order is bank, then Commons, then NASA (`lib/photos/archive.ts:45-61`). The targeted query is written from `what` plus `query`.
- `null` comes back to the agent as a miss ("no photo found for …"), with the query used, so its next try can change the words.

- [ ] **Step 1: Write failing tests.**
  - `bank hit wins`.
  - `falls to commons when the bank is empty`.
  - `null when nothing fits`.
  - Per kit: `find calls findBankThenSearch, never the pool`.
  - `carousels generate on request sets aside the no-AI rule`.
- [ ] **Step 2: Run and see them fail.** **Step 3: Implement.** **Step 4: Run and see them pass** with `npx tsx --test tests/revisions-*.test.ts`. **Step 5: Commit.**

### Task 13: Contract docs, full suite, migration and deploy

**Files:**
- Modify: `planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md`: §5 finish rules become "the checker passes"; remove the `look` row; add `edit_html`
- Modify: `planning/Social Hub/2026-12-10-revisions-do-anything/TOOLS.md`

- [ ] **Step 1: Update the two docs** to match Tasks 1 to 12.
- [ ] **Step 2: Run the full suite.** Run `npm test` and `npx tsc --noEmit -p .`. Expected: no new failures against main's baseline. Name any failures that were already there.
- [ ] **Step 3: Commit** with `git commit -m "Revisions: contract docs for the agentic loop"`.
- [ ] **Step 4: Ask Tommy** before applying `db/revisions_agentic_loop.sql` to Supabase. On his yes, apply it with `psql "$DATABASE_URL" -X -f db/revisions_agentic_loop.sql`, then verify with `psql "$DATABASE_URL" -X -c "BEGIN READ ONLY; SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='requests_kind_check'; ROLLBACK;"`. Expected: the output includes `'gap'`.
- [ ] **Step 5: Ask Tommy** before pushing and deploying: `./scripts/gcp/deploy-social-worker.sh` and the Explainers worker's redeploy (`docs/social-overnight.md`). No live revision is run by the agent: Tommy tests from the hub's revision box.
