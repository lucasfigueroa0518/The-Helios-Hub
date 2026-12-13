# Core build report (2026-12-10)

Status: **DONE_WITH_CONCERNS** (concerns at the end). Nothing applied, deployed, committed or called live.

## What I built

- **Tools** (`lib/revisions/tools/schemas.ts`): one fixed array in `TOOL_NAMES` order, JSON schemas matching `ToolArgs`, short descriptions from TOOLS.md. `buildTools()` marks the last tool with `withToolCache`. It takes no vertical, so it's the same bytes for every type and turn (tested).
- **Agent** (`lib/revisions/agent.ts`): `runAgentMessage(deps, row)`. It runs the Messages API tool loop through an injected `AgentClient`. The live client is `anthropicAgentClient(sdk)` and the model is `claude-sonnet-5-5`.
  - **Caching:** tools (last tool marked), then system block 1 (`SHARED_INSTRUCTIONS`, Core's principles, no examples, nothing a kit guide owns), then system block 2 (the kit guide plus stage tags, breakpoint via `cachedSystemText`), then `withConversationCache(messages)`.
  - **Engine tools:** `read_post`, `read_guide` (`hub_design` reads `brand/style.md`), `view`, `fact_check`, `type_checks`, `render`, `look`, `cost`, `ask` and `report`. Kit tools go to `kit.tools[name]`; a missing tool answers `not_for_this_type`.
  - **`look`:** a second small call with its own cached `LOOK_INSTRUCTION`. It returns `{matches, misses}`.
  - **Input:** the first message holds the thread and earlier messages (`threadOf` and `earlierOf`, moved to `store.ts` to avoid a circular import), plus the attachments. Image attachments are also sent as image blocks.
- **Rules enforced in code (CONTRACT §5):**
  - **Locked and send-back:** published or rejected posts fail before any call. Approved or scheduled posts go through `kit.unschedule` before the first change; this is checked again at report time.
  - **Snapshots:** `kit.snapshot` runs before the first changing tool and is saved on the row. A snapshot is also taken before every changing tool, so a single change can be rolled back.
  - **Paid steps and the $2 OK:**
    - `cost` also adds a $0.02 fact-check allowance for `write` and `swap_item` steps, because a kit's `factCheck` may run a paid model check. That spend is metered through `ctx.meter` onto the row and into the tool log.
    - A paid step (`estimateUsd > 0`, including a priced `set`) is refused until `cost` has been called.
    - `cost` adds up `estimateUsd` for every planned step, B tools included, with `look` priced at $0.03.
    - If the total is over the allowance (`max($2, ok_usd)`), the message goes to `waiting_ok`. Any remaining tool calls in that turn are answered "not run". The changes made so far stay.
    - Overrun pause: if total spend goes past allowance + $2, the message pauses again, with an estimate of spend + $2.
    - OK resumes from the saved conversation in `plan.agent`.
  - **Fact check:** when a tool returns `factsChanged`, the engine runs `kit.factCheck` on the touched elements. A hard failure restores the snapshot from just before that tool and tells the agent why; a second failure on the same element says to leave it.
  - **Finish rules:** `report` is refused until render, type_checks with no hard items, and look have all run after the last change. After a look miss the agent gets one more round. After a second miss only `report` is allowed, and the note names what still misses.
  - **Other limits:** one `ask` per message; 60 tool calls (call 61 ends the message `failed` and keeps the work, so Undo still applies); at most 2 nudges if the model stops without calling a tool.
  - **Spend:** model calls are priced with `priceCall`. Kit spend is the larger of what was metered and the result's `spentUsd`, never counted twice. The row's spend is updated every turn, and every call is logged in `revisions.tool_calls`.
  - **Unexpected errors:** the post is put back to the snapshot and the message ends `failed`.
- **Store and schema:**
  - `db/revisions_schema.sql` is appended only and **not applied**. Vertical check now has all ten; status check adds `waiting_ok`; new columns `snapshot`, `after_files`, `estimate_usd`, `ok_usd`, `ok_by`, `attachments` (default `[]`), `set_aside` (default `[]`); new table `revisions.tool_calls`.
  - `RevisionRow` has the exact fields from the brief, and `RevisionStatus` includes `waiting_ok`.
  - New store functions: `saveSnapshot`, `savePlan`, `logToolCall`, `toolCallsOf`, `createReportedChange` (an `applied` change row with before/after/part null), `markWaitingOk`, `okWaiting`, `finishMessage`, the message-undo functions and `laterChangedMessage`.
- **Message row:**
  - `plan.choices` holds the ask's 2 choices, `plan.ask` the full question, and `question` the question text.
  - Final status is `applied` (changes made), `asking` (it asked a question), or `blocked` (nothing changed).
  - `after_files` is stored exactly as `kit.render` returns it, with no dedupe or rewrite.
- **Registry:** `kitFor(v)` and `registerKit(k)`. The test hooks clear the kits too. `kitCoverageGaps(kit)` is the coverage helper.
- **Worker:** a `kind = 'message'` row on a vertical with a kit runs `runAgentMessage`; everything else takes today's path, unchanged. A new optional `agent?: AgentClient` dependency: without it, a kit message fails with a plain note.
- **Engine and actions:**
  - `undoMessage` on a kit message restores its snapshot. It is refused while the message is running, or if a later message changed the post. It sends approved posts back to review, marks the change rows undone, and releases its claim if the restore fails.
  - A `waiting_ok` message with no snapshot simply ends `undone` (the UI's "Don't, and undo these").
  - `okMessage` and `reviseVerbs().okRevision` OK a waiting message.
  - `revise` accepts `attachments` (https only, at most 6). It skips the caps on kit types.
- **Routes:**
  - `revise` now parses attachments.
  - `POST ok-revision` takes `{ vertical, refs, messageId }`; the box's extra `target` is ignored.
  - `POST revision-attachment` takes a multipart `file` (PNG, JPEG, WebP or GIF, up to 10 MB) or JSON `{url}` (https), and answers `{ ok, attachment }`. Images are stored in the private `photo-bank` bucket under `revision-attachments/YYYY-MM/<id>.<ext>`; the url is a 14-day signed link. Cross-site requests are refused.

## Files
New:
- `lib/revisions/tools/schemas.ts`
- `lib/revisions/agent.ts`
- `app/api/social-hub/actions/ok-revision/{route,handler}.ts`
- `app/api/social-hub/actions/revision-attachment/{route,handler}.ts`
- `tests/revisions-agent.test.ts`
- `tests/revisions-agent-routes.test.ts`
- `tests/revisions-coverage.test.ts`

Edited:
- `lib/revisions/{types,store,registry,worker,engine,actions}.ts`
- `db/revisions_schema.sql` (appended)
- `app/api/social-hub/actions/revise/handler.ts`

## Tests
- New: `revisions-agent` 15/15, `revisions-agent-routes` 4/4, `revisions-coverage` 3/3. They cover every Core check in CONTRACT §11 plus: paid step before cost, not_for_this_type, set-aside, look miss twice, worker routing, attachments, and OK through the verb.
- Full run of `tests/revisions*.test.ts tests/*revision*.test.ts`: 421 of 425 pass. The 4 failures are not in my files. Three are in `revisions-last-few-days` (model or template caption format); the baseline run before my changes also failed in that file. One is in `revisions-kit-stories` ("find takes a url (G1)…"), the Stories builder's in-progress test.
- `tsc`: clean in my files. Errors in other builders' files: `lib/revisions/kits/explainers.ts` (missing `./explainers/live`), `tests/revisions-box.test.ts:217` (its RevisionRow fixture needs the 7 new fields), `tests/revisions-kit-ai-events.test.ts:36`.

## Not done / described instead
**Publisher cover (G7) and per-reel mix: not edited.** The publisher would read columns that `db/revisions_kit_text_on_screen.sql` adds but that aren't applied yet. Deploying before that SQL would break every text on screen publish. The exact change, once the SQL is applied:

1. `lib/reels/music/meta.ts`:
   - Add `thumbOffsetMs?: number | null; coverUrl?: string | null` to `ContainerInput`.
   - In `createReelContainer`, add `if (input.thumbOffsetMs != null) params.thumb_offset = String(input.thumbOffsetMs); if (input.coverUrl) params.cover_url = input.coverUrl;`.
2. `lib/reels/music/publish.ts`:
   - Select `cover_at_ms, cover_url, mix` from `reels.video_jobs` in `publishReadiness`.
   - Use `options?.mixOverride ?? jobMix ?? (await publishMix()) ?? {100,100}` at line ~123.
   - Pass `thumbOffsetMs: job.cover_at_ms, coverUrl: job.cover_url` into `createReelContainer` at line ~303. A `cover_url` must be a public or signed image URL.
3. AI Drama: in `lib/explainers/publish/meta.ts`, add the same optional fields to `createReel`. In `lib/reel-ai-drama/publish/publish.ts:273`, pass them from wherever the Drama kit stores `cover_at_ms`/`cover_url`. The Drama kit owner should name the columns.

## Needs from others
- **Worker scripts (lead):**
  - `scripts/social_worker.ts:758` and `scripts/explainers_worker.ts:173` need `agent: anthropicAgentClient(revisionsClient)` (from `@/lib/revisions/agent`). Without it, a type whose kit is registered fails its box messages with "needs the revision agent".
  - Redeploy the workers after merge.
- **`lib/publishing/actions/types.ts`:** add `'okRevision'` to `ActionVerb` and `attachments?: Attachment[]` to `ActionInput`. Today I type around this with `RevisionInput` and a cast in the ok-revision handler.
- **`lib/publishing/actions/{explainers,reel-ai-drama}.ts`:** these pick verbs by name, so they must also pass `okRevision` through their guard. Until then, OK on those two types answers 409. The other types spread `reviseVerbs`, so they get it.
- **UI:** add the 7 new fields to the RevisionRow fixture in `tests/revisions-box.test.ts`. The `ask` choices are in `plan.choices`.
- **Schema:** apply `db/revisions_schema.sql` with Tommy's OK.

## Concerns
- The overrun rule ("+$2 past the OK'd amount pauses again, OK allows spend + $2") is a builder call; Tommy can change it.
- Kits must keep `snapshot`/`restore` cheap and exact: the engine snapshots before every changing tool, so it can roll back one tool's fact failure.
- At the 60-call cap, or if the model stops without finishing, the changes stay on the post and may not be re-rendered (as the contract says); Undo puts them back. On unexpected errors the engine puts the post back to the snapshot instead.
- Undo of an older message is refused while a later message that changed the post is still in place. The person has to undo newest first.
- Inline (base64) render images are dropped from the conversation saved for a resume; image links are kept.
