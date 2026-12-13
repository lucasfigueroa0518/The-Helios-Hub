# Toolbox pass (2026-12-10)

Scope: the toolbox gaps the five migrations reported, three safety fixes, and removing the overrides.
No commits, SQL, deploys, network or model calls. tsc is clean (ignoring .next). Final test numbers
are at the end.

## B. Safety (done first)

8. **Stale overwrite.** `toolbox/results.ts` has one helper, `staleNote(stored, prev)`, which compares
   with `canon` (sorted keys). Every adapter's `write` re-reads the post and calls it. Each family
   leaves out only what its own save derives:
   - TOS: `music.pickId`.
   - LFD: the caption lock flag, read as `!!`.
   - FN: tip statuses.
   - Video: compared with what its last save in this process stored, because the files re-derive the
     clock, anchors and sfx ids on read. The voice maker registers the files it wrote before the save.

   `commit` returns STALE_NOTE as is. Tests: AE (slides), MD (stories), TOS and Explainers (video).
   Each loads twice, saves through one load, and checks that the other load's set fails with
   STALE_NOTE and saves nothing.
9. **A lazy kit is never priced $0.** An estimate asked before the kit is built throws. `lazyKit` has
   `ready()`, and `agent.ts` awaits `kit.ready?.()` before the first load (the item allows this file).
   Test: a fresh carousels lazy kit throws before `ready()` and is priced > 0 after it. Two existing
   find tests now call `ready()` before they price.
10. **A lazy kit shows only the tools it has.** The new signature is
    `lazyKit(vertical, label, stageTags, guide, shape: {tools, notFor}, build)`. Test: for every
    lazy kit, the declared tools equal `realTools(await kit.built())`, and the declared `notFor`
    reasons match the built kit's.

## A. Toolbox additions

1. **JSON values and clearing.** `FieldDef.accepts: 'json'` passes a non-string value to `apply` as
   it is; a string is still checked by its kind. `clearable` turns null or '' into null whatever the
   kind. The `'json' as FieldKind` casts are gone (stories `ANY` is now text + json + clearable).
2. **Set-asides.** Added `FieldDef.asides(r, v)` and `Made = {patch, setAside?, data?, note?}`, which
   all engines now return. `rules.designAside: false` is set for TOS and video. Writers that used to
   put set-asides into the note now return `setAside`, as the old kits did: MD headline, ROA effort
   line, Trivia soft checks. Video design returns the code-built-bank set-aside again, and FN find
   returns `data` (photoId, frame) again.
3. **Async checks.** `apply` may be async. Added `FieldDef.check(ctx, r, v)`, async. `guard` now gets
   the args and may be async. The TOS blocker moved into its guard; the paid engines still check it
   before they pay. Video set uses the args path to decide whether a missing folder blocks it.
   Added `FieldDef.note` for set's summary ("shown after render").
4. **Default targets and optional briefs.** Added `adapter.defaultTarget(tool, r)`: TOS write → words,
   find/generate → scene, design → plate; Trivia write → the question. Added `rules.briefOptional`:
   TOS generate and design. `time remove` no longer needs `at_ms`. Test: the TOS "item 4" test.
5. **swap_item picking.** Added `pools.itemText`, `pools.pickItem`, `rules.itemUnit`,
   `rules.itemsTakeLinks` and `rules.itemMatch: 'best' | 'all'`.
   - Slides-a topic matching: I kept the old every-word match (`itemMatch: 'all'`, first in pool
     order) because that is what the pre-migration kits did.
   - Video uses `pickItem → {}` so the remake decides.
6. **`adapter.notFor` reasons.** Restored from the pre-migration kits (carousels, LFD, AE, FN, MD,
   Trivia, ROA, TOS, video drawn types). These tools carry `notForThisType`, and `kitCoverageGaps`
   does not count them. `browse` uses `notFor.browse` for a pool the type doesn't have. Tests: the AE,
   FN, Trivia, ROA and Explainers "not for this type" tests now check each reason word for word (or by
   pattern) and the coverage marker.
7. **Browse limits per type.** Added `rules.browseLimit` / `browseMax`:
   - Carousels and LFD: 20 / 50.
   - AE: 10 / 40.
   - FN: 12 / 40.
   - MD: 10 / 30.
   - Trivia and ROA: 12 / 40.
   - TOS and video: the defaults, 12 / 50.

## C. Clean-up

11. **Overrides removed: all of them.** None remain in the ten kits.

    | Override | Replaced by |
    |---|---|
    | slides-a `setWithAsides` | `houseField` / `houseElements`: `accepts: 'json'`, flattening `apply`, `asides` |
    | FN set | darken `clearable`; photo `check` against the pool |
    | TOS set | `houseRules`: json / clearable / note / asides; MADE fields refused by their own `apply` |
    | TOS write | words aside through `asides` |
    | TOS design | a `designer` engine (no model) + `designAside: false` + `briefOptional` + `defaultTarget` |
    | video set | async guard on the path; `clearable` for NULLABLE paths; hashtags as json joined to text; `houseAside` |
    | video swap_item | `engines.remake` (newPost with `touched` post/structure) + `pickItem → {}` + `estimates.swap_item` |

    `adapter.overrides` stays as an escape hatch, unused.
12. **TOOLBOX.md** is updated: files, field capabilities, the tools table, a new "Safety rules"
    section, and the exported types verbatim at the end.

## Behaviour shifts to know

- Video `swap_item` summaries now come from the shared tool's newPost path, not the old override's text.
- A stories raw copy key set to '' now deletes the key, as null always did. Before, it stored ''.
- TOS set refusals for a made field (`scene/image`, `motion/clip`) now come from the field's `apply`
  ("it is made, not typed…") as bad_args.
- Writers' soft rules now show as `setAside` entries, not as text in the summary note.

## Tests

New tests:
- item 8: 4 stale-write tests (AE, MD, TOS, Explainers);
- item 9: the carousels lazy pricing test;
- item 10: declared vs built tools for every lazy kit;
- item 4: the TOS defaults, optional briefs and `time remove` with no `at_ms`;
- item 6: the reason checks in five kit tests, plus "a notFor tool is not coverage".

Final run: tsc clean; `npx tsx --test --test-force-exit tests/revisions-*.test.ts tests/reel-ai-drama-disk.test.ts tests/brand-guard.test.ts` = 541/541 pass (baseline 533 + 8 new).

## Concerns

- The stale check compares against `ctx.post`. A write in the same message after `render` (which re-stores files and assets) may read as stale for the video family; the agent renders last, so this is untested rather than seen.
- Video's "what my last save stored" map lives in process memory (cleared at 100 entries); a worker restart mid-message falls back to comparing with the working copy (it fails safe: stale, nothing saved).
- `ArgsOf` in kit.ts still types `brief`/`at_ms` as required; the agent's tool schema decides whether the model may omit them (briefOptional/time remove only help if it can). Not changed (agent schema out of scope).
