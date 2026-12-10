# Idea Swap Revision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person can ask any content type's revision box (or a "New idea" button on one-idea posts) for a different story or idea; slide posts swap one slide's item in place, one-idea posts build a new post for the same slot.

**Architecture:** A new fix kind `idea` runs through the existing one-box Revisions engine (`lib/revisions/*`). Slide types swap synchronously inside their description's `revise`, like any other fix. One-idea types start their normal build from `revise`, the row parks in a new `waiting` status, and the revisions worker polls the build each tick and hands the slot over when it is ready. Shared picking and matching live in one pure module; each type supplies its own passed-over list, named-idea path and per-item build.

**Tech Stack:** Next.js / TypeScript, Postgres (Supabase) via `Query`, `node:test` + PGlite through `tsx --test`, social worker (`helios-social-worker`) and explainers worker VMs.

**Spec:** `docs/superpowers/specs/2026-12-07-idea-swap-revision-design.md` (approved by Tommy 12-07). Read it before any task.

## Global Constraints

- No live Claude or `web_search` calls in tests or agent work; stub every build step and the editor (`complete`). CLAUDE.md Rule 1.
- Any new or changed `messages.create` uses prompt caching on the stable prefix (`lib/anthropic-cache.ts`). The editor's system prompt stays one cached static block per type.
- Never invent caps in code. `idea` caps go into `lib/revisions/caps.ts` only after Tommy approves the numbers in §Proposed caps; until then `capFor(v, 'idea')` is null and the engine refuses `idea` with `noCapNote`.
- Rule 2: a swap runs only on the one post a person asked about. No loop over posts or pools.
- Never print secrets; read-only DB checks only as `psql "$DATABASE_URL" -X -c "BEGIN READ ONLY; …; ROLLBACK;"`; DDL only from a checked-in `db/*.sql` file, never a session `SET`.
- Worker changes (anything under `lib/revisions/`, a description, or a build a description calls) redeploy in the same session: both revision workers (helios-social with `{exclude:'explainers'}`, helios-explainers with `{only:'explainers'}`) live on the one VM `helios-social-worker`, so `./scripts/gcp/deploy-social-worker.sh` covers both (`deploy-explainers-worker.sh` is a wrapper around it); also run the owning type's script when its build code changed (`deploy-reels-worker.sh`, `deploy-reel-ai-drama-worker.sh`). Never between 11:30 PM and 4 AM New York.
- Every content write is one guarded statement while the post is in preview or review; nothing is deleted from storage; published posts are locked.
- Plain notes, in the person's words. Say "text on screen", never "trial reels", in anything a person reads.
- Branches: work on the branch Tommy names; never create, switch or merge branches; never merge to main.
- Tests: `npx tsx --test tests/<file>.test.ts`; the full suite is `npm test`.

## Review Focus

1. **Pick-another with an empty passed-over list.** Every candidate is already in the post, retired or used. Expect `blocked` with "There's no other idea left to swap in. Name one or paste a link." and no spend. Test in Task 4 (`pickReplacement`) and in each type's swap test.
2. **The same idea named twice / the named idea is already on the post.** "Make it about X" where X is another slide of this post. Expect `blocked` "That's already in this post." Test in Task 4.
3. **Undo after the person revised the new post.** One-idea swap, then a wording fix on the new post, then Undo on the swap. Expect refusal "Undo the later changes on the new post first." Test in Task 6.
4. **The old post posts while the new one builds.** Expect the row to end `applied`-free: `blocked` with "It posted before the new idea was ready", new post left in the pool unslotted, nothing archived. Test in Task 6.
5. **A worker restart while a swap is `waiting`.** Start-up sweep must not fail `waiting` rows; the next tick keeps polling. Test in Task 3.

---

## Proposed caps (for Tommy to approve)

Measured on 12-07 from the cost ledgers the Cost page reads (`lib/social-hub/queries/costs.ts`), last 30–45 days, read-only (`BEGIN READ ONLY; …; ROLLBACK;`). "Expected" is what one swap should spend on that type's build, and it is what `estimate('idea')` returns. The cap is the expected spend per revision; the ceiling is the hard stop (`lib/revisions/caps.ts` semantics). The editor call that reads the box message (about $0.01–0.02, Sonnet, cached) is billed on the message row, not under these caps.

| Type | What one swap pays for | Measured | Expected | Cap | Ceiling |
|---|---|---|---|---|---|
| Morning Download | one story: writer (Opus), fact check (Haiku), photo + band, optional video find | sets avg $0.215 (p90 $0.47) over 4.2 stories; writer $0.14, video finder $0.18, photos $0.05 per set | $0.10 | $0.25 | $0.60 |
| Last Few Days | one story: writer, fact check, photo rung, vision check | runs avg $0.56 (p90 $0.77, max $0.81) over 5.9 stories | $0.10 | $0.25 | $0.60 |
| AI Events | a pool pick, one slide render; no model | runs avg $0.02 for 8 events | $0.00 | $0.05 | $0.10 |
| Field Notes | one tip: new single-tip writer + editor, render | runs avg $0.125 (p90 $0.22) over 5 tips | $0.05 | $0.15 | $0.40 |
| Real or AI? | a pool pick, two frame renders; no model | sets avg $0.0008 | $0.00 | $0.05 | $0.10 |
| AI Trivia | one question: trivia check (Sonnet + web_search, existing), two frames | sets avg $0.053 (p90 $0.063, max $0.063) | $0.06 | $0.15 | $0.40 |
| Carousels | a pinned one-story run (hook pass on) | run spend per post made avg $1.15; per-story direct avg $0.72 (p90 $0.78, max $0.80) | $1.15 | $1.50 | $2.50 |
| Text on Screen | one reel: copy, frame, motion, song (~$0.76) + one Kling clip ($0.42) | run cost events avg $0.76 per run (1 reel a run); Kling 2.5 at $0.042/s × 10 s | $1.20 | $1.50 | $2.50 |
| Explainers | one full render | jobs avg $16.52 (p90 $19.82, max $22.14), n=21; 43 min median, 177 min max | $16.50 | $1.00 | $25.00 |
| AI Drama | one full render | jobs avg $7.54 (p90 $9.58, max $10.80), n=20; 111 min median, 268 min max | $7.50 | $1.00 | $12.00 |

Explainers and AI Drama caps sit deliberately BELOW their expected spend, so every swap on them stops at `paused_at_cap` and shows "estimated at $16.50 … above the $1.00 cap" before anything starts (spec anti-goal: no big render unseen). The person's "Allow" (`continueAfterCeiling` with the shown amount) runs it; the ceiling then bounds it. The build itself is also capped at the ceiling or the allowed amount, whichever is higher (Task 6), since its spend happens in another unit. AI Drama's own daily render and spend caps still apply; a swap they refuse ends `blocked` with their reason. All Explainers and AI Drama jobs in the window were `development` mode; their production spend may differ, so read these two rows as a range to revisit after the first ten swaps.

AI Drama has no approved cap of any kind today (`CAPS` has no `reel_ai_drama` entry), so its caption wording fixes are refused at submit. Approving only `idea` keeps wording refused per fix.

Nothing below writes a cap until Tommy approves this table. Each phase's last task adds only its own types' rows.

### Builder's calls this plan makes (Tommy can overrule any before the build)

1. **The long-build wait is a new status, `waiting`**, not a flag on `running`, so the 2-hour stale guard and the restart sweep never touch it (Task 3).
2. **AI Trivia rebuilds its set in place** rather than making a second set: the database allows one live set per day and slot, and no "build from this question" path exists. The set row keeps its slot throughout (Task 18).
3. **Undo of a swap removes the one archive row that swap wrote.** Every archive reader matches `kind = 'archive'` with no "undone" flag, so removing exactly that row is the only reversal. No post, file or other row is deleted (Phase 2 note, Task 6).
4. **The retired post is "archived" by rejecting it with its prior approval saved**, not by the hub's Delete, because Delete sends the idea back to the pool (Task 6).
5. **Carousels, Text on Screen, Explainers and AI Drama builds get a "swap" option** so they do not book their own slot, and take the revision's ceiling as their own spend cap (Tasks 13–15, 19).
6. **Text on Screen never confirms its paid web search** when a named topic has no article; it asks for a link instead (Task 14).

---

## File map

- `db/revisions_idea_swap.sql` (new): `waiting` status, `wrong_idea` category, `pending jsonb`; later appended: `field_notes` in the vertical check (Task 20).
- `lib/revisions/types.ts`: `idea`, `wrong_idea`, `waiting`, `IdeaArgs`, `IdeaBuildRef`, `PartState.swap/retired`, new `RevisionResult` arms, `pollIdea`, `ideaUndoBlocker`.
- `lib/revisions/store.ts`: waiting-row functions; swap-aware item lists.
- `lib/revisions/engine.ts`, `lib/revisions/worker.ts`: `started` → `waiting`; `pollWaiting`; swap-aware Undo; `asking` from a change row.
- `lib/revisions/editor.ts`: `IDEA_ARGS_GUIDE`, `wrong_idea` gloss, one rule line.
- `lib/revisions/idea.ts` (new, pure): args, picking, topic matching, notes, `IDEA_ESTIMATE_USD`.
- `lib/revisions/idea-swap.ts` (new): one-idea slot handover, retire/unretire, undo blocker, too-late check.
- `lib/revisions/actions.ts`, `lib/publishing/actions/types.ts`, `app/api/social-hub/actions/new-idea/*`, `lib/social-hub/house.ts`, `components/social-hub/house/ActionBar.tsx`: the "New idea" button.
- One description per type (`lib/revisions/descriptions/*.ts`, `lib/reel-ai-drama/revisions.ts`, new `lib/revisions/descriptions/field-notes*.ts`) and its live deps file; `lib/revisions/box-hints.ts`; `lib/revisions/caps.ts` (after approval only).
- Build entry points get one option each so a swap's build neither books its own slot nor outspends the row: `lib/social/overnight/runs.ts` + `schedule.ts` (Carousels), `lib/reels/visual/finish.ts` (Text on Screen), `lib/explainers/repository.ts` (Explainers), `lib/reel-ai-drama/requests.ts` (AI Drama).

---

## Phase 1: the `idea` kind, editor, numbering fix, button shell

Ships nothing a person can run yet (no type lists `idea`, no cap is approved); every later phase builds on it.

### Task 1: Schema and types for `idea` and `waiting`

**Files:**
- Create: `db/revisions_idea_swap.sql`
- Modify: `db/revisions_schema.sql` (same statements appended, idempotent), `lib/revisions/types.ts`, `lib/revisions/store.ts`
- Test: `tests/revisions-store.test.ts`

**Interfaces:**
- Produces:
  - `FixKind` gains `'idea'`; `ERROR_CATEGORIES` gains `'wrong_idea'` (after `'motion'`).
  - `RevisionStatus` gains `'waiting'` (a one-idea build is running elsewhere; the row is not stuck).
  - `IdeaArgs = { topic?: string; url?: string }` and `PartState.swap?: { itemId: string; refs: ActionTarget }` (the new post a one-idea swap made) and `PartState.retired?: { adjustmentIds: string[]; usedKeys: string[] }` (what the swap retired, so Undo can put it back).
  - `RevisionRow.pending: IdeaBuildRef | null` where `IdeaBuildRef = { kind: string; id: string; startedAt: string; newItemId?: string }`.
  - Store: `markWaiting(q, id, before: PartState, pending: IdeaBuildRef, spentUsd: number): Promise<boolean>` (only from `running`); `claimWaiting(q, filter: ClaimFilter, limit: number): Promise<RevisionRow[]>` (rows `waiting`, oldest `started_at` first, `FOR UPDATE SKIP LOCKED`); `markAppliedFromWaiting(q, id, {before, after, costUsd}): Promise<boolean>` and `markEndedFromWaiting(q, id, status, note, costUsd): Promise<boolean>` (both guarded on `status = 'waiting'`).
  - `recentForItem`, `listForItem` and `latestApplied` also return a row whose `after->'swap'->>'itemId'` equals the asked item (so both posts' Revise lists show a one-idea swap, and Undo works from the new post).

- [ ] **Step 1: Write the failing tests** in `tests/revisions-store.test.ts`:
  - `waiting rows are claimed by claimWaiting, not by claimNextRequested or failStaleRunning`: create a row, `markRunning`, `markWaiting`; assert `claimNextRequested` returns null, `failStaleRunning(q, {olderThanMs: 0})` returns `[]`, `claimWaiting(q, {}, 5)` returns the row with `pending.kind === 'carousels_run'`.
  - `markAppliedFromWaiting only moves a waiting row`: on an `applied` row it returns false and changes nothing.
  - `a one-idea swap shows on both posts`: row on item A with `after.swap.itemId = B` is in `recentForItem(q, B)` and is `latestApplied(q, B, {kind:'post', key:'post'})`.
  - `wrong_idea is a valid error category`: `createChange` with `errorCategory: 'wrong_idea'` inserts.
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-store.test.ts`. Expected: FAIL (`markWaiting` not exported; check constraint rejects `wrong_idea`).
- [ ] **Step 3: Write `db/revisions_idea_swap.sql`**: drop and re-add `requests_status_check` with `'waiting'` added, `requests_error_category_check` with `'wrong_idea'` added, and `ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS pending jsonb`. Keep each constraint's other values exactly as live (checked 12-07: status list = the ten in `RevisionStatus`; error list = `ERROR_CATEGORIES`). Append the same to `db/revisions_schema.sql`. Then the types and store functions above; `toRow` maps `pending`.
- [ ] **Step 4: Run** the test file again. Expected: PASS. Then `npx tsx --test tests/revisions-*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `db/revisions_idea_swap.sql db/revisions_schema.sql lib/revisions/types.ts lib/revisions/store.ts tests/revisions-store.test.ts` — "Revisions: idea fix kind, waiting status, swap-aware item lists".

The DDL is applied to the live DB in Task 8 (the phase's deploy), not here.

### Task 2: Editor knows `idea`

**Files:**
- Modify: `lib/revisions/editor.ts`
- Test: `tests/revisions-editor.test.ts`

**Interfaces:**
- Consumes: `FixKind 'idea'`, `'wrong_idea'` (Task 1).
- Produces: `IDEA_ARGS_GUIDE: string` exported from `lib/revisions/editor.ts`, the text every description puts at `argsGuide.idea`:
  `"Only when the person wants a different story, event, tip, round or idea, not a fix to the one there. args.topic: the topic or headline they named, in their words (leave out if they named none). args.url: a link they pasted (leave out if none). Both left out means pick another one."`

- [ ] **Step 1: Failing tests:**
  - `system prompt lists wrong_idea with its gloss` — `systemPrompt` for a fake description with `fixKinds: ['wording','idea']` contains `wrong_idea: the post has the wrong story or idea and the person wants a different one`.
  - `an idea change keeps topic and url args` — `validatePlan` of `{status:'ok', changes:[{part:{kind:'frame',key:'3'}, fixKind:'idea', stageTag:…, instruction:'pick a new story', args:{url:'https://x.test/a'}, errorCategory:'wrong_idea', errorDetail:'…'}]}` yields one change with `args.url`.
  - `idea is skipped for a type without it` — same plan against a description whose `fixKinds` lack `idea` lands in `skipped` with "can't take that kind of change".
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-editor.test.ts`. Expected: FAIL on the gloss.
- [ ] **Step 3: Implement** the gloss line (append `wrong_idea: …` to the category glosses) and add one rule line: `"- A different story or idea for a part is one change of fixKind idea on that part, never a wording change."` Both are static text, so the cached prefix stays one block per type.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** — "Revisions editor: idea fix kind and wrong_idea category".

### Task 3: Engine and worker: `waiting` and swap-aware Undo

**Files:**
- Modify: `lib/revisions/types.ts`, `lib/revisions/engine.ts`, `lib/revisions/worker.ts`, `scripts/social_worker.ts` and the explainers worker's loop (wherever `claimAndRunRevisions` is called)
- Test: `tests/revisions-engine.test.ts`, `tests/revisions-worker.test.ts`

**Interfaces:**
- Consumes: Task 1 store functions.
- Produces:
  - `RevisionResult` gains `| { ok: 'started'; before: PartState; pending: IdeaBuildRef }` (a one-idea build was queued; nothing on the post changed yet).
  - `ContentTypeDescription` gains optional `pollIdea?(ctx: { q: Query; refs: ActionTarget; row: RevisionRow; pending: IdeaBuildRef }): Promise<IdeaPoll>` where
    `IdeaPoll = { state: 'building'; spentUsd: number } | { state: 'ready'; after: PartState; spentUsd: number } | { state: 'ended'; status: 'failed' | 'blocked'; note: string; spentUsd: number }`.
    `ready` means the description has ALREADY made the one guarded slot handover (new post in the old slot, status review; old post archived; old idea retired). `ended` means nothing moved.
  - `ContentTypeDescription` gains optional `ideaUndoBlocker?(q: Query, row: RevisionRow): Promise<string | null>` (a note when Undo must be refused).
  - Engine: `pollWaiting(deps: EngineDeps, row: RevisionRow): Promise<void>`.
  - Worker: `claimAndRunRevisions` also polls up to `max` waiting rows per tick through `pollWaiting`, after the requested rows.

- [ ] **Step 1: Failing tests** (fake description registered with `registerDescription`):
  - `a started build parks the row waiting`: `revise` returns `{ok:'started', …}`; row ends `waiting`, `pending` stored, `spend_usd` = meter spend, no `markApplied`.
  - `pollWaiting applies on ready`: fake `pollIdea` returns `ready`; row `applied`, `after.swap.itemId` set, `spend_usd` = `spentUsd`.
  - `pollWaiting ends on ended`: row `blocked` with the note; nothing else.
  - `building leaves it waiting and records spend so far`.
  - `pollWaiting past the ceiling`: `spentUsd` > ceiling on `building` → row stays `waiting` (the build's own cap stops it; see Task 6), one notify "passed its ceiling". On `ready` past ceiling → still applied (the build is done; money is spent) with a note naming the overrun.
  - `undo of a swap row is refused when ideaUndoBlocker says so`: note returned verbatim; nothing restored.
  - `undo of a swap row guards on the NEW post`: `editable` loads `after.swap.refs` (the old post is archived and would read as locked).
  - Worker: `start-up sweep leaves waiting rows` and `a tick polls waiting rows after requested ones` (Review Focus 5).
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-engine.test.ts tests/revisions-worker.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `runSteps`, treat `result.ok === 'started'` before the post-change reload: `markWaiting(q, row.id, result.before, result.pending, meter.spent)`; no second `load`, no `sendBackToReview` (Global: one-idea swaps keep the old post's schedule). In `editable`, when `row.after?.swap` (or `row.status === 'applied' && row.fixKind === 'idea'` with a swap), load `row.after.swap.refs`. In `undoRevision` / `restoreOriginal`, call `ideaUndoBlocker` first for `fixKind === 'idea'` rows. A description without `pollIdea` whose `revise` returns `started` is a programming error: end `failed` "This type can't wait for a build yet."
- [ ] **Step 4: Run** both test files, then `npx tsx --test tests/revisions-*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** — "Revisions engine: waiting builds and swap-aware undo".

### Task 4: Shared idea picking (`lib/revisions/idea.ts`)

**Files:**
- Create: `lib/revisions/idea.ts`
- Test: `tests/revisions-idea.test.ts`

**Interfaces:**
- Produces (pure, no I/O):
  - `ideaArgs(it: Interpretation): IdeaArgs` — trims; `url` kept only if it parses as http(s); a topic that is itself a URL moves to `url`.
  - `type IdeaCandidate = { key: string; headline: string; url?: string; rank: number }`.
  - `pickReplacement(cands: IdeaCandidate[], exclude: ReadonlySet<string>): IdeaCandidate | null` — lowest `rank` not in `exclude`.
  - `matchTopic(cands: IdeaCandidate[], topic: string, exclude: ReadonlySet<string>): { hit: IdeaCandidate } | { inPost: true } | { none: true }` — case- and punctuation-insensitive; a hit when every word of the topic (stop words dropped) appears in the headline, or the normalized topic is a substring of it; best = most matched words, then lowest rank. `inPost` when the only hits are in `exclude`.
  - Note constants (exact copy): `NO_IDEA_LEFT = "There's no other idea left to swap in. Name one or paste a link."`, `ALREADY_IN_POST = "That's already in this post."`, `ASK_FOR_LINK = "I couldn't find that in the pool. Paste a link and I'll use it."`, `PICKS_ONLY = (label) => \`${label} can only swap in an idea it already has, so nothing was changed. Say "pick another one" or name one from its pool.\``.
  - `RevisionResult` gains `| { ok: false; reason: 'asking'; note: string }` (types.ts), and the engine marks such a change row `asking` with `question = note` (engine.ts; one test in `tests/revisions-engine.test.ts`: `an asking result parks the change row asking`). The worker's `threadOf` includes the questions of the change rows of each message in the chain (one test in `tests/revisions-worker.test.ts`: a reply "https://x.test/a" under a message whose change asked for a link reaches the editor with the question in the thread).
- [ ] **Step 1: Failing tests** for each function and the two engine/worker tests, including Review Focus 1 and 2.
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-idea.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the three test files. Expected: PASS.
- [ ] **Step 5: Commit** — "Revisions: shared idea picking, matching and the ask-for-a-link turn".

### Task 5: Morning Download story numbering

**Files:**
- Modify: `lib/revisions/descriptions/stories.ts` (part text in `load`, ~:406)
- Test: `tests/revisions-stories.test.ts`

**Interfaces:**
- Consumes: existing `storyIndex()` (:230). Produces: story-frame part text `Frame ${seq} of ${n} (story ${k} of ${m}, shown as "${pad(k)} / ${pad(m)}"): …`; other roles unchanged.

- [ ] **Step 1: Failing test** `story frames say their on-screen number`: a 4-frame set (opener + 3 stories) loads frame 3 with text containing `story 2 of 3, shown as "02 / 03"`.
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-stories.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** at :406 with `storyIndex(...) + 1` and the story-frame count.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — "Morning Download revisions: story frames carry their on-screen number". (This file has another session's uncommitted edits in the shared checkout; stage hunks with `git add -p` and commit only yours.)

### Task 6: One-idea swap kit (shared slot handover)

**Files:**
- Create: `lib/revisions/idea-swap.ts`
- Modify: `lib/revisions/idea.ts` (add `IDEA_ESTIMATE_USD`)
- Test: `tests/revisions-idea-swap.test.ts` (PGlite with `social_hub` schema loaded)

**Context the implementer needs:** a slot is a `social_hub.schedule` row (`content_item_id`, `idea_ref`, `status`, `approved_at`). Two unique indexes forbid booking the new item into the old slot while the old booking is live, so the handover is ONE statement that rewrites the booking's `content_item_id`/`idea_ref`. No function moves a booking between items today (`rebookSlot`/`rescheduleItem` only move date/slot). No "archive a post" exists: `deleteItem` returns the idea to the pool, the opposite of retiring it, so do not use it. The publisher releases only approved bookings (`lib/publishing/publisher.ts:100-117`); an unapproved one is cancelled at release, so a new post in review holding the slot never posts unseen. Text on Screen bookings belong to the idea (`idea_ref = post_idea_id`, content item may be null).

**Interfaces:**
- Produces:
  - `IDEA_ESTIMATE_USD: Partial<Record<Vertical, number>>` = the "Expected" column of §Proposed caps (an estimate from measured spend, not a cap).
  - `type SlotHolder = { itemId: string | null; ideaRef: string }`.
  - `handOverSlot(q, a: { vertical: Vertical; from: SlotHolder; to: SlotHolder }): Promise<{ ok: true; scheduleId: string | null; oldApproval: { decision: string; via: string } | null } | { ok: false; note: string }>` — in one CTE: the old holder's booking with `status = 'scheduled'` (if any) gets `content_item_id/idea_ref` of `to` and `approved_at = NULL`; the old item's approval becomes `decision = 'rejected', via = 'user'` (the prior row is returned so Undo can put it back exactly; `via` keeps its existing check values); any booking `to` made itself is cancelled first. Refuses (`ok:false`) when the old booking is `publishing` or `published`.
  - `undoHandOver(q, a: { vertical; from: SlotHolder; to: SlotHolder; scheduleId: string | null; oldApproval }): Promise<{ ok: boolean; note: string }>` — the reverse in one CTE; the new item's approval becomes rejected.
  - `retireIdea(q, vertical, ideaId, by): Promise<string>` (writes one `archive` adjustment, returns its id) and `unretireIdea(q, adjustmentId): Promise<void>` (removes exactly that row; see Phase 2 note).
  - `tooLate(q, from: SlotHolder): Promise<boolean>` — the old booking is `publishing`/`published`, or the old post is published.
  - `swapUndoBlocker(q, row: RevisionRow, newPostPublished: boolean): Promise<string | null>` — `"The new post has posted, so the swap can't be undone."` / `"Undo the later changes on the new post first."` (any `applied` row on `after.swap.itemId` other than this one, newer than it) / null. Used by each one-idea type's `ideaUndoBlocker`.
  - Ceiling rule for queued builds: every one-idea `revise` passes `max(cap.ceilingUsd, row.overrideUsd)` as the build's own spend cap (Tasks 13–15, 19); `pollIdea` reads the build's recorded spend as `spentUsd`.
  - Stuck-build rule: a `waiting` row whose build is still queued (not started) 24 h after `pending.startedAt` ends `failed` "The new idea's build never started. The old post was kept." (in `pollWaiting`, Task 3 file; one test there).

- [ ] **Step 1: Failing tests:**
  - `hands an approved, scheduled slot to the new item`: booking moves, `approved_at` cleared, old approval now rejected, returned `oldApproval` = approved.
  - `undo puts slot and approvals back exactly`.
  - `a post in review with no booking hands over nothing but the rejection`.
  - `refuses when the old booking is publishing` (Review Focus 4).
  - `a booking the new build made itself is cancelled, so the indexes never collide`.
  - `text on screen: an idea-owned booking (null item) moves by idea_ref`.
  - `swapUndoBlocker` three cases (Review Focus 3).
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-idea-swap.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** — "Revisions: slot handover kit for one-idea swaps".

### Task 7: "New idea" button shell

**Files:**
- Modify: `lib/revisions/actions.ts`, `lib/publishing/actions/types.ts` (`ActionVerb` gains `'newIdea'`), `lib/social-hub/house.ts` (`actionsFor`), `lib/social-hub/views/actions.ts` (`labelFor`, `rankFor`), `components/social-hub/house/ActionBar.tsx`
- Create: `app/api/social-hub/actions/new-idea/route.ts` + `handler.ts` (same shape as `actions/revise`)
- Test: `tests/revisions-actions.test.ts`, `tests/social-hub-house.test.ts` (or the file that already tests `actionsFor`)

**Interfaces:**
- Consumes: `IDEA_ARGS_GUIDE`, `ideaArgs` (Tasks 2, 4).
- Produces:
  - `ContentActions.newIdea(t: ActionTarget, by: string, input: { topic?: string }): Promise<ActionOutcome>` from `reviseVerbs`. It makes the same rows the box would, without an editor call: a `message` row with instruction `New idea: ${topic}` or `New idea: pick another one`, and one `change` row (`createChange`) with interpretation `{ part: {kind:'post', key:'post'}, fixKind: 'idea', stageTag: desc.stageTags[0], instruction, args: topic is a URL ? {url} : topic ? {topic} : {} }`, `errorCategory: 'wrong_idea'`, then `markPlanned`. Refused like `revise` (no description, no `idea` in `fixKinds`, no cap, locked post), with the same notes.
  - `actionsFor` adds a `newIdea` plan, labelled "New idea", next to `hardRegenerate`, only when the type's description lists `idea` AND its `load` has a `post` part (so the button appears per type as Phase 3/4 land, and never on slide posts).
  - `ActionBar`: clicking "New idea" opens one optional text line, placeholder exactly `What should it be about? Leave empty and I'll pick one`, and posts `{ topic }` to `/api/social-hub/actions/new-idea`. The result shows in the same Revise list (it reads the same rows).

- [ ] **Step 1: Failing tests:** `newIdea files a message and one idea change with no editor spend`; `an empty topic is pick another one (args {})`; `a pasted link becomes args.url`; `refused with the cap note when no idea cap is approved`; `actionsFor shows New idea only for a type whose description lists idea and has a post part` (use a fake description).
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-actions.test.ts tests/<house test>.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both, then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** — "New idea button: files an idea revision on the whole post".

### Task 8: Phase 1 deploy

- [ ] **Step 1:** `npm test`. Expected: PASS (all suites).
- [ ] **Step 2:** Apply DDL: `psql "$DATABASE_URL" -X -f db/revisions_idea_swap.sql`. Check: `psql "$DATABASE_URL" -X -c "BEGIN READ ONLY; SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname IN ('requests_status_check','requests_error_category_check'); SELECT column_name FROM information_schema.columns WHERE table_schema='revisions' AND column_name='pending'; ROLLBACK;"`. Expected: `waiting` and `wrong_idea` listed; `pending` present.
- [ ] **Step 3:** Outside 11:30 PM–4 AM: `./scripts/gcp/deploy-social-worker.sh`. Expected: the helios-social and helios-explainers units restart; their logs show `revisions_restart_swept` or no sweep, and no errors.
- [ ] **Step 4:** Push the branch and open a PR (Vercel ships the route and UI). Report to Tommy: nothing visible yet beyond the numbering fix.

## Phase 2: slide posts that already take revisions

Each task adds `'idea'` to the type's `fixKinds`, `argsGuide.idea = IDEA_ARGS_GUIDE`, `estimate('idea')`, a box hint (`BOX_HINTS[v].can` gets `{kind:'idea', text:'swap a story for another'}` worded per type; `tests/revisions-box-hints.test.ts` keeps `can` equal to `fixKinds`), and a `reviseIdea` branch in `revise`. Shared shape of every slide swap:

1. `ideaArgs` → pick (`pickReplacement` over the type's passed-over list, excluding every key on the post, archived and used) or match (`matchTopic`) → if named with a URL, the type's add-an-idea path, then use it directly.
2. Build that ONE item with the build's own per-item steps, through `meter.spend` for every paid call.
3. Redraw the slide and everything derived from it; one guarded write (the type's existing write, widened to the item's id fields).
4. Retire the old item and mark the new one used; record both in `before.retired` / `after.retired` so `restore` reverses them (re-mark old used, un-archive by deleting exactly the archive row ids this swap wrote: these are bookkeeping rows the swap itself created, and every archive reader matches `kind = 'archive'` with no "undone" flag, so removal is the only reversal; flagged for Tommy in the PR).
5. Approved or scheduled posts go back to review first (the engine already does this for `ok: true` results).

### Task 9: Morning Download story swap

**Files:**
- Modify: `lib/revisions/descriptions/stories.ts`, `lib/revisions/descriptions/stories-live.ts`, `lib/stories/repository.ts` (`saveFrameRevision` widened, below), `lib/revisions/box-hints.ts`
- Test: `tests/revisions-stories.test.ts`

**Interfaces:**
- Consumes: `ideaArgs`, `pickReplacement`, `matchTopic`, notes (Task 4); `IDEA_ARGS_GUIDE` (Task 2).
- Produces: `StoriesDeps.idea: { candidates(q, setId): Promise<IdeaCandidate[]>; seed(q, {headline, url}): Promise<{ key: string }>; buildStory(q, key, meter): Promise<StoryBuild> }` where `StoryBuild = { story: PayloadStory; copy; photo; media? }`, wired live in `stories-live.ts` from the existing `rewrite` (`writeStories('md')`, Opus 5.5 low effort), `factCheck` (`checkFacts`, Haiku 5.5), `findPhoto` (`findStoryPhoto`), `bandPhotoFor`, `frameCopy` and the optional `deps.video.find`.
- Passed-over list: `SELECT … FROM stories.candidates c JOIN stories.pool p ON p.key = c.ref (or payload url) WHERE c.set_id = $1 AND NOT c.chosen ORDER BY c.score DESC`, minus pool rows archived in `social_hub.idea_adjustments` (`stories:pool:morning_download:<key>`) and minus `stories.history` keys.
- Named: pool match first (`matchTopic` over the candidates plus open `stories.pool` rows of the series), else URL → `seedIdea(db, {series:'morning_download', headline, url})`; a topic with no match and no URL → `asking` (`ASK_FOR_LINK`).
- Only frames with role `story` take `idea`; the opener and CTA return `blocked` "Only a story frame can be swapped for another story."

- [ ] **Step 1: Failing tests** (stubbed deps, no model): `pick another swaps one story frame and nothing else` (other frames' rows and `payload.stories[j≠k]` byte-identical); `the opener preview and payload story keys follow the swap` (`copy.peek` of frame 1 gets the new photo; `payload.stories[k].key/url/source/angle` and `payload.historyKeys` replaced); `undo restores the old story, re-archives nothing and un-archives the swap's row`; `a named link seeds then builds`; `a topic with no match asks for a link`; `no candidates left is blocked with NO_IDEA_LEFT`; `the meter sees every paid step`.
- [ ] **Step 2: Run** `npx tsx --test tests/revisions-stories.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `saveFrameRevision` writes the story frame AND the opener frame (its `copy.peek`) AND the set payload in the one CTE, each guarded on its old value; the opener re-renders through `deps.renderFrame` before the write. `estimate('idea')` returns the expected cost from §Proposed caps.
- [ ] **Step 4: Run** the file and `npx tsx --test tests/revisions-*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** (`git add -p` on the shared files) — "Morning Download: swap one story from Revisions".

### Task 10: Last Few Days story swap

**Files:**
- Modify: `lib/revisions/descriptions/last-few-days.ts`, `last-few-days-live.ts`, `lib/revisions/box-hints.ts`
- Test: `tests/revisions-last-few-days.test.ts`

**Interfaces:**
- Produces: `LfdDeps.idea: { candidates(q, postId): Promise<IdeaCandidate[]>; seed(q, url): Promise<{ key: string }>; buildStory(q, key, meter): Promise<LfdStoryBuild> }`.
- Passed-over list: the post's run `lfd.runs.record` → `rerank.kept` then `queues.{major,builder,rundown}` in that order (rank = position), keys not in the post's `stories`, not archived (`last_few_days:story:<key>`), not in `usedIdeaIds` of the last 2 live posts. Entries carry no URL/body: resolve each through the same candidate source the run used (`seedCandidate` for `seed:` keys; the run's lane source otherwise).
- Named: `matchTopic` over that list; URL → `addLfdSeed(q, {url}, {fetchBody})` then `seedCandidate`.
- Per-story build: `writeStories('lfd')` + `copyOf`, `checkFacts`, `lfdPhotoRung`, `checkSlide` (Haiku vision), `buildPost`; `applyStory` redraws the slide, cover tile and caption.
- Write: `save` (:283) also sets `idea_ids` (old key out, new key in), guarded on the old `idea_ids`. Only `story` parts 1..n take `idea`; `cover` → `blocked`.

- [ ] **Step 1: Failing tests**: one-slide-only swap; cover tile and caption follow; `idea_ids` updated and restored on undo; named link; ask-for-link; nothing left.
- [ ] **Step 2–4:** run (FAIL), implement, run file + `tests/revisions-*.test.ts` (PASS).
- [ ] **Step 5: Commit** — "Last Few Days: swap one story from Revisions".

### Task 11: AI Events event swap

**Files:**
- Modify: `lib/revisions/descriptions/ai-events.ts`, `lib/ai-events/store.ts` (`updatePostRender` guard), `lib/revisions/box-hints.ts`
- Test: `tests/revisions-ai-events.test.ts`

**Interfaces:**
- Passed-over list: `ai_events.pool` for the post's `week_key` (and metro), `gate` passed, not `excluded_at`, not archived (`ai_events:event:<id>`), `event_id` not in the post's `event_ids`, ordered by `rank`. Build the row with `toPickedEvent` → `eventRow` (pure, no model).
- Named: `matchTopic` over the same list (title, host); no URL path (events come from `networking.events` only): unmatched → `blocked` with `PICKS_ONLY('AI Events')`.
- Write: `updatePostRender` gains a compare-and-swap on `render_version` (today it guards only `status='review'`, which breaks the one-guarded-write rule); patch `event_ids[rank-1]` and `cities`. Slide 1 (`#1`, held back in the caption) re-captions through `buildRankedCaption`.
- Retire: `excludePoolEvent` is NOT used (that edits the ranking); the swap writes an archive row for the old event so next week's ranking skips it, reversed on undo.

- [ ] **Step 1: Failing tests**: one slide only; `event_ids`/`cities` patched and restored; slide 1 swap updates the caption; stale `render_version` makes the write fail cleanly; topic match; unmatched blocked.
- [ ] **Step 2–4:** as above.
- [ ] **Step 5: Commit** — "AI Events: swap one event from Revisions".

### Task 12: Phase 2 caps and deploy

- [ ] **Step 1:** Only after Tommy approves §Proposed caps: add `idea: c(cap, ceiling)` to `stories`, `last_few_days`, `ai_events` in `lib/revisions/caps.ts`, with the approval date in the comment. Update `tests/revisions-caps.test.ts` expectations.
- [ ] **Step 2:** `npm test`. Expected: PASS.
- [ ] **Step 3:** Deploy both revision workers (Global Constraints). Push; PR.
- [ ] **Step 4:** Ask Tommy to try one "pick another story" on a Morning Download in review. Agents never run it themselves (Rule 1); report objective telemetry only (row status, spend).

## Phase 3: one-idea posts that already take revisions

Each task: add a `{kind:'post', key:'post'}` part to `load` (text `The whole post: "<idea headline or topic>"`), `'idea'` to `fixKinds`, `argsGuide.idea`, `estimate('idea') = IDEA_ESTIMATE_USD[v]`, the box hint, and implement:
- `revise` for `idea` on the `post` part (any other part → `blocked` "A new idea replaces the whole post; ask on the post, not one part."): pick or match (Task 4) → named path if a URL → start the build with the row's spend cap and "do not book" → return `{ ok: 'started', before: { files: [], swap: undefined, retired: … }, pending: { kind, id, startedAt } }`. The old post is NOT unscheduled (engine skips `sendBackToReview` for `started`).
- `pollIdea`: build still going → `building`; failed → `ended failed` "The new idea's build failed, so the old post was kept."; `tooLate(old)` → cancel any booking the new post holds, leave it in the type's pool unslotted, `ended blocked` "It posted before the new idea was ready. The new post is in the pool."; done → `handOverSlot`, `retireIdea(old idea)`, mark the new idea used → `ready` with `after = { files: [], swap: { itemId: newItemId, refs: newRefs }, retired }`.
- `restore` for a swap row: `undoHandOver`, `unretireIdea`, put the type's used flag back; the new post is left rejected (not deleted).
- `ideaUndoBlocker` = `swapUndoBlocker(q, row, <new post published?>)`.

### Task 13: Carousels

**Files:** `lib/revisions/descriptions/carousels.ts`, `carousels-live.ts`, `lib/social/overnight/runs.ts`, `lib/social/overnight/schedule.ts` (`scheduleRunPosts`), `lib/revisions/box-hints.ts`; tests `tests/revisions-carousels.test.ts`, `tests/social-overnight-schedule.test.ts` (or the file that tests `scheduleRunPosts`).

**Interfaces:**
- `requestRun(query, trigger, { capUsd, hookPass: true, storyIds: [storyId], swap: true })` — new `swap` option stored on the run (`record.swap` or a column; builder's choice) and `scheduleRunPosts` skips such runs. `capUsd` = the row's ceiling or allowance.
- `requestRun` returns null when a run is already queued → `blocked` "A carousel run is already queued. Ask again once it finishes."
- Passed-over list: `CAROUSEL_IDEAS_SQL` (newest run's `shortlist` + open `carousel_seeds`), minus stories with any `social.posts` row, minus archived `carousels:story:<id>`, in shortlist order.
- Named: `matchTopic` over that list; URL → `addCarouselSeed(query, {url, headline}, deps)` (no Claude; Jev score) then pin it. `SeedError` → `blocked` with its message.
- `pollIdea` reads `social.runs.status` (`ok`/`partial` with a post for the story = done; `failed`/`skipped` or no post = failed) and `total_usd` as `spentUsd`. The new item is the run's `social.posts` row for that story (status review).

- [ ] Steps 1–5 as in Task 9: failing tests (`swap run never auto-books`, `queued run already → blocked`, `ready hands over the slot and archives the old story`, `too late leaves the new post in the pool`, `undo restores old post and slot`, `undo refused after a later fix on the new post`), run (FAIL), implement, run file + `npm test` (PASS), commit "Carousels: new idea from Revisions".

### Task 14: Text on Screen

**Files:** `lib/revisions/descriptions/text-on-screen.ts`, `text-on-screen-live.ts`, `lib/reels/visual/finish.ts`, `lib/revisions/box-hints.ts`; tests `tests/revisions-text-on-screen.test.ts`, the finish test file.

**Interfaces:**
- `makeReelForItsDay(postIdeaId, now?, opts?: { book?: boolean; capUsd?: number })` — `book: false` skips `schedulePostIdea`; `capUsd` bounds the finish (builder wires it to the existing per-reel cap check). Returns as today; watch `reels.finish_requests` by `post_idea_id` (`active`/`done`/`failed`) and the resulting `reels.video_jobs` row (the post).
- Passed-over list: `REEL_IDEAS_SQL` on the newest slate (`reels.idea_scores`), not `selected`, not published, not archived (`reels:idea:<id>`), by score.
- Named: `matchTopic` over that list; with a URL → `addReelSeed({headline, url}, deps)` with `confirmPaid` NEVER set: `needs_paid_confirm` or `no_match` → `asking` (`ASK_FOR_LINK`) when there was no URL, else `blocked` "That link couldn't be used, so nothing was changed." (no paid web search, spec).
- Slot: the booking belongs to the idea (`SlotHolder.ideaRef = post_idea_id`); `handOverSlot` moves it by `idea_ref`.
- Spend: `pollIdea` sums the idea's `reels.cost_events` for the finish run plus `KLING_USD_PER_CLIP` per finished clip (the Cost page's pricing, `lib/reels/insights.ts`).
- Deploy note: `finish.ts` runs in the reels unit → `deploy-reels-worker.sh` in Task 16.

- [ ] Steps 1–5 as in Task 13 (plus `named topic with no body asks for a link and never confirms paid search`); commit "Text on screen: new idea from Revisions".

### Task 15: Explainers

**Files:** `lib/revisions/descriptions/explainers.ts`, `explainers-live.ts`, `lib/explainers/repository.ts` (`requestRender`), `lib/explainers/publish/schedule.ts` (`bookFinishedRender` must not book a swap job), `lib/revisions/box-hints.ts`; tests `tests/revisions-explainers.test.ts`.

**Interfaces:**
- `requestRender(db, { topicId, trigger: 'click', settings, spendCapUsd, swap: true })` — `spendCapUsd` overrides the job's `spend_cap_usd` (row ceiling or allowance); `swap` stops `bookFinishedRender` from booking. `{ok:false, reason}` → `blocked` with the reason in plain words.
- Passed-over list: `listPool(db)` (`explainers.topics` `status='pool'`), minus archived `explainers:topic:<id>`, by the pool's own order.
- Named: `matchTopic` over the pool; URL → the manual topic path `addAndEvaluateTopics(deps, [{ title: topic ?? url, sourceUrl: url, origin: 'manual' }])` (one cached Sonnet scope call + Jev; its spend goes through `meter.spend` before the render starts). `MAX_OPEN_SEEDS` full → `blocked` with that note.
- `pollIdea`: `explainers.jobs.status` (`ok` = ready, `failed` = ended), `spend_usd` as `spentUsd`. Medians are 43 min, max 177 min: `waiting` covers it.
- The Explainers revision rows are claimed by the helios-explainers unit (`{only:'explainers'}`); `pollWaiting` must run in that unit's loop too (Task 3 wired both).

- [ ] Steps 1–5 as in Task 13 (plus `an explainer swap pauses at its cap and shows the estimate` with the real `IDEA_ESTIMATE_USD.explainers` and a $1.00 test cap); commit "Explainers: new idea from Revisions".

### Task 16: Phase 3 caps and deploy

- [ ] **Step 1:** After Tommy's approval, add `idea` caps for `carousels`, `reels`, `explainers`; update `tests/revisions-caps.test.ts`.
- [ ] **Step 2:** `npm test`. Expected: PASS.
- [ ] **Step 3:** Outside 11:30 PM–4 AM: `./scripts/gcp/deploy-social-worker.sh` and `./scripts/gcp/deploy-reels-worker.sh`. Expected: units restart cleanly. Push; PR. The "New idea" button now shows on these three types.
- [ ] **Step 4:** Ask Tommy to try "New idea" on one Carousel. Report row status and spend only.

## Phase 4: Real or AI?, AI Trivia, AI Drama, then Field Notes

### Task 17: Real or AI? round swap (slide-style, model-free)

**Files:** `lib/revisions/descriptions/stories.ts` (the `real_or_ai` branch; today every fix is blocked at :434), `stories-live.ts`, `lib/stories/pool.ts` (add `unmarkPoolUsed`), `lib/revisions/box-hints.ts` (`can` gets the idea entry; `MADE_TOGETHER` stays); tests `tests/revisions-stories.test.ts`.

**Interfaces:**
- `fixKinds: ['idea']` for `real_or_ai` (every other kind still blocked with today's note).
- A change on frame `roa_question i` or `roa_reveal i` swaps round i (both frames).
- Pick: `openPool(db, 'real_or_ai')` filtered to the old round's `truth` (keeps the 50/50), minus the other round's key, minus `readRoaHistory` keys; then `chooseRounds(pool, rand, check, 1)`, `candidateProblems`, `layoutOfImage`, `revealCopy`; the CTA stays on the last reveal only. No model.
- Named: `matchTopic` over that filtered pool; no URL path → unmatched is `blocked` `PICKS_ONLY('Real or AI?')`.
- Write: both frames + `payload.roa.rounds[i]` + `historyKeys` in one guarded CTE (as `saveFrameRevision`); `markPoolUsed(new)`; Undo → `unmarkPoolUsed(db, series, [newKey]) : Promise<void>` and re-mark old.
- `estimate('idea') = 0`.

- [ ] Steps 1–5 (`swaps one round, other round untouched`, `keeps the round's truth`, `no row of that truth left → NO_IDEA_LEFT`, `undo`), commit "Real or AI?: swap one round from Revisions".

### Task 18: AI Trivia question swap

**Decision (spec left it to the builder):** AI Trivia is a one-idea set, but a NEW set cannot hold the same day and slot while the old one is live (`uq_stories_sets_live_slot` on `(series, ny_date, coalesce(slot_minute,-1))`), and there is no "build a set from this question" path. The swap therefore rebuilds the set's two frames IN PLACE from the chosen question, in the worker, with the old frames' files kept for Undo: the set row (and its slot) never empties, a build takes minutes, and Undo is a frame restore. Tommy sees this in the PR; if he wants a separate new set instead, it needs a schema change to that index first.

**Files:** `lib/revisions/descriptions/stories.ts` (`ai_trivia` branch), `stories-live.ts`, `lib/stories/build/ai-trivia.ts` (export the per-question frame builder), `lib/stories/pool.ts` (`unmarkPoolUsed`, shared with Task 17); tests `tests/revisions-stories.test.ts`.

**Interfaces:**
- `buildTriviaFrames(deps: BuildDeps, questionKey: string, meter): Promise<TriviaFrames>` extracted from `buildAiTrivia` (`lib/stories/build/ai-trivia.ts:82`), reusing its existing trivia check (Sonnet + `web_search`, already in the build; spend through the meter).
- `fixKinds: ['idea']` on a `post` part; frame-part requests → `blocked` "A trivia set is one question; ask for a new question on the whole set."
- Pick: open `stories.pool` rows with `trivia:` keys, `used_at IS NULL`, not archived (`stories:pool:ai_trivia:<key>`), not in `stories.trivia_archive`. Named: `matchTopic`; no URL path → `PICKS_ONLY('AI Trivia')`.
- Approved or scheduled sets go back to review first (this is an in-place rewrite, so the slide rule applies).

- [ ] Steps 1–5 (`rebuilds both frames from the chosen question; set row and slot unchanged`, `fact-check failure keeps the old set`, `undo`), commit "AI Trivia: new question from Revisions".

### Task 19: AI Drama

**Files:** `lib/reel-ai-drama/revisions.ts`, `lib/reel-ai-drama/requests.ts`, `lib/reel-ai-drama/production/jobs.ts` (skip auto-booking for a swap job, if it books), `lib/revisions/box-hints.ts`; test `tests/reel-ai-drama-revisions.test.ts` (or the existing drama revisions test).

**Interfaces:**
- `requestDramaJob(db, { pitchId, by, trigger: 'click', spendCapUsd, swap: true })` — `spendCapUsd` overrides the job's `spend_cap_usd`. Refusals (`daily_render_cap`, `daily_spend_cap`, `not_makeable`, `not_found`) → `blocked` with a plain sentence each.
- Pick: the next pitch `nextForProduction` would take (`pooled` pitches), minus the old pitch, minus archived `reel_ai_drama:pitch:<id>`. Named: `matchTopic` over pooled pitches; anything unmatched (topic or URL) → `blocked` `PICKS_ONLY('AI Drama')` (a named pitch would cost a web-search pitch run; spec).
- `pollIdea`: `reel_ai_drama.jobs.status` (`ok` = ready; `failed`/`killed` = ended), `spend_usd`. Renders run up to ~4.5 h (max 268 min measured): `waiting` has no time limit besides the 24 h never-started rule.
- `fixKinds: ['wording', 'idea']`.

- [ ] Steps 1–5 as Task 13 (plus `daily cap refusal is blocked with its reason`), commit "AI Drama: new idea from Revisions".

### Task 20: Field Notes revision description (no fixes yet)

**Files:** create `lib/revisions/descriptions/field-notes.ts` + `field-notes-live.ts`; modify `lib/revisions/registry.ts`, `db/revisions_idea_swap.sql` (append: re-add `requests_vertical_check` with `field_notes`; the live check on 12-07 lacks it), `lib/revisions/box-hints.ts`; test `tests/revisions-field-notes.test.ts`.

**Interfaces:**
- `fieldNotesDescription: ContentTypeDescription` with `vertical: 'field_notes'`, `fixKinds: []` for now, `load` (parts `{kind:'slide', key:'cover'|'1'..n|'follow'}` from `field_notes.posts.slides`, tip slides carry the tip's title), `restore` (one guarded write of `slides`, `tip_ids`, `tip_id`, `slide_objects`, `render_version`, `caption`, guarded on their old values and `status IN ('preview','review')`), `unschedule` = `unscheduleFieldNotesPost`, `estimate` = 0. `lib/publishing/actions/field-notes.ts` already spreads `reviseVerbs`.

- [ ] Steps 1–5 (`load lists cover, tips, follow`, `restore is one guarded write`), commit "Field Notes: revision description".

### Task 21: Field Notes tip swap

**Files:** `lib/revisions/descriptions/field-notes*.ts`, `lib/field-notes/write/` (new single-tip writer), `lib/field-notes/render` (single-slide render via the existing `renderPost` drawing only the changed slide, as Last Few Days does); test `tests/revisions-field-notes.test.ts`.

**Interfaces:**
- `writeTipSlide(deps, { tip, post, slideIndex }, meter): Promise<TipSlideDraft>` — one Writer then Editor pass for one tip slide, reusing the whole-post Writer's and Editor's system prompts as the cached static prefix (`cachedSystemText`), with the other slides as read-only context in the user message. Then the post's existing gates on that slide.
- Pick: `listSelectableTips` (best-30 pool), minus tips on this post, minus non-rejected posts' `tip_id`s (unique index), minus archived; named: `matchTopic`, URL → `saveSeededLink(q, …)` (no model) then use that tip.
- Write: slide, `tip_ids[i]`, `slide_objects[i]`, caption credits, in the Task 20 guarded write; tip statuses: new tip `drafted`, old tip back to `candidate`; Undo reverses.
- `fixKinds: ['idea']`.

- [ ] Steps 1–5 (`one tip slide changes, cover/follow/other tips byte-identical`, `the cached prefix is the writer's system prompt`, `undo`), commit "Field Notes: swap one tip from Revisions".

### Task 22: Phase 4 caps and deploy

- [ ] **Step 1:** Apply the appended DDL: `psql "$DATABASE_URL" -X -f db/revisions_idea_swap.sql` (idempotent); check the vertical constraint read-only as in Task 8.
- [ ] **Step 2:** After Tommy's approval, add `idea` caps for `real_or_ai`, `ai_trivia`, `reel_ai_drama`, `field_notes`; update `tests/revisions-caps.test.ts`.
- [ ] **Step 3:** `npm test`. Expected: PASS.
- [ ] **Step 4:** Outside 11:30 PM–4 AM: `./scripts/gcp/deploy-social-worker.sh` and `./scripts/gcp/deploy-reel-ai-drama-worker.sh`. Push; PR.
- [ ] **Step 5:** Report to Tommy per type: what to click to try it. No agent-run swaps.
