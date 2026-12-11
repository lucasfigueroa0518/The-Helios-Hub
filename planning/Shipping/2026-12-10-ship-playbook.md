# Ship playbook: everything on this machine to production (written 2026-12-10)

Goal: one release from this Mac that puts the unshipped work on `main`, applies its schema, and deploys the
VM. It holds the four pieces: Wild Card, the evergreen idea pools, Reel AI Drama, and the comment bot.

**Ship before Tommy (Lucas, 2026-12-11).** The release goes out without #115 and without the revisions overhaul.
Wild Card keeps its own revisions (caption $0 direct, frame or whole-post change queues a `revise` run, built-in
Undo); there is no port to the new revisions system.

Run it top to bottom. Each phase ends with a check. Nothing here starts a live model run, and none of it needs
one. The playbook applies the production schema itself (§6, all or nothing, guarded). The one ★ step needing
Lucas is `gcloud auth login` before the VM deploy.

---

## 0. What is waiting to ship

| # | Work | Where it lives | State | Ships? |
|---|---|---|---|---|
| A | **Comment bot, evergreen idea pools, AI Drama** (hooks rest, Crime Board, song-first opens, riser shortlist, "generate now" jumps the queue), capability and look notes | branch `design/hub-design-system`, main checkout `The-Helios-Hub`: 6 commits, 93 files, **not pushed** past `origin/design/hub-design-system`'s merge into main | committed | yes |
| A2 | Design-system guard rails: `CLAUDE.md`, `DESIGN.md`, `brand/README.md`, `brand/style.md`, `BRAND.md` | same checkout, **uncommitted** | uncommitted | yes (commit onto A first) |
| B | **Wild Card engine** (trend run, ideator, generator, labs) | branch `wildcard/trend-node`, worktree `Helios-Hub-wildcard`: 16 commits | committed, not pushed | yes (inside C) |
| C | **Wild Card as a hub content type** (schema, worker, single-photo publishing, pool screen, revisions, import) | branch `wildcard/hub-type`, worktree `Helios-Hub-wildcard-hub`: engine merged plus ~120 uncommitted files | **uncommitted** | yes (commit first) |
| D | **Tommy's PR #115** (`main-l2xadw`): Health tab rules, Real or AI? 50/50 and 7 images a day, AI Events 5:30 AM Sunday, AI Drama director model, Today page | GitHub, open PR | Tommy's | **not on main.** It stays on the VM only (§8) |
| E | Tommy's revisions overhaul | not pushed | not built | no; Wild Card is not ported |

Not shipping (left as they are):
- `Helios-Hub-release` (`explainers/understanding-not-definitions`, 45 edited files): 39 of them already match
  main and 6 differ, all left over from the 11-29 Explainers release. Lucas: check the 6 or discard them.
- `Helios-Hub-games`: two untracked lab scripts (`games_sim_lab*.ts`).
- `deploy/2026-12-02` and the detached `Helios-Hub-release-1208`: old deploy trees (main plus #115).
- `perf/*`, `explainers-3.8-checkpoint`, `local/backup-dirty-2026-10-19`: old.

Already in production (done 2026-12-10):
- `wild_card` schema (10 tables, all its own). Settings default to off.
- The 10 backlog posts (9 picks plus the Real or AI CAPTCHA remake; the "Looked closer" remake is archived), waiting, frames in `social-slides`. They are not on the hub's spine yet, because
  production code doesn't know `wild_card`. They join it when they are first approved (`wildCardItemId`).

---

## 1. Pre-flight

1. **Timing.** Deploy outside 11:30 PM–4 AM NY. Nights run overnight, AI Drama refills at 22:00, and the Wild Card
   night will run at 1:00.
2. **No clicked render in flight.** The deploy guard reads `.env.local`. Run the deploy from a checkout that has it,
   or the in-flight check is skipped (it killed 2 renders on 11-24). Read the worker log right before the restart.
3. ★ `gcloud auth login` (expired on 2026-12-11), needed for §8.

## 2. Make every piece a commit (local, no push)

1. A2 onto A: in `The-Helios-Hub`, commit the 5 guard-rail files on `design/hub-design-system`. Leave
   `Content Review*/`, `linkedin*/`, `planning/**` scratch and `scripts/_sheet.tmp.mjs` untracked, and don't commit
   `hx6-working-tree.patch` or `.dbg.html`.
2. C: in `Helios-Hub-wildcard-hub`, commit everything except `.wild-card/` (gitignored), in three commits: data and
   worker / hub type and publishing / review fixes. Check that `git status` is clean apart from ignored files.

## 3. Build the release branch (in a clean worktree)

```bash
git fetch origin
git worktree add ../Helios-Hub-ship-1210 -b release/2026-12-ship origin/main
```

Merge in this order. The base comes first, so later conflicts are resolved against what is already live.

| Step | Merge | Expected conflicts and how to resolve |
|---|---|---|
| 3.1 | `design/hub-design-system` (A + A2) | none expected; it already holds main through #120 |
| 3.2 | `wildcard/hub-type` (B + C) | **Capability notes** (`lib/capabilities/card.ts`, `index.ts`, and the `*.capability.ts` / `*.look.ts` files in explainers, memes, news-photos and reel-ai-drama): both branches carry a version of the same registry. Take A's file and keep the Wild Card entries (`lib/wild-card/**/capability.ts`) registered in `index.ts`. **`.gitignore`**: keep both lines. **Shared hub files**: `lib/social-hub/types.ts` (the `Vertical` union has every type, `wild_card` included), `components/content-type/pool/PoolScreen.tsx`, `TypeControls.tsx`, `type-base.css`, `lib/content-type/idea-queue.ts`, `brand/guarded.txt` (union). |

After 3.2, two integration calls:
- **Evergreen pool binding vs Wild Card's fill.** A adds "top of pool fills the next slot" (`lib/content-type/pool-binding.ts`).
  Wild Card has its own fill (`lib/wild-card/hub/schedule.ts`: approved posts, oldest approved first, Pause holds
  per D17/D18). Leave `wild_card` out of the pool binding so the two never both book a slot. Add a test that the
  binding skips `wild_card`.
- **Type counts.** A test or list that names every content type gains `wild_card` (as `social-hub-actions` did).

## 4. Verify (local, no live calls)

- `npx tsc --noEmit -p .` → 0 errors.
- Tests **by name only** (never `npm test`, globs or `*.integration.ts`). Run these with DB and API keys unset
  (`env -u DATABASE_URL -u DIRECT_DATABASE_URL -u ANTHROPIC_API_KEY npx tsx --test …`):
  - every `tests/wild-card-*.test.ts` (16 files)
  - `comments-bot`, `brand-guard`, `pool-rules`, `social-hub-actions`
  - `revisions-*` (each by name)
  - `social-cost-model`, `social-health-view`, `social-health-scoreboard`
  - `field-notes-worker-wiring`, `instagram-payloads`, `lfd-driver`
- `npm run build` (production build) passes. Then use `perf/README.md` to check the pool screen and `/social` load
  no slower than on main (the "same or faster" rule).
- A fresh read-only reviewer reads the release diff, ranks problems must-fix / should-fix / nit, and every must-fix
  is fixed.

## 5. Production schema (the playbook applies it)

Run from the release worktree, right after the merge to main (§7), with `<base>` = the main the release was built
on:

```bash
scripts/ship/apply_release_schema.sh <base>
```

```bash
scripts/ship/apply_release_schema.sh <base> --apply
```

What the script does:
- It finds every `db/*.sql` the release changed since `<base>`: comments (A), social_hub, revisions, media_library
  and settings states (C), and wild_card.
- It applies them in that order, in **one transaction**, first as a dry run that rolls back.
- It **refuses to commit if any CHECK would lose a value the live database allows.** Several files restate whole
  CHECKs, so an unmerged branch's value could be silently dropped. The guard compares every CHECK before and after.
- The live revisions vertical CHECK is missing `field_notes`, and `db/revisions_schema.sql` now adds it back. That
  only widens the CHECK.
- Postgres rechecks existing rows when a CHECK is re-added, so a value in use that a file forgot fails the
  transaction and nothing changes.
- `wild_card` is already applied. Re-running it is safe, and it adds the one-night-per-date index if it is missing.

Its output is the record: files applied, CHECKs changed, and before/after snapshots.

**Done 2026-12-11, and what went wrong.** The first dry run committed. `db/settings_standard_states.sql` carries its
own `BEGIN;`/`COMMIT;`, and its `COMMIT` ended the release transaction early, so the release schema was applied for
real. Every change only added, except one: `revisions.requests_status_check` lost `waiting_ok`, a value production
allowed that no code on GitHub or this Mac knows (probably Tommy's unpushed revisions work, applied by hand; no row
used it). The guard reported the loss. `waiting_ok` was restored the same minute, and `db/revisions_schema.sql` now
lists it. The script now comments out a file's own top-level `BEGIN;`/`COMMIT;` so the files run inside its one
transaction; a rerun dry run stayed in it and found 0 CHECK changes (production matches the release).

## 6. Ship

1. Apply the schema (§5) **before** the merge, so the new code never meets an old CHECK. Every change only adds a
   table or widens a CHECK, so the code live now is unaffected.
2. Push `release/2026-12-ship`, open the PR, read its CI, merge (Lucas's go-ahead: "lets ship it", 2026-12-11).
   Vercel deploys main.
3. The VM deploy (§7) in the same sitting ("production tracks main").

## 7. VM deploy (`GCP_SSH_IAP=1`)

1. `/opt/helios-social/worker.env` gains what Wild Card reads:
   - `WILD_CARD_DATA_DIR=/opt/helios-social/wild-card`
   - check `SCRAPECREATORS_API_KEY`, `SERPER_API_KEY`, `FAL_API_KEY`, `META_USER_ACCESS_TOKEN`,
     `META_IG_BUSINESS_ACCOUNT_ID` are there
   - optional: `WILD_CARD_SC_CREDITS`, `WILD_CARD_META_CALLS` (default 150).

   The comment bot needs the Meta token to carry comment-reply permission (`instagram_manage_comments`): check it once.
2. **Keep Tommy's VM work.** The VM runs #115 (not on main) plus 15 uncommitted Cost-page files
   (`lib/social-hub/cost-page`, `components/social-hub/cost`) that exist only there. The deploy wipes
   `/opt/helios-social/app`, so first:
   - hash the VM against `origin/main-l2xadw`'s commits to find which #115 commit it runs;
   - copy the Cost-page files down to `planning/Shipping/vm-backup-<date>/` and tell Tommy;
   - build the VM tree as **new main merged with that #115 commit** (stop and ask if it conflicts), so the VM
     keeps Tommy's Health, Real or AI and AI Events changes. Vercel serves main only, as before.
3. From a `git archive` export of that tree (not a working tree):
   `GCP_SSH_IAP=1 ./scripts/gcp/deploy-social-worker.sh`. It now includes the `helios-wild-card` unit and
   `/opt/helios-social/wild-card`. The script restarts only units already enabled, so a new unit stays off: run
   `sudo systemctl enable --now helios-wild-card` once on the VM.
4. Check:
   - `systemctl status helios-wild-card helios-social helios-publisher`
   - `journalctl -u helios-wild-card -n 30` shows it idle with "auto_run_off", since Wild Card starts Paused
   - the social worker log shows the comment-bot loop.
5. `helios-orch-worker` (outreach) has no changes in this release, so no deploy.

## 8. After the ship (Lucas, in the hub)

1. Open `/wild-card`: the 10 backlog posts are waiting. Approve, revise or archive each. The first approve puts it on
   the spine.
2. #1 Real or AI (the CAPTCHA remake with the game's photos) is already the 10th waiting post (imported 2026-12-10 with `--no-spine`).
3. Set Wild Card to **Approval** (Settings tab). Approved posts take the open Wild Card slots, and the first night
   runs at 1:00 AM under the $7 cap.
4. The next morning, check the night's cost line, the stock count, and "Needs you".

## Rollback

- Code: revert the release merge on main (Vercel redeploys), and redeploy the VM from the previous main.
- Wild Card alone: set it to Paused. That stops the night, books nothing, and pulls its posts from slots.
  `sudo systemctl stop helios-wild-card` stops the worker entirely.
- Schema: every change only adds a table or widens a CHECK, so old code ignores it. Nothing needs undoing.
