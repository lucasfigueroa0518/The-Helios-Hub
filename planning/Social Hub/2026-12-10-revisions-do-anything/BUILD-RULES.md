# Build rules for every builder (read before writing code)

You are one of seven builders working at the same time in the same checkout (`/Users/tommypozo/Desktop/HELIOS/The-Helios-Hub`, branch `main-l2xadw`). Other builders are editing other files right now.

## Read first
1. `planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md`: the contract. Names and shapes in it are fixed.
2. `lib/revisions/kit.ts` (types and tool names, the source of truth), `lib/revisions/coverage.ts` (which leaves your type has and which tools make them), `lib/revisions/types.ts`.
3. `TOOLS.md`, `FLOW.md`, `COVERAGE.md`, `PLAN.md` (decisions D1–D23) in the same folder, and the `survey-*.md` file for your types.
4. `CLAUDE.md` at the repo root.

## Hard rules
- **Touch only the files your brief owns.** You may READ anything. If you need a change in a file you don't own, don't make it: write it in your report under "Needs from others".
- **Don't edit** `lib/revisions/kit.ts`, `lib/revisions/coverage.ts`, `lib/revisions/kits/index.ts`, `lib/revisions/types.ts` (Core only), or anything in the old path (`editor.ts`, `caps.ts`, `descriptions/*`, `engine.ts` belongs to Core). The old path must keep working: import and reuse its functions, never change them.
- **No live calls.** Never call the Claude API, `web_search`, HeyGen, Kling, ElevenLabs, image models, or Instagram. Tests stub every model and paid service. (CLAUDE.md Rule 1.)
- **No database writes and no schema applied.** If your type needs a column, write the SQL in your own file `db/revisions_kit_<your-owner-name>.sql` (idempotent, additive) and say so in the report; it is applied later with Tommy's OK. Read-only checks only, and only as `psql "$DATABASE_URL" -X -c "BEGIN READ ONLY; SELECT …; ROLLBACK;"`; never a session `SET`.
- **Never print secrets.** Env files by name only.
- **No git**: no commit, no stash, no branch, no checkout, no reset. Leave your work uncommitted.
- **No worker deploys.**
- **Don't start subagents.**
- Say "text on screen", never "trial reels", in any text a person reads (code identifiers stay as they are).
- Prompt text you write (kit `guide`): states how the type is made, as principles. No example posts, example edits or sample copy (an example in a prompt gets copied). Don't restate the shared engine rules (fact check, $2, render/look, one question); those belong to Core.

## How a kit works (kit owners)
- Export one `RevisionKit` per type with the exact export name in your brief, from `lib/revisions/kits/<file>.ts`. Put helpers in that file or a folder `lib/revisions/kits/<file>/` that you own.
- `load` builds the `RecipeView`: every element of the post (slides or scenes, caption, hashtags, cover, music…) with every editable field and a stable `path`. Everything stored can be changed by `set` (D1). Fields a person can't reach today are the point of this build.
- B tools (`set`, `arrange`, `time`) never call a model. C tools run the type's own generation code (its writer, finder, generator, voice, music) with the model/paid call injected so tests can stub it.
- `snapshot`/`restore` cover the whole recipe and file list; restore must give back the original exactly.
- `factCheck` / `typeChecks` return `hard` (never bends: fact check, quotes and numbers only from the source, Real or AI? 50/50) vs `soft` (house rules the edit set aside, D16).
- `render` re-renders touched elements and runs the type's downstream steps (G3). Reuse the type's existing render code.
- A tool your type truly can't support returns `notForThisType(note)`. Every leaf in `TYPE_LEAVES[yourType]` must be makeable by at least one tool in `LEAF_TOOLS[leaf]` that your kit implements.
- Approved/scheduled → review is the engine's job via `kit.unschedule` (reuse the type's existing unschedule).

## Done means
- `npx tsc --noEmit -p .` shows no errors in your files (ignore `.next/` and other builders' in-progress files; name them in the report if they block you).
- Your tests pass: `npx tsx --test tests/<your test files>`. Tests are offline and small.
- Report written to the path in your brief: what you built, every file, test results, what's stubbed or not done, any house rule or survey fact you found wrong, and "Needs from others". Return only status (DONE / DONE_WITH_CONCERNS / BLOCKED), files, one-line test summary, concerns.
