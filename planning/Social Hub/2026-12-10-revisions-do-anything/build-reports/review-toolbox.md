# Review: the shared toolbox and the ten kits on it (2026-12-10)

Read-only review. No files changed apart from this report. No SQL, deploys, network or model calls. `npx tsc --noEmit -p .` is clean apart from two stale `.next/types` entries (explainers and reel-ai-drama layouts), which have nothing to do with this work.

Scope, in priority order: money and safety gates, regressions, prompt caching in the general engines, locked captions and okRevision, and runtime-only breaks. Every finding below was traced end to end. I dropped anything I could not tie to a concrete failure.

**Counts:** 3 must-fix, 6 should-fix, 5 nits.

---

## Must-fix

### M1. Explainers: steps that rebuild a scene ($1.50 each) are priced at $0 or below cost
- **Where:**
  - `lib/revisions/kits/explainers.ts:309` (`design` estimate) and `:313-321` (`setUsd`)
  - `lib/revisions/kits/explainers/video-kit.ts:586` (arrange estimate)
  - `lib/revisions/kits/explainers/video-core.ts:395` (fields that mark a scene stale), `:442`, `:502`, `:513-515` (arrange), `:683` (time)
  - `lib/revisions/kits/explainers/files.ts:743-747` (`redoScene` for every stale scene that isn't a code-built scene without a brief)
- **What it costs:** every stale scene costs one rebuild session at render: `spend_cap_usd` (default $6) × `EXPLAINERS_SCENE_REDO_SHARE` (0.25), so $1.50. That spend goes to the meter, but the estimates miss it in several cases:
  1. **`design` on a code-built scene.** The maker returns `html: null` and the tool sets `design_brief`. That marks the scene stale, and since `code_owned && !design_brief` is now false, render calls `redoScene`. But `est.design` calls `setUsd('scenes/<id>/look')`, which returns 0 for a code-built scene. So it's priced at $0 and costs $1.50.
  2. **`set` on paths `setUsd`'s regex doesn't list.** `scenes/<id>/name` and `scenes/<id>/design_brief` mark the scene stale (`video-core.ts:374-380, 395`), but `setUsd` only lists `shows|shots|look|camera|motion|on_screen|structure`. Priced at $0, costs $1.50.
  3. **`arrange` without `target.element`.** `add` with only `to`, or any op targeted by `path`/`at_ms`, builds `scenes//structure`. That fails the regex, so the price is $0. `add`, `split`, `duplicate` and `merge` all mark scenes stale.
  4. **`arrange split`** marks two scenes stale (`a` and `b`) but is priced as one ($1.50 against $3.00 spent).
  5. **`time` pinning a scene field to a word** marks the scene stale (`video-core.ts:683`), but `time` has no estimate. Priced at $0, costs $1.50.
- **What the user sees:** "give scene 4 a custom look" on a code-built scene, or "add a scene after the hook" with `{op:'add', target:{}, to:3}`, runs without a `cost` call and without the $2 OK. A split plus one other paid step goes past $2 with only a $1.50 estimate shown. The only backstop is the +$2 overrun pause, which fires after the money is spent.
- **Fix:** price by what the change will make stale, not by the path text. For example, have the estimates call the same `applyAt`/`arrangeScenes`/`timeOp` on a clone, count the scenes that become stale (skipping code-built scenes that have no brief and scenes with `custom_html`), and multiply by the share. At minimum:
  - add `name` and `design_brief` to `setUsd`;
  - drop the code-built shortcut when the step sets a `design_brief`;
  - resolve the arrange target with `sceneOf`/`sceneAt`, not by gluing `target.element` into a path;
  - count two scenes for `split`;
  - give `time` an estimate.

### M2. Explainers and AI Drama `swap_item` starts a full new production priced at $0
- **Where:**
  - `lib/revisions/kits/explainers.ts:312` (`swap: 0`) and `:268-273` (the maker returns `spentUsd: 0`)
  - `lib/revisions/kits/explainers/live.ts:218-221` (`requestRender`)
  - `lib/revisions/kits/reel-ai-drama.ts:366` (`swap: 0`) and `reel-ai-drama/live.ts:248-251` (`requestDramaJob`)
- **What happens:** "swap this for the one about X" queues a whole new Explainer render (a job with its own spend cap, $6 by default) or a new AI Drama production. The estimate is $0, so no `cost` call is needed and no $2 OK is asked for, and nothing is metered on the message.
- **Inconsistent with Carousels:** Carousels prices the same kind of swap (a pinned run) at `SWAP_USD = 2` (`carousels.ts:61-62`). So a reviewer gets an OK prompt for a carousel swap and none for a video swap that costs more.
- **Fix:** price the video swaps at the new job's expected spend: the job's or the settings' spend cap for Explainers, the drama run estimate for Drama. That routes them through the $2 OK. If spending through a separately capped job is meant to be exempt, record that decision in PLAN.md and say it in the tool summary. Today it is silent.

### M3. Video `voice`: the words are saved, then a recording failure says "nothing was changed"
- **Where:** `lib/revisions/kits/explainers/video-kit.ts:493-500` (first commit), `:507-511` (maker failure); `lib/revisions/agent.ts:579` (a failed result skips `state.changed`).
- **What happens:**
  1. `voice {target: line, text: "…"}` commits the new words (and pause, speed, voice) first.
  2. If `makers.voice` then throws (no HeyGen voice id, an API error), the tool returns `failed('the voice could not be recorded …, so nothing was changed')`.
  3. The agent treats a failed result as "no change": `state.changed` stays false, nothing is pushed to `pendingTouched`, and render, type_checks and look are no longer required. `report` accepts "no changes".
  4. On the `fail` path, `putBack` skips the restore because `state.changed` is false.
- **Result:** the stored script holds new, unvoiced words while the box says "Nothing was changed". The reel still plays the old audio, and its script no longer matches it until someone renders. Any spend the maker made before throwing is also dropped (`spentUsd` defaults to 0).
- **Fix:** either
  - when the first phase committed, put that commit back when the maker throws (keep the commit's `prev` and write it back through `adapter.write`); or
  - return an `ok: true` result that carries the first commit's `touched` plus a note that the voice still needs recording, so the agent's change bookkeeping and render requirement apply.

  Either way, pass `m.spent` or the maker's partial spend on.

---

## Should-fix

### S1. Explainers render records voice through HeyGen without metering it
- **Where:** `lib/revisions/kits/explainers/files.ts:706-710` (render's `voice` step calls `recordFrames` directly); compare the voice maker in `kits/explainers/live.ts:179-186`, which charges `frames.length × VOICE_USD_PER_LINE`.
- **What happens:**
  - `set scenes/<id>/lines/<l>/text` (or `arrange duplicate`, which unvoices the copied lines) leaves lines unvoiced, and render re-records them. That spend never reaches `ctx.meter`, so the message cost and the Cost page under-report it. `pipeline.run` returns `spentUsd: 0`, and only `redoScene` spends through the callback.
  - The render path also skips the maker's `voice_id ?? settings.voice_id` default. A recipe with no `voice_id` is recorded there without the settings voice the maker would use. I did not trace `audio.mjs` far enough to say what it does with a null id.
- **Fix:** in `runSteps`, call `spend(frames.length * VOICE_USD_PER_LINE)` after `recordFrames`, and apply the same settings voice default as the maker. Price `set` on a spoken line in `setUsd` (one line's voice), so `cost` shows it.

### S2. Video stale check: `madeFiles` accepts whatever is stored after the recording, including someone else's edit
- **Where:** `lib/revisions/kits/explainers/video-kit.ts:355-358` and `:513`, then `write` at `:366-379`.
- **What happens:** after `makers.voice` returns, `madeFiles` reads the stored post and records it as the expected state for `ctx.post.recipe`. If a person changed the post during the recording (a hub edit, or another writer to the folder or the artifact rows), that edit becomes the expected state. The second commit's stale check then passes against it, and `store.write(next = cur, prev)` writes `cur`, which was built before their edit. `writeFolder` rewrites the files that differ between `prev` and `next`. When the other edit lands in the same file (STORYBOARD.md, SCRIPT.md, the sidecar), it is overwritten with no STALE_NOTE. That is the false negative D25.1 is meant to prevent.
- **Fix:** before the maker runs, record what the post looked like, and accept only the voice's own changes (the voiced flags, audio_meta, the clock). For example, compare `stored` with `expected` after taking out the voice's derived fields, or compare a projection that leaves out the clock and voiced flags.

### S3. AI Events and Field Notes save the caption lock before the guarded update, so a refused save still flips it
- **Where:** `lib/revisions/kits/ai-events.ts:105-120`, `lib/revisions/kits/field-notes.ts:147-163`.
- **What happens:** `caption_locked` is updated on its own first, guarded only by `status='review'`. The main update then runs: `updatePostRender` with the version in AE, and `render_version = $10` in FN. If the main update refuses (a rebuild bumped the version, or the post changed), the tool fails ("nothing was changed"), but `caption_locked` has already flipped. A later rebuild then keeps the old code-built caption as if a person had locked it (`lib/ai-events/run.ts:259`, FN render `:579`, AE render `:495`), and nothing on the screen says so. Restore fixes it only if this message is later undone.
- **Fix:** write `caption_locked` in the same guarded UPDATE as the post (FN: add it to the slides update; AE: run it after `updatePostRender` succeeds, or inside the same statement). Keep the column-missing fallback by building the SQL with or without the column, as LFD's `save` does.

### S4. `cost` prices a step whose estimate throws at $0
- **Where:** `lib/revisions/agent.ts:463-468`.
- **What happens:** `estimateOf` catches any throw and returns 0. `kitTool` refuses the same throw (`:537-541`), but `cost` silently counts $0, and `costCalled` becomes true. The paid step can then run on its own args without being priced against the line. The lazy-kit guard ("an estimate before ready() throws rather than say $0", `toolbox/create-kit.ts:122-123`) is exactly this kind of throw. `ready()` is awaited, so it won't fire today, but the safety it was meant to give is lost.
- **Fix:** when an estimate throws, have `cost` refuse with the error (or count it as unknown and pause), not count $0.

### S5. AI Trivia `swap_item` is priced for one trivia check but can run three, plus the critter direction
- **Where:** `lib/revisions/kits/ai-trivia.ts:34` (`TRIVIA_SWAP_USD = TRIVIA_CHECK_USD + 0.03`), `:330-340` (up to 3 `triviaCheck` web-search calls), `:344` (`triviaDirect`).
- **Impact:** the worst case is about 3×$0.08 + direct ≈ $0.27+ against an $0.11 estimate. It is small in dollars, but it is a paid step under-reported to `cost`.
- **Fix:** price the worst case: `3 * TRIVIA_CHECK_USD + direct`.

### S6. AI Drama `generate` is priced at $0.08 but may spend up to $0.40
- **Where:** `lib/revisions/kits/reel-ai-drama.ts:123` (`generate: {image: 0.08, clip: 0.08}`) against `reel-ai-drama/live.ts:198` (`makeAssets(..., { maxUsd: 0.4 })`).
- **Fix:** price the cap ($0.40), or lower the cap to the estimate.

---

## Nits

- **N1. LFD memes keep stale credits on a locked caption.** `lib/memes/lfd-post.ts:228` keeps a locked caption word for word, credits included, when memes swap photos. The LFD kit's own rebuild re-credits a locked caption's tail (`kits/last-few-days.ts:234`, `retail`). After a meme pass on a revised post, the published caption credits photos that are no longer on it. Suggest using the same `retail` re-credit on locked captions in `addMemesToPost`.
- **N2. The `arrange` schema and the tool disagree on `to`.** `tools/schemas.ts:66` allows `to: 0`, while `toolbox/tools/arrange.ts:18` refuses `to < 1`. Set the schema minimum to 1.
- **N3. Video `voice` is priced for the target only.** It records the target's lines plus every unvoiced line (`video-kit.ts:503`), but the estimate counts only the target's lines (`video-kit.ts:588-592`). After a few `set`s on line texts, the true cost is (target + unvoiced) × $0.05. Count the unvoiced lines too.
- **N4. An engine's `ok:true` "nothing to do" reply is booked as a change.** FN and AE `writer` return `ok(...)` with no `touched` when the code-built caption is already current (`field-notes.ts:213`, `ai-events.ts:174`). The `write` tool passes that through as a successful changing tool, so the agent sets `state.changed` and demands render, type_checks and look for a change that never happened. Return a `bad`/`failed` "already as built" instead, or have the shared tool map an `ok` result with no `touched` to "unchanged".
- **N5. The general designer silently loses the brand rules off the repo root.** `toolbox/engines/designer.ts:44-46` reads the docs relative to `process.cwd()`, and `.catch(() => '')`. If cwd is not the repo root (a worker started elsewhere), the brand and hub design systems drop out of the prompt without notice. Log when either file is missing, or resolve the paths from the module.

---

## Checked and found sound

- **Prompt caching in `toolbox/engines/*`:**
  - writer: tool cached, then fixed instructions, then the type block with the breakpoint; the post, part and request are an unmarked user turn;
  - designer: tool cached, one stable system block (instructions + type design + docs) with the breakpoint; part and request unmarked;
  - photo: no model call.

  The kit design calls (`ai-events/common.ts:222`, `carousels/design-live.ts:65`, the drama `designPiece`) also cache their stable prefix.
- **Patches from type engines:** every patch goes through `put()`, so it gets the locked, kind and options checks. The `{change}` remakes (AE, FN, LFD, MD, Trivia, ROA) bypass `set` by contract. None writes a field marked `locked`, and Stories' `writeRecipe` refuses frames that went to Instagram.
- **Snapshots:** taken before the first changing tool, and again before each later one. A throw restores. A fact-check failure restores. `voice` and `score` are in `CHANGING_TOOLS`.
- **okRevision:** the explainers and drama passthroughs wrap `reviseVerbs().okRevision` with the same "not shared DB" guard. The route returns 409 for a vertical without the verb.
- **`to_jsonb(p)->>'caption_locked'`:** the alias `p` is present in all three reads (AE store, AE kit recipe, LFD memes). LFD's kit read treats JSON null as "no column", which matches the `NOT NULL DEFAULT false` migration.
- **Lazy kits:** the agent awaits `kit.ready?.()` before any estimate. Proxied live deps for Carousels and LFD are typed against the deps type, so a missing key fails tsc.
- **Tests:** `npx tsx --test --test-force-exit tests/revisions-*.test.ts tests/reel-ai-drama-disk.test.ts`: 539 of 539 pass. The action-route tests take 7–16 s each, which looks like a DB connect timeout per test. None of the findings above is covered by a test.

---

## Fixes (2026-12-10)

Every must-fix and should-fix is fixed, with a test that pins it (all stubbed, no live calls). Nits N2, N3 and N5 are taken; N1 and N4 are left (below). `npx tsc --noEmit -p .` is clean (apart from `.next`), and `npx tsx --test --test-force-exit tests/revisions-*.test.ts tests/reel-ai-drama-disk.test.ts tests/brand-guard.test.ts` passes.

Rulings applied (Tommy): a paid step is never priced below what it can really cost; an estimate that throws counts as unknown, never $0; the voice puts its words back when it can; the caption lock is saved in the same guarded statement as the post; the voice re-checks the stored post right before its second save; render-time voice is metered.

### M1. Explainers scene rebuilds priced at $0 or below cost
- **What changed:** changes are priced by what they leave stale, not by their path text. `changeUsd(prev, next)` counts every scene a change newly leaves for the scene builder (stale, no `custom_html`, not a code-built scene without a brief, the same test `runSteps` uses) at the per-scene price, plus every line it newly leaves unvoiced at the voice price. `set` (through `knockOnUsd`), `arrange` (with or without a target, so `add`, `split` = 2 scenes, `duplicate`, `merge`), `time` (word pins) and `design` (a design brief, code-built scenes included) all run the real op on a copy and price the result. The per-scene price is the rebuild session's share of the job's cap (`explainersSceneUsd`, $8 × 0.25 = $2 on a default job), what the render meter charges through `redoScene`. The path-list `setUsd` is gone from Explainers.
- **Where:** `lib/revisions/kits/explainers/video-kit.ts:365` (`changeUsd`), `:395` (`priced`), `:403` (`knock`), `:664` (arrange), `:671` (time), `:686` (design); `lib/revisions/kits/explainers.ts:148` (`explainersSceneUsd`), `:340` (`sceneUsd`).
- **Test:** `tests/revisions-kit-explainers.test.ts` "M1: every change that leaves a scene to rebuild is priced per scene rebuilt (design, name, design_brief, add, split, pin)". It also checks that the designed code-built opener really goes to the scene builder at render.

### M2. Explainers and AI Drama `swap_item` priced at $0
- **What changed:** both swaps are priced at one whole production, so they go through `cost` and the $2 OK. Explainers: the larger of the live Settings `per_reel_cap_usd` (the cap `requestRender` gives the new job, read with the post through a new optional `perReelCapUsd` dep), this job's cap and the shipped default ($8) (`explainersProductionUsd`). AI Drama: the same over `dramaRunCostUsd` (Settings `per_reel_cap_usd`) and the shipped default ($10) (`dramaProductionUsd`). The source of each number is cited next to it. The new job meters its own spend, so the message still charges $0 for the swap itself.
- **Where:** `lib/revisions/kits/explainers.ts:144`, `:174`, `:338`; `lib/revisions/kits/explainers/live.ts:257`; `lib/revisions/kits/reel-ai-drama.ts:137`, `:387`; `lib/revisions/kits/reel-ai-drama/live.ts:295`; `video-kit.ts:694` (`swap(recipe)`).
- **Tests:** `tests/revisions-kit-explainers.test.ts` "M2: swap_item queues a whole new Explainer, so it is priced at one production and needs the $2 OK"; `tests/revisions-kit-reel-ai-drama.test.ts` "M2: swap_item queues a whole new production, so it is priced at one production and needs the $2 OK".

### M3. Video `voice`: words saved, then "nothing was changed"
- **What changed:** when the first phase saved and the recording throws, the voice puts the words back through the same guarded commit and fails with "the new words were put back and nothing was changed". If the put-back is refused (the recording already moved the folder, or someone else changed the post), it returns an `ok` result with the first save's `touched` and a note that the words are saved and render records them, so the agent's render, checks and undo apply. A second save refused after the words were saved does the same.
- **Where:** `lib/revisions/kits/explainers/video-kit.ts:544` (`before`), `:562` (`keptFirst`), `:576` (put-back).
- **Tests:** `tests/revisions-kit-explainers.test.ts` "M3: a voice that fails after the words were saved puts the words back and says so" and "M3: when the words can not be put back, the voice returns the change (touched), never "nothing was changed"".
- **Not done:** a maker that throws reports no partial spend, so none is passed on (the HeyGen voice reports no price per call).

### S1. Explainers render records voice without metering it
- **What changed:** render records unvoiced lines through the kit's voice maker (a new optional `recordVoice` pipeline dep), which applies the Settings voice default and returns its price, and `runSteps` charges it to the meter. Without the dep, render charges `VOICE_USD_PER_LINE` a frame. The frames are de-duplicated first. A `set` on a spoken line is priced at one line's voice (through `changeUsd`).
- **Where:** `lib/revisions/kits/explainers/files.ts:656` (`VOICE_USD_PER_LINE`, now shared with live.ts), `:664` (`recordVoice`), `:717-723`; `lib/revisions/kits/explainers.ts:299`.
- **Test:** `tests/revisions-kit-explainers.test.ts` "S1: render records the lines a change left unvoiced through the voice maker and charges the meter".

### S2. Video stale check accepts someone else's edit made during the recording
- **What changed:** `madeFiles` is gone. Before the recording, the voice notes what the post should be (what this run last stored). Right before the second save, it re-reads the stored post and compares the two with the voice's own output left out (`voiceProjection`: the clock, the voiced flags and the effects' reel times). Anything else that moved is someone else's edit: the voice does not save over it (STALE_NOTE, or the kept-words result when the words were saved first).
- **Where:** `lib/revisions/kits/explainers/video-kit.ts:377` (`voiceProjection`), `:584`.
- **Test:** `tests/revisions-kit-explainers.test.ts` "S2: someone else’s edit during the recording is never overwritten by the voice’s second save" (with and without new words).

### S3. AI Events and Field Notes flip the caption lock before the guarded save
- **What changed:** `caption_locked` is written in the same guarded UPDATE as the post. AE: `updatePostRender` takes an optional `captionLocked` and names the column only when it is given. FN: the slides UPDATE names it only when the lock changes. A database without the column still saves, and a lock change there still fails with the migration note.
- **Where:** `lib/ai-events/store.ts:210-227`; `lib/revisions/kits/ai-events.ts:104-120`; `lib/revisions/kits/field-notes.ts:147-176`.
- **Tests:** "S3: a refused save leaves the caption lock as it was (the lock is in the same guarded update)", in `tests/revisions-kit-ai-events.test.ts` and in `tests/revisions-kit-field-notes.test.ts`.

### S4. `cost` prices a step whose estimate throws at $0
- **What changed:** an estimate that throws counts as unknown. `cost` counts it at `UNPRICED_STEP_USD` ($10, the largest single production a step can start: AI Drama's per-reel cap) and says "could not be priced", so the message waits for the $2 OK. After an OK for that amount, the same plan prices the same and goes on (no OK loop). `kitTool` still refuses the step itself while its estimate throws.
- **Where:** `lib/revisions/agent.ts:67` (`UNPRICED_STEP_USD`), `:464-476` (`estimateOf`), `:486`.
- **Test:** `tests/revisions-agent.test.ts` "S4: a step whose estimate throws is never priced $0: cost counts it at the ceiling and waits for the OK".

### S5. AI Trivia `swap_item` under-priced
- **What changed:** `TRIVIA_SWAP_USD = TRIVIA_SWAP_TRIES × TRIVIA_CHECK_USD + TRIVIA_DIRECT_USD` = $0.27. The loop uses the same `TRIVIA_SWAP_TRIES`.
- **Where:** `lib/revisions/kits/ai-trivia.ts:34-39`, `:335`.
- **Test:** `tests/revisions-kit-ai-trivia.test.ts` "S5: swap_item is priced for its worst case (three trivia checks and the critter direction), never below it".

### S6. AI Drama `generate` priced below its cap
- **What changed:** `DRAMA_MAKE_CAP_USD = 0.4` is the make step's cap (live `makeAssets(..., { maxUsd })`) and the `generate` estimate for both kinds.
- **Where:** `lib/revisions/kits/reel-ai-drama.ts:127-130`; `lib/revisions/kits/reel-ai-drama/live.ts:198`.
- **Test:** `tests/revisions-kit-reel-ai-drama.test.ts` "S6: generate is priced at the make step’s cap, the most one made picture can spend".

### Nits
- **N2 (taken):** the `arrange` schema's `to` minimum is now 1 (`lib/revisions/tools/schemas.ts:66`).
- **N3 (taken):** video `voice` is priced for the target's lines plus every unvoiced line (`video-kit.ts` voice estimate). Test: "N3: voice is priced for the target and every line a change left unvoiced".
- **N5 (taken):** the general designer logs a design document it could not read (`lib/revisions/toolbox/engines/designer.ts:47`).
- **N1 (left):** re-crediting a locked caption in `addMemesToPost` means moving LFD's `retail` into the memes path. That is a behaviour change outside the toolbox, so it is not trivial.
- **N4 (left):** mapping an `ok` result with no `touched` to "unchanged" changes the shared `write` tool's contract for every type, so it is not trivial.

### Also changed
- **AI Drama `set`:** a `set` that leaves a line unvoiced is now priced at that line's voice ($0.05), because Drama's render records it too (`rebuild.ts`).
