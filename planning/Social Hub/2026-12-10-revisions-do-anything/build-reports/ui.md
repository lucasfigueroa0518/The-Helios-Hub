# UI build report

Status: DONE_WITH_CONCERNS

## Files
- components/social-hub/post/RevisionBox.tsx (edited)
- components/social-hub/post/BeforeAfter.tsx (new, added to brand/guarded.txt)
- lib/revisions/box-state.ts (edited)
- app/social/(hub)/post-view.css (rules added: .sh-revise__attach/chips/choices, .sh-ba*; dock form now wraps)
- brand/guarded.txt (+BeforeAfter.tsx)
- tests/revisions-box-kit.test.ts (new, 24 tests); tests/revisions-box.test.ts (toBoxRow key list updated)
- box-hints.ts: unchanged (see concerns)

## What it does
- Box: Add a picture (upload) / Add a link, shown as removable chips, sent as `attachments` on revise. Max 4, images under 10 MB, links must be web addresses.
- Kit-path finished message (message row with `snapshot` present): Before | After (slides in order, swapped/new/removed ones marked; videos: two players + "Play both from the start"), changes in words (change rows' `instruction`), "House rule set aside: ..." lines, real cost, ONE Undo (message id). No per-change Undo / Restore on kit messages.
- `waiting_ok`: estimate, changes already made, OK button, plus "Don't, and undo these".
- `asking`: question, two choices as buttons, free-text reply ("Or say it your way").
- A kit message that failed part-way offers "Undo what was changed".
- Old-path rows (no snapshot) render exactly as before; their tests pass untouched.

## Contract assumptions (types not in types.ts yet)
- Declared locally in box-state.ts: `BoxStatus = RevisionStatus | 'waiting_ok'`, `KitRowFields` (snapshot, afterFiles, estimateUsd, okUsd, okBy, attachments, setAside). `toBoxRow` takes `RevisionRow & Partial<KitRowFields>`; works unchanged once Core adds them to RevisionRow. Attachment/SetAside/Snapshot are type-imported from lib/revisions/kit.ts.
- BoxRow (what the read route sends) gained optional: beforeFiles (= snapshot.files only; the recipe never goes to the browser), afterFiles, estimateUsd, attachments, setAside, choices. okBy/okUsd are not sent to the browser.
- Calls: POST revision-attachment (multipart field `file`, or JSON `{url}`) accepting a bare Attachment or `{attachment}`; POST ok-revision `{ target: refs, messageId }` (plus vertical, refs); undo = existing route with `{ messageId }`.

## Tests
78 pass across brand-guard, revisions-box, -box-view, -box-kit, -box-hints. tsc: no errors in my files.

## Concerns / Needs from others
- Core: the two choices of `ask` need to reach the browser. I read them from `plan.choices` (array of 2 strings) on the asking row in `toBoxRow`. If Core stores them elsewhere, change `choicesOf` caller (one line) or expose `choices`.
- Core: the read route must return `snapshot`/`afterFiles`/etc. on rows via `toBoxRow`, and the revise route must accept `attachments`.
- Core: Before | After marks slides by comparing file URLs; if a re-render overwrites the same URL, nothing is marked (and the browser may cache the old image). Kits should write new file names (or versioned URLs) into `after_files`.
- Core: "Don't, and undo these" on waiting_ok calls Undo on the waiting message; Undo must accept a `waiting_ok` message (it has a snapshot only if a change was made). New UX I added so a waiting message is not a dead end; remove if not wanted.
- box-hints.ts left as is: it lists today's fix kinds per type and its test pins them to the old registry. Once kits are registered, the "You can change ..." line should say "anything" per type; that is a copy change for the integration step.
- Not screenshotted (no dev server per brief); `npm run brand:snap` still to do. CSS fallback: `.sh-ba` uses only tokens.
