# Wild Card hub type: build contract

The shared contract for the parallel build of decisions 1–19 in `hub-wiring.md` (read it first; it
is the plan, with Lucas's words). Every name, field, interface and format more than one owner
touches is fixed here. If something here is wrong or missing, stop and report it to the
integrator; never invent a shared name.

Branch `wildcard/hub-type` (worktree `Helios-Hub-wildcard-hub`), off main with the engine merged.

## Hard rules for every owner

- **No live calls.** Never call the Claude API, `web_search`, ScrapeCreators, Meta, Jev or any paid
  service; never run a live script. Tests stub every model with canned responses (CLAUDE.md
  Rule 1 and §Testing).
- **No database or bucket access.** Never connect to Supabase or run psql, never apply schema,
  never run `npm test`, `tests/*.integration.ts` or any test glob: run only your own new test files
  by name, with `env -u DATABASE_URL -u ANTHROPIC_API_KEY`.
- **No commits, no pushes, no VM deploys.** The integrator commits.
- **Only your files.** Each owner owns the files listed under it. A file not listed belongs to
  the integrator; ask for a change, never make it.
- **Prompt caching** on any new or changed `messages.create` (`lib/anthropic-cache.ts`).
- **Hub UI = the design system**: only `components/ui` parts and `brand/` tokens
  (`brand/style.md`); add every new or changed hub component to `brand/guarded.txt`
  (`tests/brand-guard.test.ts`). Nothing new on the page-load path. No UX beyond decisions 1–19.
- **Capability notes**: changing what a maker can do updates its `capability.ts` in the same change.
- **The prompt-review lens** (bald-eagle-iteration) on any prompt edit: altitude, no example
  pollution, no contradictions, single ownership, strength matches intent.

## Names

| Thing | Name |
|---|---|
| Vertical / content type key | `wild_card` |
| Hub title | `Wild Card` |
| Pool noun | idea / ideas; order `rank`; freshness `evergreen`; moves `liveMoves(true)` |
| Idea queue id | `wild_card:idea:<uuid>` (add `wild_card` to `IDEA_ID` in `lib/content-type/idea-queue.ts`) |
| Postgres schema | `wild_card` (file `db/wild_card_schema.sql`, apply script `scripts/apply_wild_card_schema.js`, `npm run db:wild-card`) |
| Bucket prefix | `wild-card/posts/<postId>/frame-<n>.jpg`, `wild-card/seeds/<seedId>/<n>.<ext>` via `lib/media-bucket.ts` |
| Worker unit | `helios-wild-card` (`scripts/gcp/helios-wild-card.service`, `npm run wild-card:worker`, `scripts/wild_card_worker.ts`) |
| Worker media dir | `WILD_CARD_DATA_DIR` (default `.wild-card` under the repo): run folders, card images, recognized bank. Card rows keep paths relative to it, as today. |
| Cost vendor values | `anthropic`, `scrapecreators`, `meta`, `jev`, `other` |

## Settings (`wild_card.settings`, one row per key, seeded OFF like every type)

| key | default | meaning |
|---|---|---|
| `auto_run` | false | the type's Generate switch: the 1:00 AM night runs only when on |
| `require_approval` | true | always true for Wild Card (decision 5); kept for the shared readers |
| `publishing_live` | false | shared Paused / Approval / Live switch |
| `night_hour_ny` | 1 | decision 14 |
| `stock_target` | 10 | decision 1 |
| `max_per_night` | 3 | decision 1 |
| `night_cap_usd` | 7 | decision 4 |
| `seed_cap_usd` | 5 | decisions 9, 12, 15 (seeds and "Make it") |
| `idea_pool_size` | 20 | decision 15 |
| `cover_days` | 7 | decision 5: Needs you when approved posts cover fewer slots than this many days hold |

## Tables (`wild_card` schema; owner A writes the SQL)

- `trend_state` (singleton `id = 1`): `pools`, `seen`, `followers`, `waiting` jsonb: the
  `TrendStore` fields other than `cardPool` and `briefLog`.
- `cards`: `post_id` pk, `card` jsonb (the full `PoolCard` / `ArchivedCard`), `in_pool` bool,
  `left_at`, `leave_reason`, `updated_at`. Replaces `cardPool` + `card-archive.jsonl`.
- `brief_log`: the `BriefLogEntry` fields, pk `id`.
- `ideas`: `id` uuid pk, `idea` jsonb (`Idea`), `night` date, `seed_id` uuid null, `rank` int null,
  `rank_why` text, `state` text CHECK in (`pooled`, `make_requested`, `making`, `made`, `cut`,
  `expired`, `failed`), `moment_until` date null (null = not tied to a moment), `post_id` uuid null,
  `created_at`, `updated_at`.
- `seeds`: `id` uuid pk, `topic` text not null, `link` text null, `format` text null CHECK in
  (`photo`, `carousel`), `notes` text null, `image_paths` text[] not null default '{}', `state`
  CHECK in (`queued`, `running`, `done`, `failed`), `idea_id`, `post_id`, `cost_usd`, `error`,
  `created_by`, `created_at`, `updated_at`.
- `posts`: `id` uuid pk, `idea_id` uuid null, `seed_id` uuid null, `source` CHECK in (`night`,
  `seed`, `make_now`, `backlog`), `format` CHECK in (`photo`, `carousel`), `brief` jsonb, `post`
  jsonb (the engine's `Post`, unchanged), `caption` text, `frames` jsonb (`[{path, width, height}]`,
  bucket paths, JPEG), `good_until` date null (null = evergreen), `review_state` CHECK in
  (`waiting`, `approved`, `archived`), `archive_reason` text null, `approved_at`, `archived_at`,
  `posted_at`, `content_item_id` uuid null, `cost_usd`, `created_at`, `updated_at`.
- `review_log`: `id`, `post_id`, `action` CHECK in (`approve`, `archive`, `unarchive`, `revise`),
  `reason` text null, `by` text null, `at` (decision 8).
- `runs`: `id` uuid pk, `kind` CHECK in (`night`, `seed`, `make_now`, `revise`), `ref` uuid null
  (seed, idea or post), `state` CHECK in (`queued`, `running`, `done`, `failed`, `skipped`),
  `stop_reason` text, `made` int, `cost_usd`, `payload` jsonb, `started_at`, `finished_at`,
  `created_at`.
- `cost_events`: `id`, `run_id`, `vendor` (values above), `stage` text, `usd` numeric, `at`.

Shared CHECKs owner A widens for `wild_card`: `db/social_hub_schema.sql` (content_items and
idea_adjustments vertical, schedule slot, publish_attempts trigger), `db/revisions_schema.sql`
(`requests_vertical_check`), `db/settings_standard_states.sql`, `db/media_library_schema.sql`
(`run_kind`), and `social_hub.seed_requests` if the one box writes there (it does not: Wild Card
seeds go to `wild_card.seeds`).

## Rules everyone reads the same way

- **Stock** = posts with `review_state` in (`waiting`, `approved`), `posted_at` null, and
  `good_until` null or ≥ today (New York date).
- **Night make count** = `max(0, min(max_per_night, stock_target − stock))`, then stop early
  at `night_cap_usd` (reserve per step before calling, as the labs do).
- **A seed or "Make it" counts toward the stock** once its post exists; it spends from
  `seed_cap_usd`, never the night cap.
- **Good until.** The Opus brief states whether the post is tied to a moment and until which date
  (new `Brief` field `goodUntil: string | null`, ISO date or null = evergreen). The post copies it
  to `posts.good_until`; `ideas.moment_until` holds the same idea-level judgement from the
  brainstorm (new `Idea` field `momentUntil: string | null`). Code only compares dates.
- **Leaving the stock.** A post past `good_until` becomes `archived` with
  `archive_reason = 'moment passed'` at the night's upkeep; it stays visible.
- **Idea pool.** At most `idea_pool_size` ideas in state `pooled`. Each night the critic ranks the
  pooled ideas together with tonight's new ones (`CriticResult.ranking`); `rank` is the position,
  cuts become `cut`, anything past the size becomes `expired`, as does a pooled idea past
  `moment_until`. Pooled ideas keep their `Idea` jsonb; ideas shown to the critic get fresh ids
  per call and map back.
- **A failed charter or post** marks its idea `failed` (with the error in the run payload) and
  hands its turn to the next ranked idea; never retried in a loop.
- **Slots.** Approved posts fill Wild Card slots in the pool's order (the existing evergreen pool
  binding, `lib/content-type/pool-binding.ts`). No approved post → the slot posts nothing.
- **Needs you** = any `waiting` post, or approved unposted posts fewer than the Wild Card slots in
  the next `cover_days` days.

## Interfaces between owners

The row types, `SETTING_DEFAULTS`, `inStock` and `nightMakeCount` are already written in
`lib/wild-card/db/types.ts` (integrator-owned; import them, never copy them). Owner A publishes the
function signatures below first, as stubs that compile, so B–E code against them from the start. `Q` is the repo's query function type used by `lib/social-hub/spine.ts` (`SpineQuery`).

```ts
// lib/wild-card/db/store.ts  (A)
loadTrendStore(q: Q): Promise<TrendStore>            // same TrendStore type as lib/wild-card/trend/store.ts
saveTrendStore(q: Q, s: TrendStore): Promise<void>   // writes trend_state, cards, brief_log
// lib/wild-card/db/settings.ts  (A)
type WildCardSettings = { autoRun: boolean; requireApproval: boolean; publishingLive: boolean; nightHourNy: number;
  stockTarget: number; maxPerNight: number; nightCapUsd: number; seedCapUsd: number; ideaPoolSize: number; coverDays: number };
readSettings(q: Q): Promise<WildCardSettings>; writeSetting(q: Q, key: string, value: unknown): Promise<void>
// lib/wild-card/db/posts.ts  (A)
type WildCardPostRow = { id; ideaId; seedId; source; format; brief; post; caption; frames; goodUntil; reviewState;
  archiveReason; approvedAt; archivedAt; postedAt; contentItemId; costUsd; createdAt }   // camelCase of the table
insertPost(q, row: Omit<WildCardPostRow, 'id' | 'createdAt'>): Promise<string>
listStock(q, today: string): Promise<WildCardPostRow[]>; getPost(q, id): Promise<WildCardPostRow | null>
setReviewState(q, id, state, reason?: string | null, by?: string | null): Promise<void>  // also writes review_log
// lib/wild-card/db/ideas.ts, seeds.ts, runs.ts  (A): plain CRUD for the tables above, same style;
// claimNextRun(q, kinds): Promise<RunRow | null> uses FOR UPDATE SKIP LOCKED.
```

```ts
// lib/wild-card/hub/night.ts  (B)
runWildCardNight(o: { q: Q; now: Date; create: MessagesCreate; settings: WildCardSettings; dataDir: string;
  tally: SpendTally }): Promise<{ made: string[]; skipped: string | null; costUsd: number }>
// lib/wild-card/hub/seed.ts  (B)
runWildCardSeed(o: { q; seedId: string; ... }): Promise<{ postId: string | null; costUsd: number }>
makeIdeaNow(o: { q; ideaId: string; ... }): Promise<{ postId: string | null; costUsd: number }>
revisePost(o: { q; postId: string; part: PartRef | null; instruction: string; ... }): Promise<{ costUsd: number }>
// lib/wild-card/hub/frames.ts  (B)
storePostFrames(postId: string, pngPaths: string[]): Promise<{ path: string; width: number; height: number }[]>  // PNG→JPEG, upload
```

The hub (C) never runs the engine: routes only insert a `seeds` row or a `runs` row (`make_now`,
`revise`) and the worker (E) claims and runs it. Vercel never opens a browser or calls a model.

## Owners

**A · Data** — `db/wild_card_schema.sql`, `scripts/apply_wild_card_schema.js`, `db/cloud-seed/wild_card.sql`,
the shared-CHECK edits listed above, `lib/wild-card/db/*`, `scripts/wild_card_import_backlog.ts`
(decision 19: reads chosen local `post.json` folders, uploads frames via B's `storePostFrames`,
inserts `posts` rows with `source 'backlog'`, `review_state 'approved'`, `good_until null`; dry-run
by default, `--apply` writes), `scripts/wild_card_store_migrate.ts` (one-time: laptop
`pools.json` + `card-archive.jsonl` → tables; dry-run by default), tests `tests/wild-card-db.test.ts`.
Accept: SQL idempotent (`IF NOT EXISTS`), settings seeded off, every CHECK listed widened, store
round-trips a fixture `TrendStore` through a stub `Q` unchanged.

**B · Night, seeds, revise** — `lib/wild-card/hub/*`, the `goodUntil`/`momentUntil` additions in
`lib/wild-card/ideator/{types,prompts,validate,brief,brainstorm}.ts`, seed images in
`lib/wild-card/generator/{make-post,assets,materials,maker-prompts,capability}.ts` (a seed's images
are offered to the maker as the post's own materials, used before any stock or finder search),
`scripts/wild_card_trend.ts` (reads/writes through `lib/wild-card/db/store.ts` when `--db` is
passed; the laptop file path keeps working), tests `tests/wild-card-hub-night.test.ts`,
`tests/wild-card-seed.test.ts`. Accept: stock math, idea-pool ranking/expiry, failed-charter
hand-off, cap stop, good-until copy, and seed-images-first all proven with stubs; the existing 181
Wild Card tests still pass.

**C · Hub type** — every TSC map and list in the touchpoint map (`hub-wiring.md` §Hub touchpoint
map, items 1–3 and 5–7 of the survey): `lib/social-hub/types.ts` and the other `Vertical` unions,
`lib/content-type/{config,caps,state,posting,idea-queue,pool-view}.ts`, `lib/social-hub/**`
(verticals, slots, house, views, lead, ids, health, cost page, queries, adapters, load, dataset),
`brand/tokens.json` (one colour from the existing palette), `components/content-type/**` and
`components/social-hub/**` (Wild Card hub wrapper, "Make it", the one box's Wild Card form with
topic, link, format, notes, images), `app/api/wild-card/**` (seed with image upload, make-now,
approve, archive with reason, unarchive), `lib/revisions/descriptions/wild-card.ts` + registry
(caption wording, and a per-frame part whose `revise` enqueues a `revise` run), `brand/guarded.txt`.
Accept: `npx tsc --noEmit` clean; brand-guard test passes; the pool shows ideas by rank and made
posts inline with their state; Needs you follows the rule above; no other type's behaviour changes.

**D · Single-photo publishing** — `lib/social/overnight/meta.ts` (a plain single-image post:
create an IMAGE container without `is_carousel_item`, then publish), `lib/publishing/drivers/wild-card.ts`,
`lib/publishing/actions/wild-card.ts`, their registration (`scripts/publisher_worker.ts`,
`lib/publishing/actions/live.ts`, `approve-content` allowed list, `content-action.ts`), tests
`tests/wild-card-publish.test.ts`. Accept: photo → one image post, carousel → existing carousel
path; JPEG only; stubbed Meta client proves both; Field Notes and Carousels unchanged.

**E · Worker and docs** — `scripts/wild_card_worker.ts` (claims queued `seeds`/`runs` every
minute; runs the night once per NY date at `night_hour_ny` when `auto_run`; one job at a time;
SIGTERM finishes the job), `scripts/gcp/helios-wild-card.service`, `scripts/gcp/deploy-social-worker.sh`
(UNITS + its in-flight check), `package.json` scripts, `docs/social-overnight.md` (clock row, Daily
fill row, the contract rows, per "Adding a content type"), `lib/wild-card/**/capability.ts` notes
that the run moved, tests `tests/wild-card-worker.test.ts`. Accept: the worker's clock and claim
logic proven with a stub `Q` and stub engine; the unit ships disabled.

## Integration notes (integrator, as owners report)

From E (worker, done):
- Clock module `lib/wild-card/hub/clock.ts`; worker `scripts/wild_card_worker.ts` (estimate only without `--yes`).
- Claim order revise → make_now → seeds, oldest first; night catch-up until 5:59 AM NY, then the date is skipped.
- Once-a-date guard keys on `payload.nyDate`; ask A for a unique index `(payload->>'nyDate') WHERE kind='night'`.
- Revise payload shape: `payload.instruction`, `payload.part` — C must write it that way.
- `liveCreate()` reads only `.env.local` (excluded from deploys): fix in `lib/wild-card/live-client.ts` to fall back to process env.
- `RECOGNIZED_DIR` (`lib/wild-card/generator/recognized.ts`) is hardcoded under the app folder; must honour `WILD_CARD_DATA_DIR` or every deploy wipes the bank.
- Seed cost lives on the `seeds` row (no `runs` row of kind `seed`).
- deploy-social-worker.sh now excludes `./.wild-card` (it would have shipped the labs).

From D (publisher, done):
- Photo path: POST /{ig-user-id}/media (image_url + caption only) → poll FINISHED → media_publish; behind the account gate.
- Post ref key `wildCardPostId` (matches C's REF_KEY). Frames must be in the slide bucket `social-slides` (B's storePostFrames uploads there).
- `posted_at` and `content_item_id` set through A's `updatePost`.
- Add `'wild_card'` to `FeedVertical` in `lib/social/overnight/publish.ts` and drop D's one cast.
- Approval must set the spine approval (`approveItem`), or due slots are cancelled as unapproved — C's approve route must do this.
- Wild Card posts don't write the used-photo log on publish (fine unless photos must rest).

From A (data, done; 17/17 tests):
- Extras: posts `updatePost`, `archivePassedMoments`, `logReview`; ideas `insertIdeas`, `applyRanking`, `moveIdeaState`; seeds `claimNextSeed`; runs `findNightRun`, `finishRun`; costs `recordCosts`, `sumCosts`; store `readCardArchive`/`appendCardArchive`.
- Added `cards.pool_pos`, `brief_log.pos`; the archive keeps only each card's newest leave.
- CHECKs widened: social_hub (content_items, idea_adjustments, schedule_slot, publish_attempts trigger), revisions requests_vertical_check, media_library sightings_run_kind_check, settings_standard_states row.
- OPEN: `pool_refill_cap_usd` written as 7.00 for the shared readers; there is a $5 total refill cap across all types, below Wild Card's $7 night. Check at integration that the shared cap can't stop the night.
- OPEN: unique index on night runs per NY date (E's ask) not added yet.
- No cloud seed (pg_dump output needs a database). Backlog rows: cost 0, brief null.

From C (hub type, done; tsc clean, 148 tests by name pass):
- Colour `#0079bf`; page `app/wild-card/page.tsx`; routes `app/api/wild-card/{seed,make-now,approve,archive,unarchive,frames/[postId]/[n]}`; revisions `lib/revisions/descriptions/wild-card.ts` (caption $0 direct; frame/whole post queues `revise` with `{instruction, part}`, frame part `{kind:'frame', key:'<n>'}`).
- Pool screen: Wild Card's day-count bar replaced by "approved vs next 7 days of slots" line (uses default 7, not stored cover_days).
- INTEGRATOR TODO: archive handler idea-id pattern (`app/api/social-hub/actions/archive/handler.ts`); hard-publish handler ref `wild_card: 'wildCardPostId'`; `--sh-v-wild_card` in `app/social-hub.css` and `app/reels/reels-page.css`; `/wild-card` in `middleware.ts` and `components/hub-shell/nav.ts`; `FeedVertical` in `lib/social/overnight/publish.ts`; a proper "send back to waiting" in A's posts.ts (C uses a direct UPDATE); worker must not claim `skipped` revise runs (undo); cover_days read from settings.

From B (night, seeds, revise, done; hub-night 8/8, seed 6/6, the 181 engine tests pass):
- Prompt text added (brainstorm + brief): "A post is tied to a moment when it lands only while the news, launch, trend or date it rests on is still current for our audience. Its date is the last day it still lands; after that day it is neither made nor posted. A post that lands as well months from now is evergreen and has no date. Judge it from what the post says, not from when its source appeared." New required fields `moment_until`, `good_until`.
- Each step reserves its estimate plus every later step's (brief $0.40, charter $0.70, post $1.60, trend $1.00: guesses), so a brief starts only when the post can finish.
- A seed's unmade ideas expire; they never join the nightly pool.
- Frame/whole-post revise needs the post's asset files on the worker's disk; backlog posts (made on the laptop) can only revise their caption until remade.
- Trend credits: `WILD_CARD_SC_CREDITS` / `WILD_CARD_META_CALLS`, default 150.

Integrator (2026-12-10):
- Done: middleware + nav `/wild-card`; `--sh-v-wild_card`; archive handler idea id; hard-publish ref; `FeedVertical` + D's cast removed; `sendBackForReview` in posts.ts; Undo uses the engine's saved version when a remake finished (`undoRevise`), else the captured copy; critic wording now ranks tonight's and waiting ideas; unique index one night per NY date + `ON CONFLICT DO NOTHING`; the import writes `waiting`, takes good-until dates, puts posts on the spine.
- Checked: the shared $5 refill cap never gates Wild Card (the worker reads only `night_cap_usd`; `lib/social/refill.ts` has no Wild Card entry).
- Tests: 28 files by name, 338/338 pass; tsc clean.

Review round 1 (2026-12-10): fresh reviewer found 3 must-fix, 7 should-fix, 7 nits; all fixed except nits 11 (no Unarchive button: new UX), 12 (cover_days default), 15 (field_notes revisions CHECK, pre-existing), 17 (trend spend vendor). New `lib/wild-card/hub/schedule.ts` (approve books next open slot; fill every 15 min + after each job + night upkeep, 14 days, never past good_until). Undo targets its own run. Pool archive cuts the idea; pins made first. KillMode=mixed; 45-min trend timeout; seed format enforced. Verified by integrator: tsc 0 errors; 29 test files by name, 354/354 pass. Prompt diff reviewed (moment section: no examples; date in the user message, cached prefix unchanged).
SETTLED (decision 23): Pause follows the hub rule D17/D18; the fill skips held posts, approve while Paused writes the D18 hold.
