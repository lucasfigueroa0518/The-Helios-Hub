# Build contract (2026-12-15)

Everything here is shared by more than one builder. The decisions are in `plan.md` (D1–D9); this file says who owns
which file and the names that cross owners.

## Ground rules (every builder)
- Work only in `/Users/tommypozo/Desktop/HELIOS/The-Helios-Hub/.worktrees/live-skips-approval` (branch
  `fix/live-skips-approval`). Never commit, push, switch, create or delete branches or worktrees, never stash.
- No live Claude / web_search / Meta calls, no writes to the real database, no VM touches. Tests run offline (PGlite and
  stubs, as the existing tests do). Read-only DB checks only as `BEGIN READ ONLY; …; ROLLBACK;`.
- Hub UI uses only `components/ui` parts and `brand/` tokens (`brand/style.md`); no raw colours, sizes or shadows. New
  or changed hub screen files go in `brand/guarded.txt` if not already there.
- Every rule lives once (one helper, called from every type); no per-type copies of a rule. The change covers every
  content type through the shared code.
- Edit only the files you own. If you need a change in a file you do not own, stop and report it instead.
- Done means: `npx tsc --noEmit -p .` clean, the tests you touched or that cover your files pass
  (`npx tsx --test tests/<file>.test.ts`), and a short report: files changed, what each change does, tests run, anything
  left or doubtful.

## Owners
| Owner | Scope | Owns |
|---|---|---|
| A · modes-tests | D1 (Approval/Live) is already built; update the tests that assert the old rule | `tests/**` for the mode change only |
| B · regenerate | D6 (Regenerate cue, lock, never posts mid-regenerate) | `components/social-hub/post/**`, `components/content-type/pool/PostPanel.tsx`, `components/content-type/pool/bits.tsx`, `lib/content-type/pool-rules.ts`, the regenerate action's lib/route files, release paths' regenerate guard, their tests |
| C · one-list | D2/D8 (whole card grabs), D3 (pins among pins), D7 (made card drag sets posting order), D9 (Up next) | `components/content-type/PoolQueue.tsx`, `components/content-type/pool/PoolScreen.tsx`, `IdeaRow.tsx`, `MadeRow.tsx`, `lib/content-type/pool-view.ts`, `lib/social-hub/queue.ts`, `lib/social-hub/queue-store.ts`, `lib/content-type/idea-queue.ts`, `lib/content-type/pool-follow.ts`, `lib/content-type/pool-binding.ts`, `app/api/content-type/idea-queue/route.ts`, their tests |
| D · field-notes | D10, D11 (6 slides, max 2 face photos) | `lib/field-notes/**` (incl. its `capability.ts` and Writer prompt), field-notes tests |
| E · wild-card | D12 (standard pool screen, slots follow the list) | `components/content-type/WildCardHub.tsx`, `WildCardSeedForm.tsx`, `lib/wild-card/hub/**`, the wild_card entry in `components/content-type/type-parts.tsx`, `lib/publishing/drivers/wild-card.ts`, wild-card tests |
| Lead | D5 (done), integration, review, plan | `plan.md`, `contract.md`, anything not listed |

## Names that cross owners
- Pool row state for a regenerating post: `'regenerating'` in `PoolRowState` (`lib/content-type/pool-rules.ts`, B), word
  "Regenerating" in `POOL_STATE_WORDS`, drawn by `Badge` (`bits.tsx`, B). C draws badges only through `Badge`, never
  by its own state names.
- A regenerating card stays draggable and pinnable (D6): B never adds `data-no-drag` for it; C never blocks a drag on
  it. Only a card being made (`state === 'making'`) never drags.
- `requiresApproval(state)` / `postsToInstagram(state)` in `lib/content-type/state.ts` (D1) are the only place the mode
  rule lives. Nobody re-derives it.
